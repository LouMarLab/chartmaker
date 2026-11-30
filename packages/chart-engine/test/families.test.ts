import { describe, expect, it } from 'vitest';
import fc from 'fast-check';
import type { ChartSpec, DataTable, Scene, SceneNode } from '@chartmaker/contracts';
import { validateChartSpec } from '@chartmaker/contracts';
import {
  boxStats,
  bubbleDiameter,
  calendarWeeks,
  cellTriangles,
  bandPolygon,
  compileChart,
  conditionalDecorator,
  contourThresholds,
  controlLimits,
  coreRegistry,
  detectViolations,
  facetGrid,
  familyPlugins,
  funnelWidths,
  heatColorMapping,
  histogramBins,
  isoSegment,
  kpiFigures,
  lightTheme,
  marimekkoCells,
  paretoOrder,
  partition,
  pieAngles,
  pivotMatrix,
  polyArea,
  quantile,
  renderSvgString,
  ruleSet,
  sCurveForecast,
  sankeyLayout,
  splitSecondPlot,
  spokeAngle,
  spreadLabels,
  squarify,
  waterfallSteps,
  WorkTable,
  gapHelpers,
  presetIndex,
  presets,
  workbookPresets,
} from '../src/index.js';
import type { HNode, SankeyLinkInput } from '../src/index.js';
import { familyGallery, presetGallery } from './family-gallery.js';
import * as F from './family-fixtures.js';

function all(n: SceneNode): SceneNode[] {
  return n.kind === 'group' ? [n, ...n.children.flatMap(all)] : [n];
}
function marks(scene: Scene, role?: string): SceneNode[] {
  return all(scene.root).filter((m) => (role ? m.role === role : true));
}
function spec(id: string, over: Partial<ChartSpec>): ChartSpec {
  return { specVersion: 1, id, type: 'column', encodings: {}, ...over };
}

describe('family gallery: SVG snapshots (deterministic)', () => {
  it.each(familyGallery)('%s', async (name, s, data) => {
    const v = validateChartSpec(s);
    expect(v.valid ? [] : v.issues).toEqual([]);
    const r = compileChart(s, data, { width: 480, height: 300 });
    expect(r.diagnostics.filter((d) => d.level === 'error')).toEqual([]);
    const svg = renderSvgString(r.scene);
    expect(renderSvgString(compileChart(s, data, { width: 480, height: 300 }).scene)).toBe(svg);
    const ids = marks(r.scene).map((m) => m.id);
    expect(new Set(ids).size).toBe(ids.length);
    // Every focusable mark has an accessible name.
    for (const m of marks(r.scene)) if (m.aria?.focusable) expect(m.aria.label).toBeTruthy();
    await expect(svg).toMatchFileSnapshot(`__snapshots__/families/${name}.svg`);
  });

  const subset = ['pie', 'doughnut', 'heatmap', 'stock-ohlc-volume', 'box-whisker', 'waterfall', 'treemap', 'sankey', 's-curve-forecast', 'capacity-demand', 'gantt', 'pivot', 'kpi', 'control-chart'];
  it.each(familyGallery.filter(([n]) => subset.includes(n)))('%s – dark theme, small size', async (name, s, data) => {
    const r = compileChart(s, data, { width: 320, height: 200, theme: 'dark' });
    expect(r.diagnostics.filter((d) => d.level === 'error')).toEqual([]);
    const svg = renderSvgString(r.scene);
    expect(svg).toContain('#191919');
    await expect(svg).toMatchFileSnapshot(`__snapshots__/families/${name}-dark-320.svg`);
  });

  it('never produces non-finite geometry at tiny sizes', () => {
    for (const [, s, data] of familyGallery) {
      const svg = renderSvgString(compileChart(s, data, { width: 60, height: 30 }).scene);
      expect(svg).not.toMatch(/NaN|Infinity/);
    }
  });

  it('registers every family with gallery metadata and field requirements', () => {
    for (const p of familyPlugins) {
      expect(coreRegistry.get(p.id)).toBe(p);
      expect(p.gallery?.group).toBeTruthy();
      expect(p.supportedOptions.length).toBeGreaterThan(0);
    }
    expect(familyPlugins.map((p) => p.id)).toEqual(expect.arrayContaining(['pie', 'doughnut', 'pieOfPie', 'barOfPie', 'bubble', 'radar', 'heatmap', 'contour', 'calendarHeatmap', 'stock', 'histogram', 'pareto', 'boxWhisker', 'waterfall', 'funnel', 'treemap', 'sunburst', 'sankey', 'marimekko', 'sCurve', 'variance', 'dumbbell', 'lollipop', 'bullet', 'capacityDemand', 'slope', 'controlChart', 'gantt', 'sparkline', 'kpi', 'table', 'pivot']));
  });
});

