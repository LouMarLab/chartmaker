/**
 * Pie, doughnut, pie-of-pie and bar-of-pie (research D CT-26..32, CO-20..37, AL-20/21).
 *
 * Angles are clockwise from 12 o'clock, starting at the first-slice angle. Negative values are drawn by their
 * absolute value (Excel). Explosion moves a slice along its bisector by e·R; the radius shrinks so the exploded
 * pie still fits. Doughnuts draw one ring per series, first series innermost. Pie-of-pie / bar-of-pie split points
 * (by position, value, percentage or custom flags) into a second plot; the first pie shows their sum as an "Other"
 * slice facing the second plot, joined by series lines.
 *
 * @packageDocumentation
 */
import type { DataLabelsSpec, DatumRef, PieOptions, SceneFont, SceneNode, ScenePaint } from '@chartmaker/contracts';
import { labelSpecFor } from '../compile/data-labels.js';
import type { BoundPoint, BoundSeries } from '../data/bind.js';
import { cellKey } from '../data/table.js';
import { createFormatter } from '../format/number-format.js';
import type { Box } from '../layout/label-placement.js';
import { round, textMark } from '../scene/marks.js';
import { resolveFont } from '../scene/style.js';
import { LINE_HEIGHT, measureText, verticalMetrics } from '../text/measure.js';
import { blockFromLines, directionRotation, resolveTextEffects, resolveTextStyle, styleHasTextOptions, styledTextNode, styledWidth } from '../text/styled.js';
import type { ChartContext, ChartTypePlugin, LegendItem } from '../plugins/types.js';
import { distinctFill, distinctOn } from '../features/distinct.js';
import { arcPath, categoryLabel, inkOn, paletteColor, pointOverrideOf, polar } from './shared.js';

const TAU = Math.PI * 2;

/** Angular extent of one slice. */
export interface SliceAngle {
  a0: number;
  a1: number;
}

/**
 * Slice angles (radians, clockwise from 12 o'clock) for `values` starting at `startDeg` (AL-20). Missing and zero
 * values get empty slices; negatives count by their absolute value.
 */
export function pieAngles(values: readonly (number | null)[], startDeg = 0): SliceAngle[] {
  const total = values.reduce<number>((t, v) => t + (v === null ? 0 : Math.abs(v)), 0);
  let a = (startDeg * Math.PI) / 180;
  return values.map((v) => {
    const span = total > 0 && v !== null ? (Math.abs(v) / total) * TAU : 0;
    const out = { a0: a, a1: a + span };
    a += span;
    return out;
  });
}

/** Which points go to the second plot of a pie-of-pie / bar-of-pie (CO-30..33). */
export function splitSecondPlot(
  values: readonly (number | null)[],
  opts: Pick<PieOptions, 'splitBy' | 'splitValue'>,
  custom: readonly boolean[] = [],
): boolean[] {
  const n = values.length;
  const total = values.reduce<number>((t, v) => t + (v === null ? 0 : Math.abs(v)), 0);
  switch (opts.splitBy ?? 'position') {
    case 'value':
      return values.map((v) => v !== null && Math.abs(v) < (opts.splitValue ?? 0));
    case 'percent':
      return values.map((v) => v !== null && total > 0 && (Math.abs(v) / total) * 100 < (opts.splitValue ?? 10));
    case 'custom':
      return values.map((_, i) => custom[i] === true);
    default: {
      const k = Math.max(0, Math.min(n - 1, Math.round(opts.splitValue ?? Math.min(3, Math.max(1, Math.floor(n / 3))))));
      return values.map((_, i) => i >= n - k);
    }
  }
}

interface Slice {
  series: BoundSeries;
  point?: BoundPoint;
  /** Display value (absolute for negatives is applied to geometry only). */
  value: number;
  share: number;
  label: string;
  a0: number;
  a1: number;
  r0: number;
  r1: number;
  cx: number;
  cy: number;
  fill: ScenePaint;
  explosion: number;
  id: string;
  /** Label used when the spec shows no data labels (the second plot of a pie-of-pie names its slices, CM-16). */
  defaultLabel?: DataLabelsSpec;
  /** Outside labels go to this side (the second plot labels to its right, away from the series lines). */
  side?: 'right';
}

