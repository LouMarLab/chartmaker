import { describe, expect, it } from 'vitest';
import fc from 'fast-check';
import type { FactWeekly, FilterClause, QueryResult, QuerySpec } from '@chartmaker/contracts';
import { DataEngine } from '../src/engine';
import { compareNatural, compareScalars, defaultMeasure } from '../src/query/execute';
import { lttb } from '../src/query/lttb';
import { historyBundle, historyRows, weeklyBundle, weeklyRows } from './support/synthetic';

const rows = weeklyRows(5000);
const rowsB = weeklyRows(800, 'ds-b', 3);
const engine = new DataEngine();
engine.addDatasets([
  weeklyBundle(rows, 'ds-a', '2026-11-08'),
  weeklyBundle(rowsB, 'ds-b'),
  historyBundle(historyRows(600)),
]);

const base = (over: Partial<QuerySpec>): QuerySpec => ({
  datasetIds: ['ds-a'],
  table: 'fact_weekly',
  filters: [],
  groupBy: [],
  measures: [],
  ...over,
});

/** Result column by name as plain values. */
function col(res: QueryResult, name: string): (string | number | boolean | null)[] {
  const k = res.fields.findIndex((f) => f.name === name);
  if (k < 0) throw new Error(`no column ${name}`);
  const f = res.fields[k]!;
  const c = res.columns[k]! as ArrayLike<string | number | boolean | null>;
  return Array.from({ length: res.rowCount }, (_, i) => (f.nullMask?.[i] ? null : (c[i] ?? null)));
}

const sum = (xs: (number | null)[]): number | null => {
  const v = xs.filter((x): x is number => x !== null);
  return v.length ? v.reduce((a, b) => a + b, 0) : null;
};

