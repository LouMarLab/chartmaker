/** Client-side search and sort of a columnar result for the Data page's dataset table (CM-23). */
import { fmtValue } from './format';

/** Sort state of the dataset table: column index and direction, or none (source order). */
export type TableSort = { col: number; dir: 'asc' | 'desc' } | null;

const collator = new Intl.Collator('en', { numeric: true, sensitivity: 'base' });

const blank = (v: unknown): boolean => v === null || v === undefined || v === '' || (typeof v === 'number' && Number.isNaN(v));

/**
 * Row order for the table: the rows whose formatted cells contain `query` (case-insensitive), sorted by one column
 * (numbers numerically, text naturally so "6100" sorts after "690", blanks last in either direction; ties keep the
 * source order).
 */
export function tableRowOrder(columns: readonly ArrayLike<unknown>[], rowCount: number, query: string, sort: TableSort): number[] {
  const q = query.trim().toLowerCase();
  let idx = Array.from({ length: rowCount }, (_, i) => i);
  if (q) idx = idx.filter((i) => columns.some((c) => fmtValue(c[i]).toLowerCase().includes(q)));
  const col = sort ? columns[sort.col] : undefined;
  if (sort && col) {
    const sign = sort.dir === 'asc' ? 1 : -1;
    idx.sort((a, b) => {
      const va = col[a];
      const vb = col[b];
      const ba = blank(va);
      const bb = blank(vb);
      if (ba || bb) return ba === bb ? a - b : ba ? 1 : -1;
      const r = typeof va === 'number' && typeof vb === 'number' ? va - vb : collator.compare(String(va), String(vb));
      return r === 0 ? a - b : r * sign;
    });
  }
  return idx;
}
