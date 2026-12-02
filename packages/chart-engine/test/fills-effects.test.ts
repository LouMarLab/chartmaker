/**
 * Stream H2 (Excel parity): picture and texture fills (CO-06, FO-08), preset / rectangular / path gradients (FO-03,
 * FO-04), compound lines (FO-23), inner and perspective shadows (FO-41/42), series plot order (EL-96), a pie on the
 * secondary axis (CO-23) and "don't rely on colour alone" (IA-15).
 */
import { describe, expect, it } from 'vitest';
import type { ChartSpec, DataTable, GroupMark, PatternDef, Scene, SceneNode } from '@chartmaker/contracts';
import { validateChartSpec } from '@chartmaker/contracts';
import { compileChart } from '../src/index.js';
import { orderSeries } from '../src/data/bind.js';
import { compoundBands, mapPath, offsetPolyline, outlinePath, signedArea } from '../src/geometry/offset.js';
import type { Canvas2DLike } from '../src/render/canvas.js';
import { renderToCanvas, sceneImageHrefs } from '../src/render/canvas.js';
import { canvasPatternFactory, decodeDataUrl, decodeSceneImages } from '../src/render/canvas-patterns.js';
import { PaintRegistry } from '../src/scene/style.js';
import { renderSvgString } from '../src/render/svg.js';
import { colorAt, presetGradient, PRESET_GRADIENTS, tintShade } from '../src/scene/gradients.js';
import { isEmbeddedPicture } from '../src/scene/fills.js';
import { SHADOW_PRESETS, perspectiveMap, shadowPreset } from '../src/scene/shadows.js';
import { TEXTURE_NAMES, textureTile } from '../src/scene/textures.js';
import { DISTINCT_PATTERNS, distinctFill } from '../src/features/distinct.js';

const W = 480;
const H = 300;
/** 8 × 4 px PNG (blue left half, orange right half); the specs declare its aspect as 2 × 1. */
const PNG = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAgAAAAECAIAAAA8r+mnAAAAFUlEQVR42mNQrX0AR+9yteGIgXoSAHjrMIFEeh1BAAAAAElFTkSuQmCC';

function flat(n: SceneNode): SceneNode[] {
  return n.kind === 'group' ? [n, ...n.children.flatMap(flat)] : [n];
}
const all = (s: Scene): SceneNode[] => flat(s.root);
const byId = (s: Scene, suffix: string): SceneNode | undefined => all(s).find((n) => n.id.endsWith(suffix));
const defOf = (s: Scene, n: SceneNode | undefined): PatternDef | undefined => {
  const f = n && 'fill' in n ? n.fill : undefined;
  const d = f && typeof f !== 'string' ? s.defs.find((x) => x.id === f.ref) : undefined;
  return d?.kind === 'pattern' ? d : undefined;
};

function columns(): DataTable {
  return {
    fields: [
      { name: 'cat', type: 'string' },
      { name: 'a', type: 'number' },
      { name: 'b', type: 'number' },
      { name: 'c', type: 'number' },
    ],
    columns: { cat: ['N', 'E', 'S', 'W'], a: [4, 7, 2, 5], b: [3, 1, 6, 2], c: [2, 3, 1, 4] },
  };
}

/** Column spec; square bar ends so bars are `rect` marks (rounded ends are paths). */
const col = (extra: Partial<ChartSpec> = {}): ChartSpec => ({
  specVersion: 1,
  id: 'h2',
  type: 'column',
  encodings: { x: 'cat', y: ['a', 'b'] },
  ...extra,
  style: { ...extra.style, series: { cornerRadius: 0, ...extra.style?.series } },
});
const compile = (spec: ChartSpec, opts: Partial<Parameters<typeof compileChart>[2]> = {}): Scene => compileChart(spec, columns(), { width: W, height: H, ...opts }).scene;

