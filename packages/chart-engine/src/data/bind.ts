/**
 * Data binding: turns the transformed table + encodings into series of points.
 *
 * - **Discrete x** (`category` and `date` axes): every series is aligned to one shared, ordered list of
 *   categories; duplicate (series, x) rows are aggregated (`encodings.aggregate`, default sum).
 * - **Continuous x** (`linear`, scatter): one point per row, in data order (Excel connects scatter lines in
 *   data order).
 *
 * Wide data (`y: ['planned','actual']`) yields one series per measure; long data (`series: 'team'`) one series
 * per distinct value. Both may be combined. `y2` measures go to the secondary value axis.
 *
 * @packageDocumentation
 */
import type {
  AggregateOp,
  CellValue,
  ChartDiagnostic,
  ChartSpec,
  EmptyCellsMode,
  SeriesSpec,
} from '@chartmaker/contracts';
import { createFormatter } from '../format/number-format.js';
import { aggregate } from '../transforms/apply.js';
import { stackMatrix } from '../transforms/core.js';
import type { WorkTable } from './table.js';
import { cellKey, compareCells, isMissing, toDateMs, toNumber } from './table.js';

/** Kind of x dimension. */
export type XKind = 'category' | 'date' | 'linear';

/** One bound point. */
export interface BoundPoint {
  /** Index in the series (= category index for discrete x). */
  index: number;
  /** Numeric x: category index, epoch ms or number. */
  x: number;
  /** Category key / string form of x. */
  xKey: string;
  /** Original x cell. */
  xRaw: CellValue;
  /** Plotted value (stack top for stacked series, share for 100 %); null = missing. */
  y: number | null;
  /** Original value before stacking / normalisation. */
  raw: number | null;
  /** Stack lower edge (stacked series only). */
  y0?: number;
  /** First contributing row in the bound table. */
  rowIndex: number | null;
  /** Every contributing row when a category aggregates several rows (for merged source refs). */
  rows?: number[];
  /** Additional cells: size, label field, tooltip fields, error-bar fields, open/high/low/close … */
  extra: Record<string, CellValue>;
}

/** One bound series. */
export interface BoundSeries {
  key: string;
  label: string;
  /** Stable index among all series (drives palette colour, marker shape). */
  index: number;
  /** Chart type id rendering this series. */
  type: string;
  yAxis: 'y' | 'y2';
  xAxis: 'x' | 'x2';
  /** Measure field reference of the values. */
  measure: string;
  /** Value of the series field (long data), if any. */
  seriesValue?: CellValue;
  spec?: SeriesSpec;
  hidden: boolean;
  /** Stacked (and normalised for 100 %). */
  stacked: boolean;
  percent: boolean;
  points: BoundPoint[];
}

/** A category of a discrete x axis. */
export interface BoundCategory {
  key: string;
  label: string;
  raw: CellValue;
  /** Numeric position: index (category) or epoch ms (date). */
  value: number;
  /** Outer level of multi-level category labels (`encodings.xGroup`, EL-28). */
  group?: string;
}

/** Result of binding. */
export interface BoundData {
  xKind: XKind;
  /** Field reference bound to x (if any). */
  xField?: string;
  seriesField?: string;
  categories: BoundCategory[];
  series: BoundSeries[];
  emptyCells: EmptyCellsMode;
  table: WorkTable;
}

/** Binding options supplied by the compiler (from plugin capabilities). */
export interface BindOptions {
  /** Preferred x kind for `auto` axes when x is numeric. */
  continuousX: boolean;
  /** Default series type (the chart type). */
  defaultType: string;
  /** Types that support stacking (variant stacked / stacked100). */
  stackableTypes: ReadonlySet<string>;
  /** No `no-measures` error when y is unbound (tables). */
  measuresOptional?: boolean;
}

function asList(v: string | string[] | undefined): string[] {
  return v === undefined ? [] : Array.isArray(v) ? v : [v];
}

/** Determines the x kind from the axis spec, the field type and plugin preference. */
export function decideXKind(spec: ChartSpec, table: WorkTable, continuousX: boolean): XKind {
  const ref = spec.encodings.x;
  const axisType = spec.axes?.x?.type ?? 'auto';
  if (axisType === 'category' || axisType === 'band') return 'category';
  if (axisType === 'date') return 'date';
  if (axisType === 'linear' || axisType === 'log') return 'linear';
  if (!ref) return 'category';
  const f = table.field(ref);
  if (!f) return 'category';
  if (f.type === 'date') return 'date';
  if (f.type === 'number' && continuousX) return 'linear';
  return 'category';
}

