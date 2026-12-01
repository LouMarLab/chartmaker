import { describe, expect, it } from 'vitest';
import type { ChartDiagnostic, ChartSpec, DataTable } from '@chartmaker/contracts';
import { bindData, decideXKind } from '../src/data/bind.js';
import type { BindOptions } from '../src/data/bind.js';
import { applyRemap, collectFieldUses, nameSimilarity, resolveFields, suggestFields } from '../src/data/resolve.js';
import { WorkTable, cellKey, compareCells, findField, isMissing, toDateMs, toNumber } from '../src/data/table.js';
import { teamQuarters, weeklyPva } from './fixtures.js';

const opts: BindOptions = { continuousX: false, defaultType: 'column', stackableTypes: new Set(['column', 'line', 'area']) };
const base = (over: Partial<ChartSpec>): ChartSpec => ({ specVersion: 1, id: 't', type: 'column', encodings: {}, ...over });

describe('field resolver', () => {
  const fields = weeklyPva().fields;

  it('maps semantic names, labels and loose names to columns', () => {
    const r = resolveFields(base({ encodings: { x: 'isoWeek', y: ['planned', 'Actual'] } }), fields);
    expect(r.ok).toBe(true);
    expect(r.mapping).toEqual({ isoWeek: 'Week', planned: 'Planned hours', Actual: 'Actual hours' });
    expect(findField(fields, 'planned_hours')?.name).toBe('Planned hours');
    expect(findField(fields, '')).toBeUndefined();
  });

  it('reports missing fields with ranked suggestions and type mismatches', () => {
    const r = resolveFields(base({ encodings: { x: 'week', y: ['plannedHrs', 'isoWeek'] }, dataLabels: { field: 'nope' } }), fields);
    expect(r.ok).toBe(false);
    const planned = r.missing.find((m) => m.ref === 'plannedHrs');
    expect(planned?.suggestions[0]?.field).toBe('planned');
    expect(planned?.types).toEqual(['number']);
    expect(r.typeMismatches).toEqual([{ ref: 'isoWeek', path: 'encodings.y[1]', expected: ['number'], actual: 'string' }]);
    expect(r.missing.find((m) => m.ref === 'nope')?.paths).toEqual(['dataLabels.field']);
  });

  it('treats transform outputs as available', () => {
    const r = resolveFields(
      base({
        encodings: { x: 'isoWeek', y: ['cumPlanned', 'gap', 'r', 'b0', 'P'] },
        transforms: [
          { type: 'cumulative', field: 'planned', as: 'cumPlanned', groupBy: ['isoWeek'], orderBy: 'isoWeek' },
          { type: 'difference', a: 'actual', b: 'planned', as: 'gap' },
          { type: 'ratio', numerator: 'actual', denominator: 'planned', as: 'r' },
          { type: 'stack', field: 'planned', groupBy: 'isoWeek', stackBy: 'isoWeek', as: ['b0', 'b1'] },
          { type: 'aggregate', groupBy: ['isoWeek'], measures: [{ field: 'planned', op: 'sum', as: 'P' }] },
          { type: 'rolling', field: 'actual', window: 3, groupBy: ['isoWeek'], orderBy: 'isoWeek' },
          { type: 'shareOfTotal', field: 'actual', groupBy: ['isoWeek'] },
          { type: 'bin', field: 'actual' },
          { type: 'filter', field: 'actual', op: 'notNull' },
          { type: 'sort', by: ['isoWeek'] },
          { type: 'downsample', method: 'lttb', x: 'isoWeek', y: 'planned', threshold: 10, groupBy: 'isoWeek' },
        ],
      }),
      fields,
    );
    expect(r.missing).toEqual([]);
  });

  it('collects field uses everywhere and remaps specs', () => {
    const spec = base({
      encodings: { x: 'isoWeek', y: ['planned'], series: 'team', tooltip: ['team'], size: 'size' },
      series: [{ key: 'planned', dataLabels: { field: 'lbl' }, errorBars: { y: { type: 'custom', plusField: 'p', minusField: 'm' } } }],
      interaction: { tooltip: { fields: ['team'] }, crossFilter: { fields: ['team'] } },
      annotations: [{ id: 'a', kind: 'text', target: { match: { team: '610' } } }],
      options: { shadedGap: { a: 'planned', b: 'actual' } },
      filters: { hiddenSeries: ['planned'] },
    });
    const uses = collectFieldUses(spec).map((u) => u.path);
    expect(uses).toContain('annotations[0].target.match.team');
    expect(uses).toContain('series[0].errorBars.y.plusField');
    const re = applyRemap(spec, { planned: 'plan', team: 'crew' });
    expect(re.encodings.y).toEqual(['plan']);
    expect(re.encodings.series).toBe('crew');
    expect(re.series?.[0]?.key).toBe('plan');
    expect(re.options?.shadedGap?.a).toBe('plan');
    expect(re.filters?.hiddenSeries).toEqual(['plan']);
    const t = re.annotations?.[0]?.target;
    expect(t && 'match' in t ? t.match : undefined).toEqual({ crew: '610' });
  });

  it('remaps transform outputs named after their input and family measure options', () => {
    const spec = base({
      type: 'gapColumns',
      encodings: { x: 'isoWeek', y: ['planned', 'actual'] },
      transforms: [{ type: 'aggregate', groupBy: ['isoWeek'], measures: [{ field: 'actual', op: 'sum', as: 'actual' }] }],
      options: { gapColumns: { planned: 'planned', actual: 'actual' } },
    });
    const re = applyRemap(spec, { actual: 'worked' });
    expect(re.transforms?.[0]).toMatchObject({ measures: [{ field: 'worked', as: 'worked' }] });
    expect(re.options?.gapColumns).toEqual({ planned: 'planned', actual: 'worked' });
    expect(re.encodings.y).toEqual(['planned', 'worked']);
  });

  it('scores name similarity', () => {
    expect(nameSimilarity('planned', 'Planned')).toBe(1);
    expect(nameSimilarity('plan', 'planned')).toBe(0.8);
    expect(nameSimilarity('abc', 'xyz')).toBe(0);
    expect(nameSimilarity('', 'x')).toBe(0);
    expect(suggestFields('hours', ['number'], fields).length).toBeGreaterThan(0);
  });
});

