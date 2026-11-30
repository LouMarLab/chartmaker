/**
 * Line (straight / smooth / monotone / stepped, markers, stacked, 100 %), area (standard / stacked / 100 %) and
 * scatter (markers, straight or smooth lines) plugins.
 *
 * @packageDocumentation
 */
import type { SceneNode } from '@chartmaker/contracts';
import type { BoundSeries } from '../data/bind.js';
import { arrowMarks } from '../geometry/arrows.js';
import { areaPath, linePath } from '../geometry/curves.js';
import type { Pt } from '../geometry/curves.js';
import { lineSwatch, pointMarks, seriesCurve, seriesFill, seriesPixels, seriesStroke } from './shared.js';
import type { ChartContext, ChartTypePlugin, FieldRequirement } from './types.js';

const categoryFields: FieldRequirement[] = [
  { channel: 'x', required: true, types: ['string', 'date', 'number'], description: 'Categories or dates (e.g. ISO week)' },
  { channel: 'y', required: true, types: ['number'], multiple: true, description: 'One or more measures' },
  { channel: 'series', required: false, types: ['string', 'number', 'boolean'], description: 'Split into series' },
];

function showMarkers(ctx: ChartContext, s: BoundSeries): boolean {
  return s.spec?.markers ?? ctx.spec.options?.line?.markers ?? false;
}

function buildLines(ctx: ChartContext, series: BoundSeries[]): SceneNode[] {
  const out: SceneNode[] = [];
  for (const s of series) {
    const stroke = seriesStroke(ctx, s);
    const curve = seriesCurve(s, ctx.spec.options?.line?.curve);
    const children: SceneNode[] = [];
    if (stroke) {
      children.push({ kind: 'path', id: ctx.ids.id('series', s.key, 'line'), role: 'series-line', d: linePath(seriesPixels(ctx, s), curve), stroke, aria: { hidden: true } });
      const st = ctx.seriesStyle(s).stroke;
      if (st?.startArrow || st?.endArrow) children.push(...arrowMarks(st, seriesPixels(ctx, s).filter((p): p is [number, number] => p !== null), stroke, ctx.ids.id('series', s.key, 'line')));
    }
    children.push(...pointMarks(ctx, s, showMarkers(ctx, s)));
    for (const p of s.points) {
      if (p.y === null) continue;
      const [x, y] = ctx.position(s, p.x, p.y);
      ctx.addLabel({ series: s, point: p, x, y, defaultPosition: 'right' });
    }
    out.push({ kind: 'group', id: ctx.ids.id('series', s.key), role: 'series', children, aria: { label: s.label } });
  }
  return out;
}

/** Line chart plugin. */
export const linePlugin: ChartTypePlugin = {
  id: 'line',
  label: 'Line',
  description: 'Lines: straight, smooth or stepped; markers; stacked and 100 % stacked.',
  coordinates: 'cartesian',
  stackable: true,
  zOrder: 30,
  fieldRequirements: categoryFields,
  supportedOptions: [
    'variant', 'options.line.curve', 'options.line.markers', 'series.curve', 'series.markers', 'emptyCells', 'dataLabels',
    'dataTable', 'trendlines', 'errorBars', 'lines.upDownBars', 'lines.highLowLines', 'lines.dropLines', 'referenceLines',
    'annotations',
  ],
  legendSwatch: (ctx, s) => lineSwatch(ctx, s, showMarkers(ctx, s)),
  buildMarks: buildLines,
};

