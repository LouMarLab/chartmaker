/**
 * Synthetic-fixture twins of the golden tests (always run): small workbooks written by
 * fixtures/data-engine/gen/generate.ts that reproduce every layout and trap of the real sources.
 */
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import type { CellKind, DatasetBundle } from '@chartmaker/contracts';
import { readUpload, readUploadDetailed, UnrecognisedFileError } from '../src/read-upload';
import { DataEngine } from '../src/engine';
import { pvaSlotAudit } from '../src/pva/audit';

const dir = resolve(dirname(fileURLToPath(import.meta.url)), '../../../fixtures/data-engine');
const bytes = (name: string): Uint8Array =>
  new Uint8Array(readFileSync(resolve(dir, `${name}.xlsx`)));
const expected = <T = Record<string, unknown>>(name: string): T =>
  JSON.parse(readFileSync(resolve(dir, `${name}.expected.json`), 'utf8')) as T;
const opts = { uploadedAt: '2026-11-30T09:00:00Z' };

interface SheetExp {
  blocks: number;
  rows: number;
  planned: number;
  actual: number;
  census: Record<CellKind, number>;
  hardcoded: number;
  width: number;
}

describe('PvA fixture (pva-mini.xlsx)', () => {
  const exp = expected<
    Record<string, SheetExp> & {
      psr: {
        rows: number;
        levels: Record<string, number>;
        duplicateKeys: number;
        derived: number;
        shipsByReport: Record<string, string[]>;
      };
    }
  >('pva-mini');
  const [b] = readUpload(bytes('pva-mini'), 'pva-mini.xlsx', opts) as [DatasetBundle];
  const rows = b.tables.fact_weekly!;
  const pva = b.structure.pva!;

  it('detects the workbook and reads each team sheet as expected', () => {
    expect(b.meta.kind).toBe('pva-workbook');
    for (const sheet of ['610', '690', '700']) {
      const e = exp[sheet]!;
      const r = rows.filter((x) => x.teamSheet === sheet);
      expect(r, sheet).toHaveLength(e.rows);
      expect(r.reduce((s, x) => s + (x.planned ?? 0), 0)).toBe(e.planned);
      expect(r.reduce((s, x) => s + (x.actual ?? 0), 0)).toBe(e.actual);
      const summary = b.report.sheets.find((s) => s.sheet === sheet)!;
      expect(summary.cellKindCounts).toEqual(e.census);
      const subs = pva.blocks.filter((x) => x.sheet === sheet && !x.isAllTables);
      expect(subs).toHaveLength(e.blocks);
      expect(subs.every((x) => x.header.length === e.width)).toBe(true);
    }
  });

  it('maps by header label on the 610 layout and reports the missing weeks', () => {
    const r610 = rows.filter((x) => x.teamSheet === '610');
    expect(r610.some((x) => x.reportIndex === 42 || x.reportIndex === 43)).toBe(false);
    expect(
      r610
        .filter((x) => x.position === 42)
        .every((x) => x.reportIndex === 44 && x.isLabelPositionMismatch),
    ).toBe(true);
    expect(b.report.warnings.find((w) => w.code === 'report-weeks-missing')!.message).toContain(
      '42, 43',
    );
    expect(b.report.warnings.find((w) => w.code === 'hardcoded-total')!.count).toBe(
      exp['610']!.hardcoded,
    );
    const audit = pvaSlotAudit(rows, pva.blocks, { mode: 'report', sheets: ['610'] });
    expect(audit.internalGaps).toBeGreaterThan(0);
    const wb = pvaSlotAudit(rows, pva.blocks, { mode: 'workbook', sheets: ['610'] });
    expect(wb.internalGaps).toBe(0);
    expect(wb.pairSlots).toBe(2 * 5 * 52);
  });

  it('handles blanks, the 690 first block at row 3, unrecognised and duplicated rows, text and errors in slots', () => {
    const s036 = rows.filter((x) => x.sourceProject === 'S036' && x.reportIndex > 37);
    expect(s036.every((x) => x.isBlankPlanned && x.isBlankActual)).toBe(true);
    const s042 = rows.filter((x) => x.sourceProject === 'S042' && x.reportIndex < 20);
    expect(s042.every((x) => x.rawPlanned === 'blank')).toBe(true);
    expect(pva.blocks.find((x) => x.sheet === '690' && !x.isAllTables)!.sourceRef.range).toMatch(
      /^B3:/,
    );
    const b697 = pva.blocks.find((x) => x.title.startsWith('697'))!;
    expect(b697.skipped[0]!.reason).toMatch(/duplicate S-code/);
    expect(pva.blocks.find((x) => x.title.startsWith('693'))!.skipped[0]!.reason).toMatch(
      /unrecognised row/,
    );
    const text = rows.find((x) => x.rawPlanned === 'text')!;
    expect(text).toMatchObject({
      planned: null,
      rawPlannedText: 'n.a.',
      team: '697',
      hull: 'S037',
      reportIndex: 5,
    });
    const err = rows.find((x) => x.rawActual === 'value-error')!;
    expect(err).toMatchObject({ actual: null, rawActualText: '#VALUE!' });
    expect(rows.filter((x) => x.teamSheet === '700').every((x) => x.rawActual === 'blank')).toBe(
      true,
    );
    // the duplicated S037 rows (999) were not read
    expect(rows.some((x) => x.planned === 999)).toBe(false);
  });

  it('keeps ALL TABLES, #N/A totals and KPI cells as structure facts', () => {
    const at = pva.blocks.filter((x) => x.isAllTables);
    expect(at.map((x) => x.sheet)).toEqual(['610', '690', '700']);
    expect(at[0]!.header[43]!.label).toBe('Week 46');
    expect(at[0]!.reportedRows).toHaveLength(4);
    const totals = pva.blocks.find((x) => x.title.startsWith('612'))!.reportedRows;
    expect(totals.map((r) => r.measure)).toEqual(['planned', 'actual']);
    expect(Object.values(totals[0]!.kindsByReport)).toContain('na');
    expect(pva.kpiCells.map((k) => `${k.sheet}!${k.cell}:${k.kind}`)).toEqual([
      '610!BH9:value-error',
      '690!BJ9:value-error',
      '700!BJ9:text',
    ]);
    expect(pva.kpiCells[0]!.formula).toMatch(/SUMPRODUCT/);
  });

  it('parses the PSR with the side-table calendar and Planned = Period Progress', () => {
    const psr = b.tables.fact_psr!;
    expect(psr).toHaveLength(exp.psr.rows);
    const lv: Record<string, number> = {};
    for (const p of psr) lv[p.level] = (lv[p.level] ?? 0) + 1;
    expect(lv).toEqual(exp.psr.levels);
    expect(psr.filter((p) => p.derived)).toHaveLength(exp.psr.derived);
    expect(b.report.warnings.find((w) => w.code === 'duplicate-key')!.count).toBe(
      exp.psr.duplicateKeys,
    );
    expect(psr.filter((p) => p.reportDate === null).every((p) => p.reportIndex === 40)).toBe(true);
    expect(pva.reportCalendar).toHaveLength(45);
    expect(pva.reportCalendar[0]).toMatchObject({
      reportWeekLabel: '2552 - 2601',
      isoWeeks: ['2025-W52', '2026-W01'],
      reportDate: '2026-01-06',
    });
    expect(pva.reportCalendar[39]!.ships).toEqual(exp.psr.shipsByReport['40']);
    const derived = psr.find((p) => p.derived)!;
    expect(derived).toMatchObject({ nodeKey: 'C7/753', parentKey: 'C7', groupNo: '74' });
    const keys = new Set(psr.map((p) => `${p.reportIndex}|${p.ship}|${p.nodeKey}`));
    expect(
      psr.every(
        (p) => p.parentKey === null || keys.has(`${p.reportIndex}|${p.ship}|${p.parentKey}`),
      ),
    ).toBe(true);
    let matches = 0;
    let mismatches = 0;
    for (const r of rows.filter((x) => x.teamSheet === '610')) {
      const p = psr.find(
        (x) =>
          x.level === 'Code' &&
          x.reportIndex === r.reportIndex &&
          x.ship === r.sourceProject &&
          x.code === r.team,
      );
      if (!p || r.planned === null) continue;
      if (p.periodProgress === r.planned) matches++;
      else mismatches++;
    }
    expect(matches).toBeGreaterThan(300);
    expect(mismatches).toBe(0);
  });

  it('builds team master (drift), projects, weeks and the Review reference values', () => {
    const t612 = b.tables.dim_team.find((t) => t.code === '612')!;
    expect(t612).toMatchObject({
      name: 'General Services',
      hasNameDrift: true,
      class: 'Direct',
      department: '6100',
      familyName: 'Outfitting',
    });
    expect(b.tables.dim_team.find((t) => t.code === '699')).toMatchObject({ class: 'Indirect' });
    expect(b.tables.dim_project.map((p) => p.key)).toEqual([
      'S036',
      'S037',
      'S040',
      'S041',
      'S042',
    ]);
    expect(b.tables.dim_week[0]).toMatchObject({ key: '2025-W52', reportIndex: 1 });
    const rv = pva.reviewSheet!;
    expect(rv.ratings).toEqual([
      { sheet: '610', workstream: '612 - General Services', rating: 'Review', cell: 'G37' },
      { sheet: '610', workstream: '613 - Deckhouse Outfitting', rating: 'Good', cell: 'G38' },
    ]);
    expect(rv.headline).toMatchObject({
      'PLANNED HOURS': 123,
      'WORKED HOURS': 456,
      'total:L39': 10,
    });
    expect(rv.headline.timingText).toMatch(/^TIMING/);
    expect(b.report.warnings.find((w) => w.code === 'uncached-formula')!.count).toBe(2);
  });

  it('emits dense rows on request', () => {
    const [dense] = readUpload(bytes('pva-mini'), 'pva-mini.xlsx', {
      ...opts,
      dense: true,
      psrWeekly: true,
    });
    const r = dense!.tables.fact_weekly!;
    expect(r.filter((x) => x.source === 'pva-team-sheet')).toHaveLength(
      2 * 5 * 50 + 2 * 5 * 52 + 5 * 52,
    );
    expect(r.filter((x) => x.source === 'psr-raw').length).toBeGreaterThan(0);
    expect(r.find((x) => x.reportIndex === 52 && x.teamSheet === '690')!.isoWeek).toBe('2026-W52');
  });
});

