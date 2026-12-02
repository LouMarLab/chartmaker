import { describe, expect, it } from 'vitest';
import type { ChartSpec, DataTable, Scene, SceneNode } from '@chartmaker/contracts';
import { validateChartSpec } from '@chartmaker/contracts';
import {
  PluginRegistry,
  compileChart,
  createCoreRegistry,
  linePlugin,
  presets,
  renderSvgString,
  renderToSvgString,
} from '../src/index.js';
import { categoryAxisLabels } from '../src/compile/compile.js';
import { scatterData, teamQuarters, weeklyPva } from './fixtures.js';

const W = 480;
const H = 300;

function spec(id: string, over: Partial<ChartSpec>): ChartSpec {
  return { specVersion: 1, id, type: 'column', encodings: {}, ...over };
}

function all(n: SceneNode): SceneNode[] {
  return n.kind === 'group' ? [n, ...n.children.flatMap(all)] : [n];
}

function marks(scene: Scene, role?: string): SceneNode[] {
  return all(scene.root).filter((m) => (role ? m.role === role : true));
}

/** Every chart type / variant implemented in this stream, with the data it is snapshot against. */
const gallery: [string, ChartSpec, DataTable][] = [
  ['column-clustered', spec('column-clustered', { title: 'Hours by team', type: 'column', encodings: { x: 'team', y: 'hours', series: 'quarter' } }), teamQuarters()],
  ['column-stacked', spec('column-stacked', { type: 'column', variant: 'stacked', encodings: { x: 'quarter', y: 'hours', series: 'team' }, lines: { seriesLines: { visible: true } } }), teamQuarters()],
  ['column-stacked100', spec('column-stacked100', { type: 'column', variant: 'stacked100', encodings: { x: 'quarter', y: 'hours', series: 'team' }, dataLabels: { visible: true, contents: ['percentage'] } }), teamQuarters()],
  ['column-depth', spec('column-depth', { type: 'column', encodings: { x: 'team', y: 'hours' }, options: { bar: { depth: 8, varyColors: true, gapWidth: 80 } } }), teamQuarters()],
  ['bar-clustered', spec('bar-clustered', { type: 'bar', encodings: { x: 'team', y: 'hours', series: 'quarter' }, dataLabels: { visible: true, position: 'insideEnd' } }), teamQuarters()],
  ['bar-stacked', spec('bar-stacked', { type: 'bar', variant: 'stacked', encodings: { x: 'quarter', y: 'hours', series: 'team' }, legend: { position: 'right' } }), teamQuarters()],
  ['line-markers', spec('line-markers', { type: 'line', encodings: { x: 'isoWeek', y: ['planned', 'actual'] }, options: { line: { markers: true } } }), weeklyPva()],
  ['line-smooth', spec('line-smooth', { type: 'line', encodings: { x: 'isoWeek', y: ['planned', 'actual'] }, options: { line: { curve: 'smooth' } }, emptyCells: 'connect' }), weeklyPva()],
  ['line-stepped', spec('line-stepped', { type: 'line', encodings: { x: 'isoWeek', y: ['planned', 'actual'] }, options: { line: { curve: 'stepAfter' } } }), weeklyPva()],
  ['line-stacked', spec('line-stacked', { type: 'line', variant: 'stacked', encodings: { x: 'quarter', y: 'hours', series: 'team' } }), teamQuarters()],
  ['line-stacked100', spec('line-stacked100', { type: 'line', variant: 'stacked100', encodings: { x: 'quarter', y: 'hours', series: 'team' }, series: [{ key: '610', markers: true, style: { marker: { shape: 'diamond' } } }] }), teamQuarters()],
  ['area', spec('area', { type: 'area', encodings: { x: 'isoWeek', y: ['planned'] } }), weeklyPva()],
  ['area-stacked', spec('area-stacked', { type: 'area', variant: 'stacked', encodings: { x: 'quarter', y: 'hours', series: 'team' } }), teamQuarters()],
  ['area-stacked100', spec('area-stacked100', { type: 'area', variant: 'stacked100', encodings: { x: 'quarter', y: 'hours', series: 'team' } }), teamQuarters()],
  ['scatter-markers', spec('scatter-markers', { type: 'scatter', encodings: { x: 'x', y: ['y', 'y2'] }, series: [{ key: 'y2', style: { marker: { shape: 'auto' } } }] }), scatterData()],
  ['scatter-lines', spec('scatter-lines', { type: 'scatter', encodings: { x: 'x', y: ['y'] }, options: { scatter: { lines: 'straight', markers: false } } }), scatterData()],
  ['scatter-smooth', spec('scatter-smooth', { type: 'scatter', encodings: { x: 'x', y: ['y', 'y2'] }, options: { scatter: { lines: 'smooth' } } }), scatterData()],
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
  ['shaded-gap-cumulative', presets.plannedVsActualShadedGap({ id: 'shaded-gap-cumulative', cumulative: true }), weeklyPva(30, [2026, 40])],
  ['shaded-gap-stepped-gapbars', presets.plannedVsActualShadedGap({ id: 'shaded-gap-stepped-gapbars', stepped: true, gapBars: true }), weeklyPva()],
];

