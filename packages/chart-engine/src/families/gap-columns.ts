/**
 * Cumulative gap columns – the workbook's K4 "S-code cumulative planned vs actual" chart (research A §8.3,
 * golden `pva-chart-patterns.json`): two cumulative lines plus stacked columns that show the gap between them –
 * an invisible baseline at min(Planned, Actual), then green `Gap: Planned > Actual` (#70AD47) or red
 * `Gap: Actual > Planned` (#E53935) up to the larger line (gap width 70, overlap 100). Helper series are computed
 * here (the workbook computes them in its `6x0 Project Cumulative Data` sheets).
 *
 * @packageDocumentation
 */
import type { GapColumnsOptions, SceneNode } from '@chartmaker/contracts';
import type { BoundSeries } from '../data/bind.js';
import { barSlot } from '../plugins/column.js';
import { lineSwatch, pointMarks, seriesStroke } from '../plugins/shared.js';
import { linePath } from '../geometry/curves.js';
import type { ChartContext, ChartTypePlugin, LegendItem } from '../plugins/types.js';
import { rectMark } from './shared.js';

/** The workbook's helper rows: baseline = min(P, A), P > A = max(P − A, 0), A > P = max(A − P, 0). */
export function gapHelpers(planned: number | null, actual: number | null): { baseline: number; plannedAhead: number; actualAhead: number } | null {
  if (planned === null || actual === null) return null;
  return { baseline: Math.min(planned, actual), plannedAhead: Math.max(planned - actual, 0), actualAhead: Math.max(actual - planned, 0) };
}

function gOpts(ctx: { spec: ChartContext['spec'] }): GapColumnsOptions {
  return ctx.spec.options?.gapColumns ?? {};
}

function pick(series: BoundSeries[], o: GapColumnsOptions): [BoundSeries | undefined, BoundSeries | undefined] {
  const p = series.find((s) => s.key === o.planned) ?? series[0];
  const a = series.find((s) => s.key === o.actual) ?? series.find((s) => s !== p);
  return [p, a];
}

function buildGapColumns(ctx: ChartContext, series: BoundSeries[]): SceneNode[] {
  const o = gOpts(ctx);
  const [p, a] = pick(series, o);
  const out: SceneNode[] = [];
  if (p && a) {
    const xs = ctx.xScale(p);
    const vs = ctx.valueScale(p);
    const step = xs.step || ctx.plot.width / Math.max(1, p.points.length);
    const slot = barSlot(step, 1, 0, o.gapWidth ?? 70, 100);
    const green = o.plannedAheadColor ?? '#70AD47';
    const red = o.actualAheadColor ?? '#E53935';
    const cols: SceneNode[] = [];
    p.points.forEach((pt, i) => {
      const at = a.points[i];
      const h = gapHelpers(pt.y, at?.y ?? null);
      if (!h || !at || h.plannedAhead + h.actualAhead === 0) return;
      const cx = xs.map(pt.x);
      const y0 = vs.map(h.baseline);
      const y1 = vs.map(h.baseline + h.plannedAhead + h.actualAhead);
      const ahead = h.plannedAhead > 0;
      const gap = ahead ? h.plannedAhead : -h.actualAhead;
      cols.push(
        rectMark(ctx.ids.id('gap', i), 'series-mark', cx - slot.width / 2, Math.min(y0, y1), slot.width, Math.abs(y1 - y0), {
          fill: ahead ? green : red,
          datum: ctx.datum(p, pt, { gap, baseline: h.baseline }),
          aria: { label: `${ctx.bound.categories[i]?.label ?? pt.xKey}: ${ahead ? (o.plannedAheadLabel ?? 'Gap: Planned > Actual') : (o.actualAheadLabel ?? 'Gap: Actual > Planned')} ${ctx.formatValue(p, Math.abs(gap))}`, focusable: true },
        }),
      );
    });
    out.push({ kind: 'group', id: ctx.ids.id('gap', 'columns'), role: 'series', children: cols, aria: { label: 'Gap' } });
  }
  for (const s of series) {
    const stroke = seriesStroke(ctx, s);
    const children: SceneNode[] = [];
    if (stroke) children.push({ kind: 'path', id: ctx.ids.id('series', s.key, 'line'), role: 'series-line', d: linePath(s.points.map((pt) => (pt.y === null ? null : ctx.position(s, pt.x, pt.y))), 'linear'), stroke, aria: { hidden: true } });
    children.push(...pointMarks(ctx, s, s.spec?.markers ?? o.markers ?? true));
    for (const pt of s.points) if (pt.y !== null) ctx.addLabel({ series: s, point: pt, x: ctx.position(s, pt.x, pt.y)[0], y: ctx.position(s, pt.x, pt.y)[1], defaultPosition: 'right' });
    out.push({ kind: 'group', id: ctx.ids.id('series', s.key), role: 'series', children, aria: { label: s.label } });
  }
  return out;
}

/** Gap-columns plugin. */
export const gapColumnsPlugin: ChartTypePlugin = {
  id: 'gapColumns',
  label: 'Cumulative gap columns',
  description: 'Two cumulative lines with stacked gap columns (green where planned leads, red where actual leads).',
  coordinates: 'cartesian',
  bands: true,
  zOrder: 25,
  fieldRequirements: [
    { channel: 'x', required: true, types: ['string', 'date'], description: 'ISO week' },
    { channel: 'y', required: true, types: ['number'], multiple: true, count: 2, description: 'Cumulative planned and actual' },
  ],
  supportedOptions: ['planned', 'actual', 'plannedAheadColor', 'actualAheadColor', 'plannedAheadLabel', 'actualAheadLabel', 'gapWidth', 'markers'].map((k) => `options.gapColumns.${k}`),
  gallery: { group: 'Planned vs Actual', ids: ['BX-01', 'BX-12'] },
  legendItems: (ctx, series): LegendItem[] => {
    const o = gOpts(ctx);
    return [
      ...series.map((s) => ({ key: s.key, label: s.label, swatch: lineSwatch(ctx, s, s.spec?.markers ?? o.markers ?? true), seriesKey: s.key })),
      { key: 'gap:plannedAhead', label: o.plannedAheadLabel ?? 'Gap: Planned > Actual', swatch: { kind: 'rect', fill: o.plannedAheadColor ?? '#70AD47' } },
      { key: 'gap:actualAhead', label: o.actualAheadLabel ?? 'Gap: Actual > Planned', swatch: { kind: 'rect', fill: o.actualAheadColor ?? '#E53935' } },
    ];
  },
  buildMarks: buildGapColumns,
};
