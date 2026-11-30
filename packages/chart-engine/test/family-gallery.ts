/**
 * The stream-3 gallery: one entry per family / variant with its synthetic data. Used by the SVG snapshot tests
 * (`families.test.ts`) and for visual checks.
 */
import type { ChartSpec, DataTable } from '@chartmaker/contracts';
import * as F from './family-fixtures.js';

/** [name, spec, data]. */
export type GalleryEntry = [string, ChartSpec, DataTable];

function spec(id: string, over: Partial<ChartSpec>): ChartSpec {
  return { specVersion: 1, id, type: 'column', encodings: {}, ...over };
}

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
];
