/**
 * Planning visuals beyond Excel (research D BX-20..30): S-curve with forecast to completion and forecast cone,
 * variance (plan vs actual with difference bars or arrows), dumbbell, lollipop, bullet, capacity vs demand and
 * slope charts.
 *
 * @packageDocumentation
 */
import type { ChartSpec, SceneNode, SceneStroke, TransformSpec } from '@chartmaker/contracts';
import type { BoundSeries } from '../data/bind.js';
import { toNumber } from '../data/table.js';
import { createFormatter } from '../format/number-format.js';
import { fmt, linePath, polygonPath } from '../geometry/curves.js';
import { shadedGapBands } from '../geometry/shaded-gap.js';
import { barSlot, columnPlugin } from '../plugins/column.js';
import { lineSwatch, markerStyle, pointMarks, seriesStroke } from '../plugins/shared.js';
import { buildCategoryScale } from '../scales/axis-scale.js';
import { markerMark, round, textMark } from '../scene/marks.js';
import { applyTransforms } from '../transforms/apply.js';
import { verticalMetrics } from '../text/measure.js';
import type { ChartContext, ChartTypePlugin, Extents, ExtentContext, LegendItem } from '../plugins/types.js';
import { rectMark } from './shared.js';

function measures(spec: ChartSpec): string[] {
  const y = spec.encodings.y;
  return y === undefined ? [] : Array.isArray(y) ? y : [y];
}

function lineMarks(ctx: ChartContext, s: BoundSeries, markers: boolean, stroke?: SceneStroke): SceneNode {
  const st = stroke ?? seriesStroke(ctx, s);
  const children: SceneNode[] = [];
  const pts = s.points.map((p) => (p.y === null ? null : ctx.position(s, p.x, p.y)));
  if (st) children.push({ kind: 'path', id: ctx.ids.id('series', s.key, 'line'), role: 'series-line', d: linePath(ctx.bound.emptyCells === 'connect' ? pts.filter((p) => p !== null) : pts, s.spec?.curve ?? 'linear'), stroke: st, aria: { hidden: true } });
  children.push(...pointMarks(ctx, s, markers));
  for (const p of s.points) {
    const pt = pts[p.index];
    if (pt) ctx.addLabel({ series: s, point: p, x: pt[0], y: pt[1], defaultPosition: 'right' });
  }
  return { kind: 'group', id: ctx.ids.id('series', s.key), role: 'series', children, aria: { label: s.label } };
}

// ---------------------------------------------------------------------------------------------------------------
// S-curve with forecast (BX-20..23).

/** Forecast to completion of a cumulative series. */
export interface SCurveForecast {
  /** Data date (x of the last defined point, or the configured one). */
  dataDate: number;
  /** Cumulative value at the data date. */
  current: number;
  target: number;
  /** x units per period (median spacing of the points). */
  period: number;
  /** Rate per period over the last k periods. */
  recentRate: number;
  /** Completion x for each rate (Infinity when the rate is ≤ 0). */
  completion: { recent: number; chosen?: number; fast?: number; slow?: number };
  /** Cone rates (fast = optimistic, slow = pessimistic), when requested. */
  cone?: { fast: number; slow: number };
}

/**
 * S-curve forecast (BX-21..23): recent rate = (cum[last] − cum[last−k]) / k periods; completion = data date +
 * (target − current) / rate periods. The cone uses the min/max of the rolling k-period rates (or ± percent).
 */
export function sCurveForecast(
  xs: readonly number[],
  cum: readonly (number | null)[],
  opts: { target: number; recentPeriods?: number; chosenRate?: number; dataDate?: number; cone?: { mode?: 'rollingMinMax' | 'percent'; percent?: number } },
): SCurveForecast | undefined {
  const idx = xs.map((_, i) => i).filter((i) => cum[i] !== null && Number.isFinite(cum[i] as number) && Number.isFinite(xs[i] as number) && (opts.dataDate === undefined || (xs[i] as number) <= opts.dataDate));
  if (idx.length < 2) return undefined;
  const last = idx[idx.length - 1] as number;
  const diffs = idx.slice(1).map((i, k) => (xs[i] as number) - (xs[idx[k] as number] as number)).sort((a, b) => a - b);
  const period = diffs[Math.floor(diffs.length / 2)] || 1;
  const k = Math.max(1, Math.min(idx.length - 1, opts.recentPeriods ?? 4));
  const ref = idx[idx.length - 1 - k] as number;
  const current = cum[last] as number;
  const periods = ((xs[last] as number) - (xs[ref] as number)) / period || k;
  const recentRate = (current - (cum[ref] as number)) / periods;
  const remaining = opts.target - current;
  const finish = (rate: number): number => (remaining <= 0 ? (xs[last] as number) : rate > 0 ? (xs[last] as number) + (remaining / rate) * period : Infinity);
  const out: SCurveForecast = { dataDate: xs[last] as number, current, target: opts.target, period, recentRate, completion: { recent: finish(recentRate) } };
  if (opts.chosenRate !== undefined) out.completion.chosen = finish(opts.chosenRate);
  if (opts.cone) {
    let fast = recentRate;
    let slow = recentRate;
    if ((opts.cone.mode ?? 'rollingMinMax') === 'percent') {
      const p = (opts.cone.percent ?? 20) / 100;
      fast = recentRate * (1 + p);
      slow = recentRate * (1 - p);
    } else {
      const rates: number[] = [];
      for (let j = k; j < idx.length; j++) {
        const a = idx[j - k] as number;
        const b = idx[j] as number;
        rates.push(((cum[b] as number) - (cum[a] as number)) / (((xs[b] as number) - (xs[a] as number)) / period || k));
      }
      fast = Math.max(...rates);
      slow = Math.min(...rates);
    }
    out.cone = { fast, slow };
    out.completion.fast = finish(fast);
    out.completion.slow = finish(slow);
  }
  return out;
}

