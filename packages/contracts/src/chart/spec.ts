/**
 * `ChartSpec` – the declarative, versioned, JSON-serialisable chart definition. Specs bind to **semantic field
 * names** (`team`, `isoWeek`, `planned`, `actual` …), never to column positions, so a saved chart re-binds to a
 * new upload. Everything is optional except `specVersion`, `id`, `type` and `encodings`.
 *
 * @packageDocumentation
 */
import type { CellValue } from './data-table.js';
import type { ElementStyle, FontSpec, StrokeSpec } from './style.js';
import type {
  BoxWhiskerOptions,
  BubbleOptions,
  BulletOptions,
  CapacityDemandOptions,
  ContourOptions,
  ControlChartOptions,
  DumbbellOptions,
  FacetOptions,
  FunnelOptions,
  GanttOptions,
  GapColumnsOptions,
  HeatmapOptions,
  HistogramOptions,
  KpiOptions,
  LollipopOptions,
  MarimekkoOptions,
  ParetoOptions,
  PieOptions,
  PivotOptions,
  RadarOptions,
  SCurveOptions,
  SankeyOptions,
  SlopeOptions,
  SparklineOptions,
  StockOptions,
  SunburstOptions,
  TableOptions,
  TreemapOptions,
  VarianceOptions,
  WaterfallOptions,
} from './families.js';
import type { ThreeDChartType, ThreeDOptions } from './three-d.js';

/** Current spec version. Bump together with a migration step in `migrateChartSpec`. */
export const CHART_SPEC_VERSION = 1 as const;

/** Chart types implemented by the core engine. Plugins may register more ids (any string). */
export type CoreChartType = 'column' | 'bar' | 'line' | 'area' | 'scatter' | 'shadedGap';

/** Chart types added by the family plugins (stream 3). */
export type FamilyChartType =
  | 'pie'
  | 'doughnut'
  | 'pieOfPie'
  | 'barOfPie'
  | 'bubble'
  | 'radar'
  | 'heatmap'
  | 'severityHeatmap'
  | 'calendarHeatmap'
  | 'contour'
  | 'stock'
  | 'histogram'
  | 'pareto'
  | 'boxWhisker'
  | 'waterfall'
  | 'funnel'
  | 'treemap'
  | 'sunburst'
  | 'sCurve'
  | 'variance'
  | 'dumbbell'
  | 'lollipop'
  | 'bullet'
  | 'capacityDemand'
  | 'gantt'
  | 'sankey'
  | 'marimekko'
  | 'slope'
  | 'controlChart'
  | 'sparkline'
  | 'kpi'
  | 'table'
  | 'pivot'
  | 'gapColumns';

/** Chart type id: a core type, a family type or any registered plugin id. */
export type ChartTypeId = CoreChartType | FamilyChartType | ThreeDChartType | (string & {});

/** Grouping variant (Excel "clustered / stacked / 100 % stacked"). */
export type ChartVariant = 'standard' | 'clustered' | 'stacked' | 'stacked100';

/** A reference to a field: its semantic name (preferred) or its column name. */
export type FieldRef = string;

/** Aggregation used when several rows fall on the same (series, x). */
export type AggregateOp = 'sum' | 'mean' | 'min' | 'max' | 'count' | 'first' | 'last' | 'median';

/** Visual channels bound to fields. */
export interface Encodings {
  /** Independent (category / date / numeric) field. */
  x?: FieldRef;
  /** One measure, or several measures (wide format → one series per measure). */
  y?: FieldRef | FieldRef[];
  /** Measures plotted on the secondary value axis. */
  y2?: FieldRef | FieldRef[];
  /** Splits rows into series (long format). */
  series?: FieldRef;
  size?: FieldRef;
  color?: FieldRef;
  /** Small-multiple facet field (rendered by the trellis plugin). */
  facet?: FieldRef;
  /** Field shown in data labels when `dataLabels.contents` includes `field`. */
  label?: FieldRef;
  /** Extra fields shown in tooltips. */
  tooltip?: FieldRef[];
  open?: FieldRef;
  high?: FieldRef;
  low?: FieldRef;
  close?: FieldRef;
  volume?: FieldRef;
  start?: FieldRef;
  end?: FieldRef;
  /** Hierarchy levels, outermost first (treemap, sunburst, Sankey paths). */
  hierarchy?: FieldRef[];
  /** Sankey link source / target nodes. */
  source?: FieldRef;
  target?: FieldRef;
  /** Outer level of multi-level category labels (EL-28): categories are grouped by this field. */
  xGroup?: FieldRef;
  /** How duplicate (series, x) rows are combined. Default `sum`. */
  aggregate?: AggregateOp;
}

