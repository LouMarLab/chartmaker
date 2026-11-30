/**
 * Stock charts (research D CT-47..50, CO-61/62): high-low-close (vertical high-low line with a close tick) and
 * open-high-low-close candlesticks (up/down bars between open and close, high-low wicks), optional volume columns
 * on the secondary axis.
 *
 * @packageDocumentation
 */
import type { SceneNode, StockOptions } from '@chartmaker/contracts';
import type { BoundPoint, BoundSeries } from '../data/bind.js';
import { round } from '../scene/marks.js';
import type { ChartContext, ChartTypePlugin, Extents, ExtentContext, LegendItem } from '../plugins/types.js';
import { barSlot } from '../plugins/column.js';
import { num } from './shared.js';

/** OHLC values of a bound point (from the `open/high/low/close` encodings; `close` falls back to y). */
export interface Ohlc {
  open: number | null;
  high: number | null;
  low: number | null;
  close: number | null;
  volume: number | null;
}

/** Reads OHLC + volume from a point's extra cells. */
export function ohlcOf(spec: ExtentContext['spec'], p: BoundPoint): Ohlc {
  const e = spec.encodings;
  const get = (ref: string | undefined): number | null => (ref ? num(p.extra[ref]) : null);
  return { open: get(e.open), high: get(e.high), low: get(e.low), close: get(e.close) ?? p.raw, volume: get(e.volume) };
}

function opts(spec: ExtentContext['spec']): StockOptions {
  return spec.options?.stock ?? {};
}

function volumeOn(spec: ExtentContext['spec']): boolean {
  return !!spec.encodings.volume && opts(spec).volume?.visible !== false;
}

function stockExtent(ctx: ExtentContext, series: BoundSeries[]): Extents {
  let lo = Infinity;
  let hi = -Infinity;
  let vhi = 0;
  for (const s of series) {
    for (const p of s.points) {
      const o = ohlcOf(ctx.spec, p);
      for (const v of [o.open, o.high, o.low, o.close]) if (v !== null) [lo, hi] = [Math.min(lo, v), Math.max(hi, v)];
      if (o.volume !== null) vhi = Math.max(vhi, o.volume);
    }
  }
  const out: Extents = Number.isFinite(lo) ? { y: [lo, hi] } : {};
  if (volumeOn(ctx.spec)) out.y2 = [0, vhi || 1];
  return out;
}

