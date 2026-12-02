import { describe, expect, it } from 'vitest';
import type { ChartSpec, DataTable } from '@chartmaker/contracts';
import { validateChartSpec } from '@chartmaker/contracts';
import { compileChart, coreRegistry, PALETTES } from '@chartmaker/chart-engine';
import {
  INSPECTABLE_ELEMENTS,
  applyPropertyChange,
  contrastRatio,
  copyStyle,
  deltaE,
  ensureElement,
  familyOptionPaths,
  getIn,
  humanize,
  paletteIssues,
  parseColorList,
  pasteStyle,
  propertyFromSchema,
  propertySchemaFor,
  selectionFromMark,
  selectionLabel,
  setIn,
  simulateCvd,
  unescapeIdPart,
} from './index.js';
import type { ElementSelection } from './index.js';

const base: ChartSpec = {
  specVersion: 1,
  id: 'pva',
  type: 'line',
  title: 'Hours',
  encodings: { x: 'week', y: ['planned', 'actual'] },
  axes: { y: { title: 'Hours', gridlines: { major: true } } },
  referenceLines: [{ id: 'target', axis: 'y', value: 400 }],
  annotations: [{ id: 'n1', kind: 'text', text: 'Spike', target: { x: 'W14' } }],
};

const data: DataTable = {
  fields: [
    { name: 'week', type: 'string' },
    { name: 'planned', type: 'number' },
    { name: 'actual', type: 'number' },
  ],
  columns: { week: ['W1', 'W2', 'W3'], planned: [1, 2, 3], actual: [2, 1, 4] },
};

const sample: ElementSelection[] = [
  { element: 'chart' },
  { element: 'chartArea' },
  { element: 'plotArea' },
  { element: 'title' },
  { element: 'subtitle' },
  { element: 'legend' },
  { element: 'axis', axis: 'y' },
  { element: 'axisTitle', axis: 'y' },
  { element: 'gridlines', axis: 'y', which: 'major' },
  { element: 'series', seriesKey: 'planned' },
  { element: 'point', seriesKey: 'planned', point: { x: 'W2' } },
  { element: 'dataLabels' },
  { element: 'dataLabels', seriesKey: 'actual', point: { index: 1 } },
  { element: 'dataTable' },
  { element: 'trendline', seriesKey: 'actual', index: 0 },
  { element: 'errorBars', seriesKey: 'actual', direction: 'y' },
  { element: 'upDownBars' },
  { element: 'highLowLines' },
  { element: 'dropLines' },
  { element: 'seriesLines' },
  { element: 'referenceLine', id: 'target' },
  { element: 'referenceBand', index: 0 },
  { element: 'annotation', id: 'n1' },
  { element: 'theme' },
  { element: 'legendEntry', seriesKey: 'planned' },
];

describe('paths', () => {
  it('sets immutably, creates intermediates, removes on undefined and expands string shorthands', () => {
    const s = setIn(base, ['axes', 'x', 'labels', 'rotation'], -45);
    expect(s).not.toBe(base);
    expect(base.axes?.x).toBeUndefined();
    expect(getIn(s, ['axes', 'x', 'labels', 'rotation'])).toBe(-45);
    expect(s.axes?.y).toBe(base.axes?.y);
    const t = setIn(base, ['title', 'style', 'font', 'size'], 18);
    expect(t.title).toEqual({ text: 'Hours', style: { font: { size: 18 } } });
    const removed = setIn(s, ['axes', 'x', 'labels', 'rotation'], undefined);
    expect(removed.axes?.x).toBeUndefined();
    expect(setIn({ a: [1, 2, 3] }, ['a', 1], undefined)).toEqual({ a: [1, 3] });
    expect(getIn(base, ['nope', 0, 'x'])).toBeUndefined();
  });

  it('ensures element entries (series, point overrides, trendlines, object titles)', () => {
    const r = ensureElement(base, { element: 'point', seriesKey: 'actual', point: { x: 'W2' } });
    expect(r.base).toEqual(['series', 0, 'points', 0]);
    expect(r.spec.series).toEqual([{ key: 'actual', points: [{ match: { x: 'W2' } }] }]);
    const again = ensureElement(r.spec, { element: 'point', seriesKey: 'actual', point: { x: 'W2' } });
    expect(again.spec).toBe(r.spec);
    expect(ensureElement(base, { element: 'axisTitle', axis: 'y' }).spec.axes?.y?.title).toEqual({ text: 'Hours' });
    expect(ensureElement(base, { element: 'gridlines', axis: 'y', which: 'major' }).spec.axes?.y?.gridlines?.major).toEqual({ visible: true });
    expect(ensureElement(base, { element: 'trendline', seriesKey: 'planned', index: 0 }).spec.series?.[0]?.trendlines).toEqual([{ type: 'linear' }]);
    expect(ensureElement(base, { element: 'referenceLine', id: 'target' }).base).toEqual(['referenceLines', 0]);
  });
});

