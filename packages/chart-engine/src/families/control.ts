/**
 * Control chart (research D BX-38/39, AL-90/91): centre line at the mean, ±kσ bands, σ from the XmR moving range
 * (MR̄ / 1.128, default) or the sample standard deviation, limits optionally frozen from a baseline window, and
 * Western Electric / Nelson rule violations highlighted (rule ids in the tooltip datum and the accessible name).
 *
 * @packageDocumentation
 */
import type { ControlChartOptions, ControlRuleId, SceneNode } from '@chartmaker/contracts';
import type { BoundSeries } from '../data/bind.js';
import { linePath } from '../geometry/curves.js';
import { lineSwatch, pointMarks, seriesStroke } from '../plugins/shared.js';
import { markerMark, round, textMark } from '../scene/marks.js';
import type { ChartContext, ChartTypePlugin, Extents, ExtentContext, LegendItem } from '../plugins/types.js';
import { rectMark } from './shared.js';
import { buildLinearScale } from '../scales/axis-scale.js';
import { niceStep } from '../scales/nice.js';

/** Control limits. */
export interface ControlLimits {
  mean: number;
  sigma: number;
}

/**
 * Mean and σ of `values` (AL-90): XmR σ̂ = MR̄ / 1.128 (moving ranges of consecutive defined values), or the
 * sample standard deviation. A baseline `[from, to]` (indices, inclusive) freezes the limits.
 */
export function controlLimits(values: readonly (number | null)[], opts: Pick<ControlChartOptions, 'sigma' | 'baseline'> = {}): ControlLimits | undefined {
  const from = opts.baseline?.from ?? 0;
  const to = opts.baseline?.to ?? values.length - 1;
  const v = values.slice(from, to + 1).filter((x): x is number => x !== null && Number.isFinite(x));
  if (v.length < 2) return undefined;
  const mean = v.reduce((a, b) => a + b, 0) / v.length;
  let sigma: number;
  if (opts.sigma === 'sampleSd') {
    sigma = Math.sqrt(v.reduce((a, b) => a + (b - mean) ** 2, 0) / (v.length - 1));
  } else {
    let mr = 0;
    for (let i = 1; i < v.length; i++) mr += Math.abs((v[i] as number) - (v[i - 1] as number));
    sigma = mr / (v.length - 1) / 1.128;
  }
  return { mean, sigma };
}

/** A rule violation: the rule, the point that completes the pattern and every point involved. */
export interface RuleViolation {
  rule: ControlRuleId;
  index: number;
  points: number[];
}

/** Rule ids of a rule set (AL-91). */
export function ruleSet(rules: ControlChartOptions['rules']): ControlRuleId[] {
  if (Array.isArray(rules)) return rules;
  if (rules === 'none') return [];
  if (rules === 'nelson') return ['N1', 'N2', 'N3', 'N4', 'N5', 'N6', 'N7', 'N8'];
  return ['WE1', 'WE2', 'WE3', 'WE4'];
}

/**
 * Detects Western Electric (WE1–4) and Nelson (N1–8) rule violations (AL-91) on the defined points. Run rules
 * report one violation per maximal run (at the point completing it); zone rules one per new set of points.
 */
