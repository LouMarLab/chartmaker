/**
 * Normalises the input rows once per run: blank → 0 (Excel arithmetic), lower-cased keys for the
 * case-insensitive comparisons the workbook makes (`=`, MATCH, SUMIFS).
 */
import type { RebalanceData } from '@chartmaker/contracts';

/** Normalised assignment row. */
export interface Assignment {
  proj: string;
  /** lower-cased project */
  projL: string;
  /** lower-cased status */
  status: string;
  team: string;
  teamL: string;
  budget: number;
  actual: number;
  rem: number;
  start: number;
  fin: number;
  flt: number;
  dd: number;
}

/** Normalised history row. */
export interface HistoryRow {
  projL: string;
  start: number;
  team: string;
  teamL: string;
  hrs: number;
}

export interface Prepared {
  p6: Assignment[];
  hist: HistoryRow[];
  /** Number of numeric Remaining cells (data check 1). */
  remainingCount: number;
  /** Number of numeric Actual Hrs cells in the history (data check 2). */
  historyCount: number;
  /** Team stored as text in the first assignment row (data check 3). */
  firstTeamIsText: boolean;
}

const n0 = (v: number | null | undefined): number =>
  typeof v === 'number' && Number.isFinite(v) ? v : 0;

export const STATUS_COMPLETED = 'completed';
export const STATUS_IN_PROGRESS = 'in progress';
export const STATUS_NOT_STARTED = 'not started';

/** Lower-cases a code for case-insensitive comparison. */
export const lc = (s: string | null | undefined): string => (s ?? '').toLowerCase();

/** Prepares the data for a run. */
export function prepare(data: RebalanceData): Prepared {
  let remainingCount = 0;
  const p6: Assignment[] = data.assignments.map((r) => {
    if (typeof r.remainingHrs === 'number' && Number.isFinite(r.remainingHrs)) remainingCount++;
    const team = r.team ?? '';
    return {
      proj: r.project ?? '',
      projL: lc(r.project),
      status: lc(r.status),
      team,
      teamL: team.toLowerCase(),
      budget: n0(r.budgetHrs),
      actual: n0(r.actualHrs),
      rem: n0(r.remainingHrs),
      start: n0(r.remainingStart),
      fin: n0(r.remainingFinish),
      flt: n0(r.totalFloatHrs),
      dd: n0(r.dataDate),
    };
  });
  let historyCount = 0;
  const hist: HistoryRow[] = data.history.map((h) => {
    if (typeof h.actualHrs === 'number' && Number.isFinite(h.actualHrs)) historyCount++;
    const team = h.team ?? '';
    return {
      projL: lc(h.project),
      start: n0(h.periodStart),
      team,
      teamL: team.toLowerCase(),
      hrs: n0(h.actualHrs),
    };
  });
  const first = data.assignments[0];
  return {
    p6,
    hist,
    remainingCount,
    historyCount,
    firstTeamIsText: first === undefined ? true : first.teamStoredAsText !== false,
  };
}

/** MAX over an array (0 for an empty array, like Excel's MAX). */
export function maxOr0(xs: readonly number[]): number {
  let m = -Infinity;
  for (const x of xs) if (x > m) m = x;
  return m === -Infinity ? 0 : m;
}

/** Running sum. */
export function cumsum(xs: readonly number[]): number[] {
  const out: number[] = [];
  let t = 0;
  for (const x of xs) {
    t += x;
    out.push(t);
  }
  return out;
}

/** Plain sum. */
export function sum(xs: readonly number[]): number {
  let t = 0;
  for (const x of xs) t += x;
  return t;
}