function pieOpts(ctx: ChartContext): PieOptions {
  return ctx.spec.options?.pie ?? {};
}

function sliceColor(ctx: ChartContext, s: BoundSeries, p: BoundPoint, vary: boolean): ScenePaint {
  const o = pointOverrideOf(ctx, s, p)?.style?.fill;
  if (o !== undefined) return ctx.paints.paint(o) ?? ctx.seriesColor(s);
  // "Don't rely on colour alone" (IA-15): a pattern per slice (vary colours) or per series.
  if (distinctOn(ctx.spec)) {
    const f = vary ? distinctFill(paletteColor(ctx, p.index), p.index, ctx.theme.colors.background) : ctx.seriesStyle(s).fill;
    return ctx.paints.paint(f) ?? ctx.seriesColor(s);
  }
  // Textures, pictures and rectangular / path gradients on the whole series (FO-04, FO-08).
  const sf = vary ? undefined : ctx.seriesStyle(s).fill;
  if (sf !== undefined && typeof sf === 'object' && ['texture', 'picture', 'rectangular', 'path'].includes(sf.type)) return ctx.paints.paint(sf) ?? ctx.seriesColor(s);
  return vary ? paletteColor(ctx, p.index) : ctx.seriesColor(s);
}

function labelContent(ctx: ChartContext, sl: Slice, ls: DataLabelsSpec): string {
  const parts: string[] = [];
  const vf = ls.numberFormat ? createFormatter(ls.numberFormat) : (v: number) => ctx.formatValue(sl.series, v);
  for (const c of ls.contents ?? ['value']) {
    if (c === 'value') parts.push(vf(sl.value));
    else if (c === 'percentage') parts.push(createFormatter(ls.percentFormat ?? '0%')(sl.share));
    else if (c === 'categoryName' || c === 'xValue') parts.push(sl.label);
    else if (c === 'seriesName') parts.push(sl.series.label);
    else if (c === 'field' && sl.point) {
      const f = ls.field ?? ctx.spec.encodings.label;
      const v = f ? sl.point.extra[f] : undefined;
      if (v !== undefined && v !== null) parts.push(cellKey(v));
    }
  }
  return parts.join(ls.separator ?? ', ');
}

