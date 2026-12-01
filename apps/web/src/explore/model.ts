/**
 * Chart-builder model: the builder spec (chart type, field wells, aggregation/window options, style overrides), its
 * translation to a worker `QuerySpec`, and the guided gallery's recommendations.
 *
 * `explore/chartSpec.ts` maps it to (and back from) the chart-engine `ChartSpec` stored in chart definitions.
 */
import { coreRegistry, type ChartTypePlugin } from '@chartmaker/chart-engine';
import type {
  CanonicalTableName,
  ChartStyleSpec,
  DatasetKind,
  FieldDef,
  FilterClause,
  GroupBySpec,
  MeasureSpec,
  QuerySpec,
  TimeBin,
} from '@chartmaker/contracts';

/** Chart types offered by the gallery (ids follow docs/CHART_CATALOGUE.md families). */
export type ChartTypeId =
  | 'shadedGap'
  | 'line'
  | 'area'
  | 'column'
  | 'stackedColumn'
  | 'bar'
  | 'combo'
  | 'scatter'
  | 'bubble'
  | 'heatmap'
  | 'pie'
  | 'table'
  | 'kpi'
  // Any other chart-engine plugin id (radar, waterfall, sCurve, controlChart …).
  | (string & {});

/** Gallery metadata of a chart type. */
export interface ChartTypeInfo {
  id: ChartTypeId;
  name: string;
  /** One-line purpose. */
  blurb: string;
}

const BUILDER_TYPES: readonly ChartTypeInfo[] = [
  { id: 'shadedGap', name: 'Planned vs Actual – shaded gap', blurb: 'Two lines, gap shaded green/red where one leads' },
  { id: 'line', name: 'Line', blurb: 'Trends over weeks' },
  { id: 'area', name: 'Area', blurb: 'Volume over time' },
  { id: 'column', name: 'Column', blurb: 'Compare values by category or week' },
  { id: 'stackedColumn', name: 'Stacked column', blurb: 'Parts of a total over time' },
  { id: 'bar', name: 'Bar', blurb: 'Rank categories' },
  { id: 'combo', name: 'Column + line', blurb: 'Hours as columns, a rate or capacity as a line' },
  { id: 'scatter', name: 'Scatter', blurb: 'Relationship of two measures' },
  { id: 'bubble', name: 'Bubble', blurb: 'Three measures at once' },
  { id: 'heatmap', name: 'Heatmap', blurb: 'Two dimensions × one measure' },
  { id: 'pie', name: 'Donut', blurb: 'Share of a total (few categories)' },
  { id: 'table', name: 'Table', blurb: 'Exact numbers' },
  { id: 'kpi', name: 'KPI tile', blurb: 'One headline number' },
];

/** Builder ids that are not engine plugin ids, mapped to the plugin that draws them. */
export const BUILDER_TO_ENGINE: Readonly<Record<string, string>> = { stackedColumn: 'column', combo: 'column', pie: 'doughnut' };

/** Engine plugins the wells can drive (channels x, y, series, size). */
function wellPlugins(): ChartTypePlugin[] {
  const builder = new Set(BUILDER_TYPES.map((t) => BUILDER_TO_ENGINE[t.id] ?? t.id));
  const wellChannels = new Set(['x', 'y', 'series', 'size', 'color', 'facet']);
  return coreRegistry.list().filter((p) => !builder.has(p.id) && p.fieldRequirements.every((r) => !r.required || wellChannels.has(r.channel)));
}

/** Every chart type of the gallery: the builder's own entries, then the other engine plugins (from their metadata). */
export const CHART_TYPES: readonly ChartTypeInfo[] = [...BUILDER_TYPES, ...wellPlugins().map((p) => ({ id: p.id, name: p.label, blurb: p.description }))];

/** Field wells. */
export type WellId = 'x' | 'y' | 'series' | 'size' | 'color' | 'facet';

