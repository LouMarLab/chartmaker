/**
 * Waterfall (research D CT-54, CO-70..73, AL-34) and funnel (CT-55, CO-80) charts.
 *
 * @packageDocumentation
 */
import type { ChartSpec, SceneNode, WaterfallOptions } from '@chartmaker/contracts';
import type { BoundData, BoundSeries } from '../data/bind.js';
import { toNumber } from '../data/table.js';
import { createFormatter } from '../format/number-format.js';
import { barSlot } from '../plugins/column.js';
import { round } from '../scene/marks.js';
import { verticalMetrics } from '../text/measure.js';
import type { ChartContext, ChartTypePlugin, Extents, ExtentContext, LegendItem } from '../plugins/types.js';
import { categoryLabel, centeredText, fitText, inkOn, paletteColor, pointOverrideOf, rectMark, textWidth } from './shared.js';

/** One waterfall step. */
export interface WaterfallStep {
  /** Bar from `from` to `to` (data units). */
  from: number;
  to: number;
  kind: 'increase' | 'decrease' | 'total';
  /** Running total after this step. */
  running: number;
}

/**
 * Waterfall running totals (AL-34): R₀ = 0; a normal point draws R → R + v; a total point draws 0 → v and sets
 * R = v. Missing values are skipped (`null`).
 */
export function waterfallSteps(values: readonly (number | null)[], totals: readonly boolean[]): (WaterfallStep | null)[] {
  let r = 0;
  return values.map((v, i) => {
    if (v === null) return null;
    if (totals[i]) {
      r = v;
      return { from: 0, to: v, kind: 'total', running: r };
    }
    const from = r;
    r += v;
    return { from, to: r, kind: v >= 0 ? 'increase' : 'decrease', running: r };
  });
}

function wfOpts(spec: ChartSpec): WaterfallOptions {
  return spec.options?.waterfall ?? {};
}

/** Total flags per point of a series (CO-70): `options.waterfall.totals`, `totalField` or point overrides. */
export function totalFlags(spec: ChartSpec, bound: BoundData, s: BoundSeries): boolean[] {
  const o = wfOpts(spec);
  const totals = new Set((o.totals ?? []).map(String));
  const col = o.totalField ? bound.table.col(o.totalField) : undefined;
  return s.points.map((p) => {
    const ov = s.spec?.points?.find((x) => (x.match.x !== undefined ? String(x.match.x) === p.xKey || String(x.match.x) === bound.categories[p.index]?.label : x.match.index === p.index));
    if (ov?.total !== undefined) return ov.total;
    if (totals.has(p.xKey) || totals.has(bound.categories[p.index]?.label ?? '')) return true;
    if (col && p.rowIndex !== null) {
      const v = col[p.rowIndex];
      return v === true || v === 'true' || v === 'TRUE' || toNumber(v ?? null) === 1;
    }
    return false;
  });
}

function wfExtent(ctx: ExtentContext, series: BoundSeries[]): Extents {
  let lo = 0;
  let hi = 0;
  for (const s of series) {
    for (const st of waterfallSteps(s.points.map((p) => p.raw), totalFlags(ctx.spec, ctx.bound, s))) {
      if (!st) continue;
      lo = Math.min(lo, st.from, st.to);
      hi = Math.max(hi, st.from, st.to);
    }
  }
  return { y: [lo, hi] };
}

function wfColors(ctx: ChartContext): Record<WaterfallStep['kind'], string> {
  const o = wfOpts(ctx.spec);
  return { increase: o.increaseColor ?? paletteColor(ctx, 0), decrease: o.decreaseColor ?? paletteColor(ctx, 1), total: o.totalColor ?? paletteColor(ctx, 2) };
}

