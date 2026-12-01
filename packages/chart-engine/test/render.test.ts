import { describe, expect, it } from 'vitest';
import type { Scene, SceneNode } from '@chartmaker/contracts';
import { arcToCubics, flattenPath, parsePath, pathBounds } from '../src/geometry/path.js';
import { areaPath, curveFactory, linePath, markerShape, polygonPath, runs, symbolPath } from '../src/geometry/curves.js';
import type { Canvas2DLike, CanvasGradientLike } from '../src/render/canvas.js';
import { chooseRenderer, renderToCanvas } from '../src/render/canvas.js';
import { escapeXml, fontStack, isInvisible, renderDef, renderNode, renderSvgString } from '../src/render/svg.js';
import { compileChart, presets } from '../src/index.js';
import { weeklyPva } from './fixtures.js';

/** Records every call/assignment made on a Canvas2D context. */
function recorder(): { ctx: Canvas2DLike; log: string[] } {
  const log: string[] = [];
  const grad = (): CanvasGradientLike => ({ addColorStop: (o, c) => log.push(`stop ${o} ${c}`) });
  const target: Record<string, unknown> = {};
  const ctx = new Proxy(target, {
    get(_t, prop: string) {
      if (prop === 'createLinearGradient' || prop === 'createRadialGradient') return (...a: number[]) => (log.push(`${prop} ${a.length}`), grad());
      if (prop in target) return target[prop];
      return (...args: unknown[]) => log.push(`${prop}(${args.map((a) => (typeof a === 'number' ? Math.round(a * 100) / 100 : String(a))).join(',')})`);
    },
    set(_t, prop: string, value: unknown) {
      target[prop] = value;
      log.push(`${prop}=${typeof value === 'object' ? 'obj' : String(value)}`);
      return true;
    },
  }) as unknown as Canvas2DLike;
  return { ctx, log };
}

const tinyScene = (children: SceneNode[], defs: Scene['defs'] = []): Scene => ({
  width: 100,
  height: 50,
  background: '#fff',
  defs,
  root: { kind: 'group', id: 'r', role: 'root', children, transform: { translate: [1, 2], rotate: 0, scale: 1 } },
  meta: {
    specId: 's',
    chartType: 'line',
    title: 'T',
    markCount: children.length,
    renderer: 'svg',
    plotArea: { x: 0, y: 0, width: 100, height: 50 },
    scales: [],
    fonts: ['Inter'],
    description: { title: 'T & "q"', summary: 'S <b>', table: { caption: '', columns: [], rows: [] } },
    diagnostics: [],
  },
});