describe('pie family', () => {
  it('angles sum to 2π from the first-slice angle, negatives by absolute value', () => {
    const a = pieAngles([1, 2, -1, null, 0], 90);
    expect(a[0]?.a0).toBeCloseTo(Math.PI / 2);
    expect((a[4]?.a1 ?? 0) - (a[0]?.a0 ?? 0)).toBeCloseTo(2 * Math.PI);
    expect((a[1]?.a1 ?? 0) - (a[1]?.a0 ?? 0)).toBeCloseTo(Math.PI);
    expect(a[3]?.a1).toBe(a[3]?.a0);
  });

  it('splits points for pie-of-pie by position, value, percent and custom', () => {
    const v = [50, 30, 10, 6, 4];
    expect(splitSecondPlot(v, { splitBy: 'position', splitValue: 2 })).toEqual([false, false, false, true, true]);
    expect(splitSecondPlot(v, { splitBy: 'value', splitValue: 7 })).toEqual([false, false, false, true, true]);
    expect(splitSecondPlot(v, { splitBy: 'percent', splitValue: 10.5 })).toEqual([false, false, true, true, true]);
    expect(splitSecondPlot(v, { splitBy: 'custom' }, [true, false, false, false, false])).toEqual([true, false, false, false, false]);
  });

  it('explodes a slice along its bisector and labels percentages', () => {
    const [, s, data] = familyGallery.find(([n]) => n === 'pie-exploded') as [string, ChartSpec, DataTable];
    const r = compileChart(s, data, { width: 480, height: 300 });
    const slices = marks(r.scene, 'series-mark');
    expect(slices).toHaveLength(7);
    const pie = compileChart({ ...s, id: 'p2', dataLabels: { visible: true, contents: ['percentage'] } }, data, { width: 480, height: 300 });
    const labels = marks(pie.scene, 'data-label').filter((m) => m.kind === 'text').map((m) => (m.kind === 'text' ? m.text : ''));
    expect(labels).toContain('40%');
  });

  it('pie-of-pie draws an "Other" slice and two series lines', () => {
    const [, s, data] = familyGallery.find(([n]) => n === 'pie-of-pie') as [string, ChartSpec, DataTable];
    const r = compileChart(s, data, { width: 480, height: 300 });
    expect(marks(r.scene).some((m) => m.id.endsWith('-other'))).toBe(true);
    expect(marks(r.scene, 'series-line-connector')).toHaveLength(2);
  });
});

describe('bubble and radar', () => {
  it('bubble diameter in area and width mode (AL-22)', () => {
    expect(bubbleDiameter(100, 100, 400)).toBeCloseTo(100);
    expect(bubbleDiameter(25, 100, 400)).toBeCloseTo(50);
    expect(bubbleDiameter(25, 100, 400, { sizeRepresents: 'width' })).toBeCloseTo(25);
    expect(bubbleDiameter(100, 100, 400, { scale: 50 })).toBeCloseTo(50);
    expect(bubbleDiameter(1, 0, 400)).toBe(0);
  });
  it('hides negative bubbles unless requested', () => {
    const s = spec('b', { type: 'bubble', encodings: { x: 'rate', y: 'capacity', size: 'backlog', series: 'hull' } });
    const a = marks(compileChart(s, F.bubbleData(), { width: 400, height: 300 }).scene, 'series-mark').length;
    const b = marks(compileChart({ ...s, options: { bubble: { showNegative: true } } }, F.bubbleData(), { width: 400, height: 300 }).scene, 'series-mark').length;
    expect(b).toBe(a + 1);
  });
  it('radar spokes run clockwise from 12 o’clock', () => {
    expect(spokeAngle(0, 6)).toBe(0);
    expect(spokeAngle(3, 6)).toBeCloseTo(Math.PI);
  });
});

