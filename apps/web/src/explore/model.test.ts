import { describe, expect, it } from 'vitest';
import { FIELD_CATALOGUE, type FieldDef } from '@chartmaker/contracts';
import { compileChart, renderSvgString } from '@chartmaker/chart-engine';
import { addToWell, CHART_TYPES, emptySpec, moveInWell, recommendChartTypes, removeFromWell, rowLimitNotice, toQuerySpec, type BuilderSpec } from './model';
import { builderTags, deepDiff, deepMerge, engineDraws, fromChartSpec, overridesFor, toChartSpec, toDataTable } from './chartSpec';
import { presetSpec, CHART_PRESETS, extractSeries, seriesSpec, seriesToResult } from '../integration/charts';

const weeklyFields: FieldDef[] = FIELD_CATALOGUE.filter((f) => f.tables.includes('fact_weekly'));

describe('field wells', () => {
  it('keeps single-field wells single and a field in one well at a time', () => {
    let s = addToWell(emptySpec(), 'x', 'isoWeek');
    s = addToWell(s, 'x', 'team');
    expect(s.wells.x).toEqual(['team']);
    s = addToWell(s, 'y', 'planned');
    s = addToWell(s, 'y', 'actual');
    s = addToWell(s, 'series', 'team');
    expect(s.wells.x).toEqual([]);
    expect(s.wells.series).toEqual(['team']);
    s = moveInWell(s, 'y', 'actual', -1);
    expect(s.wells.y).toEqual(['actual', 'planned']);
    s = removeFromWell(s, 'y', 'actual');
    expect(s.wells.y).toEqual(['planned']);
  });
});

describe('query building', () => {
  it('groups by dimensions and aggregates measures named after their fields', () => {
    const spec: BuilderSpec = { ...presetSpec('pva.shadedGap.weekly'), aggregation: 'avg' };
    const q = toQuerySpec(spec, weeklyFields, ['d1'], []);
    // A gap-filled week axis (CM-12).
    expect(q.groupBy).toEqual([{ field: 'isoWeek', dense: true }]);
    expect(q.measures).toEqual([
      { as: 'planned', agg: 'avg', field: 'planned' },
      { as: 'actual', agg: 'avg', field: 'actual' },
    ]);
    expect(q.sort).toEqual([{ field: 'isoWeek', direction: 'asc' }]);
  });

  it('uses the ratio of sums for ratio fields and adds ratio-window inputs', () => {
    const spec = { ...emptySpec(), wells: { ...emptySpec().wells, x: ['team'], y: ['ratio'] }, window: { kind: 'ratio' as const, numerator: 'planned', denominator: 'actual' } };
    const q = toQuerySpec(spec, weeklyFields, ['d1'], []);
    expect(q.measures[0]).toMatchObject({ as: 'ratio', agg: 'ratio', numerator: { agg: 'sum', field: 'planned' } });
    expect(q.measures.map((m) => m.as)).toEqual(['ratio', 'planned', 'actual']);
  });

  it('bins ISO weeks to coarser grains', () => {
    const q = toQuerySpec({ ...presetSpec('pva.zeroPlanned'), timeBin: 'quarter' }, weeklyFields, ['d1'], []);
    expect(q.groupBy[0]).toEqual({ field: 'isoWeek', timeBin: 'quarter', dense: true });
  });
});

describe('gallery recommendations', () => {
  it('puts the shaded-gap preset first for Planned vs Actual data', () => {
    const recs = recommendChartTypes(presetSpec('pva.zeroPlanned'), weeklyFields, 'pva-workbook');
    expect(recs[0]).toMatchObject({ chartType: 'shadedGap', presetId: 'pva.shadedGap.weekly' });
    expect(recs.map((r) => r.chartType)).toContain('line');
  });

  it('suggests scatter for two measures and heatmap for two dimensions', () => {
    const p6 = FIELD_CATALOGUE.filter((f) => f.tables.includes('fact_assignment'));
    const two = { ...emptySpec('fact_assignment'), wells: { ...emptySpec().wells, x: ['budget'], y: ['remaining'] } };
    expect(recommendChartTypes(two, p6, 'p6-assignments')[0]!.chartType).toBe('scatter');
    const heat = { ...emptySpec('fact_assignment'), wells: { ...emptySpec().wells, x: ['team'], series: ['status'], y: ['remaining'] } };
    expect(recommendChartTypes(heat, p6, 'p6-assignments').map((r) => r.chartType)).toContain('heatmap');
  });
});

