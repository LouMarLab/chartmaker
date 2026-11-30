/**
 * Helpers shared by the stream-3 chart families: palette access, per-point overrides, polar geometry (arc
 * sectors), text helpers for plugins that lay out their own labels, and simple value scales.
 *
 * @packageDocumentation
 */
import { hsl } from 'd3-color';
import type { CellValue, ChartTheme, PointOverride, SceneFont, SceneNode, ScenePaint, TextMark } from '@chartmaker/contracts';
import type { BoundPoint, BoundSeries } from '../data/bind.js';
import { cellKey, isMissing, toNumber } from '../data/table.js';
import { fmt } from '../geometry/curves.js';
import { niceLinear } from '../scales/nice.js';
import { round, textMark } from '../scene/marks.js';
import { LINE_HEIGHT, measureText, truncateText, verticalMetrics } from '../text/measure.js';
import { resolvePalette } from '../theme/themes.js';
import type { ChartContext, LegendItem } from '../plugins/types.js';

/** The chart's categorical palette (spec palette or theme palette). */
export function paletteOf(ctx: ChartContext): string[] {
  return ctx.spec.style?.palette ? resolvePalette(ctx.spec.style.palette, ctx.theme.mode) : ctx.theme.palettes.categorical;
}

/** Palette colour `i` (cycled). */
export function paletteColor(ctx: ChartContext, i: number): string {
  const p = paletteOf(ctx);
  return p[((i % p.length) + p.length) % p.length] as string;
}

/** The per-point override of a point (matched by x value, category label or index), if any. */
export function pointOverrideOf(ctx: ChartContext, s: BoundSeries, p: BoundPoint): PointOverride | undefined {
  return s.spec?.points?.find((o) =>
    o.match.x !== undefined
      ? String(o.match.x) === p.xKey || String(o.match.x) === ctx.bound.categories[p.index]?.label || String(o.match.x) === cellKey(p.xRaw)
      : o.match.index === p.index,
  );
}

/** Solid colour of a point's fill override, or `fallback`. */
export function pointColor(ctx: ChartContext, s: BoundSeries, p: BoundPoint, fallback: string): ScenePaint {
  const f = pointOverrideOf(ctx, s, p)?.style?.fill;
  if (f === undefined) return fallback;
  return ctx.paints.paint(f) ?? fallback;
}

/** Category label of a point. */
export function categoryLabel(ctx: ChartContext, p: BoundPoint): string {
  return ctx.bound.categories[p.index]?.label ?? p.xKey;
}

/** Point on a circle; `angle` in radians clockwise from 12 o'clock. */
export function polar(cx: number, cy: number, r: number, angle: number): [number, number] {
  return [cx + r * Math.sin(angle), cy - r * Math.cos(angle)];
}

/**
 * Path of an annular sector (pie slice when `r0 = 0`) between angles `a0 < a1` (radians, clockwise from 12
 * o'clock). Full circles are drawn as two half arcs.
 */
export function arcPath(cx: number, cy: number, r0: number, r1: number, a0: number, a1: number): string {
  const span = a1 - a0;
  if (span <= 0 || r1 <= 0) return '';
  if (span >= 2 * Math.PI - 1e-9) {
    const outer = `M${fmt(cx)},${fmt(cy - r1)}A${fmt(r1)},${fmt(r1)} 0 1 1 ${fmt(cx)},${fmt(cy + r1)}A${fmt(r1)},${fmt(r1)} 0 1 1 ${fmt(cx)},${fmt(cy - r1)}Z`;
    if (r0 <= 0) return outer;
    return `${outer}M${fmt(cx)},${fmt(cy - r0)}A${fmt(r0)},${fmt(r0)} 0 1 0 ${fmt(cx)},${fmt(cy + r0)}A${fmt(r0)},${fmt(r0)} 0 1 0 ${fmt(cx)},${fmt(cy - r0)}Z`;
  }
  const large = span > Math.PI ? 1 : 0;
  const [x0, y0] = polar(cx, cy, r1, a0);
  const [x1, y1] = polar(cx, cy, r1, a1);
  let d = `M${fmt(x0)},${fmt(y0)}A${fmt(r1)},${fmt(r1)} 0 ${large} 1 ${fmt(x1)},${fmt(y1)}`;
  if (r0 > 0) {
    const [x2, y2] = polar(cx, cy, r0, a1);
    const [x3, y3] = polar(cx, cy, r0, a0);
    d += `L${fmt(x2)},${fmt(y2)}A${fmt(r0)},${fmt(r0)} 0 ${large} 0 ${fmt(x3)},${fmt(y3)}Z`;
  } else d += `L${fmt(cx)},${fmt(cy)}Z`;
  return d;
}

