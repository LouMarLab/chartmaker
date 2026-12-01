/**
 * Table transforms declared in `ChartSpec.transforms`, applied in order before data binding.
 *
 * @packageDocumentation
 */
import type { AggregateOp, CellValue, ChartDiagnostic, TransformSpec } from '@chartmaker/contracts';
import { WorkTable, cellKey, compareCells, isMissing, mergeSourceRefs, toDateMs, toNumber } from '../data/table.js';
import { median } from '../stats/regression.js';
import { binValues, cumulativeSum, lttb, rollingWindow, stackMatrix } from './core.js';

/** Row indices grouped by the values of `groupBy` (first-appearance order). */
export function groupRows(table: WorkTable, groupBy: readonly string[] = []): number[][] {
  if (groupBy.length === 0) return [Array.from({ length: table.rowCount }, (_, i) => i)];
  const cols = groupBy.map((g) => table.col(g) ?? []);
  const groups = new Map<string, number[]>();
  for (let i = 0; i < table.rowCount; i++) {
    const key = cols.map((c) => cellKey(c[i])).join('\u0001');
    const g = groups.get(key);
    if (g) g.push(i);
    else groups.set(key, [i]);
  }
  return [...groups.values()];
}

function sortIndices(table: WorkTable, rows: number[], by: string | undefined): number[] {
  if (!by) return rows;
  const c = table.col(by) ?? [];
  return [...rows].sort((a, b) => compareCells(c[a], c[b]) || a - b);
}

/** Applies a per-group sequence function to a numeric field, writing results to `as` (or in place). */
function sequence(
  table: WorkTable,
  field: string,
  as: string | undefined,
  groupBy: string[] | undefined,
  orderBy: string | undefined,
  fn: (values: (number | null)[]) => (number | null)[],
): WorkTable {
  const values = table.numbers(field) ?? [];
  const out = new Array<CellValue>(table.rowCount).fill(null);
  for (const g of groupRows(table, groupBy)) {
    const ordered = sortIndices(table, g, orderBy);
    const res = fn(ordered.map((i) => values[i] ?? null));
    ordered.forEach((row, k) => (out[row] = res[k] ?? null));
  }
  const target = as ?? table.field(field)?.name ?? field;
  return table.withColumn(target, out, 'number');
}

/** Aggregates numbers. */
export function aggregate(values: readonly (number | null)[], op: AggregateOp): number | null {
  const v = values.filter((x): x is number => x !== null);
  if (op === 'count') return values.filter((x) => x !== null).length;
  if (v.length === 0) return null;
  switch (op) {
    case 'sum':
      return v.reduce((a, b) => a + b, 0);
    case 'mean':
      return v.reduce((a, b) => a + b, 0) / v.length;
    case 'min':
      return Math.min(...v);
    case 'max':
      return Math.max(...v);
    case 'first':
      return v[0] as number;
    case 'last':
      return v[v.length - 1] as number;
    default:
      return median(v);
  }
}

function matches(v: CellValue | undefined, op: Extract<TransformSpec, { type: 'filter' }>['op'], target: unknown): boolean {
  const list = Array.isArray(target) ? (target as CellValue[]) : [target as CellValue];
  const cmp = (b: CellValue | undefined): number => {
    const na = toNumber(v ?? null);
    const nb = toNumber(b ?? null);
    if (na !== null && nb !== null && typeof v !== 'string') return na - nb;
    return compareCells(v, b);
  };
  switch (op) {
    case '==':
      return cellKey(v) === cellKey(list[0]);
    case '!=':
      return cellKey(v) !== cellKey(list[0]);
    case '<':
      return !isMissing(v) && cmp(list[0]) < 0;
    case '<=':
      return !isMissing(v) && cmp(list[0]) <= 0;
    case '>':
      return !isMissing(v) && cmp(list[0]) > 0;
    case '>=':
      return !isMissing(v) && cmp(list[0]) >= 0;
    case 'in':
      return list.some((t) => cellKey(t) === cellKey(v));
    case 'notIn':
      return !list.some((t) => cellKey(t) === cellKey(v));
    case 'between':
      return !isMissing(v) && cmp(list[0]) >= 0 && cmp(list[1]) <= 0;
    case 'isNull':
      return isMissing(v);
    default:
      return !isMissing(v);
  }
}

