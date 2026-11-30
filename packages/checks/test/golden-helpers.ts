/**
 * Shared setup of the golden tests: locate sample-data (company data, never committed) and the data engine's
 * `readUpload`. Both may be absent – the golden tests then skip with a clear message, and their synthetic twins
 * (test/fixtures.test.ts) still run.
 */
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { DatasetBundle } from '@chartmaker/contracts';

/** Signature of `readUpload` exported by `@chartmaker/data-engine`. */
export type ReadUpload = (
  bytes: Uint8Array,
  fileName: string,
  opts: { uploadedAt: string },
) => DatasetBundle[];

/** `CHARTMAKER_SAMPLE_DATA`, else the first `sample-data/` folder walking up from this file. */
export function sampleDataDir(): string | null {
  const env = process.env.CHARTMAKER_SAMPLE_DATA;
  if (env) return existsSync(env) ? env : null;
  let dir = dirname(fileURLToPath(import.meta.url));
  for (;;) {
    const candidate = join(dir, 'sample-data');
    if (existsSync(candidate)) return candidate;
    const up = resolve(dir, '..');
    if (up === dir) return null;
    dir = up;
  }
}

/** `readUpload` when the data engine exports it, else `null`. */
export async function loadReadUpload(): Promise<ReadUpload | null> {
  try {
    const mod = (await import('@chartmaker/data-engine')) as Record<string, unknown>;
    return typeof mod.readUpload === 'function' ? (mod.readUpload as ReadUpload) : null;
  } catch {
    return null;
  }
}

/** Why the golden tests cannot run (or `null` when they can). */
export function skipReason(
  readUpload: ReadUpload | null,
  dir: string | null,
  files: string[],
): string | null {
  if (!readUpload)
    return 'SKIPPED: @chartmaker/data-engine does not export readUpload';
  if (!dir)
    return 'SKIPPED: sample-data not found (set CHARTMAKER_SAMPLE_DATA to the sample-data folder)';
  const missing = files.filter((f) => !existsSync(join(dir, f)));
  return missing.length ? `SKIPPED: ${missing.join(', ')} not found in ${dir}` : null;
}

/** Parses one sample file with the data engine. */
export function upload(
  readUpload: ReadUpload,
  dir: string,
  file: string,
  uploadedAt: string,
): DatasetBundle[] {
  return readUpload(new Uint8Array(readFileSync(join(dir, file))), file, { uploadedAt });
}

/** A golden JSON file from docs/research/golden. */
export function golden<T>(name: string): T {
  return JSON.parse(
    readFileSync(new URL(`../../../docs/research/golden/${name}`, import.meta.url), 'utf8'),
  ) as T;
}

/** The bundles carrying a table. */
export function withTable(
  bundles: readonly DatasetBundle[],
  table: 'fact_weekly' | 'fact_assignment' | 'fact_history' | 'fact_psr',
): DatasetBundle[] {
  return bundles.filter((b) => (b.tables[table]?.length ?? 0) > 0);
}
