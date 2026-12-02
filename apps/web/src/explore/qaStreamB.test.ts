/**
 * Stakeholder QA 2026-12-02, stream B (Explore): ratio measures and % formats (CM-01), distinct Pie / Donut and
 * grouped chart types (CM-06), gap-filled weeks (CM-12), preset capability and automatic titles (CM-13),
 * department-level codes (CM-15), high-cardinality defaults (CM-16) and mixed units (CM-22).
 */
import { describe, expect, it } from 'vitest';
import { FIELD_CATALOGUE, type FieldDef, type QueryResult } from '@chartmaker/contracts';
import {
  CHART_TYPES,
  DEPT_CODE_CLAUSE,
  addToWell,
  allowedAggregations,
  chartTypeGroups,
  deriveTitle,
  effectiveHideEmpty,
  emptySpec,
  excludesDeptCodes,
  mixedUnits,
  plotsTeamsOnP6,
  shapeInfo,
  shapeResult,
  toQuerySpec,
  withAutoTitle,
  type BuilderSpec,
} from './model';
import { fromChartSpec, toChartSpec } from './chartSpec';
import { CHART_PRESETS, chartHeight, chartNotes, presetMissingFields, presetSpec } from '../integration/charts';
import { aggregationChoices } from '../pages/ExplorePage';

const asg: FieldDef[] = FIELD_CATALOGUE.filter((f) => f.tables.includes('fact_assignment'));
const hist: FieldDef[] = FIELD_CATALOGUE.filter((f) => f.tables.includes('fact_history'));
const weekly: FieldDef[] = FIELD_CATALOGUE.filter((f) => f.tables.includes('fact_weekly'));
const wells = (w: Partial<BuilderSpec['wells']>): BuilderSpec['wells'] => ({ ...emptySpec().wells, ...w });

/** A query-result-shaped table with one dimension and numeric measures. */
function result(dim: string, cats: string[], measures: Record<string, (number | null)[]>): QueryResult {
  return {
    fields: [{ name: dim, type: 'string', role: 'dimension' }, ...Object.keys(measures).map((m) => ({ name: m, type: 'number' as const, role: 'measure' as const }))],
    columns: [cats, ...Object.values(measures).map((v) => Float64Array.from(v, (x) => (x === null ? NaN : x)))],
    rowCount: cats.length,
    matchedRows: cats.length,
  };
}

describe('CM-01 ratio measures', () => {
  it('queries Growth vs budget (%) as Σ growth hours ÷ Σ budget whatever the aggregation, and formats it as %', () => {
    const spec: BuilderSpec = { ...presetSpec('p6.growth.bar'), aggregation: 'avg' };
    const q = toQuerySpec(spec, asg, ['d'], []);
    expect(q.measures[0]).toEqual({ as: 'growthPct', agg: 'ratio', field: 'growthPct', numerator: { agg: 'sum', field: 'growthHrs' }, denominator: { agg: 'sum', field: 'budget' } });
    expect(toChartSpec(spec).axes?.y?.numberFormat).toBe('#,##0.#%');
    expect(toChartSpec(presetSpec('p6.float.histogram')).axes?.y?.numberFormat).toBe('#,##0');
  });

  it('offers no Sum / Avg for ratio measures, and the hours measure keeps every aggregation', () => {
    expect(allowedAggregations('growthPct', asg)).toEqual([]);
    expect(allowedAggregations('ratio', weekly)).toEqual([]);
    expect(allowedAggregations('growthHrs', asg)).toEqual(['sum', 'avg', 'min', 'max', 'count']);
    expect(aggregationChoices(presetSpec('p6.growth.bar'), asg)).toEqual({ options: [], ratios: ['growthPct'] });
    const mixed = { ...presetSpec('p6.growth.bar'), wells: wells({ x: ['team'], y: ['remaining', 'growthPct'] }) };
    expect(aggregationChoices(mixed, asg)).toEqual({ options: ['sum', 'avg', 'min', 'max', 'count'], ratios: ['growthPct'] });
  });

  it('offers VAC in hours (EAC − budget) as a preset', () => {
    expect(presetSpec('p6.growth.hours').wells.y).toEqual(['growthHrs']);
  });
});

