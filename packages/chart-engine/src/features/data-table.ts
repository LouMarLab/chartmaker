/**
 * Data table under the plot (EL-93/94): a header row of category labels aligned to the category bands, then one
 * row per visible series with optional legend keys. It replaces the category tick labels (Excel behaviour).
 *
 * @packageDocumentation
 */
import type { ChartTheme, DataTableSpec, SceneFont, SceneNode } from '@chartmaker/contracts';
import type { BoundData, BoundSeries } from '../data/bind.js';
import { createFormatter } from '../format/number-format.js';
import type { Box } from '../layout/label-placement.js';
import type { AxisScale } from '../scales/axis-scale.js';
import type { IdFactory } from '../scene/ids.js';
import { round, textMark } from '../scene/marks.js';
import type { PaintRegistry } from '../scene/style.js';
import { resolveFont } from '../scene/style.js';
import { LINE_HEIGHT, measureText, truncateText, verticalMetrics } from '../text/measure.js';

/** Measured data table. */
export interface DataTableLayout {
  rowHeight: number;
  height: number;
  /** Width of the series-name column (placed left of the plot). */
  headerWidth: number;
  font: SceneFont;
  color: string;
  rows: BoundSeries[];
}

const KEY = 10;

/** Measures the table for the visible series. */
export function measureDataTable(spec: DataTableSpec, series: BoundSeries[], theme: ChartTheme): DataTableLayout {
  const { font, color } = resolveFont(spec.style?.font, { family: theme.fonts.family, size: theme.fonts.dataTable, weight: 400, color: theme.colors.text });
  const rowHeight = Math.ceil(font.size * LINE_HEIGHT + 6);
  const rows = series.filter((s) => !s.hidden);
  const keyW = spec.showLegendKeys === false ? 0 : KEY + 6;
  const headerWidth = Math.min(160, Math.max(0, ...rows.map((s) => measureText(s.label, font))) + keyW + 12);
  return { rowHeight, height: rowHeight * (rows.length + 1), headerWidth, font, color, rows };
}

/** Data table marks; `top` is the y of the table's first (category) row. */
export function dataTableMarks(
  layout: DataTableLayout,
  spec: DataTableSpec,
  bound: BoundData,
  xScale: AxisScale,
  plot: Box,
  top: number,
  colorOf: (s: BoundSeries) => string,
  formatOf: (s: BoundSeries) => (v: number) => string,
  theme: ChartTheme,
  paints: PaintRegistry,
  ids: IdFactory,
): SceneNode {
  const children: SceneNode[] = [];
  const { font, color, rowHeight, rows, headerWidth } = layout;
  const vm = verticalMetrics(font);
  const baseline = (r: number): number => top + r * rowHeight + (rowHeight - vm.ascent - vm.descent) / 2 + vm.ascent;
  const step = xScale.step;
  const left = plot.x - headerWidth;
  const right = plot.x + plot.width;
  const bottom = top + layout.height;
  const stroke = paints.stroke(spec.style?.stroke, { color: theme.colors.grid, width: 1 }) ?? { paint: theme.colors.grid, width: 1 };
  const fmt = spec.numberFormat ? createFormatter(spec.numberFormat) : undefined;

  bound.categories.forEach((c, ci) => {
    const x = xScale.map(ci);
    children.push(textMark(ids.id('datatable', 'head', ci), 'data-table', truncateText(c.label, font, step - 4), x, baseline(0), font, theme.colors.textMuted, 'middle'));
  });
  rows.forEach((s, ri) => {
    const r = ri + 1;
    let tx = left + 6;
    if (spec.showLegendKeys !== false) {
      children.push({ kind: 'rect', id: ids.id('datatable', 'key', s.key), role: 'data-table', x: round(tx), y: round(top + r * rowHeight + (rowHeight - KEY) / 2), width: KEY, height: KEY, rx: 2, fill: colorOf(s) });
      tx += KEY + 6;
    }
    children.push(textMark(ids.id('datatable', 'name', s.key), 'data-table', truncateText(s.label, font, headerWidth - (tx - left) - 4), tx, baseline(r), font, color));
    const f = fmt ?? formatOf(s);
    s.points.forEach((p, ci) => {
      if (p.raw === null) return;
      children.push(textMark(ids.id('datatable', 'cell', s.key, ci), 'data-table', truncateText(f(p.raw), font, step - 4), xScale.map(ci), baseline(r), font, color, 'middle'));
    });
  });
  const line = (id: string, x1: number, y1: number, x2: number, y2: number): void => {
    children.push({ kind: 'line', id: ids.id('datatable', id), role: 'data-table', x1: round(x1), y1: round(y1), x2: round(x2), y2: round(y2), stroke });
  };
  if (spec.horizontalBorders !== false) for (let r = 1; r <= rows.length; r++) line(`h${r}`, left, top + r * rowHeight, right, top + r * rowHeight);
  if (spec.verticalBorders !== false) {
    line('v-left', plot.x, top, plot.x, bottom);
    xScale.majorPositions.forEach((p, i) => line(`v${i}`, p, top, p, bottom));
  }
  if (spec.outline !== false) {
    children.push({ kind: 'rect', id: ids.id('datatable', 'outline'), role: 'data-table', x: round(left), y: round(top), width: round(right - left), height: round(bottom - top), stroke });
  }
  return { kind: 'group', id: ids.id('datatable'), role: 'data-table', children, aria: { label: 'Data table' } };
}
