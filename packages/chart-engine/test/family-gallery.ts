/**
 * The stream-3 gallery: one entry per family / variant with its synthetic data. Used by the SVG snapshot tests
 * (`families.test.ts`) and for visual checks.
 */
import type { ChartSpec, DataTable } from '@chartmaker/contracts';
import * as F from './family-fixtures.js';
import { teamQuarters as teamQuartersData } from './fixtures.js';
import { workbookPresets as W } from '../src/families/presets.js';

/** [name, spec, data]. */
export type GalleryEntry = [string, ChartSpec, DataTable];

function spec(id: string, over: Partial<ChartSpec>): ChartSpec {
  return { specVersion: 1, id, type: 'column', encodings: {}, ...over };
}

/** Synthetic 8 × 4 px PNG (blue | orange halves) for picture-fill entries. */
const H2_PICTURE = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAgAAAAECAIAAAA8r+mnAAAAFUlEQVR42mNQrX0AR+9yteGIgXoSAHjrMIFEeh1BAAAAAElFTkSuQmCC';

export const familyGallery: GalleryEntry[] = [
  ['pie', spec('pie', { type: 'pie', title: 'Hours by trade family', encodings: { x: 'family', y: 'hours' }, dataLabels: { visible: true, contents: ['percentage'] } }), F.familyShares()],
  [
    'pie-exploded',
    spec('pie-exploded', {
      type: 'pie',
      encodings: { x: 'family', y: 'hours' },
      options: { pie: { firstSliceAngle: 90 } },
      series: [{ key: 'hours', points: [{ match: { x: 'Steel' }, explosion: 15 }] }],
      dataLabels: { visible: true, contents: ['categoryName', 'value'], position: 'outsideEnd' },
      legend: { visible: false },
    }),
    F.familyShares(),
  ],
  ['doughnut', spec('doughnut', { type: 'doughnut', encodings: { x: 'family', y: ['plan', 'hours'] }, options: { pie: { holeSize: 50 } }, dataLabels: { visible: true, contents: ['percentage'] }, legend: { position: 'right' } }), F.familyShares()],
  ['pie-of-pie', spec('pie-of-pie', { type: 'pieOfPie', encodings: { x: 'family', y: 'hours' }, options: { pie: { splitBy: 'position', splitValue: 3 } }, dataLabels: { visible: true, contents: ['percentage'] } }), F.familyShares()],
  ['bar-of-pie', spec('bar-of-pie', { type: 'barOfPie', encodings: { x: 'family', y: 'hours' }, options: { pie: { splitBy: 'percent', splitValue: 10, secondPlotSize: 90 } }, dataLabels: { visible: true, contents: ['value'] } }), F.familyShares()],

  ['bubble', spec('bubble', { type: 'bubble', encodings: { x: 'rate', y: 'capacity', size: 'backlog', series: 'hull' }, axes: { x: { title: 'Recent rate' }, y: { title: 'Capacity' } } }), F.bubbleData()],
  ['bubble-width-negative', spec('bubble-width-negative', { type: 'bubble', encodings: { x: 'rate', y: 'capacity', size: 'backlog', series: 'hull' }, options: { bubble: { sizeRepresents: 'width', showNegative: true, scale: 70, shaded: true } } }), F.bubbleData()],
  ['radar-lines', spec('radar-lines', { type: 'radar', encodings: { x: 'metric', y: 'score', series: 'team' } }), F.radarData()],
  ['radar-markers', spec('radar-markers', { type: 'radar', encodings: { x: 'metric', y: 'score', series: 'team' }, options: { radar: { style: 'markers', gridShape: 'circle' } } }), F.radarData()],
  ['radar-filled', spec('radar-filled', { type: 'radar', encodings: { x: 'metric', y: 'score', series: 'team' }, options: { radar: { style: 'filled' } } }), F.radarData()],
  ['heatmap', spec('heatmap', { type: 'heatmap', title: 'Actual / planned by team and week', encodings: { x: 'week', y: 'ratio', series: 'team' }, options: { heatmap: { colorScale: 'diverging', midpoint: 1, numberFormat: '0%', cellLabels: true } } }), F.teamWeekMatrix()],
  ['heatmap-bands', spec('heatmap-bands', { type: 'heatmap', encodings: { x: 'week', y: 'gap', series: 'team' }, options: { heatmap: { colorScale: 'bands', bandUnit: 50 } } }), F.teamWeekMatrix()],
  ['severity-heatmap', spec('severity-heatmap', { type: 'severityHeatmap', encodings: { x: 'team', y: 'severity', series: 'check' } }), F.severityMatrix()],
  ['contour', spec('contour', { type: 'contour', encodings: { x: 'x', y: 'z', series: 'y' }, axes: { x: { labels: { interval: 2 } } } }), F.surfaceGrid()],
  ['contour-wireframe', spec('contour-wireframe', { type: 'contour', encodings: { x: 'x', y: 'z', series: 'y' }, options: { contour: { filled: false, majorUnit: 10 } } }), F.surfaceGrid()],
  ['calendar-heatmap', spec('calendar-heatmap', { type: 'calendarHeatmap', title: 'Daily hours 2026', encodings: { x: 'date', y: 'hours' } }), F.dailyHours()],

  ['stock-ohlc-volume', spec('stock-ohlc-volume', { type: 'stock', encodings: { x: 'date', open: 'open', high: 'high', low: 'low', close: 'close', volume: 'volume' }, axes: { x: { baseUnit: 'day' } } }), F.stockData()],
  ['stock-hlc', spec('stock-hlc', { type: 'stock', encodings: { x: 'date', high: 'high', low: 'low', close: 'close' }, options: { stock: { kind: 'hlc' } } }), F.stockData()],
  ['histogram', spec('histogram', { type: 'histogram', title: 'Activity durations', encodings: { y: 'hours' }, axes: { x: { title: 'Hours' } } }), F.durations()],
  ['histogram-overflow', spec('histogram-overflow', { type: 'histogram', encodings: { y: 'hours' }, options: { histogram: { binWidth: 5, underflow: 15, overflow: 50 } }, dataLabels: { visible: true } }), F.durations()],
  ['pareto', spec('pareto', { type: 'pareto', title: 'Delay reasons', encodings: { x: 'reason', y: 'hours' } }), F.durations()],
  ['box-whisker', spec('box-whisker', { type: 'boxWhisker', encodings: { x: 'team', y: 'hours' }, options: { boxWhisker: { showMeanLine: true } } }), F.durations()],
  ['box-whisker-inner', spec('box-whisker-inner', { type: 'boxWhisker', encodings: { y: 'hours', series: 'team' }, options: { boxWhisker: { quartileMethod: 'inclusive', showInnerPoints: true, jitter: 0.6 } } }), F.durations()],
  ['waterfall', spec('waterfall', { type: 'waterfall', title: 'Plan to forecast bridge', encodings: { x: 'step', y: 'delta' }, options: { waterfall: { totalField: 'isTotal' } }, dataLabels: { visible: true } }), F.bridge()],
  ['funnel', spec('funnel', { type: 'funnel', encodings: { x: 'stage', y: 'count' }, options: { funnel: { labels: 'percentOfFirst' } } }), F.funnelStages()],

  ['treemap', spec('treemap', { type: 'treemap', title: 'Hours by hull, family and team', encodings: { hierarchy: ['hull', 'family', 'team'], y: 'hours' } }), F.hierarchyHours()],
  ['treemap-banner', spec('treemap-banner', { type: 'treemap', encodings: { hierarchy: ['hull', 'family'], y: 'hours' }, options: { treemap: { labels: 'banner', padding: 2 } } }), F.hierarchyHours()],
  ['sunburst', spec('sunburst', { type: 'sunburst', encodings: { hierarchy: ['hull', 'family', 'team'], y: 'hours' }, options: { sunburst: { holeSize: 25 } } }), F.hierarchyHours()],
  ['sankey', spec('sankey', { type: 'sankey', title: 'Hours: hull → family → team', encodings: { hierarchy: ['hull', 'family', 'team'], y: 'hours' } }), F.hierarchyHours()],
  ['marimekko', spec('marimekko', { type: 'marimekko', encodings: { x: 'hull', series: 'family', y: 'hours' } }), F.hierarchyHours()],

  [
    's-curve-forecast',
    spec('s-curve-forecast', {
      type: 'sCurve',
      title: 'Cumulative hours with forecast to completion',
      encodings: { x: 'week', y: ['planned', 'actual'] },
      options: { sCurve: { cumulative: true, recentPeriods: 4, chosenRate: 520, cone: { visible: true } } },
      axes: { y: { numberFormat: '#,##0' } },
    }),
    F.weeklyCumulative(),
  ],
  ['variance-bars', spec('variance-bars', { type: 'variance', encodings: { x: 'family', y: ['plan', 'hours'] } }), F.familyShares()],
  ['variance-arrows', spec('variance-arrows', { type: 'variance', encodings: { x: 'family', y: ['plan', 'hours'] }, options: { variance: { display: 'arrows', polarity: 'lowerIsBetter' } } }), F.familyShares()],
  ['dumbbell', spec('dumbbell', { type: 'dumbbell', encodings: { x: 'family', y: ['plan', 'hours'] } }), F.familyShares()],
  ['lollipop', spec('lollipop', { type: 'lollipop', encodings: { x: 'family', y: 'hours' }, sort: { by: 'value', order: 'descending' }, dataLabels: { visible: true } }), F.familyShares()],
  ['bullet', spec('bullet', { type: 'bullet', encodings: { x: 'family', y: 'hours' }, options: { bullet: { ranges: [1500, 3000, 4500], target: 'plan' } } }), F.familyShares()],
  [
    'capacity-demand',
    spec('capacity-demand', {
      type: 'capacityDemand',
      title: 'Planned demand, rebalanced plan and capacity',
      encodings: { x: 'quarter', y: ['demand', 'rebalanced', 'capacity'], y2: 'backlog' },
      options: { capacityDemand: { shadeArea: true } },
      axes: { y: { title: 'Hours per quarter' }, y2: { title: 'Backlog' } },
    }),
    F.capacityQuarters(),
  ],
  ['slope', spec('slope', { type: 'slope', encodings: { x: 'quarter', y: 'hours', series: 'team' }, filters: { hiddenCategories: ['2026-Q2', '2026-Q3'] } }), teamQuartersData()],
  ['control-chart', spec('control-chart', { type: 'controlChart', title: 'Hours per activity (XmR)', encodings: { x: 'week', y: 'value' }, options: { controlChart: { rules: 'nelson' } } }), F.controlSeries()],

  [
    'gantt',
    spec('gantt', {
      type: 'gantt',
      title: 'Activities',
      encodings: { x: 'activity', start: 'start', end: 'finish' },
      options: { gantt: { remainingStart: 'remStart', remainingEnd: 'remFinish', float: 'float', milestone: 'milestone', group: 'wbs', dataDate: '2026-03-23' } },
    }),
    F.activities(),
  ],
  ['sparkline-line', spec('sparkline-line', { type: 'sparkline', encodings: { x: 'week', y: 'planned' }, options: { sparkline: { markers: { high: true, low: true, last: true } } } }), F.weeklyCumulative()],
  ['sparkline-winloss', spec('sparkline-winloss', { type: 'sparkline', encodings: { x: 'step', y: 'delta' }, options: { sparkline: { kind: 'winLoss' } } }), F.bridge()],
  ['kpi', spec('kpi', { type: 'kpi', encodings: { x: 'week', y: 'actual' }, options: { kpi: { label: 'Actual hours this week', thresholds: { good: 450, bad: 300 } } } }), F.weeklyCumulative(26, 18)],
  [
    'table',
    spec('table', {
      type: 'table',
      encodings: {},
      options: {
        table: {
          columns: [
            { field: 'family', label: 'Family' },
            { field: 'plan', label: 'Plan', numberFormat: '#,##0', conditional: { type: 'dataBar' } },
            { field: 'hours', label: 'Hours', numberFormat: '#,##0', conditional: { type: 'colorScale' } },
            { field: 'hours', label: 'Trend', conditional: { type: 'iconSet', icons: 'arrows3', iconOnly: true } },
          ],
          totals: true,
        },
      },
    }),
    F.familyShares(),
  ],
  [
    'pivot',
    spec('pivot', {
      type: 'pivot',
      encodings: { y: 'hours' },
      options: { pivot: { rows: ['hull', 'family'], columns: 'team', values: 'hours', subtotals: true, sparkline: true, conditional: { type: 'colorScale', colors: ['#ffffff', '#63BE7B'] } } },
    }),
    F.hierarchyHours(),
  ],
  ['small-multiples', spec('small-multiples', { type: 'line', title: 'Weekly hours by team', encodings: { x: 'week', y: 'gap', facet: 'team' }, options: { facet: { columns: 3 } } }), F.teamWeekMatrix()],
  ['small-multiples-independent', spec('small-multiples-independent', { type: 'column', encodings: { x: 'week', y: 'ratio', facet: 'team' }, options: { facet: { scales: 'independent', columns: 2 } } }), F.teamWeekMatrix(6)],

  ['multi-level-categories', spec('multi-level-categories', { type: 'column', encodings: { x: 'family', xGroup: 'hull', y: 'hours' } }), F.hierarchyHours()],
  ['invert-if-negative', spec('invert-if-negative', { type: 'column', encodings: { x: 'step', y: 'delta' }, options: { bar: { invertIfNegative: true } }, filters: { hiddenCategories: ['Plan', 'Subtotal', 'Forecast'] } }), F.bridge()],
  [
    'excel-patterns',
    spec('excel-patterns', {
      type: 'column',
      encodings: { x: 'family', y: ['plan', 'hours'] },
      series: [
        { key: 'plan', style: { fill: { type: 'pattern', pattern: 'wdUpDiag', foreground: '#1f4e79', background: '#ffffff' }, stroke: { color: '#1f4e79', width: 1 } } },
        { key: 'hours', style: { fill: { type: 'pattern', pattern: 'smCheck', foreground: '#c00000', background: '#fde9e7' }, glow: { color: '#ffc000', size: 4 } } },
      ],
    }),
    F.familyShares(),
  ],
  [
    'arrows-callouts',
    spec('arrows-callouts', {
      type: 'line',
      encodings: { x: 'week', y: ['planned', 'actual'] },
      series: [{ key: 'actual', style: { stroke: { endArrow: { type: 'stealth', length: 'lg' }, startArrow: { type: 'oval', width: 'sm', length: 'sm' } } } }],
      dataLabels: { visible: true, only: 'last', shape: 'wedgeRoundRect', contents: ['seriesName', 'value'] },
      referenceLines: [{ axis: 'x', value: '2026-W14', label: 'Spike week', style: { stroke: { endArrow: { type: 'arrow' } } } }],
    }),
    F.weeklyCumulative(),
  ],

  ['gap-columns', spec('gap-columns', { type: 'gapColumns', encodings: { x: 'week', y: ['cumPlanned', 'cumActual'] } }), F.weeklyCumulative()],
  // Stream H2 (Excel parity): textures and picture fills (FO-08, CO-06), gradients (FO-03/04), compound lines
  // (FO-23), inner / perspective shadows (FO-41/42), series order (EL-96), secondary pie (CO-23), distinct patterns (IA-15).
  [
    'h2-textures-pictures',
    spec('h2-textures-pictures', {
      type: 'column',
      encodings: { x: 'family', y: ['plan', 'hours'] },
      seriesOrder: ['hours', 'plan'],
      series: [
        { key: 'plan', style: { fill: { type: 'texture', texture: 'mediumWood' }, stroke: { color: '#5b3a24', width: 3, compound: 'double' } } },
        { key: 'hours', style: { fill: { type: 'picture', src: H2_PICTURE, width: 2, height: 1, mode: 'stackScale', unitsPerPicture: 1000 } } },
      ],
      style: { plotArea: { fill: { type: 'texture', texture: 'parchment', transparency: 0.5 } } },
    }),
    F.familyShares(),
  ],
  [
    'h2-gradients-shadows',
    spec('h2-gradients-shadows', {
      type: 'bar',
      encodings: { x: 'family', y: ['plan', 'hours'] },
      series: [
        { key: 'plan', style: { fill: { type: 'rectangular', origin: 'topLeft', stops: [{ offset: 0, color: '#ffffff' }, { offset: 1, color: '#1f5fbf' }] }, shadow: { type: 'inner', preset: 'innerTop', dx: 0, dy: 5.33, blur: 6.67, opacity: 0.5, color: '#000000' } } },
        { key: 'hours', style: { fill: { type: 'linear', angle: 90, stops: [{ offset: 0, color: '#f6b59a' }, { offset: 0.5, color: '#ee6d2b' }, { offset: 1, color: '#a54c1e' }] }, shadow: { type: 'perspective', preset: 'perspectiveUpperRight', scaleY: 0.6, skewX: -45, blur: 6, opacity: 0.2, color: '#000000' } } },
      ],
      axes: { y: { line: { color: '#666666', width: 4, compound: 'triple' } } },
    }),
    F.familyShares(),
  ],
  [
    'h2-pie-secondary',
    spec('h2-pie-secondary', {
      type: 'pie',
      encodings: { x: 'family', y: ['hours', 'plan'] },
      series: [{ key: 'plan', yAxis: 'secondary', style: { stroke: { color: '#191919', width: 1.5 } } }],
      options: { pie: { secondarySize: 55, secondaryExplosion: 10 } },
    }),
    F.familyShares(),
  ],
  [
    'h2-distinct-patterns',
    spec('h2-distinct-patterns', {
      type: 'line',
      encodings: { x: 'week', y: ['planned', 'actual', 'cumPlanned'] },
      options: { line: { markers: true } },
      accessibility: { distinctPatterns: true },
      style: { palette: 'accessibleContrast' },
    }),
    F.weeklyCumulative(),
  ],
];

