/**
 * Geometric hit-testing over a Scene (used for Canvas, and for SVG too so both behave identically). Marks with a
 * datum (points, bars, bands, legend entries) are indexed with their geometry and absolute transform.
 *
 * @packageDocumentation
 */
import type { DatumRef, MarkAria, Scene, SceneNode } from '@chartmaker/contracts';
import { flattenPath, parsePath } from '../geometry/path.js';

/** An indexed, hittable mark. */
export interface HitMark {
  id: string;
  role: string;
  datum: DatumRef;
  aria?: MarkAria;
  /** Paint order (higher = on top). */
  order: number;
  /** Bounding box in chart coordinates. */
  bounds: { x: number; y: number; width: number; height: number };
  /** Representative point (marker centre, bar value end centre). */
  anchor: [number, number];
  contains(x: number, y: number, tolerance: number): boolean;
  /** Distance from (x, y) to the mark (0 inside). */
  distance(x: number, y: number): number;
}

/** Hit index. */
export interface HitIndex {
  marks: HitMark[];
  /** Topmost mark at (x, y); point-like marks within `tolerance` px also hit. */
  hit(x: number, y: number, tolerance?: number): HitMark | undefined;
  /** Nearest mark by distance within `maxDistance`. */
  nearest(x: number, y: number, maxDistance?: number, filter?: (m: HitMark) => boolean): HitMark | undefined;
  /** Marks whose anchor x (or y for vertical scans) is closest to `x`. All series at that position. */
  atX(x: number, filter?: (m: HitMark) => boolean): HitMark[];
}

type Matrix = [number, number, number, number, number, number];
const IDENTITY: Matrix = [1, 0, 0, 1, 0, 0];

function multiply(m: Matrix, n: Matrix): Matrix {
  return [
    m[0] * n[0] + m[2] * n[1],
    m[1] * n[0] + m[3] * n[1],
    m[0] * n[2] + m[2] * n[3],
    m[1] * n[2] + m[3] * n[3],
    m[0] * n[4] + m[2] * n[5] + m[4],
    m[1] * n[4] + m[3] * n[5] + m[5],
  ];
}

function apply(m: Matrix, x: number, y: number): [number, number] {
  return [m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]];
}

function segDist(px: number, py: number, ax: number, ay: number, bx: number, by: number): number {
  const dx = bx - ax;
  const dy = by - ay;
  const len = dx * dx + dy * dy;
  const t = len === 0 ? 0 : Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / len));
  return Math.hypot(px - (ax + t * dx), py - (ay + t * dy));
}