describe('textures (FO-08): 24 procedural, seamless, deterministic tiles', () => {
  it('generates all 24 Excel textures deterministically', () => {
    expect(TEXTURE_NAMES).toHaveLength(24);
    expect(new Set(TEXTURE_NAMES).size).toBe(24);
    for (const t of TEXTURE_NAMES) {
      const a = textureTile(t, 'x');
      expect(a.children.length, t).toBeGreaterThan(5);
      expect(JSON.stringify(textureTile(t, 'x'))).toBe(JSON.stringify(a));
    }
    expect(JSON.stringify(textureTile('oak', 'x'))).not.toBe(JSON.stringify(textureTile('walnut', 'x')));
  });

  it('repeats marks that cross a tile edge on the opposite edge', () => {
    const tile = textureTile('sand', 't');
    const dots = tile.children.filter((n): n is Extract<SceneNode, { kind: 'circle' }> => n.kind === 'circle');
    for (const d of dots.filter((c) => c.cx - c.r < 0)) {
      expect(dots.some((e) => Math.abs(e.cx - (d.cx + tile.size)) < 1e-9 && Math.abs(e.cy - d.cy) < 1e-9)).toBe(true);
    }
  });

  it('fills a series with a texture pattern (scale, offset, transparency) and validates', () => {
    const spec = col({ series: [{ key: 'a', style: { fill: { type: 'texture', texture: 'denim', scale: 2, offsetX: 3, transparency: 0.25 } } }] });
    expect(validateChartSpec(spec).valid).toBe(true);
    const s = compile(spec);
    const d = defOf(s, byId(s, 'series-a-point-0'));
    expect(d?.size).toBe(64);
    expect(d?.x).toBe(3);
    expect(d?.background).toMatch(/^rgba\(61,90,128,0\.75\)$/);
    const svg = renderSvgString(s);
    expect(svg).toContain(`<pattern id="${d?.id}" patternUnits="userSpaceOnUse" x="3" width="64" height="64">`);
    // The legend key shows the texture too.
    const key = all(s).find((n) => n.role === 'legend-swatch' && n.kind === 'rect' && typeof n.fill !== 'string');
    expect(key).toBeDefined();
  });
});

describe('picture fills (CO-06, FO-08)', () => {
  const pic = (mode: 'stretch' | 'stack' | 'stackScale' | 'tile', extra: object = {}): ChartSpec =>
    col({ series: [{ key: 'a', style: { fill: { type: 'picture', src: PNG, width: 2, height: 1, mode, ...extra } } }] });

  it('only accepts embedded raster data URLs (schema and engine)', () => {
    expect(isEmbeddedPicture(PNG)).toBe(true);
    expect(isEmbeddedPicture('https://example.com/a.png')).toBe(false);
    expect(isEmbeddedPicture('data:image/svg+xml;base64,PHN2Zz4=')).toBe(false);
    expect(validateChartSpec(pic('stretch')).valid).toBe(true);
    const remote = col({ series: [{ key: 'a', style: { fill: { type: 'picture', src: 'https://example.com/a.png', width: 2, height: 1 } } }] });
    expect(validateChartSpec(remote).valid).toBe(false);
    const s = compile(remote);
    expect((byId(s, 'series-a-point-0') as { fill?: unknown }).fill).toBe('#a5a5a5');
    expect(renderSvgString(s)).not.toContain('example.com');
    const huge = col({ series: [{ key: 'a', style: { fill: { type: 'picture', src: `data:image/png;base64,${'A'.repeat(300_000)}`, width: 2, height: 1 } } }] });
    expect(validateChartSpec(huge).valid).toBe(false);
  });

  it('stretch: one picture over each bar box', () => {
    const s = compile(pic('stretch', { transparency: 0.5 }));
    const bar = byId(s, 'series-a-point-1') as Extract<SceneNode, { kind: 'rect' }>;
    const d = defOf(s, bar) as PatternDef;
    expect([d.x, d.y, d.width, d.height]).toEqual([bar.x, bar.y, bar.width, bar.height]);
    expect(d.children).toHaveLength(1);
    expect(d.children[0]).toMatchObject({ kind: 'image', x: 0, y: 0, width: bar.width, height: bar.height, href: PNG, stretch: true, opacity: 0.5 });
    const svg = renderSvgString(s);
    expect(svg).toContain('preserveAspectRatio="none"');
    expect(sceneImageHrefs(s)).toEqual([PNG]);
  });

  it('stack: pictures at their aspect ratio from the bar base; stack and scale: N units per picture', () => {
    const s = compile(pic('stack'));
    const bar = byId(s, 'series-a-point-0') as Extract<SceneNode, { kind: 'rect' }>;
    const d = defOf(s, bar) as PatternDef;
    expect(d.width).toBe(bar.width);
    expect(d.height).toBeCloseTo(bar.width / 2, 1);
    expect(d.y).toBeCloseTo(bar.y + bar.height, 1);
    const sc = compile(pic('stackScale', { unitsPerPicture: 2 }));
    const bar2 = byId(sc, 'series-a-point-0') as Extract<SceneNode, { kind: 'rect' }>;
    const d2 = defOf(sc, bar2) as PatternDef;
    // Bar a[0] = 4 units → exactly two pictures of 2 units each.
    expect(bar2.height / (d2.height ?? 1)).toBeCloseTo(2, 1);
    // Horizontal bars stack along x from the base.
    const hb = compile({ ...pic('stackScale', { unitsPerPicture: 1 }), type: 'bar' });
    const hbar = byId(hb, 'series-a-point-0') as Extract<SceneNode, { kind: 'rect' }>;
    const hd = defOf(hb, hbar) as PatternDef;
    expect(hd.x).toBeCloseTo(hbar.x, 1);
    expect(hbar.width / (hd.width ?? 1)).toBeCloseTo(4, 1);
  });

  it('tile: scale, alignment, offset and mirroring', () => {
    const s = compile(pic('tile', { tile: { scaleX: 500, scaleY: 1000, align: 'bottomRight', offsetX: 1, mirror: 'both' } }));
    const bar = byId(s, 'series-a-point-0') as Extract<SceneNode, { kind: 'rect' }>;
    const d = defOf(s, bar) as PatternDef;
    expect([d.width, d.height]).toEqual([20, 20]);
    expect(d.x).toBeCloseTo(bar.x + bar.width - 10 + 1, 1);
    expect(d.y).toBeCloseTo(bar.y + bar.height - 10, 1);
    expect(d.children.map((c) => (c.kind === 'image' ? (c.flip ?? '-') : ''))).toEqual(['-', 'x', 'y', 'xy']);
    expect(renderSvgString(s)).toContain('transform="matrix(-1,0,0,1,30,0)"');
  });

  it('fills the chart area with a stretched picture (no scene background colour)', () => {
    const s = compile(col({ style: { chartArea: { fill: { type: 'picture', src: PNG, width: 2, height: 1 } } } }));
    const d = defOf(s, byId(s, 'chart_2darea')) as PatternDef;
    expect([d.width, d.height]).toEqual([W, H]);
    expect(s.background).toBeUndefined();
  });

  it('draws images on Canvas when the host provides decoded images, mirrored like SVG', () => {
    const log: string[] = [];
    const ctx = new Proxy({} as Record<string, unknown>, {
      get: (t, p: string) => (p in t ? t[p] : (...a: unknown[]) => log.push(`${p}(${a.map((x) => (typeof x === 'number' ? Math.round(x * 100) / 100 : typeof x)).join(',')})`)),
      set: (t, p: string, v) => ((t[p] = v), true),
    }) as unknown as Canvas2DLike;
    const scene: Scene = {
      ...compile(col()),
      root: { kind: 'group', id: 'r', role: 'root', children: [{ kind: 'image', id: 'i', role: 'x', x: 2, y: 3, width: 4, height: 5, href: PNG, flip: 'x' }] },
      defs: [],
    };
    renderToCanvas(ctx, scene, { pixelRatio: 1, images: () => ({ bitmap: true }) });
    expect(log).toContain('translate(8,0)');
    expect(log).toContain('scale(-1,1)');
    expect(log).toContain('drawImage(object,2,3,4,5)');
  });
});