/** Ink colour readable on `fill` (dark text on light fills, white on dark). */
export function inkOn(fill: ScenePaint | undefined, theme: ChartTheme): string {
  if (typeof fill !== 'string') return theme.colors.text;
  const c = hsl(fill);
  return Number.isNaN(c.l) ? theme.colors.text : c.l > 0.6 ? '#191919' : '#ffffff';
}

/** Text mark whose vertical centre is at `cy` (single line). */
export function centeredText(
  id: string,
  role: string,
  text: string,
  x: number,
  cy: number,
  font: SceneFont,
  fill: ScenePaint,
  anchor: TextMark['anchor'] = 'middle',
  extra: Parameters<typeof textMark>[8] = {},
): TextMark {
  const vm = verticalMetrics(font);
  return textMark(id, role, text, x, cy + vm.capHeight / 2, font, fill, anchor, extra);
}

/** Text fitted into `maxWidth` (truncated with an ellipsis), or `''` if not even the ellipsis fits. */
export function fitText(text: string, font: SceneFont, maxWidth: number): string {
  return truncateText(text, font, maxWidth);
}

/** Line height of a font. */
export function lineHeight(font: SceneFont): number {
  return font.size * LINE_HEIGHT;
}

/** Width of a text in a font. */
export function textWidth(text: string, font: SceneFont): number {
  return measureText(text, font);
}

/** Numeric value of a cell (`null` when missing). */
export function num(v: CellValue | undefined): number | null {
  return isMissing(v) ? null : toNumber(v);
}

/** Simple linear map from a nice domain to a pixel range, with its nice ticks. */
export interface SimpleScale {
  domain: [number, number];
  ticks: number[];
  map(v: number): number;
}

/** Builds a nice linear scale over [lo, hi] mapped to [r0, r1] (Excel nice rules, research D AL-40). */
export function simpleScale(lo: number, hi: number, r0: number, r1: number, opts: { min?: number; max?: number; targetTicks?: number } = {}): SimpleScale {
  const nice = niceLinear(lo, hi, {
    min: opts.min ?? null,
    max: opts.max ?? null,
    targetTicks: opts.targetTicks ?? Math.max(2, Math.min(10, Math.round(Math.abs(r1 - r0) / 40))),
  });
  const d0 = nice.min;
  const d1 = nice.max === nice.min ? nice.min + 1 : nice.max;
  return { domain: [d0, d1], ticks: nice.ticks, map: (v) => r0 + ((v - d0) / (d1 - d0)) * (r1 - r0) };
}

/** Legend entries for categories (pie-like charts): one rect swatch per category. */
export function categoryLegend(ctx: ChartContext, colors: (i: number) => ScenePaint, labels?: string[]): LegendItem[] {
  return (labels ?? ctx.bound.categories.map((c) => c.label)).map((label, i) => ({
    key: `cat:${label}`,
    label,
    swatch: { kind: 'rect' as const, fill: colors(i) },
  }));
}

/** A rect mark with rounded coordinates. */
export function rectMark(
  id: string,
  role: string,
  x: number,
  y: number,
  width: number,
  height: number,
  extra: Partial<Omit<Extract<SceneNode, { kind: 'rect' }>, 'kind' | 'id' | 'role' | 'x' | 'y' | 'width' | 'height'>> = {},
): SceneNode {
  return { kind: 'rect', id, role, x: round(x), y: round(y), width: round(Math.max(0, width)), height: round(Math.max(0, height)), ...extra };
}

/** Deterministic pseudo-random in [0, 1) from an integer seed (for jitter; no `Math.random`). */
export function hash01(seed: number): number {
  let h = (seed | 0) ^ 0x9e3779b9;
  h = Math.imul(h ^ (h >>> 16), 0x85ebca6b);
  h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35);
  h ^= h >>> 16;
  return (h >>> 0) / 4294967296;
}

/** Sums the absolute defined values of a list. */
export function sumAbs(values: readonly (number | null)[]): number {
  let t = 0;
  for (const v of values) if (v !== null && Number.isFinite(v)) t += Math.abs(v);
  return t;
}
