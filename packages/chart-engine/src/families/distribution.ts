/**
 * Distribution charts: histogram (research D CT-51, CO-40..47, AL-30), Pareto (CT-52, CO-48, AL-31) and box &
 * whisker (CT-53, CO-50..56, AL-32/33, BX-96).
 *
 * Histogram and Pareto rewrite the table before binding (`prepare`): numeric values are binned with the shared
 * `binValues` transform core (Scott's rule, bin width or count) plus overflow / underflow bins; text categories are
 * summed. Pareto sorts descending and adds the cumulative share on the secondary axis (fixed 0–100 %).
 *
 * @packageDocumentation
 */
import type { BoxWhiskerOptions, CellValue, ChartSpec, HistogramOptions, ParetoOptions, SceneNode } from '@chartmaker/contracts';
import type { BoundData, BoundSeries } from '../data/bind.js';
import { WorkTable, cellKey, isMissing, toDateMs } from '../data/table.js';
import { createFormatter } from '../format/number-format.js';
import { linePath } from '../geometry/curves.js';
import { binValues } from '../transforms/core.js';
import { markerMark, round } from '../scene/marks.js';
import { barSlot, columnPlugin } from '../plugins/column.js';
import { lineSwatch, pointMarks, seriesStroke } from '../plugins/shared.js';
import type { ChartContext, ChartTypePlugin, Extents, ExtentContext, PrepareContext } from '../plugins/types.js';
import { hash01 } from './shared.js';

/** One histogram bin. */
export interface HistogramBin {
  label: string;
  start: number;
  end: number;
  count: number;
  kind: 'underflow' | 'regular' | 'overflow';
}

/**
 * Bins numeric values Excel-style (AL-30): regular bins `[a, b]` then `(a, b]` from the underflow limit (or the
 * minimum), width from `binWidth`, `binCount` or Scott's rule; `≤ u` underflow and `> o` overflow bins.
 */
export function histogramBins(values: readonly (number | null)[], opts: HistogramOptions = {}, format: (v: number) => string = String): HistogramBin[] {
  const v = values.filter((x): x is number => x !== null && Number.isFinite(x));
  if (!v.length) return [];
  const under = opts.underflow;
  const over = opts.overflow;
  const regular = v.filter((x) => (under === undefined || x > under) && (over === undefined || x <= over));
  const lo = under ?? Math.min(...regular, ...(regular.length ? [] : v));
  const hi = over ?? Math.max(...regular, ...(regular.length ? [] : v));
  let width: number;
  if (opts.binning !== 'count' && opts.binWidth && opts.binWidth > 0) width = opts.binWidth;
  else if ((opts.binning === 'count' || opts.binCount) && opts.binCount && opts.binCount > 0) width = (hi - lo) / opts.binCount || 1;
  else width = binValues(v).width;
  const count = Math.max(1, Math.ceil((hi - lo) / width - 1e-9));
  const bins: HistogramBin[] = [];
  if (under !== undefined) bins.push({ label: `≤ ${format(under)}`, start: -Infinity, end: under, count: 0, kind: 'underflow' });
  for (let i = 0; i < count; i++) {
    const a = lo + i * width;
    const b = lo + (i + 1) * width;
    bins.push({ label: `${i === 0 && under === undefined ? '[' : '('}${format(a)}, ${format(b)}]`, start: a, end: b, count: 0, kind: 'regular' });
  }
  if (over !== undefined) bins.push({ label: `> ${format(over)}`, start: over, end: Infinity, count: 0, kind: 'overflow' });
  const firstRegular = under !== undefined ? 1 : 0;
  for (const x of v) {
    if (under !== undefined && x <= under) (bins[0] as HistogramBin).count++;
    else if (over !== undefined && x > over) (bins[bins.length - 1] as HistogramBin).count++;
    else {
      const i = x <= lo ? 0 : Math.max(0, Math.min(count - 1, Math.ceil((x - lo) / width - 1e-9) - 1));
      (bins[firstRegular + i] as HistogramBin).count++;
    }
  }
  return bins;
}

const BIN = '__bin';
const COUNT = '__count';
const CUM = '__cumPct';

