/**
 * Presets reproducing the workbook charts (research A §8, golden `pva-chart-patterns.json`; research C §8) and
 * one-click gallery presets for the beyond-Excel visuals. Every preset is a plain `ChartSpec` builder bound to
 * semantic field names (overridable), and `presetIndex` lists them with metadata for the app's gallery.
 *
 * Sizes are converted from Excel points at 96 dpi (1 pt = 4/3 px).
 *
 * @packageDocumentation
 */
import type { ChartSpec, TransformSpec } from '@chartmaker/contracts';
import { plannedVsActualShadedGap } from '../presets.js';
import type { PlannedVsActualOptions } from '../presets.js';

const pt = (v: number): number => Math.round(((v * 96) / 72) * 100) / 100;

/** Workbook PvA colours (K1–K3). */
export const PVA_COLORS = {
  planned: '#1F4E79',
  actual: '#C00000',
  /** Up bar: Actual > Planned (orange). */
  up: '#F4B183',
  /** Down bar: Actual < Planned (green). */
  down: '#A9D18E',
  gridline: '#D9D9D9',
} as const;

/** Office 2013–2022 accents used by the K4 S-code charts. */
const K4 = { planned: '#4472C4', actual: '#ED7D31', plannedAhead: '#70AD47', actualAhead: '#E53935' } as const;
/** Office 2023+ accents used by the rebalancing workbook charts (research C §8). */
const OFFICE_2023 = ['#156082', '#E97132', '#196B24'] as const;

/** Common field options. */
export interface PvaFieldOptions {
  /** Planned measure. Default `planned`. */
  planned?: string;
  /** Actual measure. Default `actual`. */
  actual?: string;
  /** ISO week field. Default `isoWeek`. */
  x?: string;
  id?: string;
  title?: string;
}

/** Options of {@link pvaBlockWeekly}. */
export interface PvaLineOptions extends PvaFieldOptions {
  /** Block / team title used in the workbook title text. */
  block?: string;
  /** `weekly` (K1/K2, markers, up/down gap 60) or `cumulative` (K3, no markers, gap 0). */
  mode?: 'weekly' | 'cumulative';
  /** Tick label interval (K1: 3, K2/K3: 2). */
  labelInterval?: number;
  /** Planned only (sheet 700 variant: no actual series, no up/down bars). */
  plannedOnly?: boolean;
}

/**
 * K1/K2/K3: per-block (or ALL TABLES) Planned vs Actual line chart with up/down bars – orange #F4B183 where actual
 * exceeds plan, green #A9D18E where it is below – Planned #1F4E79 circle markers, Actual #C00000 diamonds,
 * 1.73 pt lines, −45° week labels, `#,##0` value axis titled "Hours per week", legend at the bottom.
 */