describe('heatmaps and contours', () => {
  it('maps sequential, diverging, banded and ordinal colours', () => {
    const seq = heatColorMapping([0, 5, 10], {}, lightTheme, String);
    expect(seq.color(0)).toBe(lightTheme.palettes.sequential[0]?.toLowerCase());
    expect(seq.stops).toHaveLength(5);
    const div = heatColorMapping([-2, 2], { midpoint: 0 }, lightTheme, String);
    expect(div.domain).toEqual([-2, 2]);
    const bands = heatColorMapping([0, 99], { colorScale: 'bands', bandUnit: 25 }, lightTheme, String);
    expect(bands.stops).toHaveLength(4);
    expect(bands.color(10)).toBe(bands.color(20));
    expect(bands.color(10)).not.toBe(bands.color(30));
    const ord = heatColorMapping([0, 3], { colorScale: 'ordinal' }, lightTheme, String);
    expect(ord.color(3)).toBe(lightTheme.colors.negative);
    expect(ord.color(7)).toBeUndefined();
  });

  it('marching triangles: band polygons tile each cell and isolines interpolate exactly', () => {
    const tris = cellTriangles([0, 0, 0], [10, 0, 10], [10, 10, 20], [0, 10, 10]);
    const thresholds = contourThresholds(0, 20, { majorUnit: 5 });
    expect(thresholds).toEqual([0, 5, 10, 15, 20]);
    const edges = [-Infinity, 5, 10, 15, Infinity];
    let area = 0;
    for (const t of tris) for (let i = 0; i + 1 < edges.length; i++) area += polyArea(bandPolygon(t, edges[i] as number, edges[i + 1] as number));
    expect(area).toBeCloseTo(100, 6);
    const seg = isoSegment(tris[0] as never, 5);
    expect(seg).toBeDefined();
    // z = x along the bottom edge: the level-5 isoline crosses it at x = 5.
    expect(seg?.some(([x, y]) => Math.abs(x - 5) < 1e-9 && Math.abs(y) < 1e-9)).toBe(true);
    expect(isoSegment(tris[0] as never, 50)).toBeUndefined();
  });

  it('property: isobands partition any cell (areas sum to the cell area)', () => {
    fc.assert(
      fc.property(fc.array(fc.double({ min: -50, max: 50, noNaN: true }), { minLength: 4, maxLength: 4 }), fc.array(fc.double({ min: -60, max: 60, noNaN: true }), { minLength: 1, maxLength: 6 }), (z, th) => {
        const tris = cellTriangles([0, 0, z[0] as number], [1, 0, z[1] as number], [1, 1, z[2] as number], [0, 1, z[3] as number]);
        const edges = [-Infinity, ...[...new Set(th)].sort((a, b) => a - b), Infinity];
        let area = 0;
        for (const t of tris) for (let i = 0; i + 1 < edges.length; i++) area += polyArea(bandPolygon(t, edges[i] as number, edges[i + 1] as number));
        return Math.abs(area - 1) < 1e-6;
      }),
      { numRuns: 200 },
    );
  });

  it('calendar: 2026 renders 53 ISO-week columns', () => {
    expect(calendarWeeks(Date.UTC(2026, 0, 1), Date.UTC(2026, 11, 31))).toBe(53);
    expect(calendarWeeks(Date.UTC(2027, 0, 4), Date.UTC(2027, 0, 10))).toBe(1);
    const r = compileChart(spec('cal', { type: 'calendarHeatmap', encodings: { x: 'date', y: 'hours' } }), F.dailyHours(), { width: 800, height: 200 });
    expect(marks(r.scene, 'series-mark').length).toBe(F.dailyHours().columns['hours']?.length ? 313 : 0);
  });
});

describe('stock', () => {
  it('draws candles with up/down fills, wicks and a volume axis', () => {
    const [, s, data] = familyGallery.find(([n]) => n === 'stock-ohlc-volume') as [string, ChartSpec, DataTable];
    const r = compileChart(s, data, { width: 600, height: 300 });
    const candles = marks(r.scene, 'up-down-bar');
    expect(candles).toHaveLength(20);
    expect(new Set(candles.map((c) => (c.kind === 'rect' ? String(c.fill) : ''))).size).toBe(2);
    expect(marks(r.scene, 'high-low-line')).toHaveLength(20);
    expect(r.scene.meta.scales.map((x) => x.axis)).toContain('y2');
    const c0 = candles[0];
    expect(c0?.datum?.values).toMatchObject({ open: 100 });
  });
});

describe('histogram and Pareto', () => {
  it('bins Excel-style with right-closed intervals and overflow/underflow', () => {
    const v = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10];
    const b = histogramBins(v, { binWidth: 3 });
    expect(b.map((x) => x.label)).toEqual(['[1, 4]', '(4, 7]', '(7, 10]']);
    expect(b.map((x) => x.count)).toEqual([4, 3, 3]);
    const o = histogramBins(v, { binWidth: 2, underflow: 3, overflow: 8 });
    expect(o.map((x) => x.label)).toEqual(['≤ 3', '(3, 5]', '(5, 7]', '(7, 9]', '> 8']);
    expect(o[0]?.count).toBe(3);
    expect(o[o.length - 1]?.count).toBe(2);
    expect(o.reduce((t, x) => t + x.count, 0)).toBe(10);
    expect(histogramBins(v, { binning: 'count', binCount: 5 })).toHaveLength(5);
    // Automatic width: Scott's rule 3.5·s/n^(1/3).
    const auto = histogramBins(v);
    expect(auto[0]?.end ?? 0).toBeCloseTo(1 + (3.5 * 3.0276503540974917) / Math.cbrt(10), 6);
    expect(histogramBins([])).toEqual([]);
  });

  it('property: every value lands in exactly one bin', () => {
    fc.assert(
      fc.property(fc.array(fc.double({ min: -1000, max: 1000, noNaN: true }), { minLength: 1, maxLength: 80 }), fc.integer({ min: 1, max: 20 }), (v, k) => {
        return histogramBins(v, { binning: 'count', binCount: k }).reduce((t, b) => t + b.count, 0) === v.length;
      }),
      { numRuns: 200 },
    );
  });

  it('Pareto sorts descending (stable) and accumulates to 100 %', () => {
    const { order, cumulative } = paretoOrder([10, 30, 30, 20, 10]);
    expect(order).toEqual([1, 2, 3, 0, 4]);
    expect(cumulative.map((c) => Math.round(c * 1000) / 1000)).toEqual([0.3, 0.6, 0.8, 0.9, 1]);
    expect(paretoOrder([5, 1, 9], [true, false, true]).order).toEqual([2, 0, 1]);
    const r = compileChart(spec('p', { type: 'pareto', encodings: { x: 'reason', y: 'hours' } }), F.durations(), { width: 480, height: 300 });
    const y2 = r.scene.meta.scales.find((x) => x.axis === 'y2');
    expect(y2?.domain).toEqual([0, 1]);
    const cum = r.bound.series.find((x) => x.yAxis === 'y2');
    expect(cum?.points[cum.points.length - 1]?.y).toBeCloseTo(1);
  });
});

