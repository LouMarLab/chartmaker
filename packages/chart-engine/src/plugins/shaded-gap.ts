/**
 * Shaded-gap chart (§7.4, research D BX-01..13): two series A and B with the band between them filled in one
 * colour where A > B and another where B > A, switching exactly at linearly interpolated crossings. Supports
 * stepped (and mixed) curves, gaps (missing values break the band), negative values, legend entries for both
 * band colours, an optional last-point gap label (absolute and %), and optional gap bars on the secondary axis.
 *
 * @packageDocumentation
 */
import type { ChartSpec, GapBarsSpec, GapLabelSpec, SceneNode, ShadedGapOptions } from '@chartmaker/contracts';
import type { BoundPoint, BoundSeries } from '../data/bind.js';
import { createFormatter } from '../format/number-format.js';
import { linePath } from '../geometry/curves.js';
import type { BandCurve } from '../geometry/shaded-gap.js';
import { shadedGapBands } from '../geometry/shaded-gap.js';
import { round, textMark } from '../scene/marks.js';
import { resolveFont } from '../scene/style.js';
import { verticalMetrics } from '../text/measure.js';
import { lineSwatch, pointMarks, seriesPixels, seriesStroke } from './shared.js';
import type { ChartContext, ChartTypePlugin, Extents, LegendItem } from './types.js';

function opts(spec: ChartSpec): ShadedGapOptions {
  return spec.options?.shadedGap ?? {};
}

/** Picks series A and B (option keys, else the first two series). */
export function pickPair(spec: ChartSpec, series: BoundSeries[]): [BoundSeries | undefined, BoundSeries | undefined] {
  const o = opts(spec);
  const find = (k: string | undefined): BoundSeries | undefined => (k ? series.find((s) => s.key === k || s.measure === k) : undefined);
  const a = find(o.a) ?? series[0];
  const b = find(o.b) ?? series.find((s) => s !== a);
  return [a, b];
}

function gapLabelSpec(o: ShadedGapOptions): GapLabelSpec | undefined {
  const l = o.lastPointLabel;
  if (!l) return undefined;
  if (l === true) return { visible: true };
  return l.visible === false ? undefined : l;
}

function gapBarsSpec(o: ShadedGapOptions): GapBarsSpec | undefined {
  const g = o.gapBars;
  if (!g) return undefined;
  if (g === true) return { visible: true };
  return g.visible === false ? undefined : g;
}

/** Gap per index: B − A (mode `b-a`, default) or A − B. */
export function gapValues(a: BoundSeries, b: BoundSeries, mode: 'b-a' | 'a-b' = 'b-a'): (number | null)[] {
  return a.points.map((p, i) => {
    const q = b.points[i];
    if (p.raw === null || !q || q.raw === null) return null;
    return mode === 'b-a' ? q.raw - p.raw : p.raw - q.raw;
  });
}

function bandCurve(c: string | undefined): BandCurve {
  return c === 'step' || c === 'stepAfter' || c === 'stepBefore' || c === 'stepMiddle' ? c : 'linear';
}

function colors(ctx: { theme: ChartContext['theme'] }, o: ShadedGapOptions): { above: string; below: string } {
  return { above: o.aboveColor ?? ctx.theme.colors.positive, below: o.belowColor ?? ctx.theme.colors.negative };
}