function firstMeasure(spec: ChartSpec): string | undefined {
  const y = spec.encodings.y;
  return Array.isArray(y) ? y[0] : y;
}

/** Category or bin rows: label + aggregated value. */
function groupRows(ctx: PrepareContext, opts: HistogramOptions): { labels: string[]; values: number[]; sortable: boolean[] } {
  const { spec, table } = ctx;
  const yRef = firstMeasure(spec);
  const xRef = spec.encodings.x;
  const yField = yRef ? table.field(yRef) : undefined;
  const xField = xRef ? table.field(xRef) : undefined;
  const byCategory = opts.binning === 'category' || (opts.binning === undefined && xField !== undefined && xField.type !== 'number');
  if (byCategory && xRef) {
    const xs = table.col(xRef) ?? [];
    const ys = yRef ? (table.numbers(yRef) ?? []) : [];
    const order: string[] = [];
    const sums = new Map<string, number>();
    xs.forEach((x, i) => {
      if (isMissing(x)) return;
      const k = cellKey(x);
      if (!sums.has(k)) order.push(k);
      sums.set(k, (sums.get(k) ?? 0) + (yField ? (ys[i] ?? 0) : 1));
    });
    return { labels: order, values: order.map((k) => sums.get(k) ?? 0), sortable: order.map(() => true) };
  }
  const src = yRef && yField?.type === 'number' ? yRef : xRef;
  const values = src ? (table.numbers(src) ?? []) : [];
  const f = createFormatter(opts.labelFormat ?? '#,##0.#');
  const bins = histogramBins(values, opts, f);
  return { labels: bins.map((b) => b.label), values: bins.map((b) => b.count), sortable: bins.map((b) => b.kind === 'regular') };
}

function histogramTable(labels: string[], values: number[], valueLabel: string, extra?: { name: string; values: number[]; label: string }): WorkTable {
  const cols = new Map<string, CellValue[]>([
    [BIN, labels],
    [COUNT, values],
  ]);
  const fields = [
    { name: BIN, type: 'string' as const, label: 'Bin' },
    { name: COUNT, type: 'number' as const, label: valueLabel },
  ];
  if (extra) {
    cols.set(extra.name, extra.values);
    fields.push({ name: extra.name, type: 'number', label: extra.label });
  }
  return new WorkTable(fields, cols);
}

function histPrepare(ctx: PrepareContext): { spec: ChartSpec; table: WorkTable } {
  const opts = ctx.spec.options?.histogram ?? {};
  const yRef = firstMeasure(ctx.spec);
  const yField = yRef ? ctx.table.field(yRef) : undefined;
  const byCat = opts.binning === 'category' || (opts.binning === undefined && ctx.spec.encodings.x !== undefined && ctx.table.field(ctx.spec.encodings.x)?.type !== 'number');
  const valueLabel = byCat && yField ? (yField.label ?? yField.name) : 'Count';
  const g = groupRows(ctx, opts);
  return {
    spec: { ...ctx.spec, encodings: { x: BIN, y: COUNT }, transforms: [], axes: { ...ctx.spec.axes, x: { type: 'category', ...ctx.spec.axes?.x } } },
    table: histogramTable(g.labels, g.values, valueLabel),
  };
}

/** Pareto order and cumulative shares (AL-31): sorted descending (stable), overflow/underflow bins kept last. */
export function paretoOrder(values: readonly number[], sortable: readonly boolean[] = []): { order: number[]; cumulative: number[] } {
  const idx = values.map((_, i) => i);
  const sorted = idx.filter((i) => sortable[i] !== false).sort((a, b) => (values[b] as number) - (values[a] as number) || a - b);
  const order = [...sorted, ...idx.filter((i) => sortable[i] === false)];
  const total = values.reduce((t, v) => t + v, 0);
  let run = 0;
  const cumulative = order.map((i) => {
    run += values[i] as number;
    return total ? run / total : 0;
  });
  return { order, cumulative };
}

