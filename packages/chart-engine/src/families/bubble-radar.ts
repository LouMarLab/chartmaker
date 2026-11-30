/**
 * Bubble (research D CT-38/39, AL-22) and radar (CT-40..42, AL-23, EL-55) charts.
 *
 * @packageDocumentation
 */
import type { BubbleOptions, RadarOptions, SceneNode } from '@chartmaker/contracts';
import type { BoundPoint, BoundSeries } from '../data/bind.js';
import { linePath, polygonPath } from '../geometry/curves.js';
import { markerStyle, seriesStroke } from '../plugins/shared.js';
import { markerMark, round, textMark } from '../scene/marks.js';
import { verticalMetrics } from '../text/measure.js';
import type { ChartContext, ChartTypePlugin } from '../plugins/types.js';
import { num, polar, simpleScale, textWidth } from './shared.js';

/**
 * Bubble diameter (AL-22): `dmax = scale% × 0.25 × min(plotW, plotH)`; area mode `d = dmax·√(|s|/max|s|)`,
 * width mode `d = dmax·|s|/max|s|`.
 */
export function bubbleDiameter(size: number, maxAbs: number, plotMin: number, opts: BubbleOptions = {}): number {
  if (!(maxAbs > 0) || !Number.isFinite(size)) return 0;
  const dmax = ((opts.scale ?? 100) / 100) * 0.25 * plotMin;
  const f = Math.abs(size) / maxAbs;
  return opts.sizeRepresents === 'width' ? dmax * f : dmax * Math.sqrt(f);
}

function buildBubbles(ctx: ChartContext, series: BoundSeries[]): SceneNode[] {
  const o = ctx.spec.options?.bubble ?? {};
  const sizeRef = ctx.spec.encodings.size;
  const sizeOf = (p: BoundPoint): number | null => (sizeRef ? num(p.extra[sizeRef]) : 1);
  let maxAbs = 0;
  for (const s of ctx.allSeries) for (const p of s.points) maxAbs = Math.max(maxAbs, Math.abs(sizeOf(p) ?? 0));
  const plotMin = Math.min(ctx.plot.width, ctx.plot.height);
  const out: SceneNode[] = [];
  for (const s of series) {
    const color = ctx.seriesColor(s);
    const items = s.points
      .filter((p) => p.y !== null && sizeOf(p) !== null)
      .map((p) => ({ p, size: sizeOf(p) as number }))
      .filter((it) => it.size > 0 || (o.showNegative && it.size < 0));
    if (o.largestFirst) items.sort((a, b) => Math.abs(b.size) - Math.abs(a.size) || a.p.index - b.p.index);
    const fill = o.shaded
      ? ctx.paints.paint({ type: 'radial', cx: 0.35, cy: 0.3, r: 0.75, stops: [{ offset: 0, color: '#ffffff', opacity: 0.85 }, { offset: 0.35, color }, { offset: 1, color }] })
      : undefined;
    const children: SceneNode[] = items.map(({ p, size }) => {
      const [x, y] = ctx.position(s, p.x, p.y as number);
      const d = bubbleDiameter(size, maxAbs, plotMin, o);
      const st = ctx.seriesStyle(s, p);
      const negative = size < 0;
      const pf = st.fill !== undefined ? ctx.paints.paint(st.fill) : (fill ?? color);
      ctx.addLabel({ series: s, point: p, x, y, defaultPosition: 'center' });
      return {
        kind: 'circle',
        id: ctx.ids.id('series', s.key, 'point', p.index),
        role: 'series-mark',
        cx: round(x),
        cy: round(y),
        r: round(d / 2),
        ...(negative ? { fill: ctx.theme.colors.background } : pf !== undefined ? { fill: pf } : {}),
        stroke: ctx.paints.stroke(st.stroke, { color: negative ? color : ctx.theme.colors.background, width: 1 }) ?? { paint: color, width: 1 },
        opacity: st.opacity ?? 0.85,
        datum: ctx.datum(s, p, { size }),
        aria: { label: `${ctx.pointLabel(s, p)}, size ${ctx.formatValue(s, size)}`, focusable: true },
      } satisfies SceneNode;
    });
    out.push({ kind: 'group', id: ctx.ids.id('series', s.key), role: 'series', children, aria: { label: s.label } });
  }
  return out;
}

