/**
 * The chart-type plugin API. Every chart family (core and stream-3 additions) is a {@link ChartTypePlugin}
 * registered in a {@link PluginRegistry}. The compiler owns data binding, scales, layout, axes, legend, labels,
 * reference lines, annotations and rendering; a plugin contributes its marks, legend entries, value extents and
 * capabilities (for the gallery's recommender and the inspector).
 *
 * @packageDocumentation
 */
import type {
  AxisId,
  AxisSpec,
  CellValue,
  ChartDiagnostic,
  ChartSpec,
  ChartTheme,
  DatumRef,
  ElementStyle,
  FieldType,
  SceneFont,
  SceneNode,
  ScenePaint,
  SceneStroke,
} from '@chartmaker/contracts';
import type { BoundData, BoundPoint, BoundSeries } from '../data/bind.js';
import type { AxisScale, ScaleInput } from '../scales/axis-scale.js';
import type { WorkTable } from '../data/table.js';
import type { IdFactory } from '../scene/ids.js';
import type { PaintRegistry } from '../scene/style.js';
import type { Box } from '../layout/label-placement.js';

/** A field a chart type needs (for the gallery recommender and the field wells). */
export interface FieldRequirement {
  channel:
    | 'x'
    | 'y'
    | 'y2'
    | 'series'
    | 'size'
    | 'color'
    | 'label'
    | 'open'
    | 'high'
    | 'low'
    | 'close'
    | 'volume'
    | 'start'
    | 'end'
    | 'hierarchy'
    | 'source'
    | 'target'
    | 'facet';
  required: boolean;
  types: FieldType[];
  /** Accepts several fields (e.g. several y measures). */
  multiple?: boolean;
  /** Exact number of measures needed (shaded gap: 2). */
  count?: number;
  description: string;
}

/** Legend swatch description. */
export interface LegendSwatch {
  kind: 'rect' | 'line' | 'marker' | 'lineMarker';
  fill?: ScenePaint;
  stroke?: SceneStroke;
  marker?: { shape: string; size: number; fill?: ScenePaint; stroke?: SceneStroke };
}

/** One legend entry. */
export interface LegendItem {
  /** Entry key (series key, `band:above`, `trend:<series>:<i>` …); used by `legend.order/hidden/labels`. */
  key: string;
  label: string;
  swatch: LegendSwatch;
  /** Series toggled by clicking this entry. */
  seriesKey?: string;
  /** Series currently hidden (entry drawn dimmed). */
  inactive?: boolean;
}

/** A data label requested by a plugin; placed by the compiler with collision avoidance. */
export interface DataLabelRequest {
  series: BoundSeries;
  point: BoundPoint;
  /** Anchor point in px. */
  x: number;
  y: number;
  /** Mark extent (bars) used for inside/outside positions; omitted for points. */
  bar?: Box & { horizontal: boolean; negative: boolean };
  /** Default position for this mark type. */
  defaultPosition: 'center' | 'insideEnd' | 'insideBase' | 'outsideEnd' | 'above' | 'below' | 'left' | 'right';
}

/** Helpers and state available to plugins. */
export interface ChartContext {
  spec: ChartSpec;
  theme: ChartTheme;
  bound: BoundData;
  /** All series (including hidden ones). */
  allSeries: BoundSeries[];
  /** Plot rectangle. */
  plot: Box;
  /** Scales (cartesian plugins). `x` is the category/independent axis even for horizontal bars. */
  scales: { x: AxisScale; y: AxisScale; x2?: AxisScale; y2?: AxisScale };
  /** Compact (sparkline) rendering: plugins should skip decorations such as end labels. */
  compact: boolean;
  /** Direction of the category axis: `horizontal` for column/line charts, `vertical` for bar charts. */
  categoryDirection: 'horizontal' | 'vertical';
  ids: IdFactory;
  paints: PaintRegistry;
  diagnostics: ChartDiagnostic[];
  /** Series colour (palette or override). */
  seriesColor(series: BoundSeries): string;
  /** Merged style for a series or point (theme defaults → chart → series → point override). */
  seriesStyle(series: BoundSeries, point?: BoundPoint): ElementStyle;
  /** Value formatter of the series' value axis (respects display units and number format). */
  formatValue(series: BoundSeries, value: number): string;
  /** Datum reference for a point (for tooltips, cross-filtering and keyboard navigation). */
  datum(series: BoundSeries, point: BoundPoint, extra?: Record<string, CellValue>): DatumRef;
  /** Accessible label for a point, e.g. "Planned, W14 2026: 1,234". */
  pointLabel(series: BoundSeries, point: BoundPoint): string;
  /** Screen position of a point value: returns [px, py] in chart coordinates. */
  position(series: BoundSeries, x: number, value: number): [number, number];
  /** Scale of the series' value axis. */
  valueScale(series: BoundSeries): AxisScale;
  /** Scale of the series' category / x axis. */
  xScale(series: BoundSeries): AxisScale;
  /** Requests a data label (placement handled by the compiler). */
  addLabel(request: DataLabelRequest): void;
  /** Adds a mark drawn above axes and outside the plot clip (e.g. end labels). */
  addOverlay(node: SceneNode): void;
  /** Default font for a role. */
  font(role: 'tick' | 'label' | 'legend' | 'annotation'): SceneFont;
}