describe('query engine – group and aggregate', () => {
  it('sums by team and matches a direct computation', () => {
    const res = engine.querySync(
      base({
        groupBy: [{ field: 'team' }],
        measures: [
          { as: 'p', agg: 'sum', field: 'planned' },
          { as: 'n', agg: 'count' },
        ],
      }),
    );
    const teams = col(res, 'team');
    expect(teams).toEqual([...teams].sort());
    for (const [i, t] of teams.entries()) {
      const mine = rows.filter((r) => r.team === t);
      expect(col(res, 'p')[i]).toBe(sum(mine.map((r) => r.planned)));
      expect(col(res, 'n')[i]).toBe(mine.length);
    }
    expect(res.matchedRows).toBe(5000);
    expect(res.fields[0]).toMatchObject({
      name: 'team',
      role: 'dimension',
      type: 'string',
      label: 'Team',
    });
    expect(res.fields[1]).toMatchObject({ role: 'measure', unit: 'hours' });
  });

  it('supports avg/min/max/median/distinct/count(field) and the grand total', () => {
    const res = engine.querySync(
      base({
        measures: [
          { as: 'avg', agg: 'avg', field: 'actual' },
          { as: 'min', agg: 'min', field: 'actual' },
          { as: 'max', agg: 'max', field: 'actual' },
          { as: 'med', agg: 'median', field: 'actual' },
          { as: 'dist', agg: 'distinct', field: 'team' },
          { as: 'cnt', agg: 'count', field: 'actual' },
          { as: 'rows', agg: 'count', field: 'rowCount' },
        ],
      }),
    );
    const a = rows
      .map((r) => r.actual)
      .filter((x): x is number => x !== null)
      .sort((x, y) => x - y);
    expect(res.rowCount).toBe(1);
    expect(col(res, 'avg')[0]).toBeCloseTo(a.reduce((s, x) => s + x, 0) / a.length, 9);
    expect(col(res, 'min')[0]).toBe(a[0]);
    expect(col(res, 'max')[0]).toBe(a[a.length - 1]);
    const h = a.length >> 1;
    expect(col(res, 'med')[0]).toBe(a.length % 2 ? a[h] : (a[h - 1]! + a[h]!) / 2);
    expect(col(res, 'dist')[0]).toBe(10);
    expect(col(res, 'cnt')[0]).toBe(a.length);
    expect(col(res, 'rows')[0]).toBe(5000);
  });

  it('computes ratio after aggregation (Σ planned ÷ Σ actual), gap and share of total', () => {
    const res = engine.querySync(
      base({
        groupBy: [{ field: 'hull' }],
        measures: [
          defaultMeasure('ratio', 'ratio'),
          { as: 'gap', agg: 'sum', field: 'gap' },
          { as: 'share', agg: 'share-of-total', of: { agg: 'sum', field: 'planned' } },
          { as: 'sp', agg: 'sum', field: 'planned' },
        ],
      }),
    );
    const hulls = col(res, 'hull');
    let shareSum = 0;
    hulls.forEach((h, i) => {
      const mine = rows.filter((r) => r.hull === h);
      const p = sum(mine.map((r) => r.planned))!;
      const a = sum(mine.map((r) => r.actual))!;
      expect(col(res, 'ratio')[i]).toBeCloseTo(p / a, 12);
      const g = sum(
        mine
          .filter((r) => r.planned !== null && r.actual !== null)
          .map((r) => r.actual! - r.planned!),
      );
      expect(col(res, 'gap')[i]).toBe(g);
      shareSum += col(res, 'share')[i] as number;
    });
    expect(shareSum).toBeCloseTo(1, 12);
    expect(res.fields.find((f) => f.name === 'ratio')!.unit).toBe('ratio');
  });

  it('applies conditional measures (where) and the PvA week spike share', () => {
    const res = engine.querySync(
      base({
        measures: [
          {
            as: 'spike',
            agg: 'sum',
            field: 'planned',
            where: [
              { id: 'w', kind: 'values', field: 'reportWeek', mode: 'include', values: [14, 36] },
            ],
          },
        ],
      }),
    );
    expect(col(res, 'spike')[0]).toBe(
      sum(rows.filter((r) => r.reportIndex === 14 || r.reportIndex === 36).map((r) => r.planned)),
    );
  });

  it('bins weeks into months/quarters by the Thursday and fills dense weeks', () => {
    const q = engine.querySync(
      base({
        groupBy: [{ field: 'isoWeek', timeBin: 'quarter', as: 'q' }],
        measures: [{ as: 'n', agg: 'count' }],
      }),
    );
    expect(col(q, 'q')).toEqual(['2026-Q1', '2026-Q2', '2026-Q3', '2026-Q4']);
    expect(col(q, 'n').reduce((a, b) => (a as number) + (b as number), 0)).toBe(5000);
    const m = engine.querySync(
      base({
        groupBy: [{ field: 'isoWeek', timeBin: 'month' }],
        measures: [{ as: 'n', agg: 'count' }],
      }),
    );
    expect(col(m, 'isoWeek')[0]).toBe('2026-01');
    const filtered = engine.querySync(
      base({
        filters: [
          { id: 'r', kind: 'values', field: 'reportWeek', mode: 'include', values: [2, 5] },
        ],
        groupBy: [{ field: 'isoWeek', dense: true }],
        measures: [
          { as: 'p', agg: 'sum', field: 'planned' },
          { as: 'n', agg: 'count' },
        ],
      }),
    );
    expect(col(filtered, 'isoWeek')).toEqual(['2026-W02', '2026-W03', '2026-W04', '2026-W05']);
    expect(col(filtered, 'p')[1]).toBeNull();
    expect(col(filtered, 'n')[1]).toBe(0);
    const months = engine.querySync(
      base({
        filters: [
          { id: 'r', kind: 'values', field: 'reportWeek', mode: 'include', values: [2, 20] },
        ],
        groupBy: [{ field: 'isoWeek', timeBin: 'month', dense: true, as: 'm' }],
        measures: [{ as: 'n', agg: 'count' }],
      }),
    );
    expect(col(months, 'm')).toEqual(['2026-01', '2026-02', '2026-03', '2026-04', '2026-05']);
  });

  it('bins numbers and dates; groups a lookup dimension (family via the team master)', () => {
    const b = engine.querySync(
      base({
        groupBy: [{ field: 'planned', binWidth: 50 }],
        measures: [{ as: 'n', agg: 'count' }],
      }),
    );
    expect(
      col(b, 'planned')
        .filter((x) => x !== null)
        .every((x) => (x as number) % 50 === 0),
    ).toBe(true);
    const fam = engine.querySync(
      base({ groupBy: [{ field: 'family' }], measures: [{ as: 'n', agg: 'count' }] }),
    );
    expect(col(fam, 'family')).toEqual(['61', '63', '64', '65', '67', '69', '71']);
    const h = engine.querySync({
      ...base({}),
      datasetIds: ['ds-h'],
      table: 'fact_history',
      groupBy: [{ field: 'weekStart', timeBin: 'month' }],
      measures: [
        { as: 'a', agg: 'sum', field: 'actual' },
        defaultMeasure('hoursPerActivity', 'hpa'),
      ],
    });
    expect(col(h, 'weekStart')[0]).toBe('2025-09');
    expect(h.fields.find((f) => f.name === 'hpa')!.unit).toBe('hours');
    const yr = engine.querySync({
      ...base({}),
      datasetIds: ['ds-h'],
      table: 'fact_history',
      groupBy: [{ field: 'weekStart', timeBin: 'year', dense: true }, { field: 'isCopy' }],
      measures: [{ as: 'n', agg: 'count' }],
    });
    expect(col(yr, 'weekStart')).toEqual(['2025', '2025', '2026', '2026']);
  });

  it('runs window functions per partition (cumulative, rolling, diff, rank)', () => {
    const res = engine.querySync(
      base({
        filters: [
          { id: 't', kind: 'values', field: 'team', mode: 'include', values: ['612', '613'] },
        ],
        groupBy: [{ field: 'team' }, { field: 'isoWeek' }],
        measures: [{ as: 'p', agg: 'sum', field: 'planned' }],
        windows: [
          { kind: 'cumulative', measure: 'p', as: 'cum', partitionBy: ['team'] },
          { kind: 'rolling', measure: 'p', as: 'roll', n: 4, partitionBy: ['team'] },
          { kind: 'diff', measure: 'p', as: 'd', partitionBy: ['team'] },
          { kind: 'rank', measure: 'p', as: 'rk', partitionBy: ['team'] },
          {
            kind: 'rolling',
            measure: 'p',
            as: 'rmax',
            n: 2,
            rollingAgg: 'max',
            partitionBy: ['team'],
          },
        ],
      }),
    );
    const team = col(res, 'team');
    const p = col(res, 'p') as (number | null)[];
    const cum = col(res, 'cum');
    let run = 0;
    let first612 = -1;
    for (let i = 0; i < res.rowCount; i++) {
      if (team[i] !== '612') continue;
      if (first612 < 0) first612 = i;
      run += p[i] ?? 0;
      expect(cum[i]).toBe(run);
    }
    const i5 = first612 + 5;
    const win = p.slice(i5 - 3, i5 + 1).filter((x): x is number => x !== null);
    expect(col(res, 'roll')[i5]).toBeCloseTo(win.reduce((a, b) => a + b, 0) / win.length, 9);
    expect(col(res, 'd')[first612]).toBeNull();
    expect(col(res, 'd')[first612 + 1]).toBe((p[first612 + 1] ?? NaN) - (p[first612] ?? NaN));
    const ranks = col(res, 'rk').filter((_, i) => team[i] === '612');
    expect(Math.min(...(ranks as number[]))).toBe(1);
  });

  it('keeps the top N groups, with an Other bucket on request', () => {
    const top = engine.querySync(
      base({
        groupBy: [{ field: 'team' }],
        measures: [{ as: 'p', agg: 'sum', field: 'planned' }],
        topN: { n: 3, by: 'p' },
      }),
    );
    expect(top.rowCount).toBe(3);
    expect(top.truncated).toBe(true);
    const all = engine.querySync(
      base({ groupBy: [{ field: 'team' }], measures: [{ as: 'p', agg: 'sum', field: 'planned' }] }),
    );
    const sorted = (col(all, 'p') as number[]).sort((a, b) => b - a).slice(0, 3);
    expect((col(top, 'p') as number[]).sort((a, b) => b - a)).toEqual(sorted);
    const other = engine.querySync(
      base({
        groupBy: [{ field: 'team' }],
        measures: [{ as: 'p', agg: 'sum', field: 'planned' }],
        topN: { n: 3, by: 'p', otherBucket: true },
      }),
    );
    expect(other.rowCount).toBe(4);
    expect(col(other, 'team')).toContain('Other');
    expect(sum(col(other, 'p') as number[])).toBe(sum(rows.map((r) => r.planned)));
  });

  it('applies top-N only above a group count (onlyAbove) and keeps Other-bucket results untruncated', () => {
    const q = (onlyAbove: number) =>
      engine.querySync(
        base({
          groupBy: [{ field: 'team' }],
          measures: [{ as: 'p', agg: 'sum', field: 'planned' }],
          topN: { n: 3, by: 'p', otherBucket: true, onlyAbove },
        }),
      );
    const teams = new Set(rows.map((r) => r.team)).size;
    expect(q(teams).rowCount).toBe(teams);
    const folded = q(teams - 1);
    expect(folded.rowCount).toBe(4);
    expect(folded.truncated).toBeUndefined();
  });

  it('sorts strings numerically within text (natural order)', () => {
    expect(['6100', '755', '607', '611', 'S.10', 'S.9', 'P600', null].sort(compareScalars)).toEqual(['607', '611', '755', '6100', 'P600', 'S.9', 'S.10', null]);
    expect(compareNatural('2024-W09', '2024-W10')).toBeLessThan(0);
    expect(compareNatural('007', '7')).not.toBe(0);
    expect(compareNatural('a', 'a')).toBe(0);
  });

  it('downsamples long sorted results with LTTB before the limit (M10, n1)', () => {
    const full = engine.querySync(
      base({ groupBy: [{ field: 'isoWeek' }, { field: 'team' }], measures: [{ as: 'p', agg: 'sum', field: 'planned' }], sort: [{ field: 'isoWeek', direction: 'asc' }] }),
    );
    expect(full.rowCount).toBeGreaterThan(8);
    const ds = engine.querySync(
      base({
        groupBy: [{ field: 'isoWeek' }, { field: 'team' }],
        measures: [{ as: 'p', agg: 'sum', field: 'planned' }],
        sort: [{ field: 'isoWeek', direction: 'asc' }],
        downsample: { x: 'isoWeek', y: 'p', threshold: 6 },
        limit: 5000,
      }),
    );
    expect(ds.rowCount).toBe(6);
    expect(ds.downsampledFrom).toBe(full.rowCount);
    expect(ds.truncated).toBeUndefined();
    // First and last rows are always kept.
    expect(col(ds, 'isoWeek')[0]).toBe(col(full, 'isoWeek')[0]);
    expect(col(ds, 'isoWeek')[5]).toBe(col(full, 'isoWeek')[full.rowCount - 1]);
    // Nothing to do under the threshold; an unknown column is ignored.
    expect(engine.querySync(base({ groupBy: [{ field: 'team' }], measures: [{ as: 'p', agg: 'sum', field: 'planned' }], downsample: { x: 'team', y: 'p', threshold: 1000 } })).downsampledFrom).toBeUndefined();
    expect(engine.querySync(base({ groupBy: [{ field: 'isoWeek' }, { field: 'team' }], measures: [{ as: 'p', agg: 'sum', field: 'planned' }], downsample: { x: 'isoWeek', y: 'nope', threshold: 4 } })).rowCount).toBe(full.rowCount);
  });

  it('pivots with an Other column and totals, then sorts and limits', () => {
    const res = engine.querySync(
      base({
        groupBy: [{ field: 'team' }, { field: 'hull' }],
        measures: [{ as: 'p', agg: 'sum', field: 'planned' }],
        pivot: {
          rowFields: ['team'],
          columnField: 'hull',
          valueMeasure: 'p',
          maxColumns: 3,
          totals: true,
        },
      }),
    );
    expect(res.fields.map((f) => f.name)).toEqual([
      'team',
      ...res.fields.slice(1, 4).map((f) => f.name),
      'Other',
      'Total',
    ]);
    expect(res.rowCount).toBe(11);
    expect(col(res, 'team')[10]).toBe('Total');
    expect(col(res, 'Total')[10]).toBe(sum(rows.map((r) => r.planned)));
    const sorted = engine.querySync(
      base({
        groupBy: [{ field: 'team' }],
        measures: [{ as: 'p', agg: 'sum', field: 'planned' }],
        sort: [{ field: 'p', direction: 'desc' }],
        limit: 2,
      }),
    );
    expect(sorted.rowCount).toBe(2);
    expect(sorted.truncated).toBe(true);
    expect(sorted.totalRows).toBeGreaterThan(2);
    expect((col(sorted, 'p')[0] as number) >= (col(sorted, 'p')[1] as number)).toBe(true);
  });

  it('unions datasets and exposes the dataset field', () => {
    const res = engine.querySync({
      ...base({ groupBy: [{ field: 'dataset' }], measures: [{ as: 'n', agg: 'count' }] }),
      datasetIds: ['ds-a', 'ds-b'],
    });
    expect(col(res, 'dataset')).toEqual(['ds-a', 'ds-b']);
    expect(col(res, 'n')).toEqual([5000, 800]);
    const all = engine.querySync({
      ...base({ measures: [{ as: 'n', agg: 'count' }] }),
      datasetIds: [],
    });
    expect(col(all, 'n')).toEqual([5800]);
  });

  it('returns raw rows with source references and reports unresolved fields', () => {
    const res = engine.querySync(
      base({
        select: ['team', 'planned', 'nope'],
        limit: 5,
        includeSourceRefs: true,
        sort: [{ field: 'planned', direction: 'desc' }],
      }),
    );
    expect(res.rowCount).toBe(5);
    expect(res.unresolvedFields).toEqual(['nope']);
    expect(res.sourceRefs!.refs[0]!.fileName).toBe('synthetic.xlsx');
    expect(Array.from(res.sourceRefs!.rowOffsets)).toEqual([0, 1, 2, 3, 4, 5]);
    const grouped = engine.querySync(
      base({
        groupBy: [{ field: 'team' }],
        measures: [{ as: 'n', agg: 'count' }],
        includeSourceRefs: true,
      }),
    );
    expect(grouped.sourceRefs!.rowOffsets[1]).toBe(500);
    const def = engine.querySync(base({ limit: 3 }));
    expect(def.fields.map((f) => f.name)).toContain('workstream');
    const unknownMeasure = engine.querySync(
      base({ measures: [{ as: 'x', agg: 'sum', field: 'eac' }] }),
    );
    expect(unknownMeasure.unresolvedFields).toEqual(['eac']);
  });
});

