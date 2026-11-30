/**
 * Compact visuals: sparklines (research D BX-40; line, column, win/loss with high/low/first/last/negative markers)
 * and KPI tiles (BX-41; value, absolute and % delta vs a comparison, direction arrow with polarity, status colour
 * by thresholds, optional sparkline). `sparklineMarks` is shared with table cells.
 *
 * @packageDocumentation
 */
import type { ChartTheme, KpiOptions, SceneNode, SparklineOptions } from '@chartmaker/contracts';
import type { BoundSeries } from '../data/bind.js';
import { createFormatter } from '../format/number-format.js';
import { fmt, linePath } from '../geometry/curves.js';
import type { Box } from '../layout/label-placement.js';
import { round, textMark } from '../scene/marks.js';
import { verticalMetrics } from '../text/measure.js';
import type { ChartContext, ChartTypePlugin } from '../plugins/types.js';
import { fitText, rectMark, textWidth } from './shared.js';

/**
 * Marks of a sparkline of `values` inside `box` (pure; used by the sparkline plugin and table cells).
 * Ids are `${idPrefix}-…`.
 */
export function sparklineMarks(values: readonly (number | null)[], box: Box, opts: SparklineOptions, theme: ChartTheme, color: string, idPrefix: string): SceneNode[] {
  const kind = opts.kind ?? 'line';
  const defined = values.filter((v): v is number => v !== null && Number.isFinite(v));
  if (!defined.length) return [];
  const pad = kind === 'line' ? 2 : 1;
  const lo = opts.min ?? Math.min(0, ...defined);
  const hi = opts.max ?? Math.max(0, ...defined);
  const lo2 = kind === 'line' && opts.min === undefined ? Math.min(...defined) : lo;
  const hi2 = kind === 'line' && opts.max === undefined ? Math.max(...defined) : hi;
  const span = hi2 - lo2 || 1;
  const n = values.length;
  const x = (i: number): number => box.x + pad + (n <= 1 ? (box.width - 2 * pad) / 2 : (i * (box.width - 2 * pad)) / (n - 1));
  const y = (v: number): number => box.y + pad + (1 - (v - lo2) / span) * (box.height - 2 * pad);
  const out: SceneNode[] = [];
  const neg = opts.negativeColor ?? theme.colors.negative;
  if (kind === 'line') {
    out.push({ kind: 'path', id: `${idPrefix}-line`, role: 'series-line', d: linePath(values.map((v, i) => (v === null ? null : [x(i), y(v)])), 'linear'), stroke: { paint: color, width: 1.5, join: 'round', cap: 'round' }, aria: { hidden: true } });
  } else {
    const slot = (box.width - 2 * pad) / Math.max(1, n);
    const w = Math.max(1, slot * 0.75);
    const zero = kind === 'winLoss' ? box.y + box.height / 2 : y(Math.max(lo2, Math.min(hi2, 0)));
    values.forEach((v, i) => {
      if (v === null) return;
      const cx = box.x + pad + slot * (i + 0.5);
      const top = kind === 'winLoss' ? (v > 0 ? box.y + pad : v < 0 ? zero + 1 : zero) : y(v);
      const bottom = kind === 'winLoss' ? (v > 0 ? zero - 1 : v < 0 ? box.y + box.height - pad : zero) : zero;
      out.push(rectMark(`${idPrefix}-bar-${i}`, 'series-mark', cx - w / 2, Math.min(top, bottom), w, Math.max(v === 0 ? 0 : 1, Math.abs(bottom - top)), { fill: v < 0 ? neg : color, aria: { hidden: true } }));
    });
  }
  if (opts.axis && lo2 < 0 && hi2 > 0) {
    out.push({ kind: 'line', id: `${idPrefix}-axis`, role: 'axis-line', x1: round(box.x), y1: round(y(0)), x2: round(box.x + box.width), y2: round(y(0)), stroke: { paint: theme.colors.axis, width: 0.75 }, aria: { hidden: true } });
  }
  if (kind === 'line') {
    const m = opts.markers ?? {};
    const idx = values.map((_, i) => i).filter((i) => values[i] !== null);
    const max = Math.max(...defined);
    const min = Math.min(...defined);
    const marks = new Map<number, string>();
    if (m.all) for (const i of idx) marks.set(i, color);
    if (m.negative) for (const i of idx) if ((values[i] as number) < 0) marks.set(i, neg);
    if (m.first) marks.set(idx[0] as number, color);
    if (m.last) marks.set(idx[idx.length - 1] as number, color);
    if (m.high) marks.set(idx.find((i) => values[i] === max) as number, opts.highColor ?? theme.colors.positive);
    if (m.low) marks.set(idx.find((i) => values[i] === min) as number, opts.lowColor ?? theme.colors.negative);
    for (const [i, c] of [...marks.entries()].sort((a, b) => a[0] - b[0])) {
      out.push({ kind: 'circle', id: `${idPrefix}-m-${i}`, role: 'marker', cx: round(x(i)), cy: round(y(values[i] as number)), r: 2, fill: c, aria: { hidden: true } });
    }
  }
  return out;
}

