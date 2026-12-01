/**
 * Title boxes (R-2.7.5, R-7.5.3, catalogue EL-05): a chart, subtitle or axis title whose style sets a fill or a border
 * is drawn on a rect with that fill, border, corner radius and padding – in the scene (so SVG, Canvas and every
 * export draw it), with the layout reserving the padding.
 */
import { describe, expect, it } from 'vitest';
import type { ChartSpec, Scene, SceneNode } from '@chartmaker/contracts';
import type { Canvas2DLike } from '../src/render/canvas.js';
import { renderToCanvas } from '../src/render/canvas.js';
import { renderSvgString } from '../src/render/svg.js';
import { compileChart } from '../src/index.js';
import { hasTitleBox, titlePadding } from '../src/compile/title-box.js';
import { teamQuarters } from './fixtures.js';

const W = 480;
const H = 300;

function flat(n: SceneNode): SceneNode[] {
  return n.kind === 'group' ? [n, ...n.children.flatMap(flat)] : [n];
}

const plain: ChartSpec = {
  specVersion: 1,
  id: 'tb',
  title: { text: 'Hours by team' },
  subtitle: { text: 'Synthetic quarters' },
  type: 'column',
  encodings: { x: 'team', y: 'hours' },
  axes: { x: { title: 'Team' }, y: { title: 'Hours' } },
};

const boxed: ChartSpec = {
  ...plain,
  title: { text: 'Hours by team', align: 'center', style: { fill: { type: 'solid', color: '#DCE6F2' }, stroke: { color: '#1F4E79', width: 1.5 }, cornerRadius: 6, padding: { top: 6, right: 12, bottom: 6, left: 12 } } },
  subtitle: { text: 'Synthetic quarters', style: { stroke: { color: '#7F7F7F', width: 1, dash: 'dash' } } },
  axes: {
    x: { title: { text: 'Team', style: { fill: { type: 'solid', color: '#FFF2CC' }, cornerRadius: 3 } } },
    y: { title: { text: 'Hours', style: { fill: { type: 'solid', color: '#E2F0D9' }, stroke: { color: '#548235', width: 1 }, padding: 5 } } },
  },
};

function compile(s: ChartSpec): Scene {
  const r = compileChart(s, teamQuarters(), { width: W, height: H });
  expect(r.diagnostics.filter((d) => d.level === 'error')).toEqual([]);
  return r.scene;
}

const byId = (scene: Scene, suffix: string): SceneNode | undefined => flat(scene.root).find((n) => n.id.endsWith(suffix));

/** A Canvas2D stand-in recording calls and assignments. */
function recorder(): { ctx: Canvas2DLike; log: string[] } {
  const log: string[] = [];
  const target: Record<string, unknown> = {};
  const ctx = new Proxy(target, {
    get(_t, prop: string) {
      if (prop in target) return target[prop];
      if (prop === 'createLinearGradient' || prop === 'createRadialGradient') return () => ({ addColorStop: () => undefined });
      if (prop === 'measureText') return () => ({ width: 10 });
      return (...args: unknown[]) => log.push(`${prop}(${args.map((a) => (typeof a === 'number' ? Math.round(a) : String(a))).join(',')})`);
    },
    set(_t, prop: string, value: unknown) {
      target[prop] = value;
      log.push(`${prop}=${String(value)}`);
      return true;
    },
  }) as unknown as Canvas2DLike;
  return { ctx, log };
}