export function detectViolations(values: readonly (number | null)[], limits: ControlLimits, rules: readonly ControlRuleId[]): RuleViolation[] {
  const idx = values.map((_, i) => i).filter((i) => values[i] !== null && Number.isFinite(values[i] as number));
  const x = idx.map((i) => values[i] as number);
  const z = x.map((v) => (limits.sigma > 0 ? (v - limits.mean) / limits.sigma : 0));
  const out: RuleViolation[] = [];
  const push = (rule: ControlRuleId, end: number, pts: number[]): void => {
    const prev = out.filter((o) => o.rule === rule).pop();
    const mapped = pts.map((k) => idx[k] as number);
    if (prev && mapped.every((p) => prev.points.includes(p))) return;
    out.push({ rule, index: idx[end] as number, points: mapped });
  };
  const beyond = (rule: ControlRuleId, k: number): void => {
    z.forEach((v, i) => {
      if (Math.abs(v) > k) push(rule, i, [i]);
    });
  };
  /** m of n consecutive beyond k on the same side. */
  const zone = (rule: ControlRuleId, m: number, n: number, k: number): void => {
    for (let i = n - 1; i < z.length; i++) {
      for (const side of [1, -1]) {
        const win = Array.from({ length: n }, (_, j) => i - n + 1 + j).filter((j) => side * (z[j] as number) > k);
        if (win.length >= m && win.includes(i)) push(rule, i, win);
      }
    }
  };
  /** Maximal runs of length ≥ L where pred(i) holds for every point (or step, when `steps`). */
  const run = (rule: ControlRuleId, L: number, pred: (i: number) => boolean, steps = false): void => {
    let start = 0;
    const flush = (endExclusive: number): void => {
      const len = endExclusive - start + (steps ? 1 : 0);
      if (len >= L) {
        const first = steps ? start - 1 : start;
        const pts = Array.from({ length: endExclusive - first }, (_, j) => first + j);
        push(rule, first + L - 1, pts);
      }
    };
    const begin = steps ? 1 : 0;
    start = begin;
    for (let i = begin; i <= z.length; i++) {
      if (i < z.length && pred(i)) continue;
      flush(i);
      start = i + 1;
    }
  };
  const sameSide = (L: number, rule: ControlRuleId): void => {
    for (const side of [1, -1]) run(rule, L, (i) => side * (z[i] as number) > 0);
  };
  for (const rule of rules) {
    switch (rule) {
      case 'WE1':
      case 'N1':
        beyond(rule, 3);
        break;
      case 'WE2':
      case 'N5':
        zone(rule, 2, 3, 2);
        break;
      case 'WE3':
      case 'N6':
        zone(rule, 4, 5, 1);
        break;
      case 'WE4':
        sameSide(8, rule);
        break;
      case 'N2':
        sameSide(9, rule);
        break;
      case 'N3':
        for (const dir of [1, -1]) run(rule, 6, (i) => dir * ((x[i] as number) - (x[i - 1] as number)) > 0, true);
        break;
      case 'N4': {
        // 14 points alternating up/down = 12 consecutive sign changes of the step.
        let start = -1;
        for (let i = 2; i <= x.length; i++) {
          const alt = i < x.length && Math.sign((x[i] as number) - (x[i - 1] as number)) * Math.sign((x[i - 1] as number) - (x[i - 2] as number)) < 0;
          if (alt) {
            if (start < 0) start = i;
            continue;
          }
          if (start >= 0 && i - start >= 12) push(rule, start + 11, Array.from({ length: i - start + 2 }, (_, j) => start - 2 + j));
          start = -1;
        }
        break;
      }
      case 'N7':
        run(rule, 15, (i) => Math.abs(z[i] as number) < 1);
        break;
      case 'N8':
        run(rule, 8, (i) => Math.abs(z[i] as number) > 1);
        break;
    }
  }
  return out.sort((a, b) => a.index - b.index || a.rule.localeCompare(b.rule));
}

function ccOpts(spec: ExtentContext['spec']): ControlChartOptions {
  return spec.options?.controlChart ?? {};
}

function ccExtent(ctx: ExtentContext, series: BoundSeries[]): Extents {
  let lo = Infinity;
  let hi = -Infinity;
  const k = Math.max(3, ...(ccOpts(ctx.spec).bands ?? [1, 2, 3]));
  for (const s of series) {
    for (const p of s.points) if (p.y !== null) [lo, hi] = [Math.min(lo, p.y), Math.max(hi, p.y)];
    const l = controlLimits(s.points.map((p) => p.y), ccOpts(ctx.spec));
    if (l) [lo, hi] = [Math.min(lo, l.mean - k * l.sigma), Math.max(hi, l.mean + k * l.sigma)];
  }
  return Number.isFinite(lo) ? { y: [lo, hi] } : {};
}

