/**
 * The scene graph: the single, renderer-independent output of the chart engine. SVG, Canvas2D and every exporter
 * consume the same `Scene`. All geometry is in CSS pixels in the chart's coordinate system (origin top-left).
 * Text positions are **alphabetic baselines**; all measurement has already been done by the engine.
 *
 * @packageDocumentation
 */
import type { CellValue, DatumSourceRef } from './data-table.js';

/** Semantic role of a mark (used for styling, hit-testing, exports and tests). */
export type MarkRole =
  | 'root'
  | 'background'
  | 'chart-area'
  | 'plot-area'
  | 'title'
  | 'subtitle'
  | 'legend'
  | 'legend-item'
  | 'legend-swatch'
  | 'legend-label'
  | 'axis'
  | 'axis-line'
  | 'axis-tick'
  | 'axis-label'
  | 'axis-title'
  | 'axis-units-label'
  | 'gridline'
  | 'series'
  | 'series-mark'
  | 'series-line'
  | 'series-area'
  | 'marker'
  | 'band'
  | 'data-label'
  | 'leader-line'
  | 'trendline'
  | 'trendline-label'
  | 'error-bar'
  | 'up-down-bar'
  | 'high-low-line'
  | 'drop-line'
  | 'series-line-connector'
  | 'reference-line'
  | 'reference-band'
  | 'reference-label'
  | 'annotation'
  | 'data-table'
  | 'crosshair'
  | 'brush'
  | 'focus-ring'
  | (string & {});

/** Data behind a mark, for tooltips, cross-filtering and keyboard navigation. */
export interface DatumRef {
  seriesKey: string;
  /** Point index within the series (category index for category charts). */
  index: number;
  /** Values to show/filter by: x, y, series, plus any tooltip fields. */
  values: Record<string, CellValue>;
  /** Source row, when known. */
  sourceRef?: DatumSourceRef;
  /** Row index in the bound table. */
  rowIndex?: number;
  /** Display strings (already formatted with the chart's number formats) for tooltips and exports. */
  display?: { x: string; series: string; value: string };
}

/** Accessibility info of a mark. */
export interface MarkAria {
  label?: string;
  role?: string;
  /** Heading level (1–6) when `role` is `heading` (rendered as `aria-level`). */
  level?: number;
  hidden?: boolean;
  /** Part of the keyboard navigation order. */
  focusable?: boolean;
  /** Sort state of a `columnheader` (rendered as `aria-sort`). */
  sort?: 'ascending' | 'descending' | 'none';
}

/** A colour (CSS string) or a reference to a gradient/pattern def. */
export type ScenePaint = string | { ref: string };

/** Resolved stroke. */
export interface SceneStroke {
  paint: ScenePaint;
  width: number;
  dash?: number[];
  cap?: 'butt' | 'round' | 'square';
  join?: 'miter' | 'round' | 'bevel';
  opacity?: number;
  /**
   * Compound line type (FO-23). The engine expands compound strokes into parallel strokes before it returns a
   * scene, so renderers never see this field.
   */
  compound?: 'double' | 'thickThin' | 'thinThick' | 'triple';
}

/** Resolved font (always measurable). */
export interface SceneFont {
  family: string;
  size: number;
  weight: number;
  style: 'normal' | 'italic';
  tabularNumbers?: boolean;
}

/** 2-D transform applied to a group (translate then rotate around the group origin, then scale). */
export interface SceneTransform {
  translate?: [number, number];
  rotate?: number;
  scale?: number;
  /** Vertical scale factor applied after `scale` (−1 mirrors vertically; text reflections, FO-66). */
  scaleY?: number;
}

/** Common properties of every node. */
export interface MarkBase {
  /** Stable, deterministic id (unique within the scene). */
  id: string;
  role: MarkRole;
  datum?: DatumRef;
  aria?: MarkAria;
  opacity?: number;
  /** Id of a clip-path def. */
  clipPath?: string;
  /** Id of a shadow def. */
  shadow?: string;
}

/** Group of nodes. */
export interface GroupMark extends MarkBase {
  kind: 'group';
  transform?: SceneTransform;
  children: SceneNode[];
}

/** Rectangle. */
export interface RectMark extends MarkBase {
  kind: 'rect';
  x: number;
  y: number;
  width: number;
  height: number;
  rx?: number;
  fill?: ScenePaint;
  stroke?: SceneStroke;
}

/** Arbitrary path (SVG path data with M, L, H, V, C, Q, A, Z commands). */
export interface PathMark extends MarkBase {
  kind: 'path';
  d: string;
  fill?: ScenePaint;
  stroke?: SceneStroke;
  /** Fill rule (default nonzero). */
  fillRule?: 'nonzero' | 'evenodd';
}

/** Straight line segment. */
export interface LineMark extends MarkBase {
  kind: 'line';
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  stroke: SceneStroke;
}

/** Polyline (open) or polygon (when `closed`). */
export interface PolylineMark extends MarkBase {
  kind: 'polyline';
  points: [number, number][];
  closed?: boolean;
  fill?: ScenePaint;
  stroke?: SceneStroke;
}