/** Axis identifiers: primary/secondary horizontal (`x`, `x2`) and vertical (`y`, `y2`) in a vertical chart. */
export type AxisId = 'x' | 'y' | 'x2' | 'y2';

/** A value on an axis: number, category value, ISO date (`2026-04-06`) or ISO week key (`2026-W14`). */
export type AxisValue = number | string;

/** Axis scale type. `auto` lets the chart type decide (category for columns, linear for scatter …). */
export type AxisType = 'auto' | 'linear' | 'log' | 'date' | 'category' | 'band';

/** Base unit of a date axis. */
export type DateBaseUnit = 'day' | 'week' | 'month' | 'quarter' | 'year';

/** Excel display units. */
export type DisplayUnits =
  | 'none'
  | 'hundreds'
  | 'thousands'
  | 'tenThousands'
  | 'hundredThousands'
  | 'millions'
  | 'tenMillions'
  | 'hundredMillions'
  | 'billions'
  | 'trillions';

/** Tick mark placement. */
export type TickMarkType = 'none' | 'inside' | 'outside' | 'cross';

/** A text element (chart title, axis title …). A bare string is shorthand for `{ text }`. */
export interface TitleSpec {
  text: string;
  visible?: boolean;
  style?: ElementStyle;
  /** Horizontal alignment of the chart title. */
  align?: 'start' | 'center' | 'end';
  /** Overlay the title on the plot (does not reserve space). */
  overlay?: boolean;
  /**
   * Rich-text runs (EL-03): when present they replace `text` for drawing; each run has its own font (bold, italic,
   * colour, size, decorations). `text` should hold the plain concatenation (accessible name, older readers).
   */
  runs?: TextRunSpec[];
  /**
   * Manual position and size (EL-05, FO-75). A manually positioned title no longer reserves space: the plot
   * area and the other elements reflow into the freed space.
   */
  layout?: ManualLayoutSpec;
}

/**
 * One run of rich text (EL-03). `text` may contain tokens such as `{measure}`, resolved at render time like the
 * plain title text.
 */
export interface TextRunSpec {
  text: string;
  font?: FontSpec;
}

/**
 * Manual layout of an element (Excel "manual layout", EL-05, EL-106, FO-75): position and size as fractions
 * (0…1) of the chart area, measured from its top-left corner. Unset values keep the automatic layout.
 * Data labels use `x`/`y` as offsets from their automatic position (fractions of the chart size, like OOXML).
 * `lockAspect` is an editing aid: the inspector and the resize handles keep `w : h` when one of them changes.
 */
export interface ManualLayoutSpec {
  x?: number;
  y?: number;
  w?: number;
  h?: number;
  lockAspect?: boolean;
}

/** Gridline style. */
export interface GridlineSpec {
  visible?: boolean;
  style?: StrokeSpec;
}

/** How tick labels resolve collisions. */
export type LabelOverlapMode = 'auto' | 'rotate' | 'stagger' | 'wrap' | 'hide' | 'none';

