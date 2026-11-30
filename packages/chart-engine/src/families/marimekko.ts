/**
 * Marimekko / mosaic chart (research D BX-31): column width ∝ category total, segment height ∝ the series' share
 * of that category; both axes 0–100 %.
 *
 * @packageDocumentation
 */
import type { SceneNode } from '@chartmaker/contracts';
import type { BoundSeries } from '../data/bind.js';
import { createFormatter } from '../format/number-format.js';
import { round, textMark } from '../scene/marks.js';
import { LINE_HEIGHT, verticalMetrics } from '../text/measure.js';
import type { ChartContext, ChartTypePlugin } from '../plugins/types.js';
import { centeredText, fitText, inkOn, rectMark, textWidth } from './shared.js';

/** Marimekko geometry in fractions: per category the x span and per series the y span. */
export interface MekkoCell {
  category: number;
  series: number;
  x0: number;
  x1: number;
  y0: number;
  y1: number;
  value: number;
  share: number;
}

/** Computes Marimekko cells (fractions 0..1) from a series × category value matrix (negatives count as 0). */
export function marimekkoCells(matrix: readonly (readonly (number | null)[])[]): { cells: MekkoCell[]; totals: number[] } {
  const nCat = Math.max(0, ...matrix.map((r) => r.length));
  const totals = Array.from({ length: nCat }, (_, c) => matrix.reduce((t, r) => t + Math.max(0, r[c] ?? 0), 0));
  const grand = totals.reduce((a, b) => a + b, 0);
  const cells: MekkoCell[] = [];
  let x = 0;
  for (let c = 0; c < nCat; c++) {
    const w = grand > 0 ? (totals[c] as number) / grand : 0;
    let y = 0;
    matrix.forEach((r, s) => {
      const v = Math.max(0, r[c] ?? 0);
      const h = (totals[c] as number) > 0 ? v / (totals[c] as number) : 0;
      cells.push({ category: c, series: s, x0: x, x1: x + w, y0: y, y1: y + h, value: v, share: h });
      y += h;
    });
    x += w;
  }
  return { cells, totals };
}

function buildMekko(ctx: ChartContext, series: BoundSeries[]): SceneNode[] {
  const o = ctx.spec.options?.marimekko ?? {};
  const font = ctx.font('tick');
  const lf = ctx.font('label');
  const vm = verticalMetrics(font);
  const lh = font.size * LINE_HEIGHT;
  const pct = createFormatter('0%');
  const left = textWidth('100%', font) + 8;
  const top = (o.showTotals ?? true) ? lh + 2 : 0;
  const plot = { x: ctx.plot.x + left, y: ctx.plot.y + top, width: Math.max(1, ctx.plot.width - left), height: Math.max(1, ctx.plot.height - top - lh - 6) };
  const { cells, totals } = marimekkoCells(series.map((s) => s.points.map((p) => p.raw)));
  const gap = o.gap ?? 1;
  const axis: SceneNode[] = [];
  for (let i = 0; i <= 5; i++) {
    const f = i / 5;
    const y = plot.y + plot.height * (1 - f);
    axis.push({ kind: 'line', id: ctx.ids.id('mekko', 'grid', i), role: 'gridline', x1: round(plot.x), y1: round(y), x2: round(plot.x + plot.width), y2: round(y), stroke: { paint: ctx.theme.colors.grid, width: ctx.theme.marks.gridWidth } });
    axis.push(centeredText(ctx.ids.id('mekko', 'tick', i), 'axis-label', pct(f), plot.x - 6, y, font, ctx.theme.colors.textMuted, 'end'));
  }
  const children: SceneNode[][] = series.map(() => []);
  for (const c of cells) {
    const s = series[c.series] as BoundSeries;
    const p = s.points[c.category];
    if (!p || c.value <= 0) continue;
    const x = plot.x + c.x0 * plot.width + gap / 2;
    const w = (c.x1 - c.x0) * plot.width - gap;
    const y = plot.y + (1 - c.y1) * plot.height;
    const h = (c.y1 - c.y0) * plot.height;
    const fill = ctx.seriesColor(s);
    children[c.series]?.push(
      rectMark(ctx.ids.id('series', s.key, 'point', p.index), 'series-mark', x, y, w, h, {
        fill,
        stroke: { paint: ctx.theme.colors.background, width: 0.5 },
        datum: ctx.datum(s, p, { share: Math.round(c.share * 1e4) / 1e4 }),
        aria: { label: `${ctx.pointLabel(s, p)} (${pct(c.share)} of ${ctx.bound.categories[c.category]?.label ?? ''})`, focusable: true },
      }),
    );
    const text = pct(c.share);
    if ((o.showPercent ?? true) && textWidth(text, lf) + 4 <= w && lf.size + 2 <= h) {
      children[c.series]?.push(centeredText(ctx.ids.id('label', s.key, p.index), 'data-label', text, x + w / 2, y + h / 2, lf, inkOn(fill, ctx.theme), 'middle', { aria: { hidden: true } }));
    }
  }
  const s0 = series[0];
  ctx.bound.categories.forEach((cat, ci) => {
    const c = cells.find((x) => x.category === ci);
    if (!c) return;
    const cx = plot.x + ((c.x0 + c.x1) / 2) * plot.width;
    const w = (c.x1 - c.x0) * plot.width;
    const label = fitText(cat.label, font, w - 2);
    if (label) axis.push(textMark(ctx.ids.id('mekko', 'cat', ci), 'axis-label', label, cx, plot.y + plot.height + 4 + vm.ascent, font, ctx.theme.colors.textMuted, 'middle'));
    if ((o.showTotals ?? true) && s0) {
      const t = ctx.formatValue(s0, totals[ci] as number);
      if (textWidth(t, font) <= w) axis.push(textMark(ctx.ids.id('mekko', 'total', ci), 'data-label', t, cx, plot.y - 4, font, ctx.theme.colors.text, 'middle'));
    }
  });
  return [
    { kind: 'group', id: ctx.ids.id('mekko', 'axis'), role: 'axis', children: axis, aria: { hidden: true } },
    ...series.map((s, i) => ({ kind: 'group' as const, id: ctx.ids.id('series', s.key), role: 'series', children: children[i] ?? [], aria: { label: s.label } })),
  ];
}

/** Marimekko plugin. */
export const marimekkoPlugin: ChartTypePlugin = {
  id: 'marimekko',
  label: 'Marimekko',
  description: 'Variable-width 100 % stacked columns: width ∝ category total, height ∝ share.',
  coordinates: 'none',
  fieldRequirements: [
    { channel: 'x', required: true, types: ['string'], description: 'Columns (e.g. hull)' },
    { channel: 'series', required: true, types: ['string'], description: 'Segments (e.g. family)' },
    { channel: 'y', required: true, types: ['number'], description: 'Value' },
  ],
  supportedOptions: ['options.marimekko.showTotals', 'options.marimekko.showPercent', 'options.marimekko.gap'],
  gallery: { group: 'Composition', ids: ['BX-31'] },
  buildMarks: buildMekko,
};