describe('gradients: presets (FO-03), rectangular and path (FO-04)', () => {
  it('builds light / medium / dark / spotlight / radial presets per accent', () => {
    expect(PRESET_GRADIENTS.map((p) => p.id)).toEqual(['light', 'medium', 'dark', 'topSpotlight', 'bottomSpotlight', 'radial']);
    const light = presetGradient('#4472C4', 'light');
    expect(light).toMatchObject({ type: 'linear', angle: 90 });
    expect(light.stops.map((s) => s.color)).toEqual([tintShade('#4472C4', 0.7), tintShade('#4472C4', 0.55), tintShade('#4472C4', 0.4)]);
    expect(presetGradient('#4472C4', 'dark').stops[0]?.color).toBe('#4472c4');
    expect(presetGradient('#4472C4', 'dark').stops[2]?.color).toBe(tintShade('#4472C4', -0.5));
    expect(presetGradient('#ED7D31', 'radial').type).toBe('radial');
    expect(tintShade('#000000', 1)).toBe('#ffffff');
    expect(tintShade('#ffffff', -1)).toBe('#000000');
  });

  it('interpolates stop colours and opacity', () => {
    const stops = [
      { offset: 0, color: '#000000' },
      { offset: 1, color: '#ffffff', opacity: 0 },
    ];
    expect(colorAt(stops, 0)).toBe('rgb(0, 0, 0)');
    expect(colorAt(stops, 0.5)).toBe('rgba(128, 128, 128, 0.5)');
    expect(colorAt(stops, 2)).toBe('rgba(255, 255, 255, 0)');
  });

  it('draws rectangular gradients as nested bands from the centre or a corner', () => {
    const stops = [
      { offset: 0, color: '#ffffff' },
      { offset: 1, color: '#000000' },
    ];
    const s = compile(col({ series: [{ key: 'a', style: { fill: { type: 'rectangular', origin: 'topRight', stops } } }, { key: 'b', style: { fill: { type: 'path', stops } } }] }));
    const bar = byId(s, 'series-a-point-0') as Extract<SceneNode, { kind: 'rect' }>;
    const d = defOf(s, bar) as PatternDef;
    expect(d.children).toHaveLength(24);
    const first = d.children[0] as Extract<SceneNode, { kind: 'rect' }>;
    const last = d.children[23] as Extract<SceneNode, { kind: 'rect' }>;
    expect(first).toMatchObject({ x: 0, y: 0, width: bar.width, fill: 'rgb(0, 0, 0)' });
    expect(last.x + last.width).toBeCloseTo(bar.width, 1);
    expect(last.y).toBe(0);
    // Path gradient on a pie slice: scaled copies of the slice outline.
    const pie = compileChart({ specVersion: 1, id: 'pg', type: 'pie', encodings: { x: 'cat', y: 'a' }, options: { pie: { varyColors: false } }, series: [{ key: 'a', style: { fill: { type: 'path', stops } } }] }, columns(), { width: W, height: H }).scene;
    const slice = byId(pie, 'series-a-point-0');
    const pd = defOf(pie, slice) as PatternDef;
    expect(pd.children[0]).toMatchObject({ kind: 'group', transform: { scale: 1 } });
    expect((pd.children[0] as GroupMark).children[0]).toMatchObject({ kind: 'path', d: (slice as { d: string }).d });
  });
});

