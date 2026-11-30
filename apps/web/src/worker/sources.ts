/** Source roles of datasets (shared by the worker and the UI; no engine imports). */
import type { DatasetKind } from '@chartmaker/contracts';

/** Source role of a dataset kind: Planned vs Actual / PSR, or P6 (assignments + history). */
export type SourceRole = 'pva' | 'p6';

/** Role of a dataset kind. */
export function roleOf(kind: DatasetKind): SourceRole {
  return kind === 'pva-workbook' || kind === 'psr-raw' ? 'pva' : 'p6';
}

/** Upload unit of a dataset (a Queries export yields two datasets from one upload). */
export function unitOf(meta: { fileName: string; uploadedAt: string }): string {
  return `${meta.fileName}|${meta.uploadedAt}`;
}
