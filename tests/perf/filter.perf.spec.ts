/**
 * SPEC §5: "any filter change re-aggregates and redraws visible charts in under 150 ms for 200k rows".
 *
 * (1) Harness: the real DataEngine in a Web Worker with 200,000 synthetic weekly rows, four visible charts (shaded gap,
 *     columns by team, cumulative lines, team × week heatmap) + the filter panel's facet counts; each filter change
 *     re-queries all of them, recompiles, redraws and waits for a presented frame. Budget: median < 150 ms.
 * (2) The app itself: a synthetic 203,840-row Planned vs Actual workbook uploaded through the UI; on Explore, toggling
 *     a Hull filter value is timed in the page from the click to the redrawn chart + a presented frame. This includes
 *     the app's deliberate 60 ms query debounce (useChartQuery) and the facet refresh. Budget: median < 150 ms.
 */
import { rmSync } from 'node:fs';
import { join } from 'node:path';
import { expect, test } from '../../apps/web/e2e/support/pw';
import { HARNESS_URL } from '../../apps/web/e2e/support/servers';
import {
  LARGE_PVA,
  largePvaRowCount,
  tempDir,
  writeLargePvaWorkbook,
} from '../../apps/web/e2e/support/workbooks';
import { stats, writeResult, type PerfResult } from './support';

const BUDGET = 150;

test('harness: filter change → re-aggregate + redraw of 4 charts on 200k rows', async ({
  page,
}) => {
  await page.goto(`${HARNESS_URL}/perf.html?mode=filter&rows=200000`);
  await page.waitForFunction(
    () => (window as unknown as { __perf?: { ready: boolean } }).__perf?.ready === true,
    undefined,
    { timeout: 120_000 },
  );
  const rows = await page.evaluate(
    () => (window as unknown as { __perf: { rows: number } }).__perf.rows,
  );
  expect(rows).toBe(200_000);
  const run = (
    i: number,
  ): Promise<{ total: number; query: number; render: number; matched: number }> =>
    page.evaluate(
      (k) =>
        (
          window as unknown as {
            __perf: {
              filterChange(
                i: number,
              ): Promise<{ total: number; query: number; render: number; matched: number }>;
            };
          }
        ).__perf.filterChange(k),
      i,
    );
  for (let i = 0; i < 6; i++) await run(i); // warm-up: lazy columns, JIT
  const totals: number[] = [];
  const queries: number[] = [];
  const renders: number[] = [];
  for (let i = 0; i < 30; i++) {
    const r = await run(i);
    expect(r.matched).toBeGreaterThan(0);
    totals.push(r.total);
    queries.push(r.query);
    renders.push(r.render);
  }
  const t = stats(totals);
  const results: PerfResult[] = [
    {
      name: 'Filter change, 200k rows, 4 charts + facets (harness: worker query + redraw + frame)',
      budget: BUDGET,
      unit: 'ms',
      ...t,
      pass: t.median < BUDGET,
    },
    {
      name: '  of which worker queries + facets',
      budget: BUDGET,
      unit: 'ms',
      ...stats(queries),
      pass: true,
      note: 'breakdown',
    },
    {
      name: '  of which compile + draw + frame',
      budget: BUDGET,
      unit: 'ms',
      ...stats(renders),
      pass: true,
      note: 'breakdown',
    },
  ];
  writeResult('filter-harness', results);
  test.info().annotations.push({ type: 'perf', description: JSON.stringify(results) });
  expect(t.median, `median ${t.median} ms (p95 ${t.p95})`).toBeLessThan(BUDGET);
});

test('app: Hull filter toggle → redraw on a 203,840-row upload', async ({ page }) => {
  const dir = tempDir('chartmaker-perf-');
  try {
    const file = join(dir, 'synthetic-200k-pva.xlsx');
    await writeLargePvaWorkbook(file, LARGE_PVA);
    await page.goto('/#/');
    const chooser = page.waitForEvent('filechooser');
    await page.getByRole('banner').getByRole('button', { name: 'Upload', exact: true }).click();
    await (await chooser).setFiles(file);
    const dlg = page.getByRole('dialog', { name: 'Upload report' });
    await expect(dlg.getByRole('status')).toContainText(/Checks finished/, { timeout: 180_000 });
    await expect(dlg).toContainText(`fact_weekly ${largePvaRowCount().toLocaleString('en-US')}`);
    await dlg.getByRole('button', { name: 'Done' }).click();
    await page
      .getByRole('navigation', { name: 'Pages' })
      .getByRole('link', { name: 'Explore', exact: true })
      .click();
    const host = page.getByTestId('chart-canvas').getByTestId('engine-chart');
    await expect(host.locator('svg, canvas').first()).toBeVisible();
    await expect(
      page.getByRole('listbox', { name: 'Hull' }).getByRole('option').first(),
    ).toBeVisible();

    /** Clicks Hull option `i` and resolves with click → chart DOM changed → two animation frames. */
    const toggle = (i: number): Promise<number> =>
      page.evaluate(async (k) => {
        const chart = document.querySelector(
          '[data-testid="chart-canvas"] [data-testid="engine-chart"]',
        )!;
        const opts = [
          ...document.querySelectorAll('[role="listbox"][aria-label="Hull"] [role="option"]'),
        ] as HTMLElement[];
        const opt = opts[k % opts.length]!;
        return new Promise<number>((resolve, reject) => {
          const timer = setTimeout(
            () => reject(new Error('chart did not redraw within 5 s')),
            5000,
          );
          let t0 = 0;
          const mo = new MutationObserver(() => {
            mo.disconnect();
            requestAnimationFrame(() =>
              requestAnimationFrame(() => {
                clearTimeout(timer);
                resolve(performance.now() - t0);
              }),
            );
          });
          mo.observe(chart, {
            childList: true,
            subtree: true,
            attributes: true,
            characterData: true,
          });
          t0 = performance.now();
          opt.click();
        });
      }, i);
    for (let i = 0; i < 4; i++) await toggle(i % 2); // warm-up (include, then toggle back)
    const times: number[] = [];
    for (let i = 0; i < 20; i++) {
      times.push(await toggle(i % 4));
      await page.waitForTimeout(50);
    }
    const t = stats(times);
    const result: PerfResult = {
      name: 'Filter change in the app, 203,840 rows (click → chart redrawn + frame; incl. 60 ms debounce)',
      budget: BUDGET,
      unit: 'ms',
      ...t,
      pass: t.median < BUDGET,
    };
    writeResult('filter-app', [result]);
    test.info().annotations.push({ type: 'perf', description: JSON.stringify(result) });
    expect(t.median, `median ${t.median} ms (p95 ${t.p95})`).toBeLessThan(BUDGET);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