export const WELLS: readonly { id: WellId; label: string; max: number; accepts: 'dimension' | 'measure' | 'any' }[] = [
  { id: 'x', label: 'X axis', max: 1, accepts: 'any' },
  { id: 'y', label: 'Y values', max: 4, accepts: 'any' },
  { id: 'series', label: 'Series', max: 1, accepts: 'dimension' },
  { id: 'size', label: 'Size', max: 1, accepts: 'measure' },
  { id: 'color', label: 'Colour', max: 1, accepts: 'any' },
  { id: 'facet', label: 'Small multiples', max: 1, accepts: 'dimension' },
];

/** Aggregation of the Y measures. */
export type BuilderAggregation = 'sum' | 'avg' | 'min' | 'max' | 'count';

/** Window / derived-value option. */
export type BuilderWindow =
  | { kind: 'none' }
  | { kind: 'cumulative' }
  | { kind: 'rolling'; n: number }
  | { kind: 'shareOfTotal' }
  | { kind: 'ratio'; numerator: string; denominator: string };

/** The builder spec (what the Explore page edits and saves). */
export interface BuilderSpec {
  chartType: ChartTypeId;
  title: string;
  table: CanonicalTableName;
  wells: Record<WellId, string[]>;
  aggregation: BuilderAggregation;
  window: BuilderWindow;
  timeBin?: TimeBin;
  /** Preset it came from. */
  presetId?: string;
  /** Extra measures listed in the tooltip (queried at the chart's grain). */
  tooltipFields?: string[];
  /** Column + line: draw the line on the same axis as the columns (default: its own secondary axis, m15). */
  comboSameAxis?: boolean;
  /** Chart style (palette, chart/plot area defaults). */
  style: ChartStyleSpec;
  /**
   * Element formatting from the inspector, copy/paste style and the format painter: a deep patch over the generated
   * `ChartSpec` (series styles, axes, titles, legend, data labels, per-point overrides …).
   */
  overrides?: Record<string, unknown>;
}

/** An empty spec for a table. */
export function emptySpec(table: CanonicalTableName = 'fact_weekly'): BuilderSpec {
  return {
    chartType: 'column',
    title: 'Untitled chart',
    table,
    wells: { x: [], y: [], series: [], size: [], color: [], facet: [] },
    aggregation: 'sum',
    window: { kind: 'none' },
    style: {},
  };
}

/** Adds a field to a well (respecting the well's capacity: a full single-field well is replaced). */
export function addToWell(spec: BuilderSpec, well: WellId, field: string): BuilderSpec {
  const info = WELLS.find((w) => w.id === well)!;
  const current = spec.wells[well].filter((f) => f !== field);
  const next = info.max === 1 ? [field] : [...current, field].slice(-info.max);
  // A field lives in one well at a time.
  const wells = Object.fromEntries(
    Object.entries(spec.wells).map(([k, v]) => [k, k === well ? next : v.filter((f) => f !== field)]),
  ) as Record<WellId, string[]>;
  return { ...spec, wells };
}

/** Removes a field from a well. */
export function removeFromWell(spec: BuilderSpec, well: WellId, field: string): BuilderSpec {
  return { ...spec, wells: { ...spec.wells, [well]: spec.wells[well].filter((f) => f !== field) } };
}

/** Moves a field within a well by `delta` positions. */
export function moveInWell(spec: BuilderSpec, well: WellId, field: string, delta: number): BuilderSpec {
  const list = [...spec.wells[well]];
  const i = list.indexOf(field);
  const j = i + delta;
  if (i < 0 || j < 0 || j >= list.length) return spec;
  [list[i], list[j]] = [list[j]!, list[i]!];
  return { ...spec, wells: { ...spec.wells, [well]: list } };
}

function isTime(f: FieldDef | undefined): boolean {
  return !!f && (f.type === 'week' || f.type === 'date' || f.name === 'reportWeek');
}

/**
 * Builds the worker query for a spec: filter, group by the dimensions in X/series/colour/facet and aggregate the
 * measures (each output column is named after its field). Windows (cumulative, rolling, share of total, ratio of
 * two measures) are chart transforms applied by the chart engine on this aggregated table (see `toChartSpec`).
 */
