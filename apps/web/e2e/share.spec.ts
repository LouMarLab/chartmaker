/**
 * Share links with the chart configuration (QA improvement 8): build a chart in Explore (type, sort, typed title,
 * team filter) → Copy link → open the link in a NEW browser context (a recipient with no data) → "Load a … file to
 * see this chart" → upload → the same chart, sort, title and filter. The link holds no file value. A damaged link
 * shows a message. Synthetic fixtures always; the real Queries export with `CHARTMAKER_SAMPLE_DATA`.
 */
import { expect, test, type Page } from '@playwright/test';
import { chartCanvas, closeParseReport, filterChips, gotoPage, treeEntries, uploadFiles, waitForParseReport } from './support/app';
import type { Locator } from '@playwright/test';
import { REAL, SYNTHETIC, realDataMissing } from './support/paths';
import { columnTexts } from './support/workbooks';

const variants = [
  { id: 'synthetic', file: SYNTHETIC.queries, missing: (): string | null => null },
  { id: 'real', file: REAL.queries, missing: realDataMissing },
] as const;

/** Picks the first 3-digit team with rows (department → family → team, keyboard), so the chart is not empty. */
async function pickTeam(page: Page): Promise<string> {
  const tree = page.getByRole('tree', { name: 'Organisation' });
  const depts = await treeEntries(tree, 1);
  for (let d = 0; d < depts.length; d++) {
    if (!depts[d]!.count) continue;
    const dept = tree.locator('[role="treeitem"][aria-level="1"]').nth(d);
    await dept.focus();
    await page.keyboard.press('ArrowRight');
    const fams = await treeEntries(dept, 2);
    for (let f = 0; f < fams.length; f++) {
      if (!fams[f]!.count) continue;
      const fam: Locator = dept.locator('[role="treeitem"][aria-level="2"]').nth(f);
      await fam.focus();
      await page.keyboard.press('ArrowRight');
      const teams = await treeEntries(fam, 3);
      const t = teams.findIndex((e) => e.count > 0 && /^\d{3}\b/.test(e.label));
      if (t < 0) continue;
      await fam.locator('[role="treeitem"][aria-level="3"]').nth(t).focus();
      await page.keyboard.press('Space');
      return teams[t]!.label;
    }
  }
  throw new Error('no 3-digit team with rows');
}

async function uploadQueries(page: Page, file: string): Promise<void> {
  await uploadFiles(page, [file]);
  await waitForParseReport(page);
  await closeParseReport(page);
}

for (const v of variants) {
  test(`Copy link → open in a new page → the chart is restored after the upload (${v.id})`, async ({ browser, baseURL }) => {
    const missing = v.missing();
    test.skip(missing !== null, missing ?? '');
    test.setTimeout(240_000);
    const sender = await browser.newContext({ baseURL: baseURL!, permissions: ['clipboard-read', 'clipboard-write'], viewport: { width: 1440, height: 900 } });
    const page = await sender.newPage();
    await page.goto('/#/');
    await uploadQueries(page, v.file);
    await gotoPage(page, 'Explore');
    const canvas = chartCanvas(page);
    await expect(canvas.getByTestId('engine-chart').locator('svg').first()).toBeVisible();
    // Query2 is active after the upload: the float review. Make it a sorted table with a typed title and a team filter.
    await page.getByRole('combobox', { name: 'Chart type' }).selectOption('table');
    await page.getByRole('combobox', { name: 'Sort table' }).selectOption('remaining:desc');
    const title = page.getByRole('textbox', { name: 'Chart title' });
    await title.fill('Shared remaining by team');
    const team = await pickTeam(page);
    await expect(canvas.getByText(/[1-9][\d,]* rows matched/)).toBeVisible();
    const chips = await filterChips(page);
    expect(chips.length).toBeGreaterThan(0);
    await page.getByRole('toolbar', { name: 'Chart actions' }).getByRole('button', { name: 'Copy link' }).click();
    await expect(page.getByRole('region', { name: 'Notifications' }).getByText('Link copied')).toBeVisible();
    const link = await page.evaluate(() => navigator.clipboard.readText());
    expect(link).toMatch(/#\/explore\?chart=1z[A-Za-z0-9_-]+&f=[A-Za-z0-9_-]+$/);
    expect(link.length).toBeLessThan(8000);
    // No value from the file is in the link (only configuration: fields, formats, the team code filter).
    const names = (await columnTexts(v.file, 'Query2', 'Activity Name')).filter((n) => n.length >= 8);
    const decoded = await page.evaluate(async (l) => {
      const p = new URLSearchParams(l.split('?').pop()).get('chart')!.slice(2);
      const bin = atob(p.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((p.length + 3) % 4));
      const bytes = Uint8Array.from(bin, (c) => c.charCodeAt(0));
      const stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream('deflate-raw'));
      return new Response(stream).text();
    }, link);
    expect(decoded).toContain('Shared remaining by team');
    expect(names.filter((n) => decoded.includes(n) || link.includes(n)).length, 'file values in the link').toBe(0);
    await sender.close();

    // The recipient: a new browser context, nothing loaded.
    const recipient = await browser.newContext({ baseURL: baseURL!, viewport: { width: 1440, height: 900 } });
    const other = await recipient.newPage();
    await other.goto(link);
    await expect(other.getByRole('heading', { name: 'Load a P6 assignments (Query2) or Rebalancing workbook file to see this chart' })).toBeVisible();
    await expect(other.getByTestId('shared-chart-waiting')).toContainText('Shared remaining by team');
    await uploadQueries(other, v.file);
    await expect(other.getByRole('region', { name: 'Notifications' }).getByText('Shared chart opened')).toBeVisible();
    await expect(other.getByRole('textbox', { name: 'Chart title' })).toHaveValue('Shared remaining by team');
    await expect(other.getByRole('combobox', { name: 'Chart type' })).toHaveValue('table');
    await expect(other.getByRole('combobox', { name: 'Sort table' })).toHaveValue('remaining:desc');
    await expect(chartCanvas(other).locator('[role="columnheader"][aria-sort="descending"]')).toHaveCount(1);
    expect(await filterChips(other)).toEqual(chips);
    await expect(chartCanvas(other).getByTestId('chart-scope')).toContainText(`Team ${team.split(' ')[0]!}`);
    expect(other.url()).not.toContain('chart=');

    // A damaged link: a message, nothing changes.
    await other.goto(`${new URL(link).origin}/#/explore?chart=1zBROKEN`);
    await expect(other.getByTestId('share-error')).toContainText('Could not open the chart link');
    await expect(other.getByRole('textbox', { name: 'Chart title' })).toHaveValue('Shared remaining by team');
    await recipient.close();
  });
}
