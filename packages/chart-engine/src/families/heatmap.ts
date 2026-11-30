/**
 * Heatmaps (research D BX-34..36, CT-43, CO-60) and contours (CT-43..46, AL-24).
 *
 * * `heatmap` – x categories × series rows (one row per series, first series on top); sequential, diverging,
 *   banded (one colour per major unit, CO-60) or ordinal colours; optional cell labels; colour-ramp legend.
 * * `severityHeatmap` – heatmap with ordinal severity colours (check × entity, BX-36).
 * * `contour` – the same matrix as filled isobands and/or isolines (own marching-triangles implementation:
 *   each cell is split into four triangles around the cell-centre mean, which disambiguates saddles; the
 *   interpolant is piecewise linear so band polygons and isolines are exact for it).
 * * `calendarHeatmap` – daily values as ISO-week columns × Monday–Sunday rows, month separators; 53-week years.
 *
 * @packageDocumentation
 */
import { interpolateRgb, piecewise } from 'd3-interpolate';
import type { AxisId, ChartTheme, HeatmapOptions, SceneNode, ScenePaint } from '@chartmaker/contracts';
import type { BoundSeries } from '../data/bind.js';
import { cellKey } from '../data/table.js';
import { DAY_MS, WEEK_MS, startOfIsoWeek } from '../format/dates.js';
import { createFormatter } from '../format/number-format.js';
import { fmt } from '../geometry/curves.js';
import type { AxisScale, ScaleInput } from '../scales/axis-scale.js';
import { buildCategoryScale } from '../scales/axis-scale.js';
import { niceStep } from '../scales/nice.js';
import { round, textMark } from '../scene/marks.js';
import { verticalMetrics } from '../text/measure.js';
import type { ChartContext, ChartTypePlugin, LegendItem, ScaleContext } from '../plugins/types.js';
import { centeredText, inkOn, rectMark, textWidth } from './shared.js';

/** Default ordinal severity colours (0 ok … 3 error). */
export function defaultSeverityLevels(theme: ChartTheme): { value: number; color: string; label: string }[] {
  const dark = theme.mode === 'dark';
  return [
    { value: 0, color: dark ? '#2b2b2b' : '#eef0f2', label: 'OK' },
    { value: 1, color: dark ? '#2f5f9e' : '#9cc3ee', label: 'Info' },
    { value: 2, color: dark ? '#b27c12' : '#f2b84b', label: 'Warning' },
    { value: 3, color: theme.colors.negative, label: 'Error' },
  ];
}

/** A value → colour mapping with legend stops. */
export interface ColorMapping {
  color(value: number | string | null): string | undefined;
  /** Legend entries (value label + colour). */
  stops: { label: string; color: string }[];
  domain: [number, number];
}