const font = { family: 'Inter', size: 12, weight: 600, style: 'italic' as const, tabularNumbers: true };
const nodes: SceneNode[] = [
  { kind: 'rect', id: 'a', role: 'x', x: 0, y: 0, width: 10, height: 10, rx: 2, fill: { ref: 'g1' }, stroke: { paint: '#000', width: 1, dash: [2, 2], cap: 'round', join: 'bevel', opacity: 0.5 }, opacity: 0.5, clipPath: 'clip', shadow: 'sh' },
  { kind: 'rect', id: 'hit', role: 'legend-item', x: 0, y: 0, width: 10, height: 10 },
  { kind: 'path', id: 'p', role: 'x', d: 'M0,0L10,10C1,1,2,2,3,3Q4,4,5,5Z', fill: { ref: 'g2' }, fillRule: 'evenodd', stroke: { paint: '#f00', width: 2 } },
  { kind: 'path', id: 'empty', role: 'x', d: '', fill: '#000' },
  { kind: 'line', id: 'l', role: 'x', x1: 0, y1: 0, x2: 5, y2: 5, stroke: { paint: '#00f', width: 1 } },
  { kind: 'polyline', id: 'pl', role: 'x', points: [[0, 0], [5, 5], [10, 0]], closed: true, fill: { ref: 'pat' }, stroke: { paint: '#0f0', width: 1 } },
  { kind: 'polyline', id: 'pl2', role: 'x', points: [[0, 0], [5, 5]], stroke: { paint: '#0f0', width: 1 } },
  { kind: 'circle', id: 'c', role: 'x', cx: 5, cy: 5, r: 3, fill: { ref: 'pat2' }, stroke: { paint: '#000', width: 1 } },
  { kind: 'circle', id: 'c0', role: 'marker', cx: 5, cy: 5, r: 0 },
  { kind: 'text', id: 't', role: 'x', x: 1, y: 2, text: 'a<b', font, fill: '#000', anchor: 'middle', rotate: -45, width: 10, aria: { label: 'lab' } },
  { kind: 'text', id: 't2', role: 'x', x: 1, y: 2, text: 'one two', lines: ['one', 'two'], lineHeight: 15, font: { ...font, family: 'Custom', weight: 400, style: 'normal', tabularNumbers: false }, fill: { ref: 'g1' }, anchor: 'end', width: 10, aria: { hidden: true } },
  { kind: 'image', id: 'i', role: 'x', x: 0, y: 0, width: 5, height: 5, href: 'data:image/png;base64,AA' },
];
const defs: Scene['defs'] = [
  { kind: 'linearGradient', id: 'g1', x1: 0, y1: 0, x2: 1, y2: 0, stops: [{ offset: 0, color: '#000000', opacity: 0.5 }, { offset: 1, color: '#fff' }] },
  { kind: 'radialGradient', id: 'g2', cx: 0.5, cy: 0.5, r: 0.5, stops: [{ offset: 0, color: '#000' }] },
  { kind: 'pattern', id: 'pat', size: 8, background: '#eee', children: [{ kind: 'line', id: 'pl', role: 'pattern', x1: 0, y1: 0, x2: 8, y2: 8, stroke: { paint: '#123', width: 1 } }] },
  { kind: 'pattern', id: 'pat2', size: 8, children: [{ kind: 'circle', id: 'pc', role: 'pattern', cx: 4, cy: 4, r: 1, fill: '#456' }] },
  { kind: 'pattern', id: 'pat3', size: 8, background: '#789', children: [] },
  { kind: 'clipPath', id: 'clip', x: 0, y: 0, width: 100, height: 50 },
  { kind: 'shadow', id: 'sh', dx: 1, dy: 2, blur: 4, color: '#000000', opacity: 0.3 },
];

describe('SVG renderer', () => {
  it('renders every mark and def kind with escaping', () => {
    const svg = renderSvgString(tinyScene(nodes, defs), { xmlDeclaration: true, css: '@font-face{}' });
    expect(svg.startsWith('<?xml')).toBe(true);
    for (const tag of ['<rect', '<path', '<line', '<polygon', '<polyline', '<circle', '<text', '<tspan', '<image', '<linearGradient', '<radialGradient', '<pattern', '<clipPath', '<feDropShadow', '<style>', '<title', '<desc']) {
      expect(svg, tag).toContain(tag);
    }
    expect(svg).toContain('a&lt;b');
    expect(svg).toContain('T &amp; &quot;q&quot;');
    expect(svg).toContain('url(#g1)');
    expect(svg).toContain('font-variant-numeric="tabular-nums"');
    expect(svg).toContain('transform="rotate(-45,1,2)"');
    expect(svg).not.toContain('id="hit"');
    expect(svg).not.toContain('id="c0"');
    expect(svg).not.toContain('id="empty"');
    expect(renderSvgString(tinyScene([]), { accessibility: false })).not.toContain('<title');
    expect(svg).toContain('font-kerning:none');
  });

  it('helpers', () => {
    expect(escapeXml('<&>"')).toBe('&lt;&amp;&gt;&quot;');
    expect(fontStack('Inter')).toContain('Inter Variable');
    expect(fontStack('Mono')).toMatch(/^Mono, /);
    expect(isInvisible({ kind: 'line', id: 'x', role: 'x', x1: 0, y1: 0, x2: 1, y2: 1, stroke: { paint: '#000', width: 1 } })).toBe(false);
    expect(renderNode({ kind: 'polyline', id: 'x', role: 'x', points: [], stroke: { paint: '#000', width: 1 } })).toBe('');
    expect(renderDef({ kind: 'clipPath', id: 'c', x: 0, y: 0, width: 1, height: 1 })).toContain('clipPath');
  });

  it('includes an overlay on top', () => {
    const svg = renderSvgString(tinyScene([]), { overlay: { kind: 'group', id: 'ov', role: 'overlay', children: [] } });
    expect(svg).toContain('id="ov"');
  });
});

