import { defineConfig } from 'vitest/config';

/**
 * Root Vitest config. Each package is a project; "golden" runs the tests that read
 * the real workbooks from sample-data/ (skipped with a message when absent).
 */
export default defineConfig({
  test: {
    projects: [
      'packages/*/vitest.config.ts',
      'apps/web/vitest.config.ts',
    ],
    coverage: {
      provider: 'v8',
      include: [
        'packages/data-engine/src/**', 'packages/checks/src/**',
        'packages/rebalance/src/**', 'packages/chart-engine/src/**',
      ],
      exclude: ['**/*.test.ts', '**/test/**', '**/worker-entry.ts'],
      thresholds: { lines: 90 },
      reporter: ['text-summary', 'json-summary', 'html'],
    },
  },
});