function buildSparkline(ctx: ChartContext, series: BoundSeries[]): SceneNode[] {
  const o = ctx.spec.options?.sparkline ?? {};
  return series.map((s, si) => {
    const h = ctx.plot.height / Math.max(1, series.length);
    const box = { x: ctx.plot.x, y: ctx.plot.y + si * h, width: ctx.plot.width, height: h };
    const children = sparklineMarks(s.points.map((p) => p.raw), box, o, ctx.theme, ctx.seriesColor(s), ctx.ids.id('series', s.key, 'spark'));
    // Invisible hit points carry the data.
    const n = s.points.length;
    s.points.forEach((p, i) => {
      if (p.raw === null) return;
      children.push({ kind: 'circle', id: ctx.ids.id('series', s.key, 'point', p.index), role: 'marker', cx: round(box.x + (n <= 1 ? box.width / 2 : (i * box.width) / (n - 1))), cy: round(box.y + box.height / 2), r: 0, datum: ctx.datum(s, p), aria: { label: ctx.pointLabel(s, p), focusable: true } });
    });
    return { kind: 'group', id: ctx.ids.id('series', s.key), role: 'series', children, aria: { label: s.label } };
  });
}

/** Sparkline plugin. */
export const sparklinePlugin: ChartTypePlugin = {
  id: 'sparkline',
  label: 'Sparkline',
  description: 'Word-sized line, column or win/loss chart with high/low/first/last/negative markers.',
  coordinates: 'none',
  fieldRequirements: [
    { channel: 'x', required: false, types: ['string', 'date', 'number'], description: 'Order (e.g. week)' },
    { channel: 'y', required: true, types: ['number'], multiple: true, description: 'Values (one sparkline per measure)' },
  ],
  supportedOptions: ['kind', 'markers', 'highColor', 'lowColor', 'negativeColor', 'axis', 'min', 'max'].map((k) => `options.sparkline.${k}`),
  gallery: { group: 'Compact', ids: ['BX-40'] },
  legendItems: () => [],
  buildMarks: buildSparkline,
};

/** KPI figures: headline value, comparison, absolute and relative delta, status. */
export interface KpiFigures {
  value: number | null;
  comparison: number | null;
  delta: number | null;
  deltaPct: number | null;
  /** `good` / `bad` (polarity-aware), `neutral` when unchanged or unknown. */
  direction: 'good' | 'bad' | 'neutral';
  status: 'good' | 'bad' | 'warning' | 'none';
}

/** Computes KPI figures from a series' values (BX-41). */
export function kpiFigures(values: readonly (number | null)[], opts: KpiOptions = {}): KpiFigures {
  const defined = values.map((v, i) => [v, i] as const).filter((e): e is readonly [number, number] => e[0] !== null && Number.isFinite(e[0]));
  const lastIdx = defined.length - 1;
  const mode = opts.value ?? 'last';
  const value = !defined.length ? null : mode === 'sum' ? defined.reduce((t, e) => t + e[0], 0) : mode === 'mean' ? defined.reduce((t, e) => t + e[0], 0) / defined.length : (defined[lastIdx]?.[0] ?? null);
  const cmpMode = opts.comparison ?? 'previous';
  const comparison = typeof cmpMode === 'number' ? cmpMode : cmpMode === 'first' ? (defined[0]?.[0] ?? null) : mode === 'last' ? (defined[lastIdx - 1]?.[0] ?? null) : null;
  const delta = value !== null && comparison !== null ? value - comparison : null;
  const deltaPct = delta !== null && comparison ? delta / Math.abs(comparison) : null;
  const higher = opts.higherIsBetter ?? true;
  const direction = delta === null || delta === 0 ? 'neutral' : (delta > 0) === higher ? 'good' : 'bad';
  let status: KpiFigures['status'] = 'none';
  const th = opts.thresholds;
  if (th && value !== null) {
    const good = th.good !== undefined && (higher ? value >= th.good : value <= th.good);
    const bad = th.bad !== undefined && (higher ? value <= th.bad : value >= th.bad);
    status = good ? 'good' : bad ? 'bad' : 'warning';
  }
  return { value, comparison, delta, deltaPct, direction, status };
}