describe('title boxes', () => {
  it('only a fill or a visible border makes a box; padding defaults to 4 px then', () => {
    expect(hasTitleBox(undefined)).toBe(false);
    expect(hasTitleBox({ font: { size: 12 } })).toBe(false);
    expect(hasTitleBox({ stroke: { visible: false, color: '#000' } })).toBe(false);
    expect(hasTitleBox({ stroke: { width: 0 } })).toBe(false);
    expect(hasTitleBox({ fill: { type: 'solid', color: '#fff' } })).toBe(true);
    expect(hasTitleBox({ stroke: { color: '#000' } })).toBe(true);
    expect(titlePadding({ fill: { type: 'solid', color: '#fff' } })).toEqual({ top: 4, right: 4, bottom: 4, left: 4 });
    expect(titlePadding({ font: { size: 9 } })).toEqual({ top: 0, right: 0, bottom: 0, left: 0 });
    expect(titlePadding({ padding: 2 })).toEqual({ top: 2, right: 2, bottom: 2, left: 2 });
  });

  it('draws no rect for unstyled titles', () => {
    const scene = compile(plain);
    expect(flat(scene.root).filter((n) => n.id.endsWith('-box'))).toEqual([]);
  });

  it('draws the chart title box with fill, border, corner radius and padding around the text', () => {
    const scene = compile(boxed);
    const box = byId(scene, 'title-box');
    const text = flat(scene.root).find((n) => n.kind === 'text' && n.role === 'title');
    expect(box).toMatchObject({ kind: 'rect', role: 'title', rx: 6, fill: '#DCE6F2', stroke: { paint: '#1F4E79', width: 1.5 } });
    if (box?.kind !== 'rect' || text?.kind !== 'text') throw new Error('missing title marks');
    // Centred box; text inside it with the requested padding.
    expect(box.x + box.width / 2).toBeCloseTo(W / 2, 0);
    expect(text.x).toBeCloseTo(box.x + box.width / 2, 0);
    expect(text.y).toBeGreaterThan(box.y + 6);
    expect(text.y).toBeLessThan(box.y + box.height - 6 + 1);
    // Dashed subtitle border, default 4 px padding, no fill.
    const sub = byId(scene, 'subtitle-box');
    expect(sub).toMatchObject({ kind: 'rect', role: 'subtitle' });
    if (sub?.kind !== 'rect') throw new Error('missing subtitle box');
    expect(sub.fill).toBeUndefined();
    expect(sub.stroke?.dash?.length).toBeGreaterThan(0);
    expect(sub.y).toBeGreaterThanOrEqual(box.y + box.height);
  });

  it('reserves the padding: the plot area shrinks by the boxes', () => {
    const a = compile(plain).meta.plotArea;
    const b = compile(boxed).meta.plotArea;
    expect(b.y).toBeGreaterThan(a.y);
    expect(b.height).toBeLessThan(a.height);
    expect(b.x).toBeGreaterThan(a.x);
  });

  it('draws axis title boxes around horizontal and rotated titles', () => {
    const scene = compile(boxed);
    const xBox = byId(scene, 'axis-x-title-box');
    const yBox = byId(scene, 'axis-y-title-box');
    const yText = flat(scene.root).find((n) => n.kind === 'text' && n.id.endsWith('axis-y-title'));
    expect(xBox).toMatchObject({ kind: 'rect', role: 'axis-title', rx: 3, fill: '#FFF2CC' });
    expect(yBox).toMatchObject({ kind: 'rect', role: 'axis-title', fill: '#E2F0D9', stroke: { paint: '#548235', width: 1 } });
    if (yBox?.kind !== 'rect' || yText?.kind !== 'text') throw new Error('missing y title marks');
    // The rotated title's box is tall and narrow and contains the text anchor.
    expect(yBox.height).toBeGreaterThan(yBox.width);
    expect(yText.x).toBeGreaterThan(yBox.x);
    expect(yText.x).toBeLessThan(yBox.x + yBox.width);
    expect(yText.y).toBeCloseTo(yBox.y + yBox.height / 2, 0);
    // It stays left of the plot.
    expect(yBox.x + yBox.width).toBeLessThan(scene.meta.plotArea.x);
  });

  it('renders the boxes in SVG (snapshot) and on Canvas', async () => {
    const scene = compile(boxed);
    const svg = renderSvgString(scene);
    expect(svg).toMatch(/<rect[^>]*rx="6"[^>]*fill="#DCE6F2"/);
    await expect(svg).toMatchFileSnapshot('__snapshots__/title-boxes.svg');
    const { ctx, log } = recorder();
    renderToCanvas(ctx, scene, { pixelRatio: 1 });
    expect(log).toContain('fillStyle=#DCE6F2');
    expect(log).toContain('strokeStyle=#1F4E79');
    expect(log).toContain('fillStyle=#E2F0D9');
  });
});