describe('PSR-only fixture (psr-only.xlsx)', () => {
  it('is a psr-raw dataset with the calendar from long-table labels and weekly rows from Code rows', () => {
    const [b] = readUpload(bytes('psr-only'), 'psr-only.xlsx', opts) as [DatasetBundle];
    expect(b.meta.kind).toBe('psr-raw');
    const cal = b.structure.pva!.reportCalendar;
    expect(cal).toHaveLength(45);
    expect(cal[0]!.isoWeeks).toEqual(['2025-W52', '2026-W01']);
    expect(cal[39]!.reportDate).toBeNull();
    const w = b.tables.fact_weekly!;
    expect(w.every((r) => r.source === 'psr-raw' && r.hull !== 'ALL')).toBe(true);
    expect(w.find((r) => r.team === '612' && r.reportIndex === 2)).toMatchObject({
      workstream: '612 - General Services',
      isoWeek: '2026-W02',
    });
    expect(b.meta.reportWeekRange).toEqual({ first: 1, last: 45 });
  });
});

describe('P6 fixtures (p6-queries.xlsx, rebalancing-mini.xlsx)', () => {
  const exp = expected<{
    assignments: number;
    history: number;
    dataDate: string;
    overdue: number;
    remaining600s: number;
    afterDataDate: number;
    negativeHistory: number;
    countedRows: number;
  }>('p6-queries');
  const parsed = readUploadDetailed(bytes('p6-queries'), 'p6-queries.xlsx', opts);
  const asg = parsed[0]!.bundle;
  const hist = parsed[1]!.bundle;

  it('yields two datasets with the data date shared from Query2', () => {
    expect(parsed.map((p) => p.bundle.meta.kind)).toEqual(['p6-assignments', 'p6-history']);
    expect(asg.tables.fact_assignment).toHaveLength(exp.assignments);
    expect(hist.tables.fact_history).toHaveLength(exp.history);
    expect(asg.meta.dataDate).toBe(exp.dataDate);
    expect(hist.meta.dataDate).toBe(exp.dataDate);
    expect(hist.tables.fact_history!.filter((r) => r.isAfterDataDate)).toHaveLength(
      exp.afterDataDate,
    );
    expect(hist.tables.fact_history!.filter((r) => r.actualHrs < 0)).toHaveLength(
      exp.negativeHistory,
    );
    expect(hist.tables.fact_history!.filter((r) => r.isCountedHull)).toHaveLength(exp.countedRows);
    expect(asg.meta.id).not.toBe(hist.meta.id);
  });

  it('derives assignment fields (overdue by calendar day, first week, float weeks, WBS, departments)', () => {
    const a = asg.tables.fact_assignment!;
    expect(a.filter((r) => r.isOverdue)).toHaveLength(exp.overdue);
    expect(a.filter((r) => r.isSixHundreds).reduce((s, r) => s + r.remainingHrs, 0)).toBe(
      exp.remaining600s,
    );
    const ip = a.find((r) => r.taskrsrcId === 101)!;
    expect(ip.growthPct).toBeCloseTo(0.2, 12);
    expect(ip).toMatchObject({
      isOverdue: true,
      isFirstWeek: true,
      eac: 120,
      vac: -20,
      floatWeeks: 2,
      family: '61',
      expectedDepartment: '6100',
      nameBracketCode: '6100',
      wbsLevels: ['S.040', '07', 'Z01', 'DCNS', 'OUT', '00'],
      remainingDurationDays: 2,
      slippageDays: 0,
    });
    const dep = a.find((r) => r.taskrsrcId === 102)!;
    expect(dep).toMatchObject({
      team: '6100',
      isDepartmentCode: true,
      department: null,
      growthPct: null,
      floatWeeks: null,
      activityId: '20001',
      isOverdue: false,
    });
    expect(a.find((r) => r.taskrsrcId === 104)!.floatWeeks).toBe(2);
    expect(a.find((r) => r.taskrsrcId === 103)).toMatchObject({
      status: 'Completed',
      remainingStart: null,
      isOverdue: false,
    });
    expect(
      asg.report.warnings.find((w) => w.code === 'date-without-format')!.count,
    ).toBeGreaterThan(0);
    expect(asg.tables.dim_wbs!.find((w) => w.path === 'S.041.07.ZOO')).toMatchObject({
      depth: 3,
      code: 'ZOO',
      parentPath: 'S.041.07',
    });
  });

  it('computes growth vs budget as a ratio of sums and sorts team codes numerically (twin of the golden CM-01 test)', () => {
    const engine = new DataEngine();
    engine.addDatasets([asg]);
    const a = asg.tables.fact_assignment!;
    for (const agg of ['sum', 'avg', 'max'] as const) {
      const res = engine.querySync({
        datasetIds: [asg.meta.id],
        table: 'fact_assignment',
        filters: [],
        groupBy: [{ field: 'team' }],
        measures: [
          { as: 'g', agg, field: 'growthPct' },
          { as: 'h', agg: 'sum', field: 'growthHrs' },
        ],
      });
      const teams = res.columns[0] as string[];
      teams.forEach((t, k) => {
        const mine = a.filter((r) => r.team === t);
        const eac = mine.reduce((x, r) => x + r.eac, 0);
        const budget = mine.reduce((x, r) => x + r.budgetHrs, 0);
        const g = (res.columns[1] as Float64Array)[k]!;
        if (budget === 0) expect(Number.isNaN(g) || res.fields[1]!.nullMask?.[k] === 1).toBe(true);
        else expect(g).toBeCloseTo(eac / budget - 1, 9);
        expect((res.columns[2] as Float64Array)[k]).toBeCloseTo(eac - budget, 9);
      });
      expect(res.fields[1]).toMatchObject({ unit: 'fraction', label: 'Growth vs budget (%)' });
      const codes = teams.filter((t) => /^\d+$/.test(t));
      expect(codes).toEqual([...codes].sort((x, y) => Number(x) - Number(y)));
    }
  });

  it('matches history columns by header (reordered + extra column) and finds content duplicates', () => {
    expect(hist.report.warnings.map((w) => w.code)).toEqual(
      expect.arrayContaining(['extra-column', 'reordered-columns']),
    );
    const p = (raw: string) => hist.tables.dim_project.find((d) => d.aliases.includes(raw))!;
    expect(p('S.041-1')).toMatchObject({ isCopy: true, duplicateOf: 'S.041' });
    expect(p('ST01')).toMatchObject({
      isCopy: true,
      copyOf: 'T120',
      duplicateOf: 'T.120',
      classificationSource: 'content',
    });
    expect(p('ST02').duplicateOf).toBe('T.121');
    expect(p('T.120').duplicateOf).toBeUndefined();
    expect(
      hist.tables
        .fact_history!.filter((r) => r.project === 'ST01')
        .every((r) => r.isCopy && r.duplicateOf === 'T.120'),
    ).toBe(true);
    expect(hist.tables.fact_history!.filter((r) => r.isDepartmentCode).length).toBeGreaterThan(0);
  });

  it('reads the Rebalancing workbook (Inputs + embedded tables) and uses its counted-hull list', () => {
    const r = readUploadDetailed(bytes('rebalancing-mini'), 'rebalancing-mini.xlsx', opts);
    expect(r).toHaveLength(1);
    const b = r[0]!.bundle;
    const e = expected<{ countedRows: number }>('rebalancing-mini');
    expect(b.meta.kind).toBe('rebalancing-workbook');
    expect(b.tables.fact_history!.filter((x) => x.isCountedHull)).toHaveLength(e.countedRows);
    const i = b.tables.rebalancing_inputs!;
    expect(i).toMatchObject({
      projects: [
        { code: 'S.040', priority: 1, milestone: '2027-03-31' },
        { code: 'S.041', priority: 2, milestone: '2027-09-30' },
        { code: 'S.042', priority: 3, milestone: null },
      ],
      marginMethod: 'Custom',
      applyTo: 'Not-started work only',
      capacityBasis: 'Manual',
      manualCapacity: 5000,
      demandBasis: 'Curve',
      curve: 'Flat',
      targetCompletionDate: '2028-04-30',
      chartFamily: '64',
      dataDateCached: '2026-11-15',
      excludedTeams: ['607', '655'],
      teamsToWatch: ['612'],
      countedHulls: ['S.038', 'S.040', 'S.041', 'ST02', 'T.121'],
    });
    expect(b.tables.dim_team.find((t) => t.code === '641')!.familyName).toBe('Section assembly');
    expect(b.report.warnings.find((w) => w.code === 'team-stored-as-number')!.count).toBe(1);
    expect(r[0]!.teamNumeric![0]).toBe(1);
    expect(b.tables.fact_assignment![0]!.team).toBe('612');
  });

  it('rejects unknown layouts and non-workbooks with a failed report', () => {
    expect(() => readUpload(bytes('unknown'), 'unknown.xlsx', opts)).toThrow(UnrecognisedFileError);
    try {
      readUpload(bytes('unknown'), 'unknown.xlsx', opts);
    } catch (e) {
      expect((e as UnrecognisedFileError).report).toMatchObject({
        status: 'failed',
        fileName: 'unknown.xlsx',
      });
      expect((e as UnrecognisedFileError).report.sheets[0]!.sheet).toBe('Notes');
    }
    expect(() => readUpload(new Uint8Array([80, 75, 1, 2]), 'x.xlsx', opts)).toThrow(
      /Not a readable/,
    );
    // n4: a CSV (or .xls / PDF) is named as such, not reported as a too-small ZIP.
    const csv = new TextEncoder().encode('team,week,hours\n612,2026-W01,10\n');
    expect(() => readUpload(csv, 'export.csv', opts)).toThrow(/CSV files are not supported.*\.xlsx/);
    expect(() => readUpload(Uint8Array.from([0xd0, 0xcf, 0x11, 0xe0, 0, 0]), 'old.xls', opts)).toThrow(/97–2003/);
    expect(() => readUpload(new TextEncoder().encode('%PDF-1.7'), 'r.pdf', opts)).toThrow(/PDF files/);
    expect(() => readUpload(new Uint8Array(30), 'mystery.bin', opts)).toThrow(/Not a readable/);
  });
});