describe('chart gallery: SVG snapshots (deterministic)', () => {
  it.each(gallery)('%s', async (name, s, data) => {
    expect(validateChartSpec(s).valid).toBe(true);
    const { scene, diagnostics } = compileChart(s, data, { width: W, height: H });
    expect(diagnostics.filter((d) => d.level === 'error')).toEqual([]);
    const svg = renderSvgString(scene);
    expect(renderSvgString(compileChart(s, data, { width: W, height: H }).scene)).toBe(svg);
    const ids = marks(scene).map((m) => m.id);
    expect(new Set(ids).size).toBe(ids.length);
    await expect(svg).toMatchFileSnapshot(`__snapshots__/${name}.svg`);
  });

  it('dark theme variant', async () => {
    const svg = renderToSvgString(presets.plannedVsActualShadedGap({ id: 'dark' }), weeklyPva(), { width: W, height: H, theme: 'dark' });
    expect(svg).toContain('#191919');
    await expect(svg).toMatchFileSnapshot('__snapshots__/shaded-gap-dark.svg');
  });
});

describe('shaded-gap chart', () => {
  const s = presets.plannedVsActualShadedGap({ gapBars: true });
  const r = compileChart(s, weeklyPva(), { width: 600, height: 360 });

  it('fills both band colours, breaks at the gap and labels the last point', () => {
    const bands = marks(r.scene, 'band').filter((m) => m.kind === 'polyline');
    const fills = new Set(bands.map((b) => (b.kind === 'polyline' ? b.fill : '')));
    expect(fills.size).toBe(2);
    const legend = marks(r.scene, 'legend-label').map((m) => (m.kind === 'text' ? m.text : ''));
    expect(legend).toEqual(expect.arrayContaining(['Planned', 'Actual', 'Actual below plan', 'Actual above plan']));
    const label = marks(r.scene).find((m) => m.id.endsWith('gaplabel'));
    expect(label?.kind === 'text' ? label.text : '').toMatch(/^[+-]?\d[\d,]* \([+-]?\d+\.\d%\)$/);
    expect(r.scene.meta.scales.map((sc) => sc.axis)).toEqual(['x', 'y', 'y2']);
    expect(marks(r.scene).filter((m) => m.id.includes('gapbar')).length).toBeGreaterThan(0);
    expect(r.bound.series.map((x) => x.key)).toEqual(['planned', 'actual']);
  });

  it('builds the preset with sensible defaults', () => {
    const p = presets.plannedVsActualShadedGap({ planned: 'plan', actual: 'act', x: 'week', cumulative: true, lastPointLabel: false });
    expect(p.type).toBe('shadedGap');
    expect(p.encodings).toEqual({ x: 'week', y: ['plan', 'act'] });
    expect(p.transforms?.filter((t) => t.type === 'cumulative')).toHaveLength(2);
    expect(p.options?.shadedGap?.lastPointLabel).toBe(false);
    expect(validateChartSpec(p).valid).toBe(true);
  });

  it('honours explicit A/B, colours and hidden series', () => {
    const custom = compileChart(
      { ...s, options: { shadedGap: { a: 'actual', b: 'planned', aboveColor: '#000000', belowColor: '#ffffff', bandOpacity: 1, markers: true } } },
      weeklyPva(),
      { width: 400, height: 300, hiddenSeries: [] },
    );
    const fills = marks(custom.scene, 'band').filter((m) => m.kind === 'polyline').map((m) => (m.kind === 'polyline' ? m.fill : ''));
    expect(new Set(fills)).toEqual(new Set(['#000000', '#ffffff']));
    const hidden = compileChart(s, weeklyPva(), { width: 400, height: 300, hiddenSeries: ['actual'] });
    expect(marks(hidden.scene, 'band').filter((m) => m.kind === 'polyline')).toHaveLength(0);
  });
});