function sOpts(spec: ChartSpec): NonNullable<NonNullable<ChartSpec['options']>['sCurve']> {
  return spec.options?.sCurve ?? {};
}

function forecastFor(spec: ChartSpec, series: BoundSeries[]): { s: BoundSeries; f: SCurveForecast } | undefined {
  const o = sOpts(spec);
  const target = series.find((x) => x.key === o.series) ?? [...series].reverse().find((x) => x.points.some((p) => p.y !== null));
  if (!target) return undefined;
  const other = series.filter((x) => x !== target);
  const bac = o.target ?? Math.max(-Infinity, ...other.flatMap((x) => x.points.map((p) => p.y ?? -Infinity)));
  if (!Number.isFinite(bac)) return undefined;
  const dataDate = o.dataDate !== undefined ? (typeof o.dataDate === 'number' ? o.dataDate : (toNumber(Date.parse(o.dataDate)) ?? undefined)) : undefined;
  const f = sCurveForecast(
    target.points.map((p) => p.x),
    target.points.map((p) => p.y),
    {
      target: bac,
      ...(o.recentPeriods !== undefined ? { recentPeriods: o.recentPeriods } : {}),
      ...(o.chosenRate !== undefined ? { chosenRate: o.chosenRate } : {}),
      ...(dataDate !== undefined ? { dataDate } : {}),
      ...(o.cone?.visible ? { cone: { ...(o.cone.mode ? { mode: o.cone.mode } : {}), ...(o.cone.percent !== undefined ? { percent: o.cone.percent } : {}) } } : {}),
    },
  );
  return f ? { s: target, f } : undefined;
}

function capped(f: SCurveForecast, x: number, maxPeriods: number): number {
  return Math.min(x, f.dataDate + maxPeriods * f.period);
}

function sCurveExtent(ctx: ExtentContext, series: BoundSeries[]): Extents {
  const base: Extents = {};
  let lo = Infinity;
  let hi = -Infinity;
  let xl = Infinity;
  let xh = -Infinity;
  for (const s of series) {
    for (const p of s.points) {
      if (p.y === null) continue;
      [lo, hi] = [Math.min(lo, p.y), Math.max(hi, p.y)];
      [xl, xh] = [Math.min(xl, p.x), Math.max(xh, p.x)];
    }
  }
  const fc = forecastFor(ctx.spec, series);
  if (fc && ctx.bound.xKind !== 'category') {
    const max = sOpts(ctx.spec).maxPeriods ?? 520;
    for (const x of Object.values(fc.f.completion)) if (x !== undefined && Number.isFinite(x)) xh = Math.max(xh, capped(fc.f, x, max));
    hi = Math.max(hi, fc.f.target);
  }
  if (Number.isFinite(lo)) base.y = [Math.min(0, lo), hi];
  if (Number.isFinite(xl)) base.x = [xl, xh];
  return base;
}