describe('CM-06 chart types', () => {
  it('gives Pie and Donut distinct values that draw with the pie and doughnut plugins', () => {
    const ids = CHART_TYPES.map((t) => t.id);
    expect(new Set(ids).size).toBe(ids.length);
    expect(CHART_TYPES.find((t) => t.id === 'pie')?.name).toBe('Pie');
    expect(CHART_TYPES.find((t) => t.id === 'donut')?.name).toBe('Donut');
    const base = { ...emptySpec('fact_assignment'), wells: wells({ x: ['team'], y: ['remaining'] }) };
    expect(toChartSpec({ ...base, chartType: 'pie' }).type).toBe('pie');
    expect(toChartSpec({ ...base, chartType: 'donut' }).type).toBe('doughnut');
    expect(fromChartSpec(toChartSpec({ ...base, chartType: 'donut' }))?.chartType).toBe('donut');
    // Donuts saved before the fix carried the builder type "pie".
    expect(fromChartSpec({ ...toChartSpec({ ...base, chartType: 'donut' }), app: { builderType: 'pie' } })?.chartType).toBe('donut');
  });

  it('groups every chart type exactly once', () => {
    const groups = chartTypeGroups();
    const listed = groups.flatMap((g) => g.types.map((t) => t.id));
    expect(listed.sort()).toEqual(CHART_TYPES.map((t) => t.id).sort());
    expect(groups.find((g) => g.label === 'Part of a whole')?.types.map((t) => t.id)).toEqual(expect.arrayContaining(['pie', 'donut', 'pieOfPie']));
  });
});

describe('CM-12 missing weeks', () => {
  it('gap-fills the week axis of time charts and names the empty weeks', () => {
    const spec = presetSpec('p6.history.weekly');
    expect(toQuerySpec(spec, hist, ['d'], []).groupBy).toEqual([{ field: 'isoWeek', dense: true }]);
    expect(toQuerySpec({ ...spec, chartType: 'table' }, hist, ['d'], []).groupBy).toEqual([{ field: 'isoWeek' }]);
    const r = shapeResult(spec, result('isoWeek', ['2024-W51', '2024-W52', '2025-W01'], { actual: [5, null, 7] }), hist);
    expect(shapeInfo(r)?.missingWeeks).toEqual(['2024-W52']);
    expect(r.rowCount).toBe(3);
    expect(chartNotes(spec, r, undefined)).toEqual(['No data for 2024-W52 – shown as gaps (Chart → Show empty cells as).']);
    expect(chartNotes(spec, r, 'connect')[0]).toContain('the line connects across them');
    expect(toChartSpec(spec).emptyCells).toBeUndefined(); // engine default: gaps
  });
});

describe('CM-13 presets and titles', () => {
  it('reports the fields a preset needs that the dataset lacks', () => {
    const shaded = CHART_PRESETS.find((p) => p.id === 'pva.shadedGap.weekly')!;
    expect(presetMissingFields(shaded, asg)).toEqual(['isoWeek', 'planned', 'actual']);
    expect(presetMissingFields(shaded, weekly)).toEqual([]);
    expect(presetMissingFields(CHART_PRESETS.find((p) => p.id === 'p6.float.histogram')!, asg)).toEqual([]);
  });

  it('re-derives an automatic title when the chart changes and keeps a typed one', () => {
    const p = presetSpec('pva.shadedGap.weekly');
    expect(p.title).toBe('Planned vs Actual – weekly shaded gap');
    const line = withAutoTitle(p, { ...p, chartType: 'line' }, weekly);
    expect(line.title).toBe('Planned (earned) hours and Worked (actual) hours by ISO week');
    expect(deriveTitle({ ...emptySpec('fact_assignment'), wells: wells({ x: ['team'], y: ['remaining'] }) }, asg)).toBe('Remaining hours by Team');
    const typed = { ...p, title: 'My chart', titleAuto: false };
    expect(withAutoTitle(typed, { ...typed, chartType: 'line' }).title).toBe('My chart');
    const s = addToWell(emptySpec('fact_assignment'), 'y', 'remaining');
    expect(withAutoTitle(emptySpec('fact_assignment'), s, asg).title).toBe('Remaining hours');
    expect(fromChartSpec(toChartSpec(line))?.titleAuto).toBe(true);
    expect(fromChartSpec(toChartSpec(typed))?.titleAuto).toBeUndefined();
  });
});

describe('CM-15 department-level codes', () => {
  it('includes the 6x00 codes in team charts on P6 tables by default and leaves them out on request (PO 2026-12-02)', () => {
    const spec = presetSpec('p6.float.histogram');
    expect(plotsTeamsOnP6(spec)).toBe(true);
    expect(toQuerySpec(spec, asg, ['d'], []).filters).toEqual([]);
    expect(toQuerySpec({ ...spec, excludeDeptCodes: true }, asg, ['d'], []).filters).toEqual([DEPT_CODE_CLAUSE]);
    expect(toQuerySpec({ ...spec, excludeDeptCodes: true, wells: wells({ x: ['status'], y: ['remaining'] }) }, asg, ['d'], []).filters).toEqual([]);
    expect(fromChartSpec(toChartSpec({ ...spec, excludeDeptCodes: true }))?.excludeDeptCodes).toBe(true);
    expect(fromChartSpec(toChartSpec(spec))?.excludeDeptCodes).toBeUndefined();
    // Charts saved before the decision carry `includeDeptCodes: true`; they keep including the codes.
    const legacy = toChartSpec(spec);
    legacy.app = { ...legacy.app, includeDeptCodes: true };
    expect(excludesDeptCodes(fromChartSpec(legacy)!)).toBe(false);
  });
});

