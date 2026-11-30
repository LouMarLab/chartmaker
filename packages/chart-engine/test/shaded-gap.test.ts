import { describe, expect, it } from 'vitest';
import fc from 'fast-check';
import type { BandCurve } from '../src/geometry/shaded-gap.js';
import { curveVertices, mergeVertices, polygonArea, shadedGapBands } from '../src/geometry/shaded-gap.js';

/** Piecewise-linear evaluation of a vertex list (right limit at risers). */
function evalAt(verts: [number, number][], x: number): number {
  let y = NaN;
  for (let i = 0; i < verts.length; i++) {
    const [vx, vy] = verts[i] as [number, number];
    if (vx === x) y = vy;
    const next = verts[i + 1];
    if (next && vx < x && x < next[0]) return vy + ((x - vx) / (next[0] - vx)) * (next[1] - vy);
  }
  return y;
}

/** Exact ∫ positive and negative parts of (A − B) over straight segments of (x, d). */
function exactIntegrals(xs: number[], d: number[]): { pos: number; neg: number } {
  let pos = 0;
  let neg = 0;
  for (let i = 0; i + 1 < xs.length; i++) {
    const dx = (xs[i + 1] as number) - (xs[i] as number);
    const d0 = d[i] as number;
    const d1 = d[i + 1] as number;
    if (d0 * d1 >= 0) {
      const area = (dx * (Math.abs(d0) + Math.abs(d1))) / 2;
      if (d0 + d1 > 0) pos += area;
      else neg += area;
    } else {
      const t = d0 / (d0 - d1);
      const a0 = (dx * t * Math.abs(d0)) / 2;
      const a1 = (dx * (1 - t) * Math.abs(d1)) / 2;
      if (d0 > 0) {
        pos += a0;
        neg += a1;
      } else {
        neg += a0;
        pos += a1;
      }
    }
  }
  return { pos, neg };
}

const series = fc
  .integer({ min: 2, max: 25 })
  .chain((n) =>
    fc.record({
      steps: fc.array(fc.integer({ min: 1, max: 10 }), { minLength: n, maxLength: n }),
      a: fc.array(fc.option(fc.integer({ min: -100, max: 100 }), { freq: 6 }), { minLength: n, maxLength: n }),
      b: fc.array(fc.option(fc.integer({ min: -100, max: 100 }), { freq: 6 }), { minLength: n, maxLength: n }),
    }),
  )
  .map(({ steps, a, b }) => {
    let x = 0;
    return { xs: steps.map((s) => (x += s)), a, b };
  });

function runsOf(xs: number[], a: (number | null)[], b: (number | null)[]): { xs: number[]; a: number[]; b: number[] }[] {
  const out: { xs: number[]; a: number[]; b: number[] }[] = [];
  let cur: { xs: number[]; a: number[]; b: number[] } | null = null;
  xs.forEach((x, i) => {
    const av = a[i];
    const bv = b[i];
    if (av === null || av === undefined || bv === null || bv === undefined) {
      cur = null;
      return;
    }
    if (!cur) {
      cur = { xs: [], a: [], b: [] };
      out.push(cur);
    }
    cur.xs.push(x);
    cur.a.push(av);
    cur.b.push(bv);
  });
  return out;
}