function buildSCurve(ctx: ChartContext, series: BoundSeries[]): SceneNode[] {
  const o = sOpts(ctx.spec);
  const out: SceneNode[] = series.map((s) => lineMarks(ctx, s, s.spec?.markers ?? false));
  const fc = forecastFor(ctx.spec, series);
  if (!fc || ctx.bound.xKind === 'category') return out;
  const { s, f } = fc;
  const max = o.maxPeriods ?? 520;
  const at = (x: number, v: number): [number, number] => ctx.position(s, x, v);
  const apex = at(f.dataDate, f.current);
  const color = ctx.seriesColor(s);
  const xf = ctx.xScale(s).format;
  const end = (x: number, rate: number): [number, number] => {
    if (Number.isFinite(x)) return at(capped(f, x, max), Math.min(f.target, f.current + (rate * (capped(f, x, max) - f.dataDate)) / f.period));
    return at(f.dataDate + max * f.period, f.current + rate * max);
  };
  const group: SceneNode[] = [];
  if (f.cone && o.cone?.visible) {
    const a = end(f.completion.fast ?? Infinity, f.cone.fast);
    const b = end(f.completion.slow ?? Infinity, f.cone.slow);
    const tgt = at(f.dataDate, f.target)[1];
    const pts: [number, number][] = [apex, a];
    if (Math.abs(a[1] - tgt) < 0.5 && Math.abs(b[1] - tgt) < 0.5) pts.push([b[0], tgt]);
    pts.push(b);
    group.push({ kind: 'path', id: ctx.ids.id('scurve', 'cone'), role: 'band', d: polygonPath(pts), fill: o.cone.color ?? color, opacity: o.cone.opacity ?? 0.15, aria: { label: `Forecast cone: ${Number.isFinite(f.completion.fast ?? Infinity) ? xf(f.completion.fast as number) : 'never'} to ${Number.isFinite(f.completion.slow ?? Infinity) ? xf(f.completion.slow as number) : 'never'}` } });
  }
  const lines: [string, number, number | undefined][] = [];
  if (o.recentRate ?? true) lines.push(['recent', f.recentRate, f.completion.recent]);
  if (o.chosenRate !== undefined) lines.push(['chosen', o.chosenRate, f.completion.chosen]);
  const font = ctx.font('annotation');
  lines.forEach(([kind, rate, x], i) => {
    const e = end(x ?? Infinity, rate);
    const stroke = { paint: color, width: 1.5, dash: kind === 'recent' ? [6, 4] : [2, 3], cap: 'round' as const };
    const label = `${kind === 'recent' ? 'Recent rate' : 'Chosen rate'} ${ctx.formatValue(s, rate)}/period → ${x !== undefined && Number.isFinite(x) ? xf(x) : 'no finish'}`;
    group.push({ kind: 'line', id: ctx.ids.id('scurve', 'forecast', kind), role: 'trendline', x1: round(apex[0]), y1: round(apex[1]), x2: round(e[0]), y2: round(e[1]), stroke, aria: { label } });
    if ((o.completionLabels ?? true) && x !== undefined && Number.isFinite(x)) {
      group.push(markerMark(ctx.ids.id('scurve', 'finish', kind), 'marker', 'diamond', e[0], e[1], 7, color, { paint: ctx.theme.colors.background, width: 1 }, { aria: { hidden: true } }));
      ctx.addOverlay(textMark(ctx.ids.id('scurve', 'finishlabel', kind), 'trendline-label', xf(x), e[0] - 4, e[1] + 14 + i * 13, font, ctx.theme.colors.text, 'end', { aria: { hidden: true } }));
    }
  });
  const ty = at(f.dataDate, f.target)[1];
  group.push({ kind: 'line', id: ctx.ids.id('scurve', 'target'), role: 'reference-line', x1: round(ctx.plot.x), y1: round(ty), x2: round(ctx.plot.x + ctx.plot.width), y2: round(ty), stroke: { paint: ctx.theme.colors.textMuted, width: 1, dash: [3, 3] }, aria: { label: `Target ${ctx.formatValue(s, f.target)}` } });
  ctx.addOverlay(textMark(ctx.ids.id('scurve', 'targetlabel'), 'reference-label', `Target ${ctx.formatValue(s, f.target)}`, ctx.plot.x + 4, ty - 4, font, ctx.theme.colors.textMuted, 'start', { aria: { hidden: true } }));
  group.push({ kind: 'line', id: ctx.ids.id('scurve', 'datadate'), role: 'reference-line', x1: round(apex[0]), y1: round(ctx.plot.y), x2: round(apex[0]), y2: round(ctx.plot.y + ctx.plot.height), stroke: { paint: ctx.theme.colors.textMuted, width: 1 }, aria: { label: `Data date ${xf(f.dataDate)}` } });
  out.unshift({ kind: 'group', id: ctx.ids.id('scurve', 'forecast'), role: 'trendline', children: group });
  return out;
}

/** S-curve plugin. */
export const sCurvePlugin: ChartTypePlugin = {
  id: 'sCurve',
  label: 'S-curve forecast',
  description: 'Cumulative curves with straight-line forecasts to completion (recent and chosen rate) and a forecast cone.',
  coordinates: 'cartesian',
  zOrder: 30,
  fieldRequirements: [
    { channel: 'x', required: true, types: ['date', 'string'], description: 'Date or ISO week' },
    { channel: 'y', required: true, types: ['number'], multiple: true, description: 'Planned and actual (cumulative or weekly)' },
  ],
  supportedOptions: ['cumulative', 'target', 'series', 'dataDate', 'recentPeriods', 'recentRate', 'chosenRate', 'cone', 'completionLabels', 'maxPeriods'].map((k) => `options.sCurve.${k}`),
  gallery: { group: 'Planning', ids: ['BX-20', 'BX-21', 'BX-22', 'BX-23'] },
  prepare: ({ spec, table, diagnostics }) => {
    const x = spec.encodings.x;
    const field = x ? table.field(x) : undefined;
    let next: ChartSpec = spec;
    if (x && field && field.type !== 'number' && !spec.axes?.x?.type) next = { ...next, axes: { ...next.axes, x: { ...next.axes?.x, type: 'date' } } };
    if (!sOpts(spec).cumulative || !x) return { spec: next, table };
    const ms = measures(spec);
    const transforms: TransformSpec[] = [
      { type: 'aggregate', groupBy: [x], measures: ms.map((m) => ({ field: m, op: 'sum' as const, as: m })) },
      { type: 'sort', by: x, order: 'ascending' },
      ...ms.map((m) => ({ type: 'cumulative' as const, field: m, orderBy: x })),
    ];
    return { spec: next, table: applyTransforms(table, transforms, diagnostics) };
  },
  extent: sCurveExtent,
  legendSwatch: (ctx, s) => lineSwatch(ctx, s, s.spec?.markers ?? false),
  buildMarks: buildSCurve,
};

// ---------------------------------------------------------------------------------------------------------------
// Variance (BX-24).

function pair(series: BoundSeries[], aKey?: string, bKey?: string): [BoundSeries | undefined, BoundSeries | undefined] {
  const a = series.find((s) => s.key === aKey) ?? series[0];
  const b = series.find((s) => s.key === bKey) ?? series.find((s) => s !== a);
  return [a, b];
}

