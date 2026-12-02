/**
 * Chart-builder model: the builder spec (chart type, field wells, aggregation/window options, style overrides), its
 * translation to a worker `QuerySpec`, and the guided gallery's recommendations.
 *
 * `explore/chartSpec.ts` maps it to (and back from) the chart-engine `ChartSpec` stored in chart definitions.
 */
import { coreRegistry, type ChartTypePlugin } from '@chartmaker/chart-engine';
import {
  FIELD_CATALOGUE,
  type CanonicalTableName,
  type ChartStyleSpec,
  type DatasetKind,
  type FieldDef,
  type FieldUnit,
  type FilterClause,
  type GroupBySpec,
  type MeasureSpec,
  type QueryResult,
  type QuerySpec,
  type Scalar,
  type TableSortSpec,
  type TimeBin,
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
  | 'donut'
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
  { id: 'pie', name: 'Pie', blurb: 'Share of a total (few categories)' },
  { id: 'donut', name: 'Donut', blurb: 'Pie with a hole (share of a total)' },
  { id: 'table', name: 'Table', blurb: 'Exact numbers' },
  { id: 'kpi', name: 'KPI tile', blurb: 'One headline number' },
];

/**
 * Builder ids that are not engine plugin ids, mapped to the plugin that draws them. `donut` is the doughnut plugin
 * (a pie with an inner radius); `pie` is the engine's pie (QA CM-06: the two used to share the value `pie`).
 */
export const BUILDER_TO_ENGINE: Readonly<Record<string, string>> = { stackedColumn: 'column', combo: 'column', donut: 'doughnut' };

/** Engine plugins the wells can drive (channels x, y, series, size). */
function wellPlugins(): ChartTypePlugin[] {
  const builder = new Set(BUILDER_TYPES.map((t) => BUILDER_TO_ENGINE[t.id] ?? t.id));
  const wellChannels = new Set(['x', 'y', 'series', 'size', 'color', 'facet']);
  return coreRegistry.list().filter((p) => !builder.has(p.id) && p.fieldRequirements.every((r) => !r.required || wellChannels.has(r.channel)));
}

/** Every chart type of the gallery: the builder's own entries, then the other engine plugins (from their metadata). */
export const CHART_TYPES: readonly ChartTypeInfo[] = [...BUILDER_TYPES, ...wellPlugins().map((p) => ({ id: p.id, name: p.label, blurb: p.description }))];

/** Groups of the chart-type picker (QA improvement 3); types not listed fall into "More chart types". */
const TYPE_GROUPS: readonly { label: string; ids: readonly string[] }[] = [
  { label: 'Compare categories', ids: ['column', 'stackedColumn', 'bar', 'lollipop', 'dumbbell', 'bullet', 'variance', 'radar', 'slope', 'marimekko'] },
  { label: 'Trends over time', ids: ['line', 'area', 'combo', 'shadedGap', 'sCurve', 'gapColumns', 'controlChart', 'sparkline', 'stock', 'calendarHeatmap'] },
  { label: 'Part of a whole', ids: ['pie', 'donut', 'pieOfPie', 'barOfPie', 'treemap', 'sunburst', 'waterfall', 'funnel', 'sankey'] },
  { label: 'Distribution and relationships', ids: ['scatter', 'bubble', 'histogram', 'pareto', 'boxWhisker', 'heatmap', 'severityHeatmap', 'contour'] },
  { label: 'Planning', ids: ['gantt', 'capacityDemand'] },
  { label: 'Tables and numbers', ids: ['table', 'pivot', 'kpi'] },
  { label: '3-D charts', ids: ['column3d', 'bar3d', 'line3d', 'area3d', 'pie3d', 'doughnut3d'] },
];

/** The chart types in picker groups (each type exactly once, ids unique). */
export function chartTypeGroups(types: readonly ChartTypeInfo[] = CHART_TYPES): { label: string; types: ChartTypeInfo[] }[] {
  const byId = new Map(types.map((t) => [t.id, t]));
  const used = new Set<string>();
  const groups = TYPE_GROUPS.map((g) => ({
    label: g.label,
    types: g.ids.flatMap((id) => {
      const t = byId.get(id);
      if (!t || used.has(id)) return [];
      used.add(id);
      return [t];
    }),
  }));
  const rest = types.filter((t) => !used.has(t.id));
  return [...groups, { label: 'More chart types', types: rest }].filter((g) => g.types.length > 0);
}