describe('box & whisker', () => {
  // Excel QUARTILE.EXC / QUARTILE.INC reference values.
  const cases: [number[], number, number, number, number][] = [
    [[1, 2, 3, 4], 1.25, 3.75, 1.75, 3.25],
    [[1, 2, 3, 4, 5], 1.5, 4.5, 2, 4],
    [[1, 2, 3, 4, 5, 6], 1.75, 5.25, 2.25, 4.75],
    [[1, 2, 3, 4, 5, 6, 7], 2, 6, 2.5, 5.5],
    [[1, 2, 3, 4, 5, 6, 7, 8], 2.25, 6.75, 2.75, 6.25],
  ];
  it.each(cases)('quartiles of %j match Excel', (v, exc1, exc3, inc1, inc3) => {
    expect(quantile(v, 0.25, 'exclusive')).toBeCloseTo(exc1);
    expect(quantile(v, 0.75, 'exclusive')).toBeCloseTo(exc3);
    expect(quantile(v, 0.25, 'inclusive')).toBeCloseTo(inc1);
    expect(quantile(v, 0.75, 'inclusive')).toBeCloseTo(inc3);
    expect(quantile(v, 0.5, 'exclusive')).toBeCloseTo(quantile(v, 0.5, 'inclusive'));
  });

  it('whiskers stop at the last point inside the 1.5·IQR fences; outliers beyond', () => {
    const b = boxStats([1, 2, 3, 4, 5, 6, 7, 8, 100]);
    expect(b?.outliers).toEqual([100]);
    expect(b?.whiskerHigh).toBe(8);
    expect(b?.mean).toBeCloseTo(136 / 9);
    expect(boxStats([1, 2, 3, 100], { whiskers: 'minMax' })?.whiskerHigh).toBe(100);
    expect(boxStats([])).toBeUndefined();
    expect(quantile([7], 0.25)).toBe(7);
  });

  it('draws one box per category with outliers and mean markers', () => {
    const r = compileChart(spec('bw', { type: 'boxWhisker', encodings: { x: 'team', y: 'hours' } }), F.durations(), { width: 480, height: 300 });
    expect(marks(r.scene, 'series-mark')).toHaveLength(3);
    expect(marks(r.scene).filter((m) => m.id.includes('outlier')).length).toBeGreaterThanOrEqual(3);
    const box = marks(r.scene, 'series-mark')[0];
    expect(box?.datum?.values).toHaveProperty('median');
  });
});

describe('waterfall and funnel', () => {
  it('running totals with set-as-total points (AL-34)', () => {
    const steps = waterfallSteps([100, 20, -50, null, 70, 30], [true, false, false, false, true, false]);
    expect(steps.map((s) => s && [s.from, s.to, s.kind])).toEqual([[0, 100, 'total'], [100, 120, 'increase'], [120, 70, 'decrease'], null, [0, 70, 'total'], [70, 100, 'increase']]);
    expect(steps[5]?.running).toBe(100);
  });
  it('draws connectors and Increase/Decrease/Total legend entries', () => {
    const [, s, data] = familyGallery.find(([n]) => n === 'waterfall') as [string, ChartSpec, DataTable];
    const r = compileChart(s, data, { width: 480, height: 300 });
    expect(marks(r.scene, 'series-line-connector')).toHaveLength(7);
    const legend = marks(r.scene, 'legend-label').map((m) => (m.kind === 'text' ? m.text : ''));
    expect(legend).toEqual(['Increase', 'Decrease', 'Total']);
    const viaPoints = compileChart({ ...s, id: 'w2', options: {}, series: [{ key: 'delta', points: [{ match: { x: 'Plan' }, total: true }] }] }, data, { width: 480, height: 300 });
    expect(viaPoints.diagnostics.filter((d) => d.level === 'error')).toEqual([]);
  });
  it('funnel widths are proportional to the largest value', () => {
    expect(funnelWidths([200, 100, null, 50])).toEqual([1, 0.5, 0, 0.25]);
  });
});

