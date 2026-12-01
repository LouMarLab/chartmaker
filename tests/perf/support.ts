/**
 * Shared helpers of the browser performance specs: statistics and result files.
 *
 * Every measurement is written to `tests/perf/results/<name>.json` (gitignored) as
 * `{ name, budget, unit, median, p95, min, max, n, pass, note }` so `tests/perf/run.mjs` can print one table.
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

export const RESULTS_DIR = join(dirname(fileURLToPath(import.meta.url)), 'results');

/** Summary statistics of a sample (ms). */
export interface Stats {
  n: number;
  median: number;
  p95: number;
  min: number;
  max: number;
}

export function stats(xs: readonly number[]): Stats {
  const s = [...xs].sort((a, b) => a - b);
  const q = (p: number): number =>
    s[Math.min(s.length - 1, Math.max(0, Math.ceil(p * s.length) - 1))] ?? NaN;
  const r = (v: number): number => Math.round(v * 10) / 10;
  return {
    n: s.length,
    median: r(q(0.5)),
    p95: r(q(0.95)),
    min: r(s[0] ?? NaN),
    max: r(s[s.length - 1] ?? NaN),
  };
}

/** One budget line of the perf report. */
export interface PerfResult extends Partial<Stats> {
  name: string;
  /** Budget the median (or the single value) is held to. */
  budget: number;
  unit: 'ms';
  /** Single measurement (when there is no sample). */
  value?: number;
  pass: boolean;
  note?: string;
}

export function writeResult(file: string, results: PerfResult[]): void {
  mkdirSync(RESULTS_DIR, { recursive: true });
  writeFileSync(join(RESULTS_DIR, `${file}.json`), `${JSON.stringify(results, null, 2)}\n`);
}
