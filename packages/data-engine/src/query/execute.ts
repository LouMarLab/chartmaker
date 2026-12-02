/**
 * Query execution: filters → group-by (with time bins / numeric bins / dense domains) + measures →
 * windows → top-N → pivot → sort → limit, over one canonical table of one or more datasets (rows are
 * unioned). Returns a columnar {@link QueryResult} with optional "show source" references.
 *
 * @packageDocumentation
 */
import type {
  ColumnData,
  FieldUnit,
  GroupBySpec,
  MeasureSpec,
  QueryResult,
  QuerySpec,
  ResultField,
  Scalar,
  SemanticFieldType,
  SimpleMeasure,
  SourceRef,
  SourceRefIndex,
  WindowSpec,
} from '@chartmaker/contracts';
import { excelSerialToUtcMs } from '../calendar/excel-serial';
import { lttb } from './lttb';
import {
  addWeeks,
  monthKeyOfUtcMs,
  parseIsoWeekKey,
  quarterKeyOfUtcMs,
  weekKeyOfSerial,
  weekMonth,
  weekQuarter,
  weeksBetween,
} from '../calendar/iso-week';
import type { Column } from '../store/column';
import { applyFilters, type Selection } from './filter';
import {
  fieldsForTable,
  findFieldDef,
  resolveField,
  type QueryEnv,
  type QuerySource,
  type ResolvedField,
} from './fields';

/** Maximum source references kept per result row. */
export const MAX_REFS_PER_ROW = 500;
/** Maximum groups a dense expansion may create. */
export const MAX_DENSE_GROUPS = 200_000;

// ---------------------------------------------------------------------------------------------------
// Value helpers

function keyOf(v: Scalar): string {
  if (v === null) return '\u0000';
  switch (typeof v) {
    case 'number':
      return `n${v}`;
    case 'boolean':
      return `b${v}`;
    default:
      return `s${v}`;
  }
}

/**
 * Natural comparison: nulls last, numbers numerically, booleans false < true, strings numeric-aware (digit runs
 * compare by value, so team `755` < `6100` and `S.9` < `S.10`; QA CM-15), then by code unit.
 */
export function compareScalars(a: Scalar, b: Scalar): number {
  if (a === b) return 0;
  if (a === null) return 1;
  if (b === null) return -1;
  if (typeof a === 'number' && typeof b === 'number') return a - b;
  if (typeof a === 'boolean' && typeof b === 'boolean') return a ? 1 : -1;
  return compareNatural(String(a), String(b));
}

const DIGIT_RUN = /(\d+)/;

/** Numeric-aware string comparison (digit runs by value, other text by code unit); ties fall back to code units. */
export function compareNatural(sa: string, sb: string): number {
  if (sa === sb) return 0;
  const pa = sa.split(DIGIT_RUN);
  const pb = sb.split(DIGIT_RUN);
  const n = Math.min(pa.length, pb.length);
  for (let i = 0; i < n; i++) {
    const x = pa[i]!;
    const y = pb[i]!;
    if (x === y) continue;
    // Odd parts are digit runs (split with a capture group).
    if (i % 2 === 1) {
      const d = Number(x) - Number(y);
      if (d !== 0) return d;
      continue;
    }
    return x < y ? -1 : 1;
  }
  if (pa.length !== pb.length) return pa.length - pb.length;
  return sa < sb ? -1 : 1;
}

/** A materialised result table before conversion to {@link QueryResult}. */
interface Table {
  fields: ResultField[];
  cols: (Scalar[] | Float64Array)[];
  n: number;
  refs?: number[][];
}

function cell(col: Scalar[] | Float64Array, i: number): Scalar {
  if (col instanceof Float64Array) {
    const v = col[i]!;
    return Number.isNaN(v) ? null : v;
  }
  return col[i] ?? null;
}

// ---------------------------------------------------------------------------------------------------
// Grouping

interface Dim {
  spec: GroupBySpec;
  name: string;
  type: SemanticFieldType;
  label?: string;
  sourceField?: string;
  values: Scalar[];
  index: Map<string, number>;
  /** Global code per selected row (concatenated over sources). */
  codes: Int32Array;
}

function binTransform(
  spec: GroupBySpec,
  type: SemanticFieldType,
): { f: (v: Scalar) => Scalar; type: SemanticFieldType } {
  if (spec.timeBin) {
    const tb = spec.timeBin;
    if (type === 'week') {
      return {
        type: tb === 'week' ? 'week' : 'string',
        f: (v) => {
          if (typeof v !== 'string' || !parseIsoWeekKey(v)) return v;
          if (tb === 'week') return v;
          if (tb === 'month') return weekMonth(v).monthKey;
          if (tb === 'quarter') return weekQuarter(v).quarterKey;
          return v.slice(0, 4);
        },
      };
    }
    if (type === 'date' || type === 'number') {
      return {
        type: tb === 'week' ? 'week' : 'string',
        f: (v) => {
          if (typeof v !== 'number') return v;
          const d = Math.floor(v);
          if (tb === 'week') return weekKeyOfSerial(d);
          const ms = excelSerialToUtcMs(d);
          if (tb === 'month') return monthKeyOfUtcMs(ms);
          if (tb === 'quarter') return quarterKeyOfUtcMs(ms);
          return String(new Date(ms).getUTCFullYear());
        },
      };
    }
  }
  if (spec.binWidth && spec.binWidth > 0 && (type === 'number' || type === 'date')) {
    const w = spec.binWidth;
    return { type: 'number', f: (v) => (typeof v === 'number' ? Math.floor(v / w) * w : v) };
  }
  return { type, f: (v) => v };
}

