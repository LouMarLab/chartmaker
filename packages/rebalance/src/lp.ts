/**
 * A small dense two-phase simplex solver, and the workbook's Solver LP built on it (`lpCheck`).
 *
 * Problem form: minimise c·x subject to A_ub·x ≤ b_ub, A_eq·x = b_eq, x ≥ 0.
 * Tableau method with Bland's rule (smallest-index entering and leaving variable), which cannot cycle.
 * Intended for the tens-of-variables problems of the rebalancing check, not for large models.
 */

/** A linear program in inequality/equality form (all variables ≥ 0). */
export interface LinearProgram {
  /** Objective coefficients (minimised). */
  c: readonly number[];
  aUb?: readonly (readonly number[])[];
  bUb?: readonly number[];
  aEq?: readonly (readonly number[])[];
  bEq?: readonly number[];
}

export type LpStatus = 'optimal' | 'infeasible' | 'unbounded' | 'iterationLimit';

export interface LpSolution {
  status: LpStatus;
  /** Variable values (zeros unless optimal). */
  x: number[];
  /** c·x (NaN unless optimal). */
  objective: number;
  iterations: number;
}

export interface LpOptions {
  maxIterations?: number;
  /** Pivot / reduced-cost tolerance. */
  eps?: number;
}

/** Solves a linear program with the two-phase simplex method. */
export function solveLp(lp: LinearProgram, options: LpOptions = {}): LpSolution {
  const eps = options.eps ?? 1e-9;
  const maxIt = options.maxIterations ?? 50_000;
  const n = lp.c.length;
  const aUb = lp.aUb ?? [];
  const bUb = lp.bUb ?? [];
  const aEq = lp.aEq ?? [];
  const bEq = lp.bEq ?? [];
  const mUb = aUb.length;
  const m = mUb + aEq.length;

  // Columns: originals | one slack per ≤ row | one artificial per row that needs it.
  const needsArt: boolean[] = [];
  for (let i = 0; i < mUb; i++) needsArt.push(bUb[i]! < 0);
  for (let i = 0; i < aEq.length; i++) needsArt.push(true);
  const artCol: number[] = [];
  let nCols = n + mUb;
  for (let i = 0; i < m; i++) artCol.push(needsArt[i] ? nCols++ : -1);
  const rhsCol = nCols;

  const T: number[][] = [];
  const basis: number[] = [];
  for (let i = 0; i < m; i++) {
    const row = new Array<number>(nCols + 1).fill(0);
    const isUb = i < mUb;
    const src = isUb ? aUb[i]! : aEq[i - mUb]!;
    let b = isUb ? bUb[i]! : bEq[i - mUb]!;
    const sign = b < 0 ? -1 : 1;
    for (let j = 0; j < n; j++) row[j] = sign * (src[j] ?? 0);
    if (isUb) row[n + i] = sign;
    b *= sign;
    row[rhsCol] = b;
    if (artCol[i]! >= 0) {
      row[artCol[i]!] = 1;
      basis.push(artCol[i]!);
    } else {
      basis.push(n + i);
    }
    T.push(row);
  }

  let iterations = 0;
  const isArt = (j: number): boolean => j >= n + mUb;

  const pivot = (r: number, s: number, obj: number[]): void => {
    const pr = T[r]!;
    const pv = pr[s]!;
    for (let j = 0; j <= nCols; j++) pr[j]! /= pv;
    for (let i = 0; i < m; i++) {
      if (i === r) continue;
      const row = T[i]!;
      const f = row[s]!;
      if (f !== 0) for (let j = 0; j <= nCols; j++) row[j]! -= f * pr[j]!;
    }
    const f = obj[s]!;
    if (f !== 0) for (let j = 0; j <= nCols; j++) obj[j]! -= f * pr[j]!;
    basis[r] = s;
  };

  /** Reduced-cost row for a cost vector (obj[rhsCol] = −objective value). */
  const objectiveRow = (cost: (j: number) => number): number[] => {
    const obj = new Array<number>(nCols + 1).fill(0);
    for (let j = 0; j < nCols; j++) obj[j] = cost(j);
    for (let i = 0; i < m; i++) {
      const cb = obj[basis[i]!]!;
      if (cb !== 0) for (let j = 0; j <= nCols; j++) obj[j]! -= cb * T[i]![j]!;
    }
    return obj;
  };

  /** Runs simplex iterations; returns false when unbounded or out of iterations. */
  const run = (
    obj: number[],
    allowed: (j: number) => boolean,
  ): 'optimal' | 'unbounded' | 'iterationLimit' => {
    for (;;) {
      if (iterations >= maxIt) return 'iterationLimit';
      let s = -1;
      for (let j = 0; j < nCols; j++) {
        if (allowed(j) && obj[j]! < -eps) {
          s = j;
          break;
        }
      }
      if (s < 0) return 'optimal';
      let r = -1;
      let best = Infinity;
      for (let i = 0; i < m; i++) {
        const a = T[i]![s]!;
        if (a > eps) {
          const ratio = T[i]![rhsCol]! / a;
          const tol = 1e-12 * Math.max(1, Math.abs(ratio));
          const better =
            r < 0 || ratio < best - tol || (ratio <= best + tol && basis[i]! < basis[r]!);
          if (better) {
            best = ratio;
            r = i;
          }
        }
      }
      if (r < 0) return 'unbounded';
      pivot(r, s, obj);
      iterations++;
    }
  };

  const fail = (status: LpStatus): LpSolution => ({
    status,
    x: new Array<number>(n).fill(0),
    objective: NaN,
    iterations,
  });

  // Phase 1: minimise the sum of artificials.
  if (artCol.some((c) => c >= 0)) {
    const obj1 = objectiveRow((j) => (isArt(j) ? 1 : 0));
    const st = run(obj1, () => true);
    if (st === 'iterationLimit') return fail(st);
    let scale = 1;
    for (const row of T) scale = Math.max(scale, Math.abs(row[rhsCol]!));
    if (-obj1[rhsCol]! > 1e-7 * scale) return fail('infeasible');
    // Drive artificials out of the basis where possible (otherwise the row is redundant).
    for (let i = 0; i < m; i++) {
      if (!isArt(basis[i]!)) continue;
      let s = -1;
      for (let j = 0; j < n + mUb; j++)
        if (Math.abs(T[i]![j]!) > eps) {
          s = j;
          break;
        }
      if (s >= 0) pivot(i, s, obj1);
    }
  }

  // Phase 2: the real objective; artificial columns may not re-enter.
  const obj2 = objectiveRow((j) => (j < n ? lp.c[j]! : 0));
  const st2 = run(obj2, (j) => !isArt(j));
  if (st2 !== 'optimal') return fail(st2);
  const x = new Array<number>(n).fill(0);
  for (let i = 0; i < m; i++) if (basis[i]! < n) x[basis[i]!] = T[i]![rhsCol]!;
  let objective = 0;
  for (let j = 0; j < n; j++) objective += lp.c[j]! * x[j]!;
  return { status: 'optimal', x, objective, iterations };
}

