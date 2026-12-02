/**
 * Pane layout and Excel exports on the production build (QA 2026-12-02 follow-ups, stream F):
 *
 * - Explore at 1206 px docks the inspector (the filter pane folds to its rail) and keeps the canvas ≥ 720 px; no page
 *   at 900 / 1206 / 1440 px scrolls horizontally, even with long dataset labels in the header (A-114). The canvas
 *   widths are logged (`[layout]`) and added as an annotation.
 * - The Rebalancing scenario export (Excel, built from ExcelJS's sources without node polyfills – review n6) carries
 *   the people-equivalent of every capacity case (A-112).
 */
import { expect, test, type Page } from '@playwright/test';
import { verifyXlsx } from '@chartmaker/export/verify';
import { captureDownload, closeParseReport, gotoPage, uploadFiles, waitForParseReport } from './support/app';
import { SYNTHETIC } from './support/paths';

async function noHorizontalScroll(page: Page): Promise<{ scroll: number; client: number }> {
  return page.evaluate(() => ({ scroll: document.documentElement.scrollWidth, client: document.documentElement.clientWidth }));
}

test('Explore docks the inspector at 1206 px with a canvas ≥ 720 px; no horizontal page scroll at 900 / 1206 / 1440', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/#/');
  await uploadFiles(page, [SYNTHETIC.queries, SYNTHETIC.rebalancing]);
  await waitForParseReport(page);
  await closeParseReport(page);
  const results: string[] = [];
  for (const width of [900, 1206, 1440]) {
    await page.setViewportSize({ width, height: 900 });
    for (const name of ['Explore', 'Checks', 'Reconcile', 'Rebalancing', 'Dashboards', 'Data']) {
      await gotoPage(page, name);
      await page.waitForTimeout(150);
      const s = await noHorizontalScroll(page);
      expect(s.scroll, `${name} at ${width} px scrolls horizontally`).toBeLessThanOrEqual(s.client);
    }
    await gotoPage(page, 'Explore');
    await expect(page.getByTestId('engine-chart').locator('svg').first()).toBeVisible();
    const canvas = await page.locator('main#main').evaluate((el) => Math.round(el.getBoundingClientRect().width));
    const inspector = await page.locator('#inspector').getAttribute('data-mode');
    const filters = await page.locator('#filters').getAttribute('data-mode');
    results.push(`${width} px: canvas ${canvas} px, inspector ${inspector}, filters ${filters}`);
    expect(canvas, `canvas at ${width} px`).toBeGreaterThanOrEqual(width >= 1206 ? 720 : 700);
    if (width === 1206) {
      expect(inspector).toBe('docked');
      expect(filters).toBe('collapsed');
    }
    if (width === 1440) expect([inspector, filters]).toEqual(['docked', 'docked']);
  }
  test.info().annotations.push({ type: 'layout', description: results.join('; ') });
  // Other pages keep the filter pane first at 1206 px.
  await page.setViewportSize({ width: 1206, height: 900 });
  await gotoPage(page, 'Checks');
  await expect(page.locator('#filters')).toHaveAttribute('data-mode', 'docked');
  console.log(`[layout] ${results.join('; ')}`);
});

test('Rebalancing scenario Excel export has the people-equivalent per capacity case', async ({ page }) => {
  await page.goto('/#/');
  await uploadFiles(page, [SYNTHETIC.rebalancing]);
  await waitForParseReport(page);
  await closeParseReport(page);
  await gotoPage(page, 'Rebalancing');
  const button = page.getByRole('button', { name: 'Export tables (Excel)' });
  await expect(button).toBeVisible({ timeout: 60_000 });
  const file = await captureDownload(page, () => button.click());
  const x = await verifyXlsx(file.bytes);
  const cases = x.values('Scenario capacity cases');
  expect(cases[0]).toEqual(expect.arrayContaining(['Scenario', 'People-equivalent', 'Rebalanced finish']));
  const people = (cases[0] as unknown[]).indexOf('People-equivalent');
  expect(cases.length).toBeGreaterThan(1);
  for (const row of cases.slice(1)) expect(typeof row[people]).toBe('number');
});
