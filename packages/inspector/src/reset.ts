/**
 * "Reset to match style" (research D EL-112): clears every manual formatting of one element in a single undoable
 * step – fills, lines, effects, fonts and text options, rich-text runs and manual layouts – so the element follows
 * the chart style and theme again. Content (title text, data bindings, series identity, options such as label
 * contents or axis bounds) is kept.
 *
 * @packageDocumentation
 */
import type { ChartSpec } from '@chartmaker/contracts';
import { ensureElement, getIn, setIn } from './paths.js';
import type { Path } from './paths.js';
import type { ElementSelection, ElementType } from './selection.js';

/** Formatting paths cleared by the reset, relative to the element base (absolute when starting with `/`). */
export const RESET_PATHS: Partial<Record<ElementType, string[][]>> = {
  chartArea: [['fill'], ['stroke'], ['cornerRadius'], ['shadow'], ['glow'], ['softEdge'], ['padding'], ['opacity'], ['text']],
  plotArea: [['fill'], ['stroke'], ['cornerRadius'], ['shadow'], ['glow'], ['softEdge'], ['opacity'], ['/', 'style', 'plotAreaLayout']],
  title: [['style'], ['layout'], ['runs']],
  subtitle: [['style'], ['layout'], ['runs']],
  axisTitle: [['style'], ['layout'], ['runs']],
  legend: [['style'], ['entryStyles'], ['layout']],
  legendEntry: [[]],
  axis: [['line'], ['labels', 'style']],
  gridlines: [['style']],
  series: [['style']],
  point: [['style']],
  dataLabels: [['style'], ['layout'], ['shape']],
  dataTable: [['style']],
  trendline: [['style']],
  errorBars: [['style']],
  upDownBars: [['up'], ['down']],
  highLowLines: [['style']],
  dropLines: [['style']],
  seriesLines: [['style']],
  referenceLine: [['style']],
  referenceBand: [['style']],
  annotation: [['style']],
};

/** True when the element has manual formatting the reset would clear. */
export function hasManualFormatting(spec: ChartSpec, selection: ElementSelection): boolean {
  const { spec: s, base } = ensureElement(spec, selection);
  return (RESET_PATHS[selection.element] ?? []).some((rel) => getIn(s, absolute(base, rel)) !== undefined);
}

function absolute(base: Path, rel: string[]): Path {
  return rel[0] === '/' ? rel.slice(1) : [...base, ...rel];
}

/**
 * Returns the spec with the element's manual formatting removed (the same object when there is none). A series
 * reset also clears the formatting of its points; the title keeps its text (rich runs collapse to plain text).
 */
export function resetElementFormatting(spec: ChartSpec, selection: ElementSelection): ChartSpec {
  if (!hasManualFormatting(spec, selection) && selection.element !== 'series') return spec;
  const { spec: ensured, base } = ensureElement(spec, selection);
  let s = ensured;
  for (const rel of RESET_PATHS[selection.element] ?? []) {
    const path = absolute(base, rel);
    if (getIn(s, path) !== undefined) s = setIn(s, path, undefined);
  }
  if (selection.element === 'series') {
    const points = getIn(s, [...base, 'points']);
    if (Array.isArray(points)) points.forEach((_, i) => (s = getIn(s, [...base, 'points', i, 'style']) !== undefined ? setIn(s, [...base, 'points', i, 'style'], undefined) : s));
  }
  return s === ensured && s !== spec ? spec : s;
}