describe('property schema', () => {
  it('every element type has an inspector with at least one property (CU-01)', () => {
    expect(new Set(sample.map((s) => s.element))).toEqual(new Set(INSPECTABLE_ELEMENTS));
    for (const sel of sample) {
      const { spec, base: b } = ensureElement(base, sel);
      const groups = propertySchemaFor(spec, sel, b);
      expect(groups.flatMap((g) => g.properties).length, sel.element).toBeGreaterThan(0);
      for (const g of groups) for (const p of g.properties) expect(p.path.length).toBeGreaterThan(0);
      expect(selectionLabel(sel)).toBeTruthy();
    }
  });

  it('axes expose every SPEC §7.3 option', () => {
    const ids = propertySchemaFor(base, { element: 'axis', axis: 'y' }, ['axes', 'y']).flatMap((g) => g.properties.map((p) => p.path.slice(2).join('.')));
    for (const k of ['type', 'logBase', 'baseUnit', 'reverse', 'min', 'max', 'majorUnit', 'minorUnit', 'crossesAt', 'displayUnits', 'showDisplayUnitsLabel', 'numberFormat', 'labels.rotation', 'labels.interval', 'majorTickMark', 'minorTickMark', 'line']) expect(ids).toContain(k);
  });

  it('derives every family option from the JSON Schema via supportedOptions', () => {
    for (const p of coreRegistry.list()) {
      const spec = { ...base, type: p.id };
      const groups = propertySchemaFor(spec, { element: 'chart' }, []);
      const props = groups.flatMap((g) => g.properties);
      for (const path of familyOptionPaths(p.id)) {
        const parts = path.split('.');
        if (parts.length > 2) expect(props.some((x) => x.path.join('.') === path), `${p.id}: ${path}`).toBe(true);
      }
    }
    const pie = propertySchemaFor({ ...base, type: 'doughnut' }, { element: 'chart' }, []).flatMap((g) => g.properties);
    expect(pie.find((x) => x.id === 'options.pie.holeSize')).toMatchObject({ control: 'number', min: 10, max: 90 });
    expect(pie.find((x) => x.id === 'options.pie.splitBy')).toBeUndefined();
    const ofPie = propertySchemaFor({ ...base, type: 'pieOfPie' }, { element: 'chart' }, []).flatMap((g) => g.properties);
    expect(ofPie.find((x) => x.id === 'options.pie.splitBy')?.options?.map((o) => o.value)).toEqual(['position', 'value', 'percent', 'custom']);
    expect(propertyFromSchema(['options', 'x', 'lineColor'], { type: 'string' }).control).toBe('color');
    expect(propertyFromSchema(['options', 'x', 'ranges'], { type: 'array', items: { type: 'number' } }).control).toBe('numberList');
    expect(propertyFromSchema(['options', 'x', 'colors'], { type: 'array', items: { type: 'string' } }).control).toBe('palette');
    expect(propertyFromSchema(['options', 'x', 'cone'], { type: 'object' }).control).toBe('json');
    expect(propertyFromSchema(['options', 'x', 'y'], undefined).control).toBe('json');
    expect(humanize('holeSize')).toBe('Hole size');
  });

  it('applies a property change immutably with an undo description; result stays schema-valid', () => {
    const sel: ElementSelection = { element: 'series', seriesKey: 'planned' };
    const { spec, base: b } = ensureElement(base, sel);
    const width = propertySchemaFor(spec, sel, b).flatMap((g) => g.properties).find((p) => p.control === 'stroke');
    expect(width).toBeDefined();
    const r = applyPropertyChange(base, sel, width as NonNullable<typeof width>, { color: '#ff0000', width: 3, dash: 'dash' });
    expect(r.description).toBe('Series planned: Line / border → edited');
    expect(r.spec.series?.[0]).toEqual({ key: 'planned', style: { stroke: { color: '#ff0000', width: 3, dash: 'dash' } } });
    const v = validateChartSpec(r.spec);
    expect(v.valid).toBe(true);
    expect(compileChart(r.spec, data, { width: 300, height: 200 }).diagnostics.filter((d) => d.level === 'error')).toEqual([]);
  });
});