function buildVariance(ctx: ChartContext, series: BoundSeries[]): SceneNode[] {
  const o = ctx.spec.options?.variance ?? {};
  const [plan, actual] = pair(series, o.plan, o.actual);
  const out = columnPlugin.buildMarks({ ...ctx, spec: { ...ctx.spec, options: { ...ctx.spec.options, bar: { gapWidth: 120, overlap: 0, ...ctx.spec.options?.bar } } } }, series);
  if (!plan || !actual) return out;
  const good = o.positiveColor ?? ctx.theme.colors.positive;
  const bad = o.negativeColor ?? ctx.theme.colors.negative;
  const higher = (o.polarity ?? 'higherIsBetter') === 'higherIsBetter';
  const xs = ctx.xScale(plan);
  const step = xs.step || ctx.plot.width / Math.max(1, plan.points.length);
  const n = series.length;
  const slot = barSlot(step, n, n - 1, ctx.spec.options?.bar?.gapWidth ?? 120, 0);
  const pct = createFormatter('+0%;-0%;0%');
  const font = ctx.font('label');
  const diffs: SceneNode[] = [];
  plan.points.forEach((p, i) => {
    const a = actual.points[i];
    if (p.raw === null || !a || a.raw === null) return;
    const d = a.raw - p.raw;
    const color = (d >= 0) === higher ? good : bad;
    const x = xs.map(p.x) + slot.offset + slot.width / 2 + 3;
    const [, yp] = ctx.position(plan, p.x, p.raw);
    const [, ya] = ctx.position(actual, a.x, a.raw);
    const id = ctx.ids.id('variance', i);
    const label = `${ctx.bound.categories[i]?.label ?? p.xKey}: ${actual.label} − ${plan.label} = ${ctx.formatValue(plan, d)}${p.raw ? ` (${pct(d / Math.abs(p.raw))})` : ''}`;
    const datum = ctx.datum(actual, a, { variance: d, variancePct: p.raw ? Math.round((d / Math.abs(p.raw)) * 1e4) / 1e4 : null });
    if ((o.display ?? 'bars') === 'arrows') {
      const dir = ya < yp ? -1 : 1;
      const head = Math.min(6, Math.abs(ya - yp));
      diffs.push({ kind: 'path', id, role: 'series-mark', d: `M${fmt(x)},${fmt(yp)}L${fmt(x)},${fmt(ya)}M${fmt(x - 4)},${fmt(ya - dir * head)}L${fmt(x)},${fmt(ya)}L${fmt(x + 4)},${fmt(ya - dir * head)}`, stroke: { paint: color, width: 2, cap: 'round', join: 'round' }, datum, aria: { label, focusable: true } });
    } else {
      diffs.push(rectMark(id, 'series-mark', x - 3, Math.min(yp, ya), 6, Math.max(1, Math.abs(ya - yp)), { fill: color, datum, aria: { label, focusable: true } }));
    }
    if ((o.showPercent ?? true) && p.raw) {
      const t = pct(d / Math.abs(p.raw));
      ctx.addOverlay(textMark(`${id}-label`, 'data-label', t, x, Math.min(yp, ya) - 4, font, color, 'middle', { aria: { hidden: true } }));
    }
  });
  out.push({ kind: 'group', id: ctx.ids.id('variance'), role: 'series', children: diffs, aria: { label: 'Variance' } });
  return out;
}

/** Variance plugin. */
export const variancePlugin: ChartTypePlugin = {
  id: 'variance',
  label: 'Variance',
  description: 'Plan vs actual columns with difference bars or arrows coloured by sign and polarity.',
  coordinates: 'cartesian',
  bands: true,
  zOrder: 20,
  fieldRequirements: [
    { channel: 'x', required: true, types: ['string', 'date'], description: 'Categories' },
    { channel: 'y', required: true, types: ['number'], multiple: true, count: 2, description: 'Plan and actual' },
  ],
  supportedOptions: ['plan', 'actual', 'display', 'polarity', 'positiveColor', 'negativeColor', 'showPercent'].map((k) => `options.variance.${k}`),
  gallery: { group: 'Planning', ids: ['BX-24'] },
  legendItems: (ctx, series) => {
    const o = ctx.spec.options?.variance ?? {};
    return [
      ...series.map((s) => ({ key: s.key, label: s.label, swatch: { kind: 'rect' as const, fill: ctx.seriesColor(s) }, seriesKey: s.key })),
      { key: 'variance:better', label: 'Better than plan', swatch: { kind: 'rect', fill: o.positiveColor ?? ctx.theme.colors.positive } },
      { key: 'variance:worse', label: 'Worse than plan', swatch: { kind: 'rect', fill: o.negativeColor ?? ctx.theme.colors.negative } },
    ];
  },
  buildMarks: buildVariance,
};

// ---------------------------------------------------------------------------------------------------------------
// Dumbbell (BX-25) and lollipop (BX-26).