export function pvaBlockWeekly(opts: PvaLineOptions = {}): ChartSpec {
  const planned = opts.planned ?? 'planned';
  const actual = opts.actual ?? 'actual';
  const x = opts.x ?? 'isoWeek';
  const cumulative = opts.mode === 'cumulative';
  const block = opts.block ?? 'All tables';
  const ys = opts.plannedOnly ? [planned] : [planned, actual];
  const transforms: TransformSpec[] = [
    { type: 'aggregate', groupBy: [x], measures: ys.map((m) => ({ field: m, op: 'sum' as const, as: m })) },
    { type: 'sort', by: x, order: 'ascending' },
    ...(cumulative ? ys.map((m) => ({ type: 'cumulative' as const, field: m, orderBy: x })) : []),
  ];
  const lineW = pt(1.73);
  return {
    specVersion: 1,
    id: opts.id ?? `pva-block-${cumulative ? 'cumulative' : 'weekly'}`,
    name: cumulative ? 'Planned vs Actual – cumulative (workbook K3)' : 'Planned vs Actual – weekly (workbook K1/K2)',
    title: {
      text: opts.title ?? `${block} – ${cumulative ? 'cumulative' : 'Planned vs Actual'}  (shaded gap: orange = actual > plan, green = actual < plan)`,
      style: { font: { size: pt(9), weight: 'bold' } },
    },
    type: 'line',
    encodings: { x, y: ys },
    transforms,
    series: [
      { key: planned, label: 'Planned (earned hrs)', markers: !cumulative, style: { stroke: { color: PVA_COLORS.planned, width: lineW }, marker: { shape: cumulative ? 'none' : 'circle', size: pt(4), fill: PVA_COLORS.planned, stroke: { color: PVA_COLORS.planned, width: 1 } } } },
      ...(opts.plannedOnly
        ? []
        : [{ key: actual, label: 'Actual (hrs worked)', markers: !cumulative, style: { stroke: { color: PVA_COLORS.actual, width: lineW }, marker: { shape: cumulative ? ('none' as const) : ('diamond' as const), size: pt(5), fill: PVA_COLORS.actual, stroke: { color: PVA_COLORS.actual, width: 1 } } } }]),
    ],
    axes: {
      x: { labels: { rotation: -45, interval: opts.labelInterval ?? (opts.block ? 3 : 2), style: { font: { size: pt(7) } } }, majorTickMark: 'none' },
      y: { numberFormat: '#,##0', title: { text: cumulative ? 'Hours (cumulative)' : 'Hours per week', style: { font: { size: pt(8) } } }, gridlines: { major: { style: { color: PVA_COLORS.gridline, width: pt(0.5) } } }, labels: { style: { font: { size: pt(8) } } } },
    },
    legend: { position: 'bottom', style: { font: { size: pt(8) } } },
    emptyCells: 'gap',
    ...(opts.plannedOnly ? {} : { lines: { upDownBars: { visible: true, gapWidth: cumulative ? 0 : 60, up: { fill: PVA_COLORS.up, stroke: { visible: false } }, down: { fill: PVA_COLORS.down, stroke: { visible: false } } } } }),
    style: { chartArea: { cornerRadius: 6 } },
    interaction: { tooltip: { shared: true, showSource: true }, crosshair: 'x', legendToggle: true, keyboard: true },
  };
}

/** Options of {@link sCodeCumulativeGap}. */
export interface SCodeGapOptions extends PvaFieldOptions {
  /** Hull / S-code shown in the title (e.g. `S036`). */
  hull?: string;
  /** Accumulate weekly values (default true: the workbook charts running totals). */
  cumulative?: boolean;
}

/**
 * K4: S-code cumulative Planned vs Actual – cumulative lines (#4472C4 / #ED7D31, 2.25 pt, circle 5) over stacked
 * gap columns (gap 70, overlap 100): invisible baseline, `Gap: Planned > Actual` #70AD47, `Gap: Actual > Planned`
 * #E53935; title 14 pt, legend bottom 11 pt, value axis `#,##0` titled "Cumulative hours", +45° week labels.
 */
export function sCodeCumulativeGap(opts: SCodeGapOptions = {}): ChartSpec {
  const planned = opts.planned ?? 'planned';
  const actual = opts.actual ?? 'actual';
  const x = opts.x ?? 'isoWeek';
  const transforms: TransformSpec[] = [
    { type: 'aggregate', groupBy: [x], measures: [planned, actual].map((m) => ({ field: m, op: 'sum' as const, as: m })) },
    { type: 'sort', by: x, order: 'ascending' },
    ...((opts.cumulative ?? true) ? [planned, actual].map((m) => ({ type: 'cumulative' as const, field: m, orderBy: x })) : []),
  ];
  const hull = opts.hull ?? 'S-code';
  return {
    specVersion: 1,
    id: opts.id ?? 'scode-cumulative-gap',
    name: 'S-code cumulative gap (workbook K4)',
    title: { text: opts.title ?? `${hull} - Cumulative Planned vs Actual`, style: { font: { size: pt(14) } } },
    type: 'gapColumns',
    encodings: { x, y: [planned, actual] },
    transforms,
    series: [
      { key: planned, label: 'Planned (earned hrs)', style: { stroke: { color: K4.planned, width: pt(2.25) }, marker: { shape: 'circle', size: pt(5), fill: K4.planned, stroke: { color: K4.planned, width: 1 } } } },
      { key: actual, label: 'Actual (hrs worked)', style: { stroke: { color: K4.actual, width: pt(2.25) }, marker: { shape: 'circle', size: pt(5), fill: K4.actual, stroke: { color: K4.actual, width: 1 } } } },
    ],
    options: { gapColumns: { planned, actual, plannedAheadColor: K4.plannedAhead, actualAheadColor: K4.actualAhead, gapWidth: 70 } },
    axes: {
      x: { labels: { rotation: 45, interval: 2, style: { font: { size: pt(11) } } }, majorTickMark: 'none' },
      y: { numberFormat: '#,##0', title: 'Cumulative hours', line: { visible: false }, labels: { style: { font: { size: pt(11) } } } },
    },
    legend: { position: 'bottom', style: { font: { size: pt(11) } } },
    emptyCells: 'gap',
    style: { chartArea: { stroke: { color: '#D9D9D9', width: pt(0.75) } } },
    interaction: { tooltip: { shared: true, showSource: true }, crosshair: 'x', keyboard: true },
  };
}

