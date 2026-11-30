/**
 * Line/area path generation over d3-shape path generators (curves only), plus marker symbols.
 * Paths are emitted with 2 decimals so output is compact and deterministic.
 *
 * @packageDocumentation
 */
import {
  area as d3area,
  curveCardinal,
  curveLinear,
  curveMonotoneX,
  curveStep,
  curveStepAfter,
  curveStepBefore,
  line as d3line,
} from 'd3-shape';
import type { CurveFactory } from 'd3-shape';
import type { CurveType, MarkerShape } from '@chartmaker/contracts';

/** Maps a spec curve to a d3 curve factory. `smooth` = uniform Catmull-Rom (Excel "smoothed line", AL-10). */
export function curveFactory(curve: CurveType | undefined): CurveFactory {
  switch (curve) {
    case 'smooth':
      return curveCardinal.tension(0);
    case 'monotone':
      return curveMonotoneX;
    case 'step':
    case 'stepAfter':
      return curveStepAfter;
    case 'stepBefore':
      return curveStepBefore;
    case 'stepMiddle':
      return curveStep;
    default:
      return curveLinear;
  }
}

/** A pixel point; `null` marks a gap. */
export type Pt = [number, number] | null;

/** Splits points at nulls into contiguous runs. */
export function runs<T>(points: readonly (T | null)[]): T[][] {
  const out: T[][] = [];
  let cur: T[] = [];
  for (const p of points) {
    if (p === null) {
      if (cur.length) out.push(cur);
      cur = [];
    } else cur.push(p);
  }
  if (cur.length) out.push(cur);
  return out;
}

/** Path data of a line through `points` (gaps break the line). */
export function linePath(points: readonly Pt[], curve?: CurveType): string {
  const gen = d3line<Pt>()
    .defined((p) => p !== null)
    .x((p) => (p as [number, number])[0])
    .y((p) => (p as [number, number])[1])
    .curve(curveFactory(curve))
    .digits(2);
  return gen([...points]) ?? '';
}

/** Path data of an area between `top` and `base` point lists (same length; gaps break the area). */
export function areaPath(top: readonly Pt[], base: readonly Pt[], curve?: CurveType): string {
  const idx = top.map((_, i) => i);
  const gen = d3area<number>()
    .defined((i) => top[i] !== null && base[i] !== null)
    .x0((i) => (top[i] as [number, number])[0])
    .y0((i) => (base[i] as [number, number])[1])
    .x1((i) => (top[i] as [number, number])[0])
    .y1((i) => (top[i] as [number, number])[1])
    .curve(curveFactory(curve))
    .digits(2);
  return gen(idx) ?? '';
}

/** Path data of a closed polygon. */
export function polygonPath(points: readonly [number, number][]): string {
  if (points.length === 0) return '';
  return `${points.map(([x, y], i) => `${i ? 'L' : 'M'}${fmt(x)},${fmt(y)}`).join('')}Z`;
}

/** Formats a coordinate with at most 2 decimals (no trailing zeros, no "-0"). */
export function fmt(v: number): string {
  const r = Math.round(v * 100) / 100;
  return Object.is(r, -0) ? '0' : String(r);
}

/** Marker shapes cycled by `auto` (by series index). */
export const AUTO_MARKERS: MarkerShape[] = ['circle', 'square', 'diamond', 'triangle', 'x', 'star', 'plus', 'triangleDown'];

/** Resolves `auto` to a concrete shape. */
export function markerShape(shape: MarkerShape | undefined, seriesIndex: number): MarkerShape {
  if (shape === undefined || shape === 'auto') return AUTO_MARKERS[seriesIndex % AUTO_MARKERS.length] as MarkerShape;
  return shape;
}

/**
 * Path of a marker of diameter `size` centred at (cx, cy). Circles are drawn as `circle` marks by callers; this
 * returns a path for every other shape. `x`, `plus` and `dash` are open (stroke-only) shapes.
 */
export function symbolPath(shape: MarkerShape, cx: number, cy: number, size: number): string {
  const r = size / 2;
  const P = (pts: [number, number][]): string => polygonPath(pts.map(([x, y]) => [cx + x, cy + y]));
  switch (shape) {
    case 'square':
      return P([[-r, -r], [r, -r], [r, r], [-r, r]]);
    case 'diamond':
      return P([[0, -r * 1.2], [r * 1.2, 0], [0, r * 1.2], [-r * 1.2, 0]]);
    case 'triangle':
      return P([[0, -r * 1.15], [r * 1.15, r * 0.85], [-r * 1.15, r * 0.85]]);
    case 'triangleDown':
      return P([[0, r * 1.15], [r * 1.15, -r * 0.85], [-r * 1.15, -r * 0.85]]);
    case 'x':
      return `M${fmt(cx - r)},${fmt(cy - r)}L${fmt(cx + r)},${fmt(cy + r)}M${fmt(cx - r)},${fmt(cy + r)}L${fmt(cx + r)},${fmt(cy - r)}`;
    case 'plus':
      return `M${fmt(cx - r)},${fmt(cy)}L${fmt(cx + r)},${fmt(cy)}M${fmt(cx)},${fmt(cy - r)}L${fmt(cx)},${fmt(cy + r)}`;
    case 'dash':
      return P([[-r, -r / 4], [r, -r / 4], [r, r / 4], [-r, r / 4]]);
    case 'star': {
      const pts: [number, number][] = [];
      for (let i = 0; i < 10; i++) {
        const a = -Math.PI / 2 + (i * Math.PI) / 5;
        const rr = i % 2 ? r * 0.45 : r * 1.15;
        pts.push([Math.cos(a) * rr, Math.sin(a) * rr]);
      }
      return P(pts);
    }
    default:
      // circle as path (used where a single path is required, e.g. legend swatches in exports)
      return `M${fmt(cx - r)},${fmt(cy)}A${fmt(r)},${fmt(r)} 0 1,0 ${fmt(cx + r)},${fmt(cy)}A${fmt(r)},${fmt(r)} 0 1,0 ${fmt(cx - r)},${fmt(cy)}Z`;
  }
}

/** True for open marker shapes (stroke only). */
export function isOpenShape(shape: MarkerShape): boolean {
  return shape === 'x' || shape === 'plus';
}