describe('compound lines (FO-23)', () => {
  it('splits the total width into the Excel bands', () => {
    const sum = (k: Parameters<typeof compoundBands>[0]): number => compoundBands(k).reduce((t, [, w]) => t + w, 0);
    expect(sum('double')).toBeCloseTo(2 / 3);
    expect(compoundBands('thickThin').map(([, w]) => w)).toEqual([0.5, 0.25]);
    expect(compoundBands('thinThick').map(([, w]) => w)).toEqual([0.25, 0.5]);
    compoundBands('triple').forEach(([o], i) => expect(o).toBeCloseTo([5 / 12, 0, -5 / 12][i] as number, 9));
  });

  it('offsets polylines with miter joins, outward for clockwise outlines', () => {
    const square: [number, number][] = [
      [0, 0],
      [10, 0],
      [10, 10],
      [0, 10],
    ];
    expect(signedArea(square)).toBe(100);
    expect(offsetPolyline(square, true, 1)).toEqual([
      [-1, -1],
      [11, -1],
      [11, 11],
      [-1, 11],
    ]);
    // Counter-clockwise input is reoriented, so +d still grows the shape.
    expect(signedArea(offsetPolyline([...square].reverse(), true, 1))).toBeGreaterThan(100);
    expect(offsetPolyline([[0, 0], [10, 0]], false, 2)).toEqual([[0, -2], [10, -2]]);
  });

  it('expands series lines, borders and axis lines into parallel strokes', () => {
    const line: ChartSpec = { specVersion: 1, id: 'cl', type: 'line', encodings: { x: 'cat', y: ['a'] }, series: [{ key: 'a', style: { stroke: { width: 6, compound: 'double' } } }], axes: { x: { line: { width: 6, compound: 'triple', color: '#333333' } } } };
    expect(validateChartSpec(line).valid).toBe(true);
    const s = compile(line);
    const subs = all(s).filter((n) => n.id.includes('series-a-line-cmpd'));
    expect(subs).toHaveLength(2);
    expect(subs.every((n) => n.kind === 'polyline' && n.stroke?.width === 2)).toBe(true);
    const axis = all(s).filter((n) => n.kind === 'line' && n.id.includes('cmpd') && n.role === 'axis-line');
    expect(axis.map((n) => (n.kind === 'line' ? n.stroke.width : 0))).toEqual([1, 2, 1]);
    // Bars keep fill and datum; their border becomes two rects.
    const bars = compile(col({ series: [{ key: 'a', style: { stroke: { width: 3, color: '#000000', compound: 'thickThin' } } }] }));
    const bar = byId(bars, 'series-a-point-0') as Extract<SceneNode, { kind: 'rect' }>;
    expect(bar.stroke).toBeUndefined();
    expect(bar.datum).toBeDefined();
    expect(all(bars).filter((n) => n.id.startsWith(`${bar.id}-cmpd`)).map((n) => n.kind)).toEqual(['rect', 'rect']);
    expect(renderSvgString(bars)).not.toContain('compound');
  });
});

