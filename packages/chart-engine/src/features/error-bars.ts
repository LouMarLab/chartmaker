/**
 * Error bars (EL-88/89, AL-70): fixed, percentage, standard deviation (Excel: k·σ centred on the series mean,
 * optional centre on point), standard error (s/√n on each point) and custom per-point plus/minus fields.
 * Vertical (y) bars on all cartesian series; horizontal (x) bars on continuous-x series.
 *
 * @packageDocumentation
 */
import type { ErrorBarSpec, SceneNode } from '@chartmaker/contracts';
import type { BoundPoint, BoundSeries } from '../data/bind.js';
import { toNumber } from '../data/table.js';
import type { ChartContext } from '../plugins/types.js';
import { round } from '../scene/marks.js';
import { mean, sampleStdev } from '../stats/regression.js';

/** Low/high values of an error bar at a point (in data units), or null when not applicable. */
export function errorRange(spec: ErrorBarSpec, series: BoundSeries, point: BoundPoint, value: number | null): [number, number] | null {
  if (value === null) return null;
  const values = series.points.map((p) => p.raw).filter((v): v is number => v !== null);
  let plus = 0;
  let minus = 0;
  let centre = value;
  switch (spec.type) {
    case 'fixed':
      plus = minus = spec.value ?? 1;
      break;
    case 'percentage':
      plus = minus = (Math.abs(value) * (spec.value ?? 5)) / 100;
      break;
    case 'stdev': {
      const sd = sampleStdev(values) * (spec.value ?? 1);
      plus = minus = sd;
      if ((spec.center ?? 'mean') === 'mean') centre = mean(values);
      break;
    }
    case 'stderr':
      plus = minus = values.length ? sampleStdev(values) / Math.sqrt(values.length) : 0;
      break;
    default:
      plus = spec.plusField ? (toNumber(point.extra[spec.plusField] ?? null) ?? 0) : 0;
      minus = spec.minusField ? (toNumber(point.extra[spec.minusField] ?? null) ?? 0) : plus;
  }
  const dir = spec.direction ?? 'both';
  return [dir === 'plus' ? centre : centre - Math.abs(minus), dir === 'minus' ? centre : centre + Math.abs(plus)];
}

/** Extent of y error bars of a series (for axis scaling). */
export function errorExtent(series: BoundSeries): [number, number] | undefined {
  const spec = series.spec?.errorBars?.y;
  if (!spec) return undefined;
  let lo = Infinity;
  let hi = -Infinity;
  for (const p of series.points) {
    const r = errorRange(spec, series, p, p.y);
    if (!r) continue;
    lo = Math.min(lo, r[0]);
    hi = Math.max(hi, r[1]);
  }
  return Number.isFinite(lo) ? [lo, hi] : undefined;
}

/** Error-bar marks for the given series. */
export function errorBarMarks(ctx: ChartContext, series: BoundSeries[]): SceneNode[] {
  const out: SceneNode[] = [];
  for (const s of series) {
    for (const axis of ['y', 'x'] as const) {
      const spec = s.spec?.errorBars?.[axis];
      if (!spec) continue;
      if (axis === 'x' && ctx.bound.xKind === 'category') continue;
      const stroke = ctx.paints.stroke(spec.style?.stroke, { color: ctx.theme.colors.text, width: 1 });
      if (!stroke) continue;
      const cap = spec.endStyle === 'noCap' ? 0 : (spec.capWidth ?? 8);
      for (const p of s.points) {
        if (p.y === null) continue;
        const range = axis === 'y' ? errorRange(spec, s, p, p.y) : errorRange(spec, s, p, p.x);
        if (!range) continue;
        const id = ctx.ids.id('errorbar', s.key, axis, p.index);
        const [a, b] =
          axis === 'y'
            ? [ctx.position(s, p.x, range[0]), ctx.position(s, p.x, range[1])]
            : [ctx.position(s, range[0], p.y), ctx.position(s, range[1], p.y)];
        const children: SceneNode[] = [
          { kind: 'line', id: `${id}-stem`, role: 'error-bar', x1: round(a[0]), y1: round(a[1]), x2: round(b[0]), y2: round(b[1]), stroke },
        ];
        if (cap > 0) {
          const vertical = Math.abs(a[0] - b[0]) < Math.abs(a[1] - b[1]);
          const dir = spec.direction ?? 'both';
          const ends: [number, number][] = dir === 'plus' ? [b] : dir === 'minus' ? [a] : [a, b];
          ends.forEach(([ex, ey], k) => {
            children.push({
              kind: 'line',
              id: `${id}-cap${k}`,
              role: 'error-bar',
              ...(vertical
                ? { x1: round(ex - cap / 2), y1: round(ey), x2: round(ex + cap / 2), y2: round(ey) }
                : { x1: round(ex), y1: round(ey - cap / 2), x2: round(ex), y2: round(ey + cap / 2) }),
              stroke,
            });
          });
        }
        out.push({ kind: 'group', id, role: 'error-bar', children, aria: { hidden: true } });
      }
    }
  }
  return out;
}
