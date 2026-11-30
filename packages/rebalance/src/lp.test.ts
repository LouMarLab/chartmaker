import { describe, expect, it } from 'vitest';
import fc from 'fast-check';
import { lpCheck, objectivesAgree, solveLp } from './lp';
import { greedyFill, objectiveValue } from './plan';
import { cumsum } from './prepare';

describe('dense simplex', () => {
  it('solves a textbook maximisation (as a minimisation)', () => {
    // max 3x + 5y s.t. x ≤ 4, 2y ≤ 12, 3x + 2y ≤ 18 → x = 2, y = 6, z = 36
    const s = solveLp({
      c: [-3, -5],
      aUb: [
        [1, 0],
        [0, 2],
        [3, 2],
      ],
      bUb: [4, 12, 18],
    });
    expect(s.status).toBe('optimal');
    expect(s.x[0]).toBeCloseTo(2, 9);
    expect(s.x[1]).toBeCloseTo(6, 9);
    expect(s.objective).toBeCloseTo(-36, 9);
  });

  it('handles equalities and ≥ rows (negative right-hand sides) via phase 1', () => {
    // min x + 2y s.t. x + y = 10, −x ≤ −3 (x ≥ 3), y ≥ 0 → x = 10, y = 0
    const s = solveLp({ c: [1, 2], aEq: [[1, 1]], bEq: [10], aUb: [[-1, 0]], bUb: [-3] });
    expect(s.status).toBe('optimal');
    expect(s.objective).toBeCloseTo(10, 9);
    // min 2x + y s.t. x + y = 10, x ≥ 3 → x = 3, y = 7
    const t = solveLp({ c: [2, 1], aEq: [[1, 1]], bEq: [10], aUb: [[-1, 0]], bUb: [-3] });
    expect(t.x[0]).toBeCloseTo(3, 9);
    expect(t.objective).toBeCloseTo(13, 9);
  });

  it('copes with a redundant equality row', () => {
    const s = solveLp({
      c: [1, 1],
      aEq: [
        [1, 1],
        [2, 2],
      ],
      bEq: [4, 8],
    });
    expect(s.status).toBe('optimal');
    expect(s.objective).toBeCloseTo(4, 9);
  });

  it('reports infeasible and unbounded problems', () => {
    expect(solveLp({ c: [1], aUb: [[1]], bUb: [1], aEq: [[1]], bEq: [2] }).status).toBe(
      'infeasible',
    );
    expect(solveLp({ c: [-1, 0], aUb: [[0, 1]], bUb: [1] }).status).toBe('unbounded');
    expect(solveLp({ c: [-1, -1], aUb: [[1, 1]], bUb: [1] }, { maxIterations: 0 }).status).toBe(
      'iterationLimit',
    );
  });

  it('terminates on degenerate problems (Bland rule)', () => {
    const s = solveLp({
      c: [-10, 57, 9, 24],
      aUb: [
        [0.5, -5.5, -2.5, 9],
        [0.5, -1.5, -0.5, 1],
        [1, 0, 0, 0],
      ],
      bUb: [0, 0, 1],
    });
    expect(s.status).toBe('optimal');
    expect(s.objective).toBeCloseTo(-1, 9);
  });
});