/**
 * Chart types listed in the picker that Explore cannot draw from its wells (they need channels the wells do not
 * offer, or fields no upload carries). They are shown disabled with the reason (QA improvement 3), never hidden, so
 * a user looking for a Gantt chart learns why it is not offered.
 */
export const UNAVAILABLE_TYPES: readonly (ChartTypeInfo & { reason(fields: readonly FieldDef[]): string })[] = [
  {
    id: 'gantt',
    name: 'Gantt / timeline',
    blurb: 'Tasks as bars from start to finish',
    reason: (fields) =>
      fields.filter((f) => f.type === 'date' && f.role !== 'measure').length >= 2
        ? 'needs start and finish date wells, which Explore does not have yet'
        : 'needs start and finish dates per task',
  },
  { id: 'stock', name: 'Stock (high-low-close)', blurb: 'Open, high, low and close per period', reason: () => 'needs open, high, low and close values per period' },
  { id: 'treemap', name: 'Treemap', blurb: 'Nested rectangles of a hierarchy', reason: () => 'needs a category hierarchy well, which Explore does not have yet' },
  { id: 'sunburst', name: 'Sunburst', blurb: 'Rings of a hierarchy', reason: () => 'needs a category hierarchy well, which Explore does not have yet' },
  { id: 'map', name: 'Map', blurb: 'Values on a map', reason: () => 'not available – the uploads carry no geographic fields (map charts are out of scope)' },
];

/** What a chart type needs from the wells (from the engine plugin's required channels). */
export interface TypeNeeds {
  /** Measures in Y values. */
  y: number;
  /** A measure in Size. */
  size: boolean;
  /** X axis required; `numeric` = it must be a measure (scatter, bubble), `date` = a date field. */
  x: false | 'any' | 'numeric' | 'date';
  /** A second category field in Series (heatmap, slope, marimekko …). */
  series: boolean;
}

/** The well requirements of a gallery chart type (from the engine plugin's field requirements), or null when none. */
export function typeNeeds(id: ChartTypeId): TypeNeeds | null {
  const engineId = BUILDER_TO_ENGINE[id] ?? id;
  const p = coreRegistry.list().find((x) => x.id === engineId);
  if (!p) return null;
  const req = (ch: string): ChartTypePlugin['fieldRequirements'][number] | undefined => p.fieldRequirements.find((r) => r.channel === ch && r.required);
  const y = req('y');
  const x = req('x');
  const xTypes = new Set<string>(x?.types ?? []);
  return {
    y: y ? (y.count ?? 1) : 0,
    size: !!req('size'),
    x: !x ? false : xTypes.has('string') || xTypes.has('boolean') ? 'any' : xTypes.has('number') ? 'numeric' : 'date',
    series: !!req('series'),
  };
}

const WORDS = ['no', 'a', 'two', 'three', 'four'];
const counted = (n: number, one: string, many: string): string => (n === 1 ? `a ${one}` : `${WORDS[n] ?? String(n)} ${many}`);

/** Joins phrases as "a, b and c". */
function listing(parts: string[]): string {
  return parts.length <= 1 ? (parts[0] ?? '') : `${parts.slice(0, -1).join(', ')} and ${parts[parts.length - 1]!}`;
}

/**
 * Whether a chart type can be drawn from a dataset's fields (QA improvement 3): `null` when it can, else the
 * "needs …" reason shown on the disabled picker entry. Only what no choice of wells could satisfy disables a type
 * (too few numeric measures, category fields or date fields on the table), so nothing that can be drawn is disabled.
 */
