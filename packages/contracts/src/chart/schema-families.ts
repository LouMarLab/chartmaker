/**
 * JSON Schema fragments for the family options in `families.ts` (merged into `chartSpecSchema.properties.options`).
 * Kept in step with the TypeScript types by `chart.test.ts` (sample specs for every family validate; unknown
 * properties are rejected).
 *
 * @packageDocumentation
 */
import type { JsonSchema } from './schema.js';

const str = (extra: JsonSchema = {}): JsonSchema => ({ type: 'string', ...extra });
const num = (extra: JsonSchema = {}): JsonSchema => ({ type: 'number', ...extra });
const int = (extra: JsonSchema = {}): JsonSchema => ({ type: 'integer', ...extra });
const bool: JsonSchema = { type: 'boolean' };
const enumOf = (...values: string[]): JsonSchema => ({ enum: values });
const arr = (items: JsonSchema, extra: JsonSchema = {}): JsonSchema => ({ type: 'array', items, ...extra });
const obj = (properties: Record<string, JsonSchema>, required: string[] = []): JsonSchema => ({
  type: 'object',
  properties,
  ...(required.length ? { required } : {}),
  additionalProperties: false,
});
const cell: JsonSchema = { type: ['number', 'string', 'boolean', 'null'] };
const axisValue: JsonSchema = { type: ['number', 'string'] };
const fieldRef = str({ minLength: 1 });
const pct = (max = 100): JsonSchema => num({ minimum: 0, maximum: max });
const gap = num({ minimum: 0, maximum: 500 });
const aggregateOp = enumOf('sum', 'mean', 'min', 'max', 'count', 'first', 'last', 'median');
const opacity = num({ minimum: 0, maximum: 1 });

const histogram: Record<string, JsonSchema> = {
  binning: enumOf('auto', 'category', 'width', 'count'),
  binWidth: num({ exclusiveMinimum: 0 }),
  binCount: int({ minimum: 1 }),
  overflow: num(),
  underflow: num(),
  gapWidth: gap,
  labelFormat: str(),
};

const cfThreshold = obj({ type: enumOf('min', 'max', 'number', 'percent', 'percentile'), value: num() }, ['type']);

/** Conditional format schema (BX-57..59). */
export const conditionalFormatSchema: JsonSchema = {
  anyOf: [
    obj({ type: { const: 'colorScale' }, colors: arr(str(), { minItems: 2, maxItems: 3 }), min: cfThreshold, mid: cfThreshold, max: cfThreshold }, ['type']),
    obj(
      {
        type: { const: 'dataBar' },
        color: str(),
        negativeColor: str(),
        gradient: bool,
        axis: enumOf('auto', 'midpoint', 'none'),
        barOnly: bool,
        min: cfThreshold,
        max: cfThreshold,
      },
      ['type'],
    ),
    obj(
      {
        type: { const: 'iconSet' },
        icons: enumOf('arrows3', 'arrows4', 'arrows5', 'trafficLights3', 'flags3', 'symbols3', 'ratings5'),
        thresholds: arr(num()),
        reverse: bool,
        iconOnly: bool,
      },
      ['type'],
    ),
  ],
};

const ruleIds = enumOf('WE1', 'WE2', 'WE3', 'WE4', 'N1', 'N2', 'N3', 'N4', 'N5', 'N6', 'N7', 'N8');