describe('Canvas renderer', () => {
  it('draws every mark kind with DPR scaling, gradients, patterns, clip and shadow', () => {
    const { ctx, log } = recorder();
    renderToCanvas(ctx, tinyScene(nodes, defs), { pixelRatio: 2, overlay: { kind: 'group', id: 'ov', role: 'overlay', children: [{ kind: 'line', id: 'x', role: 'crosshair', x1: 0, y1: 0, x2: 1, y2: 1, stroke: { paint: '#000', width: 1 } }] } });
    expect(log[1]).toBe('scale(2,2)');
    expect(log).toContain('fontKerning=none');
    const text = log.join('\n');
    for (const call of ['createLinearGradient', 'createRadialGradient', 'bezierCurveTo', 'quadraticCurveTo', 'arc(', 'fillText(a<b,0,0)', 'fillText(two,0,15)', 'clip()', 'shadowBlur=4', 'setLineDash(2,2)', 'fill(evenodd)', 'closePath()', 'translate(1,2)', 'rotate(']) {
      expect(text, call).toContain(call);
    }
    expect(text).toContain('font=italic 600 12px');
    expect(text).toContain('textAlign=center');
    expect(text).toContain('fillStyle=#123');
    expect(text).toContain('fillStyle=#456');
    expect(text).toContain('stop 0 rgba(0,0,0,0.5)');
  });

  it('uses a pattern factory when given, and skips clearing on request', () => {
    const { ctx, log } = recorder();
    renderToCanvas(ctx, tinyScene([{ kind: 'rect', id: 'r', role: 'x', x: 0, y: 0, width: 1, height: 1, fill: { ref: 'pat3' } }, { kind: 'rect', id: 'r2', role: 'x', x: 0, y: 0, width: 1, height: 1, fill: { ref: 'missing' } }], defs), {
      pixelRatio: 1,
      clear: false,
      createPattern: () => 'PATTERN',
    });
    expect(log).toContain('fillStyle=PATTERN');
    const { ctx: ctx2, log: log2 } = recorder();
    renderToCanvas(ctx2, tinyScene([{ kind: 'rect', id: 'r', role: 'x', x: 0, y: 0, width: 1, height: 1, fill: { ref: 'pat3' } }], defs), { pixelRatio: 1 });
    expect(log2).toContain('fillStyle=#789');
  });

  it('renders a compiled chart identically often (deterministic call log)', () => {
    const scene = compileChart(presets.plannedVsActualShadedGap(), weeklyPva(), { width: 400, height: 250 }).scene;
    const a = recorder();
    const b = recorder();
    renderToCanvas(a.ctx, scene, { pixelRatio: 1 });
    renderToCanvas(b.ctx, scene, { pixelRatio: 1 });
    expect(a.log).toEqual(b.log);
    expect(a.log.filter((l) => l.startsWith('fillText')).length).toBeGreaterThan(10);
    expect(chooseRenderer(scene)).toBe('svg');
    expect(chooseRenderer(scene, 'canvas')).toBe('canvas');
    expect(chooseRenderer({ ...scene, meta: { ...scene.meta, markCount: 9000 } })).toBe('canvas');
  });
});

