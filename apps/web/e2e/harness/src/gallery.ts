/**
 * Every chart type / variant of the chart engine with SYNTHETIC data, for visual regression:
 *
 * - `core`: the stream-2 gallery (column, bar, line, area, scatter, combo, shaded gap) – the same entries as
 *   `packages/chart-engine/test/charts.test.ts` (that list is not exported, so it is repeated here);
 * - `family`: `familyGallery` from `packages/chart-engine/test/family-gallery.ts` (every family and variant) and
 *   `threeDGallery` from `packages/chart-engine/test/three-d-gallery.ts` (the true 3-D types);
 * - `preset`: `presetGallery` (workbook presets at their workbook size).
 *
 * The data are the chart engine's own deterministic test fixtures – no company data.
 */
import type { ChartSpec, DataTable } from '@chartmaker/contracts';
import { presets } from '@chartmaker/chart-engine';
import {
  scatterData,
  teamQuarters,
  weeklyPva,
} from '../../../../../packages/chart-engine/test/fixtures';
import {
  familyGallery,
  presetGallery,
} from '../../../../../packages/chart-engine/test/family-gallery';
import { threeDGallery } from '../../../../../packages/chart-engine/test/three-d-gallery';

/** One gallery entry. `size` is the native size for presets (others use the harness sizes). */
export interface VisualEntry {
  group: 'core' | 'family' | 'preset';
  name: string;
  spec: ChartSpec;
  data: DataTable;
  size?: [number, number];
}

function spec(id: string, over: Partial<ChartSpec>): ChartSpec {
  return { specVersion: 1, id, type: 'column', encodings: {}, ...over };
}

