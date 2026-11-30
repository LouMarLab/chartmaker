/**
 * Excel-like automatic axis bounds ("nice" min / max / major / minor units).
 *
 * The rule implemented (documented in docs/CHART_ENGINE.md, mirrors Excel's observable behaviour):
 *
 * 1. **Zero baseline.** If all data are ≥ 0 and `dataMin ≤ 5/6 · dataMax` (the range is at least 1/6 of the
 *    maximum), the minimum is 0. Mirrored for all-negative data (maximum becomes 0). Mixed signs always include 0.
 *    A single repeated value v always includes 0.
 * 2. **Headroom.** An automatic maximum (of positive data) is pushed out by 5 % of the range; an automatic
 *    minimum of all-positive data that is not pinned to 0 is lowered by half the range (never below 0), e.g.
 *    data 90–100 → 84–102 (research D, AL-40). Mirrored for negative data; mixed-sign data get 5 % both ways.
 * 3. **Major unit** = the smallest of {1, 2, 5} × 10ⁿ that is ≥ range / maxIntervals, where maxIntervals depends
 *    on the axis length (≈ one interval per 40 px vertically, per 80 px horizontally; 2–10). E.g. data 0–100 on a
 *    300 px axis → 0–120 by 20, like Excel.
 * 4. **Bounds** are rounded outwards to multiples of the major unit.
 * 5. **Minor unit** = major / 5 (Excel default).
 * User-fixed min/max/major/minor always win; the remaining values are derived from them.
 *
 * @packageDocumentation
 */

/** Options for {@link niceLinear}. */
export interface NiceOptions {
  min?: number | null;
  max?: number | null;
  majorUnit?: number;
  minorUnit?: number;
  /** Maximum number of major intervals (default 6). */
  targetTicks?: number;
}

/** Result of a nice computation. */
export interface NiceResult {
  min: number;
  max: number;
  major: number;
  minor: number;
  ticks: number[];
  minorTicks: number[];
}

/** Number of decimals needed to represent `step` exactly (for rounding away float noise). */
export function decimalsOf(step: number): number {
  if (!Number.isFinite(step) || step === 0) return 0;
  const s = Math.abs(step).toPrecision(12);
  const [mant, exp] = s.split('e');
  const decimalsInMant = (mant?.split('.')[1] ?? '').replace(/0+$/, '').length;
  return Math.max(0, decimalsInMant - Number(exp ?? 0));
}

/** Rounds `v` to `decimals` places (removes binary float noise such as 0.30000000000000004). */
export function roundTo(v: number, decimals: number): number {
  const d = Math.min(15, Math.max(0, decimals));
  return Number(v.toFixed(d));
}

/** Smallest {1,2,5}×10ⁿ ≥ `raw`. */
export function niceStep(raw: number): number {
  if (!(raw > 0) || !Number.isFinite(raw)) return 1;
  const exp = Math.floor(Math.log10(raw));
  const base = Math.pow(10, exp);
  const f = raw / base;
  const m = f <= 1 + 1e-9 ? 1 : f <= 2 + 1e-9 ? 2 : f <= 5 + 1e-9 ? 5 : 10;
  return roundTo(m * base, Math.max(0, -exp + 1));
}

/** Generates ticks from `min` to `max` (inclusive) every `step`, rounding float noise. */
export function stepTicks(min: number, max: number, step: number, limit = 1000): number[] {
  if (!(step > 0) || !Number.isFinite(min) || !Number.isFinite(max) || max < min) return [];
  const d = Math.max(decimalsOf(step), decimalsOf(min));
  const start = Math.ceil(roundTo(min / step, 9)) * step;
  const out: number[] = [];
  for (let i = 0; out.length < limit; i++) {
    const v = roundTo(start + i * step, d);
    if (v > max + step * 1e-9) break;
    out.push(v);
  }
  return out;
}

/** Target number of major intervals for an axis of `lengthPx`. */
export function targetTickCount(lengthPx: number, orientation: 'horizontal' | 'vertical'): number {
  const spacing = orientation === 'vertical' ? 40 : 80;
  return Math.max(2, Math.min(10, Math.floor(lengthPx / spacing)));
}