function buildDim(
  spec: GroupBySpec,
  sources: QuerySource[],
  sels: Selection[],
  env: QueryEnv,
  total: number,
  unresolved: Set<string>,
): Dim {
  const def = findFieldDef(spec.field);
  let type: SemanticFieldType = def?.type ?? 'string';
  const resolved = sources.map((s) => resolveField(s, spec.field, env));
  const first = resolved.find((r) => r !== null);
  if (first) type = first.type;
  else unresolved.add(spec.field);
  const t = binTransform(spec, type);
  const dim: Dim = {
    spec,
    name: spec.as ?? spec.field,
    type: t.type,
    values: [],
    index: new Map(),
    codes: new Int32Array(total),
  };
  if (def) {
    dim.label = def.label;
    dim.sourceField = def.name;
  }
  const code = (v: Scalar): number => {
    const k = keyOf(v);
    let c = dim.index.get(k);
    if (c === undefined) {
      c = dim.values.length;
      dim.values.push(v);
      dim.index.set(k, c);
    }
    return c;
  };
  let o = 0;
  sources.forEach((_, si) => {
    const rows = sels[si]!.rows;
    const rf = resolved[si];
    if (!rf) {
      const nc = code(null);
      dim.codes.fill(nc, o, o + rows.length);
      o += rows.length;
      return;
    }
    const col = rf.column;
    if (col.kind === 'cat') {
      const map = new Int32Array(col.dict.length);
      for (let c = 0; c < col.dict.length; c++) map[c] = code(t.f(col.dict[c] ?? null));
      const nullCode = code(null);
      for (let j = 0; j < rows.length; j++) {
        const c = col.codes[rows[j]!]!;
        dim.codes[o + j] = c < 0 ? nullCode : map[c]!;
      }
    } else {
      const cache = new Map<number, number>();
      for (let j = 0; j < rows.length; j++) {
        const v = col.values[rows[j]!]!;
        let c: number | undefined;
        if (Number.isNaN(v)) c = code(null);
        else {
          c = cache.get(v);
          if (c === undefined) {
            c = code(t.f(v));
            cache.set(v, c);
          }
        }
        dim.codes[o + j] = c;
      }
    }
    o += rows.length;
  });
  // Pre-register the null code only if used; values order is first-seen (sorted later).
  return dim;
}

interface Groups {
  /** Number of groups. */
  g: number;
  /** Group id per selected row. */
  gid: Int32Array;
  /** Per dim: code per group. */
  keys: Int32Array[];
}

function makeGroups(dims: Dim[], total: number): Groups {
  const gid = new Int32Array(total);
  if (dims.length === 0) return { g: 1, gid, keys: [] };
  if (dims.length === 1) {
    const d = dims[0]!;
    // remap to dense group ids in first-seen order
    const map = new Int32Array(d.values.length).fill(-1);
    const keys: number[] = [];
    for (let i = 0; i < total; i++) {
      const c = d.codes[i]!;
      let g = map[c]!;
      if (g < 0) {
        g = keys.length;
        map[c] = g;
        keys.push(c);
      }
      gid[i] = g;
    }
    return { g: keys.length, gid, keys: [Int32Array.from(keys)] };
  }
  const cards = dims.map((d) => Math.max(1, d.values.length));
  const product = cards.reduce((a, b) => a * b, 1);
  const keyLists: number[][] = dims.map(() => []);
  let g = 0;
  if (product < 2 ** 52) {
    const map = new Map<number, number>();
    for (let i = 0; i < total; i++) {
      let k = 0;
      let m = 1;
      for (let d = 0; d < dims.length; d++) {
        k += dims[d]!.codes[i]! * m;
        m *= cards[d]!;
      }
      let id = map.get(k);
      if (id === undefined) {
        id = g++;
        map.set(k, id);
        for (let d = 0; d < dims.length; d++) keyLists[d]!.push(dims[d]!.codes[i]!);
      }
      gid[i] = id;
    }
  } else {
    const map = new Map<string, number>();
    for (let i = 0; i < total; i++) {
      let k = '';
      for (let d = 0; d < dims.length; d++) k += `${dims[d]!.codes[i]!},`;
      let id = map.get(k);
      if (id === undefined) {
        id = g++;
        map.set(k, id);
        for (let d = 0; d < dims.length; d++) keyLists[d]!.push(dims[d]!.codes[i]!);
      }
      gid[i] = id;
    }
  }
  return { g, gid, keys: keyLists.map((l) => Int32Array.from(l)) };
}

// ---------------------------------------------------------------------------------------------------
// Aggregation

interface AggResult {
  values: Float64Array;
  /** `count`/`distinct` aggregates are 0 (not null) for empty groups. */
  zeroWhenEmpty: boolean;
  unit?: FieldUnit;
}

function simpleKey(m: SimpleMeasure): string {
  return JSON.stringify([m.agg, m.field ?? null, m.where ?? null]);
}