describe('shadow presets: inner (FO-41) and perspective (FO-42)', () => {
  it('has 9 outer, 9 inner and 5 perspective presets', () => {
    const count = (g: string): number => SHADOW_PRESETS.filter((p) => p.group === g).length;
    expect([count('outer'), count('inner'), count('perspective')]).toEqual([9, 9, 5]);
    expect(shadowPreset('innerTopLeft')).toMatchObject({ type: 'inner', dx: 3.77, dy: 3.77, blur: 6.67, opacity: 0.5 });
    expect(shadowPreset('innerCenter')).toMatchObject({ dx: 0, dy: 0, blur: 12 });
    expect(shadowPreset('outerBottomRight')).toMatchObject({ dx: 2.83, dy: 2.83 });
    expect(shadowPreset('nope')).toBeUndefined();
  });

  it('renders inner shadows as an inset SVG filter and on Canvas inside a clip', () => {
    const s = compile(col({ series: [{ key: 'a', style: { shadow: shadowPreset('innerTop') } }] }));
    const def = s.defs.find((d) => d.kind === 'shadow');
    expect(def).toMatchObject({ inset: true, dx: 0, dy: 5.33 });
    const svg = renderSvgString(s);
    expect(svg).toContain('<feFuncA type="table" tableValues="1 0"/>');
    expect(svg).toContain('operator="in" result="s"');
    const log: string[] = [];
    const ctx = new Proxy({} as Record<string, unknown>, {
      get: (t, p: string) => (p in t ? t[p] : (...a: unknown[]) => log.push(`${p}(${a.join(',')})`)),
      set: (t, p: string, v) => (log.push(`${p}=${String(v)}`), (t[p] = v), true),
    }) as unknown as Canvas2DLike;
    renderToCanvas(ctx, s, { pixelRatio: 1 });
    expect(log).toContain('clip()');
    expect(log).toContain('fill(evenodd)');
    expect(log).toContain('shadowOffsetY=5.33');
  });

  it('casts perspective shadows as blurred, transformed silhouettes behind the mark', () => {
    const map = perspectiveMap({ color: '#000', opacity: 0.2, blur: 6, dx: 0, dy: 0, scaleY: 0.5, skewX: 45 }, 100);
    expect(map(10, 100)).toEqual([10, 100]);
    const [x, y] = map(10, 60);
    expect(y).toBe(80);
    expect(x).toBeCloseTo(-10);
    expect(mapPath('M0,0L10,0', (a, b) => [a + 1, b * 2])).toBe('M1,0L11,0');
    const s = compile(col({ series: [{ key: 'a', style: { shadow: shadowPreset('perspectiveUpperLeft') } }] }));
    const bar = byId(s, 'series-a-point-0') as Extract<SceneNode, { kind: 'rect' }>;
    expect(bar.shadow).toBeUndefined();
    const sil = byId(s, 'series-a-point-0-persp') as Extract<SceneNode, { kind: 'path' }>;
    expect(sil).toMatchObject({ kind: 'path', role: 'shadow', fill: 'rgba(0,0,0,0.2)' });
    const group = byId(s, 'series-a-point-0-fx') as GroupMark;
    expect(group.children.map((c) => c.id)).toEqual([sil.id, bar.id]);
    const blur = s.defs.find((d) => d.kind === 'shadow' && d.knockout);
    expect(sil.shadow).toBe(blur?.id);
    expect(renderSvgString(s)).toContain('<feFuncA type="linear" slope="1000"/></feComponentTransfer><feGaussianBlur stdDeviation="3"/>');
    expect(outlinePath({ kind: 'circle', id: 'c', role: 'x', cx: 5, cy: 5, r: 5 })).toContain('A5,5 0 1 1 10,5');
  });
});

describe('series plot order (EL-96)', () => {
  it('orders listed keys first and keeps the rest in data order', () => {
    const list = [{ key: 'a' }, { key: 'b' }, { key: 'c' }, { key: 'd' }];
    expect(orderSeries(list, ['c', 'x', 'a']).map((s) => s.key)).toEqual(['c', 'a', 'b', 'd']);
    expect(orderSeries(list, []).map((s) => s.key)).toEqual(['a', 'b', 'c', 'd']);
  });

  it('sets cluster, stack and legend order; colours stay with their series', () => {
    const base = col({ encodings: { x: 'cat', y: ['a', 'b', 'c'] } });
    const before = compileChart(base, columns(), { width: W, height: H });
    const after = compileChart({ ...base, seriesOrder: ['c', 'a'] }, columns(), { width: W, height: H });
    expect(validateChartSpec({ ...base, seriesOrder: ['c', 'a'] }).valid).toBe(true);
    expect(after.bound.series.map((s) => s.key)).toEqual(['c', 'a', 'b']);
    const x = (s: Scene, k: string): number => (byId(s, `series-${k}-point-0`) as { x: number }).x;
    expect(x(after.scene, 'c')).toBeLessThan(x(after.scene, 'a'));
    expect(x(before.scene, 'a')).toBeLessThan(x(before.scene, 'c'));
    const fill = (s: Scene, k: string): unknown => (byId(s, `series-${k}-point-0`) as { fill: unknown }).fill;
    expect(fill(after.scene, 'c')).toBe(fill(before.scene, 'c'));
    const legend = all(after.scene).filter((n) => n.role === 'legend-label').map((n) => (n.kind === 'text' ? n.text : ''));
    expect(legend).toEqual(['c', 'a', 'b']);
    // Stacked: the first series in plot order sits on the base.
    const st = compileChart({ ...base, variant: 'stacked', seriesOrder: ['b'] }, columns(), { width: W, height: H });
    expect(st.bound.series[0]?.key).toBe('b');
    expect(st.bound.series[0]?.points[0]?.y0).toBe(0);
  });
});

