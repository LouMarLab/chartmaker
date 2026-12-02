/**
 * Hand-written JSON Schema (draft 2020-12 compatible subset, validated with Ajv) for {@link ChartSpec}.
 * Kept next to the TypeScript types; `chart.test.ts` validates every sample spec against it and checks that
 * unknown properties are rejected, so the two cannot drift silently.
 *
 * @packageDocumentation
 */
import { CHART_SPEC_VERSION } from './spec.js';
import { PICTURE_FILL_MAX_CHARS } from './style.js';
import { familyOptionSchemas } from './schema-families.js';
import { threeDOptionSchema } from './schema-three-d.js';

/** A JSON Schema node (structural; Ajv does the real checking). */
export type JsonSchema = { [keyword: string]: unknown };

const str = (extra: JsonSchema = {}): JsonSchema => ({ type: 'string', ...extra });
const num = (extra: JsonSchema = {}): JsonSchema => ({ type: 'number', ...extra });
const bool: JsonSchema = { type: 'boolean' };
const ref = (name: string): JsonSchema => ({ $ref: `#/$defs/${name}` });
const enumOf = (...values: string[]): JsonSchema => ({ enum: values });
const arr = (items: JsonSchema, extra: JsonSchema = {}): JsonSchema => ({ type: 'array', items, ...extra });
const obj = (properties: Record<string, JsonSchema>, required: string[] = [], additional = false): JsonSchema => ({
  type: 'object',
  properties,
  ...(required.length ? { required } : {}),
  additionalProperties: additional,
});
const oneOrMany = (s: JsonSchema): JsonSchema => ({ anyOf: [s, arr(s)] });
const cell: JsonSchema = { type: ['number', 'string', 'boolean', 'null'] };
const axisValue: JsonSchema = { type: ['number', 'string'] };
const fieldRef = str({ minLength: 1 });
const curve = enumOf('linear', 'smooth', 'monotone', 'step', 'stepBefore', 'stepAfter', 'stepMiddle');
const exactCurve = enumOf('linear', 'step', 'stepBefore', 'stepAfter', 'stepMiddle');
const aggregateOp = enumOf('sum', 'mean', 'min', 'max', 'count', 'first', 'last', 'median');