function paretoPrepare(ctx: PrepareContext): { spec: ChartSpec; table: WorkTable } {
  const opts: ParetoOptions = ctx.spec.options?.pareto ?? {};
  const yRef = firstMeasure(ctx.spec);
  const yField = yRef ? ctx.table.field(yRef) : undefined;
  const valueLabel = yField && yField.type === 'number' && ctx.spec.encodings.x ? (yField.label ?? yField.name) : 'Count';
  const g = groupRows(ctx, { ...opts, binning: opts.binning ?? (ctx.spec.encodings.x && ctx.table.field(ctx.spec.encodings.x)?.type !== 'number' ? 'category' : undefined) });
  const { order, cumulative } = paretoOrder(g.values, g.sortable);
  const label = opts.cumulativeLabel ?? 'Cumulative %';
  return {
    spec: {
      ...ctx.spec,
      encodings: { x: BIN, y: COUNT, y2: CUM },
      transforms: [],
      axes: { ...ctx.spec.axes, x: { type: 'category', ...ctx.spec.axes?.x }, y2: { min: 0, max: 1, numberFormat: '0%', majorUnit: 0.2, ...ctx.spec.axes?.y2 } },
      series: [...(ctx.spec.series ?? []), ...(ctx.spec.series?.some((s) => s.key === CUM) ? [] : [{ key: CUM, label }])],
    },
    table: histogramTable(order.map((i) => g.labels[i] as string), order.map((i) => g.values[i] as number), valueLabel, { name: CUM, values: cumulative, label }),
  };
}

function bars(ctx: ChartContext, series: BoundSeries[], gapWidth: number): SceneNode[] {
  return columnPlugin.buildMarks({ ...ctx, spec: { ...ctx.spec, options: { ...ctx.spec.options, bar: { gapWidth, overlap: 0, ...ctx.spec.options?.bar } } } }, series);
}

const histFields: ChartTypePlugin['fieldRequirements'] = [
  { channel: 'y', required: true, types: ['number'], description: 'Values to bin (or the value per category)' },
  { channel: 'x', required: false, types: ['string', 'number'], description: 'Categories (bins by category)' },
];

const histOptions = (key: string): string[] => ['binning', 'binWidth', 'binCount', 'overflow', 'underflow', 'gapWidth', 'labelFormat'].map((o) => `options.${key}.${o}`);

/** Histogram plugin. */
export const histogramPlugin: ChartTypePlugin = {
  id: 'histogram',
  label: 'Histogram',
  description: 'Frequency of values in bins (automatic, width, count, overflow/underflow) or by category.',
  coordinates: 'cartesian',
  bands: true,
  zOrder: 20,
  fieldRequirements: histFields,
  supportedOptions: [...histOptions('histogram'), 'dataLabels', 'referenceLines', 'annotations'],
  gallery: { group: 'Excel parity', ids: ['CT-51', 'CO-40', 'CO-41', 'CO-42', 'CO-43', 'CO-44', 'CO-45', 'CO-46', 'CO-47', 'AL-30'] },
  prepare: histPrepare,
  legendItems: () => [],
  buildMarks: (ctx, series) => bars(ctx, series, ctx.spec.options?.histogram?.gapWidth ?? 6),
};

/** Pareto plugin. */
export const paretoPlugin: ChartTypePlugin = {
  id: 'pareto',
  label: 'Pareto',
  description: 'Bars sorted descending with the cumulative % line on a 0–100 % secondary axis.',
  coordinates: 'cartesian',
  bands: true,
  zOrder: 20,
  fieldRequirements: histFields,
  supportedOptions: [...histOptions('pareto'), 'options.pareto.lineColor', 'options.pareto.markers', 'options.pareto.cumulativeLabel', 'dataLabels', 'referenceLines'],
  gallery: { group: 'Excel parity', ids: ['CT-52', 'CO-48', 'AL-31'] },
  prepare: paretoPrepare,
  legendSwatch: (ctx, s) => (s.yAxis === 'y2' ? lineSwatch(ctx, s, ctx.spec.options?.pareto?.markers ?? true) : { kind: 'rect', fill: ctx.seriesColor(s) }),
  buildMarks: (ctx, series) => {
    const o = ctx.spec.options?.pareto ?? {};
    const out = bars(ctx, series.filter((s) => s.yAxis === 'y'), o.gapWidth ?? 6);
    for (const s of series.filter((x) => x.yAxis === 'y2')) {
      const color = o.lineColor ?? ctx.seriesColor(s);
      const cs: BoundSeries = { ...s, spec: { ...s.spec, key: s.key, style: { ...s.spec?.style, stroke: { color, ...s.spec?.style?.stroke }, marker: { fill: color, ...s.spec?.style?.marker } } } };
      const stroke = seriesStroke(ctx, cs);
      const pts = s.points.map((p) => (p.y === null ? null : ctx.position(s, p.x, p.y)));
      const children: SceneNode[] = [];
      if (stroke) children.push({ kind: 'path', id: ctx.ids.id('series', s.key, 'line'), role: 'series-line', d: linePath(pts, 'linear'), stroke, aria: { hidden: true } });
      children.push(...pointMarks(ctx, cs, o.markers ?? true));
      for (const p of s.points) if (p.y !== null) ctx.addLabel({ series: s, point: p, x: (pts[p.index] as [number, number])[0], y: (pts[p.index] as [number, number])[1], defaultPosition: 'above' });
      out.push({ kind: 'group', id: ctx.ids.id('series', s.key), role: 'series', children, aria: { label: s.label } });
    }
    return out;
  },
};

