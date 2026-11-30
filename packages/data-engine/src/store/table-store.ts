/**
 * One canonical table of one dataset in columnar form. Columns are built lazily from the row objects
 * on first use (a 200k-row column builds in a few milliseconds) and cached; derived (lookup) columns are
 * cached separately and dropped when the team master or overrides change.
 *
 * @packageDocumentation
 */
import type { CanonicalTableName, SourceRef } from '@chartmaker/contracts';
import { encodeCat, encodeNum, type Column } from './column';

/** Reads a property path: `team`, `wbsLevels[2]`. */
export function propertyGetter(path: string): (row: object) => unknown {
  const m = /^(\w+)\[(\d+)\]$/.exec(path);
  if (m) {
    const key = m[1]!;
    const idx = Number(m[2]);
    return (row) => {
      const arr = (row as Record<string, unknown>)[key];
      return Array.isArray(arr) ? arr[idx] : undefined;
    };
  }
  return (row) => (row as Record<string, unknown>)[path];
}

/** Columnar view over the rows of one table of one dataset. */
export class TableStore {
  readonly datasetId: string;
  readonly table: CanonicalTableName;
  readonly rows: readonly object[];
  private readonly raw = new Map<string, Column>();
  private readonly derived = new Map<string, Column>();

  constructor(datasetId: string, table: CanonicalTableName, rows: readonly object[]) {
    this.datasetId = datasetId;
    this.table = table;
    this.rows = rows;
  }

  /** Number of rows. */
  get length(): number {
    return this.rows.length;
  }

  /** `true` when the first row has this property (raw-field fallback in the resolver). */
  hasProperty(path: string): boolean {
    const r = this.rows[0];
    if (!r) return false;
    const m = /^(\w+)\[\d+\]$/.exec(path);
    return (m ? m[1]! : path) in r;
  }

  /**
   * Column of a row property. `kind` forces numeric or dictionary encoding; by default the first
   * non-null value decides (numbers → numeric, anything else → dictionary).
   */
  column(path: string, kind?: 'num' | 'cat'): Column {
    const key = `${path}|${kind ?? ''}`;
    const hit = this.raw.get(key);
    if (hit) return hit;
    const get = propertyGetter(path);
    const rows = this.rows;
    let k = kind;
    if (!k) {
      k = 'cat';
      for (const r of rows) {
        const v = get(r);
        if (v === null || v === undefined) continue;
        k = typeof v === 'number' ? 'num' : 'cat';
        break;
      }
    }
    const col =
      k === 'num'
        ? encodeNum(rows.length, (i) => get(rows[i]!))
        : encodeCat(rows.length, (i) => {
            const v = get(rows[i]!);
            if (v === undefined || v === null) return null;
            return typeof v === 'string' || typeof v === 'boolean' || typeof v === 'number'
              ? v
              : String(v);
          });
    this.raw.set(key, col);
    return col;
  }

  /** Cached derived column (built by `build` on first use). */
  derivedColumn(key: string, build: () => Column): Column {
    let c = this.derived.get(key);
    if (!c) {
      c = build();
      this.derived.set(key, c);
    }
    return c;
  }

  /** Drops derived columns (after team-master / override changes) – and raw ones when rows changed. */
  invalidate(rawToo = false): void {
    this.derived.clear();
    if (rawToo) this.raw.clear();
  }

  /** Source reference of row `i`. */
  sourceRef(i: number): SourceRef | undefined {
    return (this.rows[i] as { sourceRef?: SourceRef } | undefined)?.sourceRef;
  }
}