const defs: Record<string, JsonSchema> = {
  gradientStop: obj({ offset: num({ minimum: 0, maximum: 1 }), color: str(), opacity: num() }, ['offset', 'color']),
  fill: {
    anyOf: [
      str(),
      obj({ type: { const: 'solid' }, color: str(), opacity: num() }, ['type', 'color']),
      obj({ type: { const: 'linear' }, angle: num(), stops: arr(ref('gradientStop')) }, ['type', 'stops']),
      obj(
        { type: { const: 'radial' }, cx: num(), cy: num(), r: num(), stops: arr(ref('gradientStop')) },
        ['type', 'stops'],
      ),
      obj(
        {
          type: { const: 'pattern' },
          pattern: enumOf(
            'diagonal', 'diagonalReverse', 'crosshatch', 'horizontal', 'vertical', 'grid', 'dots',
            'pct5', 'pct10', 'pct20', 'pct25', 'pct30', 'pct40', 'pct50', 'pct60', 'pct70', 'pct75', 'pct80', 'pct90',
            'horz', 'vert', 'ltHorz', 'ltVert', 'dkHorz', 'dkVert', 'narHorz', 'narVert', 'dashHorz', 'dashVert',
            'cross', 'dnDiag', 'upDiag', 'ltDnDiag', 'ltUpDiag', 'dkDnDiag', 'dkUpDiag', 'wdDnDiag', 'wdUpDiag',
            'dashDnDiag', 'dashUpDiag', 'diagCross', 'smCheck', 'lgCheck', 'smGrid', 'lgGrid', 'dotGrid',
            'smConfetti', 'lgConfetti', 'horzBrick', 'diagBrick', 'solidDmnd', 'openDmnd', 'dotDmnd', 'plaid',
            'sphere', 'weave', 'divot', 'shingle', 'wave', 'trellis', 'zigZag',
          ),
          foreground: str(),
          background: str(),
          size: num({ exclusiveMinimum: 0 }),
          strokeWidth: num(),
        },
        ['type', 'pattern', 'foreground'],
      ),
      obj({ type: { const: 'none' } }, ['type']),
      obj(
        { type: { const: 'rectangular' }, origin: enumOf('center', 'topLeft', 'topRight', 'bottomLeft', 'bottomRight'), stops: arr(ref('gradientStop')) },
        ['type', 'stops'],
      ),
      obj({ type: { const: 'path' }, stops: arr(ref('gradientStop')) }, ['type', 'stops']),
      obj(
        {
          type: { const: 'texture' },
          texture: enumOf(
            'papyrus', 'canvas', 'denim', 'wovenMat', 'waterDroplets', 'paperBag', 'fishFossil', 'sand', 'greenMarble',
            'whiteMarble', 'brownMarble', 'granite', 'newsprint', 'recycledPaper', 'parchment', 'stationery',
            'blueTissuePaper', 'pinkTissuePaper', 'purpleMesh', 'bouquet', 'cork', 'walnut', 'oak', 'mediumWood',
          ),
          scale: num({ exclusiveMinimum: 0, maximum: 10 }),
          offsetX: num(),
          offsetY: num(),
          transparency: num({ minimum: 0, maximum: 1 }),
        },
        ['type', 'texture'],
      ),
      obj(
        {
          type: { const: 'picture' },
          // Embedded pictures only (never fetched from a URL), at most 256 KB of data URL; in the tab only, never in a
          // saved definition (A-150: the definition validators refuse it).
          src: str({ pattern: '^data:image/(png|jpeg|gif|webp);base64,', maxLength: PICTURE_FILL_MAX_CHARS }),
          ref: str({ pattern: '^pic-[0-9a-z-]{1,40}$' }),
          width: num({ exclusiveMinimum: 0 }),
          height: num({ exclusiveMinimum: 0 }),
          name: str(),
          mode: enumOf('stretch', 'stack', 'stackScale', 'tile'),
          unitsPerPicture: num({ exclusiveMinimum: 0 }),
          tile: obj({
            offsetX: num(),
            offsetY: num(),
            scaleX: num({ exclusiveMinimum: 0, maximum: 1000 }),
            scaleY: num({ exclusiveMinimum: 0, maximum: 1000 }),
            align: enumOf('topLeft', 'top', 'topRight', 'left', 'center', 'right', 'bottomLeft', 'bottom', 'bottomRight'),
            mirror: enumOf('none', 'horizontal', 'vertical', 'both'),
          }),
          transparency: num({ minimum: 0, maximum: 1 }),
        },
        ['type', 'width', 'height'],
      ),
    ],
  },
  stroke: obj({
    color: str(),
    width: num({ minimum: 0 }),
    dash: { anyOf: [enumOf('solid', 'dot', 'dash', 'dashDot', 'longDash', 'longDashDot'), arr(num())] },
    cap: enumOf('butt', 'round', 'square'),
    join: enumOf('miter', 'round', 'bevel'),
    opacity: num({ minimum: 0, maximum: 1 }),
    visible: bool,
    startArrow: ref('arrow'),
    endArrow: ref('arrow'),
    compound: enumOf('simple', 'double', 'thickThin', 'thinThick', 'triple'),
  }),
  arrow: obj(
    {
      type: enumOf('none', 'arrow', 'open', 'stealth', 'diamond', 'oval'),
      width: enumOf('sm', 'med', 'lg'),
      length: enumOf('sm', 'med', 'lg'),
    },
    ['type'],
  ),
  marker: obj({
    shape: enumOf('none', 'auto', 'circle', 'square', 'diamond', 'triangle', 'triangleDown', 'x', 'plus', 'star', 'dash'),
    size: num({ minimum: 0 }),
    fill: ref('fill'),
    stroke: ref('stroke'),
  }),
  font: obj({
    family: str(),
    size: num({ exclusiveMinimum: 0 }),
    weight: { anyOf: [num({ minimum: 1, maximum: 1000 }), enumOf('normal', 'bold')] },
    color: str(),
    style: enumOf('normal', 'italic'),
    tabularNumbers: bool,
    underline: enumOf(
      'none', 'single', 'words', 'double', 'heavy', 'dotted', 'dottedHeavy', 'dash', 'dashHeavy', 'dashLong',
      'dashLongHeavy', 'dotDash', 'dotDashHeavy', 'dotDotDash', 'dotDotDashHeavy', 'wavy', 'wavyHeavy', 'wavyDouble',
    ),
    underlineColor: str(),
    strike: enumOf('none', 'single', 'double'),
    baselineShift: num({ minimum: -100, maximum: 100 }),
    caps: enumOf('none', 'small', 'all'),
    letterSpacing: num({ minimum: -20, maximum: 100 }),
    kerningMin: num({ minimum: 0 }),
  }),
  manualLayout: obj({
    x: num(),
    y: num(),
    w: num({ minimum: 0 }),
    h: num({ minimum: 0 }),
    lockAspect: bool,
  }),
  textOptions: obj({
    fill: ref('fill'),
    outline: ref('stroke'),
    shadow: obj({ color: str(), dx: num(), dy: num(), blur: num({ minimum: 0 }), opacity: num() }),
    glow: obj({ color: str(), size: num({ minimum: 0 }), opacity: num({ minimum: 0, maximum: 1 }) }),
    softEdge: num({ minimum: 0 }),
    reflection: obj({ opacity: num({ minimum: 0, maximum: 1 }), distance: num({ minimum: 0 }) }),
    verticalAlign: enumOf('top', 'middle', 'bottom', 'topCentered', 'middleCentered', 'bottomCentered'),
    direction: enumOf('horizontal', 'rotate90', 'rotate270', 'stacked'),
    angle: num({ minimum: -90, maximum: 90 }),
    wrap: bool,
    margins: ref('spacing'),
  }),
  spacing: {
    anyOf: [num(), obj({ top: num(), right: num(), bottom: num(), left: num() })],
  },
  style: obj({
    fill: ref('fill'),
    stroke: ref('stroke'),
    marker: ref('marker'),
    font: ref('font'),
    opacity: num({ minimum: 0, maximum: 1 }),
    cornerRadius: num({ minimum: 0 }),
    shadow: obj({
      color: str(),
      dx: num(),
      dy: num(),
      blur: num({ minimum: 0 }),
      opacity: num(),
      type: enumOf('outer', 'inner', 'perspective'),
      preset: str(),
      scaleY: num({ minimum: -1, maximum: 1 }),
      skewX: num({ minimum: -80, maximum: 80 }),
    }),
    glow: obj({ color: str(), size: num({ minimum: 0 }), opacity: num({ minimum: 0, maximum: 1 }) }),
    softEdge: num({ minimum: 0 }),
    padding: ref('spacing'),
    margin: ref('spacing'),
    visible: bool,
    text: ref('textOptions'),
  }),
  title: {
    anyOf: [
      str(),
      obj(
        {
          text: str(),
          visible: bool,
          style: ref('style'),
          align: enumOf('start', 'center', 'end'),
          overlay: bool,
          runs: arr(obj({ text: str(), font: ref('font') }, ['text'])),
          layout: ref('manualLayout'),
        },
        ['text'],
      ),
    ],
  },
  gridline: { anyOf: [bool, obj({ visible: bool, style: ref('stroke') })] },
  axis: obj({
    visible: bool,
    type: enumOf('auto', 'linear', 'log', 'date', 'category', 'band'),
    logBase: num({ exclusiveMinimum: 1 }),
    baseUnit: enumOf('day', 'week', 'month', 'quarter', 'year'),
    reverse: bool,
    min: { type: ['number', 'string', 'null'] },
    max: { type: ['number', 'string', 'null'] },
    majorUnit: num({ exclusiveMinimum: 0 }),
    minorUnit: num({ exclusiveMinimum: 0 }),
    crossesAt: axisValue,
    displayUnits: enumOf(
      'none', 'hundreds', 'thousands', 'tenThousands', 'hundredThousands', 'millions', 'tenMillions',
      'hundredMillions', 'billions', 'trillions',
    ),
    showDisplayUnitsLabel: bool,
    displayUnitsLabel: str(),
    numberFormat: str(),
    title: ref('title'),
    labels: obj({
      visible: bool,
      rotation: { anyOf: [num({ minimum: -90, maximum: 90 }), { const: 'auto' }] },
      interval: { anyOf: [num({ minimum: 1 }), { const: 'auto' }] },
      overlap: enumOf('auto', 'rotate', 'stagger', 'wrap', 'hide', 'none'),
      position: enumOf('nextTo', 'high', 'low', 'none'),
      offset: num(),
      style: ref('style'),
    }),
    majorTickMark: enumOf('none', 'inside', 'outside', 'cross'),
    minorTickMark: enumOf('none', 'inside', 'outside', 'cross'),
    gridlines: obj({ major: ref('gridline'), minor: ref('gridline') }),
    line: ref('stroke'),
    categoryPosition: enumOf('between', 'onTicks'),
    tickMarkInterval: num({ minimum: 1 }),
    numberFormatLinked: bool,
  }),
  legend: obj({
    visible: bool,
    position: enumOf(
      'top', 'bottom', 'left', 'right', 'topLeft', 'topRight', 'bottomLeft', 'bottomRight', 'insideTopLeft',
      'insideTopRight', 'insideBottomLeft', 'insideBottomRight', 'custom',
    ),
    x: num({ minimum: 0, maximum: 1 }),
    y: num({ minimum: 0, maximum: 1 }),
    overlay: bool,
    order: arr(str()),
    hidden: arr(str()),
    labels: { type: 'object', additionalProperties: str() },
    reverse: bool,
    title: str(),
    style: ref('style'),
    entryStyles: { type: 'object', additionalProperties: ref('style') },
    layout: ref('manualLayout'),
  }),
  dataLabels: obj({
    visible: bool,
    contents: arr(enumOf('value', 'seriesName', 'categoryName', 'xValue', 'percentage', 'field', 'bubbleSize')),
    field: fieldRef,
    separator: str(),
    position: enumOf('auto', 'center', 'insideEnd', 'insideBase', 'outsideEnd', 'above', 'below', 'left', 'right'),
    numberFormat: str(),
    percentFormat: str(),
    leaderLines: bool,
    overlap: enumOf('hide', 'leader', 'allow'),
    showLegendKey: bool,
    only: enumOf('all', 'first', 'last', 'minMax'),
    shape: enumOf('rect', 'roundRect', 'ellipse', 'wedgeRect', 'wedgeRoundRect', 'wedgeEllipse', 'lineCallout'),
    style: ref('style'),
    layout: ref('manualLayout'),
  }),
  trendline: obj(
    {
      type: enumOf('linear', 'exponential', 'logarithmic', 'polynomial', 'power', 'movingAverage'),
      order: { type: 'integer', minimum: 2, maximum: 6 },
      period: { type: 'integer', minimum: 2 },
      forward: num({ minimum: 0 }),
      backward: num({ minimum: 0 }),
      intercept: num(),
      showEquation: bool,
      showRSquared: bool,
      name: str(),
      legend: bool,
      style: ref('style'),
    },
    ['type'],
  ),
  errorBar: obj(
    {
      type: enumOf('fixed', 'percentage', 'stdev', 'stderr', 'custom'),
      value: num({ minimum: 0 }),
      plusField: fieldRef,
      minusField: fieldRef,
      direction: enumOf('both', 'plus', 'minus'),
      endStyle: enumOf('cap', 'noCap'),
      capWidth: num({ minimum: 0 }),
      center: enumOf('mean', 'point'),
      style: ref('style'),
    },
    ['type'],
  ),
  pointMatch: obj({ x: axisValue, index: { type: 'integer', minimum: 0 } }),
  series: obj(
    {
      key: str(),
      label: str(),
      type: str(),
      yAxis: enumOf('primary', 'secondary'),
      xAxis: enumOf('primary', 'secondary'),
      hidden: bool,
      curve,
      markers: bool,
      style: ref('style'),
      dataLabels: ref('dataLabels'),
      trendlines: arr(ref('trendline')),
      errorBars: obj({ x: ref('errorBar'), y: ref('errorBar') }),
      points: arr(
        obj(
          {
            match: ref('pointMatch'),
            style: ref('style'),
            dataLabel: ref('dataLabels'),
            explosion: num({ minimum: 0, maximum: 400 }),
            secondPlot: bool,
            total: bool,
          },
          ['match'],
        ),
      ),
    },
    ['key'],
  ),
  referenceLabel: {
    anyOf: [str(), obj({ text: str(), position: enumOf('start', 'center', 'end'), style: ref('style') }, ['text'])],
  },
  transform: {
    anyOf: [
      obj(
        {
          type: { const: 'filter' },
          field: fieldRef,
          op: enumOf('==', '!=', '<', '<=', '>', '>=', 'in', 'notIn', 'between', 'isNull', 'notNull'),
          value: { anyOf: [cell, arr(cell)] },
        },
        ['type', 'field', 'op'],
      ),
      obj(
        { type: { const: 'sort' }, by: oneOrMany(fieldRef), order: enumOf('ascending', 'descending') },
        ['type', 'by'],
      ),
      obj(
        { type: { const: 'cumulative' }, field: fieldRef, as: str(), groupBy: arr(fieldRef), orderBy: fieldRef },
        ['type', 'field'],
      ),
      obj(
        {
          type: { const: 'rolling' },
          field: fieldRef,
          window: { type: 'integer', minimum: 1 },
          op: enumOf('mean', 'sum', 'min', 'max'),
          as: str(),
          groupBy: arr(fieldRef),
          orderBy: fieldRef,
          partial: bool,
        },
        ['type', 'field', 'window'],
      ),
      obj({ type: { const: 'shareOfTotal' }, field: fieldRef, as: str(), groupBy: arr(fieldRef) }, ['type', 'field']),
      obj(
        { type: { const: 'ratio' }, numerator: fieldRef, denominator: fieldRef, as: str() },
        ['type', 'numerator', 'denominator', 'as'],
      ),
      obj({ type: { const: 'difference' }, a: fieldRef, b: fieldRef, as: str() }, ['type', 'a', 'b', 'as']),
      obj(
        {
          type: { const: 'bin' },
          field: fieldRef,
          binWidth: num({ exclusiveMinimum: 0 }),
          binCount: { type: 'integer', minimum: 1 },
          as: arr(str(), { minItems: 2, maxItems: 2 }),
        },
        ['type', 'field'],
      ),
      obj(
        {
          type: { const: 'aggregate' },
          groupBy: arr(fieldRef),
          measures: arr(obj({ field: fieldRef, op: aggregateOp, as: str() }, ['op', 'as'])),
        },
        ['type', 'groupBy', 'measures'],
      ),
      obj(
        {
          type: { const: 'stack' },
          field: fieldRef,
          groupBy: fieldRef,
          stackBy: fieldRef,
          offset: enumOf('zero', 'expand'),
          as: arr(str(), { minItems: 2, maxItems: 2 }),
        },
        ['type', 'field', 'groupBy'],
      ),
      obj(
        {
          type: { const: 'downsample' },
          method: { const: 'lttb' },
          x: fieldRef,
          y: fieldRef,
          threshold: { type: 'integer', minimum: 3 },
          groupBy: fieldRef,
        },
        ['type', 'method', 'x', 'y', 'threshold'],
      ),
    ],
  },
};