function buildWaterfall(ctx: ChartContext, series: BoundSeries[]): SceneNode[] {
  const o = wfOpts(ctx.spec);
  const colors = wfColors(ctx);
  const out: SceneNode[] = [];
  const horizontal = ctx.categoryDirection === 'vertical';
  series.forEach((s, si) => {
    const xs = ctx.xScale(s);
    const vs = ctx.valueScale(s);
    const step = xs.step || ctx.plot.width / Math.max(1, s.points.length);
    const slot = barSlot(step, series.length, si, o.gapWidth ?? 50, 0);
    const steps = waterfallSteps(s.points.map((p) => p.raw), totalFlags(ctx.spec, ctx.bound, s));
    const children: SceneNode[] = [];
    const connectors: SceneNode[] = [];
    let prev: { end: number; level: number } | undefined;
    const cStroke = ctx.paints.stroke(ctx.spec.lines?.seriesLines?.style, { color: ctx.theme.colors.textMuted, width: 1 });
    s.points.forEach((p, i) => {
      const st = steps[i];
      if (!st) return;
      const c = xs.map(p.x) + slot.offset;
      const a = vs.map(st.from);
      const b = vs.map(st.to);
      const lo = Math.min(a, b);
      const len = Math.max(0.5, Math.abs(a - b));
      const style = ctx.seriesStyle(s, p);
      const override = pointOverrideOf(ctx, s, p)?.style?.fill;
      const fill = override !== undefined ? (ctx.paints.paint(override) ?? colors[st.kind]) : colors[st.kind];
      const box = horizontal ? { x: lo, y: c - slot.width / 2, width: len, height: slot.width } : { x: c - slot.width / 2, y: lo, width: slot.width, height: len };
      children.push(
        rectMark(ctx.ids.id('series', s.key, 'point', p.index), 'series-mark', box.x, box.y, box.width, box.height, {
          fill,
          ...(style.stroke ? { stroke: ctx.paints.stroke(style.stroke, { color: ctx.theme.colors.text, width: 1 }) ?? { paint: fill, width: 0 } } : {}),
          datum: ctx.datum(s, p, { runningTotal: st.running, kind: st.kind }),
          aria: { label: `${ctx.pointLabel(s, p)} (${st.kind}, running total ${ctx.formatValue(s, st.running)})`, focusable: true },
        }),
      );
      const negative = st.to < st.from;
      ctx.addLabel({
        series: s,
        point: p,
        x: horizontal ? (negative ? box.x : box.x + box.width) : c,
        y: horizontal ? c : negative ? box.y + box.height : box.y,
        bar: { ...box, horizontal, negative },
        defaultPosition: 'outsideEnd',
      });
      const level = vs.map(st.kind === 'total' ? st.to : st.to);
      if (prev && (o.connectors ?? true) && cStroke) {
        connectors.push(
          horizontal
            ? { kind: 'line', id: ctx.ids.id('series', s.key, 'connector', i), role: 'series-line-connector', x1: round(prev.level), y1: round(prev.end), x2: round(prev.level), y2: round(c - slot.width / 2), stroke: cStroke, aria: { hidden: true } }
            : { kind: 'line', id: ctx.ids.id('series', s.key, 'connector', i), role: 'series-line-connector', x1: round(prev.end), y1: round(prev.level), x2: round(c - slot.width / 2), y2: round(prev.level), stroke: cStroke, aria: { hidden: true } },
        );
      }
      prev = { end: c + slot.width / 2, level };
    });
    out.push({ kind: 'group', id: ctx.ids.id('series', s.key), role: 'series', children: [...connectors, ...children], aria: { label: s.label } });
  });
  return out;
}

/** Waterfall plugin. */
export const waterfallPlugin: ChartTypePlugin = {
  id: 'waterfall',
  label: 'Waterfall',
  description: 'Running total bridge: increases, decreases and set-as-total points with connector lines.',
  coordinates: 'cartesian',
  bands: true,
  zOrder: 20,
  fieldRequirements: [
    { channel: 'x', required: true, types: ['string', 'date'], description: 'Steps' },
    { channel: 'y', required: true, types: ['number'], description: 'Change (or total)' },
  ],
  supportedOptions: ['totals', 'totalField', 'connectors', 'gapWidth', 'increaseColor', 'decreaseColor', 'totalColor', 'increaseLabel', 'decreaseLabel', 'totalLabel'].map((k) => `options.waterfall.${k}`).concat(['series.points.total', 'dataLabels']),
  gallery: { group: 'Excel parity', ids: ['CT-54', 'CO-70', 'CO-71', 'CO-72', 'CO-73', 'AL-34', 'EL-17'] },
  extent: wfExtent,
  legendItems: (ctx): LegendItem[] => {
    const o = wfOpts(ctx.spec);
    const c = wfColors(ctx);
    return [
      { key: 'increase', label: o.increaseLabel ?? 'Increase', swatch: { kind: 'rect', fill: c.increase } },
      { key: 'decrease', label: o.decreaseLabel ?? 'Decrease', swatch: { kind: 'rect', fill: c.decrease } },
      { key: 'total', label: o.totalLabel ?? 'Total', swatch: { kind: 'rect', fill: c.total } },
    ];
  },
  buildMarks: buildWaterfall,
};

