/**
 * The true 3-D gallery (ADR-0006): one entry per 3-D type / variant / shape with synthetic data. Used by the SVG
 * snapshot tests (`three-d.test.ts`) and the visual-regression harness.
 */
import type { ChartSpec } from '@chartmaker/contracts';
import * as F from './family-fixtures.js';
import { teamQuarters, weeklyPva } from './fixtures.js';
import type { GalleryEntry } from './family-gallery.js';

function spec(id: string, over: Partial<ChartSpec>): ChartSpec {
  return { specVersion: 1, id, type: 'column3d', encodings: {}, ...over };
}

export const threeDGallery: GalleryEntry[] = [
  ['column3d-clustered', spec('column3d-clustered', { title: 'Hours by team', variant: 'clustered', encodings: { x: 'team', y: 'hours', series: 'quarter' } }), teamQuarters()],
  ['column3d-stacked', spec('column3d-stacked', { variant: 'stacked', encodings: { x: 'quarter', y: 'hours', series: 'team' } }), teamQuarters()],
  ['column3d-stacked100', spec('column3d-stacked100', { variant: 'stacked100', encodings: { x: 'quarter', y: 'hours', series: 'team' }, dataLabels: { visible: true, contents: ['percentage'] } }), teamQuarters()],
  ['column3d-depth', spec('column3d-depth', { title: 'Hours by quarter and team', encodings: { x: 'quarter', y: 'hours', series: 'team' }, axes: { y: { title: 'Hours' } } }), teamQuarters()],
  ['column3d-cylinder', spec('column3d-cylinder', { variant: 'clustered', encodings: { x: 'family', y: ['plan', 'hours'] }, options: { threeD: { shape: 'cylinder' } } }), F.familyShares()],
  [
    'column3d-shapes',
    spec('column3d-shapes', {
      encodings: { x: 'quarter', y: 'hours', series: 'team' },
      options: { threeD: { seriesShapes: { '610': 'cone', '620': 'pyramid', '630': 'cylinder', '640': 'box' }, rotationX: 30, rotationY: 20, perspective: 30 } },
    }),
    teamQuarters(),
  ],
  ['column3d-partial-pyramid', spec('column3d-partial-pyramid', { variant: 'stacked', encodings: { x: 'quarter', y: 'hours', series: 'team' }, options: { threeD: { shape: 'pyramidToMax' } } }), teamQuarters()],
  ['column3d-partial-cone', spec('column3d-partial-cone', { variant: 'clustered', encodings: { x: 'family', y: 'hours' }, options: { threeD: { shape: 'coneToMax', gapWidth: 60 } } }), F.familyShares()],
  [
    'column3d-perspective',
    spec('column3d-perspective', {
      encodings: { x: 'quarter', y: 'hours', series: 'team' },
      options: { threeD: { rotationX: 40, rotationY: 25, perspective: 60, depthPercent: 150, gapDepth: 60, wallColor: '#eef2f7', floorColor: '#dde3ea', reverseSeries: true } },
    }),
    teamQuarters(),
  ],
  ['bar3d-clustered', spec('bar3d-clustered', { type: 'bar3d', variant: 'clustered', encodings: { x: 'team', y: 'hours', series: 'quarter' } }), teamQuarters()],
  ['bar3d-stacked', spec('bar3d-stacked', { type: 'bar3d', variant: 'stacked', encodings: { x: 'quarter', y: 'hours', series: 'team' }, options: { threeD: { shape: 'cylinder' } } }), teamQuarters()],
  ['line3d', spec('line3d', { type: 'line3d', title: 'Planned and actual hours', encodings: { x: 'isoWeek', y: ['planned', 'actual'] } }), weeklyPva(12)],
  ['area3d', spec('area3d', { type: 'area3d', encodings: { x: 'quarter', y: 'hours', series: 'team' } }), teamQuarters()],
  ['area3d-stacked', spec('area3d-stacked', { type: 'area3d', variant: 'stacked', encodings: { x: 'isoWeek', y: ['planned', 'actual'] }, emptyCells: 'zero' }), weeklyPva(12)],
  ['area3d-stacked100', spec('area3d-stacked100', { type: 'area3d', variant: 'stacked100', encodings: { x: 'quarter', y: 'hours', series: 'team' } }), teamQuarters()],
  ['pie3d', spec('pie3d', { type: 'pie3d', title: 'Hours by trade family', encodings: { x: 'family', y: 'hours' }, dataLabels: { visible: true, contents: ['percentage'] } }), F.familyShares()],
  [
    'pie3d-exploded',
    spec('pie3d-exploded', {
      type: 'pie3d',
      encodings: { x: 'family', y: 'hours' },
      options: { threeD: { rotationX: 60, rotationY: 45, heightPercent: 60 } },
      series: [{ key: 'hours', points: [{ match: { x: 'Steel' }, explosion: 20 }] }],
      dataLabels: { visible: true, contents: ['categoryName', 'value'], position: 'outsideEnd' },
      legend: { visible: false },
    }),
    F.familyShares(),
  ],
  ['doughnut3d', spec('doughnut3d', { type: 'doughnut3d', encodings: { x: 'family', y: ['plan', 'hours'] }, legend: { position: 'right' } }), F.familyShares()],
];
