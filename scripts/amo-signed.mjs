import { createHmac, randomUUID } from 'node:crypto';
import { readFile, writeFile } from 'node:fs/promises';
import process from 'node:process';
import { setTimeout as sleep } from 'node:timers/promises';
import { URL } from 'node:url';
import { TextEncoder } from 'node:util';
import * as z from '../src/zod.ts';

const API = 'https://addons.mozilla.org/api/v5/';
const NOT_UPLOADED = 64;
const TAKEN = 65;
const NOT_FOUND = 404;
const POLL_MS = 30_000;
const MS_PER_SECOND = 1000;
const TOKEN_SECONDS = 60;
const ARGS = 2;
const encoder = new TextEncoder();
const BASE64URL = { alphabet: 'base64url', omitPadding: true };

const geckoSchema = z.object({ id: z.string() });
const manifestSchema = z.object({
  version: z.string(),
  browser_specific_settings: z.object({ gecko: geckoSchema }),
});

const fileSchema = z.object({ status: z.string(), url: z.string() });
const versionSchema = z.object({ version: z.string(), file: z.nullable(fileSchema) });
const versionPageSchema = z.object({
  next: z.nullable(z.string()),
  results: z.array(versionSchema),
});

function base64url(value) {
  const bytes = encoder.encode(JSON.stringify(value));
  return bytes.toBase64(BASE64URL);
}

function authorization() {
  const now = Math.floor(Date.now() / MS_PER_SECOND);
  const header = base64url({ alg: 'HS256', typ: 'JWT' });
  const claims = base64url({
    iss: process.env.AMO_JWT_ISSUER ?? '',
    jti: randomUUID(),
    iat: now,
    exp: now + TOKEN_SECONDS,
  });
  const hmac = createHmac('sha256', process.env.AMO_JWT_SECRET ?? '');
  const signature = hmac.update(`${header}.${claims}`).digest('base64url');
  return `JWT ${header}.${claims}.${signature}`;
}

async function amoFetch(url) {
  return globalThis.fetch(url, {
    headers: { Authorization: authorization(), Accept: 'application/json' },
  });
}

async function findVersion(versionsUrl, version) {
  let url = versionsUrl;
  while (url !== null) {
    // eslint-disable-next-line no-await-in-loop -- each page names the next one
    const response = await amoFetch(url);
    if (response.status === NOT_FOUND) {
      return;
    }
    if (!response.ok) {
      throw new Error(`AMO answered ${String(response.status)} for ${String(url)}`);
    }
    // eslint-disable-next-line no-await-in-loop -- each page names the next one
    const page = versionPageSchema.parse(await response.json());
    const found = page.results.find((entry) => entry.version === version);
    if (found !== undefined) {
      return found;
    }
    url = page.next;
  }
}

async function findVersionOrNull(versionsUrl, version, deadline) {
  try {
    return await findVersion(versionsUrl, version);
  } catch (error) {
    if (Date.now() > deadline) {
      throw error;
    }
    process.stdout.write(`Checking AMO failed (${String(error)}); retrying...\n`);
    return null;
  }
}

function parseArguments() {
  const [extensionDir = '', destination = '', timeout = ''] = process.argv.slice(ARGS);
  const timeoutSeconds = Number(timeout);
  if (extensionDir === '' || destination === '' || !(timeoutSeconds > 0)) {
    throw new Error(
      'Usage: node scripts/amo-signed.mjs <extension dir> <destination .xpi> <timeout seconds>',
    );
  }
  return { extensionDir, destination, timeoutSeconds };
}

async function waitForSigned(versionsUrl, version, deadline) {
  for (;;) {
    // eslint-disable-next-line no-await-in-loop -- polls until AMO signs the version
    const entry = await findVersionOrNull(versionsUrl, version, deadline);
    const status = entry === null ? 'unknown' : (entry?.file?.status ?? 'missing');
    if (status === 'public' && entry?.file) {
      return entry.file.url;
    }
    if (status === 'disabled') {
      throw new Error(`AMO rejected version ${version}; see the Developer Hub.`);
    }
    if (Date.now() > deadline) {
      throw new Error(`Version ${version} is still "${status}" on AMO; waiting timed out.`);
    }
    process.stdout.write(`Version ${version} is "${status}" on AMO; waiting for approval...\n`);
    // eslint-disable-next-line no-await-in-loop -- polls until AMO signs the version
    await sleep(POLL_MS);
  }
}

const { extensionDir, destination, timeoutSeconds } = parseArguments();
const manifest = manifestSchema.parse(
  JSON.parse(await readFile(`${extensionDir}/manifest.json`, 'utf8')),
);
const { version } = manifest;
const addonId = encodeURIComponent(manifest.browser_specific_settings.gecko.id);
const versionsUrl = new URL(`addons/addon/${addonId}/versions/?filter=all_with_unlisted`, API);

if ((await findVersion(versionsUrl, version)) === undefined) {
  process.stdout.write(`AMO has no version ${version} yet.\n`);
  process.exitCode = NOT_UPLOADED;
} else if (Number(process.env.GITHUB_RUN_ATTEMPT ?? '1') <= 1) {
  process.stdout.write(
    `AMO already has version ${version} from an earlier commit. Bump the version to release this commit, or re-run the run that uploaded it.\n`,
  );
  process.exitCode = TAKEN;
} else {
  const deadline = Date.now() + timeoutSeconds * MS_PER_SECOND;
  const fileUrl = await waitForSigned(versionsUrl, version, deadline);
  const response = await amoFetch(fileUrl);
  if (!response.ok) {
    throw new Error(`Downloading ${fileUrl} failed: ${String(response.status)}`);
  }
  await writeFile(destination, new Uint8Array(await response.arrayBuffer()));
  process.stdout.write(`Signed version ${version} downloaded to ${destination}.\n`);
}
