/**
 * Shaded-gap band geometry (research D AL-80, BX-01..08).
 *
 * 1. Sort by x; split into **runs** where both A and B are defined (missing values break the band — no polygon
 *    ever spans a gap).
 * 2. Convert each series of a run to its piecewise-linear vertex list for its curve (step variants add riser
 *    vertices with duplicate x), then **merge** both onto the union x-grid, evaluating each series at every
 *    vertex x (left and right limits at risers). This supports mixed stepped/straight series.
 * 3. Walk the merged segments with d = A − B. When the sign flips, the exact crossing is at
 *    `t = d0 / (d0 − d1)` (linear interpolation); the current polygon is closed there and a new one of the
 *    opposite sign starts at the same point. Touching (d = 0) never creates a polygon by itself.
 *
 * Polygons are `A path forward + B path backward`, so their area equals ∫|A − B| dx over the run.
 * Works in any affine space; callers pass pixel coordinates so crossings match what is drawn even on log axes.
 *
 * @packageDocumentation
 */

/** Curves supported by the band (exact geometry only). */
export type BandCurve = 'linear' | 'step' | 'stepAfter' | 'stepBefore' | 'stepMiddle';

/** One band polygon. `sign` 1 → A above B (A > B), −1 → B above A. */
export interface BandPolygon {
  sign: 1 | -1;
  points: [number, number][];
  /** Index of the run (contiguous defined range) it belongs to. */
  run: number;
  xMin: number;
  xMax: number;
}

/** Result of {@link shadedGapBands}. */
export interface ShadedGapGeometry {
  polygons: BandPolygon[];
  /** Exact crossing points. */
  crossings: [number, number][];
  /** Index ranges [start, end] (inclusive, in sorted order) of the runs. */
  runs: [number, number][];
}

/** Piecewise-linear vertices of a series drawn with `curve` (risers have two vertices with equal x). */
export function curveVertices(xs: readonly number[], ys: readonly number[], curve: BandCurve = 'linear'): [number, number][] {
  const out: [number, number][] = [];
  const push = (x: number, y: number): void => {
    const last = out[out.length - 1];
    if (!last || last[0] !== x || last[1] !== y) out.push([x, y]);
  };
  const n = Math.min(xs.length, ys.length);
  for (let i = 0; i < n; i++) {
    const x = xs[i] as number;
    const y = ys[i] as number;
    push(x, y);
    if (i === n - 1 || curve === 'linear') continue;
    const xn = xs[i + 1] as number;
    const yn = ys[i + 1] as number;
    if (curve === 'stepBefore') push(x, yn);
    else if (curve === 'stepMiddle') {
      const xm = (x + xn) / 2;
      push(xm, y);
      push(xm, yn);
    } else push(xn, y); // step / stepAfter
  }
  return out;
}

/** Evaluates a vertex list at `x`: left and right limits (they differ only at risers). */
function evaluate(verts: readonly [number, number][], x: number, from: number): { left: number; right: number; next: number } {
  let i = from;
  while (i < verts.length && (verts[i] as [number, number])[0] < x) i++;
  if (i < verts.length && (verts[i] as [number, number])[0] === x) {
    let j = i;
    while (j + 1 < verts.length && (verts[j + 1] as [number, number])[0] === x) j++;
    return { left: (verts[i] as [number, number])[1], right: (verts[j] as [number, number])[1], next: i };
  }
  const p = verts[i - 1];
  const q = verts[i];
  if (!p || !q) return { left: NaN, right: NaN, next: i };
  const t = (x - p[0]) / (q[0] - p[0]);
  const y = p[1] + t * (q[1] - p[1]);
  return { left: y, right: y, next: Math.max(0, i - 1) };
}

/** Merges two vertex lists onto their union x-grid: `[x, a, b]` with riser duplicates. */
export function mergeVertices(av: readonly [number, number][], bv: readonly [number, number][]): [number, number, number][] {
  const xs = [...new Set([...av.map((p) => p[0]), ...bv.map((p) => p[0])])].sort((p, q) => p - q);
  const out: [number, number, number][] = [];
  let ia = 0;
  let ib = 0;
  for (const x of xs) {
    const a = evaluate(av, x, ia);
    const b = evaluate(bv, x, ib);
    ia = a.next;
    ib = b.next;
    if (Number.isNaN(a.left) || Number.isNaN(b.left)) continue;
    out.push([x, a.left, b.left]);
    if (a.left !== a.right || b.left !== b.right) out.push([x, a.right, b.right]);
  }
  return out;
}