/** Options of {@link tempDashboard}. */
export interface TempDashboardOptions extends PvaFieldOptions {
  /** Facet field (default `team`). */
  facet?: string;
  columns?: number;
  /** Shared (default) or independent value scales. */
  scales?: 'shared' | 'independent';
  mode?: 'weekly' | 'cumulative';
}

/** TEMP Dashboard: small multiples of the PvA up/down-bar chart, one panel per team (research A §5.2). */
export function tempDashboard(opts: TempDashboardOptions = {}): ChartSpec {
  const base = pvaBlockWeekly({ ...opts, mode: opts.mode ?? 'weekly', labelInterval: 4 });
  return {
    ...base,
    id: opts.id ?? 'temp-dashboard',
    name: 'TEMP Dashboard – small multiples by team',
    title: opts.title ?? 'Planned vs Actual by team',
    encodings: { ...base.encodings, facet: opts.facet ?? 'team' },
    transforms: base.transforms?.map((t) => (t.type === 'aggregate' ? { ...t, groupBy: [opts.facet ?? 'team', ...t.groupBy] } : t)).map((t) => (t.type === 'cumulative' ? { ...t, groupBy: [opts.facet ?? 'team'] } : t)),
    options: { facet: { columns: opts.columns ?? 3, scales: opts.scales ?? 'shared' } },
    axes: { ...base.axes, y: withoutTitle(base.axes?.y) },
  };
}

function withoutTitle(axis: NonNullable<ChartSpec['axes']>['y']): NonNullable<ChartSpec['axes']>['y'] {
  if (!axis) return axis;
  const { title: _title, ...rest } = axis;
  return rest;
}

/** Rebalancing field options. */
export interface RebalancingFieldOptions {
  /** Period field (default `quarter`). */
  x?: string;
  demand?: string;
  rebalanced?: string;
  capacity?: string;
  backlog?: string;
  id?: string;
  title?: string;
}

/**
 * Rebalancing Results chart1: "600s Production – planned demand, rebalanced plan and available capacity" –
 * clustered columns (gap 80, overlap −10) for demand and rebalanced hours plus the capacity line (Office 2023
 * accents), value axis "Hours per quarter". With `highlightOverCapacity` the columns turn red above capacity and
 * the backlog line joins on the secondary axis (capacity vs demand, BX-28/29).
 */