const core: [string, ChartSpec, DataTable][] = [
  [
    'column-clustered',
    spec('column-clustered', {
      title: 'Hours by team',
      type: 'column',
      encodings: { x: 'team', y: 'hours', series: 'quarter' },
    }),
    teamQuarters(),
  ],
  [
    'column-stacked',
    spec('column-stacked', {
      type: 'column',
      variant: 'stacked',
      encodings: { x: 'quarter', y: 'hours', series: 'team' },
      lines: { seriesLines: { visible: true } },
    }),
    teamQuarters(),
  ],
  [
    'column-stacked100',
    spec('column-stacked100', {
      type: 'column',
      variant: 'stacked100',
      encodings: { x: 'quarter', y: 'hours', series: 'team' },
      dataLabels: { visible: true, contents: ['percentage'] },
    }),
    teamQuarters(),
  ],
  [
    'column-depth',
    spec('column-depth', {
      type: 'column',
      encodings: { x: 'team', y: 'hours' },
      options: { bar: { depth: 8, varyColors: true, gapWidth: 80 } },
    }),
    teamQuarters(),
  ],
  [
    'bar-clustered',
    spec('bar-clustered', {
      type: 'bar',
      encodings: { x: 'team', y: 'hours', series: 'quarter' },
      dataLabels: { visible: true, position: 'insideEnd' },
    }),
    teamQuarters(),
  ],
  [
    'bar-stacked',
    spec('bar-stacked', {
      type: 'bar',
      variant: 'stacked',
      encodings: { x: 'quarter', y: 'hours', series: 'team' },
      legend: { position: 'right' },
    }),
    teamQuarters(),
  ],
  [
    'line-markers',
    spec('line-markers', {
      type: 'line',
      encodings: { x: 'isoWeek', y: ['planned', 'actual'] },
      options: { line: { markers: true } },
    }),
    weeklyPva(),
  ],
  [
    'line-smooth',
    spec('line-smooth', {
      type: 'line',
      encodings: { x: 'isoWeek', y: ['planned', 'actual'] },
      options: { line: { curve: 'smooth' } },
      emptyCells: 'connect',
    }),
    weeklyPva(),
  ],
  [
    'line-stepped',
    spec('line-stepped', {
      type: 'line',
      encodings: { x: 'isoWeek', y: ['planned', 'actual'] },
      options: { line: { curve: 'stepAfter' } },
    }),
    weeklyPva(),
  ],
  [
    'line-stacked',
    spec('line-stacked', {
      type: 'line',
      variant: 'stacked',
      encodings: { x: 'quarter', y: 'hours', series: 'team' },
    }),
    teamQuarters(),
  ],
  [
    'line-stacked100',
    spec('line-stacked100', {
      type: 'line',
      variant: 'stacked100',
      encodings: { x: 'quarter', y: 'hours', series: 'team' },
      series: [{ key: '610', markers: true, style: { marker: { shape: 'diamond' } } }],
    }),
    teamQuarters(),
  ],
  [
    'area',
    spec('area', { type: 'area', encodings: { x: 'isoWeek', y: ['planned'] } }),
    weeklyPva(),
  ],
  [
    'area-stacked',
    spec('area-stacked', {
      type: 'area',
      variant: 'stacked',
      encodings: { x: 'quarter', y: 'hours', series: 'team' },
    }),
    teamQuarters(),
  ],
  [
    'area-stacked100',
    spec('area-stacked100', {
      type: 'area',
      variant: 'stacked100',
      encodings: { x: 'quarter', y: 'hours', series: 'team' },
    }),
    teamQuarters(),
  ],
  [
    'scatter-markers',
    spec('scatter-markers', {
      type: 'scatter',
      encodings: { x: 'x', y: ['y', 'y2'] },
      series: [{ key: 'y2', style: { marker: { shape: 'auto' } } }],
    }),
    scatterData(),
  ],
  [
    'scatter-lines',
    spec('scatter-lines', {
      type: 'scatter',
      encodings: { x: 'x', y: ['y'] },
      options: { scatter: { lines: 'straight', markers: false } },
    }),
    scatterData(),
  ],
  [
    'scatter-smooth',
    spec('scatter-smooth', {
      type: 'scatter',
      encodings: { x: 'x', y: ['y', 'y2'] },
      options: { scatter: { lines: 'smooth' } },
    }),
    scatterData(),
  ],
  [
    'combo-secondary',
    spec('combo-secondary', {
      type: 'column',
      encodings: { x: 'quarter', y: ['hours'], y2: ['capacity'] },
      series: [{ key: 'capacity', type: 'line', markers: true }],
      axes: { y: { title: 'Hours' }, y2: { title: 'Capacity', numberFormat: '#,##0.0,"k"' } },
    }),
    teamQuarters(),
  ],
  [
    'combo-secondary-x',
    spec('combo-secondary-x', {
      type: 'scatter',
      encodings: { x: 'x', y: ['y', 'y2'] },
      series: [{ key: 'y2', xAxis: 'secondary', yAxis: 'secondary' }],
      axes: { x2: { title: 'Secondary X' } },
    }),
    scatterData(),
  ],
  ['shaded-gap-weekly', presets.plannedVsActualShadedGap({ id: 'shaded-gap-weekly' }), weeklyPva()],
  [
    'shaded-gap-cumulative',
    presets.plannedVsActualShadedGap({ id: 'shaded-gap-cumulative', cumulative: true }),
    weeklyPva(30, [2026, 40]),
  ],
  [
    'shaded-gap-stepped-gapbars',
    presets.plannedVsActualShadedGap({
      id: 'shaded-gap-stepped-gapbars',
      stepped: true,
      gapBars: true,
    }),
    weeklyPva(),
  ],
];

/** The whole gallery, in a stable order. */
export const VISUAL_GALLERY: VisualEntry[] = [
  ...core.map(([name, s, data]): VisualEntry => ({ group: 'core', name, spec: s, data })),
  ...familyGallery.map(([name, s, data]): VisualEntry => ({
    group: 'family',
    name,
    spec: s,
    data,
  })),
  ...threeDGallery.map(([name, s, data]): VisualEntry => ({
    group: 'family',
    name,
    spec: s,
    data,
  })),
  ...presetGallery.map(([name, s, data, w, h]): VisualEntry => ({
    group: 'preset',
    name,
    spec: s,
    data,
    size: [w, h],
  })),
];

/** Chart types an entry exercises (its type plus per-series combo types). */
export function typesOf(e: VisualEntry): string[] {
  return [
    e.spec.type,
    ...(e.spec.series ?? []).map((s) => s.type).filter((t): t is NonNullable<typeof t> => !!t),
  ];
}