describe('workbook LP check', () => {
  const caps = (v: number) => new Array(12).fill(v);
  const pad = (xs: number[]) => [...xs, ...new Array(12 - xs.length).fill(0)];

  it('agrees with the greedy when everything fits', () => {
    const demand = [pad([300, 100]), pad([200, 200, 50]), pad([0, 400, 100])];
    const cap = caps(400);
    const lp = lpCheck(demand, cap, [1, 2, 3]);
    const g = greedyFill(demand, cap);
    const greedyObj = objectiveValue(
      g.scheduled,
      [1, 2, 3],
      g.backlog.map((b) => b[11]!),
    );
    expect(lp.status).toBe('optimal');
    expect(objectivesAgree(lp.objective, greedyObj)).toBe(true);
    expect(lp.objective).toBeCloseTo(greedyObj, 6);
  });

  it('with unscheduled hours the LP leaves the priority-1 hull short (correction 9)', () => {
    // Capacity only in Q1 and Q12; both hulls want their hours in Q12. An hour of priority 1 in Q12 costs 36
    // versus 12 for priority 3, while unscheduled costs 1000 for any hull, so the LP starves priority 1.
    const demand = [
      pad([0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 100]),
      pad([0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 100]),
    ];
    const cap = [...new Array(11).fill(0), 100];
    const lp = lpCheck(demand, cap, [1, 2]);
    expect(lp.unscheduled[0]).toBeCloseTo(100, 6); // priority 1 left unscheduled by the LP
    const g = greedyFill(demand, cap);
    expect(g.backlog[1]![11]).toBe(100); // the greedy leaves priority 2 short instead
  });

  it('objective tolerance mirrors the workbook (1e-5 × objective + 10)', () => {
    expect(objectivesAgree(1_000_005, 1_000_000)).toBe(true);
    expect(objectivesAgree(1_000_030, 1_000_000)).toBe(false);
  });
});

describe('properties of the greedy plan', () => {
  const demandArb = (n: number) =>
    fc.array(
      fc.array(fc.oneof(fc.constant(0), fc.integer({ min: 0, max: 1000 })), {
        minLength: 12,
        maxLength: 12,
      }),
      {
        minLength: n,
        maxLength: n,
      },
    );
  const capArb = fc.array(fc.integer({ min: 0, max: 1500 }), { minLength: 12, maxLength: 12 });
  const instance = fc.integer({ min: 1, max: 3 }).chain((n) =>
    fc.record({
      demand: demandArb(n),
      cap: capArb,
      priorities: fc.shuffledSubarray(
        Array.from({ length: n }, (_, i) => i + 1),
        { minLength: n, maxLength: n },
      ),
    }),
  );

  it('equals the LP optimum whenever every hour fits', () => {
    fc.assert(
      fc.property(instance, ({ demand, cap, priorities }) => {
        // make it fit: the open-ended last quarter gets enough capacity for everything
        const total = demand.flat().reduce((a, b) => a + b, 0);
        const c = [...cap.slice(0, 11), total + 1];
        const order = priorities.map((_, j) => j).sort((a, b) => priorities[a]! - priorities[b]!);
        const g = greedyFill(
          order.map((j) => demand[j]!),
          c,
        );
        const sched: number[][] = [];
        order.forEach((j, k) => (sched[j] = g.scheduled[k]!));
        const unsched = order.map((_, k) => g.backlog[k]![11]!);
        expect(unsched.every((u) => u < 1e-9)).toBe(true);
        const greedyObj = objectiveValue(
          sched,
          priorities,
          demand.map(() => 0),
        );
        const lp = lpCheck(demand, c, priorities);
        expect(lp.status).toBe('optimal');
        expect(Math.abs(lp.objective - greedyObj)).toBeLessThanOrEqual(
          1e-6 * Math.max(1, greedyObj),
        );
      }),
      { numRuns: 150, seed: 20261130 },
    );
  });

  it('never schedules ahead of P6, never exceeds capacity, and conserves hours', () => {
    fc.assert(
      fc.property(instance, ({ demand, cap }) => {
        const g = greedyFill(demand, cap);
        for (let q = 0; q < 12; q++) {
          const tot = g.scheduled.reduce((a, r) => a + r[q]!, 0);
          expect(tot).toBeLessThanOrEqual(cap[q]! + 1e-9);
        }
        demand.forEach((d, j) => {
          const cp = cumsum(d);
          const cs = cumsum(g.scheduled[j]!);
          cs.forEach((x, q) => expect(x).toBeLessThanOrEqual(cp[q]! + 1e-9));
          expect(cs[11]! + g.backlog[j]![11]!).toBeCloseTo(cp[11]!, 6);
          g.scheduled[j]!.forEach((x) => expect(x).toBeGreaterThanOrEqual(0));
        });
      }),
      { numRuns: 300, seed: 7 },
    );
  });
});