/** Builds the colour mapping of a heatmap from its values and options. */
export function heatColorMapping(values: readonly (number | null)[], opts: HeatmapOptions, theme: ChartTheme, format: (v: number) => string, ordinalDefault = false): ColorMapping {
  const defined = values.filter((v): v is number => v !== null && Number.isFinite(v));
  const lo = opts.min ?? (defined.length ? Math.min(...defined) : 0);
  const hi = opts.max ?? (defined.length ? Math.max(...defined) : 1);
  const kind = opts.colorScale ?? (ordinalDefault ? 'ordinal' : lo < 0 && hi > 0 ? 'diverging' : 'sequential');
  if (kind === 'ordinal') {
    const levels = opts.ordinal ?? defaultSeverityLevels(theme);
    return {
      color: (v) => levels.find((l) => cellKey(l.value) === cellKey(v))?.color,
      stops: levels.map((l) => ({ label: l.label ?? cellKey(l.value), color: l.color })),
      domain: [lo, hi],
    };
  }
  const ramp = opts.colors ?? (kind === 'diverging' ? theme.palettes.diverging : theme.palettes.sequential);
  const interp = piecewise(interpolateRgb, ramp);
  if (kind === 'diverging') {
    const mid = opts.midpoint ?? 0;
    const span = Math.max(Math.abs(hi - mid), Math.abs(mid - lo)) || 1;
    const t = (v: number): number => Math.min(1, Math.max(0, 0.5 + (v - mid) / (2 * span)));
    return {
      color: (v) => (typeof v === 'number' && Number.isFinite(v) ? toHex(interp(t(v))) : undefined),
      stops: [mid - span, mid - span / 2, mid, mid + span / 2, mid + span].map((v) => ({ label: format(v), color: toHex(interp(t(v))) })),
      domain: [mid - span, mid + span],
    };
  }
  if (kind === 'bands') {
    const unit = opts.bandUnit ?? niceStep((hi - lo) / 6 || 1);
    const start = Math.floor(lo / unit + 1e-9) * unit;
    const n = Math.max(1, Math.ceil((hi - start) / unit - 1e-9));
    const bandColor = (i: number): string => toHex(interp(n === 1 ? 0.5 : i / (n - 1)));
    return {
      color: (v) => {
        if (typeof v !== 'number' || !Number.isFinite(v)) return undefined;
        return bandColor(Math.min(n - 1, Math.max(0, Math.floor((v - start) / unit))));
      },
      stops: Array.from({ length: n }, (_, i) => ({ label: `${format(start + i * unit)} to ${format(start + (i + 1) * unit)}`, color: bandColor(i) })),
      domain: [start, start + n * unit],
    };
  }
  const span = hi - lo || 1;
  const t = (v: number): number => Math.min(1, Math.max(0, (v - lo) / span));
  return {
    color: (v) => (typeof v === 'number' && Number.isFinite(v) ? toHex(interp(t(v))) : undefined),
    stops: [0, 0.25, 0.5, 0.75, 1].map((f) => ({ label: format(lo + f * span), color: toHex(interp(f)) })),
    domain: [lo, hi],
  };
}

function toHex(c: string): string {
  const m = /^rgb\((\d+), ?(\d+), ?(\d+)\)$/.exec(c);
  if (!m) return c;
  return `#${[m[1], m[2], m[3]].map((v) => Number(v).toString(16).padStart(2, '0')).join('')}`;
}

function heatOpts(ctx: { spec: ChartContext['spec'] }): HeatmapOptions {
  return ctx.spec.options?.heatmap ?? {};
}

/** Row scale: one band per visible series; first series at the top (heatmaps) or the bottom (contours). */
function rowScale(axis: AxisId, input: ScaleInput, ctx: ScaleContext, topFirst = true): AxisScale | undefined {
  if (axis !== 'y') return undefined;
  const rows = ctx.bound.series.filter((s) => !s.hidden);
  const reverse = topFirst ? !input.spec.reverse : input.spec.reverse === true;
  return buildCategoryScale({ ...input, spec: { ...input.spec, reverse } }, rows.map((s) => s.key), { labels: rows.map((s) => s.label) });
}

function mappingFor(ctx: ChartContext, ordinalDefault: boolean, defaultScale?: HeatmapOptions['colorScale']): ColorMapping {
  const values = ctx.allSeries.filter((s) => !s.hidden).flatMap((s) => s.points.map((p) => p.raw));
  const base = heatOpts(ctx);
  const o = defaultScale && !base.colorScale ? { ...base, colorScale: defaultScale } : base;
  const f = o.numberFormat ? createFormatter(o.numberFormat) : (v: number) => (ctx.allSeries[0] ? ctx.formatValue(ctx.allSeries[0], v) : String(v));
  return heatColorMapping(values, o, ctx.theme, f, ordinalDefault);
}

function rampLegend(ctx: ChartContext, ordinalDefault: boolean, defaultScale?: HeatmapOptions['colorScale']): LegendItem[] {
  return mappingFor(ctx, ordinalDefault, defaultScale).stops.map((s, i) => ({ key: `ramp:${i}`, label: s.label, swatch: { kind: 'rect' as const, fill: s.color } }));
}

