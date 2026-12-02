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
export type FillSpec =
  | string
  | SolidFill
  | LinearGradientFill
  | RadialGradientFill
  | PatternFill
  | NoFill
  | RectangularGradientFill
  | PathGradientFill
  | TextureFill
  | PictureFill;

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
  /** Compound line type (FO-23); `simple` (default) is one line. `width` is the total width of all its lines. */
  compound?: CompoundLineType;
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
  /**
   * Shadow kind (FO-40..43): `outer` drop shadow (default), `inner` shadow inside the shape, or `perspective`: the
   * shape's silhouette cast on the ground behind or in front of it (scaled by `scaleY`, skewed by `skewX`).
   */
  type?: 'outer' | 'inner' | 'perspective';
  /** Name of the Excel preset last applied (`SHADOW_PRESETS` in the chart engine), shown by the editor. */
  preset?: string;
  /** Perspective: vertical scale of the silhouette, −1..1 (negative = cast forward, below the shape's base). */
  scaleY?: number;
  /** Perspective: horizontal skew in degrees, −80..80 (positive leans to the left). */
  skewX?: number;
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

/** Compound line types (FO-23, OOXML `cmpd`). */
export type CompoundLineType = 'simple' | 'double' | 'thickThin' | 'thinThick' | 'triple';

/**
 * Rectangular gradient (FO-04): colour bands that follow the bounding rectangle, from its centre or a corner
 * (offset 0 = `origin`, 1 = the far edges).
 */
export interface RectangularGradientFill {
  type: 'rectangular';
  origin?: 'center' | 'topLeft' | 'topRight' | 'bottomLeft' | 'bottomRight';
  stops: GradientStop[];
}

/** Path gradient (FO-04): colour bands that follow the shape's own outline (offset 0 = centre, 1 = outline). */
export interface PathGradientFill {
  type: 'path';
  stops: GradientStop[];
}

/** The 24 Excel built-in textures (FO-08), generated procedurally by the chart engine (no image files). */
export type TextureName =
  | 'papyrus'
  | 'canvas'
  | 'denim'
  | 'wovenMat'
  | 'waterDroplets'
  | 'paperBag'
  | 'fishFossil'
  | 'sand'
  | 'greenMarble'
  | 'whiteMarble'
  | 'brownMarble'
  | 'granite'
  | 'newsprint'
  | 'recycledPaper'
  | 'parchment'
  | 'stationery'
  | 'blueTissuePaper'
  | 'pinkTissuePaper'
  | 'purpleMesh'
  | 'bouquet'
  | 'cork'
  | 'walnut'
  | 'oak'
  | 'mediumWood';

/** Texture fill (FO-08): a built-in texture tiled across the element. */
export interface TextureFill {
  type: 'texture';
  texture: TextureName;
  /** Tile scale (1 = the texture's natural size). Default 1. */
  scale?: number;
  /** Tile offset in px. */
  offsetX?: number;
  offsetY?: number;
  /** 0 (opaque, default) … 1 (invisible). */
  transparency?: number;
}

/** Tiling of a picture fill (FO-08 "Tile picture as texture"). */
export interface PictureTile {
  /** Offset of the first tile from the alignment point in px. */
  offsetX?: number;
  offsetY?: number;
  /** Scale of the picture in % (default 100). */
  scaleX?: number;
  scaleY?: number;
  /** Where the first tile is anchored in the element's box. Default `topLeft`. */
  align?: 'topLeft' | 'top' | 'topRight' | 'left' | 'center' | 'right' | 'bottomLeft' | 'bottom' | 'bottomRight';
  /** Mirror alternate tiles. Default `none`. */
  mirror?: 'none' | 'horizontal' | 'vertical' | 'both';
}

/**
 * Picture fill (CO-06, FO-08) from an image the user chose. The image lives **in the browser tab only** (product
 * owner, 2026-12-02): on screen and in exports it is a `data:image/png|jpeg|gif|webp` URL in `src` (downscaled by
 * the editor to at most {@link PICTURE_FILL_MAX_CHARS}); saved definitions and share links keep the fill's settings
 * and a tab-local `ref` but never `src`, and the definitions backend refuses a body that carries one. Without `src`
 * (a saved chart opened in another tab) the fill draws as a neutral grey. Other URLs are never fetched. Columns and
 * bars can stretch, stack or stack-and-scale the picture; every other element stretches or tiles it.
 */
export interface PictureFill {
  type: 'picture';
  /** `data:image/…;base64,…` URL; present in the tab only, never in a saved definition. */
  src?: string;
  /** Tab-local id of the picture (a hash of its bytes), used to put `src` back while the tab is open. */
  ref?: string;
  /** Natural size of the (downscaled) picture in px. */
  width: number;
  height: number;
  /** Display name (the original file name). */
  name?: string;
  /**
   * `stretch` (default) fills the box; `stack` repeats the picture at its aspect ratio along a bar; `stackScale`
   * makes each picture `unitsPerPicture` value units long; `tile` repeats it as a texture (see `tile`).
   */
  mode?: 'stretch' | 'stack' | 'stackScale' | 'tile';
  /** `stackScale`: value units per picture (default 1). */
  unitsPerPicture?: number;
  tile?: PictureTile;
  /** 0 (opaque, default) … 1 (invisible). */
  transparency?: number;
}

/** Largest picture-fill data URL (characters) the editor produces: 256 KB (keeps on-screen and export work light). */
export const PICTURE_FILL_MAX_CHARS = 262_144;
