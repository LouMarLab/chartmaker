/**
 * Columnar storage: numeric columns are `Float64Array` (NaN = null); everything else (strings, week keys,
 * booleans) is dictionary-encoded (`Int32Array` codes, −1 = null, plus a dictionary of values). Lookup
 * columns (e.g. `family` through the team code) share the base column's codes with a mapped dictionary,
 * so dictionaries may contain repeated values.
 *
 * @packageDocumentation
 */
import type { Scalar } from '@chartmaker/contracts';

/** Numeric column (`NaN` = null). */
export interface NumColumn {
  kind: 'num';
  values: Float64Array;
}

/** Dictionary-encoded column (`-1` = null). */
export interface CatColumn {
  kind: 'cat';
  codes: Int32Array;
  dict: Scalar[];
}

/** Any column. */
export type Column = NumColumn | CatColumn;

/** Encodes values (strings, booleans, numbers treated as categories) into a dictionary column. */
export function encodeCat(n: number, get: (i: number) => Scalar | undefined): CatColumn {
  const codes = new Int32Array(n);
  const dict: Scalar[] = [];
  const index = new Map<Scalar, number>();
  for (let i = 0; i < n; i++) {
    const v = get(i);
    if (v === null || v === undefined) {
      codes[i] = -1;
      continue;
    }
    let c = index.get(v);
    if (c === undefined) {
      c = dict.length;
      dict.push(v);
      index.set(v, c);
    }
    codes[i] = c;
  }
  return { kind: 'cat', codes, dict };
}

/** Encodes numbers (null / undefined / non-finite → NaN). */
export function encodeNum(n: number, get: (i: number) => unknown): NumColumn {
  const values = new Float64Array(n);
  for (let i = 0; i < n; i++) {
    const v = get(i);
    values[i] =
      typeof v === 'number' && Number.isFinite(v) ? v : typeof v === 'boolean' ? (v ? 1 : 0) : NaN;
  }
  return { kind: 'num', values };
}

/** Lookup column sharing `base` codes with a mapped dictionary. */
export function mapCat(base: CatColumn, f: (v: Scalar) => Scalar | undefined): CatColumn {
  return { kind: 'cat', codes: base.codes, dict: base.dict.map((v) => f(v) ?? null) };
}

/** Numeric lookup column through a dictionary column. */
export function mapCatToNum(
  base: CatColumn,
  f: (v: Scalar) => number | null | undefined,
): NumColumn {
  const per = base.dict.map((v) => {
    const r = f(v);
    return typeof r === 'number' && Number.isFinite(r) ? r : NaN;
  });
  const values = new Float64Array(base.codes.length);
  for (let i = 0; i < values.length; i++) {
    const c = base.codes[i]!;
    values[i] = c < 0 ? NaN : per[c]!;
  }
  return { kind: 'num', values };
}

/** Value of row `i` as a scalar (null for blanks). */
export function valueAt(col: Column, i: number): Scalar {
  if (col.kind === 'num') {
    const v = col.values[i]!;
    return Number.isNaN(v) ? null : v;
  }
  const c = col.codes[i]!;
  return c < 0 ? null : (col.dict[c] ?? null);
}

/** Constant column of length `n`. */
export function constCat(n: number, value: Scalar): CatColumn {
  return { kind: 'cat', codes: new Int32Array(n), dict: [value] };
}