function buildDumbbell(ctx: ChartContext, series: BoundSeries[]): SceneNode[] {
  const o = ctx.spec.options?.dumbbell ?? {};
  const [a, b] = pair(series, o.a, o.b);
  if (!a) return [];
  const size = o.dotSize ?? 9;
  const connectors: SceneNode[] = [];
  if (b) {
    a.points.forEach((p, i) => {
      const q = b.points[i];
      if (p.y === null || !q || q.y === null) return;
      const [x1, y1] = ctx.position(a, p.x, p.y);
      const [x2, y2] = ctx.position(b, q.x, q.y);
      const up = q.y >= p.y;
      const color = (o.colorByDirection ?? true) ? (up ? ctx.theme.colors.positive : ctx.theme.colors.negative) : ctx.theme.colors.neutral;
      connectors.push({ kind: 'line', id: ctx.ids.id('dumbbell', i), role: 'series-line-connector', x1: round(x1), y1: round(y1), x2: round(x2), y2: round(y2), stroke: { paint: color, width: 3, cap: 'round' }, aria: { hidden: true } });
    });
  }
  const dots: SceneNode[] = [a, b].filter((s): s is BoundSeries => s !== undefined).map((s) => {
    const m = markerStyle(ctx, s);
    const children: SceneNode[] = s.points.flatMap((p) => {
      if (p.y === null) return [];
      const [x, y] = ctx.position(s, p.x, p.y);
      ctx.addLabel({ series: s, point: p, x, y, defaultPosition: 'above' });
      return [markerMark(ctx.ids.id('series', s.key, 'point', p.index), 'marker', 'circle', x, y, size, m.fill, m.stroke, { datum: ctx.datum(s, p), aria: { label: ctx.pointLabel(s, p), focusable: true } })];
    });
    return { kind: 'group', id: ctx.ids.id('series', s.key), role: 'series', children, aria: { label: s.label } };
  });
  return [{ kind: 'group', id: ctx.ids.id('dumbbell'), role: 'series', children: connectors, aria: { hidden: true } }, ...dots];
}

/** Dumbbell plugin. */
export const dumbbellPlugin: ChartTypePlugin = {
  id: 'dumbbell',
  label: 'Dumbbell',
  description: 'Two dots per category joined by a line coloured by direction.',
  coordinates: 'cartesian',
  zOrder: 40,
  categoryDirection: () => 'vertical',
  fieldRequirements: [
    { channel: 'x', required: true, types: ['string'], description: 'Categories (rows)' },
    { channel: 'y', required: true, types: ['number'], multiple: true, count: 2, description: 'Two measures (e.g. plan, actual)' },
  ],
  supportedOptions: ['options.dumbbell.a', 'options.dumbbell.b', 'options.dumbbell.colorByDirection', 'options.dumbbell.dotSize', 'dataLabels'],
  gallery: { group: 'Planning', ids: ['BX-25'] },
  defaultAxes: () => ({ y: { gridlines: { major: true } } }),
  legendSwatch: (ctx, s) => ({ kind: 'marker', marker: { shape: 'circle', size: 9, fill: ctx.seriesColor(s) } }),
  buildMarks: buildDumbbell,
};

function buildLollipop(ctx: ChartContext, series: BoundSeries[]): SceneNode[] {
  const o = ctx.spec.options?.lollipop ?? {};
  const size = o.dotSize ?? 10;
  const horizontal = ctx.categoryDirection === 'vertical';
  return series.map((s, si) => {
    const xs = ctx.xScale(s);
    const vs = ctx.valueScale(s);
    const step = xs.step || ctx.plot.width / Math.max(1, s.points.length);
    const slot = barSlot(step, series.length, si, 150, 0);
    const color = ctx.seriesColor(s);
    const m = markerStyle(ctx, s);
    const children: SceneNode[] = [];
    for (const p of s.points) {
      if (p.y === null) continue;
      const c = xs.map(p.x) + slot.offset * (horizontal ? -1 : 1);
      const v = vs.map(p.y);
      const [x, y] = horizontal ? [v, c] : [c, v];
      const [bx, by] = horizontal ? [vs.baseline, c] : [c, vs.baseline];
      children.push({ kind: 'line', id: ctx.ids.id('series', s.key, 'stem', p.index), role: 'series-line', x1: round(bx), y1: round(by), x2: round(x), y2: round(y), stroke: { paint: color, width: o.stemWidth ?? 2 }, aria: { hidden: true } });
      children.push(markerMark(ctx.ids.id('series', s.key, 'point', p.index), 'marker', m.shape === 'none' ? 'circle' : m.shape, x, y, size, m.fill, m.stroke, { datum: ctx.datum(s, p), aria: { label: ctx.pointLabel(s, p), focusable: true } }));
      ctx.addLabel({ series: s, point: p, x, y, defaultPosition: horizontal ? 'right' : 'above' });
    }
    return { kind: 'group', id: ctx.ids.id('series', s.key), role: 'series', children, aria: { label: s.label } };
  });
}

/** Lollipop plugin. */
export const lollipopPlugin: ChartTypePlugin = {
  id: 'lollipop',
  label: 'Lollipop',
  description: 'Stem from the baseline plus a dot per category.',
  coordinates: 'cartesian',
  zOrder: 30,
  fieldRequirements: [
    { channel: 'x', required: true, types: ['string', 'date'], description: 'Categories' },
    { channel: 'y', required: true, types: ['number'], multiple: true, description: 'Value' },
  ],
  supportedOptions: ['options.lollipop.dotSize', 'options.lollipop.stemWidth', 'dataLabels', 'referenceLines', 'sort'],
  gallery: { group: 'Planning', ids: ['BX-26'] },
  legendSwatch: (ctx, s) => ({ kind: 'marker', marker: { shape: 'circle', size: 9, fill: ctx.seriesColor(s) } }),
  buildMarks: buildLollipop,
};