function aggregate(
  m: SimpleMeasure,
  sources: QuerySource[],
  sels: Selection[],
  env: QueryEnv,
  groups: Groups,
  unresolved: Set<string>,
): AggResult {
  const G = groups.g;
  const agg = m.agg;
  const def = m.field ? findFieldDef(m.field) : undefined;
  const unit: FieldUnit | undefined = agg === 'count' || agg === 'distinct' ? 'count' : def?.unit;
  const sum = new Float64Array(G);
  const cnt = new Float64Array(G);
  const mn = new Float64Array(G).fill(Infinity);
  const mx = new Float64Array(G).fill(-Infinity);
  const sets: (Set<string> | undefined)[] = agg === 'distinct' ? new Array(G) : [];
  const lists: (number[] | undefined)[] = agg === 'median' ? new Array(G) : [];
  let o = 0;
  let anyResolved = !m.field;
  sources.forEach((s, si) => {
    const rows = sels[si]!.rows;
    let mask: Uint8Array | null = null;
    if (m.where && m.where.length > 0) {
      const sub = applyFilters(s, m.where, env, rows);
      for (const u of sub.unresolved) unresolved.add(u);
      mask = new Uint8Array(s.store.length);
      for (const r of sub.rows) mask[r] = 1;
    }
    let col: Column | null = null;
    if (m.field) {
      const rf: ResolvedField | null = resolveField(s, m.field, env);
      if (rf) {
        col = rf.column;
        anyResolved = true;
      }
    }
    for (let j = 0; j < rows.length; j++) {
      const r = rows[j]!;
      if (mask && mask[r] !== 1) continue;
      const g = groups.gid[o + j]!;
      if (!m.field) {
        cnt[g]!++;
        continue;
      }
      if (!col) continue;
      let v: number;
      let catKey: string | null = null;
      if (col.kind === 'num') {
        v = col.values[r]!;
        if (Number.isNaN(v)) continue;
      } else {
        const c = col.codes[r]!;
        if (c < 0) continue;
        const dv = col.dict[c];
        if (dv === null || dv === undefined) continue;
        catKey = keyOf(dv);
        v = typeof dv === 'boolean' ? (dv ? 1 : 0) : typeof dv === 'number' ? dv : NaN;
      }
      if (agg === 'count') {
        cnt[g]!++;
        continue;
      }
      if (agg === 'distinct') {
        let set = sets[g];
        if (!set) sets[g] = set = new Set();
        set.add(catKey ?? `n${v}`);
        continue;
      }
      if (Number.isNaN(v)) continue;
      cnt[g]!++;
      sum[g]! += v;
      if (v < mn[g]!) mn[g] = v;
      if (v > mx[g]!) mx[g] = v;
      if (agg === 'median') {
        let l = lists[g];
        if (!l) lists[g] = l = [];
        l.push(v);
      }
    }
    o += rows.length;
  });
  if (m.field && !anyResolved) unresolved.add(m.field);
  const out = new Float64Array(G);
  for (let g = 0; g < G; g++) {
    switch (agg) {
      case 'count':
        out[g] = cnt[g]!;
        break;
      case 'distinct':
        out[g] = sets[g]?.size ?? 0;
        break;
      case 'sum':
        out[g] = cnt[g]! > 0 ? sum[g]! : NaN;
        break;
      case 'avg':
        out[g] = cnt[g]! > 0 ? sum[g]! / cnt[g]! : NaN;
        break;
      case 'min':
        out[g] = cnt[g]! > 0 ? mn[g]! : NaN;
        break;
      case 'max':
        out[g] = cnt[g]! > 0 ? mx[g]! : NaN;
        break;
      case 'median': {
        const l = lists[g];
        if (!l || l.length === 0) out[g] = NaN;
        else {
          l.sort((a, b) => a - b);
          const h = l.length >> 1;
          out[g] = l.length % 2 ? l[h]! : (l[h - 1]! + l[h]!) / 2;
        }
        break;
      }
    }
  }
  const res: AggResult = { values: out, zeroWhenEmpty: agg === 'count' || agg === 'distinct' };
  if (unit) res.unit = unit;
  return res;
}

// ---------------------------------------------------------------------------------------------------
// Dense domains

function denseDomain(
  dim: Dim,
  observed: Int32Array,
  sources: QuerySource[],
  env: QueryEnv,
): Scalar[] {
  const present = [...new Set(Array.from(observed))]
    .map((c) => dim.values[c] ?? null)
    .filter((v) => v !== null);
  if (dim.type === 'week') {
    const weeks = present
      .filter((v): v is string => typeof v === 'string' && parseIsoWeekKey(v) !== null)
      .sort();
    if (weeks.length === 0) return present;
    const n = weeksBetween(weeks[0]!, weeks[weeks.length - 1]!);
    return Array.from({ length: n + 1 }, (_, i) => addWeeks(weeks[0]!, i));
  }
  if (
    dim.spec.timeBin === 'month' ||
    dim.spec.timeBin === 'quarter' ||
    dim.spec.timeBin === 'year'
  ) {
    const keys = present.map(String).sort();
    if (keys.length === 0) return present;
    const out: string[] = [];
    const [first, last] = [keys[0]!, keys[keys.length - 1]!];
    if (dim.spec.timeBin === 'year') {
      for (let y = Number(first); y <= Number(last); y++) out.push(String(y));
    } else if (dim.spec.timeBin === 'month') {
      let y = Number(first.slice(0, 4));
      let m = Number(first.slice(5, 7));
      for (;;) {
        const k = `${y}-${String(m).padStart(2, '0')}`;
        out.push(k);
        if (k >= last || out.length > 10_000) break;
        m++;
        if (m > 12) {
          m = 1;
          y++;
        }
      }
    } else {
      let y = Number(first.slice(0, 4));
      let q = Number(first.slice(6));
      for (;;) {
        const k = `${y}-Q${q}`;
        out.push(k);
        if (k >= last || out.length > 10_000) break;
        q++;
        if (q > 4) {
          q = 1;
          y++;
        }
      }
    }
    return out;
  }
  if (dim.type === 'number' && dim.spec.binWidth) {
    const nums = present.filter((v): v is number => typeof v === 'number').sort((a, b) => a - b);
    if (nums.length === 0) return present;
    const out: number[] = [];
    for (
      let v = nums[0]!;
      v <= nums[nums.length - 1]! + 1e-9 && out.length < 100_000;
      v += dim.spec.binWidth
    )
      out.push(v);
    return out;
  }
  // categories: every value of the column in the queried datasets (unfiltered)
  const t = binTransform(dim.spec, dim.type);
  const all = new Map<string, Scalar>();
  for (const s of sources) {
    const rf = resolveField(s, dim.spec.field, env);
    if (!rf) continue;
    if (rf.column.kind === 'cat') {
      for (const v of rf.column.dict) if (v !== null) all.set(keyOf(t.f(v)), t.f(v));
    } else {
      for (const v of rf.column.values) if (!Number.isNaN(v)) all.set(keyOf(t.f(v)), t.f(v));
    }
  }
  for (const v of present) all.set(keyOf(v), v);
  return [...all.values()];
}

// ---------------------------------------------------------------------------------------------------
// Windows

