/**
 * Visual regression of every chart type / variant (SPEC §13.4): the harness page renders the chart engine's gallery
 * (core types, every family and variant, workbook presets – synthetic data) as SVG; each chart is compared with its
 * committed baseline, light and dark, at two sizes (480 × 300 and 320 × 200; presets at their workbook size and 60 %).
 */
import { expect, test, type Page } from '@playwright/test';
import { HARNESS_URL } from '../support/servers';

interface VisualInfo {
  ready: boolean;
  names: string[];
  registryTypes: string[];
  coveredTypes: string[];
  errors: string[];
}

async function openGallery(page: Page, query: string): Promise<VisualInfo> {
  await page.goto(`${HARNESS_URL}/?${query}`);
  await page.waitForFunction(
    () => (window as unknown as { __visual?: { ready: boolean } }).__visual?.ready === true,
  );
  return page.evaluate(() => (window as unknown as { __visual: VisualInfo }).__visual);
}

test('the gallery covers every chart type in the engine registry and compiles without errors', async ({
  page,
}) => {
  const info = await openGallery(page, 'theme=light&size=small');
  expect(info.errors).toEqual([]);
  const missing = info.registryTypes.filter((t) => !info.coveredTypes.includes(t));
  expect(missing, 'registry chart types without a visual-regression entry').toEqual([]);
  expect(info.names.length).toBeGreaterThanOrEqual(info.registryTypes.length);
});

for (const theme of ['light', 'dark'] as const) {
  for (const size of ['regular', 'small'] as const) {
    test(`every chart type – ${theme}, ${size}`, async ({ page }) => {
      await page.emulateMedia({ colorScheme: theme, reducedMotion: 'reduce' });
      const info = await openGallery(page, `theme=${theme}&size=${size}`);
      expect(info.errors).toEqual([]);
      for (const name of info.names) {
        await expect
          .soft(page.locator(`figure[data-name="${name}"]`), name)
          .toHaveScreenshot(`${name}-${theme}-${size}.png`);
      }
    });
  }
}