// ---------------------------------------------------------------------------------------------------------------
// Box & whisker.

/**
 * Quantile of sorted values (AL-32). `exclusive` = QUARTILE.EXC / PERCENTILE.EXC (`h = (n+1)·p`, clamped to
 * [1, n]); `inclusive` = QUARTILE.INC (`h = (n−1)·p + 1`).
 */
export function quantile(sorted: readonly number[], p: number, method: 'exclusive' | 'inclusive' = 'exclusive'): number {
  const n = sorted.length;
  if (n === 0) return NaN;
  if (n === 1) return sorted[0] as number;
  const h = method === 'inclusive' ? (n - 1) * p + 1 : Math.min(n, Math.max(1, (n + 1) * p));
  const lo = Math.floor(h);
  const frac = h - lo;
  const a = sorted[lo - 1] as number;
  const b = sorted[Math.min(n, lo + 1) - 1] as number;
  return a + frac * (b - a);
}

/** Five-number summary, mean, whiskers and outliers of a sample (AL-32/33). */
export interface BoxStats {
  n: number;
  min: number;
  q1: number;
  median: number;
  q3: number;
  max: number;
  mean: number;
  whiskerLow: number;
  whiskerHigh: number;
  outliers: number[];
  values: number[];
}

/** Computes box statistics (Tukey 1.5·IQR fences by default; whisker ends at the most extreme point inside). */
export function boxStats(values: readonly number[], opts: Pick<BoxWhiskerOptions, 'quartileMethod' | 'whiskers'> = {}): BoxStats | undefined {
  const v = values.filter((x) => Number.isFinite(x)).sort((a, b) => a - b);
  if (!v.length) return undefined;
  const method = opts.quartileMethod ?? 'exclusive';
  const q1 = quantile(v, 0.25, method);
  const median = quantile(v, 0.5, method);
  const q3 = quantile(v, 0.75, method);
  const iqr = q3 - q1;
  const minMax = opts.whiskers === 'minMax';
  const loF = minMax ? -Infinity : q1 - 1.5 * iqr;
  const hiF = minMax ? Infinity : q3 + 1.5 * iqr;
  const inside = v.filter((x) => x >= loF && x <= hiF);
  return {
    n: v.length,
    min: v[0] as number,
    max: v[v.length - 1] as number,
    q1,
    median,
    q3,
    mean: v.reduce((a, b) => a + b, 0) / v.length,
    whiskerLow: inside.length ? (inside[0] as number) : q1,
    whiskerHigh: inside.length ? (inside[inside.length - 1] as number) : q3,
    outliers: v.filter((x) => x < loF || x > hiF),
    values: v,
  };
}