describe('treemap and sunburst', () => {
  it('property: squarified tiles conserve area and stay inside the rectangle', () => {
    fc.assert(
      fc.property(fc.array(fc.double({ min: 0.01, max: 1000, noNaN: true }), { minLength: 1, maxLength: 40 }), fc.double({ min: 10, max: 800, noNaN: true }), fc.double({ min: 10, max: 600, noNaN: true }), (vals, w, h) => {
        const sorted = [...vals].sort((a, b) => b - a);
        const boxes = squarify(sorted, { x: 5, y: 7, width: w, height: h });
        const total = sorted.reduce((a, b) => a + b, 0);
        const area = boxes.reduce((t, b) => t + b.width * b.height, 0);
        if (Math.abs(area - w * h) > 1e-6 * w * h) return false;
        return boxes.every((b, i) => Math.abs((b.width * b.height) / (w * h) - (sorted[i] as number) / total) < 1e-6 && b.x >= 5 - 1e-6 && b.y >= 7 - 1e-6 && b.x + b.width <= 5 + w + 1e-6 && b.y + b.height <= 7 + h + 1e-6);
      }),
      { numRuns: 200 },
    );
  });

  it('leaf tile areas are proportional to hours', () => {
    const r = compileChart(spec('tm', { type: 'treemap', encodings: { hierarchy: ['hull', 'family', 'team'], y: 'hours' }, options: { treemap: { padding: 0 } } }), F.hierarchyHours(), { width: 500, height: 300 });
    const tiles = marks(r.scene, 'series-mark').filter((m) => m.kind === 'rect') as Extract<SceneNode, { kind: 'rect' }>[];
    expect(tiles).toHaveLength(11);
    const plot = r.scene.meta.plotArea;
    const area = tiles.reduce((t, b) => t + b.width * b.height, 0);
    expect(area).toBeCloseTo(plot.width * plot.height, -1);
    const big = tiles.find((t) => t.datum?.values['hours'] === 3200);
    expect(big ? (big.width * big.height) / area : 0).toBeCloseTo(3200 / 14300, 2);
  });

  it('sunburst partition spans are proportional within each parent', () => {
    const leaf = (name: string, value: number): HNode => ({ name, path: [name], depth: 2, value, children: [], branch: 0 });
    const root: HNode = { name: '', path: [], depth: 0, value: 10, branch: 0, children: [{ name: 'a', path: ['a'], depth: 1, value: 6, branch: 0, children: [leaf('a1', 4), leaf('a2', 2)] }, { name: 'b', path: ['b'], depth: 1, value: 4, branch: 1, children: [] }] };
    const arcs = partition(root);
    expect(arcs.map((a) => a.node.name)).toEqual(['a', 'a1', 'a2', 'b']);
    expect((arcs[0]?.a1 ?? 0) - (arcs[0]?.a0 ?? 0)).toBeCloseTo(2 * Math.PI * 0.6);
    expect((arcs[1]?.a1 ?? 0) - (arcs[1]?.a0 ?? 0)).toBeCloseTo(2 * Math.PI * 0.4);
    expect(arcs[3]?.a1).toBeCloseTo(2 * Math.PI);
  });
});

describe('Sankey', () => {
  const box = { x: 0, y: 0, width: 600, height: 400 };
  it('conserves flow per node and stacks link widths to node heights', () => {
    const links: SankeyLinkInput[] = [
      { source: 'A', target: 'X', value: 5 },
      { source: 'A', target: 'Y', value: 3 },
      { source: 'B', target: 'X', value: 2 },
      { source: 'X', target: 'Z', value: 7 },
      { source: 'Y', target: 'Z', value: 3 },
    ];
    const l = sankeyLayout(links, box);
    const byId = new Map(l.nodes.map((n) => [n.id, n]));
    expect(byId.get('X')?.inValue).toBe(7);
    expect(byId.get('X')?.outValue).toBe(7);
    expect(byId.get('Z')?.column).toBe(2);
    for (const n of l.nodes) {
      const out = l.links.filter((k) => k.source === n.id).reduce((t, k) => t + k.width, 0);
      if (n.outValue > 0) expect(out).toBeCloseTo(n.height, 6);
      expect(n.y).toBeGreaterThanOrEqual(-1e-6);
      expect(n.y + n.height).toBeLessThanOrEqual(400 + 1e-6);
    }
  });

  it('property: inflow equals outflow at every intermediate node of a layered flow', () => {
    fc.assert(
      fc.property(fc.array(fc.tuple(fc.integer({ min: 0, max: 2 }), fc.integer({ min: 0, max: 2 }), fc.integer({ min: 0, max: 2 }), fc.integer({ min: 1, max: 100 })), { minLength: 1, maxLength: 20 }), (rows) => {
        const links: SankeyLinkInput[] = [];
        for (const [a, b, c, v] of rows) links.push({ source: `0:${a}`, target: `1:${b}`, value: v }, { source: `1:${b}`, target: `2:${c}`, value: v });
        const l = sankeyLayout(links, box, { iterations: 6 });
        return l.nodes.filter((n) => n.id.startsWith('1:')).every((n) => Math.abs(n.inValue - n.outValue) < 1e-9) && l.links.every((k) => Number.isFinite(k.y0) && Number.isFinite(k.y1));
      }),
      { numRuns: 100 },
    );
  });
});