describe('shaded-gap geometry: examples', () => {
  it('splits exactly at a linear crossing', () => {
    const g = shadedGapBands([0, 1], [0, 2], [2, 0]);
    expect(g.crossings).toEqual([[0.5, 1]]);
    expect(g.polygons.map((p) => p.sign)).toEqual([-1, 1]);
    expect(g.polygons.map((p) => polygonArea(p.points))).toEqual([0.5, 0.5]);
  });

  it('touching without crossing creates no extra polygon', () => {
    const g = shadedGapBands([0, 1, 2], [0, 1, 0], [1, 1, 1]);
    expect(g.polygons).toHaveLength(1);
    expect(g.crossings).toHaveLength(0);
    expect(polygonArea(g.polygons[0]?.points ?? [])).toBeCloseTo(1);
  });

  it('crossing exactly at a vertex (d = 0 then sign flip)', () => {
    const g = shadedGapBands([0, 1, 2], [1, 1, 0], [0, 1, 1]);
    expect(g.crossings).toEqual([[1, 1]]);
    expect(g.polygons.map((p) => p.sign)).toEqual([1, -1]);
  });

  it('coincident series produce nothing (no NaN)', () => {
    const g = shadedGapBands([0, 1, 2], [3, 3, 3], [3, 3, 3]);
    expect(g.polygons).toEqual([]);
  });

  it('stepped lines cross at the riser x', () => {
    const g = shadedGapBands([0, 1, 2], [0, 2, 2], [1, 1, 1], { curveA: 'stepAfter', curveB: 'stepAfter' });
    expect(g.crossings).toEqual([[1, 1]]);
    expect(g.polygons.map((p) => [p.sign, polygonArea(p.points)])).toEqual([
      [-1, 1],
      [1, 1],
    ]);
  });

  it('supports step-before, step-middle and mixed curves', () => {
    expect(curveVertices([0, 2], [0, 4], 'stepBefore')).toEqual([[0, 0], [0, 4], [2, 4]]);
    expect(curveVertices([0, 2], [0, 4], 'stepMiddle')).toEqual([[0, 0], [1, 0], [1, 4], [2, 4]]);
    const mixed = shadedGapBands([0, 2], [0, 4], [1, 1], { curveA: 'stepAfter', curveB: 'linear' });
    expect(mixed.polygons.map((p) => p.sign)).toEqual([-1, 1]);
    expect(mergeVertices([[0, 0], [2, 2]], [[1, 5], [3, 5]])).toEqual([[1, 1, 5], [2, 2, 5]]);
  });

  it('missing values break the band; negatives work', () => {
    const g = shadedGapBands([0, 1, 2, 3, 4], [-5, -1, null, -3, 2], [-2, -4, 1, 0, 0]);
    expect(g.runs).toEqual([[0, 1], [3, 4]]);
    for (const p of g.polygons) expect(p.xMax <= 1 || p.xMin >= 3).toBe(true);
  });

  it('sorts unsorted x', () => {
    const g = shadedGapBands([2, 0, 1], [2, 0, 1], [0, 0, 0]);
    expect(g.runs).toEqual([[0, 2]]);
    expect(polygonArea(g.polygons[0]?.points ?? [])).toBeCloseTo(2);
  });
});