describe('pie with a series on the secondary axis (CO-23)', () => {
  const spec: ChartSpec = {
    specVersion: 1,
    id: 'p2',
    type: 'pie',
    encodings: { x: 'cat', y: ['a', 'b'] },
    series: [{ key: 'b', yAxis: 'secondary' }],
    options: { pie: { secondarySize: 50, secondaryExplosion: 20 } },
  };
  it('draws the secondary series as a smaller pie over the first, with its own explosion', () => {
    expect(validateChartSpec(spec).valid).toBe(true);
    const { scene, diagnostics } = compileChart(spec, columns(), { width: W, height: H });
    expect(diagnostics.some((d) => d.code === 'pie-first-series')).toBe(false);
    const groups = all(scene).filter((n) => n.kind === 'group' && n.role === 'series' && /series-[ab]$/.test(n.id)).map((n) => n.id.slice(-1));
    expect(groups).toEqual(['a', 'b']);
    const radius = (k: string, i: number): number => {
      const d = (byId(scene, `series-${k}-point-${i}`) as { d: string }).d;
      return Number(/A([\d.]+),/.exec(d)?.[1]);
    };
    expect(radius('b', 0) / radius('a', 0)).toBeCloseTo(0.5, 2);
    // Exploded secondary slices move away from the shared centre.
    const plain = compileChart({ ...spec, options: { pie: { secondarySize: 50 } } }, columns(), { width: W, height: H }).scene;
    expect((byId(scene, 'series-b-point-0') as { d: string }).d).not.toBe((byId(plain, 'series-b-point-0') as { d: string }).d);
  });

  it('a single series on the secondary axis is just a pie', () => {
    const one = compileChart({ ...spec, encodings: { x: 'cat', y: 'b' } }, columns(), { width: W, height: H }).scene;
    const base = compileChart({ ...spec, encodings: { x: 'cat', y: 'b' }, series: [] }, columns(), { width: W, height: H }).scene;
    expect(renderSvgString(one)).toBe(renderSvgString(base));
  });
});

describe("don't rely on colour alone (IA-15)", () => {
  it('is off by default: identical output', () => {
    expect(renderSvgString(compile(col()))).toBe(renderSvgString(compile(col({ accessibility: { distinctPatterns: false } }))));
  });

  it('gives each series a pattern (filled marks), dash (lines) and marker shape; the first stays solid', () => {
    const s = compile(col({ encodings: { x: 'cat', y: ['a', 'b', 'c'] }, accessibility: { distinctPatterns: true } }));
    expect(typeof (byId(s, 'series-a-point-0') as { fill: unknown }).fill).toBe('string');
    const pb = defOf(s, byId(s, 'series-b-point-0'));
    const pc = defOf(s, byId(s, 'series-c-point-0'));
    expect(pb && pc && pb.id !== pc.id).toBe(true);
    expect(distinctFill('#257de0', 1, '#ffffff')).toMatchObject({ type: 'pattern', pattern: DISTINCT_PATTERNS[0], foreground: '#257de0' });
    // Legend keys carry the patterns.
    const keys = all(s).filter((n) => n.role === 'legend-swatch' && n.kind === 'rect').map((n) => (n.kind === 'rect' ? n.fill : undefined));
    expect(keys.filter((k) => typeof k !== 'string')).toHaveLength(2);
    const lines = compile({ specVersion: 1, id: 'dl', type: 'line', encodings: { x: 'cat', y: ['a', 'b', 'c'] }, options: { line: { markers: true } } }, { distinctPatterns: true });
    const dash = (k: string): number[] | undefined => (byId(lines, `series-${k}-line`) as { stroke: { dash?: number[] } }).stroke.dash;
    expect(dash('a')).toBeUndefined();
    expect(dash('b')).toBeDefined();
    expect(dash('c')).not.toEqual(dash('b'));
    const shapes = new Set(['a', 'b', 'c'].map((k) => (byId(lines, `series-${k}-point-0`) as { d?: string; kind: string }).d ?? 'circle'));
    expect(shapes.size).toBe(3);
  });

  it('the chart setting overrides the app setting; explicit fills win', () => {
    const off = compile(col({ accessibility: { distinctPatterns: false } }), { distinctPatterns: true });
    expect(typeof (byId(off, 'series-b-point-0') as { fill: unknown }).fill).toBe('string');
    const own = compile(col({ series: [{ key: 'b', style: { fill: '#123456' } }] }), { distinctPatterns: true });
    expect((byId(own, 'series-b-point-0') as { fill: unknown }).fill).toBe('#123456');
  });

  it('pies get one pattern per slice, also in the legend', () => {
    const s = compileChart({ specVersion: 1, id: 'dp', type: 'pie', encodings: { x: 'cat', y: 'a' }, accessibility: { distinctPatterns: true } }, columns(), { width: W, height: H }).scene;
    const fills = [0, 1, 2, 3].map((i) => (byId(s, `series-a-point-${i}`) as { fill: unknown }).fill);
    expect(typeof fills[0]).toBe('string');
    expect(new Set(fills.slice(1).map((f) => JSON.stringify(f))).size).toBe(3);
    const keys = all(s).filter((n) => n.role === 'legend-swatch' && n.kind === 'rect' && typeof n.fill !== 'string');
    expect(keys).toHaveLength(3);
  });
});

