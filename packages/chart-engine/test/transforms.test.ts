import { describe, expect, it } from 'vitest';
import fc from 'fast-check';
import type { ChartDiagnostic, DataTable } from '@chartmaker/contracts';
import { MAX_MERGED_REFS, WorkTable, mergeSourceRefs } from '../src/data/table.js';
import { aggregate, applyTransform, applyTransforms, groupRows } from '../src/transforms/apply.js';
import { binValues, cumulativeSum, lttb, rollingWindow, stackMatrix } from '../src/transforms/core.js';

const table: DataTable = {
  fields: [
    { name: 'team', type: 'string', semantic: 'team' },
    { name: 'wk', type: 'string', semantic: 'isoWeek' },
    { name: 'p', type: 'number', semantic: 'planned' },
    { name: 'a', type: 'number', semantic: 'actual' },
  ],
  columns: {
    team: ['610', '610', '610', '620', '620', '620'],
    wk: ['2026-W03', '2026-W01', '2026-W02', '2026-W01', '2026-W02', '2026-W03'],
    p: [30, 10, 20, 5, 5, 5],
    a: [33, 9, null, 4, 6, 0],
  },
  sourceRefs: [null, null, null, null, null, { sheet: '620', cell: 'D9' }],
};
const t = (): WorkTable => WorkTable.from(table);

describe('core numeric transforms', () => {
  it('stacks positives up and negatives down separately', () => {
    const s = stackMatrix([
      [10, -5, null],
      [20, 10, 4],
      [-3, -5, 1],
    ]);
    expect(s[0]?.[0]).toEqual({ y0: 0, y1: 10 });
    expect(s[1]?.[0]).toEqual({ y0: 10, y1: 30 });
    expect(s[2]?.[0]).toEqual({ y0: 0, y1: -3 });
    expect(s[0]?.[1]).toEqual({ y0: 0, y1: -5 });
    expect(s[2]?.[1]).toEqual({ y0: -5, y1: -10 });
    expect(s[0]?.[2]).toBeNull();
  });

  it('normalises 100 % stacks by Σ|v|', () => {
    const s = stackMatrix([[1, 0], [3, 0]], 'expand');
    expect(s[0]?.[0]).toEqual({ y0: 0, y1: 0.25 });
    expect(s[1]?.[0]).toEqual({ y0: 0.25, y1: 1 });
    expect(s[1]?.[1]).toEqual({ y0: 0, y1: 0 });
  });

  it('stack tops equal category sums (property)', () => {
    fc.assert(
      fc.property(fc.array(fc.array(fc.integer({ min: -100, max: 100 }), { minLength: 4, maxLength: 4 }), { minLength: 1, maxLength: 5 }), (m) => {
        const s = stackMatrix(m);
        for (let c = 0; c < 4; c++) {
          const pos = m.reduce((acc, r) => acc + Math.max(0, r[c] ?? 0), 0);
          const neg = m.reduce((acc, r) => acc + Math.min(0, r[c] ?? 0), 0);
          const tops = s.map((r) => r[c]?.y1 ?? 0);
          expect(Math.max(0, ...tops)).toBeCloseTo(pos);
          expect(Math.min(0, ...tops)).toBeCloseTo(neg);
        }
      }),
    );
  });

  it('cumulative sums keep running totals through gaps', () => {
    expect(cumulativeSum([1, 2, null, 3])).toEqual([1, 3, null, 6]);
  });

  it('rolling windows', () => {
    expect(rollingWindow([1, 2, 3, 4], 2)).toEqual([null, 1.5, 2.5, 3.5]);
    expect(rollingWindow([1, 2, 3, 4], 3, 'sum', true)).toEqual([1, 3, 6, 9]);
    expect(rollingWindow([5, 1, 3], 2, 'min')).toEqual([null, 1, 1]);
    expect(rollingWindow([5, 1, 3], 2, 'max')).toEqual([null, 5, 3]);
    expect(rollingWindow([null, null], 1)).toEqual([null, null]);
  });

  it('bins Excel-style (first bin closed, later bins right-closed)', () => {
    const b = binValues([0, 1, 2, 3, 4, 5, null], { binWidth: 2 });
    expect(b.start).toBe(0);
    expect(b.count).toBe(3);
    expect(b.index).toEqual([0, 0, 0, 1, 1, 2, null]);
    expect(binValues([1, 2, 3, 4], { binCount: 2 }).width).toBe(1.5);
    const scott = binValues([1, 2, 3, 4, 5, 6, 7, 8]);
    expect(scott.width).toBeCloseTo((3.5 * 2.449489742783178) / 2, 6);
    expect(binValues([]).count).toBe(1);
  });

  it('LTTB keeps first/last and returns the threshold count', () => {
    const xs = Array.from({ length: 1000 }, (_, i) => i);
    const ys = xs.map((x) => Math.sin(x / 20) * 10 + (x === 500 ? 50 : 0));
    const idx = lttb(xs, ys, 50);
    expect(idx).toHaveLength(50);
    expect(idx[0]).toBe(0);
    expect(idx[49]).toBe(999);
    expect(idx).toContain(500);
    expect(lttb([1, 2], [1, null], 5)).toEqual([0]);
  });
});

