/**
 * Options of the stream-3 chart families (pie, bubble, radar, heatmap/contour, stock, histogram, Pareto, box &
 * whisker, waterfall, funnel, treemap, sunburst) and the beyond-Excel visuals (S-curve forecast, variance,
 * dumbbell, lollipop, bullet, capacity vs demand, small multiples, Gantt, Sankey, Marimekko, slope, control chart,
 * sparkline, KPI tile, tables and pivots). Each plugin reads its own key of `ChartSpec.options`.
 *
 * Ids in comments refer to `docs/research/D-excel-chart-inventory.md`.
 *
 * @packageDocumentation
 */
import type { AggregateOp, AxisValue, FieldRef } from './spec.js';
import type { CellValue } from './data-table.js';

/** Pie, doughnut, pie-of-pie and bar-of-pie options (CT-26..32, CO-20..37). */
export interface PieOptions {
  /** Angle of the first slice in degrees, clockwise from 12 o'clock (CO-20). Default 0. */
  firstSliceAngle?: number;
  /** Explosion of every slice in % of the radius (CO-21, CT-28). Per-point: `series[].points[].explosion`. */
  explosion?: number;
  /** Doughnut hole size in % of the radius, 10..90 (CO-22). Default 75. */
  holeSize?: number;
  /** One colour per slice (CO-03). Default true. */
  varyColors?: boolean;
  /** Pie-of-pie / bar-of-pie: how points are split into the second plot (CO-30..33). Default `position`. */
  splitBy?: 'position' | 'value' | 'percent' | 'custom';
  /** `position`: last N points; `value`: values below x; `percent`: shares below x % (CO-30..32). */
  splitValue?: number;
  /** `custom`: categories that belong to the second plot (CO-33). */
  secondPlot?: AxisValue[];
  /** Size of the second plot in % of the first, 5..200 (CO-35). Default 75. */
  secondPlotSize?: number;
  /** Gap between the plots in % of the second plot's radius, 0..500 (CO-34). Default 100. */
  gapWidth?: number;
  /** Series lines from the "Other" slice to the second plot (CO-36). Default true. */
  seriesLines?: boolean;
  /** Label of the aggregated slice (CO-37). Default "Other". */
  otherLabel?: string;
  /**
   * Pie with a series on the secondary axis (CO-23): size of the second pie, drawn over the first, in % of the
   * first pie's radius, 10..100. Default 60 (Excel draws it at 100 % and shrinks it only through explosion).
   */
  secondarySize?: number;
  /** Explosion of every slice of the secondary pie in % of its radius (CO-23). Default 0. */
  secondaryExplosion?: number;
}

/** Bubble options (CT-38/39, AL-22). */
export interface BubbleOptions {
  /** Bubble size scale in %, 0..300. Default 100. */
  scale?: number;
  /** The size field maps to the bubble area (default) or its width. */
  sizeRepresents?: 'area' | 'width';
  /** Draw bubbles with a negative size (outline only). Default false. */
  showNegative?: boolean;
  /** Draw larger bubbles first so small ones stay visible. Default false (data order, Excel). */
  largestFirst?: boolean;
  /** Shaded-sphere look (radial gradient, CT-39 "3-D bubble"). */
  shaded?: boolean;
}

/** Radar options (CT-40..42, AL-23). */
export interface RadarOptions {
  /** `lines` (CT-40), `markers` (CT-41) or `filled` (CT-42). Default `lines`. */
  style?: 'lines' | 'markers' | 'filled';
  /** Fill opacity of filled radars. Default 0.35. */
  fillOpacity?: number;
  /** Gridlines as polygons (Excel) or circles. Default `polygon`. */
  gridShape?: 'polygon' | 'circle';
}

/** One ordinal colour of a heatmap (severity levels). */
export interface OrdinalColor {
  value: CellValue;
  color: string;
  label?: string;
}