describe('Canvas pattern factory', () => {
  it('renders a tile at the device scale and aligns the pattern to the def origin', () => {
    const calls: unknown[] = [];
    const tileLog: string[] = [];
    const tileCtx = new Proxy({} as Record<string, unknown>, { get: (t, p: string) => (p in t ? t[p] : (...a: unknown[]) => tileLog.push(`${p}(${a.join(',')})`)), set: (t, p: string, v) => ((t[p] = v), true) }) as unknown as Canvas2DLike;
    const target = { createPattern: (c: unknown, r: string) => (calls.push([c, r]), { setTransform: (m: unknown) => calls.push(m) }) } as unknown as Canvas2DLike;
    const f = canvasPatternFactory(target, (w, h) => (calls.push(['surface', w, h]), { ctx: tileCtx, canvas: 'tile' }), 2);
    const def: PatternDef = { kind: 'pattern', id: 'p', size: 10, width: 10, height: 5, x: 3, y: 4, background: '#fff', children: [] };
    const p = f(def);
    expect(f(def)).toBe(p);
    expect(calls).toEqual([['surface', 20, 10], ['tile', 'repeat'], { a: 0.5, b: 0, c: 0, d: 0.5, e: 3, f: 4 }]);
    expect(tileLog).toContain('rect(0,0,10,5)');
  });
});

describe('picture decoding for Canvas hosts', () => {
  it('decodes embedded data URLs with createImageBitmap and skips the rest', async () => {
    const g = globalThis as unknown as { createImageBitmap?: unknown };
    const prev = g.createImageBitmap;
    const seen: string[] = [];
    g.createImageBitmap = (b: Blob) => (seen.push(b.type), Promise.resolve({ bitmap: b.size }));
    try {
      expect(await decodeDataUrl(PNG)).toEqual({ bitmap: 78 });
      expect(await decodeDataUrl('https://example.com/a.png')).toBeUndefined();
      const scene = compile(col({ series: [{ key: 'a', style: { fill: { type: 'picture', src: PNG, width: 2, height: 1 } } }] }));
      const lookup = await decodeSceneImages(scene);
      expect(lookup(PNG)).toEqual({ bitmap: 78 });
      expect(lookup('other')).toBeUndefined();
      expect(seen.every((t) => t === 'image/png')).toBe(true);
      g.createImageBitmap = () => Promise.reject(new Error('bad image'));
      expect(await decodeDataUrl(PNG)).toBeUndefined();
    } finally {
      g.createImageBitmap = prev;
    }
  });
});

describe('finishing effects on every mark kind', () => {
  it('expands compound strokes on circles and polylines and casts silhouettes of paths', () => {
    const paints = new PaintRegistry('fx');
    const stroke = paints.stroke({ compound: 'double', width: 3, color: '#000000' }, { color: '#000000', width: 1 });
    const shadow = paints.effect({ shadow: shadowPreset('perspectiveBelow') });
    const marks: SceneNode[] = [
      { kind: 'circle', id: 'c', role: 'marker', cx: 10, cy: 10, r: 5, fill: '#ff0000', ...(stroke ? { stroke } : {}) },
      { kind: 'polyline', id: 'p', role: 'series-line', points: [[0, 0], [10, 5], [20, 0]], ...(stroke ? { stroke } : {}) },
      { kind: 'path', id: 'd', role: 'series-mark', d: 'M0,0L10,0L10,10Z', fill: '#00ff00', ...(shadow ? { shadow } : {}) },
      { kind: 'line', id: 'l', role: 'gridline', x1: 0, y1: 0, x2: 10, y2: 0, stroke: { paint: '#000', width: 1 }, ...(shadow ? { shadow } : {}) },
      { kind: 'text', id: 't', role: 'title', x: 0, y: 0, text: 'x', font: { family: 'Inter', size: 10, weight: 400, style: 'normal' }, fill: '#000', anchor: 'start', width: 5 },
    ];
    const out = paints.finish(marks).flatMap(flat);
    expect(out.filter((n) => n.id.startsWith('c-cmpd')).map((n) => (n.kind === 'circle' ? n.r : 0))).toEqual([6, 4]);
    expect(out.filter((n) => n.id.startsWith('p-cmpd')).every((n) => n.kind === 'polyline' && n.points.length === 3)).toBe(true);
    expect(out.find((n) => n.id === 'd-persp')).toMatchObject({ kind: 'path', role: 'shadow' });
    // Lines cast no silhouette; text is untouched.
    expect(out.find((n) => n.id === 'l-persp')).toBeUndefined();
    expect(out.find((n) => n.id === 't')).toBe(marks[4]);
  });

  it('drops a deferred fill on an empty box', () => {
    const paints = new PaintRegistry('fx');
    const fill = paints.paint({ type: 'rectangular', stops: [{ offset: 0, color: '#000000' }] });
    const [r] = paints.finish([{ kind: 'rect', id: 'r', role: 'x', x: 0, y: 0, width: 0, height: 10, ...(fill ? { fill } : {}) }]);
    expect(r && 'fill' in r).toBe(false);
  });
});