function buildHeatmap(ctx: ChartContext, series: BoundSeries[], ordinalDefault: boolean): SceneNode[] {
  const o = heatOpts(ctx);
  const map = mappingFor(ctx, ordinalDefault);
  const xs = ctx.scales.x;
  const ys = ctx.scales.y;
  const gap = o.cellGap ?? 1;
  const showLabels = o.cellLabels ?? ctx.spec.dataLabels?.visible ?? false;
  const fmtV = o.numberFormat ? createFormatter(o.numberFormat) : undefined;
  const font = ctx.font('label');
  const out: SceneNode[] = [];
  series.forEach((s, si) => {
    const children: SceneNode[] = [];
    const cy = ys.map(si);
    const h = ys.step;
    for (const p of s.points) {
      const color = map.color(p.raw);
      if (color === undefined) continue;
      const cx = xs.map(p.x);
      const w = xs.step || ctx.plot.width / Math.max(1, s.points.length);
      const st = ctx.seriesStyle(s, p);
      const fill: ScenePaint = st.fill !== undefined ? (ctx.paints.paint(st.fill) ?? color) : color;
      const text = p.raw === null ? '' : fmtV ? fmtV(p.raw) : ctx.formatValue(s, p.raw);
      const level = o.ordinal?.find((l) => cellKey(l.value) === cellKey(p.raw))?.label;
      children.push(
        rectMark(ctx.ids.id('series', s.key, 'point', p.index), 'series-mark', cx - w / 2 + gap / 2, cy - h / 2 + gap / 2, w - gap, h - gap, {
          fill,
          ...(st.cornerRadius ? { rx: st.cornerRadius } : {}),
          datum: ctx.datum(s, p),
          aria: { label: `${s.label}, ${ctx.bound.categories[p.index]?.label ?? p.xKey}: ${level ?? text}`, focusable: true },
        }),
      );
      if (showLabels && text && textWidth(text, font) <= w - 4 && font.size + 2 <= h) {
        children.push(centeredText(ctx.ids.id('label', s.key, p.index), 'data-label', text, cx, cy, font, inkOn(fill, ctx.theme), 'middle', { aria: { hidden: true } }));
      }
    }
    out.push({ kind: 'group', id: ctx.ids.id('series', s.key), role: 'series', children, aria: { label: s.label } });
  });
  return out;
}

const matrixFields: ChartTypePlugin['fieldRequirements'] = [
  { channel: 'x', required: true, types: ['string', 'date', 'number'], description: 'Columns (e.g. ISO week)' },
  { channel: 'series', required: true, types: ['string', 'number'], description: 'Rows (e.g. team)' },
  { channel: 'y', required: true, types: ['number'], description: 'Cell value (ratio, gap or hours)' },
];

const heatOptions = ['options.heatmap.colorScale', 'options.heatmap.colors', 'options.heatmap.midpoint', 'options.heatmap.min', 'options.heatmap.max', 'options.heatmap.bandUnit', 'options.heatmap.ordinal', 'options.heatmap.cellLabels', 'options.heatmap.numberFormat', 'options.heatmap.cellGap'];

/** Heatmap plugin (team × week). */
export const heatmapPlugin: ChartTypePlugin = {
  id: 'heatmap',
  label: 'Heatmap',
  description: 'Matrix of colour-coded cells (e.g. team × week ratio, gap or hours).',
  coordinates: 'cartesian',
  fieldRequirements: matrixFields,
  supportedOptions: heatOptions,
  gallery: { group: 'Planning', ids: ['BX-34', 'CT-43', 'CO-60'] },
  defaultAxes: () => ({ y: { gridlines: { major: false } }, x: { line: { visible: false } } }),
  buildScale: rowScale,
  extent: () => ({}),
  legendItems: (ctx) => rampLegend(ctx, false),
  buildMarks: (ctx, series) => buildHeatmap(ctx, series, false),
};