/** Heatmap options (BX-34..36, CT-43, CO-60); also used by the calendar and severity heatmaps and contours. */
export interface HeatmapOptions {
  /** Colour mapping. Default `sequential` (`diverging` when values have both signs). */
  colorScale?: 'sequential' | 'diverging' | 'ordinal' | 'bands';
  /** Ramp colours (low → high) overriding the theme ramp. */
  colors?: string[];
  /** Diverging midpoint. Default 0. */
  midpoint?: number;
  /** Fixed domain. */
  min?: number;
  max?: number;
  /** Band width (`bands`: one colour per value-axis major unit, CO-60). */
  bandUnit?: number;
  /** Ordinal colours (check-severity heatmap). */
  ordinal?: OrdinalColor[];
  /** Write the value in each cell. Default false (true for ordinal scales). */
  cellLabels?: boolean;
  numberFormat?: string;
  /** Gap between cells in px. Default 1. */
  cellGap?: number;
  /** Calendar heatmap: month separators. Default true. */
  monthSeparators?: boolean;
  /** Calendar heatmap: aggregate per day. Default `sum`. */
  aggregate?: AggregateOp;
}

/** Contour options (CT-43..46, AL-24). */
export interface ContourOptions {
  /** Explicit thresholds; default from `majorUnit` or ≈ 6 nice steps. */
  thresholds?: number[];
  majorUnit?: number;
  /** Filled bands (contour, CT-45). Default true. `false` = wireframe isolines (CT-46). */
  filled?: boolean;
  /** Draw isolines. Default true. */
  lines?: boolean;
}

/** Stock options (CT-47..50, CO-61/62). */
export interface StockOptions {
  /** High-low-close or open-high-low-close (candlestick). Default `ohlc` when `open` is bound. */
  kind?: 'hlc' | 'ohlc';
  /** Up/down bar gap width 0..500 % (CO-61). Default 150. */
  gapWidth?: number;
  /** Up bar (close > open) and down bar fills (CO-62). */
  upColor?: string;
  downColor?: string;
  /** High-low lines. Default true. */
  highLowLines?: boolean;
  /** Volume columns on the secondary axis (CT-49/50), when `volume` is bound. Default true. */
  volume?: { visible?: boolean; color?: string; gapWidth?: number };
}

/** Histogram binning (CO-40..47, AL-30). */
export interface HistogramOptions {
  /** `auto` (Scott's rule), `category` (sum per category), `width` or `count`. Default `auto` (`category` for text x). */
  binning?: 'auto' | 'category' | 'width' | 'count';
  binWidth?: number;
  binCount?: number;
  /** Overflow bin: values > x (CO-44). */
  overflow?: number;
  /** Underflow bin: values ≤ x (CO-45). */
  underflow?: number;
  /** Gap width 0..500 %. Default 6 (histogram) / 6 (Pareto). */
  gapWidth?: number;
  /** Number format of the bin edges in labels. */
  labelFormat?: string;
}

/** Pareto options (CT-52, AL-31, CO-48). */
export interface ParetoOptions extends HistogramOptions {
  /** Cumulative-% line colour. */
  lineColor?: string;
  /** Markers on the cumulative line. Default true. */
  markers?: boolean;
  /** Label of the cumulative series. Default "Cumulative %". */
  cumulativeLabel?: string;
}

/** Box & whisker options (CT-53, CO-50..56, AL-32/33, BX-96). */
export interface BoxWhiskerOptions {
  /** Quartile method (CO-54). Default `exclusive` (Excel). */
  quartileMethod?: 'exclusive' | 'inclusive';
  /** Mean markers (CO-52). Default true. */
  showMean?: boolean;
  /** Mean line across categories (CO-53). Default false. */
  showMeanLine?: boolean;
  /** Outlier points (CO-51). Default true. */
  showOutliers?: boolean;
  /** Inner points (CO-50). Default false. */
  showInnerPoints?: boolean;
  /** Deterministic jitter of inner points as a fraction of the box width (BX-96). Default 0. */
  jitter?: number;
  /** Whisker rule: 1.5 IQR fences (Excel) or min–max (BX-96). Default `tukey`. */
  whiskers?: 'tukey' | 'minMax';
  /** Gap width (CO-55). Default 100. */
  gapWidth?: number;
}

/** Waterfall options (CT-54, CO-70..73, AL-34). */
export interface WaterfallOptions {
  /** Categories set as total (CO-70). */
  totals?: AxisValue[];
  /** Boolean field marking total rows (alternative to `totals`). */
  totalField?: FieldRef;
  /** Connector lines (CO-71). Default true. */
  connectors?: boolean;
  /** Gap width (CO-72). Default 50. */
  gapWidth?: number;
  /** Increase / decrease / total colours (CO-73). */
  increaseColor?: string;
  decreaseColor?: string;
  totalColor?: string;
  /** Legend labels. */
  increaseLabel?: string;
  decreaseLabel?: string;
  totalLabel?: string;
}

