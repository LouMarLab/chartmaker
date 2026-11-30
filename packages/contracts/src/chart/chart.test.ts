import { describe, expect, it } from 'vitest';
import { chartSpecMigrations, migrateChartSpec, validateChartSpec } from './validate.js';
import type { ChartSpec } from './spec.js';

const minimal: ChartSpec = {
  specVersion: 1,
  id: 'c1',
  type: 'column',
  encodings: { x: 'team', y: 'planned' },
};

const full: ChartSpec = {
  specVersion: 1,
  id: 'pva-shaded',
  name: 'Planned vs Actual',
  title: { text: 'Planned vs Actual', align: 'start', style: { font: { size: 16, weight: 600 } } },
  subtitle: 'Cumulative hours',
  type: 'shadedGap',
  variant: 'standard',
  encodings: { x: 'isoWeek', y: ['planned', 'actual'], tooltip: ['team'], aggregate: 'sum' },
  series: [
    {
      key: 'planned',
      label: 'Planned',
      curve: 'linear',
      markers: false,
      style: { stroke: { color: '#257de0', width: 2, dash: 'dash' } },
      trendlines: [{ type: 'polynomial', order: 3, forward: 4, showEquation: true, showRSquared: true }],
      errorBars: { y: { type: 'percentage', value: 5, direction: 'both', endStyle: 'cap' } },
      points: [{ match: { x: '2026-W14' }, style: { fill: { type: 'pattern', pattern: 'diagonal', foreground: '#000' } } }],
    },
    { key: 'actual', yAxis: 'primary', dataLabels: { visible: true, only: 'last', contents: ['value', 'seriesName'] } },
  ],
  transforms: [
    { type: 'cumulative', field: 'planned', orderBy: 'isoWeek' },
    { type: 'rolling', field: 'actual', window: 4, as: 'actual4' },
    { type: 'filter', field: 'team', op: 'in', value: ['610', '620'] },
    { type: 'downsample', method: 'lttb', x: 'isoWeek', y: 'planned', threshold: 500 },
  ],
  axes: {
    x: { type: 'date', baseUnit: 'week', labels: { rotation: 'auto', overlap: 'auto' }, min: '2026-W01' },
    y: {
      type: 'linear',
      min: 0,
      displayUnits: 'thousands',
      numberFormat: '#,##0',
      gridlines: { major: true, minor: { visible: true, style: { dash: 'dot' } } },
      title: 'Hours',
    },
    y2: { type: 'log', logBase: 10, crossesAt: 'max' },
  },
  legend: { position: 'insideTopLeft', order: ['actual', 'planned'], hidden: ['band:below'] },
  dataLabels: { visible: false, overlap: 'leader', leaderLines: true },
  dataTable: { visible: false, showLegendKeys: true },
  lines: { dropLines: { visible: true }, upDownBars: { visible: false, up: { fill: '#fff' } } },
  emptyCells: 'gap',
  switchRowColumn: false,
  sort: { by: 'x', order: 'ascending' },
  filters: { hiddenSeries: [], hiddenCategories: ['2026-W53'] },
  referenceLines: [
    { axis: 'x', value: '2026-W14', label: { text: 'Spike', position: 'end' } },
    { axis: 'y', value: { aggregate: 'mean', series: 'planned' } },
  ],
  referenceBands: [{ axis: 'x', from: '2026-W30', to: '2026-W33', label: 'Summer shutdown' }],
  annotations: [
    { id: 'a1', kind: 'callout', text: 'Re-plan', target: { x: '2026-W20', series: 'actual' }, dx: 10, dy: -20 },
    { id: 'a2', kind: 'text', text: 'Note', target: { position: { x: 0.5, y: 0.1 }, units: 'fraction' } },
  ],
  options: {
    shadedGap: { aboveColor: '#0aac23', belowColor: '#dc3c3d', lastPointLabel: { visible: true }, gapBars: true },
    bar: { gapWidth: 150, overlap: 0 },
    customPlugin: { anything: 1 },
  },
  style: {
    theme: 'auto',
    palette: 'okabeIto',
    chartArea: { fill: { type: 'linear', angle: 90, stops: [{ offset: 0, color: '#fff' }, { offset: 1, color: '#eee' }] } },
    plotArea: { fill: 'none', padding: { top: 4 } },
    font: { family: 'Inter', size: 12 },
  },
  interaction: { tooltip: { fields: ['team'], showSource: true }, crosshair: 'x', zoom: { axis: 'x' }, brush: { enabled: true } },
  renderer: 'auto',
  accessibility: { description: 'Custom description' },
};

describe('validateChartSpec', () => {
  it('accepts a minimal spec', () => {
    expect(validateChartSpec(minimal).valid).toBe(true);
  });

  it('accepts a spec using every section', () => {
    const r = validateChartSpec(full);
    expect(r.valid ? [] : r.issues).toEqual([]);
  });

  it('rejects unknown properties and bad enums with a path', () => {
    const r = validateChartSpec({ ...minimal, colour: 'red', legend: { position: 'middle' } });
    expect(r.valid).toBe(false);
    if (!r.valid) {
      expect(r.issues.some((i) => i.message.includes('colour'))).toBe(true);
      expect(r.issues.some((i) => i.path === '/legend/position')).toBe(true);
    }
  });

  it('rejects missing required fields and wrong versions', () => {
    expect(validateChartSpec({ id: 'x', type: 'line', encodings: {} }).valid).toBe(false);
    expect(validateChartSpec({ ...minimal, specVersion: 2 }).valid).toBe(false);
    expect(validateChartSpec({ ...minimal, series: [{ key: 'a', trendlines: [{ type: 'polynomial', order: 9 }] }] }).valid).toBe(false);
  });
});

describe('migrateChartSpec', () => {
  it('upgrades unversioned drafts to v1', () => {
    const { spec, fromVersion, steps } = migrateChartSpec({ id: 'x', type: 'line', encodings: {} });
    expect(fromVersion).toBe(0);
    expect(steps).toEqual([0]);
    expect(spec['specVersion']).toBe(1);
  });

  it('is a no-op for current specs and rejects future versions', () => {
    expect(migrateChartSpec({ ...minimal }).steps).toEqual([]);
    expect(() => migrateChartSpec({ ...minimal, specVersion: 99 })).toThrow(/newer/);
  });

  it('runs a chain of custom migrations and reports gaps', () => {
    const chain = { ...chartSpecMigrations, 1: (s: Record<string, unknown>) => ({ ...s, specVersion: 2, migrated: true }) };
    expect(migrateChartSpec({ ...minimal }, chain, 2).spec['migrated']).toBe(true);
    expect(() => migrateChartSpec({ ...minimal }, {}, 2)).toThrow(/No chart spec migration/);
  });
});