/** Tick label options. */
export interface AxisLabelSpec {
  visible?: boolean;
  /** Rotation in degrees (−90..90) or `auto` (rotate only when labels collide). */
  rotation?: number | 'auto';
  /** Show every n-th label, or `auto`. */
  interval?: number | 'auto';
  overlap?: LabelOverlapMode;
  /**
   * Excel "label position": `nextTo` the axis line (labels follow the line when the other axis crosses inside the
   * plot), `high` (the far end of the crossing axis: top / right), `low` (bottom / left) or `none`. Unset keeps the
   * labels at the plot edge, except that a value axis moved by a category crossing keeps them next to its line.
   */
  position?: 'nextTo' | 'high' | 'low' | 'none';
  /** Distance from the axis in px. */
  offset?: number;
  style?: ElementStyle;
}

/** One axis. */
export interface AxisSpec {
  visible?: boolean;
  type?: AxisType;
  /** Log base (default 10). */
  logBase?: number;
  /** Date axis base unit (default: inferred). */
  baseUnit?: DateBaseUnit;
  /** Reverse the order (Excel "categories / values in reverse order"). */
  reverse?: boolean;
  /** Fixed minimum (`null`/absent = auto). Dates as ISO strings or epoch ms. */
  min?: AxisValue | null;
  max?: AxisValue | null;
  /** Major unit (value units; for date axes in base units). */
  majorUnit?: number;
  minorUnit?: number;
  /**
   * Where the perpendicular axis crosses this one: on a value axis a value (`min` / `max` = Excel "maximum axis
   * value"); on a category axis a 1-based category number (Excel "at category number n") or `max` (Excel "at maximum
   * category").
   */
  crossesAt?: 'auto' | 'min' | 'max' | AxisValue;
  displayUnits?: DisplayUnits;
  /** Show the display-units label ("Thousands"). Default true when display units are set. */
  showDisplayUnitsLabel?: boolean;
  displayUnitsLabel?: string;
  /** Excel-style number or date format, e.g. `#,##0`, `0.0%`, `d mmm`; or `d3:` + a d3-format specifier. */
  numberFormat?: string;
  title?: TitleSpec | string;
  labels?: AxisLabelSpec;
  majorTickMark?: TickMarkType;
  minorTickMark?: TickMarkType;
  gridlines?: { major?: boolean | GridlineSpec; minor?: boolean | GridlineSpec };
  /** Axis line style. */
  line?: StrokeSpec;
  /** Category axis: data points between tick marks (default) or on tick marks. */
  categoryPosition?: 'between' | 'onTicks';
  /** Category axis: draw a major tick mark (and major gridline) every n categories (Excel "interval between tick marks"). */
  tickMarkInterval?: number;
  /**
   * Excel "Linked to source" (EL-40): the tick labels use the format hint of the field plotted on the axis
   * (`DataField.format`); `numberFormat` is ignored while linked. Unset/false = `numberFormat` (or automatic).
   */
  numberFormatLinked?: boolean;
}

/** Legend placement. Inside positions overlay the plot area. */
export type LegendPosition =
  | 'top'
  | 'bottom'
  | 'left'
  | 'right'
  | 'topLeft'
  | 'topRight'
  | 'bottomLeft'
  | 'bottomRight'
  | 'insideTopLeft'
  | 'insideTopRight'
  | 'insideBottomLeft'
  | 'insideBottomRight'
  | 'custom';

/** Legend. */
export interface LegendSpec {
  visible?: boolean;
  position?: LegendPosition;
  /** Custom position (fractions 0..1 of the chart area) when `position` is `custom`. */
  x?: number;
  y?: number;
  /** Draw over the plot area instead of reserving space. */
  overlay?: boolean;
  /** Entry keys in display order (unlisted entries follow in natural order). */
  order?: string[];
  /** Entry keys to hide (Excel "delete legend entry"). */
  hidden?: string[];
  /** Label overrides by entry key. */
  labels?: Record<string, string>;
  reverse?: boolean;
  title?: string;
  style?: ElementStyle;
  /**
   * Per-entry text formatting by entry key (EL-14): font (incl. decorations) and text options of one legend
   * entry's label, merged over `style`.
   */
  entryStyles?: Record<string, ElementStyle>;
  /**
   * Manual position and size (EL-05, FO-75): `x`/`y` place the legend's top-left corner, `w` limits the width the
   * entries flow in, `h` the height (entries that do not fit end in "+N more"). A manually placed legend does not
   * reserve space.
   */
  layout?: ManualLayoutSpec;
}

