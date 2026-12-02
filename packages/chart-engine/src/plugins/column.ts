/**
 * Column (vertical) and bar (horizontal) charts: clustered, stacked, 100 % stacked; Excel gap width / overlap
 * (AL-01); rounded data-ends; per-point overrides and vary-colours; optional pseudo-3-D depth; series lines for
 * stacked charts.
 *
 * @packageDocumentation
 */
import { rgb } from 'd3-color';
import type { ChartSpec, SceneNode, ScenePaint } from '@chartmaker/contracts';
import type { BoundSeries } from '../data/bind.js';
import { fmt, polygonPath } from '../geometry/curves.js';
import { distinctFill, distinctOn } from '../features/distinct.js';
import { round } from '../scene/marks.js';
import { seriesFill } from './shared.js';
import type { ChartContext, ChartTypePlugin } from './types.js';

/** Excel default gap width / overlap for a variant and direction (research D CO-01/02). */
export function barDefaults(spec: ChartSpec, horizontal: boolean): { gapWidth: number; overlap: number } {
  const stacked = spec.variant === 'stacked' || spec.variant === 'stacked100';
  if (stacked) return { gapWidth: 150, overlap: 100 };
  return { gapWidth: horizontal ? 182 : 219, overlap: -27 };
}

/**
 * Bar geometry along the category axis (AL-01): band `step`, `n` series, gap `g` and overlap `o` as fractions.
 * Returns bar width and the offset of series `i` from the band centre.
 */
export function barSlot(step: number, n: number, i: number, gapWidth: number, overlap: number): { width: number; offset: number } {
  const g = gapWidth / 100;
  const o = overlap / 100;
  const width = step / (n - (n - 1) * o + g);
  const cluster = width * (n - (n - 1) * o);
  const offset = -cluster / 2 + i * width * (1 - o) + width / 2;
  return { width, offset };
}

/** Path of a rectangle with the two corners at the data end rounded. */
export function roundedBarPath(x: number, y: number, w: number, h: number, r: number, end: 'top' | 'bottom' | 'left' | 'right'): string {
  const rr = Math.max(0, Math.min(r, w / 2, h / 2));
  if (rr === 0) return polygonPath([[x, y], [x + w, y], [x + w, y + h], [x, y + h]]);
  const x2 = x + w;
  const y2 = y + h;
  const a = (ex: number, ey: number): string => `A${fmt(rr)},${fmt(rr)} 0 0 1 ${fmt(ex)},${fmt(ey)}`;
  switch (end) {
    case 'top':
      return `M${fmt(x)},${fmt(y2)}L${fmt(x)},${fmt(y + rr)}${a(x + rr, y)}L${fmt(x2 - rr)},${fmt(y)}${a(x2, y + rr)}L${fmt(x2)},${fmt(y2)}Z`;
    case 'bottom':
      return `M${fmt(x2)},${fmt(y)}L${fmt(x2)},${fmt(y2 - rr)}${a(x2 - rr, y2)}L${fmt(x + rr)},${fmt(y2)}${a(x, y2 - rr)}L${fmt(x)},${fmt(y)}Z`;
    case 'right':
      return `M${fmt(x)},${fmt(y)}L${fmt(x2 - rr)},${fmt(y)}${a(x2, y + rr)}L${fmt(x2)},${fmt(y2 - rr)}${a(x2 - rr, y2)}L${fmt(x)},${fmt(y2)}Z`;
    default:
      return `M${fmt(x2)},${fmt(y2)}L${fmt(x + rr)},${fmt(y2)}${a(x, y2 - rr)}L${fmt(x)},${fmt(y + rr)}${a(x + rr, y)}L${fmt(x2)},${fmt(y)}Z`;
  }
}

function shade(color: ScenePaint | undefined, k: number): string | undefined {
  if (typeof color !== 'string') return undefined;
  const c = rgb(color);
  if (Number.isNaN(c.r)) return undefined;
  return (k < 0 ? c.darker(-k) : c.brighter(k)).formatHex();
}