function applyWindow(w: WindowSpec, table: Table, defaultOrder: string | undefined): void {
  const idx = (name: string): number => table.fields.findIndex((f) => f.name === name);
  const mi = idx(w.measure);
  const out = new Float64Array(table.n).fill(NaN);
  if (mi < 0) {
    table.fields.push({ name: w.as, type: 'number', role: 'measure' });
    table.cols.push(out);
    return;
  }
  const vals = table.cols[mi]!;
  const val = (i: number): number => {
    const v = cell(vals, i);
    return typeof v === 'number' ? v : NaN;
  };
  const parts = (w.partitionBy ?? []).map(idx).filter((i) => i >= 0);
  const orderName = w.orderBy ?? defaultOrder;
  const oi = orderName ? idx(orderName) : -1;
  const groups = new Map<string, number[]>();
  for (let i = 0; i < table.n; i++) {
    let k = '';
    for (const p of parts) k += `${keyOf(cell(table.cols[p]!, i))}|`;
    let l = groups.get(k);
    if (!l) groups.set(k, (l = []));
    l.push(i);
  }
  for (const rows of groups.values()) {
    if (oi >= 0)
      rows.sort(
        (a, b) => compareScalars(cell(table.cols[oi]!, a), cell(table.cols[oi]!, b)) || a - b,
      );
    switch (w.kind) {
      case 'cumulative': {
        let run = 0;
        for (const i of rows) {
          const v = val(i);
          if (!Number.isNaN(v)) run += v;
          out[i] = run;
        }
        break;
      }
      case 'rolling': {
        const n = Math.max(1, Math.floor(w.n ?? 4));
        const agg = w.rollingAgg ?? 'avg';
        for (let k = 0; k < rows.length; k++) {
          const win: number[] = [];
          for (let j = Math.max(0, k - n + 1); j <= k; j++) {
            const v = val(rows[j]!);
            if (!Number.isNaN(v)) win.push(v);
          }
          let r = NaN;
          if (win.length > 0) {
            if (agg === 'sum') r = win.reduce((a, b) => a + b, 0);
            else if (agg === 'avg') r = win.reduce((a, b) => a + b, 0) / win.length;
            else if (agg === 'min') r = Math.min(...win);
            else if (agg === 'max') r = Math.max(...win);
            else {
              win.sort((a, b) => a - b);
              const h = win.length >> 1;
              r = win.length % 2 ? win[h]! : (win[h - 1]! + win[h]!) / 2;
            }
          }
          out[rows[k]!] = r;
        }
        break;
      }
      case 'diff': {
        const lag = Math.max(1, Math.floor(w.n ?? 1));
        for (let k = 0; k < rows.length; k++) {
          if (k < lag) continue;
          out[rows[k]!] = val(rows[k]!) - val(rows[k - lag]!);
        }
        break;
      }
      case 'rank': {
        const desc = (w.direction ?? 'desc') === 'desc';
        const ranked = rows
          .filter((i) => !Number.isNaN(val(i)))
          .sort((a, b) => (desc ? val(b) - val(a) : val(a) - val(b)));
        let prev = NaN;
        let rank = 0;
        ranked.forEach((i, k) => {
          const v = val(i);
          if (v !== prev) {
            rank = k + 1;
            prev = v;
          }
          out[i] = rank;
        });
        break;
      }
    }
  }
  const mf = table.fields[mi]!;
  const f: ResultField = { name: w.as, type: 'number', role: 'measure' };
  if (w.kind === 'rank') f.unit = 'count';
  else if (mf.unit) f.unit = mf.unit;
  f.label = `${mf.label ?? mf.name} (${w.kind}${w.kind === 'rolling' ? ` ${w.n ?? 4}` : ''})`;
  table.fields.push(f);
  table.cols.push(out);
}

// ---------------------------------------------------------------------------------------------------
// Pivot / sort / limit

function selectRows(table: Table, keep: number[]): Table {
  const t: Table = {
    fields: table.fields,
    cols: table.cols.map((c) =>
      c instanceof Float64Array
        ? Float64Array.from(keep, (i) => c[i]!)
        : keep.map((i) => c[i] ?? null),
    ),
    n: keep.length,
  };
  if (table.refs) t.refs = keep.map((i) => table.refs![i]!);
  return t;
}