/** Funnel options (CT-55, CO-80). */
export interface FunnelOptions {
  /** Gap width 0..500 %. Default 6. */
  gapWidth?: number;
  /** Value labels inside the bars. Default `value`. */
  labels?: 'value' | 'percentOfFirst' | 'percentOfPrevious' | 'none';
  /** Vary colours by point. Default false (Excel: one colour). */
  varyColors?: boolean;
}

/** Treemap options (CT-56, CO-90/91, AL-35). */
export interface TreemapOptions {
  /** Parent label style (CO-90). Default `overlapping`. */
  labels?: 'none' | 'overlapping' | 'banner';
  /** Colour by top-level branch (CO-91). Default true. */
  colorByParent?: boolean;
  /** Gap between tiles in px. Default 1. */
  padding?: number;
  /** Show the value under each leaf label. Default true. */
  showValues?: boolean;
}

/** Sunburst options (CT-57, AL-36). */
export interface SunburstOptions {
  /** Inner hole in % of the radius. Default 15. */
  holeSize?: number;
  colorByParent?: boolean;
  /** Label segments that fit. Default true. */
  labels?: boolean;
  /** First segment angle, degrees clockwise from 12 o'clock. Default 0. */
  startAngle?: number;
}

/** S-curve forecast options (BX-20..23). */
export interface SCurveOptions {
  /** Accumulate the bound weekly values (BX-20). Default false (values are already cumulative). */
  cumulative?: boolean;
  /** Target total (BAC) the forecast runs to. Default: the last value of the second series, else none. */
  target?: number;
  /** Series key forecast (default: the last series). */
  series?: string;
  /** Data date (forecast start). Default: the last defined point. */
  dataDate?: AxisValue;
  /** Recent periods k for the recent-rate forecast (BX-21). Default 4. */
  recentPeriods?: number;
  /** Straight-line forecast from the recent rate. Default true. */
  recentRate?: boolean;
  /** User-chosen rate per period (BX-22). */
  chosenRate?: number;
  /** Forecast cone (BX-23): min/max of the rolling-k rate, or ± percent of the recent rate. */
  cone?: { visible?: boolean; mode?: 'rollingMinMax' | 'percent'; percent?: number; color?: string; opacity?: number };
  /** Label completion dates. Default true. */
  completionLabels?: boolean;
  /** Maximum forecast length in periods. Default 520. */
  maxPeriods?: number;
}

/** Cumulative gap-columns options – the workbook's K4 S-code chart (`options.gapColumns`). */
export interface GapColumnsOptions {
  /** Planned series key (default first measure) and actual (default second). */
  planned?: string;
  actual?: string;
  /** Colour where planned > actual (default `#70AD47`) and where actual > planned (default `#E53935`). */
  plannedAheadColor?: string;
  actualAheadColor?: string;
  plannedAheadLabel?: string;
  actualAheadLabel?: string;
  /** Gap width of the columns (default 70). */
  gapWidth?: number;
  markers?: boolean;
}

/** Variance options (BX-24). */
export interface VarianceOptions {
  /** Plan series key (default first measure) and actual series key (default second). */
  plan?: string;
  actual?: string;
  /** Difference as bars or as arrows from plan to actual. Default `bars`. */
  display?: 'bars' | 'arrows';
  /** Higher actual is good (green) or bad. Default `higherIsBetter`. */
  polarity?: 'higherIsBetter' | 'lowerIsBetter';
  positiveColor?: string;
  negativeColor?: string;
  /** Show the variance % in the labels. Default true. */
  showPercent?: boolean;
}

/** Dumbbell options (BX-25). */
export interface DumbbellOptions {
  a?: string;
  b?: string;
  /** Colour the connector by direction (b > a). Default true. */
  colorByDirection?: boolean;
  dotSize?: number;
}

/** Lollipop options (BX-26). */
export interface LollipopOptions {
  dotSize?: number;
  stemWidth?: number;
}