/** Data labels for slices: inside (centre / inside end), outside with leader lines, or best fit (AL-20). */
function sliceLabels(ctx: ChartContext, slices: Slice[], area: Box): SceneNode[] {
  const out: SceneNode[] = [];
  const family = ctx.theme.fonts.family;
  interface Out {
    sl: Slice;
    text: string;
    font: ReturnType<typeof resolveFont>['font'];
    color: string;
    w: number;
    h: number;
    y: number;
    right: boolean;
    ls: DataLabelsSpec;
  }
  // Font effects and text options of pie labels (FO-63…69): styled text at the same anchor; plain labels unchanged.
  const pieLabel = (id: string, ls: DataLabelsSpec, text: string, x: number, y: number, font: SceneFont, color: string, anchor: 'start' | 'middle' | 'end', datum: DatumRef): SceneNode => {
    if (!styleHasTextOptions(ls.style)) return textMark(id, 'data-label', text, x, y, font, color, anchor, { aria: { hidden: true }, datum });
    const st = resolveTextStyle(ls.style?.font, ls.style?.text, { font, color }, ctx.paints);
    const rotate = ls.style?.text?.direction === 'rotate90' || ls.style?.text?.direction === 'rotate270' || ls.style?.text?.angle ? directionRotation(ls.style.text) : 0;
    return styledTextNode(blockFromLines([text], st), { id, role: 'data-label', x, y, anchor, ...(rotate ? { rotate } : {}), aria: { hidden: true }, datum }, resolveTextEffects(ls.style?.text, st.color, ctx.paints));
  };
  const outside: Out[] = [];
  for (const sl of slices) {
    if (!sl.point || sl.a1 - sl.a0 <= 0) continue;
    const ls = labelSpecFor(ctx.spec, sl.series, sl.point.xKey, sl.point.index) ?? (ctx.spec.dataLabels?.visible === false ? undefined : sl.defaultLabel);
    if (!ls) continue;
    const text = labelContent(ctx, sl, ls);
    if (!text) continue;
    const { font, color } = resolveFont(ls.style?.font, { family, size: ctx.theme.fonts.label, weight: ctx.theme.fonts.weight, color: ctx.theme.colors.text });
    const w = styleHasTextOptions(ls.style) ? styledWidth(text, resolveTextStyle(ls.style?.font, ls.style?.text, { font, color }, ctx.paints)) : measureText(text, font);
    const h = font.size * LINE_HEIGHT;
    const mid = (sl.a0 + sl.a1) / 2;
    const pos = ls.position ?? 'auto';
    const ring = sl.r0 > 0;
    const rIn = pos === 'insideEnd' ? sl.r1 - (sl.r1 - sl.r0) * 0.25 : sl.r0 + (sl.r1 - sl.r0) * (ring ? 0.5 : 0.62);
    const [lx, ly] = polar(sl.cx, sl.cy, rIn, mid);
    const span = sl.a1 - sl.a0;
    // Best fit: inside when the label fits within the sector's chord at the label radius.
    const chord = 2 * rIn * Math.sin(Math.min(Math.PI / 2, span / 2));
    const fitsInside = w + 4 <= Math.max(chord, span >= Math.PI ? rIn * 2 : 0) && h + 2 <= sl.r1 - sl.r0;
    // Doughnut rings have no outside position (EL-74): labels that do not fit are dropped unless overlap is allowed.
    if (ring && !fitsInside && ls.overlap !== 'allow') continue;
    const inside = pos === 'center' || pos === 'insideEnd' || ring || (pos !== 'outsideEnd' && fitsInside);
    const id = ctx.ids.id('label', sl.series.key, sl.point.index);
    if (inside) {
      const ink = ls.style?.font?.color ?? inkOn(sl.fill, ctx.theme);
      const vm = verticalMetrics(font);
      out.push(pieLabel(`${id}-text`, ls, text, lx, ly + vm.capHeight / 2, font, ink, 'middle', ctx.datum(sl.series, sl.point)));
      continue;
    }
    const [ox, oy] = polar(sl.cx, sl.cy, sl.r1 + 14, mid);
    outside.push({ sl, text, font, color, w, h, y: oy - h / 2, right: sl.side === 'right' || ox >= sl.cx, ls });
  }
  // Outside labels: de-overlap per side (sorted by y), then draw with leader lines.
  for (const right of [true, false]) {
    const side = outside.filter((o) => o.right === right).sort((a, b) => a.y - b.y);
    let next = area.y;
    for (const o of side) {
      o.y = Math.max(o.y, next);
      next = o.y + o.h + 1;
    }
    let limit = area.y + area.height;
    for (let i = side.length - 1; i >= 0; i--) {
      const o = side[i] as Out;
      if (o.y + o.h > limit) o.y = limit - o.h;
      limit = o.y - 1;
    }
    for (const o of side) {
      const sl = o.sl;
      const p = sl.point as BoundPoint;
      const mid = (sl.a0 + sl.a1) / 2;
      const [ax, ay] = polar(sl.cx, sl.cy, sl.r1, mid);
      const [bx] = polar(sl.cx, sl.cy, sl.r1 + 10, mid);
      const cy = o.y + o.h / 2;
      const tx = sl.side === 'right' ? sl.cx + sl.r1 + 10 : right ? Math.max(bx, sl.cx) + 6 : Math.min(bx, sl.cx) - 6;
      const id = ctx.ids.id('label', sl.series.key, p.index);
      const stroke = ctx.paints.stroke(undefined, { color: ctx.theme.colors.textMuted, width: 1 }) ?? { paint: ctx.theme.colors.textMuted, width: 1 };
      out.push({
        kind: 'polyline',
        id: `${id}-leader`,
        role: 'leader-line',
        points: [
          [round(ax), round(ay)],
          [round(right ? tx - 3 : tx + 3), round(cy)],
        ],
        stroke,
        aria: { hidden: true },
      });
      const vm = verticalMetrics(o.font);
      out.push(pieLabel(`${id}-text`, o.ls, o.text, tx, cy + vm.capHeight / 2, o.font, o.color, right ? 'start' : 'end', ctx.datum(sl.series, p)));
    }
  }
  return out;
}

