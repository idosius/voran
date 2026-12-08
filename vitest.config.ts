import { type ViteUserConfig, defineConfig } from 'vitest/config';

const config: ViteUserConfig = defineConfig({
  // Tests run the dev build's open shadow root (`SHADOW_MODE`, src/modal.ts).
  define: { VORAN_RELEASE: 'false' },
  test: {
    environment: 'happy-dom',
    include: ['tests/**/*.test.ts'],
    setupFiles: ['tests/setup.ts'],
    // A test in which no expect ran fails, such as a loop over an empty list.
    expect: { requireAssertions: true },
    coverage: {
      provider: 'v8',
      include: ['src/**/*.ts'],
      exclude: ['src/background.ts', 'src/content.ts', 'src/options.ts'],
      thresholds: { lines: 90, functions: 90, branches: 85, statements: 90 },
    },
  },
});

export default config;