export function toQuerySpec(spec: BuilderSpec, fields: readonly FieldDef[], datasetIds: string[], filters: FilterClause[]): QuerySpec {
  const byName = new Map(fields.map((f) => [f.name, f]));
  const dims = [...spec.wells.x, ...spec.wells.series, ...spec.wells.color, ...spec.wells.facet].filter(
    (f, i, a) => a.indexOf(f) === i && byName.get(f)?.role !== 'measure',
  );
  const groupBy: GroupBySpec[] = dims.map((f) => {
    const g: GroupBySpec = { field: f };
    if (spec.timeBin && byName.get(f)?.type === 'week') g.timeBin = spec.timeBin;
    return g;
  });
  const measureFields = [...spec.wells.y, ...spec.wells.size, ...spec.wells.x, ...spec.wells.color, ...(spec.tooltipFields ?? [])].filter(
    (f, i, a) => a.indexOf(f) === i && byName.get(f)?.role === 'measure',
  );
  if (spec.window.kind === 'ratio') {
    for (const f of [spec.window.numerator, spec.window.denominator]) if (!measureFields.includes(f)) measureFields.push(f);
  }
  const measures: MeasureSpec[] = measureFields.map((f) => {
    const def = byName.get(f);
    if (def?.defaultAgg === 'ratio' && def.ratioOf) {
      return { as: f, agg: 'ratio', numerator: { agg: 'sum', field: def.ratioOf[0] }, denominator: { agg: 'sum', field: def.ratioOf[1] } };
    }
    if (spec.window.kind === 'ratio' && (f === spec.window.numerator || f === spec.window.denominator)) return { as: f, agg: 'sum', field: f };
    return { as: f, agg: spec.aggregation, field: f };
  });
  const q: QuerySpec = { datasetIds, table: spec.table, filters, groupBy, measures };
  const firstMeasure = measures[0];
  if (spec.chartType === 'bar' && firstMeasure) q.sort = [{ field: firstMeasure.as, direction: 'desc' }];
  else if (dims[0]) q.sort = [{ field: dims[0], direction: 'asc' }];
  q.limit = QUERY_ROW_LIMIT;
  // Line-like charts with one row per x keep their shape on long series: LTTB in the worker, below the limit (M10).
  const x = dims[0];
  // Not with chart-side windows (cumulative, rolling, share): they need every row.
  if (x && firstMeasure && LINE_LIKE.has(spec.chartType) && dims.length === 1 && spec.window.kind === 'none') q.downsample = { x, y: firstMeasure.as, threshold: DOWNSAMPLE_THRESHOLD };
  // Tooltips offer "Show source": the worker returns the cells behind every aggregated row (B1).
  q.includeSourceRefs = true;
  return q;
}

/** Rows a chart query returns at most (aggregated groups). */
export const QUERY_ROW_LIMIT = 5000;
/** Line-like charts are LTTB-downsampled to this many points. */
export const DOWNSAMPLE_THRESHOLD = 3000;
const LINE_LIKE = new Set(['line', 'area', 'shadedGap', 'sCurve']);

/** The "showing first N of M rows" notice for a truncated or downsampled result (M10), or null. */
export function rowLimitNotice(r: { truncated?: boolean; rowCount: number; totalRows?: number; downsampledFrom?: number } | null | undefined): string | null {
  if (!r) return null;
  const n = (v: number): string => v.toLocaleString('en-US');
  if (r.truncated) return `Showing the first ${n(r.rowCount)}${r.totalRows ? ` of ${n(r.totalRows)}` : ''} rows – aggregate to a coarser grain (fewer fields in X, Series or Colour) or filter to see everything.`;
  if (r.downsampledFrom) return `${n(r.downsampledFrom)} points drawn as ${n(r.rowCount)} (shape-preserving downsampling) – filter or zoom in for every point.`;
  return null;
}

/** Output column of a builder window (`planned (cumulative)` style names are not used: windows replace values). */
export function ratioName(w: Extract<BuilderWindow, { kind: 'ratio' }>): string {
  return `${w.numerator} ÷ ${w.denominator}`;
}

