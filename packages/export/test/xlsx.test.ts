import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import type { CheckResult, ExportRowsResult, QueryResult, RebalanceData, ScenarioInputs } from '@chartmaker/contracts';
import { runScenario } from '@chartmaker/rebalance';
import { exportXlsx } from '../src/index.js';
import { guessUnit, numberFormatFor } from '../src/xlsx/formats.js';
import { isoToSerial, sheetName, sourceRefText } from '../src/xlsx/export-xlsx.js';
import { verifyXlsx } from '../src/verify/index.js';
import { META } from './fixtures.js';

const fixture = (name: string): unknown => JSON.parse(readFileSync(new URL(`../../../fixtures/rebalance/${name}`, import.meta.url), 'utf8'));

function rows(n = 250): ExportRowsResult {
  const out: ExportRowsResult['rows'] = [];
  for (let i = 0; i < n; i++) {
    out.push([String(610 + (i % 12)), `2026-W${String(40 + (i % 10)).padStart(2, '0')}`, `2026-10-${String(1 + (i % 28)).padStart(2, '0')}`, 100 + i * 1.25, i % 7 === 0 ? null : 95 + i, 0.8 + (i % 5) / 20, (i % 9) / 10, i % 2 === 0]);
  }
  return { columns: ['team', 'isoWeek', 'weekStart', 'plannedHours', 'actualHours', 'plannedPerWorked', 'shareOfTotal', 'copyProject'], rows: out };
}

const pivot: QueryResult = {
  fields: [
    { name: 'team', type: 'string', role: 'dimension', label: 'Team' },
    { name: 'h_2026-W40', type: 'number', role: 'measure', unit: 'hours', pivotValue: '2026-W40', label: 'W40' },
    { name: 'h_2026-W41', type: 'number', role: 'measure', unit: 'hours', pivotValue: '2026-W41', nullMask: Uint8Array.from([0, 1, 0]) },
    { name: 'ratio', type: 'number', role: 'measure', unit: 'ratio', label: 'Planned / Worked' },
  ],
  columns: [['610', '618', '630'], Float64Array.from([10.5, 20.25, 30]), Float64Array.from([1, 0, 3]), Float64Array.from([0.91, 1.02, Number.NaN])],
  rowCount: 3,
  matchedRows: 120,
};

const checks: CheckResult[] = [
  {
    checkId: 'PVA-03',
    datasetIds: ['d1'],
    status: 'finding',
    severity: 'review',
    counts: { findings: 2 },
    hoursInvolved: 1234.5,
    thresholdsUsed: { minShare: 0.05 },
    findings: [
      {
        id: 'PVA-03:618',
        checkId: 'PVA-03',
        entity: { kind: 'team', key: '618', label: '618 – E/R & Machinery' },
        severity: 'review',
        message: 'Actual exceeds plan for 4 consecutive weeks',
        values: { weeks: 4, share: 0.12 },
        thresholdsUsed: { minShare: 0.05 },
        hours: 1000,
        sourceRefs: [
          { fileName: 'synthetic.xlsx', sheet: '618', range: 'G37:G38' },
          { fileName: 'synthetic.xlsx', sheet: 'Raw Data (Parsed)', row: 412 },
        ],
        showMe: { chartPresetId: 'pva-shaded-gap', filter: [] },
      },
      {
        id: 'PVA-03:630',
        checkId: 'PVA-03',
        entity: { kind: 'team', key: '630' },
        severity: 'info',
        message: 'Short overrun',
        values: {},
        thresholdsUsed: {},
        hours: 234.5,
        sourceRefs: [{ fileName: 'synthetic.xlsx', sheet: '630', cell: 'E9' }],
        showMe: { chartPresetId: 'pva-shaded-gap', filter: [] },
      },
    ],
  },
  { checkId: 'PVA-07', datasetIds: ['d1'], status: 'ok', severity: 'ok', counts: { entitiesChecked: 12 }, hoursInvolved: 0, findings: [], thresholdsUsed: {}, summary: 'No gaps found' },
];

