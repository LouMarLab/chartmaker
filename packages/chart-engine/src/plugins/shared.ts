/**
 * Helpers shared by the core plugins: series stroke/fill resolution, markers and invisible hit points
 * (so every point is hoverable and keyboard-navigable even without visible markers).
 *
 * @packageDocumentation
 */
import type { CurveType, MarkerShape, SceneNode, ScenePaint, SceneStroke } from '@chartmaker/contracts';
import type { BoundPoint, BoundSeries } from '../data/bind.js';
import { markerShape } from '../geometry/curves.js';
import type { Pt } from '../geometry/curves.js';
import { markerMark, round } from '../scene/marks.js';
import type { ChartContext, LegendSwatch } from './types.js';

/** Resolved line stroke of a series. */
export function seriesStroke(ctx: ChartContext, s: BoundSeries, width?: number): SceneStroke | undefined {
  const st = ctx.seriesStyle(s);
  return ctx.paints.stroke(st.stroke, {
    color: ctx.seriesColor(s),
    width: width ?? ctx.theme.marks.lineWidth,
    cap: 'round',
    join: 'round',
  });
}

/** Resolved fill of a series or point. */
export function seriesFill(ctx: ChartContext, s: BoundSeries, p?: BoundPoint, fallback?: string): ScenePaint | undefined {
  const st = ctx.seriesStyle(s, p);
  return st.fill !== undefined ? ctx.paints.paint(st.fill) : (fallback ?? ctx.seriesColor(s));
}

/** Curve of a series (series override → chart option → linear). */
export function seriesCurve(s: BoundSeries, chartCurve: CurveType | undefined): CurveType {
  return s.spec?.curve ?? chartCurve ?? 'linear';
}

/** Pixel points of a series honouring empty-cell handling (`connect` drops missing points). */
export function seriesPixels(ctx: ChartContext, s: BoundSeries): Pt[] {
  const pts: Pt[] = s.points.map((p) => (p.y === null ? null : ctx.position(s, p.x, p.y)));
  return ctx.bound.emptyCells === 'connect' ? pts.filter((p) => p !== null) : pts;
}

/** Marker style of a series point. */
export function markerStyle(ctx: ChartContext, s: BoundSeries, p?: BoundPoint): { shape: MarkerShape; size: number; fill: ScenePaint | undefined; stroke: SceneStroke | undefined } {
  const st = ctx.seriesStyle(s, p);
  const m = st.marker ?? {};
  const shape = markerShape(m.shape ?? 'circle', s.index);
  const color = ctx.seriesColor(s);
  return {
    shape,
    size: m.size ?? ctx.theme.marks.markerSize,
    fill: m.fill !== undefined ? ctx.paints.paint(m.fill) : color,
    stroke: ctx.paints.stroke(m.stroke, { color: ctx.theme.colors.background, width: 1.5 }),
  };
}

/**
 * Point marks: visible markers when `visible`, otherwise zero-radius hit points that carry the datum for
 * hit-testing, tooltips and keyboard navigation (renderers skip them).
 */
export function pointMarks(ctx: ChartContext, s: BoundSeries, visible: boolean): SceneNode[] {
  const out: SceneNode[] = [];
  for (const p of s.points) {
    if (p.y === null) continue;
    const [x, y] = ctx.position(s, p.x, p.y);
    const id = ctx.ids.id('series', s.key, 'point', p.index);
    const datum = ctx.datum(s, p);
    const aria = { label: ctx.pointLabel(s, p), focusable: true };
    const m = markerStyle(ctx, s, p);
    const pointVisible = visible && m.shape !== 'none' && ctx.seriesStyle(s, p).marker?.shape !== 'none';
    if (pointVisible) out.push(markerMark(id, 'marker', m.shape, x, y, m.size, m.fill, m.stroke, { datum, aria }));
    else out.push({ kind: 'circle', id, role: 'marker', cx: round(x), cy: round(y), r: 0, datum, aria });
  }
  return out;
}

/** Legend swatch for a line series. */
export function lineSwatch(ctx: ChartContext, s: BoundSeries, markers: boolean): LegendSwatch {
  const stroke = seriesStroke(ctx, s);
  if (!markers) return { kind: 'line', ...(stroke ? { stroke } : {}) };
  const m = markerStyle(ctx, s);
  return {
    kind: 'lineMarker',
    ...(stroke ? { stroke } : {}),
    marker: { shape: m.shape, size: m.size, ...(m.fill !== undefined ? { fill: m.fill } : {}), ...(m.stroke ? { stroke: m.stroke } : {}) },
  };
}