describe('Marimekko, slope, S-curve, variance and capacity', () => {
  it('Marimekko widths sum to 1 and shares to 1 per column', () => {
    const { cells, totals } = marimekkoCells([
      [10, 30],
      [30, 10],
    ]);
    expect(totals).toEqual([40, 40]);
    expect(cells[cells.length - 1]?.x1).toBeCloseTo(1);
    expect(cells.filter((c) => c.category === 0).reduce((t, c) => t + c.share, 0)).toBeCloseTo(1);
  });

  it('spreads slope labels without overlaps, keeping order and bounds', () => {
    const out = spreadLabels([10, 11, 12, 50], 10, 0, 100);
    expect(out[1]! - out[0]!).toBeGreaterThanOrEqual(10 - 1e-9);
    expect(out[2]! - out[1]!).toBeGreaterThanOrEqual(10 - 1e-9);
    expect(Math.max(...spreadLabels([95, 96, 97], 10, 0, 100))).toBeLessThanOrEqual(95 + 1e-9);
  });

  it('S-curve forecast: completion = data date + remaining / rate (BX-21..23)', () => {
    const xs = [0, 1, 2, 3, 4, 5];
    const cum = [0, 10, 25, 30, 50, 60];
    const f = sCurveForecast(xs, cum, { target: 100, recentPeriods: 2, chosenRate: 20, cone: { mode: 'rollingMinMax' } });
    expect(f?.recentRate).toBeCloseTo(15);
    expect(f?.completion.recent).toBeCloseTo(5 + 40 / 15);
    expect(f?.completion.chosen).toBeCloseTo(7);
    expect(f?.cone?.fast).toBeCloseTo(15);
    expect(f?.cone?.slow).toBeCloseTo(10);
    expect(sCurveForecast(xs, cum, { target: 50 })?.completion.recent).toBe(5);
    expect(sCurveForecast(xs, [0, 0, 0, 0, 0, 0], { target: 10 })?.completion.recent).toBe(Infinity);
    expect(sCurveForecast(xs, cum, { target: 100, recentPeriods: 2, cone: { mode: 'percent', percent: 20 } })?.cone?.fast).toBeCloseTo(15 * 1.2);
    expect(sCurveForecast([0], [1], { target: 3 })).toBeUndefined();
  });

  it('variance colours by polarity; capacity splits columns above capacity', () => {
    const v = compileChart(spec('v', { type: 'variance', encodings: { x: 'family', y: ['plan', 'hours'] } }), F.familyShares(), { width: 480, height: 300 });
    const diff = marks(v.scene).filter((m) => m.id.includes('variance-') && m.kind === 'rect');
    expect(diff).toHaveLength(7);
    expect(diff[0]?.datum?.values['variance']).toBe(200);
    const c = compileChart(spec('cap', { type: 'capacityDemand', encodings: { x: 'quarter', y: ['demand', 'rebalanced', 'capacity'], y2: 'backlog' } }), F.capacityQuarters(), { width: 480, height: 300 });
    const over = marks(c.scene, 'series-mark').filter((m) => m.id.includes('-over-'));
    expect(over).toHaveLength(3);
    expect(marks(c.scene, 'legend-label').map((m) => (m.kind === 'text' ? m.text : ''))).toContain('Over capacity');
  });
});

