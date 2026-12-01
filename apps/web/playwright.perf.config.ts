import { defineConfig, devices } from '@playwright/test';
import { PREVIEW_URL, harnessServer, previewServer } from './e2e/support/servers';

/**
 * Performance budgets of SPEC §5 measured in Chromium (`tests/perf/*.perf.spec.ts`, run by `pnpm perf`, which also
 * runs the Node parse/query benchmarks). One worker, so measurements do not compete for the 4 CPUs. Each spec writes
 * its numbers to `tests/perf/results/*.json` (gitignored); `tests/perf/run.mjs` prints the summary table.
 */
export default defineConfig({
  testDir: '../../tests/perf',
  testMatch: '**/*.perf.spec.ts',
  timeout: 300_000,
  expect: { timeout: 30_000 },
  fullyParallel: false,
  workers: 1,
  retries: 0,
  reporter: [['list']],
  use: {
    baseURL: PREVIEW_URL,
    trace: 'off',
    screenshot: 'off',
    video: 'off',
    reducedMotion: 'reduce',
  },
  projects: [
    {
      name: 'chromium',
      use: {
        ...devices['Desktop Chrome'],
        viewport: { width: 1440, height: 900 },
        deviceScaleFactor: 1,
      },
    },
  ],
  webServer: [previewServer, harnessServer],
});
