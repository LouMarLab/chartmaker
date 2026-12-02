/**
 * Geometry for line and shadow effects: parallel (offset) polylines for compound lines (FO-23), the band layout of
 * each compound type, outlines of any leaf mark as path data, and affine transforms of path data (perspective
 * shadows, FO-42). All pure and deterministic.
 *
 * @packageDocumentation
 */
import type { SceneNode } from '@chartmaker/contracts';
import { fmt } from './curves.js';
import { flattenPath, parsePath } from './path.js';
import type { PathCommand } from './path.js';

/** Compound line types that draw more than one line. */
export type CompoundKind = 'double' | 'thickThin' | 'thinThick' | 'triple';

/**
 * Lines of a compound type across the total width (OOXML `cmpd`), as `[offset, width]` fractions of the total
 * width: offset of the line's centre from the nominal centre line (positive = left of the drawing direction, i.e.
 * outside of a clockwise outline), and its width. Double: two equal lines with an equal gap; thick-thin: 1/2 thick,
 * 1/4 gap, 1/4 thin; triple: thin–thick–thin with thin lines and gaps of 1/6 and a 1/3 thick centre.
 */
export function compoundBands(kind: CompoundKind): [number, number][] {
  const band = (from: number, to: number): [number, number] => [0.5 - (from + to) / 2, to - from];
  switch (kind) {
    case 'double':
      return [band(0, 1 / 3), band(2 / 3, 1)];
    case 'thickThin':
      return [band(0, 1 / 2), band(3 / 4, 1)];
    case 'thinThick':
      return [band(0, 1 / 4), band(1 / 2, 1)];
    default:
      return [band(0, 1 / 6), band(1 / 3, 2 / 3), band(5 / 6, 1)];
  }
}

type P = [number, number];

function dedupe(points: readonly P[], closed: boolean): P[] {
  const out: P[] = [];
  for (const p of points) {
    const last = out[out.length - 1];
    if (!last || Math.hypot(p[0] - last[0], p[1] - last[1]) > 1e-6) out.push(p);
  }
  if (closed && out.length > 1) {
    const a = out[0] as P;
    const b = out[out.length - 1] as P;
    if (Math.hypot(a[0] - b[0], a[1] - b[1]) <= 1e-6) out.pop();
  }
  return out;
}

/** Signed area (shoelace; > 0 = clockwise in screen coordinates, y down). */
export function signedArea(points: readonly P[]): number {
  let a = 0;
  for (let i = 0; i < points.length; i++) {
    const p = points[i] as P;
    const q = points[(i + 1) % points.length] as P;
    a += p[0] * q[1] - q[0] * p[1];
  }
  return a / 2;
}

/**
 * Polyline offset by `d` px to the left of the drawing direction (screen coordinates), with miter joins clamped to
 * 4·|d| (beyond that the join is bevelled to the clamp). Closed outlines are oriented clockwise first, so a positive
 * `d` always moves outwards.
 */
export function offsetPolyline(points: readonly P[], closed: boolean, d: number): P[] {
  let pts = dedupe(points, closed);
  if (pts.length < 2 || d === 0) return pts.map((p) => [p[0], p[1]] as P);
  if (closed && signedArea(pts) < 0) pts = [...pts].reverse();
  const n = pts.length;
  const normal = (a: P, b: P): P => {
    const dx = b[0] - a[0];
    const dy = b[1] - a[1];
    const len = Math.hypot(dx, dy) || 1;
    // Left of the direction in y-down screen space for a clockwise outline points outwards.
    return [dy / len, -dx / len];
  };
  const out: P[] = [];
  for (let i = 0; i < n; i++) {
    const p = pts[i] as P;
    const prev = closed ? (pts[(i - 1 + n) % n] as P) : i > 0 ? (pts[i - 1] as P) : undefined;
    const next = closed ? (pts[(i + 1) % n] as P) : i < n - 1 ? (pts[i + 1] as P) : undefined;
    const n1 = prev ? normal(prev, p) : undefined;
    const n2 = next ? normal(p, next) : undefined;
    if (!n1 || !n2) {
      const nn = (n1 ?? n2) as P;
      out.push([p[0] + nn[0] * d, p[1] + nn[1] * d]);
      continue;
    }
    const mx = n1[0] + n2[0];
    const my = n1[1] + n2[1];
    const ml = Math.hypot(mx, my);
    if (ml < 1e-9) {
      out.push([p[0] + n1[0] * d, p[1] + n1[1] * d]);
      continue;
    }
    const ux = mx / ml;
    const uy = my / ml;
    const cos = ux * n1[0] + uy * n1[1];
    const len = Math.min(4 * Math.abs(d), Math.abs(d / Math.max(1e-9, cos))) * Math.sign(d);
    out.push([p[0] + ux * len, p[1] + uy * len]);
  }
  return out;
}