/** Result of the workbook's Solver LP. */
export interface LpCheckResult {
  status: LpStatus;
  objective: number;
  /** scheduled[j][q] per project (input order). */
  scheduled: number[][];
  /** Hours not scheduled per project. */
  unscheduled: number[];
}

/**
 * The workbook's Solver model ('600 Rebalance' C24): minimise Σ (n + 1 − priority_j) × q × x[j][q] + 1000 × Σ u_j
 * s.t. Σ_j x[j][q] ≤ capacity[q]; Σ_{i≤q} x[j][i] ≤ Σ_{i≤q} demand[j][i]; Σ_q x[j][q] + u_j = Σ_q demand[j][q].
 */
export function lpCheck(
  demand: readonly (readonly number[])[],
  capacity: readonly number[],
  priorities: readonly number[],
): LpCheckResult {
  const n = demand.length;
  const nq = capacity.length;
  const nv = n * nq + n;
  const c = new Array<number>(nv).fill(0);
  for (let j = 0; j < n; j++) {
    for (let q = 0; q < nq; q++) c[j * nq + q] = (n + 1 - priorities[j]!) * (q + 1);
    c[n * nq + j] = 1000;
  }
  const aUb: number[][] = [];
  const bUb: number[] = [];
  for (let q = 0; q < nq; q++) {
    const row = new Array<number>(nv).fill(0);
    for (let j = 0; j < n; j++) row[j * nq + q] = 1;
    aUb.push(row);
    bUb.push(capacity[q]!);
  }
  for (let j = 0; j < n; j++) {
    let cum = 0;
    for (let q = 0; q < nq; q++) {
      cum += demand[j]![q]!;
      const row = new Array<number>(nv).fill(0);
      for (let i = 0; i <= q; i++) row[j * nq + i] = 1;
      aUb.push(row);
      bUb.push(cum);
    }
  }
  const aEq: number[][] = [];
  const bEq: number[] = [];
  for (let j = 0; j < n; j++) {
    const row = new Array<number>(nv).fill(0);
    for (let q = 0; q < nq; q++) row[j * nq + q] = 1;
    row[n * nq + j] = 1;
    aEq.push(row);
    bEq.push(demand[j]!.reduce((a, b) => a + b, 0));
  }
  const sol = solveLp({ c, aUb, bUb, aEq, bEq });
  return {
    status: sol.status,
    objective: sol.objective,
    scheduled: Array.from({ length: n }, (_, j) => sol.x.slice(j * nq, (j + 1) * nq)),
    unscheduled: sol.x.slice(n * nq),
  };
}

/** The workbook's "plan is current and optimal" tolerance: |LP − greedy| ≤ 1e-5 × greedy + 10. */
export function objectivesAgree(lp: number, greedy: number): boolean {
  return Math.abs(lp - greedy) <= 0.00001 * Math.abs(greedy) + 10;
}
