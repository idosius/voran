import path from 'node:path';

/**
Browsers for the e2e smoke test are installed by `npm run browsers:e2e`, not by `npm ci`, into a
cache inside the repository (writable in the Claude Code sandbox, cached by CI).
@type {import('puppeteer').Configuration}
*/
export default {
  skipDownload: true,
  cacheDirectory: path.join(import.meta.dirname, '.cache', 'puppeteer'),
};
