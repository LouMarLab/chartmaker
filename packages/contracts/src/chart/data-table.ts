/**
 * The small columnar table the chart engine consumes. Query results from the data engine are converted to this
 * shape (it is transferable between worker and UI thread: number columns may be `Float64Array`s).
 *
 * Conventions:
 * - `date` columns hold epoch milliseconds (UTC). ISO week keys (`"2026-W14"`) are `string` columns with the
 *   semantic `isoWeek`; the engine parses them when a date axis is requested.
 * - Missing values are `null` (or `NaN` in a numeric typed array). The string `"#N/A"` is treated as missing.
 *
 * @packageDocumentation
 */

/** Logical value type of a field. */
export type FieldType = 'number' | 'string' | 'date' | 'boolean';

/** A single cell value. Dates are epoch milliseconds. */
export type CellValue = number | string | boolean | null;

/** Where a row came from (file, sheet, cell/range) for the "Show source" affordance. */
export interface DatumSourceRef {
  file?: string;
  sheet?: string;
  /** A1-style cell or range, e.g. `"D14"` or `"D14:D20"`. */
  cell?: string;
  /** Free-form row identifier when no cell applies. */
  row?: string | number;
  /**
   * Every source cell behind an aggregated datum (the first one is repeated in `file`/`sheet`/`cell`). Absent when
   * the datum comes from a single source row.
   */
  refs?: DatumSourceRef[];
  /** `true` when `refs` was capped (very large groups). */
  truncated?: boolean;
}

/** Describes one column. */
export interface DataField {
  /** Column name as present in `columns`. */
  name: string;
  type: FieldType;
  /** Semantic name (e.g. `team`, `isoWeek`, `planned`) used by specs to bind independent of column naming. */
  semantic?: string;
  /** Human label, e.g. "Planned hours". */
  label?: string;
  /** Excel-style number/date format hint, e.g. `"#,##0"`. */
  format?: string;
  /** Unit label, e.g. `"h"`. */
  unit?: string;
}

/** Columnar table: `columns[field.name]` holds one value per row. */
export interface DataTable {
  fields: DataField[];
  columns: Record<string, ArrayLike<CellValue>>;
  /** Optional per-row source references (same length as the columns). */
  sourceRefs?: ArrayLike<DatumSourceRef | null>;
}