describe('query row limits (M10)', () => {
  it('downsamples line-like charts without windows and words the notices', () => {
    const line = { ...presetSpec('pva.shadedGap.weekly') };
    expect(toQuerySpec(line, weeklyFields, ['d'], []).downsample).toEqual({ x: 'isoWeek', y: 'planned', threshold: 3000 });
    expect(toQuerySpec(presetSpec('pva.shadedGap.cumulative'), weeklyFields, ['d'], []).downsample).toBeUndefined();
    expect(toQuerySpec({ ...line, chartType: 'column' }, weeklyFields, ['d'], []).downsample).toBeUndefined();
    expect(toQuerySpec(line, weeklyFields, ['d'], []).limit).toBe(5000);
    expect(rowLimitNotice(null)).toBeNull();
    expect(rowLimitNotice({ rowCount: 10 })).toBeNull();
    expect(rowLimitNotice({ rowCount: 5000, truncated: true, totalRows: 12345 })).toBe('Showing the first 5,000 of 12,345 rows – aggregate to a coarser grain (fewer fields in X, Series or Colour) or filter to see everything.');
    expect(rowLimitNotice({ rowCount: 3000, downsampledFrom: 40000 })).toMatch(/^40,000 points drawn as 3,000/);
  });
});

describe('builder ⇄ ChartSpec', () => {
  it('round-trips every preset through the stored chart spec', () => {
    for (const p of CHART_PRESETS) {
      const b = p.build();
      const back = fromChartSpec(toChartSpec(b));
      expect(back, p.id).not.toBeNull();
      expect(back!.chartType, p.id).toBe(b.chartType);
      expect(back!.wells, p.id).toEqual(b.wells);
      expect(back!.window, p.id).toEqual(b.window);
      expect(back!.table, p.id).toBe(b.table);
    }
  });

  it('builds the shaded-gap spec from the engine preset and renders it', () => {
    const spec = toChartSpec(presetSpec('pva.shadedGap.cumulative'));
    expect(spec.type).toBe('shadedGap');
    expect(spec.transforms?.map((t) => t.type)).toEqual(['sort', 'cumulative', 'cumulative']);
    const table = toDataTable(
      seriesToResult('isoWeek', ['2026-W01', '2026-W02', '2026-W03'], [
        { name: 'planned', values: [10, 20, 5] },
        { name: 'actual', values: [12, 8, 9] },
      ]),
    );
    // seriesToResult names measures m0/m1; rename for the semantic binding.
    table.fields[1]!.name = 'planned';
    table.fields[2]!.name = 'actual';
    table.columns = { isoWeek: table.columns.isoWeek!, planned: table.columns.m0!, actual: table.columns.m1! };
    const { scene, diagnostics } = compileChart(spec, table, { width: 600, height: 300, theme: 'light' });
    expect(diagnostics.filter((d) => d.level === 'error')).toEqual([]);
    expect(renderSvgString(scene)).toContain('<svg');
  });

  it('maps stacked, combo and time grain', () => {
    const b = { ...presetSpec('pva.zeroPlanned'), chartType: 'combo' as const, wells: { ...emptySpec().wells, x: ['isoWeek'], y: ['planned', 'actual'] }, timeBin: 'month' as const };
    const s = toChartSpec(b);
    expect(s.type).toBe('column');
    // m15: the line of a column + line combo sits on the secondary axis.
    expect(s.series).toEqual([{ key: 'actual', type: 'line', yAxis: 'secondary' }]);
    expect(s.axes?.x).toMatchObject({ type: 'category', baseUnit: 'month' });
    expect(fromChartSpec(s)).toMatchObject({ chartType: 'combo', timeBin: 'month' });
    expect(fromChartSpec(s)?.overrides).toBeUndefined();
    expect(toChartSpec({ ...b, chartType: 'stackedColumn' }).variant).toBe('stacked');
    // Same-axis combos (ad-hoc hour series, combos saved before m15) keep one axis and round-trip.
    const same = toChartSpec({ ...b, comboSameAxis: true });
    expect(same.series).toEqual([{ key: 'actual', type: 'line' }]);
    expect(fromChartSpec(same)).toMatchObject({ comboSameAxis: true });
    expect(fromChartSpec(same)?.overrides).toBeUndefined();
    expect(seriesSpec('combo', 'T', 'Quarter', 3).comboSameAxis).toBe(true);
  });

  it('keeps app metadata in spec.app, not in name, and still reads legacy name tags (n3)', () => {
    const b = { ...emptySpec('fact_assignment'), chartType: 'stackedColumn' as const, wells: { ...emptySpec().wells, x: ['team'], y: ['remaining'] } };
    const s = toChartSpec(b);
    expect(s.app).toEqual({ builderType: 'stackedColumn', table: 'fact_assignment', titleAuto: true });
    expect(s.name).toBeUndefined();
    expect(fromChartSpec(s)).toMatchObject({ chartType: 'stackedColumn', table: 'fact_assignment' });
    const { app: _a, ...legacy } = s;
    expect(fromChartSpec({ ...legacy, name: 'stackedColumn|fact_assignment' })).toMatchObject({ chartType: 'stackedColumn', table: 'fact_assignment' });
    expect(builderTags({ ...legacy, name: 'A plain name' })).toEqual({});
  });

  it('round-trips tooltip fields and queries them as measures (B1)', () => {
    const b = { ...presetSpec('pva.zeroPlanned'), tooltipFields: ['planned'] };
    const s = toChartSpec(b);
    expect(s.interaction?.tooltip).toMatchObject({ fields: ['planned'], showSource: true });
    expect(fromChartSpec(s)).toMatchObject({ tooltipFields: ['planned'] });
    expect(fromChartSpec(s)?.overrides).toBeUndefined();
    const q = toQuerySpec(b, weeklyFields, ['d1'], []);
    expect(q.measures.map((m) => m.as)).toEqual(['actual', 'planned']);
    expect(q.includeSourceRefs).toBe(true);
  });
});