function pivotTable(table: Table, spec: NonNullable<QuerySpec['pivot']>): Table {
  const idx = (name: string): number => table.fields.findIndex((f) => f.name === name);
  const rowIdx = spec.rowFields.map(idx).filter((i) => i >= 0);
  const ci = idx(spec.columnField);
  const vi = idx(spec.valueMeasure);
  if (ci < 0 || vi < 0) return table;
  const colVals = new Map<string, { value: Scalar; total: number }>();
  for (let i = 0; i < table.n; i++) {
    const v = cell(table.cols[ci]!, i);
    const k = keyOf(v);
    const x = cell(table.cols[vi]!, i);
    const e = colVals.get(k) ?? { value: v, total: 0 };
    e.total += typeof x === 'number' ? Math.abs(x) : 0;
    colVals.set(k, e);
  }
  let columns = [...colVals.entries()].sort((a, b) => compareScalars(a[1].value, b[1].value));
  let other = false;
  if (spec.maxColumns !== undefined && columns.length > spec.maxColumns) {
    const keep = new Set(
      [...columns]
        .sort((a, b) => b[1].total - a[1].total)
        .slice(0, Math.max(0, spec.maxColumns))
        .map(([k]) => k),
    );
    columns = columns.filter(([k]) => keep.has(k));
    other = true;
  }
  const colIndex = new Map(columns.map(([k], j) => [k, j]));
  const nCols = columns.length + (other ? 1 : 0);
  const rowKeys = new Map<string, number>();
  const rowVals: Scalar[][] = [];
  const cells: number[][] = [];
  const has: boolean[][] = [];
  const refs: number[][] = [];
  for (let i = 0; i < table.n; i++) {
    const rv = rowIdx.map((r) => cell(table.cols[r]!, i));
    const rk = rv.map(keyOf).join('|');
    let r = rowKeys.get(rk);
    if (r === undefined) {
      r = rowVals.length;
      rowKeys.set(rk, r);
      rowVals.push(rv);
      cells.push(new Array(nCols).fill(0));
      has.push(new Array(nCols).fill(false));
      refs.push([]);
    }
    const ck = keyOf(cell(table.cols[ci]!, i));
    const j = colIndex.get(ck) ?? (other ? columns.length : -1);
    if (j < 0) continue;
    const x = cell(table.cols[vi]!, i);
    if (typeof x === 'number') {
      cells[r]![j]! += x;
      has[r]![j] = true;
    }
    if (table.refs) {
      const tr = refs[r]!;
      for (const ref of table.refs[i]!) if (tr.length < MAX_REFS_PER_ROW) tr.push(ref);
    }
  }
  const vf = table.fields[vi]!;
  const fields: ResultField[] = rowIdx.map((r) => table.fields[r]!);
  const cols: (Scalar[] | Float64Array)[] = rowIdx.map((_, k) =>
    rowVals.map((rv) => rv[k] ?? null),
  );
  const nRows = rowVals.length + (spec.totals ? 1 : 0);
  const pushCol = (name: string, pivotValue: Scalar | undefined, j: number | 'total'): void => {
    const f: ResultField = { name, type: 'number', role: 'measure' };
    if (vf.unit) f.unit = vf.unit;
    if (pivotValue !== undefined) f.pivotValue = pivotValue;
    fields.push(f);
    const out = new Float64Array(nRows).fill(NaN);
    for (let r = 0; r < rowVals.length; r++) {
      if (j === 'total') {
        let s = 0;
        let any = false;
        for (let k = 0; k < nCols; k++)
          if (has[r]![k]) {
            s += cells[r]![k]!;
            any = true;
          }
        out[r] = any ? s : NaN;
      } else out[r] = has[r]![j] ? cells[r]![j]! : NaN;
    }
    if (spec.totals) {
      let s = 0;
      let any = false;
      for (let r = 0; r < rowVals.length; r++)
        if (!Number.isNaN(out[r]!)) {
          s += out[r]!;
          any = true;
        }
      out[rowVals.length] = any ? s : NaN;
    }
    cols.push(out);
  };
  columns.forEach(([, e], j) =>
    pushCol(e.value === null ? '(blank)' : String(e.value), e.value, j),
  );
  if (other) pushCol('Other', 'Other', columns.length);
  if (spec.totals) pushCol('Total', undefined, 'total');
  if (spec.totals) {
    for (let k = 0; k < rowIdx.length; k++) (cols[k] as Scalar[]).push(k === 0 ? 'Total' : null);
  }
  const t: Table = { fields, cols, n: nRows };
  if (table.refs) {
    if (spec.totals) refs.push([]);
    t.refs = refs;
  }
  return t;
}

function sortTable(table: Table, sort: QuerySpec['sort']): Table {
  if (!sort || sort.length === 0) return table;
  const keys = sort
    .map((s) => ({
      i: table.fields.findIndex((f) => f.name === s.field),
      desc: s.direction === 'desc',
    }))
    .filter((k) => k.i >= 0);
  if (keys.length === 0) return table;
  const order = Array.from({ length: table.n }, (_, i) => i);
  order.sort((a, b) => {
    for (const k of keys) {
      const va = cell(table.cols[k.i]!, a);
      const vb = cell(table.cols[k.i]!, b);
      if (va === null && vb === null) continue;
      if (va === null) return 1;
      if (vb === null) return -1;
      const c = compareScalars(va, vb);
      if (c !== 0) return k.desc ? -c : c;
    }
    return a - b;
  });
  return selectRows(table, order);
}

// ---------------------------------------------------------------------------------------------------
// Result conversion

function toResult(
  table: Table,
  sources: QuerySource[],
  matchedRows: number,
  truncated: boolean,
  unresolved: string[],
  warnings: string[],
): QueryResult {
  const columns: ColumnData[] = [];
  const fields: ResultField[] = table.fields.map((f, k) => {
    const c = table.cols[k]!;
    const out = { ...f };
    if (c instanceof Float64Array) {
      let mask: Uint8Array | null = null;
      for (let i = 0; i < table.n; i++) {
        if (Number.isNaN(c[i]!)) {
          mask ??= new Uint8Array(table.n);
          mask[i] = 1;
        }
      }
      if (mask) out.nullMask = mask;
      columns.push(c.length === table.n ? c : c.slice(0, table.n));
    } else {
      const numeric = f.type === 'number' || f.type === 'date';
      if (numeric && c.every((v) => v === null || typeof v === 'number')) {
        const arr = new Float64Array(table.n);
        let mask: Uint8Array | null = null;
        for (let i = 0; i < table.n; i++) {
          const v = c[i];
          if (typeof v === 'number') arr[i] = v;
          else {
            arr[i] = NaN;
            mask ??= new Uint8Array(table.n);
            mask[i] = 1;
          }
        }
        if (mask) out.nullMask = mask;
        columns.push(arr);
      } else columns.push(c.slice(0, table.n) as ColumnData);
    }
    return out;
  });
  const result: QueryResult = { fields, columns, rowCount: table.n, matchedRows };
  if (truncated) result.truncated = true;
  if (unresolved.length > 0) result.unresolvedFields = unresolved;
  if (warnings.length > 0) result.warnings = warnings;
  if (table.refs) {
    const refs: SourceRef[] = [];
    const refIndex = new Map<string, number>();
    const offsets = new Int32Array(table.n + 1);
    const ids: number[] = [];
    let trunc = false;
    for (let i = 0; i < table.n; i++) {
      offsets[i] = ids.length;
      const list = table.refs[i] ?? [];
      if (list.length >= MAX_REFS_PER_ROW) trunc = true;
      for (const enc of list) {
        const si = Math.floor(enc / 2 ** 31);
        const row = enc - si * 2 ** 31;
        const ref = sources[si]?.store.sourceRef(row);
        if (!ref) continue;
        const k = `${ref.fileName}|${ref.sheet}|${ref.cell ?? ''}|${ref.range ?? ''}`;
        let id = refIndex.get(k);
        if (id === undefined) {
          id = refs.length;
          refs.push(ref);
          refIndex.set(k, id);
        }
        ids.push(id);
      }
    }
    offsets[table.n] = ids.length;
    const sr: SourceRefIndex = { refs, rowOffsets: offsets, refIds: Int32Array.from(ids) };
    if (trunc) sr.truncated = true;
    result.sourceRefs = sr;
  }
  return result;
}