/** Schemas of `options.<family>` keyed by option key. */
export const familyOptionSchemas: Record<string, JsonSchema> = {
  pie: obj({
    firstSliceAngle: num({ minimum: 0, maximum: 360 }),
    explosion: pct(400),
    holeSize: num({ minimum: 10, maximum: 90 }),
    varyColors: bool,
    splitBy: enumOf('position', 'value', 'percent', 'custom'),
    splitValue: num({ minimum: 0 }),
    secondPlot: arr(axisValue),
    secondPlotSize: num({ minimum: 5, maximum: 200 }),
    gapWidth: gap,
    seriesLines: bool,
    otherLabel: str(),
    secondarySize: num({ minimum: 10, maximum: 100 }),
    secondaryExplosion: pct(400),
  }),
  bubble: obj({
    scale: num({ minimum: 0, maximum: 300 }),
    sizeRepresents: enumOf('area', 'width'),
    showNegative: bool,
    largestFirst: bool,
    shaded: bool,
  }),
  radar: obj({ style: enumOf('lines', 'markers', 'filled'), fillOpacity: opacity, gridShape: enumOf('polygon', 'circle') }),
  heatmap: obj({
    colorScale: enumOf('sequential', 'diverging', 'ordinal', 'bands'),
    colors: arr(str(), { minItems: 2 }),
    midpoint: num(),
    min: num(),
    max: num(),
    bandUnit: num({ exclusiveMinimum: 0 }),
    ordinal: arr(obj({ value: cell, color: str(), label: str() }, ['value', 'color'])),
    cellLabels: bool,
    numberFormat: str(),
    cellGap: num({ minimum: 0 }),
    monthSeparators: bool,
    aggregate: aggregateOp,
  }),
  contour: obj({ thresholds: arr(num()), majorUnit: num({ exclusiveMinimum: 0 }), filled: bool, lines: bool }),
  stock: obj({
    kind: enumOf('hlc', 'ohlc'),
    gapWidth: gap,
    upColor: str(),
    downColor: str(),
    highLowLines: bool,
    volume: obj({ visible: bool, color: str(), gapWidth: gap }),
  }),
  histogram: obj(histogram),
  pareto: obj({ ...histogram, lineColor: str(), markers: bool, cumulativeLabel: str() }),
  boxWhisker: obj({
    quartileMethod: enumOf('exclusive', 'inclusive'),
    showMean: bool,
    showMeanLine: bool,
    showOutliers: bool,
    showInnerPoints: bool,
    jitter: num({ minimum: 0, maximum: 1 }),
    whiskers: enumOf('tukey', 'minMax'),
    gapWidth: gap,
  }),
  waterfall: obj({
    totals: arr(axisValue),
    totalField: fieldRef,
    connectors: bool,
    gapWidth: gap,
    increaseColor: str(),
    decreaseColor: str(),
    totalColor: str(),
    increaseLabel: str(),
    decreaseLabel: str(),
    totalLabel: str(),
  }),
  funnel: obj({ gapWidth: gap, labels: enumOf('value', 'percentOfFirst', 'percentOfPrevious', 'none'), varyColors: bool }),
  treemap: obj({ labels: enumOf('none', 'overlapping', 'banner'), colorByParent: bool, padding: num({ minimum: 0 }), showValues: bool }),
  sunburst: obj({ holeSize: num({ minimum: 0, maximum: 90 }), colorByParent: bool, labels: bool, startAngle: num() }),
  sCurve: obj({
    cumulative: bool,
    target: num(),
    series: str(),
    dataDate: axisValue,
    recentPeriods: int({ minimum: 1 }),
    recentRate: bool,
    chosenRate: num({ exclusiveMinimum: 0 }),
    cone: obj({ visible: bool, mode: enumOf('rollingMinMax', 'percent'), percent: num({ minimum: 0 }), color: str(), opacity }),
    completionLabels: bool,
    maxPeriods: int({ minimum: 1 }),
  }),
  variance: obj({
    plan: str(),
    actual: str(),
    display: enumOf('bars', 'arrows'),
    polarity: enumOf('higherIsBetter', 'lowerIsBetter'),
    positiveColor: str(),
    negativeColor: str(),
    showPercent: bool,
  }),
  gapColumns: obj({
    planned: str(),
    actual: str(),
    plannedAheadColor: str(),
    actualAheadColor: str(),
    plannedAheadLabel: str(),
    actualAheadLabel: str(),
    gapWidth: gap,
    markers: bool,
  }),
  dumbbell: obj({ a: str(), b: str(), colorByDirection: bool, dotSize: num({ minimum: 0 }) }),
  lollipop: obj({ dotSize: num({ minimum: 0 }), stemWidth: num({ minimum: 0 }) }),
  bullet: obj({
    ranges: arr(num()),
    rangeFields: arr(fieldRef),
    target: { anyOf: [num(), fieldRef] },
    rangeColors: arr(str()),
    measureColor: str(),
    targetColor: str(),
    orientation: enumOf('horizontal', 'vertical'),
  }),
  capacityDemand: obj({ capacity: str(), backlog: str(), overColor: str(), shadeArea: bool, overLabel: str(), gapWidth: gap }),
  facet: obj({
    columns: int({ minimum: 1 }),
    scales: enumOf('shared', 'independent', 'sharedX', 'sharedY'),
    gap: num({ minimum: 0 }),
    titles: bool,
    order: arr(cell),
    maxPanels: int({ minimum: 1 }),
  }),
  gantt: obj({
    dataDate: axisValue,
    remainingStart: fieldRef,
    remainingEnd: fieldRef,
    float: fieldRef,
    milestone: fieldRef,
    group: fieldRef,
    plannedColor: str(),
    remainingColor: str(),
    floatColor: str(),
    milestoneColor: str(),
    barSize: num({ exclusiveMinimum: 0, maximum: 1 }),
    collapsedGroups: arr(str()),
  }),
  sankey: obj({
    nodeWidth: num({ minimum: 1 }),
    nodePadding: num({ minimum: 0 }),
    iterations: int({ minimum: 0, maximum: 200 }),
    linkOpacity: opacity,
    linkColor: str(),
    labels: bool,
    showValues: bool,
  }),
  marimekko: obj({ showTotals: bool, showPercent: bool, gap: num({ minimum: 0 }) }),
  slope: obj({ labels: enumOf('both', 'start', 'end', 'none'), showValues: bool, colorByDirection: bool }),
  controlChart: obj({
    sigma: enumOf('movingRange', 'sampleSd'),
    bands: arr(num({ exclusiveMinimum: 0 })),
    rules: { anyOf: [enumOf('westernElectric', 'nelson', 'none'), arr(ruleIds)] },
    baseline: obj({ from: int({ minimum: 0 }), to: int({ minimum: 0 }) }),
    violationColor: str(),
  }),
  sparkline: obj({
    kind: enumOf('line', 'column', 'winLoss'),
    markers: obj({ high: bool, low: bool, first: bool, last: bool, negative: bool, all: bool }),
    highColor: str(),
    lowColor: str(),
    negativeColor: str(),
    axis: bool,
    min: num(),
    max: num(),
  }),
  kpi: obj({
    value: enumOf('last', 'sum', 'mean'),
    comparison: { anyOf: [enumOf('previous', 'first'), num()] },
    higherIsBetter: bool,
    thresholds: obj({ good: num(), bad: num() }),
    sparkline: bool,
    numberFormat: str(),
    deltaFormat: str(),
    label: str(),
  }),
  table: obj({
    columns: arr(
      obj(
        {
          field: fieldRef,
          label: str(),
          numberFormat: str(),
          align: enumOf('start', 'center', 'end'),
          width: num({ exclusiveMinimum: 0 }),
          conditional: conditionalFormatSchema,
          total: { anyOf: [aggregateOp, { const: 'none' }] },
        },
        ['field'],
      ),
    ),
    totals: bool,
    subtotalsBy: fieldRef,
    scrollRow: int({ minimum: 0 }),
    zebra: bool,
    rowHeight: num({ exclusiveMinimum: 0 }),
    sort: obj({ field: fieldRef, direction: { enum: ['asc', 'desc'] } }, ['field', 'direction']),
  }),
  pivot: obj(
    {
      rows: arr(fieldRef, { minItems: 1 }),
      columns: fieldRef,
      values: fieldRef,
      aggregate: { anyOf: [aggregateOp, { const: 'distinct' }] },
      subtotals: bool,
      grandTotals: bool,
      conditional: conditionalFormatSchema,
      sparkline: { anyOf: [bool, enumOf('line', 'column', 'winLoss')] },
      numberFormat: str(),
      scrollRow: int({ minimum: 0 }),
      rowHeight: num({ exclusiveMinimum: 0 }),
    },
    ['rows', 'values'],
  ),
};