const axisId = enumOf('x', 'y', 'x2', 'y2');
const layer = enumOf('above', 'below');

/** JSON Schema for `ChartSpec` (specVersion 1). */
export const chartSpecSchema: JsonSchema = {
  $id: 'https://chartmaker.local/schemas/chart-spec-v1.json',
  title: 'ChartSpec',
  type: 'object',
  required: ['specVersion', 'id', 'type', 'encodings'],
  additionalProperties: false,
  $defs: defs,
  properties: {
    specVersion: { const: CHART_SPEC_VERSION },
    id: str({ minLength: 1 }),
    name: str(),
    title: ref('title'),
    subtitle: ref('title'),
    type: str({ minLength: 1 }),
    variant: enumOf('standard', 'clustered', 'stacked', 'stacked100'),
    encodings: obj({
      x: fieldRef,
      y: oneOrMany(fieldRef),
      y2: oneOrMany(fieldRef),
      series: fieldRef,
      size: fieldRef,
      color: fieldRef,
      facet: fieldRef,
      label: fieldRef,
      tooltip: arr(fieldRef),
      open: fieldRef,
      high: fieldRef,
      low: fieldRef,
      close: fieldRef,
      volume: fieldRef,
      start: fieldRef,
      end: fieldRef,
      hierarchy: arr(fieldRef),
      source: fieldRef,
      target: fieldRef,
      xGroup: fieldRef,
      aggregate: aggregateOp,
    }),
    series: arr(ref('series')),
    transforms: arr(ref('transform')),
    axes: obj({ x: ref('axis'), y: ref('axis'), x2: ref('axis'), y2: ref('axis') }),
    legend: ref('legend'),
    dataLabels: ref('dataLabels'),
    dataTable: obj({
      visible: bool,
      showLegendKeys: bool,
      horizontalBorders: bool,
      verticalBorders: bool,
      outline: bool,
      numberFormat: str(),
      style: ref('style'),
    }),
    lines: obj({
      upDownBars: obj({ visible: bool, gapWidth: num({ minimum: 0 }), up: ref('style'), down: ref('style') }),
      highLowLines: obj({ visible: bool, style: ref('stroke') }),
      dropLines: obj({ visible: bool, style: ref('stroke') }),
      seriesLines: obj({ visible: bool, style: ref('stroke') }),
    }),
    emptyCells: enumOf('gap', 'zero', 'connect'),
    switchRowColumn: bool,
    sort: obj(
      { by: enumOf('x', 'value', 'label'), order: enumOf('ascending', 'descending'), series: str() },
      ['by'],
    ),
    filters: obj({ hiddenSeries: arr(str()), hiddenCategories: arr(axisValue) }),
    referenceLines: arr(
      obj(
        {
          id: str(),
          axis: axisId,
          value: {
            anyOf: [
              axisValue,
              obj({ aggregate: enumOf('mean', 'median', 'min', 'max', 'sum'), series: str() }, ['aggregate']),
            ],
          },
          label: ref('referenceLabel'),
          style: ref('style'),
          layer,
        },
        ['axis', 'value'],
      ),
    ),
    referenceBands: arr(
      obj(
        { id: str(), axis: axisId, from: axisValue, to: axisValue, label: ref('referenceLabel'), style: ref('style'), layer },
        ['axis', 'from', 'to'],
      ),
    ),
    annotations: arr(
      obj(
        {
          id: str({ minLength: 1 }),
          kind: enumOf('text', 'callout', 'arrow', 'marker'),
          text: str(),
          target: {
            anyOf: [
              obj({
                x: axisValue,
                series: str(),
                y: num(),
                match: { type: 'object', additionalProperties: cell },
              }),
              obj(
                { position: obj({ x: num(), y: num() }, ['x', 'y']), units: enumOf('fraction', 'px') },
                ['position'],
              ),
            ],
          },
          dx: num(),
          dy: num(),
          style: ref('style'),
        },
        ['id', 'kind', 'target'],
      ),
    ),
    options: obj(
      {
        bar: obj({
          gapWidth: num({ minimum: 0, maximum: 500 }),
          overlap: num({ minimum: -100, maximum: 100 }),
          depth: num({ minimum: 0 }),
          varyColors: bool,
          invertIfNegative: bool,
          invertColor: str(),
        }),
        line: obj({ curve, markers: bool }),
        area: obj({ curve }),
        scatter: obj({ lines: enumOf('none', 'straight', 'smooth'), markers: bool }),
        shadedGap: obj({
          a: str(),
          b: str(),
          aboveColor: str(),
          belowColor: str(),
          aboveLabel: str(),
          belowLabel: str(),
          bandOpacity: num({ minimum: 0, maximum: 1 }),
          curve: exactCurve,
          curveA: exactCurve,
          curveB: exactCurve,
          markers: bool,
          lastPointLabel: {
            anyOf: [
              bool,
              obj({
                visible: bool,
                mode: enumOf('b-a', 'a-b'),
                percentOf: enumOf('a', 'b'),
                numberFormat: str(),
                percentFormat: str(),
                style: ref('style'),
              }),
            ],
          },
          gapBars: {
            anyOf: [
              bool,
              obj({
                visible: bool,
                mode: enumOf('b-a', 'a-b'),
                positiveColor: str(),
                negativeColor: str(),
                opacity: num({ minimum: 0, maximum: 1 }),
                gapWidth: num({ minimum: 0 }),
              }),
            ],
          },
        }),
        ...familyOptionSchemas,
        threeD: threeDOptionSchema,
      },
      [],
      true,
    ),
    style: obj({
      theme: str(),
      palette: { anyOf: [str(), arr(str(), { minItems: 1 })] },
      chartArea: ref('style'),
      plotArea: ref('style'),
      font: ref('font'),
      series: ref('style'),
      chartStyle: str(),
      plotAreaLayout: ref('manualLayout'),
    }),
    interaction: obj({
      tooltip: obj({ enabled: bool, fields: arr(fieldRef), showSource: bool, shared: bool, numberFormat: str() }),
      crosshair: { anyOf: [bool, enumOf('x', 'y', 'xy')] },
      zoom: obj({ enabled: bool, axis: enumOf('x', 'y', 'xy'), wheel: bool, drag: bool }),
      brush: obj({ enabled: bool, axis: { const: 'x' } }),
      crossFilter: obj({ enabled: bool, fields: arr(fieldRef) }),
      legendToggle: bool,
      keyboard: bool,
    }),
    renderer: enumOf('auto', 'svg', 'canvas'),
    sparkline: bool,
    accessibility: obj({ title: str(), description: str(), distinctPatterns: bool }),
    seriesOrder: arr(str()),
  },
};