describe('query engine – filters', () => {
  const q = (filters: FilterClause[], datasetIds = ['ds-a']): number =>
    engine.querySync(base({ datasetIds, filters, measures: [{ as: 'n', agg: 'count' }] }))
      .columns[0] instanceof Float64Array
      ? (
          engine.querySync(base({ datasetIds, filters, measures: [{ as: 'n', agg: 'count' }] }))
            .columns[0] as Float64Array
        )[0]!
      : NaN;

  it('include / exclude values (numbers match text codes, null selects blanks)', () => {
    expect(q([{ id: '1', kind: 'values', field: 'team', mode: 'include', values: [612] }])).toBe(
      500,
    );
    expect(
      q([{ id: '1', kind: 'values', field: 'team', mode: 'exclude', values: ['612', '613'] }]),
    ).toBe(4000);
    expect(
      q([{ id: '1', kind: 'values', field: 'planned', mode: 'include', values: [null] }]),
    ).toBe(rows.filter((r) => r.planned === null).length);
    expect(q([{ id: '1', kind: 'values', field: 'planned', mode: 'include', values: [0] }])).toBe(
      rows.filter((r) => r.planned === 0).length,
    );
    expect(
      q([{ id: '1', kind: 'values', field: 'isBlankActual', mode: 'include', values: [true] }]),
    ).toBe(rows.filter((r) => r.actual === null).length);
    expect(
      q([
        {
          id: '1',
          kind: 'values',
          field: 'team',
          mode: 'include',
          values: ['612'],
          enabled: false,
        },
      ]),
    ).toBe(5000);
    expect(
      q([{ id: '1', kind: 'values', field: 'Team Code', mode: 'include', values: ['612'] }]),
    ).toBe(500);
  });

  it('numeric and date ranges', () => {
    expect(q([{ id: '1', kind: 'range', field: 'planned', min: 0, max: 100 }])).toBe(
      rows.filter((r) => r.planned !== null && r.planned >= 0 && r.planned <= 100).length,
    );
    expect(
      q([
        { id: '1', kind: 'range', field: 'planned', min: 0, includeMin: false, includeNull: true },
      ]),
    ).toBe(rows.filter((r) => r.planned === null || r.planned > 0).length);
    expect(q([{ id: '1', kind: 'range', field: 'team', min: 0 }])).toBe(5000);
    expect(
      q([{ id: '1', kind: 'dateRange', field: 'weekStart', from: '2026-01-05', to: '2026-01-11' }]),
    ).toBe(rows.filter((r) => r.reportIndex === 2).length);
  });

  it('week-range presets resolve against the dataset latest week / data date', () => {
    const byReport = (f: (i: number) => boolean) => rows.filter((r) => f(r.reportIndex)).length;
    expect(q([{ id: '1', kind: 'weekRange', preset: 'lastNWeeks', n: 4 }])).toBe(
      byReport((i) => i >= 49),
    );
    expect(
      q([{ id: '1', kind: 'weekRange', preset: 'lastNWeeks', n: 4, anchor: 'dataDate' }]),
    ).toBe(byReport((i) => i >= 42 && i <= 45));
    expect(q([{ id: '1', kind: 'weekRange', preset: 'ytd', anchor: '2026-W10' }])).toBe(
      byReport((i) => i <= 10),
    );
    expect(q([{ id: '1', kind: 'weekRange', preset: 'quarter', quarter: '2026-Q1' }])).toBe(
      byReport((i) => i <= 13),
    );
    expect(q([{ id: '1', kind: 'weekRange', preset: 'quarter' }])).toBe(byReport((i) => i >= 40));
    expect(
      q([{ id: '1', kind: 'weekRange', preset: 'custom', from: '2026-W03', to: '2026-W04' }]),
    ).toBe(byReport((i) => i === 3 || i === 4));
    expect(q([{ id: '1', kind: 'weekRange', preset: 'all' }])).toBe(5000);
    expect(q([{ id: '1', kind: 'weekRange', preset: 'ytd', anchor: 'bad' }])).toBe(5000);
    const h = engine.querySync({
      datasetIds: ['ds-h'],
      table: 'fact_history',
      filters: [
        {
          id: '1',
          kind: 'weekRange',
          field: 'weekStart',
          preset: 'custom',
          from: '2025-W45',
          to: '2025-W46',
        },
      ],
      groupBy: [],
      measures: [{ as: 'n', agg: 'count' }],
    });
    expect(col(h, 'n')[0]).toBe(40);
  });

  it('report-week range, text search and tree selections', () => {
    expect(q([{ id: '1', kind: 'reportWeekRange', from: 40, to: 43 }])).toBe(
      rows.filter((r) => r.reportIndex >= 40 && r.reportIndex <= 43).length,
    );
    expect(q([{ id: '1', kind: 'text', field: 'workstream', text: 'TEAM 61' }])).toBe(1500);
    expect(
      q([{ id: '1', kind: 'text', field: 'workstream', text: '612', match: 'startsWith' }]),
    ).toBe(500);
    expect(q([{ id: '1', kind: 'text', field: 'team', text: '612', match: 'equals' }])).toBe(500);
    expect(q([{ id: '1', kind: 'tree', tree: 'org', selections: [{ path: ['6100'] }] }])).toBe(
      1500,
    );
    expect(
      q([
        {
          id: '1',
          kind: 'tree',
          tree: 'org',
          selections: [{ path: ['6100', '61'] }, { path: ['6100', '61', '612'], mode: 'exclude' }],
        },
      ]),
    ).toBe(1000);
    expect(
      q([
        { id: '1', kind: 'tree', tree: 'org', selections: [{ path: ['7100'], mode: 'exclude' }] },
      ]),
    ).toBe(4500);
  });

  it('flagged-only and rating filters use the check context', () => {
    engine.setQueryContext({
      badges: { 'team:612': 'high', 'hull:S042': 'info' },
      findingsByCheck: { 'PVA-04': { 'team:613': 'review' } },
      ratings: { '610:612 - Team 612': 'Review', '630:631': 'Good', '711': 'Not comparable' },
    });
    expect(q([{ id: '1', kind: 'flagged' }])).toBe(
      rows.filter((r) => r.team === '612' || r.hull === 'S042').length,
    );
    expect(q([{ id: '1', kind: 'flagged', minSeverity: 'high' }])).toBe(500);
    expect(q([{ id: '1', kind: 'flagged', checkIds: ['PVA-04'] }])).toBe(500);
    expect(q([{ id: '1', kind: 'rating', ratings: ['Review', 'Good'] }])).toBe(1000);
    expect(q([{ id: '1', kind: 'rating', ratings: ['Not comparable'] }])).toBe(500);
    const sev = engine.querySync(
      base({
        groupBy: [{ field: 'severity' }, { field: 'flagged' }],
        measures: [{ as: 'n', agg: 'count' }],
      }),
    );
    expect(col(sev, 'severity')).toEqual(['high', 'info', null]);
    engine.setQueryContext({});
  });
});

