import { defineConfig, devices } from '@playwright/test';
import { PREVIEW_URL, harnessServer, previewServer } from './e2e/support/servers';

/**
 * Visual regression (SPEC §13.4): every chart type / variant of the engine gallery (harness page) and every built-in
 * template opened in the app with the synthetic demo data – light and dark, two sizes. Baselines live in
 * `e2e/visual/__screenshots__` and are produced from SYNTHETIC data only (`pnpm e2e:visual:update` rewrites them).
 *
 * Determinism: Chromium only, deviceScaleFactor 1, fixed viewport, bundled Inter variable font awaited, reduced
 * motion + CSS animations disabled, caret hidden; small tolerance for anti-aliasing differences between hosts.
 */
export default defineConfig({
  testDir: './e2e/visual',
  snapshotPathTemplate: '{testDir}/__screenshots__/{testFileName}/{arg}{ext}',
  timeout: 300_000,
  expect: {
    timeout: 15_000,
    toHaveScreenshot: {
      animations: 'disabled',
      caret: 'hide',
      scale: 'css',
      maxDiffPixelRatio: 0.002,
      threshold: 0.15,
      stylePath: './e2e/visual/screenshot.css',
    },
  },
  fullyParallel: true,
  workers: process.env.CI ? 2 : 2,
  retries: 0,
  reporter: [['list']],
  use: {
    baseURL: PREVIEW_URL,
    trace: 'off',
    screenshot: 'off',
    video: 'off',
    colorScheme: 'light',
    reducedMotion: 'reduce',
  },
  projects: [
    {
      name: 'chromium',
      use: {
        ...devices['Desktop Chrome'],
        viewport: { width: 1280, height: 900 },
        deviceScaleFactor: 1,
      },
    },
  ],
  webServer: [previewServer, harnessServer],
});
