/**
 * Style vocabulary shared by every chart element. The same `ElementStyle` can be set at chart, element, series
 * and point level; more specific levels override less specific ones property by property.
 *
 * @packageDocumentation
 */

/** A colour stop in a gradient. `offset` in 0..1. */
export interface GradientStop {
  offset: number;
  color: string;
  opacity?: number;
}

/** Solid colour fill. */
export interface SolidFill {
  type: 'solid';
  color: string;
  opacity?: number;
}

/** Linear gradient; `angle` in degrees (0 = left→right, 90 = top→bottom). */
export interface LinearGradientFill {
  type: 'linear';
  angle?: number;
  stops: GradientStop[];
}

/** Radial gradient centred at (`cx`,`cy`) with radius `r`, all relative to the bounding box (0..1). */
export interface RadialGradientFill {
  type: 'radial';
  cx?: number;
  cy?: number;
  r?: number;
  stops: GradientStop[];
}

/** Built-in pattern names (also the accessibility/print texture channel). */
export type PatternName =
  | 'diagonal'
  | 'diagonalReverse'
  | 'crosshatch'
  | 'horizontal'
  | 'vertical'
  | 'grid'
  | 'dots';

/** Pattern fill with foreground/background colours and tile size in px. */
export interface PatternFill {
  type: 'pattern';
  pattern: PatternName;
  foreground: string;
  background?: string;
  size?: number;
  strokeWidth?: number;
}

/** No fill. */
export interface NoFill {
  type: 'none';
}

/** Any fill. A bare string is shorthand for a solid CSS colour. */
export type FillSpec = string | SolidFill | LinearGradientFill | RadialGradientFill | PatternFill | NoFill;

/** Named dash presets (Excel names) or an explicit dash array in px. */
export type DashSpec = 'solid' | 'dot' | 'dash' | 'dashDot' | 'longDash' | 'longDashDot' | number[];

/** Stroke (outline / line) style. */
export interface StrokeSpec {
  color?: string;
  width?: number;
  dash?: DashSpec;
  cap?: 'butt' | 'round' | 'square';
  join?: 'miter' | 'round' | 'bevel';
  opacity?: number;
  /** `false` hides the stroke. */
  visible?: boolean;
}

/** Marker shapes. `auto` cycles by series index (Excel behaviour). */
export type MarkerShape =
  | 'none'
  | 'auto'
  | 'circle'
  | 'square'
  | 'diamond'
  | 'triangle'
  | 'triangleDown'
  | 'x'
  | 'plus'
  | 'star'
  | 'dash';

/** Point marker style. */
export interface MarkerSpec {
  shape?: MarkerShape;
  /** Marker size in px (diameter). */
  size?: number;
  fill?: FillSpec;
  stroke?: StrokeSpec;
}

/** Font style. Family must be a bundled family (`Inter`) or a fallback measured with Inter metrics. */
export interface FontSpec {
  family?: string;
  size?: number;
  weight?: number | 'normal' | 'bold';
  color?: string;
  style?: 'normal' | 'italic';
  /** Use tabular (fixed-width) figures. */
  tabularNumbers?: boolean;
}

/** Drop shadow. */
export interface ShadowSpec {
  color?: string;
  dx?: number;
  dy?: number;
  blur?: number;
  opacity?: number;
}

/** Padding/margin: a single number or per side. */
export type SpacingSpec = number | { top?: number; right?: number; bottom?: number; left?: number };

/** The universal per-element style. Every property is optional; unset falls back to the next level up. */
export interface ElementStyle {
  fill?: FillSpec;
  stroke?: StrokeSpec;
  marker?: MarkerSpec;
  font?: FontSpec;
  /** Overall opacity 0..1. */
  opacity?: number;
  /** Corner radius in px (rects, label boxes, data-ends of bars). */
  cornerRadius?: number;
  shadow?: ShadowSpec;
  padding?: SpacingSpec;
  margin?: SpacingSpec;
  /** `false` hides the element. */
  visible?: boolean;
}