/** Bullet chart options (BX-27). */
export interface BulletOptions {
  /** Qualitative range limits (ascending), shared by all rows. */
  ranges?: number[];
  /** Fields holding per-row range limits (ascending). */
  rangeFields?: FieldRef[];
  /** Target: a constant or a field (comparative measure tick). */
  target?: number | FieldRef;
  rangeColors?: string[];
  measureColor?: string;
  targetColor?: string;
  /** Default horizontal (rows); `vertical` = columns. */
  orientation?: 'horizontal' | 'vertical';
}

/** Capacity vs demand options (BX-28/29). */
export interface CapacityDemandOptions {
  /** Capacity series key (drawn as a line). Default: measure/semantic `capacity`. */
  capacity?: string;
  /** Backlog series key (line on the secondary axis). Default: any y2 measure. */
  backlog?: string;
  /** Fill for the part of a demand column above capacity. Default theme negative (red). */
  overColor?: string;
  /** Shade the area between demand and capacity where demand exceeds it. Default false. */
  shadeArea?: boolean;
  /** Legend label for the over-capacity fill. Default "Over capacity". */
  overLabel?: string;
  gapWidth?: number;
}

/** Small multiples / trellis (BX-37), active when `encodings.facet` is bound. */
export interface FacetOptions {
  /** Columns in the grid (default ≈ √n). */
  columns?: number;
  /** Shared or independent scales. Default `shared`. */
  scales?: 'shared' | 'independent' | 'sharedX' | 'sharedY';
  /** Gap between panels in px. Default 12. */
  gap?: number;
  /** Panel titles. Default true. */
  titles?: boolean;
  /** Panel order (facet values); others follow in data order. */
  order?: CellValue[];
  /** Maximum panels (default 48). */
  maxPanels?: number;
}

/** Gantt / timeline options (BX-32). */
export interface GanttOptions {
  /** Data-date line (ISO date or epoch ms). */
  dataDate?: AxisValue;
  /** Remaining-work bars from these fields (planned bars use `start`/`end`). */
  remainingStart?: FieldRef;
  remainingEnd?: FieldRef;
  /** Total float in days (shaded after the finish). */
  float?: FieldRef;
  /** Boolean field flagging milestones (zero-duration activities are milestones too). */
  milestone?: FieldRef;
  /** WBS / group field: group header rows. */
  group?: FieldRef;
  plannedColor?: string;
  remainingColor?: string;
  floatColor?: string;
  milestoneColor?: string;
  /** Bar thickness as a fraction of the row. Default 0.6. */
  barSize?: number;
  /**
   * WBS groups (values of `group`) shown collapsed: only their summary row is drawn, its activities are left out
   * (BX-32). Kept with the chart, so each chart remembers its own state. Default: every group expanded.
   */
  collapsedGroups?: string[];
}

/** Sankey options (BX-33). Links come from `encodings.source/target` + `y`, or consecutive `hierarchy` levels. */
export interface SankeyOptions {
  nodeWidth?: number;
  nodePadding?: number;
  /** Relaxation iterations (Gauss–Seidel). Default 32. */
  iterations?: number;
  linkOpacity?: number;
  /** Link colour: from the source node, the target node, or a fixed colour. Default `source`. */
  linkColor?: 'source' | 'target' | string;
  /** Node labels. Default true. */
  labels?: boolean;
  /** Show node values in labels. Default true. */
  showValues?: boolean;
}

/** Marimekko options (BX-31). */
export interface MarimekkoOptions {
  /** Totals above columns. Default true. */
  showTotals?: boolean;
  /** Share labels inside segments. Default true. */
  showPercent?: boolean;
  /** Gap between columns in px. Default 1. */
  gap?: number;
}

/** Slope chart options (BX-30). */
export interface SlopeOptions {
  labels?: 'both' | 'start' | 'end' | 'none';
  showValues?: boolean;
  /** Colour lines by direction (up/down) instead of by series. Default false. */
  colorByDirection?: boolean;
}

/** Control-chart rule ids (AL-91). */
export type ControlRuleId = 'WE1' | 'WE2' | 'WE3' | 'WE4' | 'N1' | 'N2' | 'N3' | 'N4' | 'N5' | 'N6' | 'N7' | 'N8';