function buildBars(ctx: ChartContext, series: BoundSeries[], horizontal: boolean): SceneNode[] {
  const out: SceneNode[] = [];
  const opts = ctx.spec.options?.bar ?? {};
  const defaults = barDefaults(ctx.spec, horizontal);
  const gapWidth = opts.gapWidth ?? defaults.gapWidth;
  const overlap = opts.overlap ?? defaults.overlap;
  const depth = opts.depth ?? 0;
  const varyColors = (opts.varyColors ?? false) && series.length === 1;
  const palette = ctx.spec.style?.palette ? undefined : ctx.theme.palettes.categorical;
  const seriesLinePts = new Map<string, [number, number, number, number][]>();

  for (const axis of ['y', 'y2'] as const) {
    const group = series.filter((s) => s.yAxis === axis);
    const stacked = group.some((s) => s.stacked);
    const n = stacked ? 1 : group.length;
    group.forEach((s, si) => {
      const xs = ctx.xScale(s);
      const vs = ctx.valueScale(s);
      const step = xs.step || (horizontal ? ctx.plot.height : ctx.plot.width) / Math.max(1, s.points.length);
      const slot = barSlot(step, n, stacked ? 0 : si, gapWidth, overlap);
      const st = ctx.seriesStyle(s);
      const radius = st.cornerRadius ?? (stacked ? 0 : ctx.theme.marks.barRadius);
      const stroke = st.stroke
        ? ctx.paints.stroke(st.stroke, { color: ctx.seriesColor(s), width: 1 })
        : stacked
          ? ctx.paints.stroke(undefined, { color: ctx.theme.colors.background, width: ctx.theme.marks.fillGap })
          : undefined;
      const children: SceneNode[] = [];
      const linePts: [number, number, number, number][] = [];
      for (const p of s.points) {
        if (p.y === null) continue;
        const centre = xs.map(p.x) + slot.offset * (horizontal ? -1 : 1);
        const v0 = stacked ? vs.map(p.y0 ?? 0) : vs.baseline;
        const v1 = vs.map(p.y);
        const lo = Math.min(v0, v1);
        const len = Math.abs(v1 - v0);
        const negative = (p.raw ?? 0) < 0;
        const rect = horizontal
          ? { x: lo, y: centre - slot.width / 2, width: len, height: slot.width }
          : { x: centre - slot.width / 2, y: lo, width: slot.width, height: len };
        const pointStyle = ctx.seriesStyle(s, p);
        // Invert if negative (CO-04): negative bars take the inverted fill with a series-colour outline.
        const inverted = (opts.invertIfNegative ?? false) && negative && pointStyle.fill === undefined;
        // "Don't rely on colour alone" with vary colours: one pattern per point, like the colours (IA-15).
        const distinctVary = varyColors && palette && distinctOn(ctx.spec) && s.spec?.style?.fill === undefined && ctx.spec.style?.series?.fill === undefined;
        const fill = inverted
          ? (opts.invertColor ?? ctx.theme.colors.background)
          : distinctVary
            ? ctx.paints.paint(distinctFill(palette[p.index % palette.length] as string, p.index, ctx.theme.colors.background))
            : varyColors && pointStyle.fill === undefined && palette
              ? (palette[p.index % palette.length] as string)
              : seriesFill(ctx, s, p);
        const pStroke = inverted
          ? { paint: ctx.seriesColor(s), width: 1 }
          : pointStyle.stroke && pointStyle.stroke !== st.stroke
            ? ctx.paints.stroke(pointStyle.stroke, { color: ctx.seriesColor(s), width: 1 })
            : stroke;
        const id = ctx.ids.id('series', s.key, 'point', p.index);
        // Picture fills stack from the bar's base, N value units per picture (CO-06).
        if (ctx.paints.isDeferred(fill)) ctx.paints.placeBar(id, { horizontal, base: v0, unitPx: Math.abs(vs.map(1) - vs.map(0)) });
        const datum = ctx.datum(s, p);
        const aria = { label: ctx.pointLabel(s, p), focusable: true };
        const end = horizontal ? (v1 >= v0 ? 'right' : 'left') : v1 <= v0 ? 'top' : 'bottom';
        if (depth > 0) {
          const dx = depth;
          const dy = -depth * 0.6;
          const top: [number, number][] = [
            [rect.x, rect.y],
            [rect.x + dx, rect.y + dy],
            [rect.x + rect.width + dx, rect.y + dy],
            [rect.x + rect.width, rect.y],
          ];
          const side: [number, number][] = [
            [rect.x + rect.width, rect.y],
            [rect.x + rect.width + dx, rect.y + dy],
            [rect.x + rect.width + dx, rect.y + rect.height + dy],
            [rect.x + rect.width, rect.y + rect.height],
          ];
          const topFill = shade(fill, 0.4);
          const sideFill = shade(fill, -0.6);
          children.push({ kind: 'path', id: `${id}-top`, role: 'series-mark', d: polygonPath(top), ...(topFill ? { fill: topFill } : {}), aria: { hidden: true } });
          children.push({ kind: 'path', id: `${id}-side`, role: 'series-mark', d: polygonPath(side), ...(sideFill ? { fill: sideFill } : {}), aria: { hidden: true } });
        }
        const r = depth > 0 ? 0 : radius;
        const shadow = ctx.paints.effect(pointStyle, ctx.seriesColor(s));
        const common = {
          id,
          role: 'series-mark',
          ...(fill !== undefined ? { fill } : {}),
          ...(pStroke ? { stroke: pStroke } : {}),
          ...(pointStyle.opacity !== undefined ? { opacity: pointStyle.opacity } : {}),
          ...(shadow ? { shadow } : {}),
          datum,
          aria,
        };
        if (r > 0 && len > 0) children.push({ kind: 'path', d: roundedBarPath(rect.x, rect.y, rect.width, rect.height, r, end), ...common });
        else children.push({ kind: 'rect', x: round(rect.x), y: round(rect.y), width: round(rect.width), height: round(rect.height), ...common });
        ctx.addLabel({
          series: s,
          point: p,
          x: horizontal ? (v1 >= v0 ? rect.x + rect.width : rect.x) : centre,
          y: horizontal ? centre : v1 <= v0 ? rect.y : rect.y + rect.height,
          bar: { ...rect, horizontal, negative },
          defaultPosition: stacked ? 'center' : 'outsideEnd',
        });
        // Series-line anchor: top edge (value end) at both sides of the bar.
        if (horizontal) linePts.push([v1, rect.y, v1, rect.y + rect.height]);
        else linePts.push([rect.x, v1, rect.x + rect.width, v1]);
      }
      seriesLinePts.set(s.key, linePts);
      out.push({ kind: 'group', id: ctx.ids.id('series', s.key), role: 'series', children, aria: { label: s.label } });
    });
  }

  // Series lines (stacked): connect the value ends of each segment between adjacent categories.
  const sl = ctx.spec.lines?.seriesLines;
  if (sl?.visible && series.some((s) => s.stacked)) {
    const stroke = ctx.paints.stroke(sl.style, { color: ctx.theme.colors.textMuted, width: 1 });
    for (const s of series) {
      const pts = seriesLinePts.get(s.key) ?? [];
      for (let i = 0; stroke && i + 1 < pts.length; i++) {
        const a = pts[i] as [number, number, number, number];
        const b = pts[i + 1] as [number, number, number, number];
        out.push({
          kind: 'line',
          id: ctx.ids.id('seriesline', s.key, i),
          role: 'series-line-connector',
          x1: round(a[2]),
          y1: round(a[3]),
          x2: round(b[0]),
          y2: round(b[1]),
          stroke,
          aria: { hidden: true },
        });
      }
    }
  }
  return out;
}