describe('copy / paste style and format painter', () => {
  const styled: ChartSpec = { ...base, series: [{ key: 'planned', label: 'Plan', curve: 'smooth', style: { stroke: { color: '#123456', width: 3 }, marker: { shape: 'diamond' } } }] };

  it('copies formatting only (no labels, keys or data) and pastes onto another series', () => {
    const c = copyStyle(styled, { element: 'series', seriesKey: 'planned' });
    expect(c.values).toEqual({ style: { stroke: { color: '#123456', width: 3 }, marker: { shape: 'diamond' } }, curve: 'smooth' });
    const out = pasteStyle(styled, { element: 'series', seriesKey: 'actual' }, c);
    expect(out.series?.[1]).toEqual({ key: 'actual', style: { stroke: { color: '#123456', width: 3 }, marker: { shape: 'diamond' } }, curve: 'smooth' });
    expect(out.series?.[0]?.label).toBe('Plan');
  });

  it('format painter across compatible elements (series → point, trendline → gridlines)', () => {
    const c = copyStyle(styled, { element: 'series', seriesKey: 'planned' });
    const p = pasteStyle(styled, { element: 'point', seriesKey: 'planned', point: { x: 'W2' } }, c);
    expect(p.series?.[0]?.points?.[0]?.style?.stroke?.color).toBe('#123456');
    expect(p.series?.[0]?.points?.[0]).not.toHaveProperty('curve');
    const trend = setIn(base, ['series', 0], { key: 'actual', trendlines: [{ type: 'linear', style: { stroke: { color: '#00ff00', width: 2 } } }] });
    const tc = copyStyle(trend, { element: 'trendline', seriesKey: 'actual', index: 0 });
    const g = pasteStyle(trend, { element: 'gridlines', axis: 'y', which: 'major' }, tc);
    expect(g.axes?.y?.gridlines?.major).toEqual({ visible: true, style: { color: '#00ff00', width: 2 } });
    const back = pasteStyle(g, { element: 'trendline', seriesKey: 'actual', index: 0 }, copyStyle(g, { element: 'gridlines', axis: 'y', which: 'major' }));
    expect(back.series?.[0]?.trendlines?.[0]?.style).toEqual({ stroke: { color: '#00ff00', width: 2 } });
  });

  it('pastes only the shared style onto unrelated elements', () => {
    const c = copyStyle({ ...base, legend: { position: 'right', style: { font: { size: 14 } } } }, { element: 'legend' });
    const out = pasteStyle(base, { element: 'dataLabels' }, c);
    expect(out.dataLabels).toEqual({ style: { font: { size: 14 } } });
    expect(JSON.stringify(out)).not.toContain('"right"');
  });
});

