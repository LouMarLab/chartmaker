/**
 * @chartmaker/chart-engine — a from-scratch, framework-agnostic chart engine.
 *
 * `ChartSpec + DataTable → compileChart → Scene → renderSvgString | renderToCanvas | exporters`, with an
 * interaction controller emitting framework-agnostic events. See docs/CHART_ENGINE.md.
 *
 * @packageDocumentation
 */
import type { ChartSpec, ChartTheme, DataTable } from '@chartmaker/contracts';
import { compileChart, setDefaultRegistry, setFacetCompiler } from './compile/compile.js';
import { compileFacets } from './families/facet.js';
import type { CompileOptions } from './compile/compile.js';
import { coreRegistry } from './registry.js';
import { renderSvgString } from './render/svg.js';
import { presets as corePresets } from './presets.js';
import { workbookPresets } from './families/presets.js';

setDefaultRegistry(coreRegistry);
setFacetCompiler(compileFacets);

export { compileChart, setDefaultRegistry, setFacetCompiler, datumOf, defaultExtent } from './compile/compile.js';
export type { CompileOptions, CompileResult, FacetCompiler } from './compile/compile.js';
export { coreRegistry, createCoreRegistry } from './registry.js';
export { PluginRegistry } from './plugins/types.js';
export type {
  ChartContext,
  ChartTypePlugin,
  DataLabelRequest,
  ExtentContext,
  Extents,
  FieldRequirement,
  LegendItem,
  LegendSwatch,
  PrepareContext,
  ScaleContext,
  GalleryInfo,
} from './plugins/types.js';
export { columnPlugin, barPlugin, barSlot, barDefaults, roundedBarPath } from './plugins/column.js';
export { linePlugin, areaPlugin, scatterPlugin } from './plugins/line-area-scatter.js';
export { shadedGapPlugin, gapValues, pickPair } from './plugins/shaded-gap.js';
export { lineSwatch, markerStyle, pointMarks, seriesCurve, seriesFill, seriesPixels, seriesStroke } from './plugins/shared.js';

export { WorkTable, findField, isMissing, toNumber, toDateMs, cellKey, compareCells, mergeSourceRefs, MAX_MERGED_REFS } from './data/table.js';
export { bindData, decideXKind } from './data/bind.js';
export type { BoundData, BoundPoint, BoundSeries, BoundCategory, XKind } from './data/bind.js';
export { resolveFields, suggestFields, applyRemap, collectFieldUses, nameSimilarity } from './data/resolve.js';
export type { FieldResolution, FieldSuggestion, MissingField, FieldUse } from './data/resolve.js';

export { applyTransforms, applyTransform, aggregate, groupRows } from './transforms/apply.js';
export { stackMatrix, cumulativeSum, rollingWindow, binValues, lttb } from './transforms/core.js';
export type { StackedValue, Bins } from './transforms/core.js';

export * from './stats/regression.js';
export * from './scales/nice.js';
export * from './scales/axis-scale.js';
export * from './format/dates.js';
export { createFormatter, createTextFormatter, bestFraction, formatGeneral, autoNumberFormat, isDateFormat, DISPLAY_UNITS } from './format/number-format.js';
export type { Formatter } from './format/number-format.js';

export {
  measureText,
  measureBlock,
  wrapText,
  truncateText,
  verticalMetrics,
  baselineOffset,
  rotatedSize,
  BUNDLED_FONT_FAMILY,
  DEFAULT_FONT_STACK,
  LINE_HEIGHT,
  defaultTextMeasurer,
} from './text/measure.js';
export type { TextMeasurer, VerticalMetrics, TextBlock } from './text/measure.js';
export {
  resolveTextStyle,
  resolveTextEffects,
  styledBlock,
  richBlock,
  blockFromLines,
  styledTextNode,
  centredBlockNode,
  styledWidth,
  segmentsOf,
  directionRotation,
  fontHasEffects,
  styleHasTextOptions,
  wavePath,
  SHIFTED_SIZE,
  SMALL_CAPS_SIZE,
} from './text/styled.js';
export type { TextStyle, TextEffects, StyledBlock, StyledLine, StyledSegment, StyledRun, StyledPlacement } from './text/styled.js';
export { resolveTokens, resolveSpecTokens, hasTokens, specHasTokens, weekRangeLabel, TITLE_TOKENS } from './text/tokens.js';
export type { TextTokens } from './text/tokens.js';
export { builtinTokens, linkedSourceFormat } from './compile/compile.js';
export { elementBounds } from './interaction/bounds.js';
export { layoutTickLabels } from './layout/tick-labels.js';
export type { TickLabelLayout, TickLabelOptions } from './layout/tick-labels.js';
export { placeLabels, boxesOverlap } from './layout/label-placement.js';
export type { Box, LabelRequest, PlacedLabel, Candidate } from './layout/label-placement.js';