describe('xlsx helpers', () => {
  it('picks number formats from units and names', () => {
    expect(numberFormatFor('plannedHours')).toBe('#,##0.0');
    expect(numberFormatFor('Planned/Worked')).toBe('0.00');
    expect(numberFormatFor('shareOfTotal')).toBe('0.0%');
    expect(numberFormatFor('x', 'hours/week')).toBe('#,##0.0');
    expect(numberFormatFor('rows', undefined, undefined, true)).toBe('#,##0');
    expect(numberFormatFor('anything', 'ratio', '0.000')).toBe('0.000');
    expect(guessUnit('team')).toBeUndefined();
  });

  it('sanitises sheet names and converts dates to serials', () => {
    const used = new Set<string>();
    expect(sheetName('Pivot: hours [by team]/week?', used)).toBe('Pivot hours by team week');
    expect(sheetName('A very long sheet name that exceeds the limit', used)).toHaveLength(31);
    expect(sheetName('A very long sheet name that exceeds the limit', used)).toMatch(/\(2\)$/);
    expect(isoToSerial('2026-11-15')).toBe(46341);
    expect(sourceRefText({ fileName: 'f.xlsx', sheet: '610', range: 'G37:G38' })).toBe('f.xlsx › 610!G37:G38');
  });
});

describe('exportXlsx', () => {
  it('labels the "Excluding duplicate hulls" sensitivity row in the capacity cases', async () => {
    const scenario = runScenario(fixture('synthetic-base.inputs.json') as ScenarioInputs, fixture('synthetic-data.json') as RebalanceData);
    const base = scenario.scenarios[0]!;
    const sens = { ...base, key: 'excludingDuplicates' as const, label: 'Excluding duplicate hulls', excludedHulls: ['T.120'], people: 12.5 };
    const bytes = await exportXlsx({ data: { columns: ['x'], rows: [[1]] }, scenario: { ...scenario, scenarios: [...scenario.scenarios, sens] }, meta: META });
    const cases = (await verifyXlsx(bytes)).values('Scenario capacity cases');
    const last = cases[cases.length - 1]!;
    expect(last[0]).toBe('Excluding duplicate hulls');
    expect(last.at(-3)).toBe(12.5);
    expect(String(last.at(-1))).toContain('without T.120');
    // Without a capacity in use the standard hours are unknown: the column stays blank, like the page's "–".
    const none = await exportXlsx({ data: { columns: ['x'], rows: [[1]] }, scenario: { ...scenario, capacity: { ...scenario.capacity, inUse: 0, inUsePeople: 0 } }, meta: META });
    expect((await verifyXlsx(none)).values('Scenario capacity cases')[1]?.at(-3) ?? null).toBeNull();
  });

  it('writes data, pivots, the check register, scenario tables and export info', async () => {
    const scenario = runScenario(fixture('synthetic-base.inputs.json') as ScenarioInputs, fixture('synthetic-data.json') as RebalanceData);
    const bytes = await exportXlsx({
      data: rows(),
      columns: [{ name: 'team', label: 'Team', type: 'string' }, { name: 'plannedHours', label: 'Planned hours', unit: 'hours' }],
      pivots: [{ title: 'Hours by team & week', result: pivot }, pivot],
      checks,
      checkNames: { 'PVA-03': 'Overrun streak' },
      scenario,
      meta: META,
    });
    const x = await verifyXlsx(bytes);
    const names = x.sheets.map((s) => s.name);
    expect(names.slice(0, 5)).toEqual(['Data', 'Hours by team & week', 'Pivot 2', 'Check register', 'Scenario summary']);
    expect(names).toContain('Scenario plan');
    expect(names).toContain('Scenario trades');
    expect(names).toContain('Scenario bottlenecks');
    expect(names).toContain('Scenario data checks');
    expect(names[names.length - 1]).toBe('Export info');
    for (const s of x.sheets) {
      expect(s.frozen?.ySplit, s.name).toBe(1);
      expect(s.name.length).toBeLessThanOrEqual(31);
    }

    const data = x.sheets[0]!;
    expect(data.rowCount).toBe(251);
    expect(data.header).toEqual(['Team', 'isoWeek', 'weekStart', 'Planned hours', 'actualHours', 'plannedPerWorked', 'shareOfTotal', 'copyProject']);
    expect(data.autoFilter).toBe(true);
    expect(data.numFmts.slice(2, 7)).toEqual(['yyyy-mm-dd', '#,##0.0', '#,##0.0', '0.00', '0.0%']);
    expect(data.widths.every((w) => w >= 8)).toBe(true);
    const values = x.values('Data');
    expect(values[1]?.[0]).toBe('610'); // team codes stay text
    expect(values[1]?.[2]).toBeInstanceOf(Date);
    expect((values[1]?.[2] as Date).toISOString()).toBe('2026-10-01T00:00:00.000Z');
    expect(values[1]?.[7]).toBe(true);
    expect(values[1]?.[4] ?? null).toBeNull(); // null actual stays blank

    const p = x.sheets[1]!;
    expect(p.header).toEqual(['Team', 'W40', '2026-W41', 'Planned / Worked']);
    expect(p.rowCount).toBe(4);
    expect(p.frozen).toEqual({ xSplit: 1, ySplit: 1 });
    expect(p.numFmts.slice(1)).toEqual(['#,##0.0', '#,##0.0', '0.00']);
    expect(x.values('Hours by team & week')[2]?.[2] ?? null).toBeNull(); // null mask
    expect(x.values('Hours by team & week')[3]?.[3] ?? null).toBeNull(); // NaN

    const reg = x.values('Check register');
    expect(reg).toHaveLength(4); // header + 2 findings + 1 ok check
    expect(reg[1]).toEqual(expect.arrayContaining(['PVA-03', 'Overrun streak', '618', 'synthetic.xlsx › 618!G37:G38; synthetic.xlsx › Raw Data (Parsed)!row 412']));
    expect(reg[3]).toEqual(expect.arrayContaining(['PVA-07', 'ok', 'No gaps found']));

    const plan = x.values('Scenario plan');
    expect(plan[0]?.slice(5)).toEqual(scenario.quarters.map((q) => q.label));
    expect(plan.length).toBe((scenario.plan?.byProject.length ?? 0) + 6);
    expect(x.sheets.find((s) => s.name === 'Scenario trades')?.rowCount).toBe(scenario.trades.rows.length + 1);
    const summary = x.values('Scenario summary');
    expect(summary.find((r) => r[0] === 'Remaining P6 hours')?.[1]).toBeCloseTo(scenario.summary.remainingP6, 6);

    // QA 2026-12-02 not-done 10 (stream F, A-112): the people-equivalent and rebalanced finish per capacity case and
    // sensitivity row, as on the Rebalancing page's Scenarios tab.
    const cases = x.values('Scenario capacity cases');
    expect(cases[0]?.slice(-3)).toEqual(['People-equivalent', 'Rebalanced finish', 'Note']);
    expect(cases).toHaveLength(scenario.scenarios.length + 1);
    scenario.scenarios.forEach((c, i) => {
      expect(cases[i + 1]?.[0]).toBe(c.label);
      expect(cases[i + 1]?.at(-3) as number).toBeCloseTo(c.people, 9);
      expect(cases[i + 1]?.at(-2)).toBe(c.rebalancedFinish);
    });
    const inUse = scenario.scenarios.find((c) => c.key === 'inUse')!;
    expect(inUse.people).toBeCloseTo(scenario.capacity.inUsePeople, 9);

    const info = x.values('Export info');
    const kv = Object.fromEntries(info.map((r) => [r[0], r[1]]));
    expect(kv.Dataset).toBe('Synthetic PvA (fixture)');
    expect((kv['Data date'] as Date).toISOString().slice(0, 10)).toBe('2026-11-15');
    expect(kv['Filters applied']).toBe('Team in 610, 618; Week ≥ 2026-W40');
    expect(kv['App version']).toBe('0.1.0-test');
    expect(kv['Exported at']).toBe('2026-11-30T12:00:00Z');
    expect(kv['Rows exported']).toBe(250);

    expect(x.customProps).toEqual({
      Dataset: 'Synthetic PvA (fixture)',
      DataDate: '2026-11-15',
      Filters: 'Team in 610, 618; Week ≥ 2026-W40',
      AppVersion: '0.1.0-test',
      ReportWeek: '2026-W47',
      ExportedAt: '2026-11-30T12:00:00Z',
    });
    expect(x.core.creator).toBe('Chartmaker 0.1.0-test');
    expect(x.core.subject).toBe('Synthetic PvA (fixture)');
    expect(x.core.keywords).toContain('dataDate=2026-11-15');
    expect(x.core.created).toBe('2026-11-30T12:00:00Z');
  });

  it('infers column kinds without metadata and handles empty data', async () => {
    const x = await verifyXlsx(await exportXlsx({ data: { columns: ['team', 'hours'], rows: [] }, meta: { ...META, filters: [] } }));
    expect(x.sheets.map((s) => s.name)).toEqual(['Data', 'Export info']);
    expect(x.sheets[0]?.rowCount).toBe(1);
    expect(x.values('Export info').find((r) => r[0] === 'Filters applied')?.[1]).toBe('None');
  });
});