function buildAreas(ctx: ChartContext, series: BoundSeries[]): SceneNode[] {
  const out: SceneNode[] = [];
  const curve = ctx.spec.options?.area?.curve;
  for (const s of series) {
    const vs = ctx.valueScale(s);
    const top: Pt[] = [];
    const base: Pt[] = [];
    for (const p of s.points) {
      if (p.y === null) {
        if (ctx.bound.emptyCells !== 'connect') {
          top.push(null);
          base.push(null);
        }
        continue;
      }
      const t = ctx.position(s, p.x, p.y);
      const b = s.stacked ? ctx.position(s, p.x, p.y0 ?? 0) : ctx.categoryDirection === 'horizontal' ? ([t[0], vs.baseline] as [number, number]) : ([vs.baseline, t[1]] as [number, number]);
      top.push(t);
      base.push(b);
    }
    const st = ctx.seriesStyle(s);
    const fill = seriesFill(ctx, s);
    const c = seriesCurve(s, curve);
    const children: SceneNode[] = [
      {
        kind: 'path',
        id: ctx.ids.id('series', s.key, 'area'),
        role: 'series-area',
        d: areaPath(top, base, c),
        ...(fill !== undefined ? { fill } : {}),
        opacity: st.opacity ?? ctx.theme.marks.areaOpacity,
        aria: { hidden: true },
      },
    ];
    const stroke = st.stroke ? seriesStroke(ctx, s, 1.5) : ctx.paints.stroke(undefined, { color: ctx.seriesColor(s), width: 1.5, join: 'round' });
    if (stroke) children.push({ kind: 'path', id: ctx.ids.id('series', s.key, 'line'), role: 'series-line', d: linePath(top, c), stroke, aria: { hidden: true } });
    children.push(...pointMarks(ctx, s, s.spec?.markers ?? false));
    for (const p of s.points) {
      if (p.y === null) continue;
      const [x, y] = ctx.position(s, p.x, p.y);
      ctx.addLabel({ series: s, point: p, x, y, defaultPosition: 'above' });
    }
    out.push({ kind: 'group', id: ctx.ids.id('series', s.key), role: 'series', children, aria: { label: s.label } });
  }
  return out;
}

/** Area chart plugin. */
export const areaPlugin: ChartTypePlugin = {
  id: 'area',
  label: 'Area',
  description: 'Filled areas: standard, stacked or 100 % stacked.',
  coordinates: 'cartesian',
  stackable: true,
  zOrder: 10,
  fieldRequirements: categoryFields,
  supportedOptions: ['variant', 'options.area.curve', 'emptyCells', 'dataLabels', 'dataTable', 'trendlines', 'lines.dropLines', 'referenceLines', 'annotations'],
  defaultAxes: (spec) => (spec.type === 'area' ? { x: { categoryPosition: 'onTicks' } } : {}),
  buildMarks: buildAreas,
};

function buildScatter(ctx: ChartContext, series: BoundSeries[]): SceneNode[] {
  const out: SceneNode[] = [];
  const o = ctx.spec.options?.scatter ?? {};
  const lines = o.lines ?? 'none';
  for (const s of series) {
    const children: SceneNode[] = [];
    const markers = s.spec?.markers ?? o.markers ?? true;
    if (lines !== 'none' || s.spec?.curve) {
      const stroke = seriesStroke(ctx, s);
      const curve = s.spec?.curve ?? (lines === 'smooth' ? 'smooth' : 'linear');
      if (stroke) children.push({ kind: 'path', id: ctx.ids.id('series', s.key, 'line'), role: 'series-line', d: linePath(seriesPixels(ctx, s), curve), stroke, aria: { hidden: true } });
    }
    children.push(...pointMarks(ctx, s, markers));
    for (const p of s.points) {
      if (p.y === null) continue;
      const [x, y] = ctx.position(s, p.x, p.y);
      ctx.addLabel({ series: s, point: p, x, y, defaultPosition: 'right' });
    }
    out.push({ kind: 'group', id: ctx.ids.id('series', s.key), role: 'series', children, aria: { label: s.label } });
  }
  return out;
}

/** Scatter (XY) chart plugin. */
export const scatterPlugin: ChartTypePlugin = {
  id: 'scatter',
  label: 'Scatter',
  description: 'XY scatter: markers only, straight or smooth lines, with or without markers.',
  coordinates: 'cartesian',
  continuousX: true,
  zOrder: 40,
  fieldRequirements: [
    { channel: 'x', required: true, types: ['number', 'date'], description: 'Numeric x' },
    { channel: 'y', required: true, types: ['number'], multiple: true, description: 'One or more numeric y measures' },
    { channel: 'series', required: false, types: ['string', 'number', 'boolean'], description: 'Split into series' },
  ],
  supportedOptions: ['options.scatter.lines', 'options.scatter.markers', 'series.curve', 'dataLabels', 'trendlines', 'errorBars', 'referenceLines', 'annotations'],
  legendSwatch: (ctx, s) => {
    const markers = s.spec?.markers ?? ctx.spec.options?.scatter?.markers ?? true;
    const lines = (ctx.spec.options?.scatter?.lines ?? 'none') !== 'none';
    const sw = lineSwatch(ctx, s, true);
    if (!lines) return { kind: 'marker', ...(sw.marker ? { marker: sw.marker } : {}) };
    return markers ? sw : lineSwatch(ctx, s, false);
  },
  buildMarks: buildScatter,
};