describe('CM-16 high-cardinality categories', () => {
  it('opens the float review as a bar ranked largest first with zero teams hidden', () => {
    const spec = presetSpec('p6.float.histogram');
    expect(spec.chartType).toBe('bar');
    expect(toQuerySpec(spec, asg, ['d'], []).sort).toEqual([{ field: 'remaining', direction: 'desc' }]);
    expect(effectiveHideEmpty(spec, asg)).toBe(true);
    const r = shapeResult(spec, result('team', ['612', '613', '614'], { remaining: [10, 0, null] }), asg);
    expect(r.columns[0]).toEqual(['612']);
    expect(shapeInfo(r)?.hiddenEmpty).toEqual(['613', '614']);
    expect(chartNotes(spec, r, undefined)).toEqual(['2 categories with no value hidden (613, 614).']);
  });

  it('pies default to Top 15 + Other above 20 categories, with Other last; the user can switch it off', () => {
    const pie = { ...emptySpec('fact_assignment'), chartType: 'pie', wells: wells({ x: ['team'], y: ['remaining'] }) };
    expect(toQuerySpec(pie, asg, ['d'], []).topN).toEqual({ n: 15, by: 'remaining', field: 'team', otherBucket: true, onlyAbove: 20 });
    expect(toQuerySpec({ ...pie, topN: 5 }, asg, ['d'], []).topN).toEqual({ n: 5, by: 'remaining', field: 'team', otherBucket: true });
    expect(toQuerySpec({ ...pie, topN: 0 }, asg, ['d'], []).topN).toBeUndefined();
    expect(toQuerySpec({ ...pie, chartType: 'bar' }, asg, ['d'], []).topN).toBeUndefined();
    const r = shapeResult(pie, result('team', ['Other', '612', '613'], { remaining: [5, 10, 7] }), asg);
    expect(r.columns[0]).toEqual(['612', '613', 'Other']);
    expect(chartNotes(pie, r, undefined)).toContain('Top 15 shown; the rest are grouped as “Other”.');
  });

  it('grows a horizontal bar chart with its category count', () => {
    const spec = presetSpec('p6.float.histogram');
    const teams = Array.from({ length: 80 }, (_, i) => String(600 + i));
    expect(chartHeight(spec, result('team', teams, { remaining: teams.map(() => 1) }), 320)).toBeGreaterThanOrEqual(80 * 18);
    expect(chartHeight(spec, result('team', teams.slice(0, 5), { remaining: [1, 1, 1, 1, 1] }), 320)).toBe(320);
    expect(chartHeight({ ...spec, chartType: 'column' }, result('team', teams, { remaining: teams.map(() => 1) }), 320)).toBe(320);
  });
});

describe('CM-22 mixed units', () => {
  const spec: BuilderSpec = { ...emptySpec('fact_assignment'), chartType: 'column', wells: wells({ x: ['team'], y: ['remaining', 'growthPct'] }) };

  it('puts the second unit on a secondary axis as a line, formatted as %', () => {
    expect(mixedUnits(spec, asg)).toEqual({ primary: 'hours', secondary: [{ field: 'growthPct', group: 'percent' }] });
    const cs = toChartSpec(spec);
    expect(cs.series).toEqual([{ key: 'growthPct', yAxis: 'secondary', type: 'line' }]);
    expect(cs.axes?.y?.numberFormat).toBe('#,##0');
    expect(cs.axes?.y2?.numberFormat).toBe('#,##0.#%');
    expect(toChartSpec({ ...spec, chartType: 'line' }).series).toEqual([{ key: 'growthPct', yAxis: 'secondary' }]);
  });

  it('leaves families without a secondary axis alone (the page warns instead)', () => {
    expect(toChartSpec({ ...spec, chartType: 'bar' }).series).toBeUndefined();
    expect(mixedUnits({ ...spec, wells: wells({ x: ['team'], y: ['remaining', 'budget'] }) }, asg)).toBeNull();
  });
});

describe('CM-16 presentation', () => {
  it('ranks horizontal bars from the top and greys the Other slice', () => {
    expect(toChartSpec(presetSpec('p6.float.histogram')).axes?.x?.reverse).toBe(true);
    const pie = { ...emptySpec('fact_assignment'), chartType: 'pie', wells: wells({ x: ['team'], y: ['remaining'] }) };
    expect(toChartSpec(pie).series).toEqual([{ key: 'remaining', points: [{ match: { x: 'Other' }, style: { fill: '#9c9c9c' } }] }]);
    expect(toChartSpec({ ...pie, topN: 0 }).series).toBeUndefined();
    expect(fromChartSpec(toChartSpec(pie))?.overrides).toBeUndefined();
  });
});