describe('cell helpers', () => {
  it('detects missing values incl. #N/A', () => {
    expect([null, NaN, '', '#N/A'].every((v) => isMissing(v))).toBe(true);
    expect(isMissing(0)).toBe(false);
    expect(toNumber('12.5')).toBe(12.5);
    expect(toNumber(true)).toBe(1);
    expect(toNumber('x')).toBeNull();
    expect(toNumber(Infinity)).toBeNull();
    expect(toDateMs('2026-W01')).toBe(Date.UTC(2025, 11, 29));
    expect(toDateMs(true)).toBeNull();
    expect(cellKey(null)).toBe('');
    expect(compareCells(null, 1)).toBe(1);
    expect(compareCells(1, null)).toBe(-1);
    expect(compareCells(null, null)).toBe(0);
    expect(compareCells('b', 'a')).toBe(1);
    expect(compareCells('a', 'a')).toBe(0);
  });
});

describe('data binding', () => {
  const long = WorkTable.from(teamQuarters());

  it('binds wide data: one series per measure, aligned to categories', () => {
    const d: ChartDiagnostic[] = [];
    const b = bindData(base({ encodings: { x: 'isoWeek', y: ['planned', 'actual'] } }), WorkTable.from(weeklyPva(5)), opts, d);
    expect(b.xKind).toBe('category');
    expect(b.series.map((s) => s.label)).toEqual(['Planned', 'Actual']);
    expect(b.categories).toHaveLength(5);
    expect(b.series[1]?.points.every((p, i) => p.index === i)).toBe(true);
    expect(d).toEqual([]);
  });

  it('binds long data with a series field and aggregates duplicates', () => {
    const b = bindData(base({ encodings: { x: 'quarter', y: 'hours', series: 'team' } }), long, opts, []);
    expect(b.series.map((s) => s.key)).toEqual(['610', '620', '630', '640']);
    const sum = bindData(base({ encodings: { x: 'quarter', y: 'hours' } }), long, opts, []);
    expect(sum.series[0]?.points[0]?.raw).toBe(1000 + 1350 + 1700 + 2050);
    const mean = bindData(base({ encodings: { x: 'quarter', y: 'hours', aggregate: 'mean' } }), long, opts, []);
    expect(mean.series[0]?.points[0]?.raw).toBe((1000 + 1350 + 1700 + 2050) / 4);
    const both = bindData(base({ encodings: { x: 'quarter', y: ['hours', 'capacity'], series: 'team' } }), long, opts, []);
    expect(both.series).toHaveLength(8);
    expect(both.series[0]?.label).toBe('610 – Hours');
  });

  it('switches rows and columns', () => {
    const b = bindData(base({ encodings: { x: 'quarter', y: 'hours', series: 'team' }, switchRowColumn: true }), long, opts, []);
    expect(b.categories.map((c) => c.key)).toEqual(['610', '620', '630', '640']);
    expect(b.series.map((s) => s.key)).toEqual(['2026-Q1', '2026-Q2', '2026-Q3', '2026-Q4']);
    expect(b.series[1]?.points[0]?.raw).toBe(1180);
  });

  it('sorts and filters categories, hides series', () => {
    const spec = base({
      encodings: { x: 'team', y: 'hours' },
      sort: { by: 'value', order: 'descending' },
      filters: { hiddenCategories: ['630'], hiddenSeries: [] },
    });
    const b = bindData(spec, long, opts, []);
    expect(b.categories.map((c) => c.key)).toEqual(['640', '620', '610']);
    expect(b.series[0]?.points.map((p) => p.index)).toEqual([0, 1, 2]);
    const byLabel = bindData(base({ encodings: { x: 'team', y: 'hours' }, sort: { by: 'label', order: 'descending' } }), long, opts, []);
    expect(byLabel.categories[0]?.key).toBe('640');
    const byX = bindData(base({ encodings: { x: 'team', y: 'hours' }, sort: { by: 'x' } }), long, opts, []);
    expect(byX.categories[0]?.key).toBe('610');
    const bySeries = bindData(base({ encodings: { x: 'quarter', y: 'hours', series: 'team' }, sort: { by: 'value', series: '630' } }), long, opts, []);
    expect(bySeries.categories[0]?.key).toBe('2026-Q2');
    const hidden = bindData(base({ encodings: { x: 'quarter', y: 'hours', series: 'team' }, filters: { hiddenSeries: ['620'] }, series: [{ key: '610', hidden: true }] }), long, opts, []);
    expect(hidden.series.filter((s) => s.hidden).map((s) => s.key)).toEqual(['610', '620']);
  });

  it('handles empty cells and stacking (gap / zero, stacked, 100 %)', () => {
    const t = WorkTable.from(weeklyPva(10));
    const gap = bindData(base({ encodings: { x: 'isoWeek', y: ['actual'] } }), t, opts, []);
    expect(gap.series[0]?.points[7]?.y).toBeNull();
    const zero = bindData(base({ encodings: { x: 'isoWeek', y: ['actual'] }, emptyCells: 'zero' }), t, opts, []);
    expect(zero.series[0]?.points[7]?.y).toBe(0);
    const stacked = bindData(base({ variant: 'stacked', encodings: { x: 'quarter', y: 'hours', series: 'team' } }), long, opts, []);
    expect(stacked.series[1]?.points[0]).toMatchObject({ y0: 1000, y: 2350, raw: 1350 });
    const pct = bindData(base({ variant: 'stacked100', encodings: { x: 'quarter', y: 'hours', series: 'team' } }), long, opts, []);
    expect(pct.series[3]?.points[0]?.y).toBeCloseTo(1);
    expect(pct.series[0]?.percent).toBe(true);
  });

  it('decides x kinds and binds dates and continuous x', () => {
    const t = WorkTable.from(weeklyPva(4));
    expect(decideXKind(base({ encodings: { x: 'isoWeek' }, axes: { x: { type: 'date' } } }), t, false)).toBe('date');
    expect(decideXKind(base({ encodings: { x: 'isoWeek' }, axes: { x: { type: 'linear' } } }), t, false)).toBe('linear');
    expect(decideXKind(base({ encodings: { x: 'isoWeek' }, axes: { x: { type: 'band' } } }), t, false)).toBe('category');
    expect(decideXKind(base({ encodings: {} }), t, false)).toBe('category');
    expect(decideXKind(base({ encodings: { x: 'missing' } }), t, false)).toBe('category');
    const dated = bindData(base({ encodings: { x: 'isoWeek', y: 'planned' }, axes: { x: { type: 'date' } } }), t, opts, []);
    expect(dated.xKind).toBe('date');
    expect(dated.series[0]?.points[0]?.x).toBe(Date.UTC(2025, 11, 29));
    const dt: DataTable = {
      fields: [{ name: 'd', type: 'date' }, { name: 'v', type: 'number' }, { name: 'n', type: 'number' }],
      columns: { d: [Date.UTC(2026, 0, 5), Date.UTC(2026, 0, 12), null], v: [1, 2, 3], n: [3, 1, 2] },
    };
    const auto = bindData(base({ encodings: { x: 'd', y: 'v' } }), WorkTable.from(dt), opts, []);
    expect(auto.xKind).toBe('date');
    expect(auto.categories.map((c) => c.label)).toEqual(['2026-01-05', '2026-01-12']);
    const cont = bindData(base({ encodings: { x: 'n', y: 'v' } }), WorkTable.from(dt), { ...opts, continuousX: true }, []);
    expect(cont.xKind).toBe('linear');
    expect(cont.series[0]?.points.map((p) => p.x)).toEqual([3, 1, 2]);
    const noX = bindData(base({ encodings: { y: 'v' } }), WorkTable.from(dt), { ...opts, continuousX: true }, []);
    expect(noX.xKind).toBe('category');
    expect(noX.categories.map((c) => c.key)).toEqual(['1', '2', '3']);
    const catDates = bindData(base({ encodings: { x: 'd', y: 'v' }, axes: { x: { type: 'category' } } }), WorkTable.from(dt), opts, []);
    expect(catDates.categories[0]?.label).toBe('2026-01-05');
  });

  it('reports missing measures and series fields', () => {
    const d: ChartDiagnostic[] = [];
    const b = bindData(base({ encodings: { x: 'quarter', y: ['nope'], series: 'nada' } }), long, opts, d);
    expect(b.series).toEqual([]);
    expect(d.map((x) => x.code)).toEqual(['field-missing', 'no-measures', 'field-missing']);
  });
});