function buildShadedGap(ctx: ChartContext, series: BoundSeries[]): SceneNode[] {
  const o = opts(ctx.spec);
  const [a, b] = pickPair(ctx.spec, ctx.allSeries.filter((s) => s.type === 'shadedGap'));
  const out: SceneNode[] = [];
  const { above, below } = colors(ctx, o);
  const curveA = bandCurve(o.curveA ?? a?.spec?.curve ?? o.curve);
  const curveB = bandCurve(o.curveB ?? b?.spec?.curve ?? o.curve);

  // Gap bars on the secondary axis (drawn first, behind the band).
  const bars = gapBarsSpec(o);
  if (bars && a && b && !a.hidden && !b.hidden && ctx.scales.y2) {
    const ys = ctx.scales.y2;
    const xs = ctx.xScale(a);
    const gaps = gapValues(a, b, bars.mode ?? 'b-a');
    const width = (xs.step || ctx.plot.width / Math.max(1, a.points.length)) / (1 + (bars.gapWidth ?? 150) / 100);
    const children: SceneNode[] = [];
    gaps.forEach((g, i) => {
      const p = a.points[i] as BoundPoint;
      if (g === null) return;
      const x = xs.map(p.x);
      const y0 = ys.map(0);
      const y1 = ys.map(g);
      const fill = g >= 0 ? (bars.positiveColor ?? below) : (bars.negativeColor ?? above);
      children.push({
        kind: 'rect',
        id: ctx.ids.id('gapbar', i),
        role: 'series-mark',
        x: round(x - width / 2),
        y: round(Math.min(y0, y1)),
        width: round(width),
        height: round(Math.abs(y1 - y0)),
        fill,
        opacity: bars.opacity ?? 0.5,
        datum: ctx.datum(a, p, { gap: g }),
        aria: { label: `Gap, ${ctx.bound.categories[i]?.label ?? i}: ${ctx.formatValue(a, g)}` },
      });
    });
    out.push({ kind: 'group', id: ctx.ids.id('gapbars'), role: 'series', children, aria: { label: 'Gap bars' } });
  }

  // Band.
  if (a && b && !a.hidden && !b.hidden) {
    const xsPx: number[] = [];
    const aPx: (number | null)[] = [];
    const bPx: (number | null)[] = [];
    const horizontal = ctx.categoryDirection === 'horizontal';
    a.points.forEach((p, i) => {
      const q = b.points[i];
      const pa = p.y === null ? null : ctx.position(a, p.x, p.y);
      const pb = !q || q.y === null ? null : ctx.position(b, q.x, q.y);
      xsPx.push(ctx.xScale(a).map(p.x));
      aPx.push(pa ? (horizontal ? pa[1] : pa[0]) : null);
      bPx.push(pb ? (horizontal ? pb[1] : pb[0]) : null);
    });
    const geom = shadedGapBands(xsPx, aPx, bPx, { curveA, curveB });
    // Pixel sign → value sign: on an upward value axis a smaller pixel means a larger value.
    const vs = ctx.valueScale(a);
    const dir = Math.sign(vs.map(vs.domain[1]) - vs.map(vs.domain[0])) || -1;
    const opacity = o.bandOpacity ?? ctx.theme.marks.bandOpacity;
    const children: SceneNode[] = geom.polygons.map((poly, i) => {
      const aAbove = poly.sign * dir > 0;
      const pts = poly.points.map(([u, v]) => (horizontal ? [round(u), round(v)] : [round(v), round(u)]) as [number, number]);
      return {
        kind: 'polyline',
        id: ctx.ids.id('band', i),
        role: 'band',
        points: pts,
        closed: true,
        fill: aAbove ? above : below,
        opacity,
        aria: { label: `${aAbove ? a.label : b.label} above ${aAbove ? b.label : a.label}` },
      };
    });
    out.push({ kind: 'group', id: ctx.ids.id('bands'), role: 'band', children, aria: { label: 'Gap band' } });
  }

  // Lines and points.
  for (const s of series) {
    const stroke = seriesStroke(ctx, s);
    const curve = s === a ? curveA : s === b ? curveB : bandCurve(o.curve);
    const children: SceneNode[] = [];
    if (stroke) children.push({ kind: 'path', id: ctx.ids.id('series', s.key, 'line'), role: 'series-line', d: linePath(seriesPixels(ctx, s), curve), stroke, aria: { hidden: true } });
    children.push(...pointMarks(ctx, s, s.spec?.markers ?? o.markers ?? false));
    for (const p of s.points) {
      if (p.y === null) continue;
      const [x, y] = ctx.position(s, p.x, p.y);
      ctx.addLabel({ series: s, point: p, x, y, defaultPosition: 'above' });
    }
    out.push({ kind: 'group', id: ctx.ids.id('series', s.key), role: 'series', children, aria: { label: s.label } });
  }

  // Last-point gap label.
  const gl = gapLabelSpec(o);
  if (gl && a && b && !a.hidden && !b.hidden && !ctx.compact) {
    let last = -1;
    a.points.forEach((p, i) => {
      if (p.raw !== null && b.points[i]?.raw !== null && b.points[i] !== undefined) last = i;
    });
    if (last >= 0) {
      const pa = a.points[last] as BoundPoint;
      const pb = b.points[last] as BoundPoint;
      const gap = (gl.mode ?? 'b-a') === 'b-a' ? (pb.raw as number) - (pa.raw as number) : (pa.raw as number) - (pb.raw as number);
      const base = (gl.percentOf ?? 'a') === 'a' ? (pa.raw as number) : (pb.raw as number);
      const num = gl.numberFormat ? createFormatter(gl.numberFormat) : (v: number) => ctx.formatValue(a, v);
      const pct = createFormatter(gl.percentFormat ?? '0.0%');
      const sign = gap > 0 ? '+' : '';
      const text = base !== 0 ? `${sign}${num(gap)} (${sign}${pct(gap / Math.abs(base))})` : `${sign}${num(gap)}`;
      const [xa, ya] = ctx.position(a, pa.x, pa.y as number);
      const [, yb] = ctx.position(b, pb.x, pb.y as number);
      const { font, color } = resolveFont(gl.style?.font, { family: ctx.theme.fonts.family, size: ctx.theme.fonts.label, weight: 600, color: ctx.theme.colors.text });
      const vm = verticalMetrics(font);
      const room = ctx.plot.x + ctx.plot.width - xa;
      const w = textMark('', '', text, 0, 0, font, color).width;
      const right = room >= w + 8;
      ctx.addOverlay(
        textMark(ctx.ids.id('gaplabel'), 'data-label', text, right ? xa + 6 : xa - 6, (ya + yb) / 2 + vm.capHeight / 2, font, color, right ? 'start' : 'end', {
          datum: ctx.datum(b, pb, { gap }),
          aria: { label: `Gap at ${ctx.bound.categories[last]?.label ?? last}: ${text}` },
        }),
      );
    }
  }
  return out;
}