/** Check-severity heatmap (ordinal colours). */
export const severityHeatmapPlugin: ChartTypePlugin = {
  ...heatmapPlugin,
  id: 'severityHeatmap',
  label: 'Severity heatmap',
  description: 'Check × entity matrix coloured by severity level.',
  fieldRequirements: [
    { channel: 'x', required: true, types: ['string', 'number'], description: 'Entity (e.g. team)' },
    { channel: 'series', required: true, types: ['string'], description: 'Check' },
    { channel: 'y', required: true, types: ['number', 'string'], description: 'Severity level' },
  ],
  gallery: { group: 'Checks', ids: ['BX-36'] },
  legendItems: (ctx) => rampLegend(ctx, true),
  buildMarks: (ctx, series) => buildHeatmap(ctx, series, true),
};

// ---------------------------------------------------------------------------------------------------------------
// Contours (marching triangles).

/** A point of the piecewise-linear surface: pixel position and value. */
type ZPoint = [number, number, number];

/** Clips a convex polygon (with values) to `z ≥ t` (keep = 'above') or `z < t` ('below'). */
function clipPolygon(poly: ZPoint[], t: number, keep: 'above' | 'below'): ZPoint[] {
  const inside = (p: ZPoint): boolean => (keep === 'above' ? p[2] >= t : p[2] < t);
  const out: ZPoint[] = [];
  for (let i = 0; i < poly.length; i++) {
    const a = poly[i] as ZPoint;
    const b = poly[(i + 1) % poly.length] as ZPoint;
    const ia = inside(a);
    const ib = inside(b);
    if (ia) out.push(a);
    if (ia !== ib) {
      const f = (t - a[2]) / (b[2] - a[2]);
      out.push([a[0] + f * (b[0] - a[0]), a[1] + f * (b[1] - a[1]), t]);
    }
  }
  return out;
}

/** The four triangles of a grid cell around its centre (value = mean of the corners). */
export function cellTriangles(p00: ZPoint, p10: ZPoint, p11: ZPoint, p01: ZPoint): ZPoint[][] {
  const c: ZPoint = [(p00[0] + p10[0] + p11[0] + p01[0]) / 4, (p00[1] + p10[1] + p11[1] + p01[1]) / 4, (p00[2] + p10[2] + p11[2] + p01[2]) / 4];
  return [
    [p00, p10, c],
    [p10, p11, c],
    [p11, p01, c],
    [p01, p00, c],
  ];
}

/** Polygons of band `[t0, t1)` within a triangle (empty when the band misses it). */
export function bandPolygon(tri: ZPoint[], t0: number, t1: number): ZPoint[] {
  return clipPolygon(clipPolygon(tri, t0, 'above'), t1, 'below');
}

/** Isoline segment of level `t` within a triangle, if it crosses. */
export function isoSegment(tri: ZPoint[], t: number): [[number, number], [number, number]] | undefined {
  const pts: [number, number][] = [];
  for (let i = 0; i < 3; i++) {
    const a = tri[i] as ZPoint;
    const b = tri[(i + 1) % 3] as ZPoint;
    if ((a[2] < t && b[2] >= t) || (b[2] < t && a[2] >= t)) {
      const f = (t - a[2]) / (b[2] - a[2]);
      pts.push([a[0] + f * (b[0] - a[0]), a[1] + f * (b[1] - a[1])]);
    }
  }
  return pts.length === 2 ? [pts[0] as [number, number], pts[1] as [number, number]] : undefined;
}

/** Shoelace area of a polygon. */
export function polyArea(poly: readonly (readonly [number, number] | ZPoint)[]): number {
  let a = 0;
  for (let i = 0; i < poly.length; i++) {
    const p = poly[i] as readonly number[];
    const q = poly[(i + 1) % poly.length] as readonly number[];
    a += (p[0] as number) * (q[1] as number) - (q[0] as number) * (p[1] as number);
  }
  return Math.abs(a) / 2;
}

/** Contour thresholds: explicit, by major unit, or ≈ 6 nice steps over [lo, hi]. */
export function contourThresholds(lo: number, hi: number, opts: { thresholds?: number[]; majorUnit?: number }): number[] {
  if (opts.thresholds?.length) return [...opts.thresholds].sort((a, b) => a - b);
  const step = opts.majorUnit ?? niceStep((hi - lo) / 6 || 1);
  const out: number[] = [];
  for (let t = Math.floor(lo / step + 1e-9) * step, i = 0; t <= hi + step * 1e-9 && i < 1000; i++, t = Math.round((t + step) / step) * step) out.push(Math.round(t * 1e9) / 1e9);
  return out;
}