export function typeUnavailableReason(id: ChartTypeId, fields: readonly FieldDef[]): string | null {
  const extra = UNAVAILABLE_TYPES.find((t) => t.id === id);
  if (extra) return extra.reason(fields);
  const n = typeNeeds(id);
  if (!n) return null;
  const measures = fields.filter((f) => f.role === 'measure').length;
  const dims = fields.filter((f) => f.role !== 'measure').length;
  const dates = fields.filter((f) => f.role !== 'measure' && f.type === 'date').length;
  const needM = n.y + (n.size ? 1 : 0) + (n.x === 'numeric' ? 1 : 0);
  const needD = (n.x === 'any' ? 1 : 0) + (n.series ? 1 : 0);
  const missing: string[] = [];
  if (measures < needM) missing.push(counted(needM, 'numeric measure', 'numeric measures'));
  if (dims < needD) missing.push(counted(needD, 'category field', 'category fields'));
  if (n.x === 'date' && dates === 0) missing.push('a date field');
  return missing.length ? `needs ${listing(missing)}` : null;
}

/**
 * What the current wells lack for the chart type (shown on the canvas instead of a bare "nothing to draw"), or null
 * when they are enough. E.g. Scatter with one measure in Y: "X axis – a numeric measure".
 */
export function wellsShortfall(spec: BuilderSpec, fields: readonly FieldDef[]): string | null {
  const n = typeNeeds(spec.chartType);
  if (!n || spec.chartType === 'table') return null;
  const role = (f: string): string | undefined => fieldDef(f, fields)?.role;
  const yMeasures = spec.window.kind === 'ratio' ? 1 : spec.wells.y.filter((f) => role(f) === 'measure').length;
  const parts: string[] = [];
  const x = spec.wells.x[0];
  if (n.x === 'numeric' && (!x || role(x) !== 'measure')) parts.push('X axis – a numeric measure');
  else if (n.x === 'date' && (!x || fieldDef(x, fields)?.type !== 'date')) parts.push('X axis – a date field');
  else if (n.x === 'any' && !x) parts.push('X axis – a field');
  const lack = n.y - yMeasures;
  if (lack > 0) parts.push(`Y values – ${lack === 1 ? (yMeasures > 0 ? 'one more measure' : 'a measure') : `${WORDS[lack] ?? String(lack)} measures`}`);
  if (n.size && !spec.wells.size.length) parts.push('Size – a measure');
  if (n.series && !spec.wells.series.length) parts.push('Series – a category field');
  return parts.length ? parts.join('; ') : null;
}

/** Part-of-whole charts: Top-N + Other and hidden zero categories are on by default (QA CM-16). */
export const PIE_LIKE: ReadonlySet<string> = new Set(['pie', 'donut', 'pieOfPie', 'barOfPie', 'treemap', 'sunburst', 'funnel', 'pie3d', 'doughnut3d']);
/** Automatic Top-N: keep this many categories plus "Other"… */
export const AUTO_TOP_N = 15;
/** …when a part-of-whole chart has more than this many categories. */
export const AUTO_TOP_N_ABOVE = 20;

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
  /**
   * The title follows the chart type and fields (re-derived when they change) until the user types one (QA CM-13).
   * Omitted = a custom title (saved charts from before the flag).
   */
  titleAuto?: boolean;
  /**
   * Team axes on P6 tables: leave out the 4-digit department-level codes 6100 … 6900. Default: included (product
   * owner, 2026-12-02; supersedes the CM-15 default of excluding them).
   */
  excludeDeptCodes?: boolean;
  /** Top-N + "Other" on the category axis: N, `0` = off, omitted = automatic (Top 15 + Other above 20 on pies). */
  topN?: number;
  /** Hide categories whose values are all zero or blank (omitted = automatic: on for part-of-whole charts). */
  hideEmpty?: boolean;
  /** Chart style (palette, chart/plot area defaults). */
  style: ChartStyleSpec;
  /** Table visual: in-visual sort by one column (header click; BX-55). Stored as `options.table.sort`. */
  tableSort?: TableSortSpec;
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
    titleAuto: true,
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

const CATALOGUE = new Map(FIELD_CATALOGUE.map((f) => [f.name, f]));

