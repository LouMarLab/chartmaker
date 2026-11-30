/**
 * Reference lines and bands on any axis (BX-50/51): constants, category / ISO date / ISO week values or computed
 * aggregates (mean, median, min, max, sum) of plotted series.
 *
 * @packageDocumentation
 */
import { arrowMarks } from '../geometry/arrows.js';
import type { AxisId, AxisValue, ComputedReference, ReferenceBandSpec, ReferenceLabelSpec, ReferenceLineSpec, SceneNode } from '@chartmaker/contracts';
import type { BoundData } from '../data/bind.js';
import { parseDateValue } from '../format/dates.js';
import type { AxisScale } from '../scales/axis-scale.js';
import type { ChartContext } from '../plugins/types.js';
import { round, textMark } from '../scene/marks.js';
import { resolveFont, withAlpha } from '../scene/style.js';
import { median } from '../stats/regression.js';
import { verticalMetrics } from '../text/measure.js';

/** Converts an axis value to the scale's numeric domain (category index, epoch ms or number). */
export function axisValueToNumber(scale: AxisScale, value: AxisValue, bound: BoundData): number | null {
  if (scale.kind === 'category') {
    const s = String(value);
    let i = bound.categories.findIndex((c) => c.key === s || c.label === s || String(c.raw) === s);
    if (i < 0 && typeof value === 'number' && Number.isInteger(value)) i = value;
    return i >= 0 && i < scale.categories.length ? i : null;
  }
  if (scale.kind === 'date') return parseDateValue(value);
  return typeof value === 'number' ? value : Number.isFinite(Number(value)) ? Number(value) : null;
}

/** Computes an aggregate reference value from the series on an axis. */
export function computedReference(ref: ComputedReference, bound: BoundData, axis: AxisId): number | null {
  const vals = bound.series
    .filter((s) => !s.hidden && (ref.series ? s.key === ref.series || s.measure === ref.series : s.yAxis === (axis === 'y2' ? 'y2' : 'y')))
    .flatMap((s) => s.points.map((p) => p.raw))
    .filter((v): v is number => v !== null);
  if (!vals.length) return null;
  switch (ref.aggregate) {
    case 'mean':
      return vals.reduce((a, b) => a + b, 0) / vals.length;
    case 'median':
      return median(vals);
    case 'min':
      return Math.min(...vals);
    case 'max':
      return Math.max(...vals);
    default:
      return vals.reduce((a, b) => a + b, 0);
  }
}

/** Value-axis extent contributions of numeric reference lines/bands (so targets stay visible). */
export function referenceExtent(lines: readonly ReferenceLineSpec[], bands: readonly ReferenceBandSpec[], axis: AxisId, bound: BoundData): number[] {
  const out: number[] = [];
  for (const l of lines) {
    if (l.axis !== axis) continue;
    const v = typeof l.value === 'object' ? computedReference(l.value, bound, axis) : typeof l.value === 'number' ? l.value : null;
    if (v !== null) out.push(v);
  }
  for (const b of bands) if (b.axis === axis && typeof b.from === 'number' && typeof b.to === 'number') out.push(b.from, b.to);
  return out;
}

function labelOf(l: string | ReferenceLabelSpec | undefined): ReferenceLabelSpec | undefined {
  if (l === undefined) return undefined;
  return typeof l === 'string' ? { text: l } : l;
}

function scaleFor(ctx: ChartContext, axis: AxisId): AxisScale | undefined {
  return ctx.scales[axis];
}

