/**
 * Working table used inside the engine: an immutable columnar table with field lookup by semantic name, column
 * name or label (see {@link findField}). Transforms return new tables; columns are shared where unchanged.
 *
 * @packageDocumentation
 */
import type { CellValue, DataField, DataTable, DatumSourceRef, FieldType } from '@chartmaker/contracts';
import { parseDateValue } from '../format/dates.js';

/** Normalises a name for loose matching: lower case, alphanumerics only. */
export function normaliseName(s: string): string {
  return s.toLowerCase().replace(/[^a-z0-9]/g, '');
}

/** Finds a field by exact column name, exact semantic, then case/punctuation-insensitive name/semantic/label. */
export function findField(fields: readonly DataField[], ref: string): DataField | undefined {
  const exact = fields.find((f) => f.name === ref) ?? fields.find((f) => f.semantic === ref);
  if (exact) return exact;
  const n = normaliseName(ref);
  if (!n) return undefined;
  return fields.find(
    (f) =>
      normaliseName(f.name) === n ||
      (f.semantic !== undefined && normaliseName(f.semantic) === n) ||
      (f.label !== undefined && normaliseName(f.label) === n),
  );
}

/** Maximum source cells kept per merged datum (the rest are counted as truncated). */
export const MAX_MERGED_REFS = 200;

/**
 * Merges the source references of several rows into one: the first ref's file/sheet/cell stay on top and every
 * distinct cell is listed in `refs` (capped at {@link MAX_MERGED_REFS}). Returns `undefined` when no row has a ref.
 */
export function mergeSourceRefs(list: readonly (DatumSourceRef | null | undefined)[]): DatumSourceRef | undefined {
  const flat: DatumSourceRef[] = [];
  let truncated = false;
  const seen = new Set<string>();
  for (const r of list) {
    if (!r) continue;
    if (r.truncated) truncated = true;
    for (const one of r.refs?.length ? r.refs : [r]) {
      const k = `${one.file ?? ''}|${one.sheet ?? ''}|${one.cell ?? ''}|${one.row ?? ''}`;
      if (seen.has(k)) continue;
      seen.add(k);
      if (flat.length >= MAX_MERGED_REFS) {
        truncated = true;
        continue;
      }
      const { refs: _r, truncated: _t, ...plain } = one;
      flat.push(plain);
    }
  }
  const first = flat[0];
  if (!first) return undefined;
  if (flat.length === 1 && !truncated) return first;
  return { ...first, refs: flat, ...(truncated ? { truncated: true } : {}) };
}

/** True for values treated as missing: null/undefined, NaN, empty string and `#N/A`. */
export function isMissing(v: CellValue | undefined): boolean {
  return v === null || v === undefined || (typeof v === 'number' && Number.isNaN(v)) || v === '' || v === '#N/A';
}

/** Converts a cell to a finite number or `null`. Numeric strings and booleans convert; dates are ms. */
export function toNumber(v: CellValue | undefined): number | null {
  if (isMissing(v)) return null;
  if (typeof v === 'number') return Number.isFinite(v) ? v : null;
  if (typeof v === 'boolean') return v ? 1 : 0;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
}

/** Converts a cell to epoch ms (dates, ISO strings, ISO week keys) or `null`. */
export function toDateMs(v: CellValue | undefined): number | null {
  if (isMissing(v) || typeof v === 'boolean') return null;
  return parseDateValue(v);
}

/** Stable string key of a cell (category keys, group keys). */
export function cellKey(v: CellValue | undefined): string {
  if (isMissing(v)) return '';
  return String(v);
}

/** Total order on cells: missing last, numbers numerically, then strings by code units (deterministic). */
export function compareCells(a: CellValue | undefined, b: CellValue | undefined): number {
  const ma = isMissing(a);
  const mb = isMissing(b);
  if (ma || mb) return ma === mb ? 0 : ma ? 1 : -1;
  if (typeof a === 'number' && typeof b === 'number') return a - b;
  const sa = String(a);
  const sb = String(b);
  return sa < sb ? -1 : sa > sb ? 1 : 0;
}

/** Immutable columnar table. */
export class WorkTable {
  readonly fields: readonly DataField[];
  readonly columns: ReadonlyMap<string, readonly CellValue[]>;
  readonly sourceRefs: readonly (DatumSourceRef | null)[] | undefined;
  readonly rowCount: number;

  constructor(
    fields: readonly DataField[],
    columns: ReadonlyMap<string, readonly CellValue[]>,
    sourceRefs?: readonly (DatumSourceRef | null)[],
  ) {
    this.fields = fields;
    this.columns = columns;
    this.sourceRefs = sourceRefs;
    let n = 0;
    for (const c of columns.values()) n = Math.max(n, c.length);
    this.rowCount = n;
  }

  /** Builds a working table from the contract `DataTable` (copies typed arrays to plain arrays). */
  static from(table: DataTable): WorkTable {
    const cols = new Map<string, CellValue[]>();
    for (const f of table.fields) {
      const src = table.columns[f.name];
      cols.set(f.name, src ? Array.from(src, (v) => (typeof v === 'number' && Number.isNaN(v) ? null : v)) : []);
    }
    return new WorkTable(table.fields, cols, table.sourceRefs ? Array.from(table.sourceRefs) : undefined);
  }

  /** Field for a reference (semantic, name or label). */
  field(ref: string): DataField | undefined {
    return findField(this.fields, ref);
  }

  /** Column values for a reference, or `undefined` when the field is missing. */
  col(ref: string): readonly CellValue[] | undefined {
    const f = this.field(ref);
    return f ? (this.columns.get(f.name) ?? []) : undefined;
  }

  /** Numeric column (missing → null). */
  numbers(ref: string): (number | null)[] | undefined {
    const f = this.field(ref);
    const c = this.col(ref);
    if (!f || !c) return undefined;
    return c.map((v) => (f.type === 'date' ? toDateMs(v) : toNumber(v)));
  }

  /** Returns a table with only the given rows, in the given order. */
  select(indices: readonly number[]): WorkTable {
    const cols = new Map<string, CellValue[]>();
    for (const [name, c] of this.columns) cols.set(name, indices.map((i) => c[i] ?? null));
    const refs = this.sourceRefs ? indices.map((i) => this.sourceRefs?.[i] ?? null) : undefined;
    return new WorkTable(this.fields, cols, refs);
  }

  /** Returns a table with a column added or replaced (keeps the field's semantic when replacing). */
  withColumn(name: string, values: readonly CellValue[], type: FieldType, label?: string): WorkTable {
    const existing = this.fields.find((f) => f.name === name);
    const field: DataField = existing
      ? { ...existing, type }
      : { name, type, ...(label !== undefined ? { label } : {}) };
    const fields = existing ? this.fields.map((f) => (f.name === name ? field : f)) : [...this.fields, field];
    const cols = new Map(this.columns);
    cols.set(name, values);
    return new WorkTable(fields, cols, this.sourceRefs);
  }

  /** Converts back to the contract shape. */
  toDataTable(): DataTable {
    const columns: Record<string, CellValue[]> = {};
    for (const f of this.fields) columns[f.name] = [...(this.columns.get(f.name) ?? [])];
    return { fields: [...this.fields], columns, ...(this.sourceRefs ? { sourceRefs: [...this.sourceRefs] } : {}) };
  }
}
