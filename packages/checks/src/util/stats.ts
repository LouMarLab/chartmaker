/**
 * Small deterministic statistics helpers (no randomness, no clock).
 *
 * @packageDocumentation
 */

/** Sum of the values. */
export function sum(values: readonly number[]): number {
  let s = 0;
  for (const v of values) s += v;
  return s;
}

/** Median (mean of the two middle values for an even count); `null` for an empty list. */
export function median(values: readonly number[]): number | null {
  if (values.length === 0) return null;
  const s = [...values].sort((a, b) => a - b);
  const mid = s.length >> 1;
  return s.length % 2 === 1 ? s[mid]! : (s[mid - 1]! + s[mid]!) / 2;
}

/**
 * Percentile with linear interpolation between closest ranks (NumPy's default, `p` in 0…1);
 * `null` for an empty list.
 */
export function percentile(values: readonly number[], p: number): number | null {
  if (values.length === 0) return null;
  const s = [...values].sort((a, b) => a - b);
  const pos = (s.length - 1) * Math.min(1, Math.max(0, p));
  const lo = Math.floor(pos);
  const hi = Math.ceil(pos);
  return s[lo]! + (s[hi]! - s[lo]!) * (pos - lo);
}

/** Median absolute deviation (unscaled); `null` for an empty list. */
export function mad(values: readonly number[]): number | null {
  const m = median(values);
  if (m === null) return null;
  return median(values.map((v) => Math.abs(v - m)));
}

/**
 * Modified z-scores `0.6745 × (x − median) / MAD` (Iglewicz–Hoaglin). Returns `null` when MAD is 0 or the list is
 * empty (the check then skips the series).
 */
export function modifiedZ(values: readonly number[]): number[] | null {
  const m = median(values);
  const d = mad(values);
  if (m === null || d === null || d === 0) return null;
  return values.map((v) => (0.6745 * (v - m)) / d);
}

/** Ratio `a ÷ b`, or `null` when `b` is 0. */
export function ratio(a: number, b: number): number | null {
  return b === 0 ? null : a / b;
}

/** Rounds half away from zero to `dp` decimals (Excel `ROUND`). */
export function roundHalfAway(value: number, dp = 0): number {
  const f = 10 ** dp;
  const x = Math.abs(value) * f;
  // Nudge by a relative epsilon so 0.125 → 0.13 like Excel despite binary representation.
  const r = Math.round(x + x * Number.EPSILON * 4) / f;
  return value < 0 ? -r : r;
}

/** Groups items by a key, keeping first-seen key order. */
export function groupBy<T>(items: readonly T[], key: (item: T) => string): Map<string, T[]> {
  const out = new Map<string, T[]>();
  for (const it of items) {
    const k = key(it);
    const list = out.get(k);
    if (list) list.push(it);
    else out.set(k, [it]);
  }
  return out;
}

/** Ascending compare that sorts numeric-looking strings numerically and others lexicographically. */
export function compareCodes(a: string, b: string): number {
  const na = Number(a);
  const nb = Number(b);
  if (a !== '' && b !== '' && Number.isFinite(na) && Number.isFinite(nb) && na !== nb)
    return na - nb;
  return a < b ? -1 : a > b ? 1 : 0;
}
