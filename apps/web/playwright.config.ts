import { defineConfig, devices } from '@playwright/test';
import { PREVIEW_URL, WITH_BACKEND, backendServer, previewServer } from './e2e/support/servers';

/**
 * Functional end-to-end suites (SPEC §13.5, §13.6, §13.8) against the production build:
 *
 * - `smoke.spec.ts` – pages, theme, axe per page, keyboard basics (vite preview, IndexedDB definitions);
 * - `flow.spec.ts` – the full upload → … → export → reopen flow, synthetic fixtures (always) and the real workbooks
 *   (skips without `CHARTMAKER_SAMPLE_DATA`), against the REAL backend (definitions really saved);
 * - `security.spec.ts` – every request intercepted (no other origin, no row data to /api), CSP + headers;
 * - `a11y.spec.ts` – axe with data loaded and dialogs open, keyboard-only main flow.
 *
 * Visual regression and performance have their own configs (`playwright.visual.config.ts`,
 * `playwright.perf.config.ts`). Chromium is pre-installed in the dev container; pass `--trace off`.
 * Screenshots/videos on failure are OFF: the real-data variant must never write company data to disk.
 */
export default defineConfig({
  testDir: './e2e',
  testIgnore: ['visual/**', 'harness/**'],
  timeout: 120_000,
  expect: { timeout: 15_000 },
  fullyParallel: false,
  workers: process.env.CI ? 1 : 2,
  retries: 0,
  reporter: [['list']],
  use: {
    baseURL: PREVIEW_URL,
    viewport: { width: 1440, height: 900 },
    trace: 'off',
    screenshot: 'off',
    video: 'off',
    acceptDownloads: true,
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
  webServer: WITH_BACKEND ? [previewServer, backendServer] : [previewServer],
});
