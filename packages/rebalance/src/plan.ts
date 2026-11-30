/**
 * Rebalanced plan (research C §2.6–2.7): priority-order greedy fill, backlog, lag, finish quarters,
 * objective and the capacity needed for a target quarter.
 */
import { NQ } from './quarters';

/** Greedy result in priority order. */
export interface GreedyResult {
  /** scheduled[k][q] for the k-th row given. */
  scheduled: number[][];
  /** backlog[k][q] at the end of quarter q. */
  backlog: number[][];
}

/**
 * Priority-order greedy fill. `demandRows` must be in priority order (first = priority 1).
 * Quarter by quarter, each row takes MIN(capacity left, its backlog + this quarter's demand).
 */
export function greedyFill(
  demandRows: readonly (readonly number[])[],
  capacity: readonly number[],
): GreedyResult {
  const n = demandRows.length;
  const nq = capacity.length;
  const scheduled = Array.from({ length: n }, () => new Array<number>(nq).fill(0));
  const backlog = Array.from({ length: n }, () => new Array<number>(nq).fill(0));
  for (let q = 0; q < nq; q++) {
    let left = Math.max(0, capacity[q]!);
    for (let j = 0; j < n; j++) {
      const prev = q > 0 ? backlog[j]![q - 1]! : 0;
      const want = prev + demandRows[j]![q]!;
      const take = Math.min(left, want);
      scheduled[j]![q] = take;
      backlog[j]![q] = want - take;
      left = Math.max(0, left - take);
    }
  }
  return { scheduled, backlog };
}

/**
 * Lag behind P6 per quarter: for quarters with > 0.5 h of planned demand,
 * COUNTIF(cumScheduled, "<" & (cumPlanned(k) − 1)) + 1 − k; else 0. (1-hour tolerance.)
 */
export function lagRow(
  demand: readonly number[],
  cumPlanned: readonly number[],
  cumScheduled: readonly number[],
): number[] {
  return demand.map((d, q) => {
    if (!(d > 0.5)) return 0;
    const target = cumPlanned[q]! - 1;
    let cnt = 0;
    for (const x of cumScheduled) if (x < target) cnt++;
    return cnt + 1 - (q + 1);
  });
}

/** Finish quarter index: 13 if > 0.5 h unscheduled, 0 if the row totals < 0.5 h, else the last quarter > 0.5 h. */
export function finishIndex(row: readonly number[], unscheduled = 0): number {
  if (unscheduled > 0.5) return NQ + 1;
  if (row.reduce((a, b) => a + b, 0) < 0.5) return 0;
  for (let q = row.length - 1; q >= 0; q--) if (row[q]! > 0.5) return q + 1;
  return 0;
}

/** Objective weight of a priority among n hulls: n + 1 − priority (4 − priority for the workbook's 3 hulls). */
export function priorityWeight(priority: number, nProjects: number): number {
  return nProjects + 1 - priority;
}

/** Penalty per hour not scheduled within the window. */
export const UNSCHEDULED_PENALTY = 1000;

/** Σ_j Σ_q (n + 1 − priority_j) × q × x[j][q] + 1000 × Σ_j unscheduled_j. */
export function objectiveValue(
  scheduled: readonly (readonly number[])[],
  priorities: readonly number[],
  unscheduled: readonly number[],
): number {
  const n = scheduled.length;
  let obj = 0;
  for (let j = 0; j < n; j++) {
    const w = priorityWeight(priorities[j]!, n);
    scheduled[j]!.forEach((x, q) => (obj += w * (q + 1) * x));
  }
  for (const u of unscheduled) obj += UNSCHEDULED_PENALTY * u;
  return obj;
}

/**
 * Average rate needed from quarter k to quarter `last` (1-based): Σ demand k..last ÷ Σ working weeks k..last,
 * 0 after `last`. Guard (app behaviour): when the weeks sum to 0, one working day (0.2 week) is used.
 */
export function rateNeededRow(
  demand: readonly number[],
  weeks: readonly number[],
  last: number,
): number[] {
  return demand.map((_, q) => {
    if (last <= 0 || q + 1 > last) return 0;
    let d = 0;
    let w = 0;
    for (let i = q; i < last; i++) {
      d += demand[i]!;
      w += weeks[i]!;
    }
    return d / (w > 0 ? w : 0.2);
  });
}

/** True when `priorities` uses each of 1..n exactly once. */
export function prioritiesValid(priorities: readonly number[]): boolean {
  const n = priorities.length;
  for (let k = 1; k <= n; k++) if (priorities.filter((p) => p === k).length !== 1) return false;
  return true;
}

/** "1, 2, 3" for n = 3. */
export function priorityListText(n: number): string {
  return Array.from({ length: n }, (_, i) => String(i + 1)).join(', ');
}