function sliceMark(ctx: ChartContext, sl: Slice): SceneNode {
  const mid = (sl.a0 + sl.a1) / 2;
  const style = sl.point ? ctx.seriesStyle(sl.series, sl.point) : ctx.seriesStyle(sl.series);
  const stroke = ctx.paints.stroke(style.stroke, { color: ctx.theme.colors.background, width: 1, join: 'round' });
  const shadow = ctx.paints.effect(style, typeof sl.fill === 'string' ? sl.fill : undefined);
  const pct = createFormatter('0.0%')(sl.share);
  return {
    kind: 'path',
    id: sl.id,
    role: 'series-mark',
    d: arcPath(sl.cx, sl.cy, sl.r0, sl.r1, sl.a0, sl.a1),
    fill: sl.fill,
    ...(stroke ? { stroke } : {}),
    ...(style.opacity !== undefined ? { opacity: style.opacity } : {}),
    ...(shadow ? { shadow } : {}),
    ...(sl.point
      ? {
          datum: ctx.datum(sl.series, sl.point, { share: round(sl.share * 1e4) / 1e4, angle: round((mid * 180) / Math.PI) }),
          aria: { label: `${sl.series.label}, ${sl.label}: ${ctx.formatValue(sl.series, sl.value)} (${pct})`, focusable: true },
        }
      : { aria: { label: `${sl.label}: ${ctx.formatValue(sl.series, sl.value)} (${pct})` } }),
  };
}

function explosionOf(ctx: ChartContext, s: BoundSeries, p: BoundPoint): number {
  return (pointOverrideOf(ctx, s, p)?.explosion ?? pieOpts(ctx).explosion ?? 0) / 100;
}

/** Reserve for outside labels (px on each side) when labels are visible and not forced inside. */
function labelReserve(ctx: ChartContext, series: BoundSeries[]): number {
  let w = 0;
  for (const s of series) {
    for (const p of s.points) {
      const ls = labelSpecFor(ctx.spec, s, p.xKey, p.index);
      if (!ls || ls.position === 'center' || ls.position === 'insideEnd') continue;
      const font = ctx.font('label');
      w = Math.max(w, measureText(`${categoryLabel(ctx, p)} 100%`, font) * 0.75);
    }
  }
  return w > 0 ? w + 20 : 0;
}