/** What a data label shows. */
export type DataLabelContent =
  | 'value'
  | 'seriesName'
  | 'categoryName'
  | 'xValue'
  | 'percentage'
  | 'field'
  | 'bubbleSize';

/** Data label placement (Excel names). `auto` = best fit for the chart type. */
export type DataLabelPosition =
  | 'auto'
  | 'center'
  | 'insideEnd'
  | 'insideBase'
  | 'outsideEnd'
  | 'above'
  | 'below'
  | 'left'
  | 'right';

/** Data labels (chart, series or point level). */
export interface DataLabelsSpec {
  visible?: boolean;
  contents?: DataLabelContent[];
  /** Field for `field` contents ("value from cells"). Defaults to `encodings.label`. */
  field?: FieldRef;
  separator?: string;
  position?: DataLabelPosition;
  numberFormat?: string;
  percentFormat?: string;
  /** Draw leader lines when a label is moved away from its point. */
  leaderLines?: boolean;
  /** Collision handling: hide colliding labels, move them with a leader line, or allow overlap. */
  overlap?: 'hide' | 'leader' | 'allow';
  showLegendKey?: boolean;
  /** Selective labelling: every point, only the last/first point, or min & max. */
  only?: 'all' | 'first' | 'last' | 'minMax';
  /** Label box shape (EL-78): rectangles and callouts whose wedge points at the data point. */
  shape?: DataLabelShape;
  style?: ElementStyle;
  /**
   * Manual label layout (FO-75, Excel data-label manual layout): `x`/`y` move the label from its automatic
   * position by fractions of the chart width/height; `w`/`h` set the label box size (fractions of the chart).
   */
  layout?: ManualLayoutSpec;
}

/** Data label box shapes (EL-78, a subset of Excel's callout shapes). */
export type DataLabelShape =
  | 'rect'
  | 'roundRect'
  | 'ellipse'
  | 'wedgeRect'
  | 'wedgeRoundRect'
  | 'wedgeEllipse'
  | 'lineCallout';

/** Data table under the plot (category charts only). */
export interface DataTableSpec {
  visible?: boolean;
  showLegendKeys?: boolean;
  horizontalBorders?: boolean;
  verticalBorders?: boolean;
  outline?: boolean;
  numberFormat?: string;
  style?: ElementStyle;
}

/** Trendline types (Excel parity). */
export type TrendlineType = 'linear' | 'exponential' | 'logarithmic' | 'polynomial' | 'power' | 'movingAverage';

/** Trendline on one series. */
export interface TrendlineSpec {
  type: TrendlineType;
  /** Polynomial order 2–6. */
  order?: number;
  /** Moving-average period ≥ 2. */
  period?: number;
  /** Forecast forward / backward, in x units (periods on a category axis). */
  forward?: number;
  backward?: number;
  /** Force the intercept (linear, exponential, polynomial). */
  intercept?: number;
  showEquation?: boolean;
  showRSquared?: boolean;
  /** Legend name; default "Linear (Series)". */
  name?: string;
  /** Show in legend (default true). */
  legend?: boolean;
  style?: ElementStyle;
}

/** Error bar amount type. */
export type ErrorBarType = 'fixed' | 'percentage' | 'stdev' | 'stderr' | 'custom';

/** Error bars. */
export interface ErrorBarSpec {
  type: ErrorBarType;
  /** Fixed amount, percentage (e.g. 5 = 5 %), or number of standard deviations. */
  value?: number;
  /** Custom: per-point plus / minus amounts from fields. */
  plusField?: FieldRef;
  minusField?: FieldRef;
  direction?: 'both' | 'plus' | 'minus';
  endStyle?: 'cap' | 'noCap';
  capWidth?: number;
  /**
   * `stdev` bars: Excel centres them on the series mean (`mean`, default for parity); `point` centres them on
   * each point.
   */
  center?: 'mean' | 'point';
  style?: ElementStyle;
}