function buildStock(ctx: ChartContext, series: BoundSeries[]): SceneNode[] {
  const o = opts(ctx.spec);
  const out: SceneNode[] = [];
  const kind = o.kind ?? (ctx.spec.encodings.open ? 'ohlc' : 'hlc');
  for (const s of series) {
    const xs = ctx.xScale(s);
    const step = xs.step || ctx.plot.width / Math.max(1, s.points.length);
    const bodyW = step / (1 + Math.min(500, Math.max(0, o.gapWidth ?? 150)) / 100);
    const volume: SceneNode[] = [];
    const children: SceneNode[] = [];
    const wickStroke = o.highLowLines === false ? undefined : ctx.paints.stroke(ctx.seriesStyle(s).stroke, { color: ctx.theme.colors.text, width: 1 });
    const y2 = ctx.scales.y2;
    if (volumeOn(ctx.spec) && y2) {
      const vw = barSlot(step, 1, 0, o.volume?.gapWidth ?? 150, 0).width;
      const vcolor = o.volume?.color ?? ctx.theme.colors.neutral;
      for (const p of s.points) {
        const v = ohlcOf(ctx.spec, p).volume;
        if (v === null) continue;
        const cx = xs.map(p.x);
        const top = y2.map(v);
        volume.push({
          kind: 'rect',
          id: ctx.ids.id('series', s.key, 'volume', p.index),
          role: 'series-mark',
          x: round(cx - vw / 2),
          y: round(Math.min(top, y2.baseline)),
          width: round(vw),
          height: round(Math.abs(y2.baseline - top)),
          fill: vcolor,
          opacity: 0.45,
          datum: ctx.datum(s, p, { volume: v }),
          aria: { label: `Volume ${ctx.bound.categories[p.index]?.label ?? p.xKey}: ${ctx.formatValue({ ...s, yAxis: 'y2' }, v)}` },
        });
      }
    }
    for (const p of s.points) {
      const v = ohlcOf(ctx.spec, p);
      const cx = xs.map(p.x);
      const vs = ctx.valueScale(s);
      const label = `${ctx.bound.categories[p.index]?.label ?? p.xKey}: ${[
        v.open !== null ? `open ${ctx.formatValue(s, v.open)}` : '',
        v.high !== null ? `high ${ctx.formatValue(s, v.high)}` : '',
        v.low !== null ? `low ${ctx.formatValue(s, v.low)}` : '',
        v.close !== null ? `close ${ctx.formatValue(s, v.close)}` : '',
      ]
        .filter(Boolean)
        .join(', ')}`;
      const datum = ctx.datum(s, p, { open: v.open, high: v.high, low: v.low, close: v.close });
      if (wickStroke && v.high !== null && v.low !== null) {
        children.push({ kind: 'line', id: ctx.ids.id('series', s.key, 'hl', p.index), role: 'high-low-line', x1: round(cx), y1: round(vs.map(v.high)), x2: round(cx), y2: round(vs.map(v.low)), stroke: wickStroke, aria: { hidden: true } });
      }
      const id = ctx.ids.id('series', s.key, 'point', p.index);
      if (kind === 'ohlc' && v.open !== null && v.close !== null) {
        const up = v.close >= v.open;
        const fill = up ? (o.upColor ?? ctx.theme.colors.background) : (o.downColor ?? ctx.theme.colors.text);
        const ya = vs.map(v.open);
        const yb = vs.map(v.close);
        children.push({
          kind: 'rect',
          id,
          role: 'up-down-bar',
          x: round(cx - bodyW / 2),
          y: round(Math.min(ya, yb)),
          width: round(bodyW),
          height: round(Math.max(1, Math.abs(ya - yb))),
          fill,
          stroke: { paint: ctx.theme.colors.text, width: 1 },
          datum,
          aria: { label, focusable: true },
        });
      } else if (v.close !== null) {
        // HLC: close tick to the right; the hit target is a zero-size rect spanning the wick.
        const yc = vs.map(v.close);
        children.push({ kind: 'line', id: `${id}-close`, role: 'marker', x1: round(cx), y1: round(yc), x2: round(cx + Math.max(3, bodyW / 2)), y2: round(yc), stroke: { paint: ctx.theme.colors.text, width: 1.5 }, aria: { hidden: true } });
        if (kind === 'ohlc' && v.open !== null) {
          const yo = vs.map(v.open);
          children.push({ kind: 'line', id: `${id}-open`, role: 'marker', x1: round(cx - Math.max(3, bodyW / 2)), y1: round(yo), x2: round(cx), y2: round(yo), stroke: { paint: ctx.theme.colors.text, width: 1.5 }, aria: { hidden: true } });
        }
        children.push({ kind: 'circle', id, role: 'marker', cx: round(cx), cy: round(yc), r: 0, datum, aria: { label, focusable: true } });
      }
      if (v.close !== null) ctx.addLabel({ series: s, point: p, x: cx, y: vs.map(v.close), defaultPosition: 'right' });
    }
    if (volume.length) out.push({ kind: 'group', id: ctx.ids.id('series', s.key, 'volume'), role: 'series', children: volume, aria: { label: 'Volume' } });
    out.push({ kind: 'group', id: ctx.ids.id('series', s.key), role: 'series', children, aria: { label: s.label } });
  }
  return out;
}

/** Stock chart plugin. */
export const stockPlugin: ChartTypePlugin = {
  id: 'stock',
  label: 'Stock',
  description: 'High-low-close or open-high-low-close candlesticks, optional volume on a secondary axis.',
  coordinates: 'cartesian',
  bands: true,
  zOrder: 25,
  fieldRequirements: [
    { channel: 'x', required: true, types: ['date', 'string'], description: 'Date' },
    { channel: 'high', required: true, types: ['number'], description: 'High' },
    { channel: 'low', required: true, types: ['number'], description: 'Low' },
    { channel: 'close', required: true, types: ['number'], description: 'Close' },
    { channel: 'open', required: false, types: ['number'], description: 'Open (candlesticks)' },
    { channel: 'volume', required: false, types: ['number'], description: 'Volume (secondary axis)' },
  ],
  supportedOptions: ['options.stock.kind', 'options.stock.gapWidth', 'options.stock.upColor', 'options.stock.downColor', 'options.stock.highLowLines', 'options.stock.volume', 'referenceLines', 'annotations', 'trendlines'],
  gallery: { group: 'Excel parity', ids: ['CT-47', 'CT-48', 'CT-49', 'CT-50', 'CO-61', 'CO-62', 'EL-80', 'EL-81'] },
  prepare: ({ spec, table }) => {
    const e = spec.encodings;
    if (e.y !== undefined) return { spec, table };
    const y = e.close ?? e.high;
    return { spec: y ? { ...spec, encodings: { ...e, y } } : spec, table };
  },
  extraAxes: (spec) => (volumeOn(spec) ? ['y2'] : []),
  defaultAxes: (spec) => (volumeOn(spec) ? { y2: { title: 'Volume', gridlines: { major: false } } } : {}),
  extent: stockExtent,
  legendItems: (ctx, series): LegendItem[] => {
    const items: LegendItem[] = series.map((s) => ({ key: s.key, label: s.label, swatch: { kind: 'line', stroke: { paint: ctx.theme.colors.text, width: 1.5 } }, seriesKey: s.key }));
    if (volumeOn(ctx.spec)) items.push({ key: 'volume', label: 'Volume', swatch: { kind: 'rect', fill: ctx.spec.options?.stock?.volume?.color ?? ctx.theme.colors.neutral } });
    return items;
  },
  buildMarks: buildStock,
};