function buildPieOrDoughnut(ctx: ChartContext, series: BoundSeries[], doughnut: boolean): SceneNode[] {
  const o = pieOpts(ctx);
  const vary = o.varyColors ?? true;
  // Pie with a series on the secondary axis (CO-23): the first secondary series is a second, smaller pie drawn over
  // the first primary series' pie (same centre), with its own explosion.
  let secondary = doughnut ? undefined : series.find((s) => s.yAxis === 'y2');
  const first = doughnut ? undefined : (series.find((s) => s !== secondary) ?? series[0]);
  if (first === secondary) secondary = undefined;
  const rings = doughnut ? series : first ? [first] : [];
  if (!doughnut && series.length > (secondary ? 2 : 1)) {
    ctx.diagnostics.push({ level: 'info', code: 'pie-first-series', message: 'A pie shows the first series only; use a doughnut for several series' });
  }
  const plot = ctx.plot;
  const reserve = labelReserve(ctx, secondary ? [...rings, secondary] : rings);
  const maxE = Math.max(0, ...rings.flatMap((s) => s.points.map((p) => explosionOf(ctx, s, p))));
  const rFit = Math.max(4, Math.min(plot.width / 2 - reserve, plot.height / 2 - (reserve ? 8 : 0)));
  const size2 = Math.min(100, Math.max(10, o.secondarySize ?? 60)) / 100;
  const explosion2 = (s: BoundSeries, p: BoundPoint): number => (pointOverrideOf(ctx, s, p)?.explosion ?? o.secondaryExplosion ?? 0) / 100;
  const maxE2 = secondary ? Math.max(0, ...secondary.points.map((p) => explosion2(secondary as BoundSeries, p))) : 0;
  const R = Math.min(rFit / (1 + maxE), secondary ? rFit / (size2 * (1 + maxE2)) : Infinity);
  const cx = plot.x + plot.width / 2;
  const cy = plot.y + plot.height / 2;
  const hole = doughnut ? Math.min(90, Math.max(10, o.holeSize ?? 75)) / 100 : 0;
  const thickness = (R - hole * R) / Math.max(1, rings.length);
  const slices: Slice[] = [];
  rings.forEach((s, ri) => {
    const values = s.points.map((p) => p.raw);
    const total = values.reduce<number>((t, v) => t + (v === null ? 0 : Math.abs(v)), 0);
    const angles = pieAngles(values, o.firstSliceAngle ?? 0);
    const r0 = doughnut ? hole * R + ri * thickness : 0;
    const r1 = doughnut ? r0 + thickness : R;
    s.points.forEach((p, i) => {
      const a = angles[i] as SliceAngle;
      if (p.raw === null || a.a1 <= a.a0) return;
      const e = doughnut && ri < rings.length - 1 ? 0 : explosionOf(ctx, s, p);
      const [ex, ey] = polar(0, 0, e * R, (a.a0 + a.a1) / 2);
      slices.push({
        series: s,
        point: p,
        value: p.raw,
        share: total > 0 ? Math.abs(p.raw) / total : 0,
        label: categoryLabel(ctx, p),
        a0: a.a0,
        a1: a.a1,
        r0,
        r1,
        cx: cx + ex,
        cy: cy + ey,
        fill: sliceColor(ctx, s, p, vary),
        explosion: e,
        id: ctx.ids.id('series', s.key, 'point', p.index),
      });
    });
  });
  if (secondary) {
    const s = secondary;
    const values = s.points.map((p) => p.raw);
    const total = values.reduce<number>((t, v) => t + (v === null ? 0 : Math.abs(v)), 0);
    const angles = pieAngles(values, o.firstSliceAngle ?? 0);
    const R2 = R * size2;
    s.points.forEach((p, i) => {
      const a = angles[i] as SliceAngle;
      if (p.raw === null || a.a1 <= a.a0) return;
      const e = explosion2(s, p);
      const [ex, ey] = polar(0, 0, e * R2, (a.a0 + a.a1) / 2);
      slices.push({
        series: s,
        point: p,
        value: p.raw,
        share: total > 0 ? Math.abs(p.raw) / total : 0,
        label: categoryLabel(ctx, p),
        a0: a.a0,
        a1: a.a1,
        r0: 0,
        r1: R2,
        cx: cx + ex,
        cy: cy + ey,
        fill: sliceColor(ctx, s, p, vary),
        explosion: e,
        id: ctx.ids.id('series', s.key, 'point', p.index),
      });
    });
  }
  const out: SceneNode[] = [];
  for (const s of secondary ? [...rings, secondary] : rings) {
    out.push({ kind: 'group', id: ctx.ids.id('series', s.key), role: 'series', aria: { label: s.label }, children: slices.filter((sl) => sl.series === s).map((sl) => sliceMark(ctx, sl)) });
  }
  const labels = sliceLabels(ctx, slices, plot);
  if (labels.length) out.push({ kind: 'group', id: ctx.ids.id('pie-labels'), role: 'data-label', children: labels });
  return out;
}

/**
 * Default labels of the second plot: its slices are not told apart by the legend once a pie has many categories, so
 * they carry their name and share unless data labels are switched off (QA CM-16).
 */
const SECOND_PLOT_LABEL: DataLabelsSpec = { visible: true, contents: ['categoryName', 'percentage'], position: 'outsideEnd', percentFormat: '0.0%' };