/** Catalogue definition of a semantic field (labels, units, allowed aggregations). */
export function fieldDef(name: string, fields?: readonly FieldDef[]): FieldDef | undefined {
  return fields?.find((f) => f.name === name) ?? CATALOGUE.get(name);
}

/** Display label of a field. */
export function fieldLabel(name: string, fields?: readonly FieldDef[]): string {
  return fieldDef(name, fields)?.label ?? name;
}

/** True for ratio measures (computed as a ratio of sums; no Sum/Avg offered, QA CM-01). */
export function isRatioMeasure(name: string, fields?: readonly FieldDef[]): boolean {
  const d = fieldDef(name, fields);
  return d?.defaultAgg === 'ratio' && !!d.ratioOf;
}

/** Aggregations the builder may offer for a measure (ratio measures: none – they are always Σ ÷ Σ). */
export function allowedAggregations(name: string, fields?: readonly FieldDef[]): BuilderAggregation[] {
  const all: BuilderAggregation[] = ['sum', 'avg', 'min', 'max', 'count'];
  const d = fieldDef(name, fields);
  if (isRatioMeasure(name, fields)) return [];
  if (!d?.allowedAggs) return all;
  return all.filter((a) => d.allowedAggs!.includes(a));
}

/** Unit families that may share one value axis. */
export type UnitGroup = 'hours' | 'percent' | 'ratio' | 'count' | 'weeks' | 'days' | 'other';

/** Unit family of a measure (hours vs % vs ratio …), for axes and formats (QA CM-22). */
export function unitGroup(unit: FieldUnit | undefined): UnitGroup {
  switch (unit) {
    case 'hours':
    case 'hours/week':
      return 'hours';
    case 'fraction':
    case 'percent':
      return 'percent';
    case 'ratio':
      return 'ratio';
    case 'count':
      return 'count';
    case 'weeks':
      return 'weeks';
    case 'days':
      return 'days';
    default:
      return 'other';
  }
}

/** Axis / label number format of a unit family. Fractions show as % (0.4 → 40 %, 0.254 → 25.4 %). */
export function unitNumberFormat(g: UnitGroup): string {
  switch (g) {
    case 'percent':
      return '#,##0.#%';
    case 'ratio':
      return '0.00';
    case 'weeks':
    case 'days':
      return '#,##0.#';
    default:
      return '#,##0';
  }
}

/** Label of a unit family (warnings). */
export function unitGroupLabel(g: UnitGroup): string {
  return g === 'percent' ? '%' : g === 'other' ? 'other units' : g;
}

/** The measures of the Y well (in order) with their unit families. */
export function yUnits(spec: BuilderSpec, fields?: readonly FieldDef[]): { field: string; group: UnitGroup }[] {
  return spec.wells.y.filter((f) => fieldDef(f, fields)?.role !== 'dimension').map((f) => ({ field: f, group: spec.aggregation === 'count' && !isRatioMeasure(f, fields) ? 'count' : unitGroup(fieldDef(f, fields)?.unit) }));
}

/** Chart families that put a second unit on a secondary value axis automatically. */
export const SECONDARY_AXIS_TYPES: ReadonlySet<string> = new Set(['line', 'area', 'column', 'stackedColumn', 'combo']);

/**
 * Mixed units in the Y well (QA CM-22): the measures whose unit family differs from the first one. Supported
 * families draw them on the secondary axis; others show a warning with a one-click fix.
 */
export function mixedUnits(spec: BuilderSpec, fields?: readonly FieldDef[]): { primary: UnitGroup; secondary: { field: string; group: UnitGroup }[] } | null {
  if (spec.window.kind === 'ratio' || spec.window.kind === 'shareOfTotal' || spec.chartType === 'shadedGap') return null;
  const ys = yUnits(spec, fields);
  const first = ys[0];
  if (!first) return null;
  const secondary = ys.filter((y) => y.group !== first.group);
  return secondary.length ? { primary: first.group, secondary } : null;
}

