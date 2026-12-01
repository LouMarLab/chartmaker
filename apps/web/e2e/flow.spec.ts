/**
 * SPEC §13.5 – the full end-to-end flow, in two variants:
 *
 * (a) SYNTHETIC: the committed fixtures `fixtures/data-engine/{pva-mini,p6-queries,rebalancing-mini}.xlsx` (always
 *     runs; CI);
 * (b) REAL: the three company workbooks from `CHARTMAKER_SAMPLE_DATA` (skips with a message when absent). Expected
 *     numbers come from `docs/research/golden/*.json`; the modified copy is written to the OS temp dir, never into
 *     the repository; screenshots/traces are off.
 *
 * upload all three files → parse report (counts, week range, data date) → filters (team, week range) → "Planned vs
 * Actual – shaded gap" from the gallery → style it in the inspector (title font, series colour) → save as template
 * (on the REAL backend when it runs) → upload a MODIFIED Planned vs Actual workbook → apply the template → the chart
 * redraws from the new data with the saved style → export PNG 1×/2×, SVG, PowerPoint, Excel and a report PDF → reopen
 * every file with `@chartmaker/export/verify`.
 */
import { readFileSync, rmSync } from 'node:fs';
import { basename, join } from 'node:path';
import { expect, test, type Page } from '@playwright/test';
import { verifyPdf, verifyPng, verifyPptx, verifySvg, verifyXlsx } from '@chartmaker/export/verify';
// Imported from the module file: the contracts entry imports JSON schemas, which Node ESM cannot load without attributes.
import { looksLikeRowData } from '../../../packages/contracts/src/validation/row-data';
import {
  captureDownload,
  chartSvg,
  closeParseReport,
  collectProblems,
  cspViolations,
  exportFromExplore,
  filterChips,
  filterWeeks,
  gotoPage,
  matchedRows,
  recordCspViolations,
  uploadFiles,
  uploadReport,
  waitForParseReport,
  yTickLabels,
} from './support/app';
import { REAL, REPO_ROOT, SYNTHETIC, realDataMissing } from './support/paths';
import { BACKEND_URL, PREVIEW_URL, WITH_BACKEND } from './support/servers';
import { modifyPvaWorkbook, tempDir } from './support/workbooks';

const golden = <T>(name: string): T =>
  JSON.parse(readFileSync(join(REPO_ROOT, 'docs/research/golden', name), 'utf8')) as T;
const fixtureExpected = <T>(name: string): T =>
  JSON.parse(readFileSync(join(REPO_ROOT, 'fixtures/data-engine', name), 'utf8')) as T;
const fmt = (n: number): string => n.toLocaleString('en-US');

interface Variant {
  id: 'synthetic' | 'real';
  files: { pva: string; queries: string; rebalancing: string };
  /** Strings the parse report must show. */
  reportMustContain: () => (string | RegExp)[];
}

const VARIANTS: Variant[] = [
  {
    id: 'synthetic',
    files: SYNTHETIC,
    reportMustContain: () => {
      const pva = fixtureExpected<Record<string, { rows: number }>>('pva-mini.expected.json');
      const p6 = fixtureExpected<{ assignments: number; history: number; dataDate: string }>(
        'p6-queries.expected.json',
      );
      const weekly = ['610', '690', '700'].reduce((a, s) => a + pva[s]!.rows, 0);
      return [
        'pva-mini.xlsx',
        'p6-queries.xlsx',
        'rebalancing-mini.xlsx',
        `fact_weekly ${fmt(weekly)}`,
        `fact_psr ${fmt(pva['psr']!.rows)}`,
        `fact_assignment ${fmt(p6.assignments)}`,
        `fact_history ${fmt(p6.history)}`,
        p6.dataDate,
        /W52 2025 \(22 Dec 2025 – 28 Dec 2025\) – W45 2026/,
      ];
    },
  },
  {
    id: 'real',
    files: REAL,
    reportMustContain: () => {
      const cal = golden<{ n_reports: number; first: string[]; last: string[] }>(
        'pva-calendar.json',
      );
      const p6 = golden<{ sheets: Record<string, { dataRows: number }> }>('p6-profile.json');
      const isoLabel = (k: string): string => {
        const [y, w] = k.split('-W');
        return `W${w} ${y}`;
      };
      return [
        basename(REAL.pva),
        basename(REAL.queries),
        basename(REAL.rebalancing),
        `1–${cal.n_reports}`,
        isoLabel(cal.first[0]!),
        isoLabel(cal.last[cal.last.length - 1]!),
        `fact_assignment ${fmt(p6.sheets['Query2']!.dataRows)}`,
        `fact_assignment ${fmt(p6.sheets['P6_Data']!.dataRows)}`,
      ];
    },
  },
];

