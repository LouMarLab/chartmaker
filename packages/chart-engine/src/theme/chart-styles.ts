/**
 * Chart Styles gallery (R-7.3.22, catalogue CU-24 / EL-102): named style presets in the spirit of Excel's Chart
 * Styles – each sets the chart and plot area, series outline, gridlines, axis lines, data labels, legend position and
 * optionally a colour set in one step. Applying a style replaces exactly those parts (so styles do not stack) and
 * keeps the data, encodings, titles' text, theme and fonts; the inspector shows the gallery for the whole chart.
 *
 * @packageDocumentation
 */
import type { AxisSpec, ChartSpec, ElementStyle, GridlineSpec, LegendPosition } from '@chartmaker/contracts';

/** One Chart Styles preset. */
export interface ChartStylePreset {
  id: string;
  name: string;
  description: string;
  chartArea?: ElementStyle;
  plotArea?: ElementStyle;
  /** Defaults for every series (outline, corners). */
  series?: ElementStyle;
  /** Major gridlines of the value axis (`false` = off). */
  valueGridlines: boolean | GridlineSpec;
  /** Major gridlines of the category axis. */
  categoryGridlines?: boolean | GridlineSpec;
  /** Axis line of both axes (`false` = none). */
  axisLine?: AxisSpec['line'] | false;
  /** Value-axis labels shown. Default true. */
  valueLabels?: boolean;
  /** Data labels shown (on the value). */
  dataLabels?: boolean;
  legend?: LegendPosition;
  /** Text colour for every chart text (dark styles). */
  textColor?: string;
  /** Colour set (palette id) the style brings. */
  palette?: string;
}

/** The gallery, in order. */
export const CHART_STYLES: readonly ChartStylePreset[] = [
  { id: 'style1', name: 'Style 1', description: 'Clean: light value gridlines, legend at the bottom.', valueGridlines: true, legend: 'bottom' },
  { id: 'style2', name: 'Style 2', description: 'Data labels instead of a value axis and gridlines.', valueGridlines: false, valueLabels: false, dataLabels: true, legend: 'bottom' },
  { id: 'style3', name: 'Style 3', description: 'Shaded plot area with white gridlines.', plotArea: { fill: { type: 'solid', color: '#F2F2F2' } }, valueGridlines: { visible: true, style: { color: '#FFFFFF', width: 1.25 } }, legend: 'bottom' },
  { id: 'style4', name: 'Style 4', description: 'White series outlines, bordered chart area.', chartArea: { stroke: { color: '#BFBFBF', width: 1 } }, series: { stroke: { color: '#FFFFFF', width: 1.5 } }, valueGridlines: true, legend: 'right' },
  { id: 'style5', name: 'Style 5', description: 'Strong gridlines and dark axis lines.', valueGridlines: { visible: true, style: { color: '#BFBFBF', width: 1 } }, axisLine: { color: '#595959', width: 1.25 }, legend: 'top' },
  { id: 'style6', name: 'Style 6', description: 'Soft card: tinted, rounded chart area with a shadow; rounded bars.', chartArea: { fill: { type: 'solid', color: '#F7F9FC' }, stroke: { color: '#D6DEEB', width: 1 }, cornerRadius: 10, shadow: { dx: 0, dy: 2, blur: 6, color: '#000000', opacity: 0.15 } }, series: { cornerRadius: 3 }, valueGridlines: { visible: true, style: { color: '#E3E8F0', width: 1 } }, legend: 'bottom' },
  { id: 'style7', name: 'Style 7', description: 'Minimal: no gridlines or axis lines, data labels, legend on top.', valueGridlines: false, axisLine: false, valueLabels: false, dataLabels: true, legend: 'top' },
  { id: 'style8', name: 'Style 8', description: 'Dark background with light text and subtle gridlines.', chartArea: { fill: { type: 'solid', color: '#262626' } }, valueGridlines: { visible: true, style: { color: '#404040', width: 1 } }, textColor: '#F2F2F2', legend: 'bottom' },
  { id: 'style9', name: 'Style 9', description: 'Monochromatic blues with data labels.', valueGridlines: true, dataLabels: true, palette: 'monochromatic1', legend: 'bottom' },
  { id: 'style10', name: 'Style 10', description: 'Colorful accents with white outlines and both gridlines.', series: { stroke: { color: '#FFFFFF', width: 1 } }, valueGridlines: true, categoryGridlines: { visible: true, style: { color: '#F2F2F2', width: 1 } }, palette: 'colorful2', legend: 'bottom' },
];

/** The preset of an id, or undefined. */
export function chartStyle(id: string): ChartStylePreset | undefined {
  return CHART_STYLES.find((s) => s.id === id);
}

function withoutKeys<T extends object>(o: T | undefined, keys: (keyof T)[]): T | undefined {
  if (!o) return o;
  const out = { ...o };
  for (const k of keys) delete out[k];
  return out;
}

/** Applies a Chart Styles preset: replaces the parts every preset sets, keeps everything else. */
export function applyChartStyle(spec: ChartSpec, id: string): ChartSpec {
  const p = chartStyle(id);
  if (!p) return spec;
  const horizontal = spec.type === 'bar';
  const valueAxis: 'x' | 'y' = horizontal ? 'x' : 'y';
  const categoryAxis: 'x' | 'y' = horizontal ? 'y' : 'x';
  const axis = (key: 'x' | 'y'): AxisSpec => {
    const cur = spec.axes?.[key] ?? {};
    const isValue = key === valueAxis;
    const gl = isValue ? p.valueGridlines : (p.categoryGridlines ?? false);
    const next: AxisSpec = { ...cur, gridlines: { ...cur.gridlines, major: gl } };
    if (p.axisLine === false) next.line = { visible: false };
    else if (p.axisLine) next.line = p.axisLine;
    else delete next.line;
    const labels = { ...cur.labels };
    if (isValue) labels.visible = p.valueLabels !== false;
    if (p.textColor) labels.style = { ...labels.style, font: { ...labels.style?.font, color: p.textColor } };
    else if (labels.style?.font?.color) labels.style = { ...labels.style, font: withoutKeys(labels.style.font, ['color']) ?? {} };
    next.labels = labels;
    return next;
  };
  const style = { ...spec.style };
  delete style.chartArea;
  delete style.plotArea;
  delete style.series;
  if (p.chartArea) style.chartArea = p.chartArea;
  if (p.plotArea) style.plotArea = p.plotArea;
  if (p.series) style.series = p.series;
  if (p.palette) style.palette = p.palette;
  if (p.textColor) style.font = { ...style.font, color: p.textColor };
  else if (style.font?.color) style.font = withoutKeys(style.font, ['color']) ?? {};
  style.chartStyle = p.id;
  return {
    ...spec,
    style,
    axes: { ...spec.axes, [valueAxis]: axis(valueAxis), [categoryAxis]: axis(categoryAxis) },
    dataLabels: p.dataLabels ? { ...spec.dataLabels, visible: true } : { ...spec.dataLabels, visible: false },
    legend: { ...spec.legend, ...(p.legend ? { position: p.legend } : {}) },
  };
}
