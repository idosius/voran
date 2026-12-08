import { type ViteUserConfig, defineConfig } from 'vitest/config';

// The e2e smoke test (`npm run test:e2e`): the release build in real Chrome against a
// mocked API. Separate from the unit tests so `npm run check` needs no browsers.
const config: ViteUserConfig = defineConfig({
  test: {
    root: import.meta.dirname,
    include: ['**/*.e2e.ts'],
    environment: 'node',
    // One browser at a time; the scenarios in a file build on each other.
    fileParallelism: false,
    sequence: { concurrent: false },
    testTimeout: 60_000,
    hookTimeout: 120_000,
    expect: { requireAssertions: true },
  },
});

export default config;