describe('shaded-gap geometry: properties (fast-check)', () => {
  it('band area equals ∫|A − B| on the linear interpolation (and per sign)', () => {
    fc.assert(
      fc.property(series, ({ xs, a, b }) => {
        const g = shadedGapBands(xs, a, b);
        let pos = 0;
        let neg = 0;
        for (const r of runsOf(xs, a, b)) {
          const e = exactIntegrals(r.xs, r.a.map((v, i) => v - (r.b[i] as number)));
          pos += e.pos;
          neg += e.neg;
        }
        const gp = g.polygons.filter((p) => p.sign > 0).reduce((s, p) => s + polygonArea(p.points), 0);
        const gn = g.polygons.filter((p) => p.sign < 0).reduce((s, p) => s + polygonArea(p.points), 0);
        expect(gp).toBeCloseTo(pos, 6);
        expect(gn).toBeCloseTo(neg, 6);
      }),
      { numRuns: 300 },
    );
  });

  it('colour switches only at crossings, and crossings lie on both lines', () => {
    fc.assert(
      fc.property(series, ({ xs, a, b }) => {
        const g = shadedGapBands(xs, a, b);
        const byRun = new Map<number, typeof g.polygons>();
        for (const p of g.polygons) byRun.set(p.run, [...(byRun.get(p.run) ?? []), p]);
        let switches = 0;
        for (const polys of byRun.values()) {
          for (let i = 1; i < polys.length; i++) {
            const prev = polys[i - 1] as (typeof polys)[number];
            const cur = polys[i] as (typeof polys)[number];
            if (prev.sign !== cur.sign) {
              switches++;
              // The new polygon starts where the previous one ended (a crossing point).
              const start = cur.points[0] as [number, number];
              expect(g.crossings.some(([cx, cy]) => Math.abs(cx - start[0]) < 1e-9 && Math.abs(cy - start[1]) < 1e-9)).toBe(true);
            }
          }
        }
        expect(switches).toBeLessThanOrEqual(g.crossings.length);
        const runs = runsOf(xs, a, b);
        for (const [cx, cy] of g.crossings) {
          const r = runs.find((rr) => cx >= (rr.xs[0] as number) && cx <= (rr.xs[rr.xs.length - 1] as number));
          expect(r).toBeDefined();
          if (!r) continue;
          const av = evalAt(r.xs.map((x, i) => [x, r.a[i] as number]), cx);
          const bv = evalAt(r.xs.map((x, i) => [x, r.b[i] as number]), cx);
          expect(Math.abs(av - cy)).toBeLessThan(1e-6);
          expect(Math.abs(bv - cy)).toBeLessThan(1e-6);
        }
      }),
      { numRuns: 300 },
    );
  });

  it('no polygon spans a gap, and every vertex lies on A or B', () => {
    fc.assert(
      fc.property(series, ({ xs, a, b }) => {
        const g = shadedGapBands(xs, a, b);
        const gaps = xs.filter((_, i) => a[i] === null || b[i] === null);
        const runs = runsOf(xs, a, b);
        for (const p of g.polygons) {
          for (const gx of gaps) expect(gx <= p.xMin || gx >= p.xMax).toBe(true);
          const r = runs.find((rr) => p.xMin >= (rr.xs[0] as number) - 1e-9 && p.xMax <= (rr.xs[rr.xs.length - 1] as number) + 1e-9);
          expect(r).toBeDefined();
          if (!r) continue;
          for (const [x, y] of p.points) {
            const av = evalAt(r.xs.map((xx, i) => [xx, r.a[i] as number]), x);
            const bv = evalAt(r.xs.map((xx, i) => [xx, r.b[i] as number]), x);
            expect(Math.min(Math.abs(av - y), Math.abs(bv - y))).toBeLessThan(1e-6);
          }
        }
      }),
      { numRuns: 300 },
    );
  });

  it('stepped and mixed curves: area equals the numeric integral of |A − B|', () => {
    const curves: BandCurve[] = ['linear', 'stepAfter', 'stepBefore', 'stepMiddle'];
    fc.assert(
      fc.property(series, fc.constantFrom(...curves), fc.constantFrom(...curves), ({ xs, a, b }, ca, cb) => {
        const g = shadedGapBands(xs, a, b, { curveA: ca, curveB: cb });
        let expected = 0;
        for (const r of runsOf(xs, a, b)) {
          const av = curveVertices(r.xs, r.a, ca);
          const bv = curveVertices(r.xs, r.b, cb);
          // Integrate exactly over the merged grid (both functions are linear between merged vertices).
          const merged = mergeVertices(av, bv);
          const e = exactIntegrals(merged.map((m) => m[0]), merged.map((m) => m[1] - m[2]));
          expected += e.pos + e.neg;
          // Independent check: midpoint sampling of each merged interval agrees with the merge.
          for (let i = 0; i + 1 < merged.length; i++) {
            const [x0] = merged[i] as [number, number, number];
            const [x1] = merged[i + 1] as [number, number, number];
            if (x1 === x0) continue;
            const xm = (x0 + x1) / 2;
            const ym = ((merged[i] as number[])[1] as number) / 2 + ((merged[i + 1] as number[])[1] as number) / 2;
            expect(Math.abs(evalAt(av, xm) - ym)).toBeLessThan(1e-6);
          }
        }
        const got = g.polygons.reduce((s, p) => s + polygonArea(p.points), 0);
        expect(got).toBeCloseTo(expected, 6);
      }),
      { numRuns: 300 },
    );
  });
});