/** Outline of a leaf mark as path data (rects, rounded rects, circles, polylines, paths); `undefined` otherwise. */
export function outlinePath(n: SceneNode): string | undefined {
  switch (n.kind) {
    case 'rect': {
      const { x, y, width: w, height: h } = n;
      const r = Math.max(0, Math.min(n.rx ?? 0, Math.abs(w) / 2, Math.abs(h) / 2));
      if (!r) return `M${fmt(x)},${fmt(y)}L${fmt(x + w)},${fmt(y)}L${fmt(x + w)},${fmt(y + h)}L${fmt(x)},${fmt(y + h)}Z`;
      const a = (ex: number, ey: number): string => `A${fmt(r)},${fmt(r)} 0 0 1 ${fmt(ex)},${fmt(ey)}`;
      return `M${fmt(x + r)},${fmt(y)}L${fmt(x + w - r)},${fmt(y)}${a(x + w, y + r)}L${fmt(x + w)},${fmt(y + h - r)}${a(x + w - r, y + h)}L${fmt(x + r)},${fmt(y + h)}${a(x, y + h - r)}L${fmt(x)},${fmt(y + r)}${a(x + r, y)}Z`;
    }
    case 'circle': {
      const { cx, cy, r } = n;
      return `M${fmt(cx - r)},${fmt(cy)}A${fmt(r)},${fmt(r)} 0 1 1 ${fmt(cx + r)},${fmt(cy)}A${fmt(r)},${fmt(r)} 0 1 1 ${fmt(cx - r)},${fmt(cy)}Z`;
    }
    case 'polyline':
      return n.points.length ? n.points.map(([x, y], i) => `${i ? 'L' : 'M'}${fmt(x)},${fmt(y)}`).join('') + (n.closed ? 'Z' : '') : undefined;
    case 'path':
      return n.d || undefined;
    case 'line':
      return `M${fmt(n.x1)},${fmt(n.y1)}L${fmt(n.x2)},${fmt(n.y2)}`;
    default:
      return undefined;
  }
}

/** Flattened sub-paths of a mark's outline. */
export function outlinePolylines(n: SceneNode): { points: P[]; closed: boolean }[] {
  const d = outlinePath(n);
  return d ? flattenPath(parsePath(d), 8) : [];
}

/** Applies `f` to every point of path data (exact for affine maps: control points transform with the curve). */
export function mapPath(d: string, f: (x: number, y: number) => P): string {
  const out: string[] = [];
  const pt = (x: number, y: number): string => {
    const [a, b] = f(x, y);
    return `${fmt(a)},${fmt(b)}`;
  };
  for (const c of parsePath(d) as PathCommand[]) {
    if (c.type === 'M') out.push(`M${pt(c.x, c.y)}`);
    else if (c.type === 'L') out.push(`L${pt(c.x, c.y)}`);
    else if (c.type === 'C') out.push(`C${pt(c.x1, c.y1)} ${pt(c.x2, c.y2)} ${pt(c.x, c.y)}`);
    else if (c.type === 'Q') out.push(`Q${pt(c.x1, c.y1)} ${pt(c.x, c.y)}`);
    else out.push('Z');
  }
  return out.join('');
}