/** Raw values of a series per category index (box plots need the rows, not the aggregate). */
export function rawValuesByCategory(bound: BoundData, s: BoundSeries): number[][] {
  const out: number[][] = bound.categories.map(() => []);
  const t = bound.table;
  const xs = bound.xField ? t.col(bound.xField) : undefined;
  const ys = t.numbers(s.measure) ?? [];
  const ser = bound.seriesField ? t.col(bound.seriesField) : undefined;
  const index = new Map(bound.categories.map((c, i) => [c.key, i]));
  for (let r = 0; r < t.rowCount; r++) {
    if (ser && s.seriesValue !== undefined && cellKey(ser[r]) !== cellKey(s.seriesValue)) continue;
    const y = ys[r];
    if (y === null || y === undefined) continue;
    const raw = xs ? xs[r] : '';
    const key = bound.xKind === 'date' ? String(toDateMs(raw)) : cellKey(raw);
    const ci = index.get(key);
    if (ci !== undefined) out[ci]?.push(y);
  }
  return out;
}

function boxOpts(spec: ChartSpec): BoxWhiskerOptions {
  return spec.options?.boxWhisker ?? {};
}

function boxExtent(ctx: ExtentContext, series: BoundSeries[]): Extents {
  let lo = Infinity;
  let hi = -Infinity;
  for (const s of series) {
    for (const vals of rawValuesByCategory(ctx.bound, s)) for (const v of vals) [lo, hi] = [Math.min(lo, v), Math.max(hi, v)];
  }
  return Number.isFinite(lo) ? { y: [lo, hi] } : {};
}

function buildBoxes(ctx: ChartContext, series: BoundSeries[]): SceneNode[] {
  const o = boxOpts(ctx.spec);
  const out: SceneNode[] = [];
  const n = series.length;
  const fmt3 = createFormatter('#,##0.###');
  series.forEach((s, si) => {
    const xs = ctx.xScale(s);
    const vs = ctx.valueScale(s);
    const step = xs.step || ctx.plot.width / Math.max(1, ctx.bound.categories.length);
    const slot = barSlot(step, n, si, o.gapWidth ?? 100, 0);
    const color = ctx.seriesColor(s);
    const st = ctx.seriesStyle(s);
    const fill = st.fill !== undefined ? ctx.paints.paint(st.fill) : color;
    const stroke = ctx.paints.stroke(st.stroke, { color: ctx.theme.colors.text, width: 1 }) ?? { paint: ctx.theme.colors.text, width: 1 };
    const children: SceneNode[] = [];
    const means: ([number, number] | null)[] = [];
    rawValuesByCategory(ctx.bound, s).forEach((vals, ci) => {
      const b = boxStats(vals, o);
      const p = s.points[ci];
      if (!b || !p) {
        means.push(null);
        return;
      }
      const cx = xs.map(p.x) + slot.offset;
      const w = slot.width;
      const y = (v: number): number => vs.map(v);
      const id = ctx.ids.id('series', s.key, 'point', ci);
      const cat = ctx.bound.categories[ci]?.label ?? p.xKey;
      const datum = ctx.datum(s, p, { n: b.n, min: b.min, q1: round(b.q1 * 1e4) / 1e4, median: round(b.median * 1e4) / 1e4, q3: round(b.q3 * 1e4) / 1e4, max: b.max, mean: round(b.mean * 1e4) / 1e4 });
      const label = `${s.label}, ${cat}: median ${fmt3(b.median)}, Q1 ${fmt3(b.q1)}, Q3 ${fmt3(b.q3)}, whiskers ${fmt3(b.whiskerLow)}–${fmt3(b.whiskerHigh)}, n ${b.n}`;
      // Whiskers + caps.
      const cap = w * 0.25;
      for (const [k, from, to] of [['lo', b.q1, b.whiskerLow], ['hi', b.q3, b.whiskerHigh]] as const) {
        children.push({ kind: 'line', id: `${id}-whisker-${k}`, role: 'error-bar', x1: round(cx), y1: round(y(from)), x2: round(cx), y2: round(y(to)), stroke, aria: { hidden: true } });
        children.push({ kind: 'line', id: `${id}-cap-${k}`, role: 'error-bar', x1: round(cx - cap), y1: round(y(to)), x2: round(cx + cap), y2: round(y(to)), stroke, aria: { hidden: true } });
      }
      children.push({
        kind: 'rect',
        id,
        role: 'series-mark',
        x: round(cx - w / 2),
        y: round(Math.min(y(b.q1), y(b.q3))),
        width: round(w),
        height: round(Math.abs(y(b.q3) - y(b.q1))),
        ...(fill !== undefined ? { fill } : {}),
        stroke,
        ...(st.opacity !== undefined ? { opacity: st.opacity } : {}),
        datum,
        aria: { label, focusable: true },
      });
      children.push({ kind: 'line', id: `${id}-median`, role: 'series-line', x1: round(cx - w / 2), y1: round(y(b.median)), x2: round(cx + w / 2), y2: round(y(b.median)), stroke: { ...stroke, width: 1.5 }, aria: { hidden: true } });
      if (o.showMean ?? true) children.push(markerMark(`${id}-mean`, 'marker', 'x', cx, y(b.mean), 7, undefined, { paint: ctx.theme.colors.text, width: 1.5 }, { aria: { hidden: true } }));
      means.push([cx, y(b.mean)]);
      if (o.showOutliers ?? true) {
        b.outliers.forEach((v, k) => children.push({ kind: 'circle', id: `${id}-outlier-${k}`, role: 'marker', cx: round(cx), cy: round(y(v)), r: 2.5, fill: ctx.theme.colors.background, stroke: { paint: color, width: 1.25 }, datum: ctx.datum(s, p, { value: v, outlier: true }), aria: { label: `${s.label}, ${cat}: outlier ${fmt3(v)}` } }));
      }
      if (o.showInnerPoints) {
        const inner = b.values.filter((v) => !b.outliers.includes(v));
        inner.forEach((v, k) => {
          const jx = (o.jitter ?? 0) * w * (hash01(ci * 1009 + k * 31 + si) - 0.5);
          children.push({ kind: 'circle', id: `${id}-inner-${k}`, role: 'marker', cx: round(cx + jx), cy: round(y(v)), r: 1.75, fill: ctx.theme.colors.background, stroke: { paint: ctx.theme.colors.text, width: 1 }, aria: { hidden: true } });
        });
      }
    });
    if (o.showMeanLine) {
      const ls = ctx.paints.stroke(undefined, { color: ctx.theme.colors.text, width: 1, dash: [4, 3] });
      if (ls) children.push({ kind: 'path', id: ctx.ids.id('series', s.key, 'meanline'), role: 'series-line', d: linePath(means, 'linear'), stroke: ls, aria: { hidden: true } });
    }
    out.push({ kind: 'group', id: ctx.ids.id('series', s.key), role: 'series', children, aria: { label: s.label } });
  });
  return out;
}

