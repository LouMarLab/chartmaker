/**
 * Pure numeric building blocks of the transforms: stacking, cumulative sums, rolling windows, binning and
 * Largest-Triangle-Three-Buckets downsampling. They work on plain arrays so plugins can reuse them.
 *
 * @packageDocumentation
 */
import { sampleStdev } from '../stats/regression.js';

/** Stacked extent of one value. */
export interface StackedValue {
  /** Lower edge. */
  y0: number;
  /** Upper edge (y0 + value, or the normalised share for `expand`). */
  y1: number;
}

/**
 * Stacks `matrix[series][category]`. Positive values stack upwards from 0 and negative values downwards
 * separately (Excel behaviour). `expand` divides by Σ|v| per category (100 % stacked, AL-41). Missing values
 * occupy no height (`y0 = y1` at the current top) and stay `null` in the output.
 */
export function stackMatrix(
  matrix: readonly (readonly (number | null)[])[],
  offset: 'zero' | 'expand' = 'zero',
): (StackedValue | null)[][] {
  const nCat = Math.max(0, ...matrix.map((r) => r.length));
  const out: (StackedValue | null)[][] = matrix.map(() => new Array<StackedValue | null>(nCat).fill(null));
  for (let c = 0; c < nCat; c++) {
    let total = 0;
    if (offset === 'expand') for (const row of matrix) total += Math.abs(row[c] ?? 0);
    const k = offset === 'expand' ? (total === 0 ? 0 : 1 / total) : 1;
    let pos = 0;
    let neg = 0;
    matrix.forEach((row, s) => {
      const v = row[c];
      if (v === null || v === undefined || !Number.isFinite(v)) return;
      const scaled = v * k;
      const target = out[s] as (StackedValue | null)[];
      if (scaled >= 0) {
        target[c] = { y0: pos, y1: pos + scaled };
        pos += scaled;
      } else {
        target[c] = { y0: neg, y1: neg + scaled };
        neg += scaled;
      }
    });
  }
  return out;
}

/** Running sum; missing values keep the running total (they are treated as 0) but stay missing in the output. */
export function cumulativeSum(values: readonly (number | null)[]): (number | null)[] {
  let s = 0;
  return values.map((v) => {
    if (v === null) return null;
    s += v;
    return s;
  });
}

/** Trailing rolling window aggregate. Leading incomplete windows are `null` unless `partial`. */
export function rollingWindow(
  values: readonly (number | null)[],
  window: number,
  op: 'mean' | 'sum' | 'min' | 'max' = 'mean',
  partial = false,
): (number | null)[] {
  const w = Math.max(1, Math.round(window));
  return values.map((_, i) => {
    if (!partial && i < w - 1) return null;
    const slice = values.slice(Math.max(0, i - w + 1), i + 1).filter((v): v is number => v !== null);
    if (slice.length === 0) return null;
    switch (op) {
      case 'sum':
        return slice.reduce((a, b) => a + b, 0);
      case 'min':
        return Math.min(...slice);
      case 'max':
        return Math.max(...slice);
      default:
        return slice.reduce((a, b) => a + b, 0) / slice.length;
    }
  });
}

/** Histogram bin definition. */
export interface Bins {
  start: number;
  width: number;
  count: number;
  /** Bin index per input value (null for missing). */
  index: (number | null)[];
}

/**
 * Bins values Excel-style (AL-30): automatic width by Scott's rule `3.5·s/n^(1/3)`, bins start at min; first bin
 * `[min, min+h]`, later bins `(a, a+h]`.
 */
export function binValues(values: readonly (number | null)[], opts: { binWidth?: number; binCount?: number } = {}): Bins {
  const v = values.filter((x): x is number => x !== null && Number.isFinite(x));
  const min = v.length ? Math.min(...v) : 0;
  const max = v.length ? Math.max(...v) : 0;
  let width: number;
  if (opts.binWidth && opts.binWidth > 0) width = opts.binWidth;
  else if (opts.binCount && opts.binCount > 0) width = (max - min) / opts.binCount || 1;
  else {
    const s = sampleStdev(v);
    width = s > 0 ? (3.5 * s) / Math.cbrt(v.length) : 1;
  }
  const count = Math.max(1, Math.ceil((max - min) / width - 1e-9));
  const index = values.map((x) => {
    if (x === null || !Number.isFinite(x)) return null;
    if (x <= min) return 0;
    return Math.min(count - 1, Math.ceil((x - min) / width - 1e-9) - 1);
  });
  return { start: min, width, count, index };
}

/**
 * Largest-Triangle-Three-Buckets downsampling (Steinarsson 2013). Returns the indices of the kept points
 * (always including first and last). Input must be sorted by x; missing points are skipped.
 */
export function lttb(xs: readonly number[], ys: readonly (number | null)[], threshold: number): number[] {
  const valid: number[] = [];
  for (let i = 0; i < xs.length; i++) if (ys[i] !== null && Number.isFinite(ys[i] as number)) valid.push(i);
  const n = valid.length;
  if (threshold >= n || threshold < 3) return valid;
  const out: number[] = [valid[0] as number];
  const bucket = (n - 2) / (threshold - 2);
  let a = 0;
  for (let b = 0; b < threshold - 2; b++) {
    const nextStart = Math.floor((b + 1) * bucket) + 1;
    const nextEnd = Math.min(n, Math.floor((b + 2) * bucket) + 1);
    let avgX = 0;
    let avgY = 0;
    for (let j = nextStart; j < nextEnd; j++) {
      const idx = valid[j] as number;
      avgX += xs[idx] as number;
      avgY += ys[idx] as number;
    }
    const len = Math.max(1, nextEnd - nextStart);
    avgX /= len;
    avgY /= len;
    const start = Math.floor(b * bucket) + 1;
    const end = Math.floor((b + 1) * bucket) + 1;
    const ai = valid[a] as number;
    const ax = xs[ai] as number;
    const ay = ys[ai] as number;
    let best = -1;
    let bestArea = -1;
    for (let j = start; j < end; j++) {
      const idx = valid[j] as number;
      const area = Math.abs((ax - avgX) * ((ys[idx] as number) - ay) - (ax - (xs[idx] as number)) * (avgY - ay));
      if (area > bestArea) {
        bestArea = area;
        best = j;
      }
    }
    out.push(valid[best] as number);
    a = best;
  }
  out.push(valid[n - 1] as number);
  return out;
}