// ---------------------------------------------------------------------------------------------------------------
// Bullet (BX-27).

function bulletValues(ctx: ExtentContext, rowIndex: number | null): { ranges: number[]; target: number | null } {
  const o = ctx.spec.options?.bullet ?? {};
  const t = ctx.bound.table;
  const cell = (ref: string): number | null => (rowIndex === null ? null : toNumber(t.col(ref)?.[rowIndex] ?? null));
  const ranges = o.rangeFields?.length ? o.rangeFields.map(cell).filter((v): v is number => v !== null) : (o.ranges ?? []);
  const target = typeof o.target === 'number' ? o.target : o.target ? cell(o.target) : null;
  return { ranges: [...ranges].sort((a, b) => a - b), target };
}

function buildBullet(ctx: ChartContext, series: BoundSeries[]): SceneNode[] {
  const o = ctx.spec.options?.bullet ?? {};
  const s = series[0];
  if (!s) return [];
  const xs = ctx.xScale(s);
  const vs = ctx.valueScale(s);
  const horizontal = ctx.categoryDirection === 'vertical';
  const step = xs.step || ctx.plot.height / Math.max(1, s.points.length);
  const band = step * 0.7;
  const greys = o.rangeColors ?? (ctx.theme.mode === 'dark' ? ['#5c5c5c', '#474747', '#383838', '#2e2e2e', '#262626'] : ['#c9c9c9', '#dcdcdc', '#e9e9e9', '#f2f2f2', '#f7f7f7']);
  const children: SceneNode[] = [];
  for (const p of s.points) {
    const c = xs.map(p.x);
    const { ranges, target } = bulletValues(ctx, p.rowIndex);
    const rect = (id: string, role: string, from: number, to: number, thick: number, extra: Record<string, unknown>): SceneNode => {
      const a = vs.map(from);
      const b = vs.map(to);
      return horizontal ? rectMark(id, role, Math.min(a, b), c - thick / 2, Math.abs(a - b), thick, extra) : rectMark(id, role, c - thick / 2, Math.min(a, b), thick, Math.abs(a - b), extra);
    };
    // Qualitative ranges: widest (darkest last in Few's spec: darkest = poor) drawn first.
    [...ranges].reverse().forEach((r, k) => {
      const ri = ranges.length - 1 - k;
      children.push(rect(ctx.ids.id('bullet', p.index, 'range', ri), 'band', 0, r, band, { fill: greys[Math.min(greys.length - 1, ri)] ?? greys[0], aria: { hidden: true } }));
    });
    if (p.y !== null) {
      children.push(rect(ctx.ids.id('series', s.key, 'point', p.index), 'series-mark', 0, p.y, band / 3, { fill: o.measureColor ?? ctx.theme.colors.text, datum: ctx.datum(s, p, { target }), aria: { label: `${ctx.pointLabel(s, p)}${target !== null ? `, target ${ctx.formatValue(s, target)}` : ''}`, focusable: true } }));
    }
    if (target !== null) {
      const tv = vs.map(target);
      const len = band * 0.7;
      children.push(
        horizontal
          ? { kind: 'line', id: ctx.ids.id('bullet', p.index, 'target'), role: 'reference-line', x1: round(tv), y1: round(c - len / 2), x2: round(tv), y2: round(c + len / 2), stroke: { paint: o.targetColor ?? ctx.theme.colors.negative, width: 2.5 }, aria: { hidden: true } }
          : { kind: 'line', id: ctx.ids.id('bullet', p.index, 'target'), role: 'reference-line', x1: round(c - len / 2), y1: round(tv), x2: round(c + len / 2), y2: round(tv), stroke: { paint: o.targetColor ?? ctx.theme.colors.negative, width: 2.5 }, aria: { hidden: true } },
      );
    }
  }
  return [{ kind: 'group', id: ctx.ids.id('series', s.key), role: 'series', children, aria: { label: s.label } }];
}

/** Bullet chart plugin. */
export const bulletPlugin: ChartTypePlugin = {
  id: 'bullet',
  label: 'Bullet',
  description: 'Featured measure bar over qualitative ranges with a comparative target tick (horizontal or vertical).',
  coordinates: 'cartesian',
  zOrder: 20,
  categoryDirection: (spec) => (spec.options?.bullet?.orientation === 'vertical' ? 'horizontal' : 'vertical'),
  fieldRequirements: [
    { channel: 'x', required: true, types: ['string'], description: 'Rows (e.g. team)' },
    { channel: 'y', required: true, types: ['number'], description: 'Featured measure' },
  ],
  supportedOptions: ['ranges', 'rangeFields', 'target', 'rangeColors', 'measureColor', 'targetColor', 'orientation'].map((k) => `options.bullet.${k}`),
  gallery: { group: 'Planning', ids: ['BX-27'] },
  defaultAxes: () => ({ y: { gridlines: { major: false } } }),
  extent: (ctx, series) => {
    let hi = 0;
    for (const s of series) {
      for (const p of s.points) {
        const { ranges, target } = bulletValues(ctx, p.rowIndex);
        hi = Math.max(hi, p.y ?? 0, target ?? 0, ...ranges);
      }
    }
    return { y: [0, hi] };
  },
  legendItems: () => [],
  buildMarks: buildBullet,
};

// ---------------------------------------------------------------------------------------------------------------
// Capacity vs demand (BX-28/29).