describe('facets', () => {
  it('counts each value under the other clauses only', () => {
    const f = engine.facetsAll({
      datasetIds: ['ds-a'],
      table: 'fact_weekly',
      fields: ['team', 'hull', 'planned'],
      filters: [
        { id: '1', kind: 'values', field: 'team', mode: 'include', values: ['612'] },
        { id: '2', kind: 'values', field: 'hull', mode: 'include', values: ['S036'] },
      ],
    });
    const team = f[0]!;
    expect(team.values).toHaveLength(10);
    expect(team.values.find((v) => v.value === '612')).toMatchObject({
      count: 100,
      selected: true,
    });
    expect(team.values.find((v) => v.value === '613')!.count).toBe(100);
    expect(team.total).toBe(1000);
    const hull = f[1]!;
    expect(hull.values.find((v) => v.value === 'S037')!.count).toBe(100);
    expect(f[2]!.missing).toBeGreaterThan(0);
  });

  it('searches, orders by count, caps values and labels teams', async () => {
    engine.setOverridesSync({ teams: [{ code: '612', name: 'General Services' }] });
    const f = await engine.facets({
      datasetIds: ['ds-a'],
      table: 'fact_weekly',
      fields: ['team'],
      filters: [],
      search: 'general',
      orderBy: 'count',
    });
    expect(f.values).toEqual([{ value: '612', count: 500, label: '612 – General Services' }]);
    const capped = engine.facetsAll({
      datasetIds: ['ds-a'],
      table: 'fact_weekly',
      fields: ['reportWeek'],
      filters: [],
      maxValues: 5,
      orderBy: 'count',
    })[0]!;
    expect(capped.values).toHaveLength(5);
    expect(capped.truncated).toBe(true);
    engine.setOverridesSync({});
    const none = await engine.facets({
      datasetIds: ['ds-a'],
      table: 'fact_weekly',
      fields: [],
      filters: [],
    });
    expect(none.values).toEqual([]);
  });
});