/** The Y-axis number format of a spec's first measure (or the window's). */
export function primaryNumberFormat(spec: BuilderSpec, fields?: readonly FieldDef[]): string {
  if (spec.window.kind === 'shareOfTotal') return '0%';
  if (spec.window.kind === 'ratio') return '0.00';
  const first = yUnits(spec, fields)[0];
  return unitNumberFormat(first ? first.group : 'hours');
}

/** The X-well field when it is a week / date field (a time axis), else null. */
export function timeAxisField(spec: BuilderSpec, fields?: readonly FieldDef[]): string | null {
  const x = spec.wells.x[0];
  if (!x) return null;
  const d = fieldDef(x, fields);
  return d?.role !== 'measure' && isTime(d) ? x : null;
}

/** Top-N actually applied (0 = none): the user's choice, else Top 15 + Other on part-of-whole charts. */
export function effectiveTopN(spec: BuilderSpec): { n: number; auto: boolean } {
  if (spec.topN !== undefined) return { n: Math.max(0, Math.floor(spec.topN)), auto: false };
  return { n: PIE_LIKE.has(spec.chartType) ? AUTO_TOP_N : 0, auto: true };
}

/** Hide zero / blank categories: the user's choice, else on for part-of-whole charts (never on time axes). */
export function effectiveHideEmpty(spec: BuilderSpec, fields?: readonly FieldDef[]): boolean {
  if (timeAxisField(spec, fields)) return false;
  return spec.hideEmpty ?? PIE_LIKE.has(spec.chartType);
}

/** Tables that carry the 4-digit department-level team codes (`isDepartmentCode`). */
const DEPT_CODE_TABLES: ReadonlySet<CanonicalTableName> = new Set(['fact_assignment', 'fact_history']);

/** True when a spec plots teams (axis, series, colour or facet) on a P6 table that carries department-level codes. */
export function plotsTeamsOnP6(spec: BuilderSpec): boolean {
  if (!DEPT_CODE_TABLES.has(spec.table)) return false;
  return [...spec.wells.x, ...spec.wells.series, ...spec.wells.color, ...spec.wells.facet].includes('team');
}

/**
 * True when a spec plots teams on a P6 table and the user chose to leave out the department-level codes. They are
 * included by default (product owner, 2026-12-02); "Leave them out" sets `excludeDeptCodes`.
 */
export function excludesDeptCodes(spec: BuilderSpec): boolean {
  return !!spec.excludeDeptCodes && plotsTeamsOnP6(spec);
}

/** Filter clause that leaves out the department-level codes. */
export const DEPT_CODE_CLAUSE: FilterClause = { id: 'builder:deptCodes', kind: 'values', field: 'isDepartmentCode', mode: 'exclude', values: [true], label: 'Department-level codes excluded' };

/** Default title for the wells: "Remaining hours by Team", "Planned hours and Actual hours by ISO week" (QA CM-13). */
export function deriveTitle(spec: BuilderSpec, fields?: readonly FieldDef[]): string {
  const label = (f: string): string => fieldLabel(f, fields);
  const ys = spec.window.kind === 'ratio' ? [`${label(spec.window.numerator)} ÷ ${label(spec.window.denominator)}`] : spec.wells.y.map(label);
  const what = ys.length === 0 ? 'Untitled chart' : ys.length <= 2 ? ys.join(' and ') : `${ys.slice(0, -1).join(', ')} and ${ys[ys.length - 1]!}`;
  const win = spec.window.kind === 'cumulative' ? ' (cumulative)' : spec.window.kind === 'rolling' ? ` (rolling ${spec.window.n})` : spec.window.kind === 'shareOfTotal' ? ' (share of total)' : '';
  const by = [...spec.wells.x, ...spec.wells.series].filter((f, i, a) => a.indexOf(f) === i).map(label);
  return `${what}${win}${by.length ? ` by ${by.join(' and ')}` : ''}`;
}

/** What an automatic title depends on. */
function titleKey(s: BuilderSpec): string {
  return JSON.stringify([s.chartType, s.wells, s.window, s.aggregation, s.timeBin ?? null]);
}

/**
 * Keeps an automatic title in step with an edit: when the chart type, wells, window or grain changed and the title
 * was not typed by the user, it is re-derived (a preset's own name is kept until then, QA CM-13).
 */
