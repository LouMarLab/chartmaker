/**
 * Planned demand (research C §2.4–2.5).
 *
 * P6 dates: each assignment's remaining hours × margin factor are spread evenly by **calendar day** over
 * [INT(MIN(start, cap)), INT(MIN(finish, cap))] (whole days, finish day inclusive), where cap is the milestone
 * month end (or 31-Dec-9999). Quarter 12 is open-ended. Curve: each project's total is re-spread over the
 * quarters between its first and last P6-dates quarter (> 0.5 h) with a Flat / Front / Back / Bell CDF.
 */
import type { CurveShape } from '@chartmaker/contracts';
import { normCdf } from './excel';
import { NQ, type QuarterDef } from './quarters';

/**
 * Calendar-day share of an assignment window per quarter.
 * Guard (app behaviour, the workbook would divide by ≤ 0): a finish before the start is treated as a
 * zero-duration window on the start day.
 */
export function spreadShares(
  start: number,
  finish: number,
  cap: number,
  quarters: readonly QuarterDef[],
): number[] {
  const s = Math.floor(Math.min(start, cap));
  let f = Math.floor(Math.min(finish, cap));
  if (f < s) f = s;
  const dur = f + 1 - s;
  return quarters.map((q) => Math.max(0, Math.min(f + 1, q.next) - Math.max(s, q.start)) / dur);
}

/** Adds `hours` spread over the window into `row`. */
export function addSpread(
  row: number[],
  hours: number,
  start: number,
  finish: number,
  cap: number,
  quarters: readonly QuarterDef[],
): void {
  const sh = spreadShares(start, finish, cap, quarters);
  for (let q = 0; q < NQ; q++) row[q]! += hours * sh[q]!;
}

/** First quarter (1-based) with > 0.5 h: 1 if the total is < 0.5; 13 if no single quarter exceeds 0.5 h. */
export function firstQuarter(row: readonly number[]): number {
  if (row.reduce((a, b) => a + b, 0) < 0.5) return 1;
  const i = row.findIndex((v) => v > 0.5);
  return i < 0 ? 13 : i + 1;
}

/** Last quarter (1-based) with > 0.5 h: 1 if the total is < 0.5; 0 if no single quarter exceeds 0.5 h. */
export function lastQuarter(row: readonly number[]): number {
  if (row.reduce((a, b) => a + b, 0) < 0.5) return 1;
  for (let q = row.length - 1; q >= 0; q--) if (row[q]! > 0.5) return q + 1;
  return 0;
}

/** Cumulative distribution F(x) of a curve shape on [0, 1]. */
export function curveCdf(shape: CurveShape, sigma: number): (x: number) => number {
  switch (shape) {
    case 'flat':
      return (x) => x;
    case 'frontLoaded':
      return (x) => 1 - (1 - x) ** 2;
    case 'backLoaded':
      return (x) => x ** 2;
    default: {
      const sg = sigma > 0 ? sigma : 1e-6;
      const lo = normCdf(-0.5 / sg);
      const hi = normCdf(0.5 / sg);
      return (x) => (normCdf((x - 0.5) / sg) - lo) / (hi - lo);
    }
  }
}

/** BellLo / BellHi (Inputs!D32:D33). */
export function bellBounds(sigma: number): { lo: number; hi: number } {
  return { lo: normCdf(-0.5 / sigma), hi: normCdf(0.5 / sigma) };
}

/**
 * Curve weights by quarter index between quarters `b` and `d` (1-based):
 * x1 = clamp((k − b + 1)/n), x0 = clamp((k − b)/n), n = d − b + 1, weight = F(x1) − F(x0).
 * Returns `null` when the window is empty (d < b), in which case callers keep the P6-dates weights.
 */
export function curveWeights(b: number, d: number, cdf: (x: number) => number): number[] | null {
  const n = d - b + 1;
  if (n <= 0) return null;
  const clamp = (x: number): number => Math.min(1, Math.max(0, x));
  const out: number[] = [];
  for (let k = 1; k <= NQ; k++) out.push(cdf(clamp((k - b + 1) / n)) - cdf(clamp((k - b) / n)));
  return out;
}