/** Funnel bar widths: value / max (CT-55). */
export function funnelWidths(values: readonly (number | null)[]): number[] {
  const max = Math.max(0, ...values.map((v) => Math.abs(v ?? 0)));
  return values.map((v) => (max > 0 && v !== null ? Math.abs(v) / max : 0));
}

function buildFunnel(ctx: ChartContext, series: BoundSeries[]): SceneNode[] {
  const s = series[0];
  if (!s) return [];
  const o = ctx.spec.options?.funnel ?? {};
  const font = ctx.font('tick');
  const labels = s.points.map((p) => categoryLabel(ctx, p));
  const labelW = Math.min(ctx.plot.width * 0.35, Math.max(0, ...labels.map((l) => textWidth(l, font))) + 8);
  const area = { x: ctx.plot.x + labelW, y: ctx.plot.y, width: Math.max(1, ctx.plot.width - labelW), height: ctx.plot.height };
  const n = s.points.length;
  const step = area.height / Math.max(1, n);
  const barH = step / (1 + Math.min(500, Math.max(0, o.gapWidth ?? 6)) / 100);
  const widths = funnelWidths(s.points.map((p) => p.raw));
  const children: SceneNode[] = [];
  const axis: SceneNode[] = [];
  const pct = createFormatter('0%');
  const vm = verticalMetrics(font);
  s.points.forEach((p, i) => {
    if (p.raw === null) return;
    const w = (widths[i] as number) * area.width;
    const cy = area.y + step * (i + 0.5);
    const x = area.x + (area.width - w) / 2;
    const st = ctx.seriesStyle(s, p);
    const fill = st.fill !== undefined ? (ctx.paints.paint(st.fill) ?? ctx.seriesColor(s)) : o.varyColors ? paletteColor(ctx, i) : ctx.seriesColor(s);
    children.push(
      rectMark(ctx.ids.id('series', s.key, 'point', p.index), 'series-mark', x, cy - barH / 2, w, barH, {
        fill,
        ...(st.cornerRadius ? { rx: st.cornerRadius } : {}),
        datum: ctx.datum(s, p),
        aria: { label: ctx.pointLabel(s, p), focusable: true },
      }),
    );
    axis.push(centeredText(ctx.ids.id('funnel', 'label', i), 'axis-label', fitText(labels[i] as string, font, labelW - 8), area.x - 8, cy, font, ctx.theme.colors.textMuted, 'end'));
    const mode = o.labels ?? 'value';
    if (mode !== 'none') {
      const first = s.points[0]?.raw ?? null;
      const prevV = i > 0 ? (s.points[i - 1]?.raw ?? null) : null;
      const text =
        mode === 'percentOfFirst' && first ? pct(p.raw / first) : mode === 'percentOfPrevious' ? (prevV ? pct(p.raw / prevV) : pct(1)) : ctx.formatValue(s, p.raw);
      const lf = ctx.font('label');
      const fits = textWidth(text, lf) + 6 <= w && barH >= vm.ascent;
      children.push(centeredText(ctx.ids.id('label', s.key, p.index), 'data-label', text, fits ? area.x + area.width / 2 : x + w + 4, cy, lf, fits ? inkOn(fill, ctx.theme) : ctx.theme.colors.text, fits ? 'middle' : 'start', { aria: { hidden: true } }));
    }
  });
  return [
    { kind: 'group', id: ctx.ids.id('funnel', 'axis'), role: 'axis', children: axis, aria: { hidden: true } },
    { kind: 'group', id: ctx.ids.id('series', s.key), role: 'series', children, aria: { label: s.label } },
  ];
}

/** Funnel plugin. */
export const funnelPlugin: ChartTypePlugin = {
  id: 'funnel',
  label: 'Funnel',
  description: 'Centred bars in data order, width proportional to value; category labels on the left.',
  coordinates: 'none',
  fieldRequirements: [
    { channel: 'x', required: true, types: ['string'], description: 'Stages' },
    { channel: 'y', required: true, types: ['number'], description: 'Value' },
  ],
  supportedOptions: ['options.funnel.gapWidth', 'options.funnel.labels', 'options.funnel.varyColors'],
  gallery: { group: 'Excel parity', ids: ['CT-55', 'CO-80'] },
  legendItems: () => [],
  buildMarks: buildFunnel,
};
