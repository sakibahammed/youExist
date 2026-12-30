import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    include: ['packages/*/src/**/*.test.ts'],
    // Several suites build the bots' navigation maps or play whole matches; don't let CPU contention fail them.
    testTimeout: 30_000,
  },
});