describe('path geometry', () => {
  it('parses absolute and relative commands incl. H V S T A', () => {
    const cmds = parsePath('M10,10 h10 v10 H5 V5 l1,1 c1,1 2,2 3,3 s1,1 2,2 S1,1 2,2 q1,1 2,2 t1,1 T5,5 Q1,1,2,2 a5,5 0 0 1 10,0 z m1,1 L2,2 12 3');
    const types = cmds.map((c) => c.type).join('');
    expect(types.startsWith('MLLLLLCCCQQQQ')).toBe(true);
    expect(types).toContain('Z');
    expect(cmds[1]).toEqual({ type: 'L', x: 20, y: 10 });
    expect(cmds[2]).toEqual({ type: 'L', x: 20, y: 20 });
    expect(cmds.at(-1)).toEqual({ type: 'L', x: 12, y: 3 });
    expect(parsePath('5 5')).toEqual([]);
    expect(parsePath('M1')).toEqual([]);
  });

  it('converts arcs to Béziers landing on the endpoint', () => {
    const c = arcToCubics(0, 0, 10, 10, 0, false, true, 20, 0);
    const last = c.at(-1);
    expect(last && last.type === 'C' ? [last.x, last.y] : null).toEqual([20, 0]);
    expect(arcToCubics(0, 0, 0, 10, 0, false, true, 5, 5)).toEqual([{ type: 'L', x: 5, y: 5 }]);
    expect(arcToCubics(0, 0, 1, 1, 30, true, false, 10, 0).length).toBeGreaterThan(0);
  });

  it('flattens and bounds paths (circle path ≈ circle)', () => {
    const b = pathBounds(symbolPath('circle', 50, 50, 20));
    expect(b.x).toBeCloseTo(40, 0);
    expect(b.width).toBeCloseTo(20, 0);
    expect(pathBounds('')).toEqual({ x: 0, y: 0, width: 0, height: 0 });
    const subs = flattenPath(parsePath('L5,5 M0,0 L1,1 Z L2,2'));
    expect(subs.length).toBe(3);
    expect(subs[1]?.closed).toBe(true);
  });

  it('generates lines, areas, polygons and markers', () => {
    expect(linePath([[0, 0], null, [1, 1], [2, 2]])).toBe('M0,0ZM1,1L2,2');
    expect(linePath([[0, 0], [1, 1], [2, 0]], 'smooth')).toContain('C');
    expect(linePath([[0, 0], [1, 1]], 'stepBefore')).toBe('M0,0L0,1L1,1');
    expect(areaPath([[0, 0], [1, 1]], [[0, 5], [1, 5]])).toContain('Z');
    expect(polygonPath([])).toBe('');
    expect(runs([1, null, 2, 3, null])).toEqual([[1], [2, 3]]);
    for (const c of ['linear', 'smooth', 'monotone', 'step', 'stepAfter', 'stepBefore', 'stepMiddle', undefined] as const) expect(curveFactory(c)).toBeDefined();
    for (const s of ['square', 'diamond', 'triangle', 'triangleDown', 'x', 'plus', 'dash', 'star', 'circle'] as const) expect(symbolPath(s, 0, 0, 8).length).toBeGreaterThan(5);
    expect(markerShape('auto', 1)).toBe('square');
    expect(markerShape('star', 1)).toBe('star');
  });
});

describe('SVG accessibility attributes', () => {
  it('labelled marks get a role (group for groups, img otherwise) and the title an aria-level', () => {
    const spec = { ...presets.plannedVsActualShadedGap(), title: 'PvA' };
    const svg = renderSvgString(compileChart(spec, weeklyPva(), { width: 400, height: 240 }).scene);
    // No labelled SVG element without a role (aria-label is prohibited on generic elements).
    const labelled = [...svg.matchAll(/<(\w+)([^>]*?)aria-label="/g)];
    expect(labelled.length).toBeGreaterThan(0);
    for (const m of labelled) expect(m[2]).toMatch(/role="(group|img|heading|button|option|list)"/);
    expect(svg).toMatch(/role="heading" aria-level="3" aria-label="PvA"/);
    const deeper = renderSvgString(compileChart(spec, weeklyPva(), { width: 400, height: 240, headingLevel: 4 }).scene);
    expect(deeper).toMatch(/role="heading" aria-level="4"/);
  });
});