function buildOfPie(ctx: ChartContext, series: BoundSeries[], bar: boolean): SceneNode[] {
  const s = series[0];
  if (!s) return [];
  const o = pieOpts(ctx);
  const vary = o.varyColors ?? true;
  const values = s.points.map((p) => p.raw);
  const custom = s.points.map((p) => {
    const ov = pointOverrideOf(ctx, s, p);
    return ov?.secondPlot === true || (o.secondPlot ?? []).some((v) => String(v) === p.xKey || String(v) === categoryLabel(ctx, p));
  });
  const second = splitSecondPlot(values, o, custom);
  const total = values.reduce<number>((t, v) => t + (v === null ? 0 : Math.abs(v)), 0);
  const firstPts = s.points.filter((p, i) => !second[i] && p.raw !== null);
  const secondPts = s.points.filter((p, i) => second[i] && p.raw !== null);
  const otherValue = secondPts.reduce((t, p) => t + Math.abs(p.raw as number), 0);
  const size = Math.min(200, Math.max(5, o.secondPlotSize ?? 75)) / 100;
  const gapF = Math.min(500, Math.max(0, o.gapWidth ?? 100)) / 100;
  const plot = ctx.plot;
  const reserve = labelReserve(ctx, [s]) * 0.6;
  // Room on the right for the second plot's default name labels (when the spec shows no labels of its own).
  const defaultSecond = labelReserve(ctx, [s]) === 0 && ctx.spec.dataLabels?.visible !== false;
  const secondReserve = defaultSecond && secondPts.length
    ? Math.min(plot.width * 0.3, Math.max(...secondPts.map((p) => measureText(`${categoryLabel(ctx, p)}, 100%`, ctx.font('label')))) + 16)
    : 0;
  // Horizontal budget: 2R1 + gap·R2 + (2R2 | bar width) = W − reserves.
  const barW = (h: number): number => h * 0.35;
  const W = plot.width - 2 * reserve - secondReserve;
  const R1 = Math.max(4, Math.min(plot.height / 2 - 6, bar ? W / (2 + gapF * size + barW(2 * size)) : W / (2 + gapF * size + 2 * size)));
  const R2 = R1 * size;
  const used = 2 * R1 + gapF * R2 + (bar ? barW(2 * R2) : 2 * R2);
  const x0 = plot.x + reserve + (W - used) / 2;
  const cy = plot.y + plot.height / 2;
  const cx1 = x0 + R1;
  const cx2 = x0 + 2 * R1 + gapF * R2 + (bar ? 0 : R2);
  // First pie: first-plot points then "Other", rotated so Other's bisector faces 3 o'clock.
  const vals1 = [...firstPts.map((p) => p.raw as number), otherValue];
  const otherSpan = total > 0 ? (otherValue / total) * TAU : 0;
  const start = ((Math.PI / 2 + otherSpan / 2) * 180) / Math.PI;
  const angles1 = pieAngles(vals1, start);
  const slices: Slice[] = [];
  firstPts.forEach((p, i) => {
    const a = angles1[i] as SliceAngle;
    const e = explosionOf(ctx, s, p);
    const [ex, ey] = polar(0, 0, e * R1, (a.a0 + a.a1) / 2);
    slices.push({
      series: s,
      point: p,
      value: p.raw as number,
      share: total ? Math.abs(p.raw as number) / total : 0,
      label: categoryLabel(ctx, p),
      ...a,
      r0: 0,
      r1: R1,
      cx: cx1 + ex,
      cy: cy + ey,
      fill: sliceColor(ctx, s, p, vary),
      explosion: e,
      id: ctx.ids.id('series', s.key, 'point', p.index),
    });
  });
  const otherA = angles1[angles1.length - 1] as SliceAngle;
  const otherLabel = o.otherLabel ?? 'Other';
  if (otherValue > 0) {
    slices.push({
      series: s,
      value: otherValue,
      share: total ? otherValue / total : 0,
      label: otherLabel,
      ...otherA,
      r0: 0,
      r1: R1,
      cx: cx1,
      cy,
      fill: ctx.theme.colors.neutral,
      explosion: 0,
      id: ctx.ids.id('series', s.key, 'other'),
    });
  }
  const out: SceneNode[] = [];
  const children: SceneNode[] = slices.map((sl) => sliceMark(ctx, sl));
  // Second plot.
  const secondSlices: Slice[] = [];
  const secondTotal = otherValue;
  if (!bar) {
    const angles2 = pieAngles(
      secondPts.map((p) => p.raw),
      270 - (((secondTotal > 0 ? Math.abs(secondPts[0]?.raw ?? 0) / secondTotal : 0) * 360) / 2),
    );
    secondPts.forEach((p, i) => {
      const a = angles2[i] as SliceAngle;
      secondSlices.push({
        series: s,
        point: p,
        value: p.raw as number,
        share: total ? Math.abs(p.raw as number) / total : 0,
        label: categoryLabel(ctx, p),
        ...a,
        r0: 0,
        r1: R2,
        cx: cx2,
        cy,
        fill: sliceColor(ctx, s, p, vary),
        explosion: 0,
        id: ctx.ids.id('series', s.key, 'point', p.index),
        defaultLabel: SECOND_PLOT_LABEL,
        side: 'right',
      });
    });
    children.push(...secondSlices.map((sl) => sliceMark(ctx, sl)));
  } else {
    const h = 2 * R2;
    const bw = barW(h);
    let y = cy - h / 2;
    for (const p of secondPts) {
      const segH = secondTotal > 0 ? (Math.abs(p.raw as number) / secondTotal) * h : 0;
      const fill = sliceColor(ctx, s, p, vary);
      children.push({
        kind: 'rect',
        id: ctx.ids.id('series', s.key, 'point', p.index),
        role: 'series-mark',
        x: round(cx2),
        y: round(y),
        width: round(bw),
        height: round(segH),
        fill,
        stroke: { paint: ctx.theme.colors.background, width: 1 },
        datum: ctx.datum(s, p, { share: total ? round((Math.abs(p.raw as number) / total) * 1e4) / 1e4 : 0 }),
        aria: { label: `${s.label}, ${categoryLabel(ctx, p)}: ${ctx.formatValue(s, p.raw as number)}`, focusable: true },
      });
      const ls = labelSpecFor(ctx.spec, s, p.xKey, p.index) ?? (ctx.spec.dataLabels?.visible === false ? undefined : SECOND_PLOT_LABEL);
      if (ls && segH > 8) {
        const text = labelContent(ctx, { series: s, point: p, value: p.raw as number, share: total ? Math.abs(p.raw as number) / total : 0, label: categoryLabel(ctx, p) } as Slice, ls);
        const font = ctx.font('label');
        const vm = verticalMetrics(font);
        children.push(textMark(ctx.ids.id('label', s.key, p.index, 'text'), 'data-label', text, cx2 + bw + 6, y + segH / 2 + vm.capHeight / 2, font, ctx.theme.colors.text, 'start', { aria: { hidden: true } }));
      }
      y += segH;
    }
  }
  out.push({ kind: 'group', id: ctx.ids.id('series', s.key), role: 'series', aria: { label: s.label }, children });
  // Series lines from the Other slice's edges to the second plot's top and bottom.
  if ((o.seriesLines ?? true) && otherValue > 0) {
    const stroke = ctx.paints.stroke(ctx.spec.lines?.seriesLines?.style, { color: ctx.theme.colors.textMuted, width: 1 });
    const [ux, uy] = polar(cx1, cy, R1, otherA.a0);
    const [lx, ly] = polar(cx1, cy, R1, otherA.a1);
    const top: [number, number] = bar ? [cx2, cy - R2] : [cx2, cy - R2];
    const bottom: [number, number] = bar ? [cx2, cy + R2] : [cx2, cy + R2];
    // The upper edge of Other joins the top of the second plot.
    const [e1, e2] = uy <= ly ? [[ux, uy], [lx, ly]] : [[lx, ly], [ux, uy]];
    if (stroke) {
      out.push({ kind: 'line', id: ctx.ids.id('seriesline', 'top'), role: 'series-line-connector', x1: round(e1[0] as number), y1: round(e1[1] as number), x2: round(top[0]), y2: round(top[1]), stroke, aria: { hidden: true } });
      out.push({ kind: 'line', id: ctx.ids.id('seriesline', 'bottom'), role: 'series-line-connector', x1: round(e2[0] as number), y1: round(e2[1] as number), x2: round(bottom[0]), y2: round(bottom[1]), stroke, aria: { hidden: true } });
    }
  }
  const labels = sliceLabels(ctx, [...slices, ...secondSlices], plot);
  if (labels.length) out.push({ kind: 'group', id: ctx.ids.id('pie-labels'), role: 'data-label', children: labels });
  return out;
}