describe('snapshots (new, H2)', () => {
  it('texture, picture, gradient, compound and shadow gallery', async () => {
    const spec: ChartSpec = {
      specVersion: 1,
      id: 'h2-effects',
      type: 'column',
      title: 'Fills, lines and shadows',
      encodings: { x: 'cat', y: ['a', 'b', 'c'] },
      series: [
        { key: 'a', style: { fill: { type: 'texture', texture: 'oak' }, stroke: { width: 3, color: '#5b3a24', compound: 'double' }, shadow: shadowPreset('perspectiveUpperRight') } },
        { key: 'b', style: { fill: { type: 'picture', src: PNG, width: 2, height: 1, mode: 'stackScale', unitsPerPicture: 1 } } },
        { key: 'c', style: { fill: { type: 'rectangular', stops: presetGradient('#00a784', 'medium').stops }, shadow: shadowPreset('innerBottom') } },
      ],
      axes: { x: { line: { width: 4, compound: 'thinThick', color: '#666666' } } },
      style: { plotArea: { fill: { type: 'texture', texture: 'parchment', transparency: 0.6 } } },
    };
    await expect(renderSvgString(compile(spec))).toMatchFileSnapshot('__snapshots__/h2/effects.svg');
  });

  it('secondary pie and distinct patterns', async () => {
    const pie: ChartSpec = { specVersion: 1, id: 'h2-pie2', type: 'pie', title: 'Pie on the secondary axis', encodings: { x: 'cat', y: ['a', 'b'] }, series: [{ key: 'b', yAxis: 'secondary' }], options: { pie: { secondarySize: 55, secondaryExplosion: 15 } } };
    await expect(renderSvgString(compileChart(pie, columns(), { width: W, height: H }).scene)).toMatchFileSnapshot('__snapshots__/h2/pie-secondary.svg');
    const bars = col({ id: 'h2-distinct', title: "Don't rely on colour alone", encodings: { x: 'cat', y: ['a', 'b', 'c'] }, accessibility: { distinctPatterns: true }, style: { palette: 'accessibleContrast' } });
    await expect(renderSvgString(compile(bars))).toMatchFileSnapshot('__snapshots__/h2/distinct-columns.svg');
    const lines: ChartSpec = { specVersion: 1, id: 'h2-distinct-lines', type: 'line', title: 'Dashes and markers', encodings: { x: 'cat', y: ['a', 'b', 'c'] }, options: { line: { markers: true } }, accessibility: { distinctPatterns: true } };
    await expect(renderSvgString(compileChart(lines, columns(), { width: W, height: H, theme: 'dark' }).scene)).toMatchFileSnapshot('__snapshots__/h2/distinct-lines-dark.svg');
  });

  it('all 24 textures', async () => {
    const data: DataTable = { fields: [{ name: 't', type: 'string' }, { name: 'v', type: 'number' }], columns: { t: [...TEXTURE_NAMES], v: TEXTURE_NAMES.map(() => 1) } };
    const spec: ChartSpec = {
      specVersion: 1,
      id: 'h2-textures',
      type: 'column',
      encodings: { x: 't', y: 'v' },
      legend: { visible: false },
      axes: { y: { visible: false, gridlines: { major: false } }, x: { labels: { rotation: -90 } } },
      options: { bar: { gapWidth: 20 } },
      series: [{ key: 'v', points: TEXTURE_NAMES.map((t) => ({ match: { x: t }, style: { fill: { type: 'texture' as const, texture: t } } })) }],
    };
    await expect(renderSvgString(compileChart(spec, data, { width: 720, height: 300 }).scene)).toMatchFileSnapshot('__snapshots__/h2/textures.svg');
  });
});