function buildContour(ctx: ChartContext, series: BoundSeries[]): SceneNode[] {
  const o = ctx.spec.options?.contour ?? {};
  const xs = ctx.scales.x;
  const ys = ctx.scales.y;
  const rows = series;
  const out: SceneNode[] = [];
  if (rows.length < 2) return buildHeatmap(ctx, series, false);
  const grid: (ZPoint | null)[][] = rows.map((s, j) => s.points.map((p) => (p.raw === null ? null : [xs.map(p.x), ys.map(j), p.raw])));
  const values = grid.flat().filter((p): p is ZPoint => p !== null).map((p) => p[2]);
  const lo = Math.min(...values);
  const hi = Math.max(...values);
  const thresholds = contourThresholds(lo, hi, o);
  const bands: [number, number][] = [];
  const edges = [-Infinity, ...thresholds.filter((t) => t > lo && t < hi), Infinity];
  for (let i = 0; i + 1 < edges.length; i++) bands.push([edges[i] as number, edges[i + 1] as number]);
  const ho = heatOpts(ctx);
  const map = heatColorMapping(values, { ...ho, colorScale: ho.colorScale ?? 'sequential' }, ctx.theme, (v) => String(v));
  const bandColor = (b: [number, number]): string => map.color(Number.isFinite(b[0]) ? (Number.isFinite(b[1]) ? (b[0] + b[1]) / 2 : b[0]) : b[1]) ?? ctx.theme.colors.neutral;
  const tris: ZPoint[][] = [];
  for (let j = 0; j + 1 < grid.length; j++) {
    const r0 = grid[j] as (ZPoint | null)[];
    const r1 = grid[j + 1] as (ZPoint | null)[];
    for (let i = 0; i + 1 < r0.length; i++) {
      const a = r0[i];
      const b = r0[i + 1];
      const c = r1[i + 1];
      const d = r1[i];
      if (a && b && c && d) tris.push(...cellTriangles(a, b, c, d));
    }
  }
  if (o.filled ?? true) {
    bands.forEach((b, bi) => {
      let d = '';
      for (const tri of tris) {
        const poly = bandPolygon(tri, b[0], b[1]);
        if (poly.length >= 3 && polyArea(poly) > 1e-6) d += `M${poly.map((p) => `${fmt(p[0])},${fmt(p[1])}`).join('L')}Z`;
      }
      if (!d) return;
      const color = bandColor(b);
      out.push({ kind: 'path', id: ctx.ids.id('contour', 'band', bi), role: 'band', d, fill: color, stroke: { paint: color, width: 0.5, join: 'round' }, aria: { label: `${Number.isFinite(b[0]) ? b[0] : '…'} to ${Number.isFinite(b[1]) ? b[1] : '…'}` } });
    });
  }
  if (o.lines ?? true) {
    const stroke = { paint: (o.filled ?? true) ? ctx.theme.colors.background : ctx.theme.colors.text, width: 1, opacity: (o.filled ?? true) ? 0.8 : 1 };
    thresholds.forEach((t, ti) => {
      let d = '';
      for (const tri of tris) {
        const seg = isoSegment(tri, t);
        if (seg) d += `M${fmt(seg[0][0])},${fmt(seg[0][1])}L${fmt(seg[1][0])},${fmt(seg[1][1])}`;
      }
      if (d) out.push({ kind: 'path', id: ctx.ids.id('contour', 'line', ti), role: 'series-line', d, stroke, aria: { hidden: true } });
    });
  }
  // Hit points carry the data for tooltips and keyboard navigation.
  rows.forEach((s, j) => {
    for (const p of s.points) {
      if (p.raw === null) continue;
      out.push({ kind: 'circle', id: ctx.ids.id('series', s.key, 'point', p.index), role: 'marker', cx: round(xs.map(p.x)), cy: round(ys.map(j)), r: 0, datum: ctx.datum(s, p), aria: { label: ctx.pointLabel(s, p), focusable: true } });
    }
  });
  return out;
}