describe('selectionFromMark', () => {
  const spec: ChartSpec = { ...base, type: 'column', dataLabels: { visible: true }, lines: { upDownBars: { visible: true } } };
  const scene = compileChart(spec, data, { width: 400, height: 260 }).scene;
  it.each([
    ['c-pva-chart_2darea', { element: 'chartArea' }],
    ['c-pva-title', { element: 'title' }],
    ['c-pva-legend', { element: 'legend' }],
    ['c-pva-axis-y-label-2', { element: 'axis', axis: 'y' }],
    ['c-pva-axis-x2-title', { element: 'axisTitle', axis: 'x2' }],
    ['c-pva-grid-y-major-1', { element: 'gridlines', axis: 'y', which: 'major' }],
    ['c-pva-series-planned', { element: 'series', seriesKey: 'planned' }],
    ['c-pva-series-planned-point-2', { element: 'point', seriesKey: 'planned', point: { index: 2 } }],
    ['c-pva-label-actual-1-text', { element: 'dataLabels', seriesKey: 'actual', point: { index: 1 } }],
    ['c-pva-trend-actual-0', { element: 'trendline', seriesKey: 'actual', index: 0 }],
    ['c-pva-errorbar-actual-y-3', { element: 'errorBars', seriesKey: 'actual', direction: 'y' }],
    ['c-pva-updown-2', { element: 'upDownBars' }],
    ['c-pva-highlow-2', { element: 'highLowLines' }],
    ['c-pva-drop-a-2', { element: 'dropLines' }],
    ['c-pva-seriesline-a-2', { element: 'seriesLines' }],
    ['c-pva-refline-target-line', { element: 'referenceLine', id: 'target' }],
    ['c-pva-refband-0', { element: 'referenceBand', index: 0 }],
    ['c-pva-annotation-n1', { element: 'annotation', id: 'n1' }],
    ['c-pva-datatable-cell-1', { element: 'dataTable' }],
    ['c-pva-plot_2darea', { element: 'plotArea' }],
    ['c-pva-subtitle', { element: 'subtitle' }],
    ['c-pva-data_2dlabels', { element: 'dataLabels' }],
    ['c-pva-gridlines', { element: 'gridlines', axis: 'y', which: 'major' }],
  ] as [string, ElementSelection][])('%s', (id, sel) => {
    expect(selectionFromMark(id)).toEqual(sel);
  });

  it('uses scene datums for exact series keys and point x values', () => {
    const point = scene.root.children.length ? findId(scene.root, /-series-actual-point-1$/) : undefined;
    expect(point).toBeDefined();
    expect(selectionFromMark(point as string, scene)).toEqual({ element: 'point', seriesKey: 'actual', point: { x: 'W2' } });
    const legend = findId(scene.root, /-legend-item-planned$/);
    expect(selectionFromMark(legend as string, scene)).toEqual({ element: 'series', seriesKey: 'planned' });
    expect(selectionFromMark('c-pva-unknown-thing')).toEqual({ element: 'chartArea' });
  });

  it('decodes escaped id parts', () => {
    expect(unescapeIdPart('Team_20610')).toBe('Team 610');
    expect(unescapeIdPart('a_2db')).toBe('a-b');
  });
});

function findId(n: { id: string; kind: string; children?: unknown[] }, re: RegExp): string | undefined {
  if (re.test(n.id)) return n.id;
  for (const c of (n.children ?? []) as { id: string; kind: string; children?: unknown[] }[]) {
    const hit = findId(c, re);
    if (hit) return hit;
  }
  return undefined;
}

describe('colour checks', () => {
  it('WCAG contrast and luminance', () => {
    expect(contrastRatio('#000000', '#ffffff')).toBeCloseTo(21);
    expect(contrastRatio('#777777', '#ffffff')).toBeCloseTo(4.48, 1);
  });
  it('CVD simulation collapses red/green for deuteranopia but not for normal vision', () => {
    const red = '#d62728';
    const green = '#2ca02c';
    expect(deltaE(red, green)).toBeGreaterThan(50);
    expect(deltaE(simulateCvd(red, 'deuteranopia'), simulateCvd(green, 'deuteranopia'))).toBeLessThan(deltaE(red, green) / 2);
    expect(simulateCvd('#ffffff', 'protanopia')).toBe('#ffffff');
  });
  it('the default palettes pass; problem palettes are flagged', () => {
    expect(paletteIssues(PALETTES['calm']?.light ?? [], '#ffffff').filter((i) => i.kind === 'cvd')).toEqual([]);
    const bad = paletteIssues(['#ff0000', '#00aa00', '#fefefe', 'nope'], '#ffffff');
    expect(bad.map((i) => i.kind).sort()).toEqual(['contrast', 'cvd', 'invalid']);
    expect(parseColorList('#aabbcc, 112233\n#abc')).toEqual(['#AABBCC', '#112233', '#ABC']);
  });
});

