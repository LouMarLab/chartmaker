/**
 * Plan quarters ('600 Rebalance' rows 3–7): quarter 1 is the calendar quarter containing the plan start;
 * 12 quarters; quarter 12 is open-ended; working weeks = weekdays on/after the plan start ÷ 5.
 */
import {
  MAX_DATE_SERIAL,
  dateSerial,
  edate,
  networkdays,
  quarterLabel,
  serialToIso,
  serialToYmd,
} from './excel';

/** Number of quarters in the plan window. */
export const NQ = 12;

/** A plan quarter before capacity is applied. */
export interface QuarterDef {
  /** 1..12 */
  index: number;
  label: string;
  start: number;
  startIso: string;
  /** Next quarter start; MAX_DATE_SERIAL for quarter 12. */
  next: number;
  workingWeeks: number;
}

/** First day of the calendar quarter containing `serial`. */
export function quarterStartOf(serial: number): number {
  const { y, m } = serialToYmd(serial);
  return dateSerial(y, Math.floor((m - 1) / 3) * 3 + 1, 1);
}

/** The 12 plan quarters for a plan start (Excel serial). */
export function buildQuarters(planStart: number): QuarterDef[] {
  const out: QuarterDef[] = [];
  let s = quarterStartOf(planStart);
  for (let i = 0; i < NQ; i++) {
    const nxt = edate(s, 3);
    const weeks = networkdays(Math.max(s, planStart), nxt - 1) / 5;
    out.push({
      index: i + 1,
      label: quarterLabel(s),
      start: s,
      startIso: serialToIso(s),
      next: i === NQ - 1 ? MAX_DATE_SERIAL : nxt,
      workingWeeks: weeks,
    });
    s = nxt;
  }
  return out;
}

/**
 * Quarter number of `date` counted from the quarter starting at `q1Start` (1 = that quarter), unclamped:
 * (YEAR(d) − YEAR(q1)) × 4 + ROUNDUP(MONTH(d)/3) − ROUNDUP(MONTH(q1)/3) + 1.
 */
export function quarterNumber(date: number, q1Start: number): number {
  const d = serialToYmd(date);
  const q = serialToYmd(q1Start);
  return (d.y - q.y) * 4 + Math.ceil(d.m / 3) - Math.ceil(q.m / 3) + 1;
}

/** Target quarter # clamped to 1..12 (Inputs!D40). */
export function targetQuarterIndex(target: number, planStart: number): number {
  return Math.max(1, Math.min(NQ, quarterNumber(target, planStart)));
}

/** Label of a finish quarter index: "" for 0, "After <Q12>" for > 12. */
export function finishLabel(index: number, quarters: readonly QuarterDef[]): string {
  if (index <= 0) return '';
  if (index > NQ) return `After ${quarters[NQ - 1]!.label}`;
  return quarters[index - 1]!.label;
}