/** Computes Excel-like nice bounds for a linear value axis. */
export function niceLinear(dataMin: number, dataMax: number, opts: NiceOptions = {}): NiceResult {
  let lo = Number.isFinite(dataMin) ? dataMin : 0;
  let hi = Number.isFinite(dataMax) ? dataMax : lo;
  if (lo > hi) [lo, hi] = [hi, lo];
  const fixedMin = opts.min ?? undefined;
  const fixedMax = opts.max ?? undefined;
  const target = Math.max(1, opts.targetTicks ?? 6);

  let lockLo = false;
  let lockHi = false;
  if (lo === hi) {
    const allZero = lo === 0;
    if (allZero) hi = 1;
    else if (lo > 0) lo = 0;
    else hi = 0;
    lockLo = lo === 0;
    lockHi = hi === 0 || allZero;
  } else if (lo >= 0 && lo <= (hi * 5) / 6) {
    lo = 0;
    lockLo = true;
  } else if (hi <= 0 && -hi <= (-lo * 5) / 6) {
    hi = 0;
    lockHi = true;
  } else if (lo < 0 && hi > 0) {
    lockLo = false;
    lockHi = false;
  }
  if (fixedMin !== undefined) lo = fixedMin;
  if (fixedMax !== undefined) hi = fixedMax;
  if (hi <= lo) hi = lo + (opts.majorUnit ?? 1);

  const range = hi - lo;
  // Headroom: 5 % on the far side; an unpinned near-zero side of single-signed data gets half the range (AL-40).
  const d0 = Math.min(Number.isFinite(dataMin) ? dataMin : 0, Number.isFinite(dataMax) ? dataMax : 0);
  const d1 = Math.max(Number.isFinite(dataMin) ? dataMin : 0, Number.isFinite(dataMax) ? dataMax : 0);
  const allPos = d0 >= 0 && d1 > 0;
  const allNeg = d1 <= 0 && d0 < 0;
  const loCand = fixedMin !== undefined || lockLo ? lo : lo - (allPos ? 0.5 : 0.05) * range;
  const hiCand = fixedMax !== undefined || lockHi ? hi : hi + (allNeg ? 0.5 : 0.05) * range;
  // Headroom must not push a non-negative minimum below zero (Excel never does).
  const loAdj = allPos && loCand < 0 && fixedMin === undefined ? 0 : loCand;
  const hiAdj = allNeg && hiCand > 0 && fixedMax === undefined ? 0 : hiCand;

  const major = opts.majorUnit && opts.majorUnit > 0 ? opts.majorUnit : niceStep((hiAdj - loAdj) / target);
  const d = decimalsOf(major);
  const min = fixedMin !== undefined ? fixedMin : roundTo(Math.floor(roundTo(loAdj / major, 9)) * major, d);
  let max = fixedMax !== undefined ? fixedMax : roundTo(Math.ceil(roundTo(hiAdj / major, 9)) * major, d);
  if (max <= min) max = roundTo(min + major, d);
  const minor = opts.minorUnit && opts.minorUnit > 0 ? opts.minorUnit : major / 5;
  const ticks = stepTicks(min, max, major);
  const minorTicks = stepTicks(min, max, minor).filter((v) => !ticks.some((t) => Math.abs(t - v) < minor * 1e-6));
  return { min, max, major, minor, ticks, minorTicks };
}

/** Nice bounds for a log axis: whole powers of `base`; minor ticks at k·baseⁿ. Non-positive data are ignored. */
export function niceLog(
  dataMin: number,
  dataMax: number,
  base = 10,
  opts: { min?: number | null; max?: number | null } = {},
): NiceResult {
  const lg = (v: number): number => Math.log(v) / Math.log(base);
  const lo0 = dataMin > 0 && Number.isFinite(dataMin) ? dataMin : 1;
  const hi0 = dataMax > 0 && Number.isFinite(dataMax) ? dataMax : Math.max(lo0, base);
  const min = opts.min && opts.min > 0 ? opts.min : Math.pow(base, Math.floor(lg(lo0) + 1e-9));
  let max = opts.max && opts.max > 0 ? opts.max : Math.pow(base, Math.ceil(lg(hi0) - 1e-9));
  if (max <= min) max = min * base;
  const ticks: number[] = [];
  const minorTicks: number[] = [];
  for (let e = Math.floor(lg(min) + 1e-9); e <= Math.ceil(lg(max) - 1e-9); e++) {
    const p = Math.pow(base, e);
    const pv = roundTo(p, Math.max(0, -e));
    if (pv >= min * (1 - 1e-9) && pv <= max * (1 + 1e-9)) ticks.push(pv);
    for (let k = 2; k < base; k++) {
      const m = roundTo(k * p, Math.max(0, -e));
      if (m > min && m < max) minorTicks.push(m);
    }
  }
  return { min, max, major: base, minor: base, ticks, minorTicks };
}
