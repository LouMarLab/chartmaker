/**
 * "Reconcile datasets" page model (QA 2026-12-02 improvement idea 4): which uploads can be compared table by table,
 * the default pair, the filters / sort of the diff table and the export rows. Pure functions; the comparison itself
 * runs in the worker (`reconcileDatasets`, built on `@chartmaker/checks`' `reconcileTable`).
 */
import type { CanonicalTableName, DatasetMeta, ExportRowsResult, QueryResult, Scalar } from '@chartmaker/contracts';
import { RECONCILE_KEYS, type ReconcileBreakdown, type ReconcileGroup, type ReconcileResult, type ReconcileTable } from '@chartmaker/checks';
import { tableRowOrder, type TableSort } from '../lib/tableRows';
import type { DiffFilters } from './store';

/** Tables the page can compare, in display order. */
export const RECONCILE_TABLES: readonly ReconcileTable[] = ['fact_assignment', 'fact_history', 'fact_weekly', 'fact_psr'];

/** A table and the uploads that carry rows of it. */
export interface ComparableTable {
  table: ReconcileTable;
  /** Display name (`P6 assignments`). */
  label: string;
  /** Datasets with rows in the table, oldest upload first. */
  datasets: DatasetMeta[];
  /** At least two uploads carry it. */
  comparable: boolean;
}

/** Upload order (oldest first); at an equal time the Rebalancing workbook first, then by name. */
function byUpload(a: DatasetMeta, b: DatasetMeta): number {
  if (a.uploadedAt !== b.uploadedAt) return a.uploadedAt < b.uploadedAt ? -1 : 1;
  const wa = a.kind === 'rebalancing-workbook' ? 0 : 1;
  const wb = b.kind === 'rebalancing-workbook' ? 0 : 1;
  return wa - wb || a.name.localeCompare(b.name);
}

/** Per table, the loaded datasets that carry its rows. */
export function comparableTables(datasets: readonly DatasetMeta[]): ComparableTable[] {
  return RECONCILE_TABLES.map((table) => {
    const ds = datasets.filter((d) => (d.rowCounts[table as CanonicalTableName] ?? 0) > 0).sort(byUpload);
    return { table, label: RECONCILE_KEYS[table].table, datasets: ds, comparable: ds.length >= 2 };
  });
}

/** The pair shown first: the two oldest uploads (A = the earlier one, B = the later one). */
export function defaultPair(t: ComparableTable): [string, string] | null {
  return t.datasets.length >= 2 ? [t.datasets[0]!.id, t.datasets[1]!.id] : null;
}

export { NO_FILTERS, type DiffFilters } from './store';

/** Rows of the reconciliation that pass the filters (before search and sort). */
export function filterDiffRows(r: ReconcileResult, f: DiffFilters): Record<string, Scalar>[] {
  return r.rows.filter((row) => {
    if (f.change && row.change !== f.change) return false;
    if (f.team && String(row.team ?? '') !== f.team) return false;
    if (f.project && String(row.project ?? '') !== f.project) return false;
    if (f.field && !String(row.fields ?? '').split(', ').includes(f.field)) return false;
    return true;
  });
}

/** Filtered, searched and sorted rows (indices into `rows`), using the app's table order (natural sort, blanks last). */
export function diffRowOrder(r: ReconcileResult, rows: readonly Record<string, Scalar>[], query: string, sort: TableSort): number[] {
  const columns = r.columns.map((c) => rows.map((row) => row[c.name] ?? null));
  return tableRowOrder(columns, rows.length, query, sort);
}

/** The rows as an export table (columns in display order, header labels). */
export function diffExportRows(r: ReconcileResult, rows: readonly Record<string, Scalar>[]): { data: ExportRowsResult; labels: Record<string, string> } {
  return {
    data: { columns: r.columns.map((c) => c.name), rows: rows.map((row) => r.columns.map((c) => row[c.name] ?? null)) },
    labels: Object.fromEntries(r.columns.map((c) => [c.name, c.label])),
  };
}

/** Numeric field labels and their column names (`Remaining Hrs` → `remaining`), from the result's columns. */
export function numericFields(r: ReconcileResult): { label: string; name: string }[] {
  return r.columns
    .filter((c) => c.name.endsWith('Delta'))
    .map((c) => ({ name: c.name.slice(0, -'Delta'.length), label: c.label.replace(/^Δ /, '').replace(/ \(B − A\)$/, '') }));
}

/** A breakdown as a pivot-like table for the Excel export (`Team`, only in A, only in B, changed, Δ per field). */
export function breakdownTable(r: ReconcileResult, groups: readonly ReconcileGroup[], by: 'team' | 'project'): QueryResult {
  const nums = numericFields(r);
  const keyLabel = r.columns.find((c) => c.name === by)?.label ?? by;
  return {
    fields: [
      { name: by, type: 'string', role: 'dimension', label: keyLabel },
      { name: 'onlyInA', type: 'number', role: 'measure', unit: 'count', label: 'Only in A' },
      { name: 'onlyInB', type: 'number', role: 'measure', unit: 'count', label: 'Only in B' },
      { name: 'changed', type: 'number', role: 'measure', unit: 'count', label: 'Changed' },
      ...nums.map((n) => ({ name: `${n.name}Delta`, type: 'number' as const, role: 'measure' as const, unit: 'hours' as const, label: `Δ ${n.label} (B − A)` })),
    ],
    columns: [
      groups.map((g) => g.key || '–'),
      Float64Array.from(groups.map((g) => g.onlyInA)),
      Float64Array.from(groups.map((g) => g.onlyInB)),
      Float64Array.from(groups.map((g) => g.changed)),
      ...nums.map((n) => Float64Array.from(groups.map((g) => g.deltas[n.name] ?? 0))),
    ],
    rowCount: groups.length,
    matchedRows: groups.reduce((s, g) => s + g.onlyInA + g.onlyInB + g.changed, 0),
  };
}

/** The summary as a table for the Excel export: per compared field, rows that differ and the totals of A and B. */
export function summaryTable(r: ReconcileResult): QueryResult {
  const s = r.summary;
  const labels = Object.keys(s.differing);
  const total = (l: string, side: 'a' | 'b'): number => s.totals[l]?.[side] ?? Number.NaN;
  return {
    fields: [
      { name: 'field', type: 'string', role: 'dimension', label: 'Field' },
      { name: 'differing', type: 'number', role: 'measure', unit: 'count', label: 'Rows in both that differ' },
      { name: 'totalA', type: 'number', role: 'measure', unit: 'hours', label: 'Total A' },
      { name: 'totalB', type: 'number', role: 'measure', unit: 'hours', label: 'Total B' },
      { name: 'delta', type: 'number', role: 'measure', unit: 'hours', label: 'Δ (B − A)' },
    ],
    columns: [
      labels,
      Float64Array.from(labels.map((l) => s.differing[l] ?? 0)),
      Float64Array.from(labels.map((l) => total(l, 'a'))),
      Float64Array.from(labels.map((l) => total(l, 'b'))),
      Float64Array.from(labels.map((l) => total(l, 'b') - total(l, 'a'))),
    ],
    rowCount: labels.length,
    matchedRows: s.onlyInA + s.onlyInB + s.changedKeys,
  };
}

/** Distinct values of a column among the differing rows, in the breakdown's order. */
export function groupKeys(b: ReconcileBreakdown, by: 'team' | 'project'): string[] {
  return (by === 'team' ? b.byTeam : b.byProject).map((g) => g.key);
}
