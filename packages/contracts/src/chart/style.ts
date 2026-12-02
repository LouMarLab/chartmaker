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

/** Simple built-in pattern names (also the accessibility/print texture channel). */
export type SimplePatternName =
  | 'diagonal'
  | 'diagonalReverse'
  | 'crosshatch'
  | 'horizontal'
  | 'vertical'
  | 'grid'
  | 'dots';

/** Excel / OOXML preset patterns (`prstPattern`, research D FO-09), drawn as 8 × 8 bitmap tiles. */
export type ExcelPatternName =
  | 'pct5'
  | 'pct10'
  | 'pct20'
  | 'pct25'
  | 'pct30'
  | 'pct40'
  | 'pct50'
  | 'pct60'
  | 'pct70'
  | 'pct75'
  | 'pct80'
  | 'pct90'
  | 'horz'
  | 'vert'
  | 'ltHorz'
  | 'ltVert'
  | 'dkHorz'
  | 'dkVert'
  | 'narHorz'
  | 'narVert'
  | 'dashHorz'
  | 'dashVert'
  | 'cross'
  | 'dnDiag'
  | 'upDiag'
  | 'ltDnDiag'
  | 'ltUpDiag'
  | 'dkDnDiag'
  | 'dkUpDiag'
  | 'wdDnDiag'
  | 'wdUpDiag'
  | 'dashDnDiag'
  | 'dashUpDiag'
  | 'diagCross'
  | 'smCheck'
  | 'lgCheck'
  | 'smGrid'
  | 'lgGrid'
  | 'dotGrid'
  | 'smConfetti'
  | 'lgConfetti'
  | 'horzBrick'
  | 'diagBrick'
  | 'solidDmnd'
  | 'openDmnd'
  | 'dotDmnd'
  | 'plaid'
  | 'sphere'
  | 'weave'
  | 'divot'
  | 'shingle'
  | 'wave'
  | 'trellis'
  | 'zigZag';

/** Any pattern name. */
export type PatternName = SimplePatternName | ExcelPatternName;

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
  /** Arrow head at the start / end of open lines (FO-27/28). */
  startArrow?: ArrowSpec;
  endArrow?: ArrowSpec;
}

/** Line arrow head (FO-27/28). Sizes are multiples of the line width: small 2, medium 3, large 5. */
export interface ArrowSpec {
  type: 'none' | 'arrow' | 'open' | 'stealth' | 'diamond' | 'oval';
  width?: 'sm' | 'med' | 'lg';
  length?: 'sm' | 'med' | 'lg';
}

/** Glow (FO-44), approximated by a centred blurred shadow in the glow colour. */
export interface GlowSpec {
  color?: string;
  /** Glow size in px. */
  size?: number;
  opacity?: number;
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
  /** Underline style (FO-63, Excel names). Unset = none. */
  underline?: UnderlineStyle;
  /** Underline colour (default: the text colour). */
  underlineColor?: string;
  /** Strikethrough (FO-64). */
  strike?: 'none' | 'single' | 'double';
  /**
   * Superscript / subscript offset in % of the font size (FO-64): positive raises (Excel superscript 30 %),
   * negative lowers (Excel subscript −25 %). The text is drawn at 2/3 of its size while shifted.
   */
  baselineShift?: number;
  /** Small caps / all caps (FO-64). */
  caps?: 'none' | 'small' | 'all';
  /** Character spacing in px (FO-67): positive = expanded, negative = condensed. */
  letterSpacing?: number;
  /**
   * Kerning for fonts of at least this size in px (FO-67). Stored for parity; every renderer keeps kerning off so
   * measured widths equal drawn widths (research E §7), see ASSUMPTIONS A-134.
   */
  kerningMin?: number;
}

/** Underline styles (FO-63, Excel / OOXML `u` values). */
export type UnderlineStyle =
  | 'none'
  | 'single'
  | 'words'
  | 'double'
  | 'heavy'
  | 'dotted'
  | 'dottedHeavy'
  | 'dash'
  | 'dashHeavy'
  | 'dashLong'
  | 'dashLongHeavy'
  | 'dotDash'
  | 'dotDashHeavy'
  | 'dotDotDash'
  | 'dotDotDashHeavy'
  | 'wavy'
  | 'wavyHeavy'
  | 'wavyDouble';

/** Text reflection (FO-66): a mirrored, fading copy below the text. */
export interface ReflectionSpec {
  /** Opacity of the reflection at the baseline (default 0.5). */
  opacity?: number;
  /** Gap between the text and its reflection in px (default 0). */
  distance?: number;
}

/**
 * Excel "Text Options" of an element (FO-65…FO-69, EL-79): text fill and outline, text effects, and the text box
 * (vertical alignment, direction, custom angle, wrap, internal margins). Every property is optional; unset keeps
 * the element's default rendering.
 */
export interface TextOptionsSpec {
  /** Text fill (solid or gradient; patterns draw in their foreground colour). Overrides the font colour. */
  fill?: FillSpec;
  /** Text outline (FO-65). */
  outline?: StrokeSpec;
  /** Text shadow (FO-66). */
  shadow?: ShadowSpec;
  /** Text glow (FO-66, centred blurred shadow approximation). */
  glow?: GlowSpec;
  /** Soft edges of the glyphs in px (FO-66 approximation). */
  softEdge?: number;
  /** Reflection (FO-66). */
  reflection?: ReflectionSpec;
  /** Vertical alignment of the text inside a manually sized box (FO-68). */
  verticalAlign?: 'top' | 'middle' | 'bottom' | 'topCentered' | 'middleCentered' | 'bottomCentered';
  /** Text direction (FO-69). */
  direction?: 'horizontal' | 'rotate90' | 'rotate270' | 'stacked';
  /** Custom angle in degrees (−90…90, Excel "Custom angle"); ignored when `direction` is not horizontal. */
  angle?: number;
  /** Wrap text in the shape (data labels: at the box width or 20 % of the chart width). */
  wrap?: boolean;
  /** Internal margins of the text box in px (Excel left/right/top/bottom margins). Replaces `padding`. */
  margins?: SpacingSpec;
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
  /** Glow (FO-44, approximation). */
  glow?: GlowSpec;
  /** Soft edges in px (FO-45, approximation: a feathered edge in the element's own colour). */
  softEdge?: number;
  padding?: SpacingSpec;
  margin?: SpacingSpec;
  /** `false` hides the element. */
  visible?: boolean;
  /** Text options: text fill/outline, text effects and the text box (FO-65…69, EL-79). */
  text?: TextOptionsSpec;
}