/** Shaded-gap chart plugin. */
export const shadedGapPlugin: ChartTypePlugin = {
  id: 'shadedGap',
  label: 'Shaded gap',
  description: 'Two series with the gap between them shaded by sign (e.g. Planned vs Actual).',
  coordinates: 'cartesian',
  zOrder: 25,
  fieldRequirements: [
    { channel: 'x', required: true, types: ['string', 'date', 'number'], description: 'Shared x (e.g. ISO week)' },
    { channel: 'y', required: true, types: ['number'], multiple: true, count: 2, description: 'Series A and B (e.g. planned, actual)' },
  ],
  supportedOptions: [
    'options.shadedGap.a', 'options.shadedGap.b', 'options.shadedGap.aboveColor', 'options.shadedGap.belowColor',
    'options.shadedGap.aboveLabel', 'options.shadedGap.belowLabel', 'options.shadedGap.bandOpacity', 'options.shadedGap.curve',
    'options.shadedGap.markers', 'options.shadedGap.lastPointLabel', 'options.shadedGap.gapBars', 'emptyCells', 'dataLabels',
    'trendlines', 'referenceLines', 'annotations',
  ],
  extraAxes: (spec) => (gapBarsSpec(opts(spec)) ? ['y2'] : []),
  extent: (ctx, series) => {
    const e: Extents = {};
    for (const s of series) {
      for (const p of s.points) {
        if (p.y === null) continue;
        const key = s.yAxis;
        const cur = e[key] ?? [p.y, p.y];
        e[key] = [Math.min(cur[0], p.y), Math.max(cur[1], p.y)];
      }
    }
    const bars = gapBarsSpec(opts(ctx.spec));
    const [a, b] = pickPair(ctx.spec, ctx.bound.series.filter((s) => s.type === 'shadedGap'));
    if (bars && a && b) {
      const g = gapValues(a, b, bars.mode ?? 'b-a').filter((v): v is number => v !== null);
      if (g.length) e.y2 = [Math.min(0, ...g), Math.max(0, ...g)];
    }
    return e;
  },
  legendItems: (ctx, series) => {
    const o = opts(ctx.spec);
    const [a, b] = pickPair(ctx.spec, series);
    const { above, below } = colors(ctx, o);
    const items: LegendItem[] = series.map((s) => ({
      key: s.key,
      label: s.label,
      swatch: lineSwatch(ctx, s, s.spec?.markers ?? o.markers ?? false),
      seriesKey: s.key,
      ...(s.hidden ? { inactive: true } : {}),
    }));
    if (a && b) {
      const opacity = o.bandOpacity ?? ctx.theme.marks.bandOpacity;
      const tint = (c: string): string => mix(c, ctx.theme.colors.background, opacity);
      items.push({ key: 'band:above', label: o.aboveLabel ?? `${a.label} > ${b.label}`, swatch: { kind: 'rect', fill: tint(above) } });
      items.push({ key: 'band:below', label: o.belowLabel ?? `${b.label} > ${a.label}`, swatch: { kind: 'rect', fill: tint(below) } });
    }
    return items;
  },
  buildMarks: buildShadedGap,
};

/** Mixes `color` over `bg` with alpha `a` (hex in, hex out) so legend swatches match the translucent band. */
function mix(color: string, bg: string, a: number): string {
  const parse = (c: string): [number, number, number] | null => {
    const m = /^#([0-9a-f]{6})$/i.exec(c);
    if (!m) return null;
    const h = m[1] as string;
    return [parseInt(h.slice(0, 2), 16), parseInt(h.slice(2, 4), 16), parseInt(h.slice(4, 6), 16)];
  };
  const c = parse(color);
  const b = parse(bg);
  if (!c || !b) return color;
  const ch = (i: number): string => Math.round((c[i] as number) * a + (b[i] as number) * (1 - a)).toString(16).padStart(2, '0');
  return `#${ch(0)}${ch(1)}${ch(2)}`;
}