describe('inspector overrides', () => {
  it('stores only the edited parts and survives a save/reload round trip', () => {
    const b = presetSpec('pva.shadedGap.weekly');
    const edited = toChartSpec(b);
    edited.legend = { ...(edited.legend ?? {}), position: 'bottom' };
    edited.series = [{ key: 'planned', label: 'Plan', style: { stroke: { color: '#ff0000', width: 3 } } }, ...(edited.series ?? []).slice(1)];
    const o = overridesFor(b, edited);
    expect(o).toMatchObject({ legend: { position: 'bottom' } });
    const withO = { ...b, overrides: o! };
    expect(toChartSpec(withO).legend?.position).toBe('bottom');
    const back = fromChartSpec(toChartSpec(withO))!;
    expect(toChartSpec(back)).toEqual(toChartSpec(withO));
    expect(deepDiff({ a: 1, b: { c: 2 } }, { a: 1, b: { c: 3 } })).toEqual({ b: { c: 3 } });
    expect(deepMerge({ a: 1, b: { c: 2, d: 4 } }, { b: { c: 3 } })).toEqual({ a: 1, b: { c: 3, d: 4 } });
  });

  it('keeps series order, picture/texture fills and distinct patterns as overrides; removing them restores the base (H2)', () => {
    const b = presetSpec('pva.shadedGap.weekly');
    const edited = toChartSpec(b);
    edited.seriesOrder = ['actual', 'planned'];
    edited.accessibility = { ...(edited.accessibility ?? {}), distinctPatterns: true };
    edited.style = { ...(edited.style ?? {}), plotArea: { fill: { type: 'texture', texture: 'canvas' } } };
    const o = overridesFor(b, edited)!;
    expect(o).toMatchObject({ seriesOrder: ['actual', 'planned'], accessibility: { distinctPatterns: true }, style: { plotArea: { fill: { type: 'texture' } } } });
    const back = toChartSpec({ ...b, overrides: o });
    expect(back.seriesOrder).toEqual(['actual', 'planned']);
    const { seriesOrder: _s, ...reset } = back;
    expect(overridesFor(b, reset as typeof back)?.seriesOrder).toBeUndefined();
  });

  it('offers every engine chart family whose fields the wells satisfy', () => {
    const b = presetSpec('pva.shadedGap.weekly');
    const ids = recommendChartTypes(b, weeklyFields, 'pva-workbook').map((r) => r.chartType);
    expect(ids[0]).toBe('shadedGap');
    expect(ids).toEqual(expect.arrayContaining(['sCurve', 'variance']));
    expect(CHART_TYPES.some((t) => t.id === 'waterfall')).toBe(true);
    expect(engineDraws('heatmap')).toBe(true);
    expect(engineDraws('pie')).toBe(true);
  });
});

describe('preview series extraction', () => {
  it('pivots a series field into one series per value', () => {
    const r = {
      fields: [
        { name: 'isoWeek', type: 'week' as const, role: 'dimension' as const },
        { name: 'team', type: 'string' as const, role: 'dimension' as const },
        { name: 'actual', type: 'number' as const, role: 'measure' as const },
      ],
      columns: [
        ['W1', 'W1', 'W2'],
        ['612', '618', '612'],
        [1, 2, 3],
      ],
      rowCount: 3,
      matchedRows: 3,
    };
    const spec = { ...emptySpec(), wells: { ...emptySpec().wells, x: ['isoWeek'], series: ['team'], y: ['actual'] } };
    const d = extractSeries(spec, r);
    expect(d.categories).toEqual(['W1', 'W2']);
    expect(d.series).toEqual([
      { name: '612', values: [1, 3] },
      { name: '618', values: [2, null] },
    ]);
  });
});
