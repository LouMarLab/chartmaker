/**
 * Display labels for loaded datasets (CM-09): the dataset name without the repeated file name, plus the upload time,
 * so two uploads of the same file are told apart in every dataset picker. The full label (with kind and file) goes
 * in the `title` tooltip.
 */
import type { CanonicalTableName, DatasetKind, DatasetMeta, TableRowCounts } from '@chartmaker/contracts';
import { fmtInt } from './format';

const pad = (n: number): string => String(n).padStart(2, '0');

/** Upload time as `HH:MM:SS` in the viewer's local time (`uploadedAt` is an ISO date-time). */
export function uploadTime(uploadedAt: string): string {
  const d = new Date(uploadedAt);
  if (Number.isNaN(d.getTime())) return uploadedAt;
  return `${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
}

/** Upload date and time as `YYYY-MM-DD HH:MM:SS` (local). */
export function uploadDateTime(uploadedAt: string): string {
  const d = new Date(uploadedAt);
  if (Number.isNaN(d.getTime())) return uploadedAt;
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${uploadTime(uploadedAt)}`;
}

/** Dataset name without the trailing ` (file name)` the reader adds. */
export function shortName(d: Pick<DatasetMeta, 'name' | 'fileName'>): string {
  const suffix = ` (${d.fileName})`;
  return d.name.endsWith(suffix) ? d.name.slice(0, -suffix.length) : d.name;
}

/**
 * `Query2 · data date 2026-11-15 · uploaded 15:17:03`. With `all` (the loaded datasets), the file name is added when
 * another dataset from a different file has the same name (an original and a modified copy of a workbook).
 */
export function datasetLabel(d: Pick<DatasetMeta, 'name' | 'fileName' | 'uploadedAt'>, all: readonly Pick<DatasetMeta, 'name' | 'fileName'>[] = []): string {
  const name = shortName(d);
  const clash = all.some((o) => o.fileName !== d.fileName && shortName(o) === name);
  return `${name}${clash ? ` · ${d.fileName}` : ''} · uploaded ${uploadTime(d.uploadedAt)}`;
}

/** Full tooltip: name, kind, file and upload date-time. */
export function datasetTitle(d: Pick<DatasetMeta, 'name' | 'fileName' | 'uploadedAt' | 'kind'>, kindLabels: Record<DatasetKind, string>): string {
  return `${shortName(d)} – ${kindLabels[d.kind]} – file ${d.fileName}, uploaded ${uploadDateTime(d.uploadedAt)}`;
}


const FACT_TABLES: readonly CanonicalTableName[] = ['fact_weekly', 'fact_psr', 'fact_assignment', 'fact_history'];

/**
 * Row counts of a dataset (CM-10): `source` = fact rows read from the sheets (what "Rows" shows); `dimensions` =
 * rows of the derived dimension tables (teams, projects, weeks, WBS), shown in the tooltip only.
 */
export function datasetRows(counts: TableRowCounts): { source: number; dimensions: number; detail: string } {
  let source = 0;
  let dimensions = 0;
  const facts: string[] = [];
  const dims: string[] = [];
  for (const [t, n] of Object.entries(counts) as [CanonicalTableName, number | undefined][]) {
    if (!n || t === 'rebalancing_inputs') continue;
    if (FACT_TABLES.includes(t)) {
      source += n;
      facts.push(`${t} ${fmtInt(n)}`);
    } else {
      dimensions += n;
      dims.push(`${t} ${fmtInt(n)}`);
    }
  }
  const detail = `Source rows (facts): ${facts.join(', ') || 'none'}. Plus ${fmtInt(dimensions)} dimension rows derived from them${dims.length ? ` (${dims.join(', ')})` : ''}.`;
  return { source, dimensions, detail };
}