/** Reference band and line marks for one layer. */
export function referenceMarks(ctx: ChartContext, layer: 'above' | 'below'): SceneNode[] {
  const out: SceneNode[] = [];
  const { plot, theme } = ctx;
  const family = theme.fonts.family;
  (ctx.spec.referenceBands ?? []).forEach((b, i) => {
    if ((b.layer ?? 'below') !== layer) return;
    const scale = scaleFor(ctx, b.axis);
    if (!scale) return;
    const v0 = axisValueToNumber(scale, b.from, ctx.bound);
    const v1 = axisValueToNumber(scale, b.to, ctx.bound);
    if (v0 === null || v1 === null) {
      ctx.diagnostics.push({ level: 'warning', code: 'reference-out-of-domain', message: `Reference band ${b.id ?? i} value not on axis ${b.axis}` });
      return;
    }
    const half = scale.kind === 'category' || scale.kind === 'date' ? scale.step / 2 : 0;
    const sign = scale.range[1] >= scale.range[0] ? 1 : -1;
    const p0 = scale.map(Math.min(v0, v1)) - sign * half;
    const p1 = scale.map(Math.max(v0, v1)) + sign * half;
    const lo = Math.min(p0, p1);
    const hi = Math.max(p0, p1);
    const horizontal = scale.orientation === 'horizontal';
    const fill = ctx.paints.paint(b.style?.fill ?? withAlpha(theme.colors.focus, 0.08));
    const stroke = b.style?.stroke ? ctx.paints.stroke(b.style.stroke, { color: theme.colors.axis, width: 1 }) : undefined;
    const id = ctx.ids.id('refband', b.id ?? i);
    const rect = horizontal
      ? { x: Math.max(plot.x, lo), y: plot.y, width: Math.min(plot.x + plot.width, hi) - Math.max(plot.x, lo), height: plot.height }
      : { x: plot.x, y: Math.max(plot.y, lo), width: plot.width, height: Math.min(plot.y + plot.height, hi) - Math.max(plot.y, lo) };
    if (rect.width <= 0 || rect.height <= 0) return;
    const children: SceneNode[] = [
      {
        kind: 'rect',
        id: `${id}-rect`,
        role: 'reference-band',
        x: round(rect.x),
        y: round(rect.y),
        width: round(rect.width),
        height: round(rect.height),
        ...(fill !== undefined ? { fill } : {}),
        ...(stroke ? { stroke } : {}),
      },
    ];
    const label = labelOf(b.label);
    if (label) {
      const { font, color } = resolveFont(label.style?.font, { family, size: theme.fonts.annotation, weight: 500, color: theme.colors.textMuted });
      const vm = verticalMetrics(font);
      children.push(
        horizontal
          ? textMark(`${id}-label`, 'reference-label', label.text, rect.x + 4, plot.y + vm.ascent + 4, font, color)
          : textMark(`${id}-label`, 'reference-label', label.text, plot.x + plot.width - 4, rect.y + vm.ascent + 2, font, color, 'end'),
      );
    }
    out.push({ kind: 'group', id, role: 'reference-band', children, aria: { label: label?.text ?? 'Reference band' } });
  });
  (ctx.spec.referenceLines ?? []).forEach((l, i) => {
    if ((l.layer ?? 'above') !== layer) return;
    const scale = scaleFor(ctx, l.axis);
    if (!scale) return;
    const v = typeof l.value === 'object' ? computedReference(l.value, ctx.bound, l.axis) : axisValueToNumber(scale, l.value, ctx.bound);
    if (v === null) {
      ctx.diagnostics.push({ level: 'warning', code: 'reference-out-of-domain', message: `Reference line ${l.id ?? i} value not on axis ${l.axis}` });
      return;
    }
    const p = scale.map(v);
    const horizontal = scale.orientation === 'horizontal';
    const inPlot = horizontal ? p >= plot.x - 0.5 && p <= plot.x + plot.width + 0.5 : p >= plot.y - 0.5 && p <= plot.y + plot.height + 0.5;
    if (!inPlot) return;
    const stroke = ctx.paints.stroke(l.style?.stroke, { color: theme.colors.textMuted, width: 1.5, dash: [6, 4] });
    if (!stroke) return;
    const id = ctx.ids.id('refline', l.id ?? i);
    const children: SceneNode[] = [
      {
        kind: 'line',
        id: `${id}-line`,
        role: 'reference-line',
        ...(horizontal
          ? { x1: round(p), y1: round(plot.y), x2: round(p), y2: round(plot.y + plot.height) }
          : { x1: round(plot.x), y1: round(p), x2: round(plot.x + plot.width), y2: round(p) }),
        stroke,
      },
      ...arrowMarks(
        l.style?.stroke,
        horizontal
          ? [
              [p, plot.y + plot.height],
              [p, plot.y],
            ]
          : [
              [plot.x, p],
              [plot.x + plot.width, p],
            ],
        stroke,
        `${id}-line`,
      ),
    ];
    const label = labelOf(l.label);
    if (label) {
      const { font, color } = resolveFont(label.style?.font, { family, size: theme.fonts.annotation, weight: 500, color: theme.colors.textMuted });
      const vm = verticalMetrics(font);
      const pos = label.position ?? 'end';
      if (horizontal) {
        const y = pos === 'start' ? plot.y + plot.height - 4 : pos === 'center' ? plot.y + plot.height / 2 : plot.y + vm.ascent + 2;
        children.push(textMark(`${id}-label`, 'reference-label', label.text, p + 4, y, font, color));
      } else {
        const x = pos === 'start' ? plot.x + 4 : pos === 'center' ? plot.x + plot.width / 2 : plot.x + plot.width - 4;
        const anchor = pos === 'start' ? 'start' : pos === 'center' ? 'middle' : 'end';
        children.push(textMark(`${id}-label`, 'reference-label', label.text, x, p - 4, font, color, anchor));
      }
    }
    out.push({ kind: 'group', id, role: 'reference-line', children, aria: { label: label?.text ?? `Reference line at ${scale.format(v)}` } });
  });
  return out;
}
