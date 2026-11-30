/**
 * Golden test: the real Planned vs Actual workbook (company data, never committed). Asserts the parse
 * facts of DATA_DICTIONARY §1.4–1.6/§2.1 and docs/research/golden/pva-*.json. Skips with a message
 * when sample-data/ is absent; the synthetic twin is test/fixtures.test.ts.
 */
import { describe, expect, it } from 'vitest';
import type {
  CellKind,
  DatasetBundle,
  FactPsr,
  FactWeekly,
  PvaWorkbookStructure,
} from '@chartmaker/contracts';
import { golden, goldenAvailable, loadGolden, SKIP_MESSAGE } from '../support/golden';
import { pvaSlotAudit } from '../../src/pva/audit';

const available = goldenAvailable();
if (!available) process.stderr.write(`[data-engine golden] ${SKIP_MESSAGE}\n`);

interface TeamSheetGolden {
  sub_team_blocks: number;
  block_header_rows: number[];
  all_tables_header_row: number;
  week_columns: string;
  week_label_traps: {
    header_row: number;
    title: string;
    missing_labels: number[];
    cells: string;
  }[];
  scode_cell_kinds: { Planned: Record<string, number>; Actual: Record<string, number> };
  block_total_hardcoded_cells: string[];
}

const KIND_MAP: Record<string, CellKind> = {
  zero: 'zero',
  pos: 'number',
  blank: 'blank',
  neg: 'negative',
  na: 'na',
};