/** Workbook / gallery presets with synthetic data (sizes from the workbook where known). */
export const presetGallery: [string, ChartSpec, DataTable, number, number][] = [
  ['preset-k1-block-weekly', W.pvaBlockWeekly({ id: 'k1', block: '611 Block assembly' }), F.teamWeekly(16, ['610']), 718, 257],
  ['preset-k3-cumulative', W.pvaBlockWeekly({ id: 'k3', mode: 'cumulative', block: '610' }), F.teamWeekly(16, ['610', '620']), 831, 287],
  ['preset-k4-scode-gap', W.sCodeCumulativeGap({ id: 'k4', hull: 'S036' }), F.teamWeekly(20, ['610', '620']), 640, 400],
  ['preset-temp-dashboard', W.tempDashboard({ id: 'temp' }), F.teamWeekly(), 960, 520],
  ['preset-rebalancing-results', W.rebalancingResults({ id: 'reb1' }), F.rebalancingResultsData(), 1134, 359],
  ['preset-capacity-vs-demand', W.rebalancingResults({ id: 'reb1b', highlightOverCapacity: true }), F.rebalancingResultsData(), 800, 360],
  ['preset-rebalancing-backlog', W.rebalancingBacklog({ id: 'reb2' }), F.rebalancingResultsData(), 800, 300],
  ['preset-capacity-scenarios', W.capacityScenarios({ id: 'scn' }), F.rebalancingResultsData(), 800, 340],
  ['preset-bottlenecks', W.bottlenecks({ id: 'reb3' }), F.bottleneckFamilies(), 635, 359],
  ['preset-trade-in-detail', W.tradeInDetail({ id: 'reb4', family: '67' }), F.rebalancingResultsData(), 888, 359],
  ['preset-capacity-history', W.capacityHistory({ id: 'reb5' }), F.capacityWeeks(), 1134, 340],
  ['preset-s-curve', W.sCurveForecast({ id: 'scurve', x: 'week' }), F.teamWeekly(16), 640, 360],
  ['preset-team-week-heatmap', W.teamWeekHeatmap({ id: 'twh', measure: 'ratio', x: 'week' }), F.teamWeekMatrix(), 640, 300],
];
