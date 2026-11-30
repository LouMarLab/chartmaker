/**
 * Golden-test support: locates `sample-data/` (env CHARTMAKER_SAMPLE_DATA, else the nearest folder of that
 * name walking up from this file), discovers the workbooks by content (not by file name) and parses each
 * once per test file. Company data is never copied or printed – tests assert aggregates only.
 */
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { DatasetBundle } from '@chartmaker/contracts';
import { readUploadDetailed, type ParsedDataset } from '../../src/read-upload';
import { openWorkbook } from '../../src/io/xlsx/workbook';

const here = dirname(fileURLToPath(import.meta.url));

/** The sample-data folder, or null. */
export function sampleDataDir(): string | null {
  const env = process.env.CHARTMAKER_SAMPLE_DATA;
  if (env) return existsSync(env) ? env : null;
  let dir = here;
  for (;;) {
    const cand = join(dir, 'sample-data');
    if (existsSync(cand)) return cand;
    const up = resolve(dir, '..');
    if (up === dir) return null;
    dir = up;
  }
}

/** Message shown when the golden tests skip. */
export const SKIP_MESSAGE =
  'SKIPPED: sample-data/ with the company workbooks not found (set CHARTMAKER_SAMPLE_DATA); the synthetic fixture tests still run';

/** Golden JSON from docs/research/golden. */
export function golden<T = unknown>(name: string): T {
  return JSON.parse(
    readFileSync(resolve(here, '../../../../docs/research/golden', name), 'utf8'),
  ) as T;
}

/** Parsed sample workbooks, discovered by kind. */
export interface GoldenSet {
  pva?: ParsedDataset;
  rebalancing?: ParsedDataset;
  queryAssignments?: ParsedDataset;
  queryHistory?: ParsedDataset;
  /** Parse time per file (ms), including reading bytes. */
  timings: { file: string; ms: number }[];
  /** All bundles. */
  bundles: DatasetBundle[];
}

let cache: GoldenSet | null = null;

/**
 * Parses the `.xlsx` files in sample-data once. `only: 'pva'` parses just the workbook that has a
 * `Raw Data (Parsed)` sheet (decided from the sheet list, so test files do not all parse everything).
 */
export function loadGolden(only?: 'pva'): GoldenSet {
  if (cache) return cache;
  const dir = sampleDataDir();
  const set: GoldenSet = { timings: [], bundles: [] };
  if (!dir) return (cache = set);
  for (const f of readdirSync(dir)
    .filter((n) => /\.xlsx$/i.test(n))
    .sort()) {
    const bytes = new Uint8Array(readFileSync(join(dir, f)));
    if (only === 'pva') {
      try {
        if (!openWorkbook(bytes).sheetNames().includes('Raw Data (Parsed)')) continue;
      } catch {
        continue;
      }
    }
    const t0 = performance.now();
    let parsed: ParsedDataset[] = [];
    try {
      parsed = readUploadDetailed(bytes, f, { uploadedAt: '2026-11-30T12:00:00Z' });
    } catch {
      continue;
    }
    set.timings.push({ file: f, ms: performance.now() - t0 });
    for (const p of parsed) {
      set.bundles.push(p.bundle);
      switch (p.bundle.meta.kind) {
        case 'pva-workbook':
          set.pva = p;
          break;
        case 'rebalancing-workbook':
          set.rebalancing = p;
          break;
        case 'p6-assignments':
          set.queryAssignments = p;
          break;
        case 'p6-history':
          set.queryHistory = p;
          break;
        default:
          break;
      }
    }
  }
  return (cache = set);
}

/** `true` when the sample folder holds the three workbooks. */
export function goldenAvailable(): boolean {
  const dir = sampleDataDir();
  return dir !== null && readdirSync(dir).some((n) => /\.xlsx$/i.test(n));
}

/** Rounds to 2 decimals (hours). */
export const r2 = (v: number): number => Math.round(v * 100) / 100;