/** Circle. */
export interface CircleMark extends MarkBase {
  kind: 'circle';
  cx: number;
  cy: number;
  r: number;
  fill?: ScenePaint;
  stroke?: SceneStroke;
}

/** Text. `y` is the alphabetic baseline of the first line. Multi-line text uses `lines` + `lineHeight`. */
export interface TextMark extends MarkBase {
  kind: 'text';
  x: number;
  y: number;
  text: string;
  /** Wrapped lines (when present, rendered instead of `text`). */
  lines?: string[];
  lineHeight?: number;
  font: SceneFont;
  fill: ScenePaint;
  anchor: 'start' | 'middle' | 'end';
  /** Rotation in degrees around (`x`,`y`). */
  rotate?: number;
  /** Measured width of the widest line (px). */
  width: number;
  /** Extra space after every character in px (FO-67; included in `width`). */
  letterSpacing?: number;
  /** Glyph outline (FO-65). */
  stroke?: SceneStroke;
}

/** Raster or SVG image (data URL). */
export interface ImageMark extends MarkBase {
  kind: 'image';
  x: number;
  y: number;
  width: number;
  height: number;
  href: string;
  /** Mirror the image horizontally (`x`), vertically (`y`) or both, within its box (picture-fill tiles). */
  flip?: 'x' | 'y' | 'xy';
  /** Stretch the image to the box, ignoring its aspect ratio (SVG `preserveAspectRatio="none"`). */
  stretch?: boolean;
}

/** Any scene node. */
export type SceneNode = GroupMark | RectMark | PathMark | LineMark | PolylineMark | CircleMark | TextMark | ImageMark;

/** Gradient definition (`units` objectBoundingBox fractions). */
export interface GradientDef {
  kind: 'linearGradient' | 'radialGradient';
  id: string;
  /** Linear: x1,y1 → x2,y2 (fractions). */
  x1?: number;
  y1?: number;
  x2?: number;
  y2?: number;
  /** Radial: centre and radius (fractions). */
  cx?: number;
  cy?: number;
  r?: number;
  stops: { offset: number; color: string; opacity?: number }[];
}

/** Pattern tile definition (user-space tile of `size` px with child marks). */
export interface PatternDef {
  kind: 'pattern';
  id: string;
  size: number;
  background?: string;
  children: SceneNode[];
  /** Tile width / height in px when the tile is not square (default `size`). */
  width?: number;
  height?: number;
  /** User-space origin of the tile grid (default 0, 0); children are in tile-local coordinates. */
  x?: number;
  y?: number;
}

/** Clip-path definition (rectangle). */
export interface ClipPathDef {
  kind: 'clipPath';
  id: string;
  x: number;
  y: number;
  width: number;
  height: number;
}

/** Drop-shadow filter definition. */
export interface ShadowDef {
  kind: 'shadow';
  id: string;
  dx: number;
  dy: number;
  blur: number;
  color: string;
  opacity: number;
  /** Inner shadow: drawn inside the shape, offset by `dx`/`dy` (FO-41). */
  inset?: boolean;
  /** Draw only the shadow, not the mark itself (blurred silhouettes of perspective shadows, FO-42). */
  knockout?: boolean;
}

/** Any def. */
export type SceneDef = GradientDef | PatternDef | ClipPathDef | ShadowDef;

/** Serializable description of a scale, enough to invert pixels → data (zoom, brush, crosshair). */
export interface SceneScaleInfo {
  axis: 'x' | 'y' | 'x2' | 'y2';
  type: 'linear' | 'log' | 'date' | 'category';
  /** Numeric domain, or category keys for category scales. */
  domain: number[] | string[];
  /** Pixel range [start, end]. */
  range: [number, number];
  logBase?: number;
  /** Category scales: band step and offset of the band centre (px). */
  step?: number;
  /** Screen direction of the axis. */
  orientation: 'horizontal' | 'vertical';
  /** Field the axis is bound to (for cross-filtering), when known. */
  field?: string;
}

/** Accessible description: summary text + a data-table view model for screen readers. */
export interface AccessibleDescription {
  title: string;
  summary: string;
  table: { caption: string; columns: string[]; rows: string[][] };
}

/** Engine diagnostic (missing fields, dropped values …). */
export interface ChartDiagnostic {
  level: 'info' | 'warning' | 'error';
  code: string;
  message: string;
}

/** Scene metadata. */
export interface SceneMeta {
  specId: string;
  chartType: string;
  title: string;
  /** Number of leaf marks (drives the auto renderer choice). */
  markCount: number;
  /** Renderer chosen for this scene. */
  renderer: 'svg' | 'canvas';
  plotArea: { x: number; y: number; width: number; height: number };
  scales: SceneScaleInfo[];
  /** Font families used (for export embedding). */
  fonts: string[];
  description: AccessibleDescription;
  diagnostics: ChartDiagnostic[];
}

/** The compiled chart. */
export interface Scene {
  width: number;
  height: number;
  background?: ScenePaint;
  defs: SceneDef[];
  root: GroupMark;
  meta: SceneMeta;
}
