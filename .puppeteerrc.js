import path from 'node:path';

/**
@type {import('puppeteer').Configuration}
*/
export default {
  skipDownload: true,
  cacheDirectory: path.join(import.meta.dirname, '.cache', 'puppeteer'),
};