/** Applies one transform. */
export function applyTransform(table: WorkTable, t: TransformSpec, diagnostics: ChartDiagnostic[] = []): WorkTable {
  const need = (...refs: (string | undefined)[]): boolean => {
    const miss = refs.filter((r): r is string => r !== undefined && !table.field(r));
    if (miss.length) {
      diagnostics.push({ level: 'warning', code: 'transform-field-missing', message: `${t.type}: missing ${miss.join(', ')}` });
      return false;
    }
    return true;
  };
  switch (t.type) {
    case 'filter': {
      if (!need(t.field)) return table;
      const c = table.col(t.field) ?? [];
      const keep: number[] = [];
      for (let i = 0; i < table.rowCount; i++) if (matches(c[i], t.op, t.value)) keep.push(i);
      return table.select(keep);
    }
    case 'sort': {
      const by = Array.isArray(t.by) ? t.by : [t.by];
      if (!need(...by)) return table;
      const cols = by.map((b) => table.col(b) ?? []);
      const dir = t.order === 'descending' ? -1 : 1;
      const idx = Array.from({ length: table.rowCount }, (_, i) => i).sort((a, b) => {
        for (const c of cols) {
          const d = compareCells(c[a], c[b]);
          if (d) return d * dir;
        }
        return a - b;
      });
      return table.select(idx);
    }
    case 'cumulative':
      if (!need(t.field, ...(t.groupBy ?? []), t.orderBy)) return table;
      return sequence(table, t.field, t.as, t.groupBy, t.orderBy, cumulativeSum);
    case 'rolling':
      if (!need(t.field, ...(t.groupBy ?? []), t.orderBy)) return table;
      return sequence(table, t.field, t.as, t.groupBy, t.orderBy, (v) => rollingWindow(v, t.window, t.op, t.partial));
    case 'shareOfTotal':
      if (!need(t.field, ...(t.groupBy ?? []))) return table;
      return sequence(table, t.field, t.as, t.groupBy, undefined, (v) => {
        const total = v.reduce<number>((a, b) => a + (b ?? 0), 0);
        return v.map((x) => (x === null || total === 0 ? null : x / total));
      });
    case 'ratio': {
      if (!need(t.numerator, t.denominator)) return table;
      const n = table.numbers(t.numerator) ?? [];
      const d = table.numbers(t.denominator) ?? [];
      const out = n.map((v, i) => {
        const den = d[i] ?? null;
        return v === null || den === null || den === 0 ? null : v / den;
      });
      return table.withColumn(t.as, out, 'number');
    }
    case 'difference': {
      if (!need(t.a, t.b)) return table;
      const a = table.numbers(t.a) ?? [];
      const b = table.numbers(t.b) ?? [];
      return table.withColumn(
        t.as,
        a.map((v, i) => (v === null || b[i] === null || b[i] === undefined ? null : v - (b[i] as number))),
        'number',
      );
    }
    case 'bin': {
      if (!need(t.field)) return table;
      const values = table.numbers(t.field) ?? [];
      const bins = binValues(values, { ...(t.binWidth ? { binWidth: t.binWidth } : {}), ...(t.binCount ? { binCount: t.binCount } : {}) });
      const [startName, endName] = t.as ?? [`${t.field}_start`, `${t.field}_end`];
      const starts = bins.index.map((b) => (b === null ? null : bins.start + b * bins.width));
      const ends = bins.index.map((b) => (b === null ? null : bins.start + (b + 1) * bins.width));
      return table.withColumn(startName, starts, 'number').withColumn(endName, ends, 'number');
    }
    case 'aggregate': {
      if (!need(...t.groupBy, ...t.measures.map((m) => m.field))) return table;
      const groups = groupRows(table, t.groupBy);
      const groupFields = t.groupBy.map((g) => table.field(g)).filter((f) => f !== undefined);
      const cols = new Map<string, CellValue[]>();
      for (const f of groupFields) {
        const c = table.columns.get(f.name) ?? [];
        cols.set(f.name, groups.map((g) => c[g[0] as number] ?? null));
      }
      for (const m of t.measures) {
        const vals = m.field ? (table.numbers(m.field) ?? []) : new Array<number>(table.rowCount).fill(1);
        cols.set(m.as, groups.map((g) => aggregate(g.map((i) => vals[i] ?? null), m.op)));
      }
      const refs = table.sourceRefs ? groups.map((g) => mergeSourceRefs(g.map((i) => table.sourceRefs?.[i])) ?? null) : undefined;
      return new WorkTable([...groupFields, ...t.measures.map((m) => ({ name: m.as, type: 'number' as const }))], cols, refs);
    }
    case 'stack': {
      if (!need(t.field, t.groupBy, t.stackBy)) return table;
      const values = table.numbers(t.field) ?? [];
      const groups = groupRows(table, [t.groupBy]);
      const stackCol = t.stackBy ? (table.col(t.stackBy) ?? []) : undefined;
      // Order of stack layers = first appearance of the stackBy value (or row order within the group).
      const layerKeys: string[] = [];
      const layerOf = (row: number, k: number): number => {
        if (!stackCol) return k;
        const key = cellKey(stackCol[row]);
        let li = layerKeys.indexOf(key);
        if (li < 0) li = layerKeys.push(key) - 1;
        return li;
      };
      const placement: { row: number; layer: number; group: number }[] = [];
      groups.forEach((g, gi) => g.forEach((row, k) => placement.push({ row, layer: layerOf(row, k), group: gi })));
      const nLayers = Math.max(0, ...placement.map((p) => p.layer + 1));
      const matrix = Array.from({ length: nLayers }, () => new Array<number | null>(groups.length).fill(null));
      for (const p of placement) (matrix[p.layer] as (number | null)[])[p.group] = values[p.row] ?? null;
      const stacked = stackMatrix(matrix, t.offset ?? 'zero');
      const [n0, n1] = t.as ?? [`${t.field}_start`, `${t.field}_end`];
      const y0 = new Array<CellValue>(table.rowCount).fill(null);
      const y1 = new Array<CellValue>(table.rowCount).fill(null);
      for (const p of placement) {
        const s = stacked[p.layer]?.[p.group];
        if (s) {
          y0[p.row] = s.y0;
          y1[p.row] = s.y1;
        }
      }
      return table.withColumn(n0, y0, 'number').withColumn(n1, y1, 'number');
    }
    default: {
      if (!need(t.x, t.y, t.groupBy)) return table;
      const xf = table.field(t.x);
      const xc = table.col(t.x) ?? [];
      const xs = xc.map((v) => (xf?.type === 'string' ? toDateMs(v) : toNumber(v)) ?? NaN);
      const ys = table.numbers(t.y) ?? [];
      const keep: number[] = [];
      for (const g of groupRows(table, t.groupBy ? [t.groupBy] : [])) {
        const ordered = [...g].sort((a, b) => (xs[a] as number) - (xs[b] as number) || a - b);
        const picked = lttb(
          ordered.map((i) => xs[i] as number),
          ordered.map((i) => ys[i] ?? null),
          t.threshold,
        );
        keep.push(...picked.map((k) => ordered[k] as number));
      }
      return table.select(keep.sort((a, b) => a - b));
    }
  }
}

/** Applies all transforms in order. */
export function applyTransforms(
  table: WorkTable,
  transforms: readonly TransformSpec[] = [],
  diagnostics: ChartDiagnostic[] = [],
): WorkTable {
  return transforms.reduce((t, spec) => applyTransform(t, spec, diagnostics), table);
}