function buildControl(ctx: ChartContext, series: BoundSeries[]): SceneNode[] {
  const o = ccOpts(ctx.spec);
  const out: SceneNode[] = [];
  const rules = ruleSet(o.rules);
  const bands = [...(o.bands ?? [1, 2, 3])].sort((a, b) => b - a);
  const font = ctx.font('annotation');
  const violColor = o.violationColor ?? ctx.theme.colors.negative;
  series.forEach((s, si) => {
    const values = s.points.map((p) => p.y);
    const l = controlLimits(values, o);
    const children: SceneNode[] = [];
    const vs = ctx.valueScale(s);
    const color = ctx.seriesColor(s);
    if (l && si === 0) {
      const x0 = ctx.plot.x;
      const w = ctx.plot.width;
      bands.forEach((k, bi) => {
        const a = vs.map(l.mean + k * l.sigma);
        const b = vs.map(l.mean - k * l.sigma);
        children.push(rectMark(ctx.ids.id('control', 'band', k), 'reference-band', x0, Math.min(a, b), w, Math.abs(a - b), { fill: color, opacity: 0.05 + 0.04 * bi, aria: { label: `±${k}σ band` } }));
      });
      const lines: [string, number, number[] | undefined][] = [
        ['UCL', l.mean + Math.max(...bands) * l.sigma, [5, 3]],
        ['Mean', l.mean, undefined],
        ['LCL', l.mean - Math.max(...bands) * l.sigma, [5, 3]],
      ];
      for (const [name, v, dash] of lines) {
        const y = vs.map(v);
        children.push({ kind: 'line', id: ctx.ids.id('control', name), role: 'reference-line', x1: round(x0), y1: round(y), x2: round(x0 + w), y2: round(y), stroke: { paint: name === 'Mean' ? ctx.theme.colors.text : ctx.theme.colors.textMuted, width: 1, ...(dash ? { dash } : {}) }, aria: { label: `${name} ${ctx.formatValue(s, v)}` } });
        ctx.addOverlay(textMark(ctx.ids.id('control', name, 'label'), 'reference-label', `${name} ${ctx.formatValue(s, v)}`, x0 + w - 2, y - 3, font, ctx.theme.colors.textMuted, 'end', { aria: { hidden: true } }));
      }
    }
    const stroke = seriesStroke(ctx, s);
    if (stroke) children.push({ kind: 'path', id: ctx.ids.id('series', s.key, 'line'), role: 'series-line', d: linePath(s.points.map((p) => (p.y === null ? null : ctx.position(s, p.x, p.y))), 'linear'), stroke, aria: { hidden: true } });
    const violations = l ? detectViolations(values, l, rules) : [];
    const byPoint = new Map<number, string[]>();
    for (const v of violations) for (const p of v.points) byPoint.set(p, [...new Set([...(byPoint.get(p) ?? []), v.rule])]);
    // Normal points (markers) and highlighted violations carrying their rule ids.
    const normal = { ...s, points: s.points.filter((p) => !byPoint.has(p.index)) };
    children.push(...pointMarks(ctx, normal, s.spec?.markers ?? true));
    for (const p of s.points) {
      const r = byPoint.get(p.index);
      if (!r || p.y === null) continue;
      const [x, y] = ctx.position(s, p.x, p.y);
      children.push(markerMark(ctx.ids.id('series', s.key, 'point', p.index), 'marker', 'circle', x, y, 9, violColor, { paint: ctx.theme.colors.background, width: 1.5 }, { datum: ctx.datum(s, p, { rules: r.join(', ') }), aria: { label: `${ctx.pointLabel(s, p)} — rule violation ${r.join(', ')}`, focusable: true } }));
    }
    for (const p of s.points) if (p.y !== null) ctx.addLabel({ series: s, point: p, ...pos(ctx, s, p.x, p.y), defaultPosition: 'above' });
    out.push({ kind: 'group', id: ctx.ids.id('series', s.key), role: 'series', children, aria: { label: `${s.label}${violations.length ? `, ${violations.length} rule violations` : ''}` } });
  });
  return out;
}

function pos(ctx: ChartContext, s: BoundSeries, x: number, v: number): { x: number; y: number } {
  const [px, py] = ctx.position(s, x, v);
  return { x: px, y: py };
}

/** Control chart plugin. */
export const controlChartPlugin: ChartTypePlugin = {
  id: 'controlChart',
  label: 'Control chart',
  description: 'Individuals chart with mean ± kσ bands and Western Electric / Nelson rule violations highlighted.',
  coordinates: 'cartesian',
  zOrder: 30,
  fieldRequirements: [
    { channel: 'x', required: true, types: ['string', 'date', 'number'], description: 'Time (e.g. ISO week)' },
    { channel: 'y', required: true, types: ['number'], description: 'Measured value' },
  ],
  supportedOptions: ['options.controlChart.sigma', 'options.controlChart.bands', 'options.controlChart.rules', 'options.controlChart.baseline', 'options.controlChart.violationColor'],
  gallery: { group: 'Checks', ids: ['BX-38', 'BX-39', 'AL-90', 'AL-91'] },
  extent: ccExtent,
  // Value axis fitted to the limits (no forced zero baseline, which would flatten the process).
  buildScale: (axis, input, ctx) => {
    if (axis !== 'y' || (input.spec.min !== undefined && input.spec.min !== null) || !ctx.extent) return undefined;
    const [lo, hi] = ctx.extent;
    const step = niceStep((hi - lo) / 5 || 1);
    return buildLinearScale({ ...input, spec: { ...input.spec, min: Math.floor(lo / step) * step } }, lo, hi);
  },
  legendItems: (ctx, series): LegendItem[] => [
    ...series.map((s) => ({ key: s.key, label: s.label, swatch: lineSwatch(ctx, s, true), seriesKey: s.key })),
    { key: 'violation', label: 'Rule violation', swatch: { kind: 'marker', marker: { shape: 'circle', size: 9, fill: ccOpts(ctx.spec).violationColor ?? ctx.theme.colors.negative } } },
  ],
  buildMarks: buildControl,
};