function buildKpi(ctx: ChartContext, series: BoundSeries[]): SceneNode[] {
  const s = series[0];
  if (!s) return [];
  const o = ctx.spec.options?.kpi ?? {};
  const f = kpiFigures(s.points.map((p) => p.raw), o);
  const box = ctx.plot;
  const muted = ctx.theme.colors.textMuted;
  const fmtV = o.numberFormat ? createFormatter(o.numberFormat) : (v: number) => ctx.formatValue(s, v);
  const fmtD = createFormatter(o.deltaFormat ?? '+#,##0.##;-#,##0.##;0');
  const pct = createFormatter('+0.0%;-0.0%;0.0%');
  const out: SceneNode[] = [];
  const statusColor = f.status === 'good' ? ctx.theme.colors.positive : f.status === 'bad' ? ctx.theme.colors.negative : f.status === 'warning' ? '#e0a100' : undefined;
  const accent = 4;
  if (statusColor) out.push(rectMark(ctx.ids.id('kpi', 'status'), 'band', box.x, box.y, accent, box.height, { fill: statusColor, rx: 2, aria: { label: `Status ${f.status}` } }));
  const x = box.x + (statusColor ? accent + 10 : 2);
  const w = box.x + box.width - x;
  const cap = ctx.font('tick');
  const cvm = verticalMetrics(cap);
  const caption = fitText(o.label ?? s.label, cap, w);
  out.push(textMark(ctx.ids.id('kpi', 'caption'), 'title', caption, x, box.y + cvm.ascent, cap, muted, 'start'));
  const spark = (o.sparkline ?? true) && s.points.length > 1;
  const sparkH = spark ? Math.min(40, box.height * 0.28) : 0;
  const valueSize = Math.max(12, Math.min(40, (box.height - sparkH - cap.size * 3) * 0.75, w / 5));
  const vf = { ...ctx.font('label'), size: valueSize, weight: 600 };
  const vvm = verticalMetrics(vf);
  const valueText = f.value === null ? '–' : fmtV(f.value);
  const vy = box.y + cap.size * 1.4 + vvm.ascent + 2;
  out.push(
    textMark(ctx.ids.id('series', s.key, 'value'), 'series-mark', valueText, x, vy, vf, ctx.theme.colors.text, 'start', {
      aria: { label: `${o.label ?? s.label}: ${valueText}${f.delta !== null ? `, ${f.delta >= 0 ? 'up' : 'down'} ${fmtD(f.delta)}${f.deltaPct !== null ? ` (${pct(f.deltaPct)})` : ''}` : ''}`, focusable: true },
      ...(s.points.length ? { datum: ctx.datum(s, s.points[s.points.length - 1] as BoundSeries['points'][number], { delta: f.delta, deltaPct: f.deltaPct }) } : {}),
    }),
  );
  if (f.delta !== null) {
    const dColor = f.direction === 'good' ? ctx.theme.colors.positive : f.direction === 'bad' ? ctx.theme.colors.negative : muted;
    const df = { ...cap, weight: 600 };
    const dy = vy + cvm.ascent + 8;
    const a = cap.size * 0.8;
    const up = f.delta > 0;
    if (f.delta !== 0) {
      out.push({ kind: 'path', id: ctx.ids.id('kpi', 'arrow'), role: 'marker', d: up ? `M${fmt(x)},${fmt(dy)}L${fmt(x + a)},${fmt(dy)}L${fmt(x + a / 2)},${fmt(dy - a)}Z` : `M${fmt(x)},${fmt(dy - a)}L${fmt(x + a)},${fmt(dy - a)}L${fmt(x + a / 2)},${fmt(dy)}Z`, fill: dColor, aria: { hidden: true } });
    }
    const text = `${fmtD(f.delta)}${f.deltaPct !== null ? ` (${pct(f.deltaPct)})` : ''}`;
    out.push(textMark(ctx.ids.id('kpi', 'delta'), 'data-label', fitText(text, df, w - a - 4), x + a + 4, dy, df, dColor, 'start', { aria: { hidden: true } }));
    const cmp = typeof o.comparison === 'number' ? 'vs target' : o.comparison === 'first' ? 'vs first' : 'vs previous';
    const tw = textWidth(text, df) + a + 10;
    if (tw + textWidth(cmp, cap) < w) out.push(textMark(ctx.ids.id('kpi', 'cmp'), 'data-label', cmp, x + tw, dy, cap, muted, 'start', { aria: { hidden: true } }));
  }
  if (spark) {
    out.push(...sparklineMarks(s.points.map((p) => p.raw), { x, y: box.y + box.height - sparkH, width: w, height: sparkH }, { kind: 'line', markers: { last: true } }, ctx.theme, ctx.seriesColor(s), ctx.ids.id('kpi', 'spark')));
  }
  return [{ kind: 'group', id: ctx.ids.id('series', s.key), role: 'series', children: out, aria: { label: s.label } }];
}

/** KPI tile plugin. */
export const kpiPlugin: ChartTypePlugin = {
  id: 'kpi',
  label: 'KPI tile',
  description: 'Headline value with delta vs a comparison (polarity-aware arrow), status colour and sparkline.',
  coordinates: 'none',
  fieldRequirements: [
    { channel: 'y', required: true, types: ['number'], description: 'Measure' },
    { channel: 'x', required: false, types: ['string', 'date'], description: 'Order (e.g. week)' },
  ],
  supportedOptions: ['value', 'comparison', 'higherIsBetter', 'thresholds', 'sparkline', 'numberFormat', 'deltaFormat', 'label'].map((k) => `options.kpi.${k}`),
  gallery: { group: 'Compact', ids: ['BX-41'] },
  legendItems: () => [],
  buildMarks: buildKpi,
};