/** Value extents contributed by a plugin. */
export interface Extents {
  x?: [number, number];
  y?: [number, number];
  x2?: [number, number];
  y2?: [number, number];
}

/** Context for computing extents (before scales exist). */
export interface ExtentContext {
  spec: ChartSpec;
  bound: BoundData;
}

/** Input of {@link ChartTypePlugin.prepare}: the transformed table before binding. */
export interface PrepareContext {
  spec: ChartSpec;
  table: WorkTable;
  diagnostics: ChartDiagnostic[];
}

/** Input of {@link ChartTypePlugin.buildScale}. */
export interface ScaleContext {
  spec: ChartSpec;
  bound: BoundData;
  /** Value extent collected for this axis (plugin extents, references, error bars), if any. */
  extent?: [number, number];
}

/** Gallery metadata of a chart type (recommender, gallery grouping). */
export interface GalleryInfo {
  /** Gallery group, e.g. `Excel parity`, `Planning`, `Tables`. */
  group: string;
  /** Research D ids this type implements. */
  ids?: string[];
  /** Keywords for search. */
  keywords?: string[];
}

/** A chart type plugin. */
export interface ChartTypePlugin {
  /** Type id used in `ChartSpec.type` and `SeriesSpec.type`. */
  id: string;
  label: string;
  description: string;
  /** `cartesian`: the compiler builds axes/scales; `none`: the plugin gets the plot box only (pie, treemap …). */
  coordinates: 'cartesian' | 'none';
  /** Numeric x is continuous (scatter) instead of categorical (column/line). */
  continuousX?: boolean;
  /** Supports `variant: stacked | stacked100`. */
  stackable?: boolean;
  /** Paint order among combo series (lower first): area 10, column 20, line 30, scatter 40. */
  zOrder?: number;
  /** Category axis direction (bar charts: vertical). */
  categoryDirection?(spec: ChartSpec): 'horizontal' | 'vertical';
  /** Fields needed, for the gallery recommender. */
  fieldRequirements: FieldRequirement[];
  /** Spec features the plugin honours (for the inspector), e.g. `variant`, `options.bar.gapWidth`, `trendlines`. */
  supportedOptions: readonly string[];
  /** Axes needed beyond those implied by series assignments (e.g. shaded-gap bars on `y2`). */
  extraAxes?(spec: ChartSpec): ('x2' | 'y2')[];
  /** Default axis settings merged under the spec's axes (e.g. scatter → linear x). */
  defaultAxes?(spec: ChartSpec): { x?: AxisSpec; y?: AxisSpec; x2?: AxisSpec; y2?: AxisSpec };
  /** Value extents of this plugin's series (default: min/max of y and stack bases per axis). */
  extent?(ctx: ExtentContext, series: BoundSeries[]): Extents;
  /** Legend entries for this plugin's series (default: one per series with a swatch from `legendSwatch`). */
  legendItems?(ctx: ChartContext, series: BoundSeries[]): LegendItem[];
  /** Swatch for a series in the default legend. */
  legendSwatch?(ctx: ChartContext, series: BoundSeries): LegendSwatch;
  /** Builds the marks of this plugin's visible series. */
  buildMarks(ctx: ChartContext, series: BoundSeries[]): SceneNode[];
  /**
   * Pre-binding hook: rewrites the transformed table and spec (e.g. histogram bins, Pareto sort and cumulative %,
   * Gantt defaults). Runs once, for the chart's main type only.
   */
  prepare?(ctx: PrepareContext): { spec: ChartSpec; table: WorkTable };
  /** Custom scale for an axis (e.g. heatmap rows as categories, Gantt date value axis); `undefined` = default. */
  buildScale?(axis: AxisId, input: ScaleInput, ctx: ScaleContext): AxisScale | undefined;
  /** The chart binds without a y measure (tables): no `no-measures` error. */
  measuresOptional?: boolean;
  /** Draws bands on the category axis (date axes are padded by half a unit, like columns). */
  bands?: boolean;
  /** Gallery metadata. */
  gallery?: GalleryInfo;
}

/** Registry of chart type plugins. */
export class PluginRegistry {
  private readonly plugins = new Map<string, ChartTypePlugin>();

  /** Registers (or replaces) a plugin. */
  register(plugin: ChartTypePlugin): this {
    this.plugins.set(plugin.id, plugin);
    return this;
  }

  get(id: string): ChartTypePlugin | undefined {
    return this.plugins.get(id);
  }

  has(id: string): boolean {
    return this.plugins.has(id);
  }

  /** All registered plugins in registration order. */
  list(): ChartTypePlugin[] {
    return [...this.plugins.values()];
  }
}
