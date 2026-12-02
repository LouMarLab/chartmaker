/**
 * "Don't rely on colour alone" (research D IA-15, WCAG 1.4.1): when `accessibility.distinctPatterns` is on (or the
 * app setting passes `CompileOptions.distinctPatterns`), every series gets a second visual channel next to its
 * colour – a pattern for filled marks (columns, bars, areas, pie slices), a dash for lines and a marker shape for
 * points – assigned by the series' colour index, so legend keys, marks and exports all carry it. The first series
 * stays solid. Explicit user styles always win. Off by default.
 *
 * @packageDocumentation
 */
import { interpolateRgb } from 'd3-interpolate';
import { rgb } from 'd3-color';
import type { ChartSpec, DashSpec, ElementStyle, FillSpec, MarkerShape, PatternName } from '@chartmaker/contracts';

/** Patterns cycled for series 2, 3 … (series 1 stays solid). */
export const DISTINCT_PATTERNS: readonly PatternName[] = ['diagonal', 'dots', 'crosshatch', 'horizontal', 'vertical', 'diagonalReverse', 'grid'];

/** Dashes cycled per series (series 1 solid). */
export const DISTINCT_DASHES: readonly DashSpec[] = ['solid', 'dash', 'dot', 'dashDot', 'longDash', 'longDashDot'];

/** Marker shapes cycled per series. */
export const DISTINCT_MARKERS: readonly MarkerShape[] = ['circle', 'square', 'diamond', 'triangle', 'x', 'plus', 'star', 'triangleDown'];

/** Chart types whose series are drawn as lines (they get dashes; filled types get patterns). */
const LINE_TYPES = new Set(['line', 'scatter', 'radar', 'sCurve', 'slope', 'controlChart', 'shadedGap', 'stock', 'dumbbell', 'lollipop']);

/** Whether distinct patterns apply to a spec. */
export function distinctOn(spec: ChartSpec): boolean {
  return spec.accessibility?.distinctPatterns === true;
}

/**
 * Fill for colour index `index`: index 0 is the plain colour; others are a pattern in the colour over a light (dark
 * theme: dark) tint of it, so the mark still reads as its colour.
 */
export function distinctFill(color: string, index: number, background: string): FillSpec {
  if (index <= 0) return color;
  const c = rgb(color);
  if (Number.isNaN(c.r)) return color;
  const tint = rgb(interpolateRgb(color, background)(0.6)).formatHex();
  return {
    type: 'pattern',
    pattern: DISTINCT_PATTERNS[(index - 1) % DISTINCT_PATTERNS.length] as PatternName,
    foreground: c.formatHex(),
    background: tint,
    size: 8,
    strokeWidth: 2,
  };
}

/** Style defaults that give series `index` (of type `type`) its own pattern, dash and marker shape. */
export function distinctStyle(type: string, index: number, color: string, background: string): ElementStyle {
  const line = LINE_TYPES.has(type);
  const dash = DISTINCT_DASHES[index % DISTINCT_DASHES.length] as DashSpec;
  return {
    ...(line ? {} : { fill: distinctFill(color, index, background) }),
    ...(line && index > 0 ? { stroke: { dash } } : {}),
    marker: { shape: DISTINCT_MARKERS[index % DISTINCT_MARKERS.length] as MarkerShape },
  };
}