/** A gallery recommendation. */
export interface Recommendation {
  chartType: ChartTypeId;
  presetId?: string;
  score: number;
  why: string;
}

/**
 * Ranks chart types for the fields currently in the wells (and the dataset kind). For PvA data with Planned and
 * Actual available, the shaded-gap preset always comes first.
 */
export function recommendChartTypes(spec: BuilderSpec, fields: readonly FieldDef[], kind?: DatasetKind): Recommendation[] {
  const byName = new Map(fields.map((f) => [f.name, f]));
  const used = Object.values(spec.wells).flat();
  const measures = used.filter((f) => byName.get(f)?.role === 'measure');
  const dims = used.filter((f) => byName.get(f)?.role === 'dimension');
  const timeDims = dims.filter((f) => isTime(byName.get(f)));
  const catDims = dims.filter((f) => !isTime(byName.get(f)));
  const recs: Recommendation[] = [];
  const add = (chartType: ChartTypeId, score: number, why: string, presetId?: string): void => {
    const r: Recommendation = { chartType, score, why };
    if (presetId) r.presetId = presetId;
    recs.push(r);
  };
  const hasPva = byName.has('planned') && byName.has('actual');
  if ((kind === 'pva-workbook' || kind === 'psr-raw' || kind === undefined) && hasPva) {
    add('shadedGap', 100, 'Planned vs Actual data: the gap between the lines is shaded', 'pva.shadedGap.weekly');
  }
  if (timeDims.length && measures.length) {
    add('line', 80, 'A measure over weeks');
    add('area', 55, 'Volume over weeks');
    add('column', 60, 'Weekly values side by side');
    if (catDims.length || spec.wells.series.length) add('stackedColumn', 65, 'Parts of a weekly total');
    if (measures.length >= 2) add('combo', 62, 'Two measures with different roles');
  }
  if (catDims.length && measures.length && !timeDims.length) {
    add('bar', 78, 'Rank categories by a measure');
    add('column', 70, 'Compare categories');
    if (measures.length === 1) add('pie', 35, 'Share of a total');
  }
  if (measures.length >= 2 && !timeDims.length) add('scatter', measures.length === 2 ? 75 : 50, 'Relationship of two measures');
  if (measures.length >= 3) add('bubble', 72, 'Three measures: x, y and size');
  if (dims.length >= 2 && measures.length) add('heatmap', 68, 'Two dimensions against one measure');
  if (measures.length === 1 && dims.length === 0) add('kpi', 70, 'One headline number');
  add('table', 30, 'Exact numbers');
  if (!measures.length && !dims.length) {
    add('line', 20, 'Start by adding fields');
    add('column', 19, 'Start by adding fields');
  }
  // Every other engine chart type whose required channels the wells satisfy (plugin field requirements + gallery).
  const typeOf = (f: string): string => {
    const t = byName.get(f)?.type;
    return t === 'week' ? 'string' : t ?? 'string';
  };
  const channelFields: Record<string, string[]> = { x: spec.wells.x, y: [...spec.wells.y].filter((f) => byName.get(f)?.role === 'measure'), series: spec.wells.series, size: spec.wells.size, color: spec.wells.color, facet: spec.wells.facet };
  for (const p of wellPlugins()) {
    const ok = p.fieldRequirements.every((r) => {
      const fs = channelFields[r.channel] ?? [];
      if (!r.required) return true;
      if (!fs.length || (r.count !== undefined && fs.length < r.count)) return false;
      return fs.every((f) => r.types.includes(typeOf(f) as never) || (typeOf(f) === 'string' && r.types.includes('date' as never) && byName.get(f)?.type === 'week'));
    });
    if (ok && used.length) add(p.id, p.gallery?.group === 'Planned vs Actual' || p.gallery?.group === 'Planning' ? 45 : 32, `${p.label}: ${p.description}`);
  }
  const best = new Map<ChartTypeId, Recommendation>();
  for (const r of recs) {
    const cur = best.get(r.chartType);
    if (!cur || r.score > cur.score) best.set(r.chartType, r);
  }
  return [...best.values()].sort((a, b) => b.score - a.score);
}
