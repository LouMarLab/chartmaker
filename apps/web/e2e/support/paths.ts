/**
 * Input files of the end-to-end suites.
 *
 * Synthetic fixtures (committed, no company data) come from `fixtures/data-engine`. The real workbooks are read from
 * `CHARTMAKER_SAMPLE_DATA` (default `<repo>/sample-data`, gitignored); suites using them skip with a clear message
 * when the files are absent.
 */
import { existsSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { REPO_ROOT } from './servers';

export { REPO_ROOT };

/** Committed synthetic fixtures. */
export const FIXTURES = join(REPO_ROOT, 'fixtures', 'data-engine');

/** The three synthetic upload files (the same ones as the in-app "synthetic demo"). */
export const SYNTHETIC = {
  pva: join(FIXTURES, 'pva-mini.xlsx'),
  queries: join(FIXTURES, 'p6-queries.xlsx'),
  rebalancing: join(FIXTURES, 'rebalancing-mini.xlsx'),
} as const;

/** Directory of the real workbooks. */
export const SAMPLE_DATA_DIR = resolve(
  process.env.CHARTMAKER_SAMPLE_DATA ?? join(REPO_ROOT, 'sample-data'),
);

/** The three real workbooks (file names from SPEC §3). */
export const REAL = {
  pva: join(SAMPLE_DATA_DIR, 'Planned_vs_Actual_PSR-Hours_fixed.xlsx'),
  queries: join(SAMPLE_DATA_DIR, 'Rebalancing Dataset Queries.xlsx'),
  rebalancing: join(SAMPLE_DATA_DIR, 'Manhour_Rebalancing_S040-S042_QUARTERLY_milestones.xlsx'),
} as const;

/** `null` when every real workbook is present, else the reason to skip. */
export function realDataMissing(): string | null {
  const missing = Object.values(REAL).filter((p) => !existsSync(p));
  return missing.length
    ? `Real workbooks not found in ${SAMPLE_DATA_DIR} (set CHARTMAKER_SAMPLE_DATA to the folder holding the three company workbooks): ${missing.map((m) => m.split('/').pop()).join(', ')}`
    : null;
}