export function rebalancingResults(opts: RebalancingFieldOptions & { highlightOverCapacity?: boolean } = {}): ChartSpec {
  const x = opts.x ?? 'quarter';
  const demand = opts.demand ?? 'demand';
  const rebalanced = opts.rebalanced ?? 'rebalanced';
  const capacity = opts.capacity ?? 'capacity';
  const backlog = opts.backlog ?? 'backlog';
  const common = {
    specVersion: 1 as const,
    id: opts.id ?? 'rebalancing-results',
    name: 'Rebalancing results (workbook chart1)',
    title: { text: opts.title ?? '600s Production – planned demand, rebalanced plan and available capacity', style: { font: { size: pt(14) } } },
    series: [
      { key: demand, label: 'Total Demand Row', style: { fill: OFFICE_2023[0] } },
      { key: rebalanced, label: 'Total rebalanced hours', style: { fill: OFFICE_2023[1] } },
      { key: capacity, label: 'Available Capacity Row', type: 'line', style: { stroke: { color: OFFICE_2023[2], width: pt(2.25) } } },
    ],
    legend: { position: 'bottom' as const },
    emptyCells: 'gap' as const,
  };
  if (opts.highlightOverCapacity) {
    return {
      ...common,
      type: 'capacityDemand',
      encodings: { x, y: [demand, rebalanced, capacity], y2: backlog },
      series: [
        { key: demand, label: 'Total Demand Row', style: { fill: OFFICE_2023[0] } },
        { key: rebalanced, label: 'Total rebalanced hours', style: { fill: OFFICE_2023[1] } },
        { key: capacity, label: 'Available Capacity Row', style: { stroke: { color: OFFICE_2023[2], width: pt(2.25) } } },
        { key: backlog, label: 'Backlog', style: { stroke: { color: '#7F7F7F', width: pt(1.5), dash: 'dash' } } },
      ],
      options: { capacityDemand: { capacity, backlog, gapWidth: 80 } },
      axes: { y: { numberFormat: '#,##0', title: 'Hours per quarter' }, y2: { numberFormat: '#,##0', title: 'Backlog', gridlines: { major: false } } },
    };
  }
  return {
    ...common,
    type: 'column',
    encodings: { x, y: [demand, rebalanced, capacity] },
    options: { bar: { gapWidth: 80, overlap: -10 } },
    axes: { y: { numberFormat: '#,##0', title: 'Hours per quarter' } },
  };
}

/**
 * Rebalancing results per hull (R-9.4.4): the chart1 layout – planned demand and rebalanced hours as columns, the
 * available capacity as a line – as small multiples, one panel per hull (`facet`), quarters on x, shared y scale.
 * The capacity line is the capacity of the whole 600s pool, so each panel shows how much of it the hull takes.
 */
export function rebalancingResultsByHull(opts: RebalancingFieldOptions & { hull?: string; columns?: number } = {}): ChartSpec {
  const base = rebalancingResults({ ...opts, id: opts.id ?? 'rebalancing-results-by-hull', title: opts.title ?? '600s Production by hull – planned demand, rebalanced plan and available capacity' });
  const labels = ['Planned demand', 'Rebalanced hours', 'Available capacity (all hulls)'];
  return {
    ...base,
    name: 'Rebalancing results by hull (chart1 per hull)',
    encodings: { ...base.encodings, facet: opts.hull ?? 'hull' },
    series: base.series?.map((s, i) => ({ ...s, label: labels[i] ?? s.label })),
    options: { ...base.options, facet: { columns: opts.columns ?? 3, scales: 'shared' } },
    axes: { ...base.axes, x: { labels: { rotation: 'auto' } } },
  };
}

/** Rebalancing Results chart2: "Backlog – hours behind the P6 plan at each quarter end" (line, accent 1). */
export function rebalancingBacklog(opts: RebalancingFieldOptions = {}): ChartSpec {
  const backlog = opts.backlog ?? 'backlog';
  return {
    specVersion: 1,
    id: opts.id ?? 'rebalancing-backlog',
    name: 'Backlog (workbook chart2)',
    title: { text: opts.title ?? 'Backlog – hours behind the P6 plan at each quarter end', style: { font: { size: pt(14) } } },
    type: 'line',
    encodings: { x: opts.x ?? 'quarter', y: backlog },
    series: [{ key: backlog, label: '600s Production', style: { stroke: { color: OFFICE_2023[0], width: pt(2.25) } } }],
    axes: { y: { numberFormat: '#,##0', title: 'Hours' } },
    legend: { position: 'bottom' },
    emptyCells: 'gap',
  };
}

/** Options of {@link scenarioOverlay}. */
export interface ScenarioOverlayOptions {
  x?: string;
  /** Scenario A and B measures (e.g. backlog under the Recent and Best capacity bases). */
  a?: string;
  b?: string;
  aLabel?: string;
  bLabel?: string;
  id?: string;
  title?: string;
}