// ---------------------------------------------------------------------------------------------------
// Entry point

/** Default output measure for a semantic field (its catalogue default aggregation). */
export function defaultMeasure(field: string, as = field): MeasureSpec {
  const def = findFieldDef(field);
  if (def?.defaultAgg === 'ratio' && def.ratioOf) {
    return {
      as,
      agg: 'ratio',
      field: def.name,
      numerator: { agg: 'sum', field: def.ratioOf[0] },
      denominator: { agg: 'sum', field: def.ratioOf[1] },
    };
  }
  const agg =
    def?.defaultAgg && def.defaultAgg !== 'none' && def.defaultAgg !== 'ratio'
      ? def.defaultAgg
      : 'sum';
  return agg === 'count' ? { as, agg } : { as, agg, field };
}

/** Raw-row mode (no group-by, no measures). */
function rawTable(
  spec: QuerySpec,
  sources: QuerySource[],
  sels: Selection[],
  env: QueryEnv,
  unresolved: Set<string>,
): Table {
  const names =
    spec.select && spec.select.length > 0
      ? spec.select
      : fieldsForTable(spec.table, false)
          .filter((f) => !['rowCount', 'ratio'].includes(f.name))
          .map((f) => f.name);
  const total = sels.reduce((n, s) => n + s.rows.length, 0);
  const fields: ResultField[] = [];
  const cols: (Scalar[] | Float64Array)[] = [];
  for (const name of names) {
    const rfs = sources.map((s) => resolveField(s, name, env));
    const first = rfs.find((r) => r !== null);
    if (!first) {
      if (spec.select) unresolved.add(name);
      continue;
    }
    const numeric = first.column.kind === 'num';
    const col: Scalar[] | Float64Array = numeric
      ? new Float64Array(total)
      : new Array<Scalar>(total);
    let o = 0;
    sources.forEach((_, si) => {
      const rows = sels[si]!.rows;
      const rf = rfs[si];
      for (let j = 0; j < rows.length; j++) {
        const r = rows[j]!;
        let v: Scalar = null;
        if (rf) {
          const c = rf.column;
          if (c.kind === 'num') {
            const x = c.values[r]!;
            v = Number.isNaN(x) ? null : x;
          } else {
            const k = c.codes[r]!;
            v = k < 0 ? null : (c.dict[k] ?? null);
          }
        }
        if (numeric) (col as Float64Array)[o + j] = typeof v === 'number' ? v : NaN;
        else (col as Scalar[])[o + j] = v;
      }
      o += rows.length;
    });
    const f: ResultField = { name, type: first.type, role: first.def?.role ?? 'dimension' };
    if (first.def) {
      f.sourceField = first.def.name;
      f.label = first.def.label;
      if (first.def.unit) f.unit = first.def.unit;
    }
    fields.push(f);
    cols.push(col);
  }
  const t: Table = { fields, cols, n: total };
  if (spec.includeSourceRefs) {
    const refs: number[][] = [];
    sources.forEach((_, si) => {
      for (const r of sels[si]!.rows) refs.push([si * 2 ** 31 + r]);
    });
    t.refs = refs;
  }
  return t;
}

/**
 * Executes a query over `sources` (one canonical table of one or more datasets).
 */
/**
 * Ratio measures are first-class (QA CM-01): a simple aggregate (`sum`/`avg`/`min`/`max`/`median`) of a catalogue
 * field whose default aggregation is `ratio` is computed as the ratio of the sums of its `ratioOf` fields, never as a
 * sum or mean of per-row ratios. `count`/`distinct` keep counting rows.
 */
export function normaliseRatioMeasure(m: MeasureSpec): MeasureSpec {
  if (m.agg === 'ratio' || m.agg === 'share-of-total' || m.agg === 'count' || m.agg === 'distinct' || !m.field) return m;
  const def = findFieldDef(m.field);
  if (def?.defaultAgg !== 'ratio' || !def.ratioOf) return m;
  const where = m.where ? { where: m.where } : {};
  return {
    as: m.as,
    agg: 'ratio',
    field: def.name,
    numerator: { agg: 'sum', field: def.ratioOf[0], ...where },
    denominator: { agg: 'sum', field: def.ratioOf[1], ...where },
  };
}