/** Picks the first team with rows: department → family → team, with the keyboard. Returns its tree label. */
async function pickFirstTeam(page: Page): Promise<string> {
  const tree = page.getByRole('tree', { name: 'Organisation' });
  const count = (name: string): number =>
    Number(/(\d[\d,]*)$/.exec(name.trim())?.[1]?.replace(/,/g, '') ?? 0);
  let scope = tree;
  for (const level of [1, 2, 3]) {
    const items = scope.locator(`[role="treeitem"][aria-level="${level}"]`);
    const names = await items.evaluateAll((els) =>
      els.map((e) => e.getAttribute('aria-label') ?? e.textContent ?? ''),
    );
    const idx = names.findIndex((n) => count(n) > 0);
    expect(
      idx,
      `a level-${level} tree item with rows (${names.join(' | ')})`,
    ).toBeGreaterThanOrEqual(0);
    const item = items.nth(idx);
    await item.focus();
    if (level < 3) {
      await page.keyboard.press('ArrowRight');
      await expect(item).toHaveAttribute('aria-expanded', 'true');
      scope = item;
    } else {
      await page.keyboard.press('Space');
      return names[idx]!;
    }
  }
  throw new Error('unreachable');
}

for (const v of VARIANTS) {
  test.describe(`full flow – ${v.id} data`, () => {
    test.skip(v.id === 'real' && realDataMissing() !== null, realDataMissing() ?? '');
    test.use({ baseURL: WITH_BACKEND ? BACKEND_URL : PREVIEW_URL });

    test(`upload → parse report → filter → shaded gap → style → template → modified upload → exports (${v.id})`, async ({
      page,
    }, testInfo) => {
      test.setTimeout(v.id === 'real' ? 420_000 : 180_000);
      const tmp = tempDir(`chartmaker-e2e-${v.id}-`);
      const problems = collectProblems(page);
      await recordCspViolations(page);
      try {
        // ── 1. Upload all three files → parse report ──────────────────────────────────────────────
        await page.goto('/#/');
        await expect(
          page.getByRole('heading', { level: 1, name: 'Welcome to Chartmaker' }),
        ).toBeVisible();
        await uploadFiles(page, [v.files.pva, v.files.queries, v.files.rebalancing]);
        const report = await waitForParseReport(page, v.id === 'real' ? 240_000 : 60_000);
        for (const s of v.reportMustContain()) {
          if (typeof s === 'string') expect(report, `parse report shows ${s}`).toContain(s);
          else expect(report).toMatch(s);
        }
        expect(report).toMatch(/Data date\s+\d{4}-\d{2}-\d{2}/);
        for (const f of Object.values(v.files))
          await expect(
            uploadReport(page)
              .getByRole('region', { name: `Parse report for ${basename(f)}` })
              .first(),
          ).toBeVisible();
        await closeParseReport(page);

        // ── 2. Explore, filters: team + week range ───────────────────────────────────────────────
        await gotoPage(page, 'Explore');
        await expect(chartSvg(page)).toBeVisible();
        await expect.poll(() => matchedRows(page)).toBeGreaterThan(0);
        const allRows = await matchedRows(page);
        const team = await pickFirstTeam(page);
        const teamCode = team.split(' ')[0]!;
        if (v.id === 'synthetic') expect(teamCode).toBe('612');
        await filterWeeks(page, '2026-W10', '2026-W40');
        await expect
          .poll(() => filterChips(page))
          .toEqual(
            expect.arrayContaining([
              'Remove filter Weeks 2026-W10 – 2026-W40',
              expect.stringMatching(new RegExp(`^Remove filter Teams: ${teamCode}`)),
            ]),
          );
        await expect(page).toHaveURL(/[?&]f=/);
        await expect.poll(() => matchedRows(page)).toBeLessThan(allRows);
        const filteredRows = await matchedRows(page);

        // ── 3. Build "Planned vs Actual – shaded gap" from the gallery ───────────────────────────
        const gallery = page.getByRole('group', { name: 'Recommended chart types' });
        await gallery.getByRole('button', { name: /^Line\b/ }).click();
        await expect(page.getByRole('combobox', { name: 'Chart type' })).toHaveValue('line');
        await expect(chartSvg(page).locator('[data-role="band"]')).toHaveCount(0);
        const shaded = gallery.getByRole('button', { name: /^Planned vs Actual – shaded gap/ });
        await expect(gallery.getByRole('button').first()).toHaveAccessibleName(
          /^Planned vs Actual – shaded gap/,
        );
        await shaded.click();
        await expect(shaded).toHaveAttribute('aria-pressed', 'true');
        const svg = chartSvg(page);
        await expect(svg.locator('polygon[data-role="band"]').first()).toBeAttached();
        await expect(svg.locator('path[id$="-series-planned-line"]')).toHaveCount(1);
        await expect(svg.locator('path[id$="-series-actual-line"]')).toHaveCount(1);
        await expect.poll(() => matchedRows(page)).toBe(filteredRows);

        // ── 4. Style it in the inspector: title font + planned series colour ─────────────────────
        const inspector = page.getByRole('complementary', { name: 'Chart' });
        await svg.locator('[data-role="title"]').dispatchEvent('click'); // a click on the element itself (its bbox centre may lie on another mark)
        await expect(inspector.getByRole('heading', { name: 'Format: Chart title' })).toBeVisible();
        const titleRegion = inspector.getByRole('region', { name: 'Chart title' });
        await titleRegion.getByRole('spinbutton', { name: 'Size' }).fill('22');
        await titleRegion.getByRole('spinbutton', { name: 'Size' }).press('Tab');
        await titleRegion.getByRole('combobox', { name: 'Weight' }).selectOption('700');
        await titleRegion.getByRole('combobox', { name: 'Family' }).selectOption('Inter');
        await expect(svg.locator('[data-role="title"]')).toHaveAttribute('font-size', '22');
        await expect(svg.locator('[data-role="title"]')).toHaveAttribute('font-weight', '700');
        await svg.locator('path[id$="-series-planned-line"]').dispatchEvent('click'); // a click on the element itself (its bbox centre may lie on another mark)
        await expect(
          inspector.getByRole('heading', { name: 'Format: Series planned' }),
        ).toBeVisible();
        const colour = inspector.getByRole('textbox', { name: 'Line colour (CSS colour)' }).first();
        await colour.fill('#7b2cbf');
        await colour.press('Enter');
        await expect(svg.locator('path[id$="-series-planned-line"]')).toHaveAttribute(
          'stroke',
          '#7b2cbf',
        );
        // The shaded-gap band colours (options.shadedGap.aboveColor/belowColor) are only editable when the inspector
        // selection is the whole chart ("chart" element) – the app offers no way to select it yet (see TESTING.md).
        testInfo.annotations.push({
          type: 'gap',
          description:
            'Band colour: no UI hook to select the "chart" element (family options) in Explore.',
        });

        // ── 5. Save as template (backend when running) ───────────────────────────────────────────
        const templateName = `E2E ${v.id} template ${Date.now().toString(36)}`;
        await page
          .getByRole('toolbar', { name: 'Chart actions' })
          .getByRole('button', { name: 'Save as template' })
          .click();
        const saveDlg = page.getByRole('dialog', { name: 'Save as template' });
        await saveDlg.getByRole('textbox', { name: 'Name' }).fill(templateName);
        await saveDlg.getByRole('button', { name: 'Save' }).click();
        await expect(
          page.getByRole('region', { name: 'Notifications' }).getByText('Template saved'),
        ).toBeVisible();
        if (WITH_BACKEND) {
          const res = await page.request.get(
            `/api/definitions?type=template&q=${encodeURIComponent(templateName)}&includeBody=true`,
          );
          expect(res.ok()).toBe(true);
          const list = (await res.json()) as { items: { name: string; body?: unknown }[] };
          const saved = list.items.find((i) => i.name === templateName);
          expect(saved, 'template stored by the backend').toBeTruthy();
          const body = JSON.stringify(saved!.body);
          expect(body).toContain('#7b2cbf');
          expect(looksLikeRowData(saved!.body)).toBe(false);
        }

        // Before-state of the chart.
        const plannedPathBefore = await svg
          .locator('path[id$="-series-planned-line"]')
          .getAttribute('d');
        const ticksBefore = await yTickLabels(page);

        // ── 6. Reload against a MODIFIED upload ──────────────────────────────────────────────────
        const modName = basename(v.files.pva).replace(/\.xlsx$/, '-modified.xlsx');
        const mod = await modifyPvaWorkbook(v.files.pva, tmp, modName);
        expect(mod.changedCells).toBeGreaterThan(0);
        await uploadFiles(page, [mod.path]);
        await expect(
          uploadReport(page).getByRole('region', { name: `Parse report for ${modName}` }),
        ).toBeVisible({ timeout: 120_000 });
        await waitForParseReport(page, 240_000);
        await closeParseReport(page);
        await expect(page.getByRole('combobox', { name: 'Dataset' })).toContainText(modName);

        await gotoPage(page, 'Templates');
        const card = page
          .getByRole('article')
          .filter({ has: page.getByRole('heading', { name: templateName, exact: true }) });
        await expect(card).toHaveCount(1);
        await card.getByRole('button', { name: 'Apply' }).click();
        await expect(page).toHaveURL(/#\/explore/);
        const svg2 = chartSvg(page);
        await expect(svg2.locator('polygon[data-role="band"]').first()).toBeAttached();
        await expect
          .poll(() => svg2.locator('path[id$="-series-planned-line"]').getAttribute('d'), {
            message: 'planned line redrawn from the modified data',
          })
          .not.toBe(plannedPathBefore);
        const ticksAfter = await yTickLabels(page);
        expect(ticksAfter).not.toEqual(ticksBefore);
        const maxTick = (t: string[]): number =>
          Math.max(
            ...t
              .map((s) => Number(s.replace(/[^\d.-]/g, '')) * (/k$/i.test(s) ? 1000 : 1))
              .filter(Number.isFinite),
          );
        expect(
          maxTick(ticksAfter),
          `y range grows with Planned ×${mod.factor} + ${mod.offset}`,
        ).toBeGreaterThan(maxTick(ticksBefore));
        // The saved style came back with the template.
        await expect(svg2.locator('[data-role="title"]')).toHaveAttribute('font-size', '22');
        await expect(svg2.locator('[data-role="title"]')).toHaveAttribute('font-weight', '700');
        await expect(svg2.locator('path[id$="-series-planned-line"]')).toHaveAttribute(
          'stroke',
          '#7b2cbf',
        );
        expect(await filterChips(page)).toEqual(
          expect.arrayContaining(['Remove filter Weeks 2026-W10 – 2026-W40']),
        );
        const rowsNow = await matchedRows(page);
        const title = await page.getByRole('textbox', { name: 'Chart title' }).inputValue();
        const screenWidth = Number(await svg2.getAttribute('width'));

        // ── 7. Exports, reopened and verified ───────────────────────────────────────────────────
        const png1 = await exportFromExplore(page, 'PNG (1×)');
        const png2 = await exportFromExplore(page, 'PNG (2×)');
        const i1 = await verifyPng(png1.bytes);
        const i2 = await verifyPng(png2.bytes);
        expect(png1.name).toMatch(/\.png$/);
        expect(i1.width).toBe(screenWidth);
        expect(i2.width).toBe(i1.width * 2);
        expect(i2.height).toBe(i1.height * 2);
        expect(i1.text['Dataset']).toContain(modName.replace(/\.xlsx$/, ''));
        expect(i1.text['Filters']).toContain('2026-W10');

        const svgFile = await exportFromExplore(page, 'SVG (fonts embedded)');
        const s = verifySvg(new TextDecoder().decode(svgFile.bytes));
        expect(s.width).toBe(screenWidth);
        expect(s.embeddedFonts).toBeGreaterThan(0);
        expect(s.texts).toContain(title);
        expect(s.provenance['filters'] ?? '').toContain('2026-W10');

        const pptx = await exportFromExplore(page, 'PowerPoint slide');
        const p = await verifyPptx(pptx.bytes);
        expect(p.slideCount).toBe(1);
        expect(p.slideTexts[0]).toContain(title);
        expect(p.pictureCounts[0]).toBeGreaterThanOrEqual(1);

        const xlsx = await exportFromExplore(page, /Filtered data/);
        const x = await verifyXlsx(xlsx.bytes);
        const sheetNames = x.sheets.map((sh) => sh.name);
        expect(sheetNames).toEqual(
          expect.arrayContaining(['Data', 'Check register', 'Export info']),
        );
        const data = x.sheets.find((sh) => sh.name === 'Data')!;
        expect(data.rowCount - 1, 'Excel data rows = rows matched by the filters').toBe(rowsNow);
        expect(data.frozen?.ySplit).toBe(1);
        expect(x.sheets.find((sh) => sh.name === 'Check register')!.rowCount).toBeGreaterThan(1);

        // Report PDF (and report PowerPoint) with the current chart.
        await gotoPage(page, 'Reports');
        await page
          .getByRole('toolbar', { name: 'Report items' })
          .getByRole('button', { name: 'Add chart' })
          .click();
        await page.getByRole('menuitem', { name: /^Current Explore chart/ }).click();
        const pagesText = await page.getByText(/page(s)? in the output/).innerText();
        const pageCount = Number(/(\d+)/.exec(pagesText)?.[1] ?? 0);
        expect(pageCount).toBeGreaterThanOrEqual(1);
        await expect(
          page
            .getByRole('region', { name: 'Report preview' })
            .getByTestId('engine-chart')
            .locator('svg')
            .first(),
        ).toBeVisible();
        const pdf = await captureDownload(page, () =>
          page
            .getByRole('toolbar', { name: 'Report items' })
            .getByRole('button', { name: 'PDF' })
            .click(),
        );
        const pd = await verifyPdf(pdf.bytes);
        expect(pd.pageCount).toBe(pageCount);
        expect(pd.text).toContain(title);
        expect(String(pd.info['Keywords'] ?? '')).toContain('dataset=');
        const rp = await captureDownload(page, () =>
          page
            .getByRole('toolbar', { name: 'Report items' })
            .getByRole('button', { name: 'PowerPoint' })
            .click(),
        );
        expect((await verifyPptx(rp.bytes)).slideCount).toBe(pageCount);

        // ── 8. Nothing broke along the way (under the backend's CSP when it runs) ────────────────
        expect(await cspViolations(page)).toEqual([]);
        expect(problems.csp).toEqual([]);
        expect(
          problems.console.filter(
            (m) => !/Failed to load resource: the server responded with a status of 404/.test(m),
          ),
        ).toEqual([]);
      } finally {
        rmSync(tmp, { recursive: true, force: true });
      }
    });
  });
}