/**
 * Scenario overlay (BX-42): two rebalancing scenarios on one chart – A solid, B dashed – with the difference
 * shaded (shaded-gap geometry, exact crossovers).
 */
export function scenarioOverlay(opts: ScenarioOverlayOptions = {}): ChartSpec {
  const a = opts.a ?? 'scenarioA';
  const b = opts.b ?? 'scenarioB';
  return {
    specVersion: 1,
    id: opts.id ?? 'scenario-overlay',
    name: 'Scenario overlay',
    title: opts.title ?? 'Scenario comparison',
    type: 'shadedGap',
    encodings: { x: opts.x ?? 'quarter', y: [a, b] },
    series: [
      { key: a, label: opts.aLabel ?? 'Scenario A', style: { stroke: { color: OFFICE_2023[0], width: 2.5 } } },
      { key: b, label: opts.bLabel ?? 'Scenario B', style: { stroke: { color: OFFICE_2023[1], width: 2.5, dash: 'dash' } } },
    ],
    options: { shadedGap: { a, b, aboveLabel: `${opts.aLabel ?? 'Scenario A'} higher`, belowLabel: `${opts.bLabel ?? 'Scenario B'} higher`, bandOpacity: 0.2, markers: true } },
    axes: { y: { numberFormat: '#,##0' } },
    legend: { position: 'bottom' },
    interaction: { tooltip: { shared: true }, crosshair: 'x', legendToggle: true, keyboard: true },
  };
}

/** Rebalancing capacity scenarios (Results rows 23–25): backlog under the Recent vs Best 13-week capacity bases. */
export function capacityScenarios(opts: ScenarioOverlayOptions = {}): ChartSpec {
  return scenarioOverlay({
    a: 'backlogRecent',
    b: 'backlogBest',
    aLabel: 'Recent 13-week capacity',
    bLabel: 'Best 13-week capacity',
    title: 'Capacity scenarios – backlog by quarter',
    id: 'capacity-scenarios',
    ...opts,
  });
}

/**
 * Bottlenecks chart3: "Top bottlenecks – recent rate, proven capacity and rate needed" – clustered columns
 * (gap 100) per trade family, value axis "Hours per week".
 */
export function bottlenecks(opts: { x?: string; recent?: string; proven?: string; needed?: string; id?: string; title?: string } = {}): ChartSpec {
  const recent = opts.recent ?? 'recentRate';
  const proven = opts.proven ?? 'provenCapacity';
  const needed = opts.needed ?? 'rateNeeded';
  return {
    specVersion: 1,
    id: opts.id ?? 'bottlenecks',
    name: 'Top bottlenecks (workbook chart3)',
    title: { text: opts.title ?? 'Top bottlenecks – recent rate, proven capacity and rate needed', style: { font: { size: pt(14) } } },
    type: 'column',
    encodings: { x: opts.x ?? 'familyName', y: [recent, proven, needed] },
    series: [
      { key: recent, label: 'Recent 26-week average (hrs/week)', style: { fill: OFFICE_2023[0] } },
      { key: proven, label: 'Proven capacity (hrs/week)', style: { fill: OFFICE_2023[1] } },
      { key: needed, label: 'Rate needed to hold P6 (hrs/week)', style: { fill: OFFICE_2023[2] } },
    ],
    options: { bar: { gapWidth: 100, overlap: -10 } },
    axes: { y: { numberFormat: '#,##0', title: 'Hours per week' } },
    legend: { position: 'bottom' },
  };
}

/**
 * Bottlenecks chart4: "Trade in detail – P6 planned hours, hours worked at capacity, and capacity" – clustered
 * columns (gap 80) plus the capacity line, value axis "Hours per quarter".
 */