export function withAutoTitle(prev: BuilderSpec, next: BuilderSpec, fields?: readonly FieldDef[]): BuilderSpec {
  if (!next.titleAuto || next.title !== prev.title || titleKey(prev) === titleKey(next)) return next;
  return { ...next, title: deriveTitle(next, fields) };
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
  const timeX = timeAxisField(spec, fields);
  const groupBy: GroupBySpec[] = dims.map((f) => {
    const g: GroupBySpec = { field: f };
    if (spec.timeBin && byName.get(f)?.type === 'week') g.timeBin = spec.timeBin;
    // A gap-filled week axis: weeks without rows come back empty and are drawn as gaps (QA CM-12).
    if (f === timeX && byName.get(f)?.type === 'week' && !NO_DENSE.has(spec.chartType)) g.dense = true;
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
    // Ratio measures are always the ratio of sums (Σ numerator ÷ Σ denominator), whatever the aggregation (CM-01).
    if (def?.defaultAgg === 'ratio' && def.ratioOf) {
      return { as: f, agg: 'ratio', field: def.name, numerator: { agg: 'sum', field: def.ratioOf[0] }, denominator: { agg: 'sum', field: def.ratioOf[1] } };
    }
    if (spec.window.kind === 'ratio' && (f === spec.window.numerator || f === spec.window.denominator)) return { as: f, agg: 'sum', field: f };
    return { as: f, agg: spec.aggregation, field: f };
  });
  const q: QuerySpec = { datasetIds, table: spec.table, filters: excludesDeptCodes(spec) ? [...filters, DEPT_CODE_CLAUSE] : filters, groupBy, measures };
  const firstMeasure = measures[0];
  const sortDesc = spec.chartType === 'bar' || PIE_LIKE.has(spec.chartType);
  if (sortDesc && firstMeasure && !timeX) q.sort = [{ field: firstMeasure.as, direction: 'desc' }];
  else if (dims[0]) q.sort = [{ field: dims[0], direction: 'asc' }];
  // High-cardinality categories: Top-N + "Other" (QA CM-16).
  const top = effectiveTopN(spec);
  if (top.n > 0 && dims[0] && !timeX && firstMeasure) {
    q.topN = { n: top.n, by: firstMeasure.as, field: dims[0], otherBucket: true, ...(top.auto ? { onlyAbove: AUTO_TOP_N_ABOVE } : {}) };
  }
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
/** Chart types that list rows rather than plot an axis: no gap-filled weeks. */
const NO_DENSE: ReadonlySet<string> = new Set(['table', 'pivot', 'kpi', ...PIE_LIKE]);

/** Label of the Top-N bucket (the data engine's). */
export const OTHER_LABEL = 'Other';

/** What `shapeResult` changed or found (shown as notes under the chart). */
export interface ShapeInfo {
  /** Categories hidden because every plotted value was zero or blank. */
  hiddenEmpty: Scalar[];
  /** Weeks of a gap-filled time axis without data. */
  missingWeeks: string[];
  /** Top-N folded the rest into "Other". */
  other: boolean;
}

const SHAPE_INFO = new WeakMap<QueryResult, ShapeInfo>();

/** Notes recorded by `shapeResult` for a result. */
export function shapeInfo(r: QueryResult | null | undefined): ShapeInfo | undefined {
  return r ? SHAPE_INFO.get(r) : undefined;
}

/**
 * Client-side shaping of a builder query result: hides zero / blank categories (part-of-whole default, QA CM-16),
 * moves the Top-N "Other" bucket to the end, and records the weeks of a gap-filled axis without data (CM-12).
 */
export function shapeResult(spec: BuilderSpec, r: QueryResult, fields?: readonly FieldDef[]): QueryResult {
  const dimIdx = r.fields.findIndex((f) => f.role === 'dimension');
  const measureIdx = r.fields.map((f, i) => (f.role === 'measure' ? i : -1)).filter((i) => i >= 0);
  const val = (c: number, k: number): Scalar => {
    if (r.fields[c]?.nullMask?.[k]) return null;
    const v = (r.columns[c] as ArrayLike<Scalar> | undefined)?.[k] ?? null;
    return typeof v === 'number' && Number.isNaN(v) ? null : v;
  };
  const info: ShapeInfo = { hiddenEmpty: [], missingWeeks: [], other: false };
  const timeX = timeAxisField(spec, fields);
  const xi = timeX ? r.fields.findIndex((f) => f.name === timeX) : -1;
  if (xi >= 0 && !spec.timeBin && measureIdx.length) {
    const byWeek = new Map<string, boolean>();
    for (let k = 0; k < r.rowCount; k++) {
      const w = val(xi, k);
      if (typeof w !== 'string' || !/^\d{4}-W\d{2}$/.test(w)) continue;
      byWeek.set(w, (byWeek.get(w) ?? false) || measureIdx.some((c) => val(c, k) !== null));
    }
    info.missingWeeks = [...byWeek].filter(([, has]) => !has).map(([w]) => w).sort();
  }
  let keep = Array.from({ length: r.rowCount }, (_, k) => k);
  if (dimIdx >= 0 && measureIdx.length && effectiveHideEmpty(spec, fields)) {
    // A category is hidden when every row of it (all series) is zero or blank.
    const allEmpty = new Map<string, boolean>();
    for (const k of keep) {
      const key = String(val(dimIdx, k));
      const empty = measureIdx.every((c) => {
        const v = val(c, k);
        return v === null || v === 0;
      });
      allEmpty.set(key, (allEmpty.get(key) ?? true) && empty);
    }
    const hidden = new Set([...allEmpty].filter(([, e]) => e).map(([key]) => key));
    if (hidden.size) {
      const seen = new Set<string>();
      for (const k of keep) {
        const v = val(dimIdx, k);
        if (hidden.has(String(v)) && !seen.has(String(v))) {
          seen.add(String(v));
          info.hiddenEmpty.push(v);
        }
      }
      keep = keep.filter((k) => !hidden.has(String(val(dimIdx, k))));
    }
  }
  if (dimIdx >= 0 && effectiveTopN(spec).n > 0) {
    const isOther = (k: number): boolean => val(dimIdx, k) === OTHER_LABEL;
    if (keep.some(isOther)) {
      info.other = true;
      keep = [...keep.filter((k) => !isOther(k)), ...keep.filter(isOther)];
    }
  }
  const changed = keep.length !== r.rowCount || keep.some((k, i) => k !== i);
  const out: QueryResult = changed ? selectResultRows(r, keep) : r;
  SHAPE_INFO.set(out, info);
  return out;
}

/** A query result restricted to (and ordered by) the given row indices. */
function selectResultRows(r: QueryResult, keep: number[]): QueryResult {
  const columns = r.columns.map((c) => {
    if (c instanceof Float64Array) return Float64Array.from(keep, (k) => c[k]!);
    if (c instanceof Int32Array) return Int32Array.from(keep, (k) => c[k]!);
    if (c instanceof Uint8Array) return Uint8Array.from(keep, (k) => c[k]!);
    const a = c as ReadonlyArray<Scalar>;
    return keep.map((k) => a[k] ?? null);
  }) as QueryResult['columns'];
  const fields = r.fields.map((f) => (f.nullMask ? { ...f, nullMask: Uint8Array.from(keep, (k) => f.nullMask![k]!) } : f));
  const out: QueryResult = { ...r, fields, columns, rowCount: keep.length };
  if (r.sourceRefs) {
    const so = r.sourceRefs;
    const offsets: number[] = [0];
    const ids: number[] = [];
    for (const k of keep) {
      const from = so.rowOffsets[k] ?? 0;
      const to = so.rowOffsets[k + 1] ?? from;
      for (let j = from; j < to; j++) ids.push(so.refIds[j]!);
      offsets.push(ids.length);
    }
    out.sourceRefs = { ...so, rowOffsets: offsets, refIds: ids };
  }
  return out;
}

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
    if (measures.length === 1) {
      add('pie', 35, 'Share of a total');
      add('donut', 34, 'Share of a total');
    }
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