function pieLegend(ctx: ChartContext, series: BoundSeries[]): LegendItem[] {
  const s = series.find((x) => !x.hidden) ?? series[0];
  if (!s) return [];
  const vary = pieOpts(ctx).varyColors ?? true;
  if (!vary) return series.map((x) => ({ key: x.key, label: x.label, swatch: { kind: 'rect', fill: ctx.seriesColor(x) }, seriesKey: x.key }));
  return s.points.map((p) => ({ key: `cat:${p.xKey}`, label: categoryLabel(ctx, p), swatch: { kind: 'rect' as const, fill: sliceColor(ctx, s, p, true) } }));
}

const pieFields: ChartTypePlugin['fieldRequirements'] = [
  { channel: 'x', required: true, types: ['string', 'date', 'number', 'boolean'], description: 'Slices (categories)' },
  { channel: 'y', required: true, types: ['number'], description: 'Slice size' },
];

const common = ['options.pie.firstSliceAngle', 'options.pie.explosion', 'options.pie.varyColors', 'series.points.explosion', 'dataLabels'];

/** Pie chart (CT-26, CT-28; CO-23 secondary pie). */
export const piePlugin: ChartTypePlugin = {
  id: 'pie',
  label: 'Pie',
  description: 'Share of a whole; first-slice angle, exploded slices, best-fit labels; a series on the secondary axis is a second pie on top.',
  coordinates: 'none',
  fieldRequirements: pieFields,
  supportedOptions: [...common, 'series.yAxis', 'options.pie.secondarySize', 'options.pie.secondaryExplosion'],
  gallery: { group: 'Excel parity', ids: ['CT-26', 'CT-28', 'CO-20', 'CO-21', 'CO-03', 'CO-23', 'AL-20', 'EL-73'] },
  legendItems: pieLegend,
  buildMarks: (ctx, series) => buildPieOrDoughnut(ctx, series, false),
};