describe.skipIf(!available)(`PvA workbook golden${available ? '' : ` – ${SKIP_MESSAGE}`}`, () => {
  // describe bodies run during collection even when skipped: keep top-level access null-safe
  const g = available ? loadGolden('pva') : null;
  const pva = g?.pva?.bundle as DatasetBundle;
  const rows = pva?.tables.fact_weekly as FactWeekly[];
  const psr = pva?.tables.fact_psr as FactPsr[];
  const structure = pva?.structure.pva as PvaWorkbookStructure;
  const teamGolden = golden<Record<string, TeamSheetGolden>>('pva-team-sheets.json');

  it('detects the workbook and its ten team sheets', () => {
    expect(pva.meta.kind).toBe('pva-workbook');
    expect(pva.meta.detection.confidence).toBe(1);
    expect(pva.meta.detection.tableNames).toContain('RawData');
    expect(
      pva.report.sheets.filter((s) => s.role === 'pva-team-sheet').map((s) => s.sheet),
    ).toEqual(['610', '620', '630', '640', '650', '660', '670', '680', '690', '700']);
    expect(pva.meta.reportWeekRange).toEqual({ first: 1, last: 45 });
    expect(pva.meta.isoWeekRange).toEqual({ first: '2025-W52', last: '2026-W45' });
    expect(pva.meta.dataDate).toBe('2026-11-08');
  });

  it('locates every block by pattern with the documented header rows and widths', () => {
    for (const [sheet, tg] of Object.entries(teamGolden)) {
      const blocks = structure.blocks.filter((b) => b.sheet === sheet);
      const subs = blocks.filter((b) => !b.isAllTables);
      expect(subs.length, sheet).toBe(tg.sub_team_blocks);
      expect(
        subs.map((b) => Number(b.sourceRef.range!.match(/^B(\d+)/)![1])),
        sheet,
      ).toEqual(tg.block_header_rows);
      const all = blocks.filter((b) => b.isAllTables);
      expect(all.length).toBe(1);
      expect(Number(all[0]!.sourceRef.range!.match(/^B(\d+)/)![1])).toBe(tg.all_tables_header_row);
      const width = Number(/\((\d+)\)/.exec(tg.week_columns)![1]);
      for (const b of subs) expect(b.header.length, `${sheet} ${b.title}`).toBe(width);
      expect(all[0]!.reportedRows.map((r) => r.label)).toEqual([
        'Total Planned',
        'Total Actual',
        'Cumulative Planned',
        'Cumulative Actual',
      ]);
    }
    expect(structure.blocks.filter((b) => !b.isAllTables)).toHaveLength(86);
    expect(structure.blocks.filter((b) => b.sheet === '700' && !b.isAllTables)).toHaveLength(24);
  });

  it('maps values by header label: 610/620 positions 42..50 are labelled 44..52, reports 42/43 missing', () => {
    for (const sheet of ['610', '620']) {
      const traps = teamGolden[sheet]!.week_label_traps.filter((t) => !/ALL TABLES/.test(t.title));
      const subs = structure.blocks.filter((b) => b.sheet === sheet && !b.isAllTables);
      expect(subs).toHaveLength(traps.length);
      for (const b of subs) {
        const mism = b.header.filter((h) => h.reportIndex !== h.position);
        expect(mism.map((h) => h.position)).toEqual([42, 43, 44, 45, 46, 47, 48, 49, 50]);
        expect(mism.map((h) => h.reportIndex)).toEqual([44, 45, 46, 47, 48, 49, 50, 51, 52]);
      }
      const sheetRows = rows.filter((r) => r.teamSheet === sheet);
      expect(sheetRows.some((r) => r.reportIndex === 42 || r.reportIndex === 43)).toBe(false);
      expect(
        sheetRows
          .filter((r) => r.position === 42)
          .every((r) => r.reportIndex === 44 && r.isLabelPositionMismatch),
      ).toBe(true);
      expect(
        pva.report.warnings.some(
          (w) =>
            w.code === 'report-weeks-missing' &&
            w.message.includes(`Sheet ${sheet}: report weeks 42, 43`),
        ),
      ).toBe(true);
    }
    for (const sheet of ['630', '640', '650', '660', '670', '680', '690', '700']) {
      expect(
        rows.filter((r) => r.teamSheet === sheet).every((r) => r.reportIndex === r.position),
      ).toBe(true);
    }
    // 610 E9 example: 612, S037, week 2 → Planned 10, Actual 11
    const e9 = rows.find((r) => r.teamSheet === '610' && r.sourceRef.range === 'E9:E10')!;
    expect(e9).toMatchObject({
      team: '612',
      hull: 'S037',
      reportIndex: 2,
      planned: 10,
      actual: 11,
      isoWeek: '2026-W02',
    });
  });

  it('classifies every S-code slot exactly as the census (blank/0/>0/<0 per sheet)', () => {
    for (const [sheet, tg] of Object.entries(teamGolden)) {
      const summary = pva.report.sheets.find((s) => s.sheet === sheet)!;
      const expected: Partial<Record<CellKind, number>> = {};
      for (const m of ['Planned', 'Actual'] as const) {
        for (const [k, n] of Object.entries(tg.scode_cell_kinds[m])) {
          const kind = KIND_MAP[k]!;
          expected[kind] = (expected[kind] ?? 0) + n;
        }
      }
      for (const [k, n] of Object.entries(expected))
        expect(summary.cellKindCounts?.[k as CellKind], `${sheet} ${k}`).toBe(n);
      expect(summary.cellKindCounts?.na ?? 0).toBe(0);
      expect(summary.cellKindCounts?.['value-error'] ?? 0).toBe(0);
      expect(summary.cellKindCounts?.text ?? 0).toBe(0);
    }
    // sheet 700: no Actuals at all
    expect(rows.filter((r) => r.teamSheet === '700').every((r) => r.rawActual === 'blank')).toBe(
      true,
    );
    expect(
      pva.report.warnings.some((w) => w.code === 'no-actuals' && w.message.includes('700')),
    ).toBe(true);
  });

  it('records #N/A totals, the 9 broken #VALUE! KPI cells and hard-coded total cells', () => {
    const kpi = structure.kpiCells;
    expect(kpi.filter((k) => k.kind === 'value-error').map((k) => `${k.sheet}!${k.cell}`)).toEqual([
      '610!BH9',
      '620!BH9',
      '630!BJ9',
      '640!BJ9',
      '650!BJ9',
      '660!BJ9',
      '670!BJ9',
      '680!BJ9',
      '690!BJ9',
    ]);
    expect(kpi.every((k) => k.kind !== 'value-error' || /SUMPRODUCT/.test(k.formula ?? ''))).toBe(
      true,
    );
    expect(kpi.find((k) => k.sheet === '700')?.kind).toBe('text');
    // #N/A only in total rows: 610 has 56/56 in block totals
    const t610 = structure.blocks
      .filter((b) => b.sheet === '610' && !b.isAllTables)
      .flatMap((b) => b.reportedRows);
    const na = (m: string) =>
      t610
        .filter((r) => r.measure === m)
        .reduce((n, r) => n + Object.values(r.kindsByReport).filter((k) => k === 'na').length, 0);
    expect(na('planned')).toBe(56);
    expect(na('actual')).toBe(56);
    const allTables610 = structure.blocks.find((b) => b.sheet === '610' && b.isAllTables)!;
    for (const r of allTables610.reportedRows)
      expect(Object.values(r.kindsByReport).filter((k) => k === 'na')).toHaveLength(7);
    for (const [sheet, tg] of Object.entries(teamGolden)) {
      const w = pva.report.warnings.find(
        (x) => x.code === 'hardcoded-total' && x.message.startsWith(`Sheet ${sheet}:`),
      );
      expect(w?.count ?? 0, sheet).toBe(tg.block_total_hardcoded_cells.length);
    }
  });

  it('reconciles block totals with the sum of the S-code cells (0 differences)', () => {
    let checked = 0;
    for (const b of structure.blocks.filter((x) => !x.isAllTables)) {
      const bRows = rows.filter((r) => r.teamSheet === b.sheet && r.workstream === b.title);
      for (const rr of b.reportedRows) {
        for (const [idx, v] of Object.entries(rr.valuesByReport)) {
          if (v === null) continue;
          const sum = bRows
            .filter((r) => r.reportIndex === Number(idx))
            .reduce((s, r) => s + ((rr.measure === 'planned' ? r.planned : r.actual) ?? 0), 0);
          expect(Math.abs(sum - v), `${b.sheet} ${b.title} ${rr.label} ${idx}`).toBeLessThanOrEqual(
            0.5,
          );
          checked++;
        }
      }
    }
    expect(checked).toBeGreaterThan(5000);
  });

  it('Planned = Period Progress and Actual = Period Actual on every cell (by label: 13,797 / 0 and 10,859 / 0)', () => {
    const idx = new Map<string, FactPsr[]>();
    for (const p of psr) {
      if (p.level !== 'Code') continue;
      const k = `${p.reportIndex}|${p.ship}|${p.code}`;
      const l = idx.get(k);
      if (l) l.push(p);
      else idx.set(k, [p]);
    }
    const stats = { pMatch: 0, pMis: 0, aMatch: 0, aMis: 0 };
    const check = (
      r: FactWeekly,
      v: number | null,
      field: 'periodProgress' | 'periodActual',
      which: 'p' | 'a',
    ): void => {
      if (v === null) return;
      const cands = idx.get(`${r.reportIndex}|${r.sourceProject}|${r.team}`) ?? [];
      if (cands.length === 0) return;
      const rv = cands.map((c) => c[field]);
      if (rv.some((x) => x === v)) stats[`${which}Match`]++;
      else if (!(rv.length === 1 && rv[0] === null && v === 0)) stats[`${which}Mis`]++;
    };
    for (const r of rows) {
      check(r, r.planned, 'periodProgress', 'p');
      check(r, r.actual, 'periodActual', 'a');
    }
    expect(stats).toEqual({ pMatch: 13797, pMis: 0, aMatch: 10859, aMis: 0 });
  });

  it('reproduces the Review headline totals from the cells (positional)', () => {
    const review = rows.filter((r) => r.teamSheet !== '700');
    const planned = review.reduce((s, r) => s + (r.planned ?? 0), 0);
    const worked = review.reduce((s, r) => s + (r.actual ?? 0), 0);
    expect(planned).toBe(2062590);
    expect(worked).toBe(1682592);
    const rv = structure.reviewSheet!;
    expect(rv.headline['PLANNED HOURS']).toBe(2062590);
    expect(rv.headline['WORKED HOURS']).toBe(1682592);
    expect(rv.headline['Planned / WORKED']).toBeCloseTo(1.225840845552576, 12);
    expect(rv.headline['RECENT Planned / WORKED · W40–43']).toBeCloseTo(0.8766611273054186, 12);
    // workbook-compatible "recent" = column positions 40–43
    const recent = review.filter((r) => r.position >= 40 && r.position <= 43);
    expect(recent.reduce((s, r) => s + (r.planned ?? 0), 0)).toBe(160898);
    expect(recent.reduce((s, r) => s + (r.actual ?? 0), 0)).toBe(183535);
  });

  it('audits 16,120 pair slots / 0 / 0 / 0 in the workbook-compatible positional view', () => {
    const wb = pvaSlotAudit(rows, structure.blocks, { mode: 'workbook' });
    expect(wb).toMatchObject({
      workstreams: 62,
      pairSlots: 16120,
      oneSidedBlanks: 0,
      internalGaps: 0,
      nonNumeric: 0,
      nonblankSlots: 11065,
    });
    const rep = pvaSlotAudit(rows, structure.blocks, { mode: 'report' });
    const g2 = golden<{
      slot_audit_report_mode: { internal_gaps: number; internal_gap_workstreams: string[] };
    }>('pva-review.json');
    expect(rep.internalGaps).toBe(g2.slot_audit_report_mode.internal_gaps);
    expect(rep.internalGapWorkstreams.length).toBe(
      g2.slot_audit_report_mode.internal_gap_workstreams.length,
    );
  });

  it('reads the workbook Review: 62 ratings with the documented distribution and every table', () => {
    const rv = structure.reviewSheet!;
    const counts: Record<string, number> = {};
    for (const r of rv.ratings) counts[r.rating] = (counts[r.rating] ?? 0) + 1;
    expect(counts).toEqual(
      golden<{ rating_counts: Record<string, number> }>('pva-review.json').rating_counts,
    );
    expect(rv.ratings.find((r) => r.workstream.startsWith('612'))).toMatchObject({
      sheet: '610',
      rating: 'Review',
      cell: 'G37',
    });
    expect(Object.fromEntries(Object.entries(rv.tables!).map(([k, v]) => [k, v.length]))).toEqual({
      sheets: 9,
      scodes: 5,
      workstreams: 62,
      weekly: 43,
      negativePairs: 54,
    });
    expect(rv.headline.auditText).toMatch(/^Numeric-slot inspection \| 16,120/);
  });

  it('builds the report calendar (45 entries) exactly as pva-calendar.json', () => {
    const cal = golden<{
      calendar: {
        report_index: number;
        report_week_label: string;
        iso_weeks: string[];
        report_date: string;
        ships_in_long_table: string[];
        code_rows: number;
        recovered_rows: number;
      }[];
    }>('pva-calendar.json').calendar;
    expect(structure.reportCalendar).toHaveLength(45);
    structure.reportCalendar.forEach((e, i) => {
      const c = cal[i]!;
      expect(e.reportIndex).toBe(c.report_index);
      expect(e.reportWeekLabel).toBe(c.report_week_label);
      expect(e.isoWeeks).toEqual(c.iso_weeks);
      expect(e.reportDate).toBe(c.report_date);
      expect(e.ships).toEqual(c.ships_in_long_table);
      expect(e.codeRows).toBe(c.code_rows);
      expect(e.recoveredRows).toBe(c.recovered_rows);
    });
    const w52 = pva.tables.dim_week.find((w) => w.key === '2025-W52')!;
    expect(w52).toMatchObject({
      reportIndex: 1,
      reportLabel: '2552 - 2601',
      reportDate: '2026-01-06',
    });
    expect(
      rows
        .filter((r) => r.reportIndex === 1)
        .every((r) => r.isoWeek === '2026-W01' && r.isoWeeksCovered.length === 2),
    ).toBe(true);
  });

  it('parses the PSR long table (34,108 rows) with levels, hierarchy keys and traps', () => {
    expect(psr).toHaveLength(34108);
    const lv: Record<string, number> = {};
    for (const p of psr) lv[p.level] = (lv[p.level] ?? 0) + 1;
    expect(lv).toEqual({ 'Yard Total': 264, Category: 2085, Group: 4890, Code: 26869 });
    expect(psr.filter((p) => p.reportDate === null)).toHaveLength(135);
    expect(psr.filter((p) => p.reportDate === null).every((p) => p.reportIndex === 40)).toBe(true);
    expect(psr.filter((p) => p.derived)).toHaveLength(10);
    expect(psr.filter((p) => p.periodActual !== null && p.periodActual < 0)).toHaveLength(89);
    expect(psr.filter((p) => p.periodProgress !== null && p.periodProgress < 0)).toHaveLength(155);
    expect(psr.filter((p) => p.periodProgress === null)).toHaveLength(0);
    const cls: Record<string, number> = {};
    for (const p of psr) if (p.class) cls[p.class] = (cls[p.class] ?? 0) + 1;
    expect(cls).toEqual({ Direct: 16391, Indirect: 7315, 'Fixed price': 4168 });
    expect(pva.report.warnings.find((w) => w.code === 'duplicate-key')?.count).toBe(14);
    // hierarchy keys: every Code/Group row's parent exists in the same report × ship
    const keys = new Set(psr.map((p) => `${p.reportIndex}|${p.ship}|${p.nodeKey}`));
    const orphans = psr.filter(
      (p) => p.parentKey !== null && !keys.has(`${p.reportIndex}|${p.ship}|${p.parentKey}`),
    );
    expect(orphans).toHaveLength(0);
    expect(new Set(psr.filter((p) => p.level === 'Category').map((p) => p.nodeKey))).toEqual(
      new Set(['C1', 'C3', 'C4', 'C6', 'C6D', 'C6I', 'C7', 'C8', 'C9']),
    );
  });

  it('builds the team master with name drift (PVA-25) and classes', () => {
    const drift = pva.tables.dim_team
      .filter((t) => t.hasNameDrift)
      .map((t) => t.code)
      .sort();
    expect(drift).toEqual(
      Object.keys(
        golden<{ name_drift_raw: Record<string, unknown> }>('pva-raw-checks.json').name_drift_raw,
      ).sort(),
    );
    const t = (c: string) => pva.tables.dim_team.find((x) => x.code === c)!;
    expect(t('612')).toMatchObject({
      name: 'General Services',
      family: '61',
      class: 'Direct',
      comparableForProductivity: true,
    });
    expect(t('693')).toMatchObject({ class: 'Indirect', comparableForProductivity: false });
    expect(t('610')).toMatchObject({ isSupervisor: true, comparableForProductivity: false });
    expect(t('711')).toMatchObject({ class: 'Fixed price', family: '71' });
    expect(pva.tables.dim_team).toHaveLength(
      golden<{ teams: unknown[] }>('pva-raw-checks.json').teams.length,
    );
    expect(pva.tables.dim_project.map((p) => p.key)).toEqual([
      'S035',
      'S036',
      'S037',
      'S038',
      'S040',
      'S041',
      'S042',
    ]);
    expect(pva.tables.dim_project.find((p) => p.key === 'S040')!.name).toBe(
      'CV3600 Aloha Class-L I',
    );
  });

  it('reports skipped sheets with reasons and uncached cumulative formulas', () => {
    const skipped = pva.report.items.filter((i) => i.action === 'skipped' && i.scope === 'sheet');
    expect(skipped.map((i) => i.reasonCode)).toEqual(
      expect.arrayContaining(['layout-only', 'charts-only', 'recomputed']),
    );
    const uncached = golden<{ formula_cells_without_cached_value: Record<string, number> }>(
      'pva-cumulative-sheets.json',
    ).formula_cells_without_cached_value;
    for (const [sheet, n] of Object.entries(uncached)) {
      expect(
        pva.report.warnings.find(
          (w) => w.code === 'uncached-formula' && w.message.startsWith(sheet),
        )?.count,
        sheet,
      ).toBe(n);
    }
  });
});
