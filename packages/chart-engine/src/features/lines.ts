/**
 * Line-chart analysis elements (EL-80..82): up/down bars between the first and last line series, high-low lines
 * across all line series, and drop lines from points to the category axis.
 *
 * @packageDocumentation
 */
import type { SceneNode } from '@chartmaker/contracts';
import type { BoundSeries } from '../data/bind.js';
import type { ChartContext } from '../plugins/types.js';
import { round } from '../scene/marks.js';

/** Up/down bars and high-low lines for visible line series (≥ 2). */
export function upDownAndHighLow(ctx: ChartContext, lineSeries: BoundSeries[]): SceneNode[] {
  const out: SceneNode[] = [];
  const spec = ctx.spec.lines;
  const series = lineSeries.filter((s) => !s.hidden && s.yAxis === 'y');
  if (series.length < 2 || !spec) return out;
  const first = series[0] as BoundSeries;
  const last = series[series.length - 1] as BoundSeries;
  const xs = ctx.xScale(first);
  const n = first.points.length;
  if (spec.highLowLines?.visible) {
    const stroke = ctx.paints.stroke(spec.highLowLines.style, { color: ctx.theme.colors.textMuted, width: 1 });
    for (let i = 0; stroke && i < n; i++) {
      const vals = series.map((s) => s.points[i]?.y).filter((v): v is number => v !== null && v !== undefined);
      if (vals.length < 2) continue;
      const [x1, y1] = ctx.position(first, first.points[i]?.x ?? i, Math.max(...vals));
      const [, y2] = ctx.position(first, first.points[i]?.x ?? i, Math.min(...vals));
      out.push({ kind: 'line', id: ctx.ids.id('highlow', i), role: 'high-low-line', x1: round(x1), y1: round(y1), x2: round(x1), y2: round(y2), stroke });
    }
  }
  if (spec.upDownBars?.visible) {
    const gap = (spec.upDownBars.gapWidth ?? 150) / 100;
    const width = xs.step / (1 + gap);
    for (let i = 0; i < n; i++) {
      const a = first.points[i];
      const b = last.points[i];
      if (!a || !b || a.y === null || b.y === null) continue;
      const up = b.y >= a.y;
      const style = up ? spec.upDownBars.up : spec.upDownBars.down;
      const fill = ctx.paints.paint(style?.fill ?? (up ? ctx.theme.colors.background : ctx.theme.colors.textMuted));
      const stroke = ctx.paints.stroke(style?.stroke, { color: ctx.theme.colors.textMuted, width: 1 });
      const [cx, ya] = ctx.position(first, a.x, a.y);
      const [, yb] = ctx.position(first, b.x, b.y);
      const horizontal = ctx.categoryDirection === 'horizontal';
      out.push({
        kind: 'rect',
        id: ctx.ids.id('updown', i),
        role: 'up-down-bar',
        ...(horizontal
          ? { x: round(cx - width / 2), y: round(Math.min(ya, yb)), width: round(width), height: round(Math.abs(ya - yb)) }
          : { x: round(Math.min(cx, ya)), y: round(cx - width / 2), width: round(Math.abs(ya - yb)), height: round(width) }),
        ...(fill !== undefined ? { fill } : {}),
        ...(stroke ? { stroke } : {}),
        aria: { label: `${up ? 'Up' : 'Down'} bar ${ctx.bound.categories[i]?.label ?? i}` },
      });
    }
  }
  return out;
}

/** Drop lines from each point of the given series to the category axis baseline. */
export function dropLines(ctx: ChartContext, series: BoundSeries[]): SceneNode[] {
  const spec = ctx.spec.lines?.dropLines;
  if (!spec?.visible) return [];
  const stroke = ctx.paints.stroke(spec.style, { color: ctx.theme.colors.textMuted, width: 1 });
  if (!stroke) return [];
  const out: SceneNode[] = [];
  for (const s of series) {
    const vs = ctx.valueScale(s);
    for (const p of s.points) {
      if (p.y === null) continue;
      const [x, y] = ctx.position(s, p.x, p.y);
      const vertical = ctx.categoryDirection === 'horizontal';
      out.push({
        kind: 'line',
        id: ctx.ids.id('drop', s.key, p.index),
        role: 'drop-line',
        ...(vertical
          ? { x1: round(x), y1: round(y), x2: round(x), y2: round(vs.baseline) }
          : { x1: round(x), y1: round(y), x2: round(vs.baseline), y2: round(y) }),
        stroke,
        aria: { hidden: true },
      });
    }
  }
  return out;
}