describe('control chart rules (AL-90/91)', () => {
  const lim = { mean: 0, sigma: 1 };
  const rules = (vals: number[], r: Parameters<typeof detectViolations>[2]): string[] => detectViolations(vals, lim, r).map((v) => v.rule);

  it('XmR sigma = MR̄ / 1.128; sample SD; baseline window', () => {
    const l = controlLimits([10, 12, 11, 13, 12]);
    expect(l?.mean).toBeCloseTo(11.6);
    expect(l?.sigma).toBeCloseTo(1.5 / 1.128);
    expect(controlLimits([2, 4, 4, 4, 5, 5, 7, 9], { sigma: 'sampleSd' })?.sigma).toBeCloseTo(2.138, 3);
    expect(controlLimits([1, 2, 100, 200], { baseline: { from: 0, to: 1 } })?.mean).toBe(1.5);
    expect(controlLimits([1])).toBeUndefined();
  });

  it('WE1/N1: one point beyond 3σ', () => {
    expect(rules([0, 3.5, 0], ['WE1'])).toEqual(['WE1']);
    expect(rules([0, 2.9, 0], ['N1'])).toEqual([]);
  });
  it('WE2/N5: 2 of 3 beyond 2σ on the same side', () => {
    expect(rules([2.5, 0, 2.2], ['WE2'])).toEqual(['WE2']);
    expect(rules([2.5, 0, -2.2], ['N5'])).toEqual([]);
  });
  it('WE3/N6: 4 of 5 beyond 1σ on the same side', () => {
    expect(rules([1.5, 1.2, 0, 1.1, 1.3], ['WE3'])).toEqual(['WE3']);
    expect(rules([1.5, 1.2, 0, 1.1, -1.3], ['N6'])).toEqual([]);
  });
  it('WE4: 8 in a row on one side; N2: 9 in a row', () => {
    const eight = [0.5, 0.2, 0.1, 0.4, 0.3, 0.6, 0.2, 0.1];
    expect(rules(eight, ['WE4'])).toEqual(['WE4']);
    expect(rules(eight, ['N2'])).toEqual([]);
    expect(rules([...eight, 0.3], ['N2'])).toEqual(['N2']);
    expect(rules([...eight.slice(0, 7), -0.1], ['WE4'])).toEqual([]);
  });
  it('N3: 6 in a row increasing or decreasing', () => {
    expect(rules([0, 0.1, 0.2, 0.3, 0.4, 0.5], ['N3'])).toEqual(['N3']);
    expect(rules([0.5, 0.4, 0.3, 0.2, 0.1, 0], ['N3'])).toEqual(['N3']);
    expect(rules([0, 0.1, 0.2, 0.3, 0.4, 0.4], ['N3'])).toEqual([]);
  });
  it('N4: 14 in a row alternating', () => {
    const alt = Array.from({ length: 14 }, (_, i) => (i % 2 ? 0.5 : -0.5));
    expect(rules(alt, ['N4'])).toEqual(['N4']);
    expect(detectViolations(alt, lim, ['N4'])[0]?.points).toHaveLength(14);
    expect(rules(alt.slice(0, 13), ['N4'])).toEqual([]);
  });
  it('N7: 15 within 1σ; N8: 8 outside 1σ on either side', () => {
    expect(rules(Array.from({ length: 15 }, (_, i) => (i % 2 ? 0.3 : -0.3)), ['N7'])).toEqual(['N7']);
    expect(rules(Array.from({ length: 14 }, () => 0.1), ['N7'])).toEqual([]);
    expect(rules([1.5, -1.5, 1.2, -1.2, 1.1, -1.4, 1.3, -1.6], ['N8'])).toEqual(['N8']);
    expect(rules([1.5, -1.5, 1.2, -1.2, 0.5, -1.4, 1.3, -1.6], ['N8'])).toEqual([]);
  });
  it('rule sets and highlighted violations with rule ids', () => {
    expect(ruleSet('nelson')).toHaveLength(8);
    expect(ruleSet('none')).toEqual([]);
    expect(ruleSet(undefined)).toEqual(['WE1', 'WE2', 'WE3', 'WE4']);
    const [, s, data] = familyGallery.find(([n]) => n === 'control-chart') as [string, ChartSpec, DataTable];
    const r = compileChart(s, data, { width: 480, height: 300 });
    const flagged = marks(r.scene).filter((m) => m.datum?.values['rules']);
    expect(flagged.length).toBeGreaterThan(0);
    expect(flagged.some((m) => String(m.datum?.values['rules']).includes('N1'))).toBe(true);
  });
});

describe('compact visuals, tables and facets', () => {
  it('KPI figures with polarity and thresholds', () => {
    const k = kpiFigures([10, 12, 9], { thresholds: { good: 11, bad: 8 } });
    expect(k).toMatchObject({ value: 9, comparison: 12, delta: -3, direction: 'bad', status: 'warning' });
    expect(k.deltaPct).toBeCloseTo(-0.25);
    expect(kpiFigures([10, 12, 9], { higherIsBetter: false }).direction).toBe('good');
    expect(kpiFigures([1, 2, 3], { value: 'sum', comparison: 5 })).toMatchObject({ value: 6, delta: 1 });
    expect(kpiFigures([], {})).toMatchObject({ value: null, direction: 'neutral' });
  });

  it('conditional formats: colour scale, data bars and icon sets', () => {
    const cs = conditionalDecorator([0, 50, 100], { type: 'colorScale' }, lightTheme);
    expect(cs(0)?.fill).toBe('#f8696b');
    expect(cs(100)?.fill).toBe('#63be7b');
    expect(cs(50)?.fill).toBe('#ffeb84');
    const db = conditionalDecorator([-10, 30], { type: 'dataBar' }, lightTheme);
    expect(db(-10)?.bar).toMatchObject({ from: 0, to: 0.25, color: lightTheme.colors.negative });
    expect(db(30)?.bar?.to).toBeCloseTo(1);
    const ic = conditionalDecorator([0, 100], { type: 'iconSet', icons: 'trafficLights3' }, lightTheme);
    expect(ic(10)?.icon?.color).toBe('#e5534b');
    expect(ic(90)?.icon?.color).toBe('#2da44e');
    expect(conditionalDecorator([0, 100], { type: 'iconSet', reverse: true }, lightTheme)(90)?.icon?.shape).toBe('down');
  });

  it('pivot matrix with totals and distinct counts', () => {
    const t = WorkTable.from(F.hierarchyHours());
    const m = pivotMatrix(t, { rows: ['hull'], columns: 'family', values: 'hours' });
    expect(m.colKeys).toEqual(['Outfitting', 'Painting', 'Piping', 'Steel']);
    expect(m.grandTotal).toBe(14300);
    expect(m.rowTotals).toEqual([7300, 4700, 2300]);
    expect(pivotMatrix(t, { rows: ['hull'], values: 'team', aggregate: 'distinct' }).values.map((r) => r[0])).toEqual([4, 4, 3]);
  });

  it('table shows a frozen header, scrolls body rows and pins totals', () => {
    const s = spec('t', { type: 'table', encodings: {}, options: { table: { totals: true, scrollRow: 3 } } });
    const r = compileChart(s, F.familyShares(), { width: 400, height: 150 });
    expect(marks(r.scene, 'table-header')).toHaveLength(1);
    const bodyLabel = marks(r.scene).find((m) => m.id.endsWith('-table-body'))?.aria?.label;
    expect(bodyLabel).toMatch(/^Rows 4–/);
    expect(marks(r.scene, 'table-total')).toHaveLength(1);
  });

  it('facets: grid shape, one panel per value, shared y domain', () => {
    expect(facetGrid(6)).toEqual({ columns: 3, rows: 2 });
    expect(facetGrid(5, 2)).toEqual({ columns: 2, rows: 3 });
    const [, s, data] = familyGallery.find(([n]) => n === 'small-multiples') as [string, ChartSpec, DataTable];
    const r = compileChart(s, data, { width: 600, height: 400 });
    const panels = marks(r.scene, 'facet-panel');
    expect(panels).toHaveLength(6);
    const ids = marks(r.scene).map((m) => m.id);
    expect(new Set(ids).size).toBe(ids.length);
    expect(r.scene.meta.description.summary).toMatch(/^6 panels by team/);
    const missing = compileChart({ ...s, encodings: { ...s.encodings, facet: 'nope' } }, data, { width: 600, height: 400 });
    expect(missing.diagnostics.some((d) => d.message.includes('Facet field'))).toBe(true);
  });
});