/** Bubble chart plugin. */
export const bubblePlugin: ChartTypePlugin = {
  id: 'bubble',
  label: 'Bubble',
  description: 'XY scatter with a third measure as bubble size (area or width), negative bubbles optional.',
  coordinates: 'cartesian',
  continuousX: true,
  zOrder: 40,
  fieldRequirements: [
    { channel: 'x', required: true, types: ['number', 'date'], description: 'Numeric x' },
    { channel: 'y', required: true, types: ['number'], multiple: true, description: 'Numeric y' },
    { channel: 'size', required: true, types: ['number'], description: 'Bubble size' },
    { channel: 'series', required: false, types: ['string', 'number', 'boolean'], description: 'Split into series' },
  ],
  supportedOptions: ['options.bubble.scale', 'options.bubble.sizeRepresents', 'options.bubble.showNegative', 'options.bubble.largestFirst', 'options.bubble.shaded', 'dataLabels', 'trendlines', 'errorBars', 'referenceLines', 'annotations'],
  gallery: { group: 'Excel parity', ids: ['CT-38', 'CT-39', 'AL-22', 'EL-65'] },
  defaultAxes: () => ({ x: { type: 'linear' } }),
  legendSwatch: (ctx, s) => ({ kind: 'marker', marker: { shape: 'circle', size: 10, fill: ctx.seriesColor(s) } }),
  buildMarks: buildBubbles,
};

/** Radar geometry: spoke angle of category k of K (AL-23), radians clockwise from 12 o'clock. */
export function spokeAngle(k: number, count: number): number {
  return (2 * Math.PI * k) / Math.max(1, count);
}

function buildRadar(ctx: ChartContext, series: BoundSeries[]): SceneNode[] {
  const o: RadarOptions = ctx.spec.options?.radar ?? {};
  const style = o.style ?? 'lines';
  const cats = ctx.bound.categories;
  const K = cats.length;
  const out: SceneNode[] = [];
  if (K === 0) return out;
  const font = ctx.font('tick');
  const vm = verticalMetrics(font);
  const labelW = Math.max(0, ...cats.map((c) => textWidth(c.label, font)));
  const plot = ctx.plot;
  const R = Math.max(10, Math.min(plot.width / 2 - labelW - 8, plot.height / 2 - vm.ascent - 10));
  const cx = plot.x + plot.width / 2;
  const cy = plot.y + plot.height / 2;
  let lo = Infinity;
  let hi = -Infinity;
  for (const s of ctx.allSeries) for (const p of s.points) if (p.y !== null) [lo, hi] = [Math.min(lo, p.y), Math.max(hi, p.y)];
  if (!Number.isFinite(lo)) [lo, hi] = [0, 1];
  const ax = ctx.spec.axes?.y;
  const sc = simpleScale(Math.min(0, lo), hi, 0, R, {
    ...(typeof ax?.min === 'number' ? { min: ax.min } : {}),
    ...(typeof ax?.max === 'number' ? { max: ax.max } : {}),
    targetTicks: Math.max(2, Math.min(6, Math.round(R / 30))),
  });
  const r = (v: number): number => Math.max(0, sc.map(v));
  // Gridlines (polygons or circles at major ticks) and spokes (EL-55).
  const grid: SceneNode[] = [];
  const gStroke = { paint: ctx.theme.colors.grid, width: ctx.theme.marks.gridWidth };
  const showGrid = ax?.gridlines?.major !== false;
  sc.ticks.forEach((t, i) => {
    if (!showGrid || r(t) <= 0) return;
    if (o.gridShape === 'circle') grid.push({ kind: 'circle', id: ctx.ids.id('radar', 'grid', i), role: 'gridline', cx: round(cx), cy: round(cy), r: round(r(t)), stroke: gStroke });
    else grid.push({ kind: 'polyline', id: ctx.ids.id('radar', 'grid', i), role: 'gridline', closed: true, points: cats.map((_, k) => polar(cx, cy, r(t), spokeAngle(k, K)).map(round) as [number, number]), stroke: gStroke });
  });
  cats.forEach((c, k) => {
    const [x2, y2] = polar(cx, cy, R, spokeAngle(k, K));
    grid.push({ kind: 'line', id: ctx.ids.id('radar', 'spoke', k), role: 'axis-line', x1: round(cx), y1: round(cy), x2: round(x2), y2: round(y2), stroke: { paint: ctx.theme.colors.axis, width: ctx.theme.marks.axisWidth } });
    const [lx, ly] = polar(cx, cy, R + 8, spokeAngle(k, K));
    const sin = Math.sin(spokeAngle(k, K));
    const anchor = Math.abs(sin) < 0.2 ? 'middle' : sin > 0 ? 'start' : 'end';
    const cos = Math.cos(spokeAngle(k, K));
    const baseline = cos > 0.2 ? ly : cos < -0.2 ? ly + vm.ascent : ly + vm.capHeight / 2;
    grid.push(textMark(ctx.ids.id('radar', 'label', k), 'axis-label', c.label, lx, baseline, font, ctx.theme.colors.textMuted, anchor));
  });
  if (ax?.labels?.visible !== false) {
    sc.ticks.forEach((t, i) => {
      if (r(t) <= 0 && t !== 0) return;
      grid.push(textMark(ctx.ids.id('radar', 'tick', i), 'axis-label', ctx.formatValue(series[0] ?? (ctx.allSeries[0] as BoundSeries), t), cx + 3, cy - r(t) + vm.capHeight + 3, font, ctx.theme.colors.textMuted, 'start'));
    });
  }
  out.push({ kind: 'group', id: ctx.ids.id('radar', 'axes'), role: 'axis', children: grid, aria: { hidden: true } });
  for (const s of series) {
    const pts: ([number, number] | null)[] = s.points.map((p, k) => (p.y === null ? null : polar(cx, cy, r(p.y), spokeAngle(k, K))));
    const children: SceneNode[] = [];
    const stroke = seriesStroke(ctx, s);
    const closed = pts.every((p) => p !== null);
    if (style === 'filled') {
      const poly = pts.map((p) => p ?? [cx, cy]) as [number, number][];
      const st = ctx.seriesStyle(s);
      children.push({ kind: 'path', id: ctx.ids.id('series', s.key, 'area'), role: 'series-area', d: polygonPath(poly), fill: st.fill !== undefined ? (ctx.paints.paint(st.fill) ?? ctx.seriesColor(s)) : ctx.seriesColor(s), opacity: st.opacity ?? o.fillOpacity ?? 0.35, aria: { hidden: true } });
    }
    if (stroke) {
      const d = closed ? polygonPath(pts as [number, number][]) : linePath(pts, 'linear');
      children.push({ kind: 'path', id: ctx.ids.id('series', s.key, 'line'), role: 'series-line', d, stroke, aria: { hidden: true } });
    }
    // Hit points (and visible markers for the markers style).
    const markers = style === 'markers' || s.spec?.markers === true;
    const m = markerStyle(ctx, s);
    s.points.forEach((p, k) => {
      const pt = pts[k];
      if (!pt || p.y === null) return;
      ctx.addLabel({ series: s, point: p, x: pt[0], y: pt[1], defaultPosition: 'above' });
      const id = ctx.ids.id('series', s.key, 'point', p.index);
      const extra = { datum: ctx.datum(s, p), aria: { label: ctx.pointLabel(s, p), focusable: true } };
      if (markers && m.shape !== 'none') children.push(markerMark(id, 'marker', m.shape, pt[0], pt[1], m.size, m.fill, m.stroke, extra));
      else children.push({ kind: 'circle', id, role: 'marker', cx: round(pt[0]), cy: round(pt[1]), r: 0, ...extra });
    });
    out.push({ kind: 'group', id: ctx.ids.id('series', s.key), role: 'series', children, aria: { label: s.label } });
  }
  return out;
}