/** Control chart options (BX-38/39, AL-90/91). */
export interface ControlChartOptions {
  /** σ estimate: XmR moving range (default) or sample standard deviation. */
  sigma?: 'movingRange' | 'sampleSd';
  /** Band multiples. Default [1, 2, 3]. */
  bands?: number[];
  /** Rule set or explicit rule ids. Default `westernElectric`. */
  rules?: 'westernElectric' | 'nelson' | 'none' | ControlRuleId[];
  /** Limits computed from a baseline window of point indices [from, to] (frozen limits). */
  baseline?: { from?: number; to?: number };
  violationColor?: string;
}

/** Sparkline options (BX-40). */
export interface SparklineOptions {
  kind?: 'line' | 'column' | 'winLoss';
  /** Marker points (Excel sparkline options). */
  markers?: { high?: boolean; low?: boolean; first?: boolean; last?: boolean; negative?: boolean; all?: boolean };
  highColor?: string;
  lowColor?: string;
  negativeColor?: string;
  /** Draw the zero axis. Default false. */
  axis?: boolean;
  /** Fixed value domain (shared axis across sparklines). */
  min?: number;
  max?: number;
}

/** KPI tile options (BX-41). */
export interface KpiOptions {
  /** Headline value: the last point (default), the sum or the mean of the series. */
  value?: 'last' | 'sum' | 'mean';
  /** Comparison: previous point (default), first point or a fixed number. */
  comparison?: 'previous' | 'first' | number;
  /** Polarity. Default true. */
  higherIsBetter?: boolean;
  /** Status thresholds on the headline value. */
  thresholds?: { good?: number; bad?: number };
  /** Sparkline of the series. Default true. */
  sparkline?: boolean;
  numberFormat?: string;
  deltaFormat?: string;
  /** Caption (default: the series label). */
  label?: string;
}

/** Threshold of a conditional format (Excel rule types). */
export interface CfThreshold {
  type: 'min' | 'max' | 'number' | 'percent' | 'percentile';
  value?: number;
}

/** Conditional formats (BX-57..59). */
export type CellConditionalFormat =
  | { type: 'colorScale'; colors?: string[]; min?: CfThreshold; mid?: CfThreshold; max?: CfThreshold }
  | {
      type: 'dataBar';
      color?: string;
      negativeColor?: string;
      gradient?: boolean;
      axis?: 'auto' | 'midpoint' | 'none';
      barOnly?: boolean;
      min?: CfThreshold;
      max?: CfThreshold;
    }
  | {
      type: 'iconSet';
      icons?: 'arrows3' | 'arrows4' | 'arrows5' | 'trafficLights3' | 'flags3' | 'symbols3' | 'ratings5';
      /** Percent thresholds (ascending), default 33/67 for 3 icons. */
      thresholds?: number[];
      reverse?: boolean;
      iconOnly?: boolean;
    };

/** A table column. */
export interface TableColumnSpec {
  field: FieldRef;
  label?: string;
  numberFormat?: string;
  align?: 'start' | 'center' | 'end';
  /** Width in px (default: measured). */
  width?: number;
  conditional?: CellConditionalFormat;
  /** Total row aggregate. Default `sum` for numbers, none for text. */
  total?: AggregateOp | 'none';
}

/** Table options (BX-55). */
export interface TableOptions {
  columns?: TableColumnSpec[];
  /** Total row. Default false. */
  totals?: boolean;
  /** Subtotal rows grouped by this field. */
  subtotalsBy?: FieldRef;
  /** First body row shown below the frozen header (virtual scrolling). Default 0. */
  scrollRow?: number;
  /** Zebra striping. Default true. */
  zebra?: boolean;
  rowHeight?: number;
  /**
   * In-visual sort (BX-55): body rows ordered by one column, ascending or descending (numbers by value, text
   * numeric-aware, blanks last); subtotal groups keep their order and sort within. Omitted = the data's order.
   */
  sort?: TableSortSpec;
}

/** Sort of a table visual by one column. */
export interface TableSortSpec {
  field: FieldRef;
  direction: 'asc' | 'desc';
}

/** Pivot table options (BX-56). */
export interface PivotOptions {
  rows: FieldRef[];
  columns?: FieldRef;
  values: FieldRef;
  aggregate?: AggregateOp | 'distinct';
  subtotals?: boolean;
  grandTotals?: boolean;
  conditional?: CellConditionalFormat;
  /** Sparkline cell per row across the column values. */
  sparkline?: boolean | 'line' | 'column' | 'winLoss';
  numberFormat?: string;
  scrollRow?: number;
  rowHeight?: number;
}
