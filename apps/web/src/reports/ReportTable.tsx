/**
 * Report `table` items (m7): an aggregated query (the item's `TableVisualSpec`) shown as a compact HTML table in the
 * preview; the rows shown are registered for the PDF / PowerPoint exporters so the export matches the preview.
 */
import { useEffect, useState, type ReactElement } from 'react';
import type { FilterClause, QueryResult, TableVisualSpec } from '@chartmaker/contracts';
import { getEngine } from '../integration/engineClient';
import { datasetFor } from '../templates/useTemplateData';
import { useSession } from '../state/sessionStore';
import { fmtValue } from '../lib/format';

/** Rows of table items as shown (read by report exports). */
export const tableRegistry = new Map<string, { columns: string[]; rows: (string | number | boolean | null)[][]; numeric: boolean[] }>();

/** Rows cap of a printed table (the rest are summarised by the exporter). */
const MAX_ROWS = 200;

/** Converts a query result to header + rows (exported for tests). */
export function tableRows(r: QueryResult): { columns: string[]; rows: (string | number | boolean | null)[][]; numeric: boolean[] } {
  const columns = r.fields.map((f) => f.label ?? f.name);
  const numeric = r.fields.map((f) => f.type === 'number');
  const rows: (string | number | boolean | null)[][] = [];
  for (let i = 0; i < Math.min(r.rowCount, MAX_ROWS); i++) {
    rows.push(
      r.fields.map((f, c) => {
        const col = r.columns[c] as ArrayLike<string | number | boolean | null> | undefined;
        const v = col?.[i] ?? null;
        return typeof v === 'number' && (Number.isNaN(v) || f.nullMask?.[i]) ? null : v;
      }),
    );
  }
  return { columns, rows, numeric };
}

/** A report table item. */
export function ReportTable({ id, spec, filters, title }: { id: string; spec: TableVisualSpec; filters: FilterClause[]; title?: string | undefined }): ReactElement {
  const datasets = useSession((s) => s.datasets);
  const activeId = useSession((s) => s.activeDatasetId);
  const dataset = datasetFor(spec.table, datasets, activeId);
  const [data, setData] = useState<ReturnType<typeof tableRows> | null>(null);
  const key = JSON.stringify([spec, filters, dataset?.id]);
  useEffect(() => {
    if (!dataset) return;
    let cancel = false;
    void getEngine()
      .query({ datasetIds: [dataset.id], table: spec.table, filters: [...filters, ...(spec.filters ?? [])], groupBy: spec.groupBy, measures: spec.measures, ...(spec.sort ? { sort: spec.sort } : {}), ...(spec.topN ? { topN: spec.topN } : {}), limit: spec.limit ?? MAX_ROWS })
      .then((r) => {
        if (cancel) return;
        const t = tableRows(r);
        tableRegistry.set(id, t);
        setData(t);
      })
      .catch(() => !cancel && setData(null));
    return () => {
      cancel = true;
    };
  }, [key, id]);
  useEffect(() => () => void tableRegistry.delete(id), [id]);
  if (!dataset) return <p className="xs muted">Load data to see this table.</p>;
  if (!data) return <div className="skeleton" role="status" aria-label="Loading table" style={{ height: 40 }} />;
  return (
    <div className="table-wrap spec-table dense" tabIndex={0} role="region" aria-label={title ?? 'Table'}>
      <table className="table">
        <thead>
          <tr>
            {data.columns.map((c, i) => (
              <th key={i} scope="col" className={data.numeric[i] ? 'num' : undefined}>
                {c}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {data.rows.map((r, ri) => (
            <tr key={ri}>
              {r.map((v, ci) => (
                <td key={ci} className={data.numeric[ci] ? 'num' : undefined}>
                  {fmtValue(v)}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