function sgn(d: number): -1 | 0 | 1 {
  return d > 0 ? 1 : d < 0 ? -1 : 0;
}

/** Walks merged vertices of one run and returns its band polygons and crossings. */
export function bandPolygons(merged: readonly [number, number, number][], run = 0): { polygons: BandPolygon[]; crossings: [number, number][] } {
  const polygons: BandPolygon[] = [];
  const crossings: [number, number][] = [];
  if (merged.length < 2) return { polygons, crossings };
  const first = merged[0] as [number, number, number];
  let cur = { sign: sgn(first[1] - first[2]) as -1 | 0 | 1, a: [[first[0], first[1]]] as [number, number][], b: [[first[0], first[2]]] as [number, number][] };
  const emit = (): void => {
    if (cur.sign === 0 || cur.a.length < 2) return;
    const points = [...cur.a, ...[...cur.b].reverse()];
    const xsOf = points.map((p) => p[0]);
    polygons.push({ sign: cur.sign, points, run, xMin: Math.min(...xsOf), xMax: Math.max(...xsOf) });
  };
  for (let k = 0; k < merged.length - 1; k++) {
    const [x0, a0, b0] = merged[k] as [number, number, number];
    const [x1, a1, b1] = merged[k + 1] as [number, number, number];
    const d0 = a0 - b0;
    const d1 = a1 - b1;
    const s1 = sgn(d1);
    if (cur.sign !== 0 && s1 !== 0 && s1 !== cur.sign) {
      let c: [number, number];
      if (sgn(d0) === 0) c = [x0, a0];
      else {
        const t = d0 / (d0 - d1);
        c = [x0 + t * (x1 - x0), a0 + t * (a1 - a0)];
        cur.a.push(c);
        cur.b.push(c);
      }
      emit();
      crossings.push(c);
      cur = { sign: s1, a: [c], b: [c] };
    } else if (cur.sign === 0 && s1 !== 0) cur.sign = s1;
    cur.a.push([x1, a1]);
    cur.b.push([x1, b1]);
  }
  emit();
  return { polygons, crossings };
}

/** Options of {@link shadedGapBands}. */
export interface ShadedGapOptions {
  curveA?: BandCurve;
  curveB?: BandCurve;
}

/**
 * Computes the band polygons between series A and B sampled at `xs` (any order; sorted internally, stable).
 * `null`/non-finite values break the band.
 */
export function shadedGapBands(
  xs: readonly number[],
  a: readonly (number | null)[],
  b: readonly (number | null)[],
  opts: ShadedGapOptions = {},
): ShadedGapGeometry {
  const order = xs.map((_, i) => i).filter((i) => Number.isFinite(xs[i] as number));
  order.sort((p, q) => (xs[p] as number) - (xs[q] as number) || p - q);
  const ok = (i: number): boolean => {
    const av = a[i];
    const bv = b[i];
    return av !== null && av !== undefined && Number.isFinite(av) && bv !== null && bv !== undefined && Number.isFinite(bv);
  };
  const runs: [number, number][] = [];
  let start = -1;
  order.forEach((idx, k) => {
    if (ok(idx)) {
      if (start < 0) start = k;
    } else if (start >= 0) {
      runs.push([start, k - 1]);
      start = -1;
    }
  });
  if (start >= 0) runs.push([start, order.length - 1]);

  const polygons: BandPolygon[] = [];
  const crossings: [number, number][] = [];
  runs.forEach(([s, e], r) => {
    const idx = order.slice(s, e + 1);
    const rx = idx.map((i) => xs[i] as number);
    const av = curveVertices(rx, idx.map((i) => a[i] as number), opts.curveA);
    const bv = curveVertices(rx, idx.map((i) => b[i] as number), opts.curveB);
    const res = bandPolygons(mergeVertices(av, bv), r);
    polygons.push(...res.polygons);
    crossings.push(...res.crossings);
  });
  return { polygons, crossings, runs };
}

/** Shoelace area of a polygon (absolute). */
export function polygonArea(points: readonly [number, number][]): number {
  let s = 0;
  for (let i = 0; i < points.length; i++) {
    const [x0, y0] = points[i] as [number, number];
    const [x1, y1] = points[(i + 1) % points.length] as [number, number];
    s += x0 * y1 - x1 * y0;
  }
  return Math.abs(s) / 2;
}