/** Radar chart plugin. */
export const radarPlugin: ChartTypePlugin = {
  id: 'radar',
  label: 'Radar',
  description: 'Values on spokes (first category at 12 o’clock, clockwise): lines, markers or filled.',
  coordinates: 'none',
  fieldRequirements: [
    { channel: 'x', required: true, types: ['string', 'number'], description: 'Spokes (categories)' },
    { channel: 'y', required: true, types: ['number'], multiple: true, description: 'Values' },
    { channel: 'series', required: false, types: ['string', 'number'], description: 'One polygon per series' },
  ],
  supportedOptions: ['options.radar.style', 'options.radar.fillOpacity', 'options.radar.gridShape', 'axes.y.min', 'axes.y.max', 'axes.y.gridlines', 'series.markers', 'dataLabels'],
  gallery: { group: 'Excel parity', ids: ['CT-40', 'CT-41', 'CT-42', 'AL-23', 'EL-55'] },
  legendSwatch: (ctx, s) => {
    const style = ctx.spec.options?.radar?.style ?? 'lines';
    if (style === 'filled') return { kind: 'rect', fill: ctx.seriesColor(s) };
    const stroke = seriesStroke(ctx, s);
    if (style === 'markers') {
      const m = markerStyle(ctx, s);
      return { kind: 'lineMarker', ...(stroke ? { stroke } : {}), marker: { shape: m.shape, size: m.size, ...(m.fill !== undefined ? { fill: m.fill } : {}) } };
    }
    return { kind: 'line', ...(stroke ? { stroke } : {}) };
  },
  buildMarks: buildRadar,
};