/** Contour plugin (surface top view). */
export const contourPlugin: ChartTypePlugin = {
  id: 'contour',
  label: 'Contour',
  description: 'Surface delivered as filled isobands and isolines (wireframe when unfilled).',
  coordinates: 'cartesian',
  fieldRequirements: [
    { channel: 'x', required: true, types: ['number', 'string'], description: 'Grid columns' },
    { channel: 'series', required: true, types: ['number', 'string'], description: 'Grid rows' },
    { channel: 'y', required: true, types: ['number'], description: 'Surface value' },
  ],
  supportedOptions: ['options.contour.thresholds', 'options.contour.majorUnit', 'options.contour.filled', 'options.contour.lines', 'options.heatmap.colors'],
  gallery: { group: 'Excel parity', ids: ['CT-43', 'CT-44', 'CT-45', 'CT-46', 'AL-24'] },
  defaultAxes: () => ({ x: { categoryPosition: 'onTicks' }, y: { gridlines: { major: false }, categoryPosition: 'onTicks' } }),
  buildScale: (axis, input, ctx) => rowScale(axis, input, ctx, false),
  extent: () => ({}),
  legendItems: (ctx) => {
    if (ctx.spec.options?.contour?.filled === false) return [];
    const values = ctx.allSeries.flatMap((s) => s.points.map((p) => p.raw)).filter((v): v is number => v !== null);
    if (!values.length) return [];
    const lo = Math.min(...values);
    const hi = Math.max(...values);
    const th = contourThresholds(lo, hi, ctx.spec.options?.contour ?? {}).filter((t) => t > lo && t < hi);
    const edges = [lo, ...th, hi];
    const map = heatColorMapping(values, { ...heatOpts(ctx), colorScale: heatOpts(ctx).colorScale ?? 'sequential' }, ctx.theme, String);
    const f = ctx.allSeries[0] ? (v: number) => ctx.formatValue(ctx.allSeries[0] as BoundSeries, v) : String;
    return edges.slice(0, -1).map((e, i) => {
      const next = edges[i + 1] as number;
      return { key: `band:${i}`, label: `${f(e)} to ${f(next)}`, swatch: { kind: 'rect' as const, fill: map.color((e + next) / 2) ?? '#999' } };
    });
  },
  buildMarks: buildContour,
};

// ---------------------------------------------------------------------------------------------------------------
// Calendar heatmap.

/** Calendar layout: week columns from the Monday of the first date to the Monday of the last date. */
export function calendarWeeks(firstMs: number, lastMs: number): number {
  return Math.round((startOfIsoWeek(lastMs) - startOfIsoWeek(firstMs)) / WEEK_MS) + 1;
}

const DOW = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