describe('chart elements', () => {
  const data = weeklyPva();
  const rich = spec('rich', {
    type: 'line',
    title: { text: 'Everything at once', align: 'center' },
    subtitle: 'Synthetic',
    encodings: { x: 'isoWeek', y: ['planned', 'actual'], tooltip: ['isoWeek'] },
    series: [
      {
        key: 'planned',
        trendlines: [
          { type: 'linear', showEquation: true, showRSquared: true, forward: 2 },
          { type: 'exponential' },
          { type: 'logarithmic' },
          { type: 'polynomial', order: 3 },
          { type: 'power', name: 'Power fit' },
          { type: 'movingAverage', period: 3, legend: false },
        ],
        errorBars: { y: { type: 'stdev', value: 1 } },
        points: [{ match: { x: '2026-W05' }, style: { marker: { shape: 'star', size: 12 } }, dataLabel: { visible: true } }],
      },
      { key: 'actual', errorBars: { y: { type: 'fixed', value: 20, direction: 'plus', endStyle: 'noCap' } }, dataLabels: { visible: true, only: 'minMax', contents: ['value', 'seriesName', 'categoryName', 'xValue'] } },
    ],
    axes: {
      x: { title: 'Week', majorTickMark: 'outside', minorTickMark: 'inside' },
      y: { title: 'Hours', displayUnits: 'hundreds', gridlines: { major: true, minor: { visible: true } }, majorTickMark: 'cross' },
    },
    legend: { position: 'top' },
    lines: { upDownBars: { visible: true }, highLowLines: { visible: true }, dropLines: { visible: true } },
    referenceLines: [
      { id: 'w14', axis: 'x', value: '2026-W14', label: { text: 'W14 spike', position: 'start' } },
      { axis: 'y', value: { aggregate: 'median' }, label: 'Median', layer: 'below' },
      { axis: 'y', value: 500, label: { text: 'Target', position: 'center' } },
      { axis: 'x', value: '2030-W01' },
    ],
    referenceBands: [
      { axis: 'x', from: '2026-W10', to: '2026-W12', label: 'Shutdown', style: { stroke: { color: '#999' } } },
      { axis: 'y', from: 300, to: 350, label: 'Band', layer: 'above' },
      { axis: 'x', from: 'nope', to: 'x' },
    ],
    annotations: [
      { id: 'a1', kind: 'callout', text: 'Re-plan', target: { x: '2026-W06', series: 'planned' } },
      { id: 'a2', kind: 'arrow', text: 'Low', target: { x: '2026-W12', series: 'Actual' }, dx: 30, dy: 30 },
      { id: 'a3', kind: 'marker', text: 'Max', target: { match: { isoWeek: '2026-W03' } } },
      { id: 'a4', kind: 'text', text: 'Note', target: { position: { x: 0.1, y: 0.1 } } },
      { id: 'a5', kind: 'text', text: 'Pixel', target: { position: { x: 20, y: 20 }, units: 'px' } },
      { id: 'orphan', kind: 'text', text: 'Gone', target: { x: '2031-W01' } },
      { id: 'orphan2', kind: 'text', text: 'Gone', target: { match: { isoWeek: 'nope' } } },
    ],
    dataLabels: { visible: false },
    style: { chartArea: { fill: { type: 'linear', angle: 90, stops: [{ offset: 0, color: '#ffffff' }, { offset: 1, color: '#f0f0f0' }] }, cornerRadius: 8, shadow: {}, stroke: { color: '#ccc', width: 1 } }, plotArea: { fill: { type: 'pattern', pattern: 'dots', foreground: '#eee' }, stroke: { width: 1 } } },
    accessibility: { title: 'Rich chart' },
  });

  it('renders trendlines, error bars, labels, references, annotations and line elements', () => {
    const r = compileChart(rich, data, { width: 800, height: 500 });
    const roles = new Set(marks(r.scene).map((m) => m.role));
    for (const role of ['trendline', 'trendline-label', 'error-bar', 'data-label', 'reference-line', 'reference-band', 'annotation', 'up-down-bar', 'high-low-line', 'drop-line', 'axis-title', 'gridline', 'axis-tick', 'subtitle', 'title']) {
      expect(roles, role).toContain(role);
    }
    expect(marks(r.scene, 'trendline').length).toBe(6);
    const legend = marks(r.scene, 'legend-label').map((m) => (m.kind === 'text' ? m.text : ''));
    expect(legend).toContain('Linear (Planned)');
    expect(legend).toContain('Power fit');
    expect(legend).not.toContain('3 per. Mov. Avg. (Planned)');
    expect(r.diagnostics.map((d) => d.code)).toEqual(expect.arrayContaining(['annotation-orphaned', 'reference-out-of-domain']));
    expect(r.scene.defs.map((d) => d.kind)).toEqual(expect.arrayContaining(['linearGradient', 'pattern', 'clipPath', 'shadow']));
    const units = marks(r.scene, 'axis-title').map((m) => (m.kind === 'text' ? m.text : ''));
    expect(units).toContain('Hours (Hundreds)');
    expect(r.scene.meta.description.title).toBe('Rich chart');
  });

  it('error bar types and data table', () => {
    const r = compileChart(
      spec('eb', {
        type: 'column',
        encodings: { x: 'quarter', y: ['hours', 'capacity'] },
        series: [
          { key: 'hours', errorBars: { y: { type: 'stderr' } } },
          { key: 'capacity', errorBars: { y: { type: 'percentage', value: 10, direction: 'minus', capWidth: 4 } } },
        ],
        dataTable: { visible: true, numberFormat: '#,##0' },
      }),
      teamQuarters(),
      { width: 600, height: 400 },
    );
    expect(marks(r.scene, 'error-bar').length).toBeGreaterThan(0);
    expect(marks(r.scene, 'data-table').length).toBeGreaterThan(10);
    expect(marks(r.scene, 'axis-label').filter((m) => m.id.includes('axis-x-label'))).toHaveLength(0);
    const custom = compileChart(
      spec('ebc', {
        type: 'scatter',
        encodings: { x: 'x', y: ['y'] },
        series: [{ key: 'y', errorBars: { y: { type: 'custom', plusField: 'y2', minusField: 'y2' }, x: { type: 'stdev', center: 'point' } } }],
      }),
      scatterData(),
      { width: 400, height: 300 },
    );
    expect(marks(custom.scene, 'error-bar').length).toBeGreaterThan(20);
  });

  it('every legend position and the custom legend', () => {
    for (const position of ['top', 'bottom', 'left', 'right', 'topLeft', 'topRight', 'bottomLeft', 'bottomRight', 'insideTopLeft', 'insideTopRight', 'insideBottomLeft', 'insideBottomRight', 'custom'] as const) {
      const r = compileChart(spec(`lg-${position}`, { type: 'column', encodings: { x: 'team', y: 'hours', series: 'quarter' }, legend: { position, x: 0.2, y: 0.2, title: 'Quarter' } }), teamQuarters(), { width: 500, height: 300 });
      expect(marks(r.scene, 'legend-item').length).toBeGreaterThan(0);
    }
  });

  it('axis options: log, reverse, crossesAt, fixed bounds, label rotation, hidden axes', () => {
    const r = compileChart(
      spec('axes', {
        type: 'line',
        encodings: { x: 'isoWeek', y: ['planned'] },
        axes: {
          x: { reverse: true, labels: { rotation: -45, interval: 2 }, line: { color: '#000', width: 2 } },
          y: { type: 'log', logBase: 10, labels: { visible: false } },
        },
      }),
      weeklyPva(),
      { width: 500, height: 300 },
    );
    expect(r.scene.meta.scales.find((s) => s.axis === 'y')?.type).toBe('log');
    const xs = r.scene.meta.scales.find((s) => s.axis === 'x');
    expect(xs && xs.range[0] > xs.range[1]).toBe(true);
    const hidden = compileChart(spec('hid', { type: 'column', encodings: { x: 'team', y: 'hours' }, axes: { x: { visible: false }, y: { visible: false, min: 0, max: 10000, majorUnit: 2500, crossesAt: 5000 } } }), teamQuarters(), { width: 400, height: 300 });
    expect(marks(hidden.scene, 'axis')).toHaveLength(0);
    const xLinear = compileChart(spec('xl', { type: 'scatter', encodings: { x: 'x', y: 'y' }, axes: { x: { type: 'log' }, y: { reverse: true } } }), scatterData(), { width: 400, height: 300 });
    expect(xLinear.scene.meta.scales[0]?.type).toBe('log');
  });

  it('category ISO week labels are shortened with the year at changes', () => {
    const r = compileChart(spec('wk', { type: 'column', encodings: { x: 'isoWeek', y: 'planned' } }), weeklyPva(60, [2026, 40]), { width: 1600, height: 300 });
    expect(categoryAxisLabels(r.bound).slice(0, 2)).toEqual(['W40 2026', 'W41']);
    expect(categoryAxisLabels(r.bound)).toContain('W53');
    expect(categoryAxisLabels(r.bound)).toContain('W01 2027');
  });
});

