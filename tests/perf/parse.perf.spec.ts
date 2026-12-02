/**
 * SPEC §5: "parse the full PvA workbook and the 18k-row P6 data in under 3 s" – measured in the browser, through the
 * app's real upload path (file input → worker → parse report), complementing the Node benchmark of `pnpm bench`.
 *
 * - SYNTHETIC: the 203,840-row Planned vs Actual workbook (team sheets only) – always runs.
 * - REAL: the PvA workbook + the P6 Queries export (Query2 ≈ 18.5k rows) – skips without CHARTMAKER_SAMPLE_DATA.
 *
 * Timed in the page from the file input's change event to the parse report being shown (the checks that run after
 * parsing are reported separately, they are not part of the parse budget).
 */
import { rmSync } from 'node:fs';
import { basename, join } from 'node:path';
import { expect, test, type Page } from '../../apps/web/e2e/support/pw';
import { REAL, realDataMissing } from '../../apps/web/e2e/support/paths';
import { LARGE_PVA, tempDir, writeLargePvaWorkbook } from '../../apps/web/e2e/support/workbooks';
import { writeResult, type PerfResult } from './support';

const BUDGET = 3000;

/** Uploads `files` and returns ms from the input's change event to the parse report, and to "Checks finished". */
async function timedUpload(
  page: Page,
  files: string[],
): Promise<{ parse: number; checks: number }> {
  await page.goto('/#/');
  await page.evaluate(() => {
    const w = window as unknown as { __t0?: number };
    document.addEventListener('change', () => (w.__t0 = performance.now()), {
      capture: true,
      once: true,
    });
  });
  const chooser = page.waitForEvent('filechooser');
  await page.getByRole('banner').getByRole('button', { name: 'Upload', exact: true }).click();
  await (await chooser).setFiles(files);
  const names = files.map((f) => basename(f));
  const parse = await page.waitForFunction(
    (ns) => {
      const dlg = document.querySelector('[role="dialog"]');
      const ok =
        !!dlg &&
        ns.every(
          (n) =>
            dlg.querySelector(
              `section[aria-label="Parse report for ${CSS.escape(n).replace(/\\/g, '')}"]`,
            ) ||
            [...dlg.querySelectorAll('section[aria-label]')].some(
              (s) => s.getAttribute('aria-label') === `Parse report for ${n}`,
            ),
        );
      return ok ? performance.now() - (window as unknown as { __t0: number }).__t0 : null;
    },
    names,
    { polling: 'raf', timeout: 240_000 },
  );
  const parseMs = (await parse.jsonValue()) as number;
  const checks = await page.waitForFunction(
    () =>
      /Checks finished/.test(
        document.querySelector('[role="dialog"] [role="status"]')?.textContent ?? '',
      )
        ? performance.now() - (window as unknown as { __t0: number }).__t0
        : null,
    undefined,
    { polling: 'raf', timeout: 240_000 },
  );
  return { parse: Math.round(parseMs), checks: Math.round((await checks.jsonValue()) as number) };
}

test('synthetic 203,840-row Planned vs Actual workbook: upload → parse report', async ({
  page,
}) => {
  const dir = tempDir('chartmaker-perf-parse-');
  try {
    const file = join(dir, 'synthetic-200k-pva.xlsx');
    await writeLargePvaWorkbook(file, LARGE_PVA);
    const t = await timedUpload(page, [file]);
    const results: PerfResult[] = [
      {
        name: 'Parse in the browser: synthetic PvA workbook, 203,840 weekly rows (to parse report)',
        budget: BUDGET,
        unit: 'ms',
        value: t.parse,
        pass: t.parse < BUDGET,
      },
      {
        name: '  then all 102 checks finished',
        budget: BUDGET,
        unit: 'ms',
        value: t.checks,
        pass: true,
        note: 'not part of the parse budget',
      },
    ];
    writeResult('parse-synthetic', results);
    test.info().annotations.push({ type: 'perf', description: JSON.stringify(results) });
    expect(t.parse).toBeLessThan(BUDGET);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('real PvA workbook + P6 Queries export: upload → parse report', async ({ page }) => {
  test.skip(realDataMissing() !== null, realDataMissing() ?? '');
  const t = await timedUpload(page, [REAL.pva, REAL.queries]);
  const results: PerfResult[] = [
    {
      name: 'Parse in the browser: real PvA workbook + P6 Queries (18.5k + 26.8k rows) (to parse report)',
      budget: BUDGET,
      unit: 'ms',
      value: t.parse,
      pass: t.parse < BUDGET,
    },
    {
      name: '  then all 102 checks finished',
      budget: BUDGET,
      unit: 'ms',
      value: t.checks,
      pass: true,
      note: 'not part of the parse budget',
    },
  ];
  writeResult('parse-real', results);
  test.info().annotations.push({ type: 'perf', description: JSON.stringify(results) });
  expect(t.parse).toBeLessThan(BUDGET);
});
