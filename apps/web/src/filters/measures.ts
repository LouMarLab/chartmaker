/**
 * The filter panel's **Measure** selection (Planned / Actual / Gap / Ratio, Cumulative) and the charts it drives (M3).
 *
 * Rule: a chart is *measure-agnostic* when it plots weekly Planned vs Actual measures and nothing else – every Y field
 * is one of `planned`, `actual`, `gap`, `ratio` on `fact_weekly`, with no ratio-of-two-measures window. For those
 * charts the panel decides which of the four measures are drawn (in that order) and, when Cumulative is ticked,
 * shows running totals. Charts that plot anything else (P6 hours, checks, rebalancing, KPI tiles, tables) ignore the
 * selection. A selection with no measure ticked changes nothing. The shaded-gap chart needs both Planned and Actual;
 * with only one of them selected it is drawn as a line chart of the selected measures.
 *
 * The selection is applied at render time: saved charts keep their own fields.
 */
import type { ChartSpec, FilterState, MeasureSelection } from '@chartmaker/contracts';
import type { BuilderSpec } from '../explore/model';

/** The PvA measures the selection chooses from, in drawing order. */
export const PVA_MEASURES = ['planned', 'actual', 'gap', 'ratio'] as const;

const PVA = new Set<string>(PVA_MEASURES);
const BUILDER_TYPES = new Set(['shadedGap', 'line', 'area', 'column', 'stackedColumn', 'bar', 'combo']);
const ENGINE_TYPES = new Set(['shadedGap', 'line', 'area', 'column', 'bar', 'sCurve']);

/** The selection in effect for a chart: its pinned selection, else the global one. */
export function measureSelectionFor(state: FilterState, chartId?: string): MeasureSelection | undefined {
  return (chartId ? state.pinned[chartId]?.measures : undefined) ?? state.global.measures;
}

/** Ordered measures of a selection (unknown names dropped). */
function selected(sel: MeasureSelection): string[] {
  return PVA_MEASURES.filter((m) => sel.measures.includes(m));
}

/** True when a builder spec plots only weekly PvA measures (see the module rule). */
export function isMeasureAgnostic(spec: BuilderSpec): boolean {
  return spec.table === 'fact_weekly' && BUILDER_TYPES.has(spec.chartType) && spec.wells.y.length > 0 && spec.wells.y.every((f) => PVA.has(f)) && spec.window.kind !== 'ratio' && spec.window.kind !== 'shareOfTotal';
}

/** Applies the measure selection to a builder spec (unchanged when the spec is not measure-agnostic). */
export function applyMeasureSelection(spec: BuilderSpec, sel: MeasureSelection | undefined): BuilderSpec {
  if (!sel || !isMeasureAgnostic(spec)) return spec;
  const ms = selected(sel);
  if (ms.length === 0) return spec;
  const out: BuilderSpec = { ...spec, wells: { ...spec.wells, y: ms } };
  if (sel.cumulative) out.window = { kind: 'cumulative' };
  if (spec.chartType === 'shadedGap' && !(ms.includes('planned') && ms.includes('actual'))) out.chartType = 'line';
  return out;
}

/** True when a template chart spec plots only weekly PvA measures. */
export function isMeasureAgnosticSpec(spec: ChartSpec): boolean {
  const ds = spec.options?.['dataSource'] as { table?: string } | undefined;
  const ys = spec.encodings.y === undefined ? [] : Array.isArray(spec.encodings.y) ? spec.encodings.y : [spec.encodings.y];
  return ds?.table === 'fact_weekly' && ENGINE_TYPES.has(spec.type) && ys.length > 0 && ys.every((f) => PVA.has(f)) && !(spec.transforms ?? []).some((t) => t.type === 'ratio');
}

/**
 * Applies the selection to a template chart spec: Y = the selected measures the chart's query can provide, plus
 * running totals when Cumulative is ticked. Shaded-gap and S-curve charts keep their Planned/Actual pair.
 */
export function applyMeasureSelectionToSpec(spec: ChartSpec, sel: MeasureSelection | undefined): ChartSpec {
  if (!sel || !isMeasureAgnosticSpec(spec)) return spec;
  const ms = selected(sel);
  if (ms.length === 0) return spec;
  const pair = spec.type === 'shadedGap' || spec.type === 'sCurve';
  const out: ChartSpec = pair ? { ...spec } : { ...spec, encodings: { ...spec.encodings, y: ms.length === 1 ? ms[0]! : ms } };
  const hasCum = (spec.transforms ?? []).some((t) => t.type === 'cumulative');
  if (sel.cumulative && !hasCum) {
    const x = typeof spec.encodings.x === 'string' ? spec.encodings.x : undefined;
    const ys = pair ? (Array.isArray(spec.encodings.y) ? spec.encodings.y : spec.encodings.y ? [spec.encodings.y] : []) : ms;
    out.transforms = [...(spec.transforms ?? []), ...ys.map((f) => ({ type: 'cumulative' as const, field: f, ...(x ? { orderBy: x } : {}) }))];
  }
  return out;
}

/** One-line description of a selection that changed a chart (shown under it). */
export function describeMeasureSelection(sel: MeasureSelection): string {
  const names: Record<string, string> = { planned: 'Planned', actual: 'Actual', gap: 'Gap', ratio: 'Ratio' };
  return `${selected(sel).map((m) => names[m]).join(', ')}${sel.cumulative ? ' (cumulative)' : ''}`;
}