/** Box & whisker plugin. */
export const boxWhiskerPlugin: ChartTypePlugin = {
  id: 'boxWhisker',
  label: 'Box & whisker',
  description: 'Quartiles (exclusive / inclusive), whiskers, mean markers and line, outliers and inner points.',
  coordinates: 'cartesian',
  bands: true,
  zOrder: 20,
  fieldRequirements: [
    { channel: 'y', required: true, types: ['number'], multiple: true, description: 'Values (one row per observation)' },
    { channel: 'x', required: false, types: ['string', 'number', 'date'], description: 'Groups' },
    { channel: 'series', required: false, types: ['string', 'number'], description: 'Series' },
  ],
  supportedOptions: ['quartileMethod', 'showMean', 'showMeanLine', 'showOutliers', 'showInnerPoints', 'jitter', 'whiskers', 'gapWidth'].map((k) => `options.boxWhisker.${k}`),
  gallery: { group: 'Excel parity', ids: ['CT-53', 'CO-50', 'CO-51', 'CO-52', 'CO-53', 'CO-54', 'CO-55', 'CO-56', 'AL-32', 'AL-33', 'BX-96'] },
  prepare: ({ spec, table }) => {
    if (spec.encodings.x && table.field(spec.encodings.x)) return { spec, table };
    const y = firstMeasure(spec);
    const label = y ? (table.field(y)?.label ?? y) : '';
    return { spec: { ...spec, encodings: { ...spec.encodings, x: '__group' } }, table: table.withColumn('__group', Array.from({ length: table.rowCount }, () => label), 'string', 'Group') };
  },
  extent: boxExtent,
  buildMarks: buildBoxes,
};