describe('property tests', () => {
  const small = weeklyRows(400, 'ds-p', 11);
  const eng = new DataEngine();
  eng.addDatasets([weeklyBundle(small, 'ds-p')]);
  const teamArb = fc.subarray([
    '612',
    '613',
    '615',
    '631',
    '632',
    '641',
    '651',
    '671',
    '693',
    '711',
  ]);
  const rangeArb = fc.tuple(fc.integer({ min: -20, max: 200 }), fc.integer({ min: -20, max: 200 }));

  it('filter-then-aggregate equals aggregate of the filtered rows', () => {
    fc.assert(
      fc.property(teamArb, rangeArb, fc.boolean(), (teams, [a, b], exclude) => {
        const [lo, hi] = a <= b ? [a, b] : [b, a];
        const res = eng.querySync({
          datasetIds: ['ds-p'],
          table: 'fact_weekly',
          filters: [
            {
              id: '1',
              kind: 'values',
              field: 'team',
              mode: exclude ? 'exclude' : 'include',
              values: teams,
            },
            { id: '2', kind: 'range', field: 'actual', min: lo, max: hi },
          ],
          groupBy: [{ field: 'hull' }],
          measures: [
            { as: 'p', agg: 'sum', field: 'planned' },
            { as: 'n', agg: 'count' },
          ],
        });
        const kept = small.filter(
          (r: FactWeekly) =>
            teams.includes(r.team) !== exclude &&
            r.actual !== null &&
            r.actual >= lo &&
            r.actual <= hi,
        );
        const hulls = col(res, 'hull');
        expect(sum(col(res, 'n') as number[]) ?? 0).toBe(kept.length);
        hulls.forEach((h, i) => {
          expect(col(res, 'p')[i]).toBe(
            sum(kept.filter((r) => r.hull === h).map((r) => r.planned)),
          );
        });
      }),
      { numRuns: 60 },
    );
  });

  it('cumulative window equals the prefix sum per partition', () => {
    fc.assert(
      fc.property(
        teamArb.filter((t) => t.length > 0),
        (teams) => {
          const res = eng.querySync({
            datasetIds: ['ds-p'],
            table: 'fact_weekly',
            filters: [{ id: '1', kind: 'values', field: 'team', mode: 'include', values: teams }],
            groupBy: [{ field: 'hull' }, { field: 'reportWeek' }],
            measures: [{ as: 'a', agg: 'sum', field: 'actual' }],
            windows: [
              {
                kind: 'cumulative',
                measure: 'a',
                as: 'c',
                partitionBy: ['hull'],
                orderBy: 'reportWeek',
              },
            ],
          });
          const hull = col(res, 'hull');
          const a = col(res, 'a') as (number | null)[];
          const c = col(res, 'c');
          const run = new Map<unknown, number>();
          for (let i = 0; i < res.rowCount; i++) {
            run.set(hull[i], (run.get(hull[i]) ?? 0) + (a[i] ?? 0));
            expect(c[i]).toBe(run.get(hull[i]));
          }
        },
      ),
      { numRuns: 40 },
    );
  });
});

describe('LTTB', () => {
  it('keeps endpoints and the requested number of points', () => {
    const n = 10000;
    const xs = Float64Array.from({ length: n }, (_, i) => i);
    const ys = Float64Array.from(
      { length: n },
      (_, i) => Math.sin(i / 100) * 100 + (i === 5000 ? 900 : 0),
    );
    const r = lttb(xs, ys, 500);
    expect(r.x).toHaveLength(500);
    expect(r.indices[0]).toBe(0);
    expect(r.indices[499]).toBe(n - 1);
    expect(Array.from(r.indices)).toContain(5000);
    expect(Array.from(r.indices)).toEqual([...r.indices].sort((a, b) => a - b));
    const small = lttb([0, 1, 2], [1, NaN, 3], 10);
    expect(Array.from(small.y)).toEqual([1, 3]);
    expect(lttb([0, 1, 2, 3], [0, 1, 2, 3], 2).x).toHaveLength(4);
  });
});
