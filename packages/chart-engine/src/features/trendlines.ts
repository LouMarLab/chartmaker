/**
 * Trendlines (EL-84..87): fitted per series on x = category number (1…n, Excel), days since epoch (date axes) or
 * the numeric x (scatter). Forecast forward/backward extends the line; equation and R² are drawn at its end.
 *
 * @packageDocumentation
 */
import type { SceneNode, TrendlineSpec } from '@chartmaker/contracts';
import type { BoundSeries } from '../data/bind.js';
import { DAY_MS } from '../format/dates.js';
import { linePath } from '../geometry/curves.js';
import type { Pt } from '../geometry/curves.js';
import type { ChartContext, LegendItem } from '../plugins/types.js';
import { round, textMark } from '../scene/marks.js';
import { mergeStyles, resolveFont } from '../scene/style.js';
import { fitTrend, movingAverage } from '../stats/regression.js';
import type { Regression } from '../stats/regression.js';
import { verticalMetrics } from '../text/measure.js';

const TYPE_LABEL: Record<TrendlineSpec['type'], string> = {
  linear: 'Linear',
  exponential: 'Expon.',
  logarithmic: 'Log.',
  polynomial: 'Poly.',
  power: 'Power',
  movingAverage: 'Mov. Avg.',
};

/** Default legend name, e.g. "Linear (Planned)" or "2 per. Mov. Avg. (Planned)". */
export function trendName(t: TrendlineSpec, series: BoundSeries): string {
  if (t.name) return t.name;
  const base = t.type === 'movingAverage' ? `${t.period ?? 2} per. ${TYPE_LABEL[t.type]}` : TYPE_LABEL[t.type];
  return `${base} (${series.label})`;
}

/** Regression x for a point. */
export function trendX(ctx: { bound: { xKind: string } }, index: number, x: number): number {
  if (ctx.bound.xKind === 'category') return index + 1;
  if (ctx.bound.xKind === 'date') return x / DAY_MS;
  return x;
}

function fromTrendX(kind: string, t: number): number {
  if (kind === 'category') return t - 1;
  if (kind === 'date') return t * DAY_MS;
  return t;
}

/** Fits a trendline for a series (null if not enough points). */
export function fitSeriesTrend(ctx: ChartContext, series: BoundSeries, t: TrendlineSpec): Regression | null {
  if (t.type === 'movingAverage') return null;
  const pts = series.points.filter((p) => p.raw !== null);
  const xs = pts.map((p) => trendX(ctx, p.index, p.x));
  const ys = pts.map((p) => (series.stacked ? (p.y as number) : (p.raw as number)));
  return fitTrend(t.type, xs, ys, { ...(t.order !== undefined ? { order: t.order } : {}), ...(t.intercept !== undefined ? { intercept: t.intercept } : {}) });
}

/** Trendline x-extent (data units) including forecasts — for continuous x axes. */
export function trendExtent(series: BoundSeries, kind: string): [number, number] | undefined {
  const ts = series.spec?.trendlines ?? [];
  if (!ts.length || kind === 'category') return undefined;
  const xs = series.points.filter((p) => p.raw !== null).map((p) => p.x);
  if (!xs.length) return undefined;
  const unit = kind === 'date' ? DAY_MS : 1;
  const fwd = Math.max(0, ...ts.map((t) => t.forward ?? 0)) * unit;
  const back = Math.max(0, ...ts.map((t) => t.backward ?? 0)) * unit;
  return [Math.min(...xs) - back, Math.max(...xs) + fwd];
}

/** Trendline legend entries. */
export function trendLegendItems(ctx: ChartContext, series: BoundSeries[]): LegendItem[] {
  const out: LegendItem[] = [];
  for (const s of series) {
    (s.spec?.trendlines ?? []).forEach((t, i) => {
      if (t.legend === false) return;
      const style = mergeStyles({ stroke: { color: ctx.seriesColor(s), width: 1.5, dash: 'dot' } }, t.style);
      const stroke = ctx.paints.stroke(style.stroke, { color: ctx.seriesColor(s), width: 1.5 });
      out.push({ key: `trend:${s.key}:${i}`, label: trendName(t, s), swatch: { kind: 'line', ...(stroke ? { stroke } : {}) }, seriesKey: s.key });
    });
  }
  return out;
}

/** Trendline marks for the given series. */
export function trendlineMarks(ctx: ChartContext, series: BoundSeries[]): SceneNode[] {
  const out: SceneNode[] = [];
  const kind = ctx.bound.xKind;
  for (const s of series) {
    (s.spec?.trendlines ?? []).forEach((t, ti) => {
      const color = ctx.seriesColor(s);
      const style = mergeStyles({ stroke: { color, width: 1.5, dash: 'dot', cap: 'round' } }, t.style);
      const stroke = ctx.paints.stroke(style.stroke, { color, width: 1.5 });
      if (!stroke) return;
      const id = ctx.ids.id('trend', s.key, ti);
      let pts: Pt[] = [];
      let fit: Regression | null = null;
      if (t.type === 'movingAverage') {
        const ma = movingAverage(
          s.points.map((p) => (s.stacked ? p.y : p.raw)),
          t.period ?? 2,
        );
        pts = s.points.map((p, i) => {
          const v = ma[i];
          return v === null || v === undefined ? null : ctx.position(s, p.x, v);
        });
        // Moving averages connect across empty cells.
        pts = pts.filter((p) => p !== null);
      } else {
        fit = fitSeriesTrend(ctx, s, t);
        if (!fit) {
          ctx.diagnostics.push({ level: 'warning', code: 'trendline-insufficient-data', message: `${trendName(t, s)}: not enough valid points` });
          return;
        }
        const defined = s.points.filter((p) => p.raw !== null);
        const t0 = Math.min(...defined.map((p) => trendX(ctx, p.index, p.x))) - (t.backward ?? 0);
        const t1 = Math.max(...defined.map((p) => trendX(ctx, p.index, p.x))) + (t.forward ?? 0);
        const samples = t.type === 'linear' ? 1 : 96;
        for (let k = 0; k <= samples; k++) {
          const tx = t0 + ((t1 - t0) * k) / samples;
          const y = fit.predict(tx);
          if (!Number.isFinite(y)) continue;
          pts.push(ctx.position(s, fromTrendX(kind, tx), y));
        }
      }
      if (pts.length < 2) return;
      out.push({ kind: 'path', id, role: 'trendline', d: linePath(pts), stroke, aria: { label: trendName(t, s) } });
      if (fit && (t.showEquation || t.showRSquared)) {
        const lines: string[] = [];
        if (t.showEquation) lines.push(fit.equation);
        if (t.showRSquared) lines.push(`R² = ${fit.rSquared.toFixed(4)}`);
        const last = pts[pts.length - 1] as [number, number];
        const { font, color: textColor } = resolveFont(style.font, { family: ctx.theme.fonts.family, size: ctx.theme.fonts.label, weight: 400, color: ctx.theme.colors.text });
        const vm = verticalMetrics(font);
        const x = Math.min(last[0], ctx.plot.x + ctx.plot.width - 4);
        const y = Math.max(ctx.plot.y + vm.ascent + 2, Math.min(last[1] - 8 - (lines.length - 1) * font.size * 1.25, ctx.plot.y + ctx.plot.height - 4));
        out.push(textMark(`${id}-label`, 'trendline-label', lines, round(x), round(y), font, textColor, 'end'));
      }
    });
  }
  return out;
}