describe('DataEngine on fixtures', () => {
  const buf = (name: string): ArrayBuffer => {
    const b = bytes(name);
    return b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer;
  };

  it('loads files, rejects unknown ones and lists datasets side by side', async () => {
    const e = new DataEngine();
    const res = await e.load([
      { name: 'p6-queries.xlsx', bytes: buf('p6-queries'), uploadedAt: '2026-11-30T09:00:00Z' },
      { name: 'p6-queries.xlsx', bytes: buf('p6-queries'), uploadedAt: '2026-11-30T10:00:00Z' },
      { name: 'unknown.xlsx', bytes: buf('unknown'), uploadedAt: '2026-11-30T09:00:00Z' },
      { name: 'broken.xlsx', bytes: new ArrayBuffer(8), uploadedAt: '2026-11-30T09:00:00Z' },
    ]);
    expect(res.datasets).toHaveLength(4);
    expect(res.rejected.map((r) => r.fileName)).toEqual(['unknown.xlsx', 'broken.xlsx']);
    expect(res.reports.filter((r) => r.report.status === 'failed')).toHaveLength(2);
    expect((await e.listDatasets()).map((d) => d.kind)).toEqual([
      'p6-assignments',
      'p6-history',
      'p6-assignments',
      'p6-history',
    ]);
    const ids = res.datasets.map((d) => d.id);
    expect(new Set(ids).size).toBe(4);
    await e.removeDataset(ids[2]!);
    expect(e.listDatasetsSync()).toHaveLength(3);
    expect(e.getBundle(ids[0]!)!.meta.id).toBe(ids[0]);
    const fields = await e.fields(ids[0]!);
    expect(fields.map((f) => f.name)).toEqual(
      expect.arrayContaining(['remaining', 'eac', 'wbsL3', 'team']),
    );
    expect(fields.map((f) => f.name)).not.toContain('activitiesWorked');
    expect(await e.fields('nope')).toEqual([]);
  });

  it('links a history-only dataset to the data date of a loaded pull', () => {
    const parsed = readUploadDetailed(bytes('p6-queries'), 'p6-queries.xlsx', opts);
    const hist = parsed[1]!.bundle;
    delete hist.meta.dataDate;
    for (const r of hist.tables.fact_history!) r.isAfterDataDate = false;
    const e = new DataEngine();
    e.addDatasets([hist]);
    expect(e.getBundles()[0]!.tables.fact_history!.some((r) => r.isAfterDataDate)).toBe(false);
    e.addDatasets([parsed[0]!]);
    expect(e.getBundle(hist.meta.id)!.meta.dataDate).toBe('2026-11-15');
    expect(
      e.getBundle(hist.meta.id)!.tables.fact_history!.filter((r) => r.isAfterDataDate),
    ).toHaveLength(72);
    expect(
      e.getBundle(hist.meta.id)!.report.warnings.some((w) => w.code === 'data-date-linked'),
    ).toBe(true);
  });

  it('applies project-copy and team overrides, unions teams/projects and exports rows', async () => {
    const e = new DataEngine();
    e.addDatasets(readUploadDetailed(bytes('p6-queries'), 'p6-queries.xlsx', opts));
    e.addDatasets(readUploadDetailed(bytes('pva-mini'), 'pva-mini.xlsx', opts));
    const histId = e.listDatasetsSync()[1]!.id;
    const copies = () =>
      e.querySync({
        datasetIds: [histId],
        table: 'fact_history',
        filters: [{ id: 'c', kind: 'values', field: 'isCopy', mode: 'include', values: [true] }],
        groupBy: [],
        measures: [{ as: 'n', agg: 'count' }],
      }).columns[0] as Float64Array;
    const before = copies()[0]!;
    await e.setOverrides({
      projectCopy: { 's.038': true },
      teams: [
        { code: '612', name: 'Renamed', comparableForProductivity: false },
        { code: '999', name: 'New team' },
      ],
    });
    expect(copies()[0]!).toBeGreaterThan(before);
    expect((await e.projects()).find((p) => p.key === 'S038')).toMatchObject({
      isCopy: true,
      classificationSource: 'user',
    });
    const teams = await e.teams();
    expect(teams.find((t) => t.code === '612')).toMatchObject({
      name: 'Renamed',
      isEdited: true,
      comparableForProductivity: false,
    });
    expect(teams.find((t) => t.code === '999')).toMatchObject({ name: 'New team', isEdited: true });
    expect(teams.find((t) => t.code === '641')!.sources).toEqual(['p6-assignments', 'p6-history']);
    e.setOverridesSync({});
    expect(copies()[0]!).toBe(before);
    const exp = await e.exportRows({
      datasetIds: [e.listDatasetsSync()[0]!.id],
      table: 'fact_assignment',
      filters: [],
      groupBy: [],
      measures: [],
      select: ['taskrsrcId', 'team', 'remainingStart', 'department'],
      sort: [{ field: 'taskrsrcId' }],
      limit: 2,
    });
    expect(exp.columns).toEqual(['taskrsrcId', 'team', 'remainingStart', 'department']);
    expect(exp.rows[0]).toEqual([101, '612', '2026-11-16T06:00', '6100']);
    expect(exp.rows[1]![2]).toBe('2026-12-05T06:00');
    expect(exp.rows[1]![3]).toBeNull();
    const pvaId = e.listDatasetsSync()[2]!.id;
    const fam = e.querySync({
      datasetIds: [pvaId],
      table: 'fact_weekly',
      filters: [],
      groupBy: [{ field: 'familyName' }, { field: 'quarter' }],
      measures: [{ as: 'p', agg: 'sum', field: 'planned' }],
    });
    expect(fam.rowCount).toBeGreaterThan(0);
    expect(fam.fields[1]!.type).toBe('string');
  });

  it('maps P6 tables to RebalanceData (sibling history, teams as text, serials with time)', () => {
    const e = new DataEngine();
    const parsed = readUploadDetailed(bytes('rebalancing-mini'), 'rebalancing-mini.xlsx', opts);
    e.addDatasets(parsed);
    const id = parsed[0]!.bundle.meta.id;
    const d = e.toRebalanceData(id);
    expect(d.assignments).toHaveLength(12);
    expect(d.history).toHaveLength(246);
    expect(d.assignments[0]).toMatchObject({
      project: 'S.040',
      team: '612',
      teamStoredAsText: false,
      remainingStart: 46342.25,
      dataDate: 46341,
    });
    expect(d.assignments[1]!.teamStoredAsText).toBeUndefined();
    expect(d.assignments[2]!.remainingStart).toBeNull();
    expect(e.dataDateSerial(id)).toBe(46341);
    const q = new DataEngine();
    const qp = readUploadDetailed(bytes('p6-queries'), 'p6-queries.xlsx', opts);
    q.addDatasets(qp);
    expect(q.toRebalanceData(qp[0]!.bundle.meta.id).history).toHaveLength(246);
    expect(q.toRebalanceData(qp[0]!.bundle.meta.id, qp[1]!.bundle.meta.id).history).toHaveLength(
      246,
    );
    expect(() => q.toRebalanceData(qp[1]!.bundle.meta.id)).toThrow(/no P6 assignments/);
    expect(() => q.toRebalanceData('nope')).toThrow(/unknown dataset/);
    expect(q.dataDateSerial('nope')).toBeNull();
  });
});