export function tradeInDetail(opts: { x?: string; planned?: string; worked?: string; capacity?: string; family?: string; id?: string; title?: string } = {}): ChartSpec {
  const planned = opts.planned ?? 'plannedWithMargin';
  const worked = opts.worked ?? 'workedAtCapacity';
  const capacity = opts.capacity ?? 'capacity';
  return {
    specVersion: 1,
    id: opts.id ?? 'trade-in-detail',
    name: 'Trade in detail (workbook chart4)',
    title: { text: opts.title ?? `Trade in detail${opts.family ? `: ${opts.family}` : ''} – P6 planned hours, hours worked at capacity, and capacity`, style: { font: { size: pt(14) } } },
    type: 'column',
    encodings: { x: opts.x ?? 'quarter', y: [planned, worked, capacity] },
    series: [
      { key: planned, label: 'P6 planned hours incl. margin', style: { fill: OFFICE_2023[0] } },
      { key: worked, label: 'Hours worked at capacity', style: { fill: OFFICE_2023[1] } },
      { key: capacity, label: 'Capacity', type: 'line', style: { stroke: { color: OFFICE_2023[2], width: pt(2.25) } } },
    ],
    options: { bar: { gapWidth: 80, overlap: -10 } },
    axes: { y: { numberFormat: '#,##0', title: 'Hours per quarter' } },
    legend: { position: 'bottom' },
  };
}

/**
 * Capacity chart5: "600s Production – weekly hours delivered and capacity in use" – weekly actual hours, the
 * rolling 13-week average (blank for the first 12 weeks) and capacity in use on a `mmm yyyy` date axis with
 * #D5DCE5 gridlines, value axis "Hours per week".
 */
export function capacityHistory(opts: { x?: string; actual?: string; capacity?: string; window?: number; id?: string; title?: string } = {}): ChartSpec {
  const x = opts.x ?? 'weekStart';
  const actual = opts.actual ?? 'actual';
  const capacity = opts.capacity ?? 'capacityInUse';
  const rolling = `${actual}Rolling${opts.window ?? 13}`;
  return {
    specVersion: 1,
    id: opts.id ?? 'capacity-history',
    name: 'Capacity history (workbook chart5)',
    title: { text: opts.title ?? '600s Production – weekly hours delivered and capacity in use', style: { font: { size: pt(14) } } },
    type: 'line',
    encodings: { x, y: [actual, rolling, capacity] },
    transforms: [
      { type: 'aggregate', groupBy: [x], measures: [{ field: actual, op: 'sum', as: actual }, { field: capacity, op: 'max', as: capacity }] },
      { type: 'sort', by: x, order: 'ascending' },
      { type: 'rolling', field: actual, window: opts.window ?? 13, op: 'mean', as: rolling, orderBy: x },
    ],
    series: [
      { key: actual, label: 'Weekly actual hours – 600s, counted hulls', style: { stroke: { color: OFFICE_2023[0], width: pt(2.25) } } },
      { key: rolling, label: `Rolling ${opts.window ?? 13}-week average`, style: { stroke: { color: OFFICE_2023[1], width: pt(2.25) } } },
      { key: capacity, label: 'Capacity in use', style: { stroke: { color: OFFICE_2023[2], width: pt(2.25) } } },
    ],
    axes: {
      x: { type: 'date', numberFormat: 'mmm yyyy' },
      y: { numberFormat: '#,##0', title: 'Hours per week', gridlines: { major: { style: { color: '#D5DCE5' } } } },
    },
    legend: { position: 'bottom' },
    emptyCells: 'gap',
  };
}

/** S-curve forecast preset (BX-20..23) on weekly planned/actual rows. */
export function sCurveForecastPreset(opts: PvaFieldOptions & { recentPeriods?: number; chosenRate?: number } = {}): ChartSpec {
  const planned = opts.planned ?? 'planned';
  const actual = opts.actual ?? 'actual';
  return {
    specVersion: 1,
    id: opts.id ?? 's-curve-forecast',
    name: 'S-curve with forecast to completion',
    title: opts.title ?? 'Cumulative hours with forecast to completion',
    type: 'sCurve',
    encodings: { x: opts.x ?? 'isoWeek', y: [planned, actual] },
    series: [
      { key: planned, label: 'Planned' },
      { key: actual, label: 'Actual' },
    ],
    options: { sCurve: { cumulative: true, recentPeriods: opts.recentPeriods ?? 4, ...(opts.chosenRate ? { chosenRate: opts.chosenRate } : {}), cone: { visible: true } } },
    axes: { y: { numberFormat: '#,##0', title: 'Cumulative hours' } },
    legend: { position: 'bottom' },
  };
}

