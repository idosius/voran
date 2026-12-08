import { build, context } from 'esbuild';
import { cp, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import process from 'node:process';

const watch = process.argv.includes('--watch');
// Release build: minified, no sourcemaps (they would ship inside the zip).
const release = process.argv.includes('--release');

// Signed self-hosted installs check this file for updates (written by the release workflow).
const UPDATE_URL = 'https://github.com/idosius/voran/releases/latest/download/updates.json';

/**
Firefox runs the background script as an event page and needs an add-on ID.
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
        // First version (ESR 140) that knows data_collection_permissions.
        strict_min_version: '140.0',
        // Selected page text is sent to the chosen provider (Anthropic, OpenAI or OpenRouter).
        data_collection_permissions: { required: ['websiteContent'] },
      },
      // Only silences web-ext lint: Android knows data_collection_permissions from 142.
      // Voran doesn't support Android (no context menus there).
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
    // Release builds close the dialog's shadow root to the page (modal.ts). Dev builds keep it
    // open so Playwright (the verify skill) can reach the dialog.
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
  // The only version lives in package.json; `npm version` bumps it.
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