/** Selects a point by x value (preferred: survives re-binding) or by index. */
export interface PointMatch {
  x?: AxisValue;
  index?: number;
}

/** Per-point override. */
export interface PointOverride {
  match: PointMatch;
  style?: ElementStyle;
  dataLabel?: DataLabelsSpec;
  /** Pie/doughnut point explosion in % of the radius (CO-21). */
  explosion?: number;
  /** Pie-of-pie / bar-of-pie custom split: the point belongs to the second plot (CO-33). */
  secondPlot?: boolean;
  /** Waterfall: the point is a total (CO-70). */
  total?: boolean;
}

/**
 * Line interpolation. `smooth` = Excel "smoothed line" (uniform Catmull-Rom in pixel space, may overshoot);
 * `monotone` = monotone cubic (no overshoot); `step` = `stepAfter`; `stepMiddle` = riser half-way.
 */
export type CurveType = 'linear' | 'smooth' | 'monotone' | 'step' | 'stepBefore' | 'stepAfter' | 'stepMiddle';

/** Per-series settings and overrides. `key` is the measure name (wide data) or series value (long data). */
export interface SeriesSpec {
  key: string;
  label?: string;
  /** Chart type of this series (combo charts). */
  type?: ChartTypeId;
  yAxis?: 'primary' | 'secondary';
  xAxis?: 'primary' | 'secondary';
  /** Hidden by a chart filter or legend toggle. */
  hidden?: boolean;
  curve?: CurveType;
  /** Show markers (line/scatter). */
  markers?: boolean;
  style?: ElementStyle;
  dataLabels?: DataLabelsSpec;
  trendlines?: TrendlineSpec[];
  errorBars?: { x?: ErrorBarSpec; y?: ErrorBarSpec };
  points?: PointOverride[];
}

/** Up/down bars, high-low, drop and series lines. */
export interface LinesSpec {
  upDownBars?: { visible?: boolean; gapWidth?: number; up?: ElementStyle; down?: ElementStyle };
  highLowLines?: { visible?: boolean; style?: StrokeSpec };
  dropLines?: { visible?: boolean; style?: StrokeSpec };
  seriesLines?: { visible?: boolean; style?: StrokeSpec };
}

/** Hidden-and-empty-cell handling. `#N/A` is always treated as a gap in line charts unless `connect`. */
export type EmptyCellsMode = 'gap' | 'zero' | 'connect';

/** Sorting of categories. */
export interface SortSpec {
  by: 'x' | 'value' | 'label';
  order?: 'ascending' | 'descending';
  /** For `value`: the series whose values define the order (default: total across series). */
  series?: string;
}

/** Chart filters (Excel funnel button). */
export interface ChartFilters {
  hiddenSeries?: string[];
  hiddenCategories?: AxisValue[];
}

/** A computed reference value, e.g. the series mean. */
export interface ComputedReference {
  aggregate: 'mean' | 'median' | 'min' | 'max' | 'sum';
  /** Measure field or series key (default: all plotted values on the axis). */
  series?: string;
}

/** Label of a reference line/band. */
export interface ReferenceLabelSpec {
  text: string;
  position?: 'start' | 'center' | 'end';
  style?: ElementStyle;
}

/** Reference line (target, capacity, data date, milestone …). */
export interface ReferenceLineSpec {
  id?: string;
  axis: AxisId;
  value: AxisValue | ComputedReference;
  label?: string | ReferenceLabelSpec;
  style?: ElementStyle;
  /** Draw above the series (default) or below. */
  layer?: 'above' | 'below';
}

/** Reference band between two values. */
export interface ReferenceBandSpec {
  id?: string;
  axis: AxisId;
  from: AxisValue;
  to: AxisValue;
  label?: string | ReferenceLabelSpec;
  style?: ElementStyle;
  layer?: 'above' | 'below';
}