/** Team × week heatmap of the planned/worked ratio (BX-34). */
export function teamWeekHeatmap(opts: { measure?: string; x?: string; row?: string; id?: string; title?: string } = {}): ChartSpec {
  return {
    specVersion: 1,
    id: opts.id ?? 'team-week-heatmap',
    name: 'Team × week heatmap',
    title: opts.title ?? 'Planned / worked by team and week',
    type: 'heatmap',
    encodings: { x: opts.x ?? 'isoWeek', series: opts.row ?? 'team', y: opts.measure ?? 'ratio', aggregate: 'mean' },
    options: { heatmap: { colorScale: 'diverging', midpoint: 1, numberFormat: '0%' } },
  };
}

/** One preset in the gallery index. */
export interface PresetInfo {
  id: string;
  label: string;
  description: string;
  /** Workbook chart it reproduces, if any (research A K1–K4 / research C chart1–5). */
  reproduces?: string;
  /** Gallery group. */
  group: 'Planned vs Actual' | 'Rebalancing' | 'Planning' | 'Dashboards';
  /** Semantic fields the default spec binds. */
  fields: string[];
  build(options?: Record<string, unknown>): ChartSpec;
}

/** Every preset the app can list (one-click gallery entries). */
export const presetIndex: readonly PresetInfo[] = [
  { id: 'plannedVsActualShadedGap', label: 'Planned vs Actual (shaded gap)', description: 'Two lines with the gap shaded green/red at exact crossovers.', group: 'Planned vs Actual', fields: ['isoWeek', 'planned', 'actual'], build: (o) => plannedVsActualShadedGap(o as PlannedVsActualOptions) },
  { id: 'pvaBlockWeekly', label: 'PvA weekly with up/down bars', description: 'Workbook K1/K2 per-block chart: lines with orange/green up/down bars.', reproduces: 'K1 sub-team weekly (122 charts), K2 ALL TABLES weekly (18)', group: 'Planned vs Actual', fields: ['isoWeek', 'planned', 'actual'], build: (o) => pvaBlockWeekly(o as PvaLineOptions) },
  { id: 'pvaBlockCumulative', label: 'PvA cumulative with continuous band', description: 'Workbook K3: cumulative lines, up/down bars with gap 0.', reproduces: 'K3 ALL TABLES cumulative (18)', group: 'Planned vs Actual', fields: ['isoWeek', 'planned', 'actual'], build: (o) => pvaBlockWeekly({ ...(o as PvaLineOptions), mode: 'cumulative' }) },
  { id: 'pvaPlannedOnly', label: 'Planned only (sheet 700)', description: 'Workbook sheet-700 variant: planned line only.', reproduces: 'K1/K2/K3 sheet 700 (26)', group: 'Planned vs Actual', fields: ['isoWeek', 'planned'], build: (o) => pvaBlockWeekly({ ...(o as PvaLineOptions), plannedOnly: true }) },
  { id: 'sCodeCumulativeGap', label: 'S-code cumulative gap', description: 'Workbook K4: cumulative lines over green/red stacked gap columns.', reproduces: 'K4 S-code cumulative shaded gap (53)', group: 'Planned vs Actual', fields: ['isoWeek', 'planned', 'actual'], build: (o) => sCodeCumulativeGap(o as SCodeGapOptions) },
  { id: 'tempDashboard', label: 'TEMP Dashboard small multiples', description: 'One PvA panel per team in a grid with shared scales.', reproduces: 'TEMP Dashboard (86 copies of team-sheet charts)', group: 'Dashboards', fields: ['team', 'isoWeek', 'planned', 'actual'], build: (o) => tempDashboard(o as TempDashboardOptions) },
  { id: 'rebalancingResults', label: 'Rebalancing results', description: 'Demand and rebalanced columns with the capacity line.', reproduces: 'Rebalancing chart1 (Results A51)', group: 'Rebalancing', fields: ['quarter', 'demand', 'rebalanced', 'capacity'], build: (o) => rebalancingResults(o as RebalancingFieldOptions) },
  { id: 'rebalancingResultsByHull', label: 'Rebalancing results by hull', description: 'Chart1 per hull: demand and rebalanced columns with the capacity line, one panel per hull.', group: 'Rebalancing', fields: ['hull', 'quarter', 'demand', 'rebalanced', 'capacity'], build: (o) => rebalancingResultsByHull(o as RebalancingFieldOptions) },
  { id: 'capacityVsDemand', label: 'Capacity vs demand', description: 'Demand columns red above capacity, capacity line, backlog on the secondary axis.', reproduces: 'Rebalancing chart1 + chart2 combined (BX-28/29)', group: 'Rebalancing', fields: ['quarter', 'demand', 'rebalanced', 'capacity', 'backlog'], build: (o) => rebalancingResults({ ...(o as RebalancingFieldOptions), highlightOverCapacity: true }) },
  { id: 'rebalancingBacklog', label: 'Backlog by quarter', description: 'Hours behind the P6 plan at each quarter end.', reproduces: 'Rebalancing chart2 (Results A72)', group: 'Rebalancing', fields: ['quarter', 'backlog'], build: (o) => rebalancingBacklog(o as RebalancingFieldOptions) },
  { id: 'capacityScenarios', label: 'Capacity scenarios', description: 'Backlog under the Recent vs Best 13-week capacity bases, difference shaded.', reproduces: 'Rebalancing Results rows 23–25 (capacity scenarios)', group: 'Rebalancing', fields: ['quarter', 'backlogRecent', 'backlogBest'], build: (o) => capacityScenarios(o as ScenarioOverlayOptions) },
  { id: 'scenarioOverlay', label: 'Scenario overlay', description: 'Two scenarios on one chart, B dashed, difference shaded.', group: 'Rebalancing', fields: ['quarter', 'scenarioA', 'scenarioB'], build: (o) => scenarioOverlay(o as ScenarioOverlayOptions) },
  { id: 'bottlenecks', label: 'Top bottlenecks', description: 'Recent rate, proven capacity and rate needed per family.', reproduces: 'Rebalancing chart3 (Bottlenecks A16)', group: 'Rebalancing', fields: ['familyName', 'recentRate', 'provenCapacity', 'rateNeeded'], build: (o) => bottlenecks(o as Parameters<typeof bottlenecks>[0]) },
  { id: 'tradeInDetail', label: 'Trade in detail', description: 'One trade family quarter by quarter with the capacity line.', reproduces: 'Rebalancing chart4 (Bottlenecks F16)', group: 'Rebalancing', fields: ['quarter', 'plannedWithMargin', 'workedAtCapacity', 'capacity'], build: (o) => tradeInDetail(o as Parameters<typeof tradeInDetail>[0]) },
  { id: 'capacityHistory', label: 'Capacity history', description: 'Weekly actual hours, rolling 13-week average and capacity in use.', reproduces: 'Rebalancing chart5 (Capacity A54)', group: 'Rebalancing', fields: ['weekStart', 'actual', 'capacityInUse'], build: (o) => capacityHistory(o as Parameters<typeof capacityHistory>[0]) },
  { id: 'sCurveForecast', label: 'S-curve forecast', description: 'Cumulative curves with recent-rate forecast and cone.', group: 'Planning', fields: ['isoWeek', 'planned', 'actual'], build: (o) => sCurveForecastPreset(o as Parameters<typeof sCurveForecastPreset>[0]) },
  { id: 'teamWeekHeatmap', label: 'Team × week heatmap', description: 'Planned/worked ratio per team and week.', group: 'Planning', fields: ['team', 'isoWeek', 'ratio'], build: (o) => teamWeekHeatmap(o as Parameters<typeof teamWeekHeatmap>[0]) },
];

/** Workbook and gallery preset builders. */
export const workbookPresets = {
  pvaBlockWeekly,
  sCodeCumulativeGap,
  tempDashboard,
  rebalancingResults,
  rebalancingResultsByHull,
  rebalancingBacklog,
  scenarioOverlay,
  capacityScenarios,
  bottlenecks,
  tradeInDetail,
  capacityHistory,
  sCurveForecast: sCurveForecastPreset,
  teamWeekHeatmap,
};