const fieldRequirements: ChartTypePlugin['fieldRequirements'] = [
  { channel: 'x', required: true, types: ['string', 'date', 'number', 'boolean'], description: 'Categories (e.g. team, week)' },
  { channel: 'y', required: true, types: ['number'], multiple: true, description: 'One or more measures' },
  { channel: 'series', required: false, types: ['string', 'number', 'boolean'], description: 'Split into series' },
];

const supportedOptions = [
  'variant',
  'options.bar.gapWidth',
  'options.bar.overlap',
  'options.bar.depth',
  'options.bar.varyColors',
  'options.bar.invertIfNegative',
  'options.bar.invertColor',
  'dataLabels',
  'dataTable',
  'trendlines',
  'errorBars',
  'lines.seriesLines',
  'referenceLines',
  'annotations',
  'switchRowColumn',
  'sort',
] as const;

/** Vertical column chart plugin. */
export const columnPlugin: ChartTypePlugin = {
  id: 'column',
  label: 'Column',
  description: 'Vertical bars: clustered, stacked or 100 % stacked.',
  coordinates: 'cartesian',
  stackable: true,
  zOrder: 20,
  fieldRequirements,
  supportedOptions,
  buildMarks: (ctx, series) => buildBars(ctx, series, false),
};

/** Horizontal bar chart plugin. */
export const barPlugin: ChartTypePlugin = {
  id: 'bar',
  label: 'Bar',
  description: 'Horizontal bars: clustered, stacked or 100 % stacked. First category at the bottom (Excel).',
  coordinates: 'cartesian',
  stackable: true,
  zOrder: 20,
  categoryDirection: () => 'vertical',
  fieldRequirements,
  supportedOptions,
  buildMarks: (ctx, series) => buildBars(ctx, series, true),
};