/** Annotation anchor: pinned to data by field values (survives re-binding) or to a fixed position. */
export type AnnotationTarget =
  | {
      /** x value (category, ISO date / week or number). */
      x?: AxisValue;
      /** Series key; defaults to the first series. */
      series?: string;
      /** Explicit y (otherwise the series value at x). */
      y?: number;
      /** Match a row by field values, e.g. `{ team: '640', isoWeek: '2026-W14' }`. */
      match?: Record<FieldRef, CellValue>;
    }
  | { position: { x: number; y: number }; units?: 'fraction' | 'px' };

/** Annotation (text, callout, arrow or marker). */
export interface AnnotationSpec {
  id: string;
  kind: 'text' | 'callout' | 'arrow' | 'marker';
  text?: string;
  target: AnnotationTarget;
  /** Label offset from the anchor in px. */
  dx?: number;
  dy?: number;
  style?: ElementStyle;
}

/** Column/bar options. */
export interface BarOptions {
  /** Gap between category groups as % of bar width (Excel default 150 clustered, 50 stacked). */
  gapWidth?: number;
  /** Overlap between bars of a group, −100..100 % (Excel default 0 clustered, 100 stacked). */
  overlap?: number;
  /** Pseudo-3-D depth in px (0 = off, default). */
  depth?: number;
  /** One colour per point (single-series charts). */
  varyColors?: boolean;
  /** Negative bars use `invertColor` (CO-04). */
  invertIfNegative?: boolean;
  /** Fill of inverted (negative) bars; default the background colour with a series-colour outline. */
  invertColor?: string;
}

/** Line options. */
export interface LineOptions {
  curve?: CurveType;
  markers?: boolean;
}

/** Area options. */
export interface AreaOptions {
  curve?: CurveType;
}

/** Scatter options. */
export interface ScatterOptions {
  lines?: 'none' | 'straight' | 'smooth';
  markers?: boolean;
}

/** Last-point gap label of the shaded-gap chart. */
export interface GapLabelSpec {
  visible?: boolean;
  /** `b-a` (default) or `a-b`. */
  mode?: 'b-a' | 'a-b';
  /** Base for the percentage (default `a`). */
  percentOf?: 'a' | 'b';
  numberFormat?: string;
  percentFormat?: string;
  style?: ElementStyle;
}

/** Gap bars on the secondary axis. */
export interface GapBarsSpec {
  visible?: boolean;
  mode?: 'b-a' | 'a-b';
  positiveColor?: string;
  negativeColor?: string;
  opacity?: number;
  gapWidth?: number;
}

/** Shaded-gap chart options (§7.4). */
export interface ShadedGapOptions {
  /** Series key of A (default: first y measure). */
  a?: string;
  /** Series key of B (default: second y measure). */
  b?: string;
  /** Band colour where A > B. */
  aboveColor?: string;
  /** Band colour where B > A. */
  belowColor?: string;
  /** Legend labels of the band colours. */
  aboveLabel?: string;
  belowLabel?: string;
  bandOpacity?: number;
  /** Curve of both lines (smooth curves are not allowed: crossings must be exact). */
  curve?: Exclude<CurveType, 'smooth' | 'monotone'>;
  /** Per-series curve overrides (mixed stepped/straight lines are supported). */
  curveA?: Exclude<CurveType, 'smooth' | 'monotone'>;
  curveB?: Exclude<CurveType, 'smooth' | 'monotone'>;
  markers?: boolean;
  lastPointLabel?: boolean | GapLabelSpec;
  gapBars?: boolean | GapBarsSpec;
}