describe('table transforms', () => {
  it('filters with every operator', () => {
    const count = (op: Parameters<typeof applyTransform>[1]): number => applyTransform(t(), op).rowCount;
    expect(count({ type: 'filter', field: 'team', op: '==', value: '610' })).toBe(3);
    expect(count({ type: 'filter', field: 'team', op: '!=', value: '610' })).toBe(3);
    expect(count({ type: 'filter', field: 'planned', op: '>', value: 5 })).toBe(3);
    expect(count({ type: 'filter', field: 'planned', op: '>=', value: 10 })).toBe(3);
    expect(count({ type: 'filter', field: 'planned', op: '<', value: 10 })).toBe(3);
    expect(count({ type: 'filter', field: 'planned', op: '<=', value: 10 })).toBe(4);
    expect(count({ type: 'filter', field: 'isoWeek', op: 'in', value: ['2026-W01', '2026-W02'] })).toBe(4);
    expect(count({ type: 'filter', field: 'isoWeek', op: 'notIn', value: ['2026-W01'] })).toBe(4);
    expect(count({ type: 'filter', field: 'planned', op: 'between', value: [6, 25] })).toBe(2);
    expect(count({ type: 'filter', field: 'actual', op: 'isNull' })).toBe(1);
    expect(count({ type: 'filter', field: 'actual', op: 'notNull' })).toBe(5);
    expect(count({ type: 'filter', field: 'isoWeek', op: '>', value: '2026-W01' })).toBe(4);
  });

  it('sorts (stable, multi-key, descending) and keeps source refs aligned', () => {
    const s = applyTransform(t(), { type: 'sort', by: ['team', 'isoWeek'] });
    expect(s.col('isoWeek')).toEqual(['2026-W01', '2026-W02', '2026-W03', '2026-W01', '2026-W02', '2026-W03']);
    const d = applyTransform(t(), { type: 'sort', by: 'planned', order: 'descending' });
    expect(d.col('planned')?.[0]).toBe(30);
    expect(s.sourceRefs?.[5]).toEqual({ sheet: '620', cell: 'D9' });
  });

  it('cumulative per group in x order, in place or to a new field', () => {
    const c = applyTransform(t(), { type: 'cumulative', field: 'planned', groupBy: ['team'], orderBy: 'isoWeek', as: 'cum' });
    expect(c.col('cum')).toEqual([60, 10, 30, 5, 10, 15]);
    const inPlace = applyTransform(t(), { type: 'cumulative', field: 'planned' });
    expect(inPlace.col('p')).toEqual([30, 40, 60, 65, 70, 75]);
    expect(inPlace.field('planned')?.semantic).toBe('planned');
  });

  it('rolling, share of total, ratio and difference', () => {
    const r = applyTransform(t(), { type: 'rolling', field: 'planned', window: 2, groupBy: ['team'], orderBy: 'isoWeek', as: 'r2' });
    expect(r.col('r2')).toEqual([25, null, 15, null, 5, 5]);
    const sh = applyTransform(t(), { type: 'shareOfTotal', field: 'planned', groupBy: ['team'], as: 'share' });
    expect(sh.col('share')?.[0]).toBeCloseTo(0.5);
    const ratio = applyTransform(t(), { type: 'ratio', numerator: 'actual', denominator: 'planned', as: 'ratio' });
    expect(ratio.col('ratio')).toEqual([1.1, 0.9, null, 0.8, 1.2, 0]);
    const zero = applyTransform(
      WorkTable.from({ fields: [{ name: 'a', type: 'number' }, { name: 'b', type: 'number' }], columns: { a: [1], b: [0] } }),
      { type: 'ratio', numerator: 'a', denominator: 'b', as: 'r' },
    );
    expect(zero.col('r')).toEqual([null]);
    const diff = applyTransform(t(), { type: 'difference', a: 'actual', b: 'planned', as: 'gap' });
    expect(diff.col('gap')).toEqual([3, -1, null, -1, 1, -5]);
    expect(applyTransform(t(), { type: 'shareOfTotal', field: 'planned' }).col('p')?.[0]).toBeCloseTo(30 / 75);
  });

  it('bins, aggregates and stacks', () => {
    const b = applyTransform(t(), { type: 'bin', field: 'planned', binWidth: 10 });
    expect(b.col('planned_start')).toEqual([25, 5, 15, 5, 5, 5]);
    expect(b.col('planned_end')).toEqual([35, 15, 25, 15, 15, 15]);
    expect(applyTransform(t(), { type: 'bin', field: 'planned', binCount: 5, as: ['s', 'e'] }).col('s')).toHaveLength(6);
    const agg = applyTransform(t(), {
      type: 'aggregate',
      groupBy: ['isoWeek'],
      measures: [
        { field: 'planned', op: 'sum', as: 'P' },
        { field: 'actual', op: 'mean', as: 'A' },
        { op: 'count', as: 'n' },
      ],
    });
    expect(agg.rowCount).toBe(3);
    expect(agg.col('P')).toEqual([35, 15, 25]);
    expect(agg.col('A')).toEqual([16.5, 6.5, 6]);
    expect(agg.col('n')).toEqual([2, 2, 2]);
    const st = applyTransform(t(), { type: 'stack', field: 'planned', groupBy: 'isoWeek', stackBy: 'team' });
    expect(st.col('planned_start')).toEqual([0, 0, 0, 10, 20, 30]);
    expect(st.col('planned_end')).toEqual([30, 10, 20, 15, 25, 35]);
    const pct = applyTransform(t(), { type: 'stack', field: 'planned', groupBy: 'isoWeek', offset: 'expand', as: ['s0', 's1'] });
    expect(pct.col('s1')?.[3]).toBeCloseTo(1);
  });

  it('downsamples per group with LTTB', () => {
    const n = 300;
    const big = WorkTable.from({
      fields: [{ name: 'x', type: 'number' }, { name: 'y', type: 'number' }, { name: 'g', type: 'string' }],
      columns: { x: Array.from({ length: n }, (_, i) => i % 150), y: Array.from({ length: n }, (_, i) => Math.sin(i)), g: Array.from({ length: n }, (_, i) => (i < 150 ? 'a' : 'b')) },
    });
    expect(applyTransform(big, { type: 'downsample', method: 'lttb', x: 'x', y: 'y', threshold: 20, groupBy: 'g' }).rowCount).toBe(40);
    const weeks = applyTransform(t(), { type: 'downsample', method: 'lttb', x: 'isoWeek', y: 'planned', threshold: 3 });
    expect(weeks.rowCount).toBe(3);
  });

  it('reports missing fields and leaves the table unchanged', () => {
    const diags: ChartDiagnostic[] = [];
    const out = applyTransforms(t(), [{ type: 'cumulative', field: 'nope' }, { type: 'sort', by: 'missing' }], diags);
    expect(out.rowCount).toBe(6);
    expect(diags.map((d) => d.code)).toEqual(['transform-field-missing', 'transform-field-missing']);
    expect(applyTransforms(t()).rowCount).toBe(6);
  });

  it('keeps every source ref of an aggregated group, not just the first (B1)', () => {
    const refs = table.columns['team']!;
    const withRefs: DataTable = { ...table, sourceRefs: Array.from({ length: refs.length }, (_, i) => ({ file: 'f.xlsx', sheet: String(refs[i]), cell: `D${i + 1}` })) };
    const out = applyTransform(WorkTable.from(withRefs), { type: 'aggregate', groupBy: ['team'], measures: [{ op: 'sum', field: 'p', as: 'p' }] });
    const first = out.sourceRefs?.[0];
    expect(first?.cell).toBe('D1');
    expect(first?.refs?.map((r) => r.cell)).toEqual(['D1', 'D2', 'D3']);
    expect(out.sourceRefs?.[1]?.refs?.map((r) => r.cell)).toEqual(['D4', 'D5', 'D6']);
    expect(mergeSourceRefs([null, undefined])).toBeUndefined();
    expect(mergeSourceRefs([{ sheet: 'a', cell: 'A1' }, { sheet: 'a', cell: 'A1' }])).toEqual({ sheet: 'a', cell: 'A1' });
    const many = mergeSourceRefs(Array.from({ length: MAX_MERGED_REFS + 5 }, (_, i) => ({ sheet: 's', cell: `A${i}` })));
    expect(many?.refs).toHaveLength(MAX_MERGED_REFS);
    expect(many?.truncated).toBe(true);
    expect(mergeSourceRefs([{ sheet: 's', cell: 'A1', truncated: true, refs: [{ sheet: 's', cell: 'A1' }] }])?.truncated).toBe(true);
  });

  it('aggregates with every op and groups rows', () => {
    const v = [3, null, 1, 2];
    expect(aggregate(v, 'sum')).toBe(6);
    expect(aggregate(v, 'mean')).toBe(2);
    expect(aggregate(v, 'min')).toBe(1);
    expect(aggregate(v, 'max')).toBe(3);
    expect(aggregate(v, 'first')).toBe(3);
    expect(aggregate(v, 'last')).toBe(2);
    expect(aggregate(v, 'median')).toBe(2);
    expect(aggregate(v, 'count')).toBe(3);
    expect(aggregate([null], 'sum')).toBeNull();
    expect(groupRows(t(), ['team'])).toEqual([[0, 1, 2], [3, 4, 5]]);
  });

  it('round-trips the working table', () => {
    const typed = WorkTable.from({ fields: [{ name: 'v', type: 'number' }], columns: { v: new Float64Array([1, NaN]) } });
    expect(typed.col('v')).toEqual([1, null]);
    expect(t().toDataTable().columns['p']).toEqual([30, 10, 20, 5, 5, 5]);
    expect(t().numbers('nope')).toBeUndefined();
  });
});