function capacityKeys(ctx: { spec: ChartSpec; bound: ExtentContext['bound'] }, series: BoundSeries[]): { capacity?: BoundSeries; backlog?: BoundSeries; demand: BoundSeries[] } {
  const o = ctx.spec.options?.capacityDemand ?? {};
  const t = ctx.bound.table;
  const capacity = series.find((s) => s.key === o.capacity) ?? (o.capacity ? undefined : series.find((s) => t.field(s.measure)?.semantic === 'capacity' || s.key === 'capacity'));
  const backlog = series.find((s) => s.key === o.backlog) ?? (o.backlog ? undefined : series.find((s) => s.yAxis === 'y2'));
  return { ...(capacity ? { capacity } : {}), ...(backlog ? { backlog } : {}), demand: series.filter((s) => s !== capacity && s !== backlog) };
}

function buildCapacity(ctx: ChartContext, series: BoundSeries[]): SceneNode[] {
  const o = ctx.spec.options?.capacityDemand ?? {};
  const { capacity, backlog, demand } = capacityKeys(ctx, series);
  const overColor = o.overColor ?? ctx.theme.colors.negative;
  const out: SceneNode[] = [];
  const xs = ctx.scales.x;
  const step = xs.step || ctx.plot.width / Math.max(1, ctx.bound.categories.length);
  // Shaded area between the first demand series and capacity where demand exceeds it.
  const first = demand[0];
  if (o.shadeArea && capacity && first) {
    const px = first.points.map((p) => xs.map(p.x));
    const geo = shadedGapBands(px, first.points.map((p) => p.y), capacity.points.map((p) => p.y), {});
    const vs = ctx.valueScale(first);
    geo.polygons.filter((pg) => pg.sign === 1).forEach((pg, i) => {
      out.push({ kind: 'path', id: ctx.ids.id('capacity', 'over-area', i), role: 'band', d: polygonPath(pg.points.map(([x, y]) => [x, vs.map(y)])), fill: overColor, opacity: 0.18, aria: { hidden: true } });
    });
  }
  // Demand columns, split at capacity.
  const n = demand.length;
  demand.forEach((s, si) => {
    const slot = barSlot(step, n, si, o.gapWidth ?? 80, -10);
    const vs = ctx.valueScale(s);
    const fill = ctx.seriesColor(s);
    const children: SceneNode[] = [];
    for (const p of s.points) {
      if (p.y === null) continue;
      const cx = xs.map(p.x) + slot.offset;
      const cap = capacity?.points[p.index]?.y ?? null;
      const top = vs.map(p.y);
      const base = vs.baseline;
      const over = cap !== null && p.y > cap && cap >= 0;
      const split = over ? vs.map(cap) : top;
      children.push(
        rectMark(ctx.ids.id('series', s.key, 'point', p.index), 'series-mark', cx - slot.width / 2, Math.min(split, base), slot.width, Math.abs(base - split), {
          fill,
          datum: ctx.datum(s, p, over && cap !== null ? { overCapacity: p.y - cap } : {}),
          aria: { label: `${ctx.pointLabel(s, p)}${over && cap !== null ? `, ${ctx.formatValue(s, p.y - cap)} over capacity` : ''}`, focusable: true },
        }),
      );
      if (over) children.push(rectMark(ctx.ids.id('series', s.key, 'over', p.index), 'series-mark', cx - slot.width / 2, top, slot.width, split - top, { fill: overColor, aria: { hidden: true } }));
      ctx.addLabel({ series: s, point: p, x: cx, y: top, bar: { x: cx - slot.width / 2, y: top, width: slot.width, height: Math.abs(base - top), horizontal: false, negative: p.y < 0 }, defaultPosition: 'outsideEnd' });
    }
    out.push({ kind: 'group', id: ctx.ids.id('series', s.key), role: 'series', children, aria: { label: s.label } });
  });
  for (const s of [capacity, backlog]) if (s) out.push(lineMarks(ctx, s, s.spec?.markers ?? false));
  return out;
}

/** Capacity vs demand plugin. */
export const capacityDemandPlugin: ChartTypePlugin = {
  id: 'capacityDemand',
  label: 'Capacity vs demand',
  description: 'Demand columns (planned, rebalanced) split red above capacity, capacity line, backlog on a secondary axis.',
  coordinates: 'cartesian',
  bands: true,
  zOrder: 20,
  fieldRequirements: [
    { channel: 'x', required: true, types: ['string', 'date'], description: 'Periods (quarters, weeks)' },
    { channel: 'y', required: true, types: ['number'], multiple: true, description: 'Demand measures and capacity' },
    { channel: 'y2', required: false, types: ['number'], description: 'Backlog (secondary axis)' },
  ],
  supportedOptions: ['capacity', 'backlog', 'overColor', 'shadeArea', 'overLabel', 'gapWidth'].map((k) => `options.capacityDemand.${k}`).concat(['axes.y2', 'dataLabels', 'referenceLines']),
  gallery: { group: 'Rebalancing', ids: ['BX-28', 'BX-29'] },
  legendItems: (ctx, series): LegendItem[] => {
    const { capacity, backlog, demand } = capacityKeys(ctx, series);
    const items: LegendItem[] = demand.map((s) => ({ key: s.key, label: s.label, swatch: { kind: 'rect', fill: ctx.seriesColor(s) }, seriesKey: s.key }));
    for (const s of [capacity, backlog]) if (s) items.push({ key: s.key, label: s.label, swatch: lineSwatch(ctx, s, false), seriesKey: s.key });
    items.push({ key: 'over', label: ctx.spec.options?.capacityDemand?.overLabel ?? 'Over capacity', swatch: { kind: 'rect', fill: ctx.spec.options?.capacityDemand?.overColor ?? ctx.theme.colors.negative } });
    return items;
  },
  buildMarks: buildCapacity,
};