export { shadedGapBands, curveVertices, mergeVertices, bandPolygons, polygonArea } from './geometry/shaded-gap.js';
export type { BandPolygon, ShadedGapGeometry, BandCurve } from './geometry/shaded-gap.js';
export { linePath, areaPath, polygonPath, symbolPath, curveFactory, markerShape } from './geometry/curves.js';
export { parsePath, flattenPath, pathBounds, arcToCubics } from './geometry/path.js';
export { arrowHeadPath, arrowMarks } from './geometry/arrows.js';
export type { PathCommand } from './geometry/path.js';

export { createThemePair, getTheme, registerTheme, resolvePalette, darkStep, lightTheme, darkTheme, PALETTES } from './theme/themes.js';
export type { ThemeOptions, PaletteDef } from './theme/themes.js';
export { CHART_STYLES, applyChartStyle, chartStyle } from './theme/chart-styles.js';
export type { ChartStylePreset } from './theme/chart-styles.js';
export { mergeStyles, PaintRegistry, dashArray, withAlpha } from './scene/style.js';
export { IdFactory, escapeIdPart } from './scene/ids.js';
export { EXCEL_PATTERNS, excelPatternTile, isExcelPattern, patternCoverage } from './scene/patterns.js';
export { textMark, markerMark, countMarks } from './scene/marks.js';
export { cullScene, leafCount } from './scene/cull.js';

export { renderSvgString, renderOverlaySvgString, renderNode, escapeXml, imageFlip } from './render/svg.js';
export type { SvgOptions } from './render/svg.js';
export { renderToCanvas, chooseRenderer, sceneImageHrefs } from './render/canvas.js';
export type { Canvas2DLike, CanvasOptions } from './render/canvas.js';
export { canvasPatternFactory, decodeDataUrl, decodeSceneImages } from './render/canvas-patterns.js';
export type { PatternContext, TileSurfaceFactory } from './render/canvas-patterns.js';
export { TEXTURE_LABELS, TEXTURE_NAMES, textureTile } from './scene/textures.js';
export type { TextureTile } from './scene/textures.js';
export { GRADIENT_BANDS, PRESET_GRADIENTS, colorAt, presetGradient, tintShade } from './scene/gradients.js';
export type { PresetGradientVariant } from './scene/gradients.js';
export { SHADOW_PRESETS, perspectiveMap, shadowPreset } from './scene/shadows.js';
export type { PerspectiveShadow, ShadowPreset } from './scene/shadows.js';
export { deferredPattern, isEmbeddedPicture, texturePattern } from './scene/fills.js';
export type { BarPlacement, DeferredFill, FillBox } from './scene/fills.js';
export { finishNodes, markBox } from './scene/finish.js';
export { compoundBands, mapPath, offsetPolyline, outlinePath, signedArea } from './geometry/offset.js';
export type { CompoundKind } from './geometry/offset.js';
export { DISTINCT_DASHES, DISTINCT_MARKERS, DISTINCT_PATTERNS, distinctFill, distinctOn, distinctStyle } from './features/distinct.js';
export { buildHitIndex } from './interaction/hit-test.js';
export type { HitIndex, HitMark } from './interaction/hit-test.js';
export { InteractionController } from './interaction/controller.js';
export type { InteractionEvent, InteractionOptions, InteractionState, TooltipModel } from './interaction/controller.js';
export { interpolateScene } from './interaction/transition.js';

export { mountChart } from './dom/mount.js';
export type { ChartView, MountOptions } from './dom/mount.js';
export { describeChart } from './a11y/describe.js';
export { accessibleMarkList, markListHtml } from './a11y/mark-list.js';
export type { AccessibleMarkGroup, AccessibleMarkItem, AccessibleMarkList } from './a11y/mark-list.js';
export { plannedVsActualShadedGap } from './presets.js';
export type { PlannedVsActualOptions } from './presets.js';
export * from './families/index.js';
export * from './families/three-d.js';
export * as projection3d from './geometry/projection3d.js';
export type { Camera3D, Solid, SolidFace, Vec3, View3D } from './geometry/projection3d.js';

/** Every chart preset: the core shaded-gap preset plus the workbook / gallery presets (see `presetIndex`). */
export const presets = { ...corePresets, ...workbookPresets };

/** Options of {@link renderToSvgString}. */
export interface RenderToSvgOptions extends Omit<CompileOptions, 'theme'> {
  theme?: ChartTheme | 'light' | 'dark';
  /** Prepend an XML declaration. */
  xmlDeclaration?: boolean;
  /** CSS for a `<style>` element (e.g. embedded `@font-face`). */
  css?: string;
}

/**
 * Convenience for exporters and visual tests: compiles `spec` against `data` and returns SVG markup.
 */
export function renderToSvgString(spec: ChartSpec, data: DataTable, options: RenderToSvgOptions): string {
  const { scene } = compileChart(spec, data, options);
  return renderSvgString(scene, {
    ...(options.xmlDeclaration ? { xmlDeclaration: true } : {}),
    ...(options.css ? { css: options.css } : {}),
  });
}