function xNumeric(kind: XKind, v: CellValue): number | null {
  if (kind === 'date') return toDateMs(v);
  if (kind === 'linear') return toNumber(v);
  return null;
}

const dateLabel = createFormatter('yyyy-mm-dd');

/** Binds `table` to the spec's encodings. */
export function bindData(spec: ChartSpec, table: WorkTable, opts: BindOptions, diagnostics: ChartDiagnostic[]): BoundData {
  const enc = spec.encodings;
  const xKind = decideXKind(spec, table, opts.continuousX);
  const xCol = enc.x ? table.col(enc.x) : undefined;
  const n = table.rowCount;
  const xRawAt = (i: number): CellValue => (xCol ? (xCol[i] ?? null) : i + 1);
  // Multi-level categories (EL-28): the outer level joins the category key.
  const groupCol = enc.xGroup && xKind === 'category' ? table.col(enc.xGroup) : undefined;
  const catKey = (i: number): string => (groupCol ? `${cellKey(groupCol[i])}\u241f${cellKey(xRawAt(i))}` : cellKey(xRawAt(i)));
  const op: AggregateOp = enc.aggregate ?? 'sum';
  const emptyCells: EmptyCellsMode = spec.emptyCells ?? 'gap';

  // Measures and series definitions.
  const measures = [
    ...asList(enc.y).map((m) => ({ ref: m, axis: 'y' as const })),
    ...asList(enc.y2).map((m) => ({ ref: m, axis: 'y2' as const })),
  ].filter((m) => {
    if (table.field(m.ref)) return true;
    diagnostics.push({ level: 'error', code: 'field-missing', message: `Measure "${m.ref}" not found` });
    return false;
  });
  if (measures.length === 0 && !opts.measuresOptional) {
    diagnostics.push({ level: 'error', code: 'no-measures', message: 'No measure (y) bound' });
  }
  const seriesCol = enc.series ? table.col(enc.series) : undefined;
  if (enc.series && !seriesCol) {
    diagnostics.push({ level: 'warning', code: 'field-missing', message: `Series field "${enc.series}" not found` });
  }

  // Extra fields carried on points.
  const extraRefs = new Set<string>();
  for (const r of [enc.size, enc.label, enc.open, enc.high, enc.low, enc.close, enc.volume, enc.start, enc.end, enc.color]) {
    if (r) extraRefs.add(r);
  }
  for (const r of [...(enc.tooltip ?? []), ...(spec.interaction?.tooltip?.fields ?? [])]) extraRefs.add(r);
  if (spec.dataLabels?.field) extraRefs.add(spec.dataLabels.field);
  for (const s of spec.series ?? []) {
    if (s.dataLabels?.field) extraRefs.add(s.dataLabels.field);
    for (const a of ['x', 'y'] as const) {
      const eb = s.errorBars?.[a];
      if (eb?.plusField) extraRefs.add(eb.plusField);
      if (eb?.minusField) extraRefs.add(eb.minusField);
    }
  }
  const extraCols = [...extraRefs].map((r) => ({ ref: r, col: table.col(r) })).filter((e) => e.col !== undefined);
  const extraAt = (i: number): Record<string, CellValue> => {
    const out: Record<string, CellValue> = {};
    for (const e of extraCols) out[e.ref] = e.col?.[i] ?? null;
    return out;
  };

  // Categories (discrete kinds).
  const discrete = xKind !== 'linear';
  let categories: BoundCategory[] = [];
  if (discrete) {
    const seen = new Map<string, BoundCategory>();
    for (let i = 0; i < n; i++) {
      const raw = xRawAt(i);
      if (xKind === 'date') {
        const ms = toDateMs(raw);
        if (ms === null) continue;
        const key = String(ms);
        if (!seen.has(key)) seen.set(key, { key, label: typeof raw === 'string' ? raw : dateLabel(ms), raw, value: ms });
      } else {
        if (isMissing(raw)) continue;
        const key = catKey(i);
        if (!seen.has(key)) {
          const label = table.field(enc.x ?? '')?.type === 'date' && typeof raw === 'number' ? dateLabel(raw) : cellKey(raw);
          seen.set(key, { key, label, raw, value: 0, ...(groupCol ? { group: cellKey(groupCol[i]) } : {}) });
        }
      }
    }
    categories = [...seen.values()];
    if (xKind === 'date') categories.sort((a, b) => a.value - b.value);
  }

  // Series assembly: key → rows.
  interface Pending {
    key: string;
    label: string;
    measure: string;
    axis: 'y' | 'y2';
    seriesValue?: CellValue;
    rows: number[];
  }
  const pending: Pending[] = [];
  const measureLabel = (ref: string): string => {
    const f = table.field(ref);
    return f?.label ?? f?.semantic ?? f?.name ?? ref;
  };
  for (const m of measures) {
    if (!seriesCol) {
      pending.push({ key: m.ref, label: measureLabel(m.ref), measure: m.ref, axis: m.axis, rows: Array.from({ length: n }, (_, i) => i) });
      continue;
    }
    const groups = new Map<string, Pending>();
    for (let i = 0; i < n; i++) {
      const sv = seriesCol[i] ?? null;
      const sk = cellKey(sv) || '(blank)';
      const key = measures.length > 1 ? `${sk} · ${m.ref}` : sk;
      let g = groups.get(key);
      if (!g) {
        g = {
          key,
          label: measures.length > 1 ? `${sk} – ${measureLabel(m.ref)}` : sk,
          measure: m.ref,
          axis: m.axis,
          seriesValue: sv,
          rows: [],
        };
        groups.set(key, g);
      }
      g.rows.push(i);
    }
    pending.push(...groups.values());
  }

  const specByKey = new Map((spec.series ?? []).map((s) => [s.key, s]));
  const hiddenKeys = new Set(spec.filters?.hiddenSeries ?? []);

  let series: BoundSeries[] = pending.map((p, index) => {
    const values = table.numbers(p.measure) ?? [];
    const sSpec = specByKey.get(p.key);
    let points: BoundPoint[];
    if (discrete) {
      const byCat = new Map<string, number[]>();
      for (const r of p.rows) {
        const raw = xRawAt(r);
        const key = xKind === 'date' ? String(toDateMs(raw)) : catKey(r);
        const list = byCat.get(key);
        if (list) list.push(r);
        else byCat.set(key, [r]);
      }
      points = categories.map((c, ci) => {
        const rows = byCat.get(c.key) ?? [];
        const v = rows.length ? aggregate(rows.map((r) => values[r] ?? null), op) : null;
        const value = rows.length > 0 && rows.every((r) => values[r] === null) ? null : v;
        return {
          index: ci,
          x: xKind === 'date' ? c.value : ci,
          xKey: c.key,
          xRaw: c.raw,
          y: value,
          raw: value,
          rowIndex: rows[0] ?? null,
          ...(rows.length > 1 ? { rows } : {}),
          extra: rows[0] !== undefined ? extraAt(rows[0]) : {},
        };
      });
    } else {
      points = [];
      for (const r of p.rows) {
        const xr = xRawAt(r);
        const xv = xNumeric('linear', xr) ?? (xCol ? null : r + 1);
        if (xv === null) continue;
        const v = values[r] ?? null;
        points.push({ index: points.length, x: xv, xKey: cellKey(xr), xRaw: xr, y: v, raw: v, rowIndex: r, extra: extraAt(r) });
      }
    }
    return {
      key: p.key,
      label: sSpec?.label ?? p.label,
      index,
      type: sSpec?.type ?? opts.defaultType,
      yAxis: sSpec?.yAxis === 'secondary' ? 'y2' : sSpec?.yAxis === 'primary' ? 'y' : p.axis,
      xAxis: sSpec?.xAxis === 'secondary' ? 'x2' : 'x',
      measure: p.measure,
      ...(p.seriesValue !== undefined ? { seriesValue: p.seriesValue } : {}),
      ...(sSpec ? { spec: sSpec } : {}),
      hidden: hiddenKeys.has(p.key) || sSpec?.hidden === true,
      stacked: false,
      percent: false,
      points,
    };
  });

  // Switch row/column (discrete only): categories ↔ series.
  if (spec.switchRowColumn && discrete && series.length > 0) {
    const newCats: BoundCategory[] = series.map((s, i) => ({ key: s.key, label: s.label, raw: s.key, value: i }));
    series = categories.map((c, ci) => ({
      key: c.key,
      label: c.label,
      index: ci,
      type: opts.defaultType,
      yAxis: 'y',
      xAxis: 'x',
      measure: series[0]?.measure ?? '',
      hidden: hiddenKeys.has(c.key),
      stacked: false,
      percent: false,
      points: series.map((s, si) => {
        const p = s.points[ci] as BoundPoint;
        return { ...p, index: si, x: si, xKey: s.key, xRaw: s.key };
      }),
    }));
    categories = newCats;
  }

  // Series plot order (EL-96): listed keys first, in that order; the rest keep data order. Colour indexes stay.
  if (spec.seriesOrder?.length) series = orderSeries(series, spec.seriesOrder);

  // Sorting and category filters (discrete only).
  if (discrete) {
    const order = sortCategories(spec, categories, series);
    const hiddenCats = new Set((spec.filters?.hiddenCategories ?? []).map((v) => String(v)));
    const keep = order.filter((ci) => {
      const c = categories[ci] as BoundCategory;
      return !hiddenCats.has(c.key) && !hiddenCats.has(c.label) && !hiddenCats.has(String(c.raw));
    });
    if (keep.length !== categories.length || keep.some((v, i) => v !== i)) {
      categories = keep.map((ci, ni) => {
        const c = categories[ci] as BoundCategory;
        return xKind === 'date' ? c : { ...c, value: ni };
      });
      series = series.map((s) => ({
        ...s,
        points: keep.map((ci, ni) => {
          const p = s.points[ci] as BoundPoint;
          return { ...p, index: ni, x: xKind === 'date' ? p.x : ni };
        }),
      }));
    }
  }

  // Empty cells as zero.
  if (emptyCells === 'zero') {
    for (const s of series) for (const p of s.points) if (p.y === null) p.y = 0;
  }

  // Stacking per (type, axis) group.
  const variant = spec.variant ?? 'standard';
  if ((variant === 'stacked' || variant === 'stacked100') && discrete) {
    const groups = new Map<string, BoundSeries[]>();
    for (const s of series) {
      if (s.hidden || !opts.stackableTypes.has(s.type)) continue;
      const k = `${s.type}|${s.yAxis}`;
      const g = groups.get(k);
      if (g) g.push(s);
      else groups.set(k, [s]);
    }
    for (const g of groups.values()) {
      const stacked = stackMatrix(
        g.map((s) => s.points.map((p) => p.y)),
        variant === 'stacked100' ? 'expand' : 'zero',
      );
      g.forEach((s, si) => {
        s.stacked = true;
        s.percent = variant === 'stacked100';
        s.points.forEach((p, pi) => {
          const st = stacked[si]?.[pi];
          if (st) {
            p.y0 = st.y0;
            p.y = st.y1;
          }
        });
      });
    }
  }

  return {
    xKind,
    ...(enc.x ? { xField: enc.x } : {}),
    ...(enc.series ? { seriesField: enc.series } : {}),
    categories,
    series,
    emptyCells,
    table,
  };
}