describe('3-D format / 3-D rotation (true 3-D types)', () => {
  it('lists the 3-D section with Excel labels for every 3-D type, and edits it immutably', () => {
    for (const type of ['column3d', 'bar3d', 'line3d', 'area3d', 'pie3d', 'doughnut3d']) {
      const groups = propertySchemaFor({ ...base, type }, { element: 'chart' }, []);
      const g = groups.find((x) => x.id === 'options.threeD');
      expect(g?.label, type).toBe('3-D format / 3-D rotation');
      expect(g?.properties.map((p) => p.label)).toEqual(expect.arrayContaining(['X rotation (°)', 'Y rotation (°)', 'Perspective (°)', 'Height (% of base)']));
    }
    const col = propertySchemaFor({ ...base, type: 'column3d' }, { element: 'chart' }, []);
    const props = col.flatMap((g) => g.properties);
    expect(props.find((p) => p.id === 'options.threeD.rotationY')).toMatchObject({ control: 'number', min: -90, max: 90 });
    expect(props.find((p) => p.id === 'options.threeD.rightAngleAxes')).toMatchObject({ control: 'boolean', label: 'Right-angle axes' });
    expect(props.find((p) => p.id === 'options.threeD.shape')?.options?.map((o) => o.value)).toEqual(['box', 'pyramid', 'pyramidToMax', 'cone', 'coneToMax', 'cylinder']);
    expect(props.map((p) => p.label)).toEqual(expect.arrayContaining(['Depth (% of base)', 'Gap depth (%)', 'Gap width (%)', 'Column shape', 'Wall colour', 'Floor colour']));
    expect(props.find((p) => p.id === 'options.threeD.wallColor')?.control).toBe('color');
    expect(col.find((g) => g.id === 'type')?.properties.some((p) => p.id === 'variant')).toBe(true);
    // Pies have no shape / right-angle axes; the 3-D line has no variant.
    const pie = propertySchemaFor({ ...base, type: 'pie3d' }, { element: 'chart' }, []).flatMap((g) => g.properties);
    expect(pie.find((p) => p.id === 'options.threeD.shape')).toBeUndefined();
    expect(pie.find((p) => p.id === 'options.threeD.rightAngleAxes')).toBeUndefined();
    expect(propertySchemaFor({ ...base, type: 'line3d' }, { element: 'chart' }, []).find((g) => g.id === 'type')?.properties.some((p) => p.id === 'variant')).toBe(false);
    const rot = props.find((p) => p.id === 'options.threeD.rotationX') as NonNullable<(typeof props)[number]>;
    const r = applyPropertyChange({ ...base, type: 'column3d' }, { element: 'chart' }, rot, 40);
    expect(r.spec.options?.threeD?.rotationX).toBe(40);
    expect(validateChartSpec(r.spec).valid).toBe(true);
    // Other family groups keep their humanized labels.
    expect(propertySchemaFor({ ...base, type: 'doughnut' }, { element: 'chart' }, []).find((g) => g.id === 'options.pie')?.label).toBe('Pie options');
  });

  it('opens a clicked 3-D face as its data point', () => {
    const data: DataTable = { fields: [{ name: 'team', type: 'string' }, { name: 'hours', type: 'number' }], columns: { team: ['610', '620'], hours: [5, 7] } };
    const spec: ChartSpec = { specVersion: 1, id: 'c3', type: 'column3d', variant: 'clustered', encodings: { x: 'team', y: 'hours' } };
    const { scene } = compileChart(spec, data, { width: 300, height: 200 });
    const face = /"id":"(c-c3-series-hours-point-1-solid-[^"]+)"/.exec(JSON.stringify(scene.root))?.[1] as string;
    expect(face).toBeTruthy();
    expect(selectionFromMark(face, scene)).toMatchObject({ element: 'point', seriesKey: 'hours' });
  });
});