describe('workbook presets', () => {
  it.each(presetGallery)('%s', async (name, s, data, w, h) => {
    const v = validateChartSpec(s);
    expect(v.valid ? [] : v.issues).toEqual([]);
    const r = compileChart(s, data, { width: w, height: h });
    expect(r.diagnostics.filter((d) => d.level === 'error')).toEqual([]);
    const svg = renderSvgString(r.scene);
    const ids = marks(r.scene).map((m) => m.id);
    expect(new Set(ids).size).toBe(ids.length);
    await expect(svg).toMatchFileSnapshot(`__snapshots__/presets/${name}.svg`);
  });

  it('K1 matches the workbook pattern: colours, markers, up/down bars gap 60', () => {
    const s = workbookPresets.pvaBlockWeekly({ block: '611' });
    expect(s.lines?.upDownBars).toMatchObject({ visible: true, gapWidth: 60, up: { fill: '#F4B183' }, down: { fill: '#A9D18E' } });
    expect(s.series?.map((x) => x.style?.stroke?.color)).toEqual(['#1F4E79', '#C00000']);
    expect(s.series?.map((x) => x.style?.marker?.shape)).toEqual(['circle', 'diamond']);
    expect(s.axes?.x?.labels).toMatchObject({ rotation: -45, interval: 3 });
    const r = compileChart(s, F.teamWeekly(16, ['610']), { width: 718, height: 257 });
    const bars = marks(r.scene, 'up-down-bar');
    expect(bars.length).toBe(16);
    expect(new Set(bars.map((b) => (b.kind === 'rect' ? b.fill : ''))).size).toBe(2);
    const k3 = workbookPresets.pvaBlockWeekly({ mode: 'cumulative' });
    expect(k3.lines?.upDownBars?.gapWidth).toBe(0);
    expect(k3.series?.every((x) => x.markers === false)).toBe(true);
  });

  it('K4 gap helpers reproduce the workbook helper rows', () => {
    expect(gapHelpers(100, 80)).toEqual({ baseline: 80, plannedAhead: 20, actualAhead: 0 });
    expect(gapHelpers(80, 100)).toEqual({ baseline: 80, plannedAhead: 0, actualAhead: 20 });
    expect(gapHelpers(null, 1)).toBeNull();
    const s = workbookPresets.sCodeCumulativeGap({ hull: 'S036' });
    expect(s.title).toMatchObject({ text: 'S036 - Cumulative Planned vs Actual' });
    expect(s.options?.gapColumns).toMatchObject({ plannedAheadColor: '#70AD47', actualAheadColor: '#E53935', gapWidth: 70 });
  });

  it('presetIndex lists every preset with buildable, valid specs', () => {
    expect(presetIndex.length).toBeGreaterThanOrEqual(15);
    for (const p of presetIndex) {
      const v = validateChartSpec(p.build({}));
      expect(v.valid ? [] : v.issues).toEqual([]);
      expect(coreRegistry.has(p.build({}).type)).toBe(true);
    }
    expect(presetIndex.filter((p) => p.reproduces).length).toBeGreaterThanOrEqual(10);
    expect(Object.keys(presets)).toEqual(expect.arrayContaining(['plannedVsActualShadedGap', 'pvaBlockWeekly', 'sCodeCumulativeGap', 'tempDashboard', 'capacityScenarios']));
  });
});