/** Doughnut chart (CT-31/32). */
export const doughnutPlugin: ChartTypePlugin = {
  id: 'doughnut',
  label: 'Doughnut',
  description: 'Pie with a hole; several series as concentric rings (first innermost).',
  coordinates: 'none',
  fieldRequirements: [...pieFields.slice(0, 1), { channel: 'y', required: true, types: ['number'], multiple: true, description: 'Ring values (one ring per measure)' }],
  supportedOptions: [...common, 'options.pie.holeSize'],
  gallery: { group: 'Excel parity', ids: ['CT-31', 'CT-32', 'CO-22'] },
  legendItems: pieLegend,
  buildMarks: (ctx, series) => buildPieOrDoughnut(ctx, series, true),
};

const ofPieOptions = [...common, 'options.pie.splitBy', 'options.pie.splitValue', 'options.pie.secondPlot', 'options.pie.secondPlotSize', 'options.pie.gapWidth', 'options.pie.seriesLines', 'options.pie.otherLabel'];

/** Pie of pie (CT-29). */
export const pieOfPiePlugin: ChartTypePlugin = {
  id: 'pieOfPie',
  label: 'Pie of pie',
  description: 'Small slices split into a second pie joined by series lines.',
  coordinates: 'none',
  fieldRequirements: pieFields,
  supportedOptions: ofPieOptions,
  gallery: { group: 'Excel parity', ids: ['CT-29', 'CO-30', 'CO-31', 'CO-32', 'CO-33', 'CO-34', 'CO-35', 'CO-36', 'CO-37', 'AL-21'] },
  legendItems: pieLegend,
  buildMarks: (ctx, series) => buildOfPie(ctx, series, false),
};

/** Bar of pie (CT-30). */
export const barOfPiePlugin: ChartTypePlugin = {
  id: 'barOfPie',
  label: 'Bar of pie',
  description: 'Small slices split into a stacked bar joined by series lines.',
  coordinates: 'none',
  fieldRequirements: pieFields,
  supportedOptions: ofPieOptions,
  gallery: { group: 'Excel parity', ids: ['CT-30', 'CO-30', 'CO-31', 'CO-32', 'CO-33', 'CO-34', 'CO-35', 'CO-36', 'AL-21'] },
  legendItems: pieLegend,
  buildMarks: (ctx, series) => buildOfPie(ctx, series, true),
};