/** Type-specific options. Plugins read their own key. */
export interface ChartOptions {
  bar?: BarOptions;
  line?: LineOptions;
  area?: AreaOptions;
  scatter?: ScatterOptions;
  shadedGap?: ShadedGapOptions;
  pie?: PieOptions;
  bubble?: BubbleOptions;
  radar?: RadarOptions;
  heatmap?: HeatmapOptions;
  contour?: ContourOptions;
  stock?: StockOptions;
  histogram?: HistogramOptions;
  pareto?: ParetoOptions;
  boxWhisker?: BoxWhiskerOptions;
  waterfall?: WaterfallOptions;
  funnel?: FunnelOptions;
  treemap?: TreemapOptions;
  sunburst?: SunburstOptions;
  sCurve?: SCurveOptions;
  variance?: VarianceOptions;
  gapColumns?: GapColumnsOptions;
  dumbbell?: DumbbellOptions;
  lollipop?: LollipopOptions;
  bullet?: BulletOptions;
  capacityDemand?: CapacityDemandOptions;
  facet?: FacetOptions;
  gantt?: GanttOptions;
  sankey?: SankeyOptions;
  marimekko?: MarimekkoOptions;
  slope?: SlopeOptions;
  controlChart?: ControlChartOptions;
  sparkline?: SparklineOptions;
  kpi?: KpiOptions;
  table?: TableOptions;
  pivot?: PivotOptions;
  /** 3-D format / 3-D rotation of the true 3-D types (`column3d`, `bar3d`, `line3d`, `area3d`, `pie3d`, `doughnut3d`). */
  threeD?: ThreeDOptions;
  [pluginKey: string]: unknown;
}

/** Chart-level style. */
export interface ChartStyleSpec {
  /** Theme id: `light`, `dark`, `auto` or a registered theme id. */
  theme?: string;
  /** Palette id (`calm`, `okabeIto` …) or explicit colours. */
  palette?: string | string[];
  /** Chart area (background/border/padding). */
  chartArea?: ElementStyle;
  plotArea?: ElementStyle;
  /** Default font for all text. */
  font?: FontSpec;
  /** Defaults for every series. */
  series?: ElementStyle;
  /** Id of the Chart Styles gallery preset last applied (`CHART_STYLES` in the chart engine), for the gallery. */
  chartStyle?: string;
  /**
   * Manual inner plot-area layout (EL-106): the plot rectangle (inside the axes) as fractions of the chart area.
   * Axes, tick labels and titles are drawn around it; the automatic layout no longer moves it.
   */
  plotAreaLayout?: ManualLayoutSpec;
}

/** Tooltip settings. */
export interface TooltipSpec {
  enabled?: boolean;
  /** Extra fields to list (besides series and value). */
  fields?: FieldRef[];
  /** Show the "Show source" link when rows carry source references. */
  showSource?: boolean;
  /** One tooltip for all series at the hovered x. */
  shared?: boolean;
  numberFormat?: string;
}

/** Interaction settings. */
export interface InteractionSpec {
  tooltip?: TooltipSpec;
  crosshair?: boolean | 'x' | 'y' | 'xy';
  zoom?: { enabled?: boolean; axis?: 'x' | 'y' | 'xy'; wheel?: boolean; drag?: boolean };
  brush?: { enabled?: boolean; axis?: 'x' };
  crossFilter?: { enabled?: boolean; fields?: FieldRef[] };
  legendToggle?: boolean;
  keyboard?: boolean;
}

/** Transforms applied to the table before binding. */
export type TransformSpec =
  | {
      type: 'filter';
      field: FieldRef;
      op: '==' | '!=' | '<' | '<=' | '>' | '>=' | 'in' | 'notIn' | 'between' | 'isNull' | 'notNull';
      value?: CellValue | CellValue[];
    }
  | { type: 'sort'; by: FieldRef | FieldRef[]; order?: 'ascending' | 'descending' }
  | { type: 'cumulative'; field: FieldRef; as?: string; groupBy?: FieldRef[]; orderBy?: FieldRef }
  | {
      type: 'rolling';
      field: FieldRef;
      window: number;
      op?: 'mean' | 'sum' | 'min' | 'max';
      as?: string;
      groupBy?: FieldRef[];
      orderBy?: FieldRef;
      /** Emit values for incomplete leading windows (default false → null). */
      partial?: boolean;
    }
  | { type: 'shareOfTotal'; field: FieldRef; as?: string; groupBy?: FieldRef[] }
  | { type: 'ratio'; numerator: FieldRef; denominator: FieldRef; as: string }
  | { type: 'difference'; a: FieldRef; b: FieldRef; as: string }
  | {
      type: 'bin';
      field: FieldRef;
      binWidth?: number;
      binCount?: number;
      /** Names of the bin start / end output fields. */
      as?: [string, string];
    }
  | {
      type: 'aggregate';
      groupBy: FieldRef[];
      measures: { field?: FieldRef; op: AggregateOp; as: string }[];
    }
  | {
      type: 'stack';
      field: FieldRef;
      groupBy: FieldRef;
      stackBy?: FieldRef;
      offset?: 'zero' | 'expand';
      as?: [string, string];
    }
  | { type: 'downsample'; method: 'lttb'; x: FieldRef; y: FieldRef; threshold: number; groupBy?: FieldRef };

