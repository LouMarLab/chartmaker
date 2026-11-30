/**
 * Spec presets for the gallery. `plannedVsActualShadedGap` is the one-click "Planned vs Actual (shaded gap)".
 *
 * @packageDocumentation
 */
import type { ChartSpec, TransformSpec } from '@chartmaker/contracts';

/** Options of {@link plannedVsActualShadedGap}. */
export interface PlannedVsActualOptions {
  /** Planned measure (semantic name). Default `planned`. */
  planned?: string;
  /** Actual measure. Default `actual`. */
  actual?: string;
  /** Shared x field. Default `isoWeek`. */
  x?: string;
  /** Cumulative S-curves (true) or weekly values (false, default). */
  cumulative?: boolean;
  id?: string;
  title?: string;
  /** Stepped lines (weekly buckets). */
  stepped?: boolean;
  /** Gap as bars on the secondary axis. */
  gapBars?: boolean;
  /** Label the last point with the gap and %. Default true. */
  lastPointLabel?: boolean;
}

/**
 * "Planned vs Actual (shaded gap)": A = planned, B = actual; the band is green where planned > actual and red
 * where actual > planned (worked more hours than credited). Rows are summed per x first, so the preset works on
 * team-level rows too; with `cumulative` both measures become running totals ordered by x.
 */
export function plannedVsActualShadedGap(opts: PlannedVsActualOptions = {}): ChartSpec {
  const planned = opts.planned ?? 'planned';
  const actual = opts.actual ?? 'actual';
  const x = opts.x ?? 'isoWeek';
  const cumulative = opts.cumulative ?? false;
  const transforms: TransformSpec[] = [
    {
      type: 'aggregate',
      groupBy: [x],
      measures: [
        { field: planned, op: 'sum', as: planned },
        { field: actual, op: 'sum', as: actual },
      ],
    },
    { type: 'sort', by: x, order: 'ascending' },
  ];
  if (cumulative) {
    transforms.push({ type: 'cumulative', field: planned, orderBy: x }, { type: 'cumulative', field: actual, orderBy: x });
  }
  const curve = opts.stepped ? 'stepAfter' : 'linear';
  return {
    specVersion: 1,
    id: opts.id ?? `pva-shaded-gap${cumulative ? '-cumulative' : ''}`,
    name: 'Planned vs Actual (shaded gap)',
    title: opts.title ?? (cumulative ? 'Cumulative planned vs actual hours' : 'Planned vs actual hours'),
    type: 'shadedGap',
    encodings: { x, y: [planned, actual] },
    transforms,
    series: [
      { key: planned, label: 'Planned' },
      { key: actual, label: 'Actual' },
    ],
    axes: {
      x: { type: 'date', baseUnit: 'week' },
      y: { numberFormat: '#,##0', title: 'Hours', ...(cumulative ? { min: 0 } : {}) },
    },
    legend: { position: 'top' },
    emptyCells: 'gap',
    options: {
      shadedGap: {
        a: planned,
        b: actual,
        aboveLabel: 'Actual below plan',
        belowLabel: 'Actual above plan',
        curve,
        lastPointLabel: opts.lastPointLabel === false ? false : { visible: true, mode: 'b-a', percentOf: 'a' },
        ...(opts.gapBars ? { gapBars: { visible: true, mode: 'b-a' as const } } : {}),
      },
    },
    interaction: { tooltip: { shared: true, showSource: true }, crosshair: 'x', brush: { enabled: true, axis: 'x' }, legendToggle: true, keyboard: true },
  };
}

/** Gallery presets. */
export const presets = {
  plannedVsActualShadedGap,
};