function buildCalendar(ctx: ChartContext, series: BoundSeries[]): SceneNode[] {
  const s = series[0];
  if (!s) return [];
  const o = heatOpts(ctx);
  const pts = s.points.filter((p) => p.raw !== null && Number.isFinite(p.x));
  if (!pts.length) return [];
  const first = Math.min(...pts.map((p) => p.x));
  const last = Math.max(...pts.map((p) => p.x));
  const weeks = calendarWeeks(first, last);
  const font = ctx.font('tick');
  const vm = verticalMetrics(font);
  const left = Math.max(...DOW.map((d) => textWidth(d, font))) + 6;
  const top = vm.ascent + 6;
  const plot = ctx.plot;
  const cell = Math.max(2, Math.min((plot.width - left) / weeks, (plot.height - top) / 7));
  const x0 = plot.x + left;
  const y0 = plot.y + top;
  const gap = o.cellGap ?? 1;
  const map = mappingFor(ctx, false, 'sequential');
  const monday0 = startOfIsoWeek(first);
  const out: SceneNode[] = [];
  const axis: SceneNode[] = [];
  DOW.forEach((d, i) => {
    if (cell < vm.ascent && i % 2 === 1) return;
    axis.push(centeredText(ctx.ids.id('cal', 'dow', i), 'axis-label', d, x0 - 4, y0 + (i + 0.5) * cell, font, ctx.theme.colors.textMuted, 'end'));
  });
  const children: SceneNode[] = [];
  const pos = (ms: number): { col: number; row: number } => {
    const col = Math.floor((startOfIsoWeek(ms) - monday0) / WEEK_MS + 1e-9);
    const row = Math.round((ms - startOfIsoWeek(ms)) / DAY_MS);
    return { col, row };
  };
  for (const p of pts) {
    const { col, row } = pos(p.x);
    const color = map.color(p.raw);
    if (!color) continue;
    children.push(
      rectMark(ctx.ids.id('series', s.key, 'point', p.index), 'series-mark', x0 + col * cell + gap / 2, y0 + row * cell + gap / 2, cell - gap, cell - gap, {
        fill: color,
        rx: Math.min(2, cell / 6),
        datum: ctx.datum(s, p),
        aria: { label: ctx.pointLabel(s, p), focusable: true },
      }),
    );
  }
  // Month labels and separators (EL month boundaries: a stepped line between the last day of a month and the next).
  const sepStroke = { paint: ctx.theme.colors.text, width: 1, opacity: 0.6 };
  let d = '';
  const firstDate = new Date(first);
  let m = Date.UTC(firstDate.getUTCFullYear(), firstDate.getUTCMonth(), 1);
  for (let i = 0; i < 60 && m <= last; i++) {
    const start = Math.max(m, first);
    const { col, row } = pos(start);
    const labelCol = row === 0 ? col : col + 1;
    if (labelCol < weeks) {
      const date = new Date(m);
      axis.push(textMark(ctx.ids.id('cal', 'month', i), 'axis-label', MONTHS[date.getUTCMonth()] ?? '', x0 + labelCol * cell, plot.y + vm.ascent, font, ctx.theme.colors.textMuted, 'start'));
    }
    if (m > first && (o.monthSeparators ?? true)) {
      // Boundary: right edge of the column before for rows < row, left edge of col for rows ≥ row.
      const xa = x0 + col * cell;
      const xb = xa + cell;
      d += row === 0 ? `M${fmt(xa)},${fmt(y0)}L${fmt(xa)},${fmt(y0 + 7 * cell)}` : `M${fmt(xb)},${fmt(y0)}L${fmt(xb)},${fmt(y0 + row * cell)}L${fmt(xa)},${fmt(y0 + row * cell)}L${fmt(xa)},${fmt(y0 + 7 * cell)}`;
    }
    const nd = new Date(m);
    m = Date.UTC(nd.getUTCFullYear(), nd.getUTCMonth() + 1, 1);
  }
  out.push({ kind: 'group', id: ctx.ids.id('cal', 'axis'), role: 'axis', children: axis, aria: { hidden: true } });
  out.push({ kind: 'group', id: ctx.ids.id('series', s.key), role: 'series', children, aria: { label: s.label } });
  if (d) out.push({ kind: 'path', id: ctx.ids.id('cal', 'months'), role: 'gridline', d, stroke: sepStroke, aria: { hidden: true } });
  return out;
}

/** Calendar heatmap plugin. */
export const calendarHeatmapPlugin: ChartTypePlugin = {
  id: 'calendarHeatmap',
  label: 'Calendar heatmap',
  description: 'Daily values as ISO-week columns × Monday–Sunday rows, with month separators.',
  coordinates: 'none',
  fieldRequirements: [
    { channel: 'x', required: true, types: ['date'], description: 'Date (daily)' },
    { channel: 'y', required: true, types: ['number'], description: 'Value' },
  ],
  supportedOptions: [...heatOptions, 'options.heatmap.monthSeparators'],
  gallery: { group: 'Planning', ids: ['BX-35'] },
  defaultAxes: () => ({ x: { type: 'date', baseUnit: 'day' } }),
  legendItems: (ctx) => rampLegend(ctx, false, 'sequential'),
  buildMarks: buildCalendar,
};