/** Accessibility overrides. */
export interface AccessibilitySpec {
  title?: string;
  /** Replaces the auto-generated description. */
  description?: string;
  /**
   * "Don't rely on colour alone" (IA-15): every series gets its own pattern (filled marks), dash (lines) and marker
   * shape, on top of its colour. Unset follows the app setting (`CompileOptions.distinctPatterns`); default off.
   */
  distinctPatterns?: boolean;
}

/** Host-application metadata stored with a spec; the engine ignores it. */
export interface ChartAppMeta {
  /** The app's chart-builder type id (may differ from `type`, e.g. `stackedColumn`, `combo`). */
  builderType?: string;
  /** Canonical table the builder queried. */
  table?: string;
  /** The title is derived from the chart type and fields (re-derived on change) rather than typed by the user. */
  titleAuto?: boolean;
  /**
   * Legacy (saved before 2026-12-02, when the codes were excluded by default): keep the 4-digit department-level
   * codes. Ignored on load – the codes are included by default now (see `excludeDeptCodes`).
   */
  includeDeptCodes?: boolean;
  /** Top-N + "Other" of the category axis: `0` = off; omitted = automatic (Top 15 + Other above 20 slices on pies). */
  topN?: number;
  /** Hide categories whose plotted values are all zero or blank; omitted = automatic (on for pie-like charts). */
  hideEmpty?: boolean;
  /** Team axes on P6 tables: leave out the 4-digit department-level codes (6100 … 6900); default included. */
  excludeDeptCodes?: boolean;
}

/** The chart definition. */
export interface ChartSpec {
  specVersion: typeof CHART_SPEC_VERSION;
  id: string;
  name?: string;
  /** Host-application metadata (ignored by the engine). */
  app?: ChartAppMeta;
  title?: TitleSpec | string;
  subtitle?: TitleSpec | string;
  type: ChartTypeId;
  variant?: ChartVariant;
  encodings: Encodings;
  series?: SeriesSpec[];
  transforms?: TransformSpec[];
  axes?: { x?: AxisSpec; y?: AxisSpec; x2?: AxisSpec; y2?: AxisSpec };
  legend?: LegendSpec;
  dataLabels?: DataLabelsSpec;
  dataTable?: DataTableSpec;
  lines?: LinesSpec;
  emptyCells?: EmptyCellsMode;
  /** Excel "switch row/column": series become categories and vice versa. */
  switchRowColumn?: boolean;
  sort?: SortSpec;
  filters?: ChartFilters;
  referenceLines?: ReferenceLineSpec[];
  referenceBands?: ReferenceBandSpec[];
  annotations?: AnnotationSpec[];
  options?: ChartOptions;
  style?: ChartStyleSpec;
  interaction?: InteractionSpec;
  /** Renderer override (default `auto`: SVG below ~5,000 marks, Canvas above). */
  renderer?: 'auto' | 'svg' | 'canvas';
  /** Compact sparkline rendering (no axes, legend or title). Auto for tiny sizes. */
  sparkline?: boolean;
  accessibility?: AccessibilitySpec;
  /**
   * Series plot order (EL-96, Excel "Select Data → move up/down"): series keys first to last. It sets the drawing,
   * clustering and stacking order and the default legend order; unlisted series follow in data order. Colours stay
   * with their series.
   */
  seriesOrder?: string[];
}