describe('compiler behaviour', () => {
  it('reports unknown chart types and missing fields without throwing', () => {
    const r = compileChart(spec('bad', { type: 'nope', encodings: { x: 'team', y: 'missing' } }), teamQuarters(), { width: 300, height: 200 });
    expect(r.diagnostics.map((d) => d.code)).toEqual(expect.arrayContaining(['unknown-chart-type', 'field-missing']));
    expect(r.diagnostics.find((d) => d.code === 'field-missing')?.message).toContain('did you mean');
    const unknownSeries = compileChart(spec('us', { type: 'column', encodings: { x: 'team', y: 'hours' }, series: [{ key: 'hours', type: 'pie4d' }] }), teamQuarters(), { width: 300, height: 200 });
    expect(unknownSeries.diagnostics.map((d) => d.code)).toContain('unknown-series-type');
    const empty = compileChart(spec('e', { type: 'line', encodings: { x: 'team', y: 'hours' } }), { fields: [], columns: {} }, { width: 300, height: 200, registry: new PluginRegistry() });
    expect(empty.scene.root.children.length).toBeGreaterThan(0);
  });

  it('renders tiny sparklines without axes, legend or title', () => {
    const r = compileChart(presets.plannedVsActualShadedGap(), weeklyPva(), { width: 100, height: 30 });
    expect(marks(r.scene, 'axis')).toHaveLength(0);
    expect(marks(r.scene, 'legend')).toHaveLength(0);
    expect(marks(r.scene, 'title')).toHaveLength(0);
    expect(marks(r.scene, 'band').length).toBeGreaterThan(0);
    expect(compileChart(presets.plannedVsActualShadedGap(), weeklyPva(), { width: 0, height: -5 }).scene.width).toBe(1);
  });

  it('chooses Canvas automatically above the mark threshold (overridable)', () => {
    const big = weeklyPva(400);
    const s = spec('big', { type: 'line', encodings: { x: 'isoWeek', y: ['planned', 'actual'] }, options: { line: { markers: true } } });
    expect(compileChart(s, big, { width: 800, height: 400 }).scene.meta.renderer).toBe('svg');
    expect(compileChart(s, big, { width: 800, height: 400, canvasThreshold: 100 }).scene.meta.renderer).toBe('canvas');
    expect(compileChart({ ...s, renderer: 'canvas' }, weeklyPva(), { width: 400, height: 300 }).scene.meta.renderer).toBe('canvas');
    expect(compileChart(s, big, { width: 800, height: 400, renderer: 'svg', canvasThreshold: 10 }).scene.meta.renderer).toBe('svg');
  });

  it('applies zoom viewports to category, date and linear axes', () => {
    const cat = compileChart(spec('z1', { type: 'line', encodings: { x: 'isoWeek', y: 'planned' } }), weeklyPva(), { width: 500, height: 300, viewport: { x: [5, 9], y: [0, 1000] } });
    expect(cat.scene.meta.scales.find((s) => s.axis === 'y')?.domain).toEqual([0, 1000]);
    const date = compileChart(presets.plannedVsActualShadedGap(), weeklyPva(), { width: 500, height: 300, viewport: { x: [Date.UTC(2026, 1, 1), Date.UTC(2026, 2, 1)] } });
    expect(date.scene.meta.scales[0]?.type).toBe('date');
    const lin = compileChart(spec('z3', { type: 'scatter', encodings: { x: 'x', y: 'y' } }), scatterData(), { width: 500, height: 300, viewport: { x: [2, 6] } });
    expect(lin.scene.meta.scales[0]?.domain[0]).toBe(2);
  });

  it('uses palettes, per-point overrides, explicit themes and instance ids', () => {
    const r = compileChart(
      spec('pal', {
        type: 'column',
        encodings: { x: 'team', y: 'hours' },
        style: { palette: 'okabeIto', series: { stroke: { color: '#000', width: 1 } }, font: { family: 'Inter', size: 13 } },
        series: [{ key: 'hours', points: [{ match: { index: 2 }, style: { fill: '#ff0000' } }, { match: { x: '610' }, style: { fill: { type: 'radial', stops: [{ offset: 0, color: '#fff' }, { offset: 1, color: '#000' }] } } }] }],
      }),
      teamQuarters(),
      { width: 400, height: 300, theme: 'dark', instanceId: 'inst-1' },
    );
    const bars = marks(r.scene, 'series-mark');
    expect(bars.some((b) => (b.kind === 'path' || b.kind === 'rect') && b.fill === '#ff0000')).toBe(true);
    expect(r.scene.root.id).toBe('c-inst_2d1-root');
    expect(r.scene.defs.some((d) => d.kind === 'radialGradient')).toBe(true);
    const many = compileChart(spec('many', { type: 'line', encodings: { x: 'isoWeek', y: 'planned', series: 'isoWeek' } }), weeklyPva(12), { width: 300, height: 200 });
    expect(many.diagnostics.map((d) => d.code)).toContain('palette-cycled');
  });

  it('supports custom registries (plugin API)', () => {
    const registry = createCoreRegistry().register({ ...linePlugin, id: 'myLine', label: 'My line' });
    const r = compileChart(spec('custom', { type: 'myLine', encodings: { x: 'isoWeek', y: 'planned' } }), weeklyPva(), { width: 400, height: 300, registry });
    expect(r.diagnostics).toEqual([]);
    expect(registry.list().map((p) => p.id)).toContain('myLine');
    expect(registry.get('column')?.fieldRequirements.length).toBeGreaterThan(0);
  });

  it('produces an accessible description and data table', () => {
    const r = compileChart(presets.plannedVsActualShadedGap(), weeklyPva(), { width: 500, height: 300 });
    const d = r.scene.meta.description;
    expect(d.summary).toMatch(/^Shaded gap chart "Planned vs actual hours" with 2 series: Planned, Actual\./);
    expect(d.summary).toContain('cross');
    expect(d.table.columns).toEqual(['isoWeek', 'Planned', 'Actual']);
    expect(d.table.rows).toHaveLength(20);
    const scatter = compileChart(spec('s', { type: 'scatter', encodings: { x: 'x', y: 'y' }, accessibility: { description: 'Custom' } }), scatterData(), { width: 300, height: 200 });
    expect(scatter.scene.meta.description.summary).toBe('Custom');
    expect(scatter.scene.meta.description.table.rows).toHaveLength(15);
  });
});