export function executeQuery(input: QuerySpec, sources: QuerySource[], env: QueryEnv): QueryResult {
  const spec: QuerySpec = { ...input, measures: input.measures.map(normaliseRatioMeasure) };
  const unresolved = new Set<string>();
  const unresolvedPerSource: string[][] = [];
  const warnings: string[] = [];
  const sels = sources.map((s) => {
    const sel = applyFilters(s, spec.filters, env);
    unresolvedPerSource.push(sel.unresolved);
    warnings.push(...sel.warnings);
    return sel;
  });
  // a filter field counts as unresolved only when no source has it
  if (unresolvedPerSource.length > 0) {
    for (const f of unresolvedPerSource[0]!) {
      if (unresolvedPerSource.every((l) => l.includes(f))) unresolved.add(f);
    }
  }
  const matchedRows = sels.reduce((n, s) => n + s.rows.length, 0);

  if (spec.groupBy.length === 0 && spec.measures.length === 0) {
    let t = rawTable(spec, sources, sels, env, unresolved);
    t = sortTable(t, spec.sort);
    let truncated = false;
    const before = t.n;
    if (spec.limit !== undefined && t.n > spec.limit) {
      t = selectRows(
        t,
        Array.from({ length: spec.limit }, (_, i) => i),
      );
      truncated = true;
    }
    return withTotal(toResult(t, sources, matchedRows, truncated, [...unresolved], warnings), truncated ? before : undefined);
  }

  const total = matchedRows;
  let dims = spec.groupBy.map((g) => buildDim(g, sources, sels, env, total, unresolved));

  // simple measures needed
  const simple = new Map<string, SimpleMeasure>();
  const addSimple = (m: SimpleMeasure): string => {
    const k = simpleKey(m);
    if (!simple.has(k)) simple.set(k, m);
    return k;
  };
  for (const m of spec.measures) {
    if (m.agg === 'ratio') {
      addSimple(m.numerator);
      addSimple(m.denominator);
    } else if (m.agg === 'share-of-total') addSimple(m.of);
    else addSimple(m);
  }

  interface Agg {
    groups: Groups;
    /** Group keys per dim after dense expansion. */
    keys: Int32Array[];
    g: number;
    values: Map<string, AggResult>;
    refs?: number[][];
  }

  const runAggregation = (ds: Dim[]): Agg => {
    const groups = makeGroups(ds, total);
    const values = new Map<string, AggResult>();
    for (const [k, m] of simple)
      values.set(k, aggregate(m, sources, sels, env, groups, unresolved));
    let refs: number[][] | undefined;
    if (spec.includeSourceRefs) {
      refs = Array.from({ length: groups.g }, () => []);
      let o = 0;
      sources.forEach((_, si) => {
        const rows = sels[si]!.rows;
        for (let j = 0; j < rows.length; j++) {
          const l = refs![groups.gid[o + j]!]!;
          if (l.length < MAX_REFS_PER_ROW) l.push(si * 2 ** 31 + rows[j]!);
        }
        o += rows.length;
      });
    }
    let keys = groups.keys;
    let g = groups.g;
    // dense expansion
    if (ds.some((d) => d.spec.dense)) {
      const domains = ds.map((d) => {
        if (!d.spec.dense) return [...new Set(Array.from(groups.keys[ds.indexOf(d)]!))];
        const values = denseDomain(d, groups.keys[ds.indexOf(d)]!, sources, env);
        return values.map((v) => {
          const k = keyOf(v);
          let c = d.index.get(k);
          if (c === undefined) {
            c = d.values.length;
            d.values.push(v);
            d.index.set(k, c);
          }
          return c;
        });
      });
      const size = domains.reduce((a, b) => a * Math.max(b.length, 0), 1);
      if (size <= MAX_DENSE_GROUPS) {
        const existing = new Map<string, number>();
        for (let gi = 0; gi < groups.g; gi++)
          existing.set(groups.keys.map((k) => k[gi]).join(','), gi);
        const newKeys: number[][] = ds.map(() => []);
        const map: number[] = [];
        const rec = (d: number, acc: number[]): void => {
          if (d === ds.length) {
            acc.forEach((c, i) => newKeys[i]!.push(c));
            map.push(existing.get(acc.join(',')) ?? -1);
            return;
          }
          for (const c of domains[d]!) rec(d + 1, [...acc, c]);
        };
        rec(0, []);
        for (const [k, r] of values) {
          const nv = new Float64Array(map.length);
          for (let i = 0; i < map.length; i++)
            nv[i] = map[i]! < 0 ? (r.zeroWhenEmpty ? 0 : NaN) : r.values[map[i]!]!;
          values.set(k, { ...r, values: nv });
        }
        if (refs) refs = map.map((m) => (m < 0 ? [] : refs![m]!));
        keys = newKeys.map((l) => Int32Array.from(l));
        g = map.length;
      } else warnings.push(`dense expansion skipped: ${size} groups exceed ${MAX_DENSE_GROUPS}`);
    }
    const a: Agg = { groups, keys, g, values };
    if (refs) a.refs = refs;
    return a;
  };

  const measureColumns = (a: Agg): { fields: ResultField[]; cols: Float64Array[] } => {
    const fields: ResultField[] = [];
    const cols: Float64Array[] = [];
    for (const m of spec.measures) {
      let out: Float64Array;
      const f: ResultField = { name: m.as, type: 'number', role: 'measure' };
      if (m.agg === 'ratio') {
        const num = a.values.get(simpleKey(m.numerator))!.values;
        const den = a.values.get(simpleKey(m.denominator))!.values;
        out = new Float64Array(a.g);
        for (let i = 0; i < a.g; i++)
          out[i] = den[i] === 0 || Number.isNaN(den[i]!) ? NaN : num[i]! / den[i]!;
        const def = m.field ? findFieldDef(m.field) : undefined;
        f.unit = def?.unit ?? 'ratio';
        f.label = def?.label ?? m.as;
        if (def) f.sourceField = def.name;
      } else if (m.agg === 'share-of-total') {
        const v = a.values.get(simpleKey(m.of))!.values;
        const within = (m.within ?? [])
          .map((w) => dims.findIndex((d) => d.name === w))
          .filter((i) => i >= 0);
        const totals = new Map<string, number>();
        const pk = (i: number): string => within.map((d) => a.keys[d]![i]).join(',');
        for (let i = 0; i < a.g; i++)
          if (!Number.isNaN(v[i]!)) totals.set(pk(i), (totals.get(pk(i)) ?? 0) + v[i]!);
        out = new Float64Array(a.g);
        for (let i = 0; i < a.g; i++) {
          const t = totals.get(pk(i)) ?? 0;
          out[i] = t === 0 || Number.isNaN(v[i]!) ? NaN : v[i]! / t;
        }
        f.unit = 'fraction';
      } else {
        const r = a.values.get(simpleKey(m))!;
        out = r.values;
        if (r.unit) f.unit = r.unit;
        const def = m.field ? findFieldDef(m.field) : undefined;
        if (def) {
          f.sourceField = def.name;
          f.label = `${def.label} (${m.agg})`;
        }
      }
      fields.push(f);
      cols.push(out);
    }
    return { fields, cols };
  };

  let agg = runAggregation(dims);
  let truncated = false;

  // top-N (decided on the pre-window aggregates)
  let keepGroups: ((a: Agg) => number[]) | null = null;
  if (spec.topN && dims.length > 0) {
    const tn = spec.topN;
    const di = Math.max(0, tn.field ? dims.findIndex((d) => d.name === tn.field) : 0);
    const mc = measureColumns(agg);
    const byIdx = spec.measures.findIndex((m) => m.as === tn.by);
    if (di >= 0 && byIdx >= 0) {
      const score = new Map<number, number>();
      const vals = mc.cols[byIdx]!;
      for (let i = 0; i < agg.g; i++) {
        const c = agg.keys[di]![i]!;
        const v = vals[i]!;
        score.set(c, (score.get(c) ?? 0) + (Number.isNaN(v) ? 0 : v));
      }
      const desc = (tn.direction ?? 'desc') === 'desc';
      const ranked = [...score.entries()].sort(
        (a, b) =>
          (desc ? b[1] - a[1] : a[1] - b[1]) ||
          compareScalars(dims[di]!.values[a[0]]!, dims[di]!.values[b[0]]!),
      );
      const applies = tn.onlyAbove === undefined || ranked.length > tn.onlyAbove;
      const top = new Set(ranked.slice(0, applies ? Math.max(0, tn.n) : ranked.length).map(([c]) => c));
      // Folding the rest into "Other" keeps every row's value, so the result is not truncated.
      if (ranked.length > top.size && !tn.otherBucket) truncated = true;
      if (tn.otherBucket && ranked.length > top.size) {
        const d = dims[di]!;
        const otherCode = d.values.length;
        d.values.push('Other');
        d.index.set(keyOf('Other') + '#other', otherCode);
        const remapped = new Int32Array(d.codes.length);
        for (let i = 0; i < d.codes.length; i++)
          remapped[i] = top.has(d.codes[i]!) ? d.codes[i]! : otherCode;
        dims = dims.map((x, i) =>
          i === di ? { ...x, codes: remapped, spec: { ...x.spec, dense: false } } : x,
        );
        agg = runAggregation(dims);
      } else {
        keepGroups = (a) => {
          const keep: number[] = [];
          for (let i = 0; i < a.g; i++) if (top.has(a.keys[di]![i]!)) keep.push(i);
          return keep;
        };
      }
    }
  }

  // assemble the group table (sorted by group keys)
  const order = Array.from({ length: agg.g }, (_, i) => i);
  order.sort((a, b) => {
    for (let d = 0; d < dims.length; d++) {
      const c = compareScalars(
        dims[d]!.values[agg.keys[d]![a]!]!,
        dims[d]!.values[agg.keys[d]![b]!]!,
      );
      if (c !== 0) return c;
    }
    return a - b;
  });
  const mc = measureColumns(agg);
  let table: Table = {
    fields: [
      ...dims.map((d): ResultField => {
        const f: ResultField = { name: d.name, type: d.type, role: 'dimension' };
        if (d.sourceField) f.sourceField = d.sourceField;
        if (d.label) f.label = d.spec.timeBin ? `${d.label} (${d.spec.timeBin})` : d.label;
        return f;
      }),
      ...mc.fields,
    ],
    cols: [
      ...dims.map((d, di) => order.map((g) => d.values[agg.keys[di]![g]!] ?? null)),
      ...mc.cols.map((c) => Float64Array.from(order, (g) => c[g]!)),
    ],
    n: order.length,
  };
  if (agg.refs) table.refs = order.map((g) => agg.refs![g]!);
  const keepOrder = keepGroups ? new Set(keepGroups(agg)) : null;

  // windows
  const timeDim = dims.find((d) => d.type === 'week' || d.type === 'date' || d.spec.timeBin);
  for (const w of spec.windows ?? []) applyWindow(w, table, timeDim?.name ?? dims[0]?.name);
  if (keepOrder)
    table = selectRows(
      table,
      order.map((g, i) => (keepOrder.has(g) ? i : -1)).filter((i) => i >= 0),
    );

  if (spec.pivot) table = pivotTable(table, spec.pivot);
  table = sortTable(table, spec.sort);
  let downsampledFrom: number | undefined;
  if (spec.downsample && table.n > Math.max(3, spec.downsample.threshold)) {
    const before = table.n;
    table = downsampleTable(table, spec.downsample);
    if (table.n < before) downsampledFrom = before;
  }
  let limitedFrom: number | undefined;
  if (spec.limit !== undefined && table.n > spec.limit) {
    limitedFrom = table.n;
    table = selectRows(
      table,
      Array.from({ length: spec.limit }, (_, i) => i),
    );
    truncated = true;
  }
  const res = withTotal(toResult(table, sources, matchedRows, truncated, [...unresolved], warnings), limitedFrom);
  if (downsampledFrom !== undefined) res.downsampledFrom = downsampledFrom;
  return res;
}

/** Keeps the LTTB-selected rows of a sorted table (x = numeric column, else the row index). */
function downsampleTable(table: Table, d: NonNullable<QuerySpec['downsample']>): Table {
  const xi = table.fields.findIndex((f) => f.name === d.x);
  const yi = table.fields.findIndex((f) => f.name === d.y);
  const yc = table.cols[yi];
  if (yi < 0 || !yc) return table;
  const xc = xi >= 0 ? table.cols[xi] : undefined;
  const xs = new Float64Array(table.n);
  const ys = new Float64Array(table.n);
  for (let i = 0; i < table.n; i++) {
    const xv = xc ? cell(xc, i) : null;
    xs[i] = typeof xv === 'number' ? xv : i;
    const yv = cell(yc, i);
    ys[i] = typeof yv === 'number' ? yv : NaN;
  }
  const keep = lttb(xs, ys, d.threshold).indices;
  return selectRows(table, Array.from(keep));
}

/** Records the row count before `limit` (shown as "first N of M rows"). */
function withTotal(r: QueryResult, total: number | undefined): QueryResult {
  if (total !== undefined) r.totalRows = total;
  return r;
}
