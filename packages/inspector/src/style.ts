/**
 * Copy / paste style and format painter (research D CU-31/32, EL-109): copies only formatting (never data
 * bindings, text or series identity) of an element and applies it to another element of the same or a compatible
 * type, returning a new spec.
 *
 * @packageDocumentation
 */
import type { ChartSpec } from '@chartmaker/contracts';
import { ensureElement, getIn, setIn } from './paths.js';
import type { Path } from './paths.js';
import type { ElementSelection, ElementType } from './selection.js';

/** A copied style: formatting values by relative path, tagged with the element type they came from. */
export interface CopiedStyle {
  element: ElementType;
  /** Relative path (joined with `.`) → value. */
  values: Record<string, unknown>;
}

/** Formatting paths (relative to the element base) per element type. */
const STYLE_PATHS: Partial<Record<ElementType, string[][]>> = {
  chartArea: [['fill'], ['stroke'], ['cornerRadius'], ['shadow'], ['glow'], ['padding'], ['opacity']],
  plotArea: [['fill'], ['stroke'], ['cornerRadius'], ['shadow']],
  title: [['style'], ['align']],
  subtitle: [['style'], ['align']],
  axisTitle: [['style']],
  legend: [['style'], ['position'], ['overlay']],
  axis: [['line'], ['labels', 'style'], ['labels', 'rotation'], ['majorTickMark'], ['minorTickMark'], ['numberFormat'], ['displayUnits'], ['gridlines']],
  gridlines: [['style'], ['visible']],
  series: [['style'], ['curve'], ['markers']],
  point: [['style']],
  dataLabels: [['style'], ['position'], ['shape'], ['numberFormat'], ['separator']],
  dataTable: [['style'], ['horizontalBorders'], ['verticalBorders'], ['outline']],
  trendline: [['style']],
  errorBars: [['style'], ['endStyle'], ['capWidth']],
  upDownBars: [['up'], ['down'], ['gapWidth']],
  highLowLines: [['style']],
  dropLines: [['style']],
  seriesLines: [['style']],
  referenceLine: [['style'], ['layer']],
  referenceBand: [['style'], ['layer']],
  annotation: [['style']],
  theme: [['theme'], ['palette'], ['font'], ['series'], ['chartArea'], ['plotArea']],
};

/** Element types whose formatting is interchangeable (a format painter from a series onto a point etc.). */
const COMPAT: Record<string, string> = { series: 'shape', point: 'shape', title: 'text', subtitle: 'text', axisTitle: 'text', highLowLines: 'line', dropLines: 'line', seriesLines: 'line', trendline: 'line', gridlines: 'line' };

/** Copies the formatting of the selected element. */
export function copyStyle(spec: ChartSpec, selection: ElementSelection): CopiedStyle {
  const { spec: s, base } = ensureElement(spec, selection);
  const values: Record<string, unknown> = {};
  for (const rel of STYLE_PATHS[selection.element] ?? []) {
    const v = getIn(s, [...base, ...rel]);
    if (v !== undefined) values[rel.join('.')] = structuredClone(v);
  }
  return { element: selection.element, values };
}

/**
 * Pastes a copied style onto the selected element. Values are applied when the element types match or are
 * compatible (series ↔ point, titles, line-like elements); for other targets only the shared `style` is applied.
 */
export function pasteStyle(spec: ChartSpec, selection: ElementSelection, style: CopiedStyle): ChartSpec {
  const { spec: s0, base } = ensureElement(spec, selection);
  let s = s0;
  const same = style.element === selection.element || (COMPAT[style.element] !== undefined && COMPAT[style.element] === COMPAT[selection.element]);
  const allowed = new Set((STYLE_PATHS[selection.element] ?? []).map((p) => p.join('.')));
  for (const [rel, v] of Object.entries(style.values)) {
    if (!same && rel !== 'style') continue;
    if (!allowed.has(rel) && !(same && rel === 'style')) continue;
    const path: Path = [...base, ...rel.split('.')];
    // Lines carry their stroke at `style` for gridlines/lines but `style.stroke` for trendlines: map by shape.
    s = setIn(s, path, structuredClone(adapt(style.element, selection.element, rel, v)));
  }
  return s;
}

function adapt(from: ElementType, to: ElementType, rel: string, v: unknown): unknown {
  if (rel !== 'style' || typeof v !== 'object' || v === null) return v;
  const strokeOnly = (e: ElementType): boolean => e === 'gridlines' || e === 'highLowLines' || e === 'dropLines' || e === 'seriesLines';
  if (strokeOnly(to) && !strokeOnly(from)) return (v as { stroke?: unknown }).stroke ?? {};
  if (!strokeOnly(to) && strokeOnly(from)) return { stroke: v };
  return v;
}