// ---------------------------------------------------------------------------------------------------------------
// Slope (BX-30).

/** Spreads label centres so boxes of height `h` do not overlap (keeps order; stays within [lo, hi]). */
export function spreadLabels(ys: readonly number[], h: number, lo: number, hi: number): number[] {
  const order = ys.map((_, i) => i).sort((a, b) => (ys[a] as number) - (ys[b] as number) || a - b);
  const out = [...ys];
  let next = lo + h / 2;
  for (const i of order) {
    out[i] = Math.max(out[i] as number, next);
    next = (out[i] as number) + h;
  }
  let limit = hi - h / 2;
  for (let k = order.length - 1; k >= 0; k--) {
    const i = order[k] as number;
    out[i] = Math.min(out[i] as number, limit);
    limit = (out[i] as number) - h;
  }
  return out;
}

function slopeInset(ctx: { spec: ChartSpec; bound: ExtentContext['bound'] }, fontSize: number): number {
  const o = ctx.spec.options?.slope ?? {};
  if ((o.labels ?? 'both') === 'none') return 8;
  const longest = Math.max(0, ...ctx.bound.series.map((s) => s.label.length + 8));
  return Math.min(160, longest * fontSize * 0.55 + 8);
}

function buildSlope(ctx: ChartContext, series: BoundSeries[]): SceneNode[] {
  const o = ctx.spec.options?.slope ?? {};
  const mode = o.labels ?? 'both';
  const font = ctx.font('label');
  const vm = verticalMetrics(font);
  const out: SceneNode[] = [];
  const n = ctx.bound.categories.length;
  for (const s of series) {
    const first = s.points[0]?.y ?? null;
    const last = s.points[n - 1]?.y ?? null;
    const up = first !== null && last !== null && last >= first;
    const stroke = o.colorByDirection ? { paint: up ? ctx.theme.colors.positive : ctx.theme.colors.negative, width: 2, cap: 'round' as const } : undefined;
    out.push(lineMarks(ctx, { ...s, spec: { ...s.spec, key: s.key, markers: s.spec?.markers ?? true } }, true, stroke));
  }
  const labelSide = (end: boolean): void => {
    const idx = end ? n - 1 : 0;
    const items = series.map((s) => ({ s, p: s.points[idx] })).filter((it) => it.p && it.p.y !== null);
    const ys = items.map((it) => ctx.position(it.s, (it.p as NonNullable<typeof it.p>).x, (it.p as NonNullable<typeof it.p>).y as number)[1]);
    const spread = spreadLabels(ys, font.size * 1.3, ctx.plot.y, ctx.plot.y + ctx.plot.height);
    items.forEach((it, k) => {
      const p = it.p as NonNullable<typeof it.p>;
      const [x] = ctx.position(it.s, p.x, p.y as number);
      const value = (o.showValues ?? true) ? ctx.formatValue(it.s, p.y as number) : '';
      const text = end ? `${value} ${it.s.label}`.trim() : `${it.s.label} ${value}`.trim();
      ctx.addOverlay(textMark(ctx.ids.id('slope', end ? 'end' : 'start', it.s.key), 'data-label', text, end ? x + 8 : x - 8, (spread[k] as number) + vm.capHeight / 2, font, ctx.seriesColor(it.s), end ? 'start' : 'end', { aria: { hidden: true } }));
    });
  };
  if (mode === 'both' || mode === 'start') labelSide(false);
  if (mode === 'both' || mode === 'end') labelSide(true);
  return out;
}

/** Slope chart plugin. */
export const slopePlugin: ChartTypePlugin = {
  id: 'slope',
  label: 'Slope',
  description: 'One line per entity between two (or more) periods, labelled at both ends without overlaps.',
  coordinates: 'cartesian',
  zOrder: 30,
  fieldRequirements: [
    { channel: 'x', required: true, types: ['string', 'date'], description: 'Two periods' },
    { channel: 'y', required: true, types: ['number'], description: 'Value' },
    { channel: 'series', required: true, types: ['string'], description: 'Entities (lines)' },
  ],
  supportedOptions: ['options.slope.labels', 'options.slope.showValues', 'options.slope.colorByDirection'],
  gallery: { group: 'Planning', ids: ['BX-30'] },
  defaultAxes: () => ({ x: { categoryPosition: 'onTicks', gridlines: { major: true } }, y: { visible: false, gridlines: { major: false } } }),
  legendItems: () => [],
  buildScale: (axis, input, ctx) => {
    if (axis !== 'x' || ctx.bound.xKind !== 'category') return undefined;
    const inset = slopeInset(ctx, 11);
    return buildCategoryScale({ ...input, start: input.start + inset, end: input.end - inset, spec: { ...input.spec, categoryPosition: 'onTicks' } }, ctx.bound.categories.map((c) => c.key), { labels: ctx.bound.categories.map((c) => c.label), position: 'onTicks' });
  },
  buildMarks: buildSlope,
};