function inPolygon(px: number, py: number, pts: readonly [number, number][]): boolean {
  let inside = false;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
    const [xi, yi] = pts[i] as [number, number];
    const [xj, yj] = pts[j] as [number, number];
    if (yi > py !== yj > py && px < ((xj - xi) * (py - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

function polyDist(px: number, py: number, pts: readonly [number, number][], closed: boolean): number {
  let d = Infinity;
  const n = pts.length;
  for (let i = 0; i < n - (closed ? 0 : 1); i++) {
    const a = pts[i] as [number, number];
    const b = pts[(i + 1) % n] as [number, number];
    d = Math.min(d, segDist(px, py, a[0], a[1], b[0], b[1]));
  }
  return n === 1 ? Math.hypot(px - (pts[0] as [number, number])[0], py - (pts[0] as [number, number])[1]) : d;
}

function bbox(pts: readonly [number, number][]): HitMark['bounds'] {
  const xs = pts.map((p) => p[0]);
  const ys = pts.map((p) => p[1]);
  const x = Math.min(...xs);
  const y = Math.min(...ys);
  return { x, y, width: Math.max(...xs) - x, height: Math.max(...ys) - y };
}

/** Builds the hit index of a scene. */
export function buildHitIndex(scene: Scene): HitIndex {
  const marks: HitMark[] = [];
  let order = 0;
  const visit = (n: SceneNode, m: Matrix): void => {
    order++;
    if (n.kind === 'group') {
      let mm = m;
      const t = n.transform;
      if (t?.translate) mm = multiply(mm, [1, 0, 0, 1, t.translate[0], t.translate[1]]);
      if (t?.rotate) {
        const r = (t.rotate * Math.PI) / 180;
        mm = multiply(mm, [Math.cos(r), Math.sin(r), -Math.sin(r), Math.cos(r), 0, 0]);
      }
      if (t?.scale !== undefined) mm = multiply(mm, [t.scale, 0, 0, t.scale, 0, 0]);
      if (t?.scaleY !== undefined) mm = multiply(mm, [1, 0, 0, t.scaleY, 0, 0]);
      n.children.forEach((c) => visit(c, mm));
      return;
    }
    if (!n.datum) return;
    const base = { id: n.id, role: n.role, datum: n.datum, ...(n.aria ? { aria: n.aria } : {}), order };
    let pts: [number, number][];
    let filled = true;
    let closed = true;
    let anchor: [number, number];
    switch (n.kind) {
      case 'rect':
        pts = [apply(m, n.x, n.y), apply(m, n.x + n.width, n.y), apply(m, n.x + n.width, n.y + n.height), apply(m, n.x, n.y + n.height)];
        anchor = apply(m, n.x + n.width / 2, n.y + n.height / 2);
        break;
      case 'circle': {
        const c = apply(m, n.cx, n.cy);
        const r = n.r;
        marks.push({
          ...base,
          bounds: { x: c[0] - r, y: c[1] - r, width: 2 * r, height: 2 * r },
          anchor: c,
          contains: (x, y, tol) => Math.hypot(x - c[0], y - c[1]) <= r + tol,
          distance: (x, y) => Math.max(0, Math.hypot(x - c[0], y - c[1]) - r),
        });
        return;
      }
      case 'line':
        pts = [apply(m, n.x1, n.y1), apply(m, n.x2, n.y2)];
        filled = false;
        closed = false;
        anchor = pts[0] as [number, number];
        break;
      case 'polyline':
        pts = n.points.map(([x, y]) => apply(m, x, y));
        filled = n.closed === true || n.fill !== undefined;
        closed = n.closed === true;
        anchor = pts[0] ?? [0, 0];
        break;
      case 'path': {
        const subs = flattenPath(parsePath(n.d), 8).map((s) => ({ ...s, points: s.points.map(([x, y]) => apply(m, x, y)) }));
        const all = subs.flatMap((s) => s.points);
        if (!all.length) return;
        const isFilled = n.fill !== undefined;
        const b = bbox(all);
        marks.push({
          ...base,
          bounds: b,
          anchor: [b.x + b.width / 2, b.y + b.height / 2],
          contains: (x, y, tol) => subs.some((s) => (isFilled && inPolygon(x, y, s.points)) || polyDist(x, y, s.points, s.closed) <= tol + (n.stroke?.width ?? 0) / 2),
          distance: (x, y) => Math.min(...subs.map((s) => (isFilled && inPolygon(x, y, s.points) ? 0 : polyDist(x, y, s.points, s.closed)))),
        });
        return;
      }
      case 'text': {
        const w = n.width;
        const h = n.font.size;
        const x0 = n.anchor === 'middle' ? n.x - w / 2 : n.anchor === 'end' ? n.x - w : n.x;
        pts = [apply(m, x0, n.y - h), apply(m, x0 + w, n.y - h), apply(m, x0 + w, n.y + h * 0.25), apply(m, x0, n.y + h * 0.25)];
        anchor = apply(m, x0 + w / 2, n.y - h / 2);
        break;
      }
      default:
        pts = [apply(m, n.x, n.y), apply(m, n.x + n.width, n.y), apply(m, n.x + n.width, n.y + n.height), apply(m, n.x, n.y + n.height)];
        anchor = apply(m, n.x + n.width / 2, n.y + n.height / 2);
    }
    const p = pts;
    marks.push({
      ...base,
      bounds: bbox(p),
      anchor,
      contains: (x, y, tol) => (filled && inPolygon(x, y, p)) || polyDist(x, y, p, closed) <= tol,
      distance: (x, y) => (filled && inPolygon(x, y, p) ? 0 : polyDist(x, y, p, closed)),
    });
  };
  visit(scene.root, IDENTITY);
  const byOrder = [...marks].sort((a, b) => b.order - a.order);
  return {
    marks,
    hit(x, y, tolerance = 3) {
      for (const mk of byOrder) {
        const pointLike = mk.bounds.width === 0 && mk.bounds.height === 0;
        if (mk.contains(x, y, pointLike ? Math.max(tolerance, 8) : tolerance)) return mk;
      }
      return undefined;
    },
    nearest(x, y, maxDistance = 24, filter) {
      let best: HitMark | undefined;
      let bd = maxDistance;
      for (const mk of byOrder) {
        if (filter && !filter(mk)) continue;
        const d = mk.distance(x, y);
        if (d < bd) {
          bd = d;
          best = mk;
        }
      }
      return best;
    },
    atX(x, filter) {
      let bd = Infinity;
      let bestX = NaN;
      for (const mk of marks) {
        if (filter && !filter(mk)) continue;
        const d = Math.abs(mk.anchor[0] - x);
        if (d < bd) {
          bd = d;
          bestX = mk.anchor[0];
        }
      }
      return marks.filter((mk) => (!filter || filter(mk)) && Math.abs(mk.anchor[0] - bestX) < 0.5);
    },
  };
}
