import { build, context } from 'esbuild';
import { cp, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import process from 'node:process';

const watch = process.argv.includes('--watch');
const release = process.argv.includes('--release');

const UPDATE_URL = 'https://github.com/idosius/voran/releases/latest/download/updates.json';

/**
@param {Record<string, unknown>} base
@returns {Record<string, unknown>}
*/
function firefoxManifest(base) {
  const manifest = { ...base };
  delete manifest['minimum_chrome_version'];
  return {
    ...manifest,
    background: { scripts: ['background.js'] },
    browser_specific_settings: {
      gecko: {
        id: 'voran@voran',
        update_url: UPDATE_URL,
        strict_min_version: '140.0',
        data_collection_permissions: { required: ['websiteContent'] },
      },
      gecko_android: { strict_min_version: '142.0' },
    },
  };
}

/**
@typedef {object} Target
@property {string} name
@property {string} esbuildTarget
@property {(base: Record<string, unknown>) => Record<string, unknown>} manifest
*/

/**
@type {Target[]}
*/
const targets = [
  { name: 'chrome', esbuildTarget: 'chrome148', manifest: (base) => base },
  { name: 'firefox', esbuildTarget: 'firefox140', manifest: firefoxManifest },
];

/**
@param {Target} target
@returns {import('esbuild').BuildOptions}
*/
function options(target) {
  return {
    entryPoints: {
      background: 'src/background.ts',
      content: 'src/content.ts',
      options: 'src/options.ts',
    },
    outdir: `dist/${target.name}`,
    bundle: true,
    format: 'iife',
    target: target.esbuildTarget,
    minify: release,
    sourcemap: !release,
    define: { VORAN_RELEASE: String(release) },
    logLevel: 'info',
  };
}

const JSON_INDENT = 2;

/**
@param {Target} target
*/
async function copyStatic(target) {
  const outdir = `dist/${target.name}`;
  await mkdir(outdir, { recursive: true });
  /**
  @type {Record<string, unknown>}
  */
  const base = JSON.parse(await readFile('manifest.json', 'utf8'));
  /**
  @type {{ version: string }}
  */
  const { version } = JSON.parse(await readFile('package.json', 'utf8'));
  await writeFile(
    `${outdir}/manifest.json`,
    `${JSON.stringify(target.manifest({ ...base, version }), null, JSON_INDENT)}\n`,
  );
  await cp('src/options.html', `${outdir}/options.html`);
  await cp('icons', `${outdir}/icons`, {
    recursive: true,
    filter: (path) => !path.endsWith('.svg'),
  });
}

await rm('dist', { recursive: true, force: true });
await Promise.all(targets.map((target) => copyStatic(target)));

if (watch) {
  await Promise.all(
    targets.map(async (target) => {
      const watcher = await context(options(target));
      await watcher.watch();
    }),
  );
} else {
  await Promise.all(targets.map((target) => build(options(target))));
}