/**
 * Series in plot order (EL-96): keys listed in `order` first, in that order (unknown keys ignored), then the others
 * in their data order. Each series keeps its colour index.
 */
export function orderSeries<T extends { key: string }>(series: readonly T[], order: readonly string[]): T[] {
  const rank = new Map<string, number>();
  order.forEach((k, i) => {
    if (!rank.has(k)) rank.set(k, i);
  });
  return series
    .map((s, i) => ({ s, i, r: rank.get(s.key) }))
    .sort((a, b) => (a.r ?? Infinity) - (b.r ?? Infinity) || a.i - b.i)
    .map((x) => x.s);
}

function sortCategories(spec: ChartSpec, categories: BoundCategory[], series: BoundSeries[]): number[] {
  const idx = categories.map((_, i) => i);
  const sort = spec.sort;
  if (!sort) return idx;
  const dir = sort.order === 'descending' ? -1 : 1;
  if (sort.by === 'x') return idx.sort((a, b) => dir * compareCells(categories[a]?.raw, categories[b]?.raw) || a - b);
  if (sort.by === 'label') {
    return idx.sort((a, b) => dir * compareCells(categories[a]?.label, categories[b]?.label) || a - b);
  }
  const target = sort.series ? series.filter((s) => s.key === sort.series) : series.filter((s) => !s.hidden);
  const total = (ci: number): number => target.reduce((acc, s) => acc + (s.points[ci]?.raw ?? 0), 0);
  return idx.sort((a, b) => dir * (total(a) - total(b)) || a - b);
}
