/**
 * Largest-Triangle-Three-Buckets downsampling (Steinarsson 2013) for long line series (50k points →
 * a few thousand) that keeps the visual shape: first and last points are always kept.
 *
 * @packageDocumentation
 */

/** Downsampled series and the indices of the kept source points. */
export interface LttbResult {
  x: Float64Array;
  y: Float64Array;
  indices: Int32Array;
}

/**
 * Downsamples `(xs[i], ys[i])` to at most `threshold` points. Points with a non-finite y are skipped.
 * When `threshold` ≥ the number of points (or < 3) the finite points are returned unchanged.
 */
export function lttb(xs: ArrayLike<number>, ys: ArrayLike<number>, threshold: number): LttbResult {
  const idx: number[] = [];
  for (let i = 0; i < Math.min(xs.length, ys.length); i++) {
    if (Number.isFinite(ys[i]!) && Number.isFinite(xs[i]!)) idx.push(i);
  }
  const n = idx.length;
  const pick = (sel: number[]): LttbResult => ({
    x: Float64Array.from(sel, (i) => xs[i]!),
    y: Float64Array.from(sel, (i) => ys[i]!),
    indices: Int32Array.from(sel),
  });
  if (threshold >= n || threshold < 3) return pick(idx);
  const out: number[] = [idx[0]!];
  const every = (n - 2) / (threshold - 2);
  let a = 0;
  for (let b = 0; b < threshold - 2; b++) {
    const avgStart = Math.floor((b + 1) * every) + 1;
    const avgEnd = Math.min(Math.floor((b + 2) * every) + 1, n);
    let avgX = 0;
    let avgY = 0;
    const len = avgEnd - avgStart;
    for (let k = avgStart; k < avgEnd; k++) {
      avgX += xs[idx[k]!]!;
      avgY += ys[idx[k]!]!;
    }
    if (len > 0) {
      avgX /= len;
      avgY /= len;
    } else {
      avgX = xs[idx[n - 1]!]!;
      avgY = ys[idx[n - 1]!]!;
    }
    const rangeStart = Math.floor(b * every) + 1;
    const rangeEnd = Math.floor((b + 1) * every) + 1;
    const ax = xs[idx[a]!]!;
    const ay = ys[idx[a]!]!;
    let maxArea = -1;
    let next = rangeStart;
    for (let k = rangeStart; k < rangeEnd; k++) {
      const area = Math.abs((ax - avgX) * (ys[idx[k]!]! - ay) - (ax - xs[idx[k]!]!) * (avgY - ay));
      if (area > maxArea) {
        maxArea = area;
        next = k;
      }
    }
    out.push(idx[next]!);
    a = next;
  }
  out.push(idx[n - 1]!);
  return pick(out);
}
