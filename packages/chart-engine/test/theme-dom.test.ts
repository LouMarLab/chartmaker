import { describe, expect, it, vi } from 'vitest';
import { hcl } from 'd3-color';
import { PALETTES, createThemePair, darkStep, darkTheme, getTheme, lightTheme, registerTheme, resolvePalette } from '../src/theme/themes.js';
import { PaintRegistry, dashArray, insets, mergeStyles, resolveFont, withAlpha } from '../src/scene/style.js';
import { IdFactory, escapeIdPart } from '../src/scene/ids.js';
import { mountChart } from '../src/dom/mount.js';
import { compileChart, presets } from '../src/index.js';
import { weeklyPva } from './fixtures.js';

describe('themes', () => {
  it('generates light and dark together with the same structure', () => {
    const pair = createThemePair({ id: 'brand', name: 'Brand', palette: ['#336699', '#cc6600'], colors: { focus: '#ff00ff' }, darkColors: { text: '#fafafa' } });
    expect(pair.light.id).toBe('brand-light');
    expect(pair.dark.mode).toBe('dark');
    expect(pair.dark.colors.text).toBe('#fafafa');
    expect(pair.light.colors.focus).toBe('#ff00ff');
    expect(Object.keys(pair.light.colors)).toEqual(Object.keys(pair.dark.colors));
    expect(pair.dark.palettes.categorical).toHaveLength(2);
    expect(pair.dark.palettes.sequential[0]).toBe(pair.light.palettes.sequential.at(-1));
  });

  it('ships colour-blind-safe palettes with dark steps in a readable lightness band', () => {
    for (const id of ['calm', 'okabeIto', 'office', 'office2023']) {
      const p = resolvePalette(id, 'dark');
      expect(p.length).toBe(8);
    }
    expect(resolvePalette(undefined, 'light')).toEqual(PALETTES['calm']?.light);
    expect(resolvePalette('unknown', 'light')).toEqual(PALETTES['calm']?.light);
    const l = hcl(darkStep('#003366')).l;
    expect(l).toBeGreaterThanOrEqual(54);
    expect(darkStep('not-a-colour')).toBe('not-a-colour');
  });

  it('looks up themes by id / mode and registers custom ones', () => {
    expect(getTheme(undefined)).toBe(lightTheme);
    expect(getTheme('auto', 'dark')).toBe(darkTheme);
    expect(getTheme('dark')).toBe(darkTheme);
    const pair = createThemePair({ id: 'corp' });
    registerTheme(pair.dark);
    expect(getTheme('corp', 'dark')).toBe(pair.dark);
    expect(getTheme('nope', 'dark')).toBe(darkTheme);
    expect(getTheme('nope')).toBe(lightTheme);
  });
});

describe('style resolution', () => {
  it('merges styles deeply for font/stroke/marker/shadow', () => {
    const m = mergeStyles(
      { font: { size: 10, color: '#111' }, stroke: { width: 1 }, marker: { shape: 'circle', stroke: { color: '#000' } }, opacity: 0.5 },
      undefined,
      { font: { weight: 'bold' }, stroke: { color: '#f00' }, marker: { size: 9, stroke: { width: 2 } }, shadow: { blur: 2 }, fill: 'red', opacity: undefined },
    );
    expect(m).toEqual({
      font: { size: 10, color: '#111', weight: 'bold' },
      stroke: { width: 1, color: '#f00' },
      marker: { shape: 'circle', size: 9, stroke: { color: '#000', width: 2 } },
      opacity: 0.5,
      shadow: { blur: 2 },
      fill: 'red',
    });
  });

  it('resolves dashes, insets, fonts and alpha', () => {
    expect(dashArray('solid', 2)).toBeUndefined();
    expect(dashArray(undefined, 2)).toBeUndefined();
    expect(dashArray([], 2)).toBeUndefined();
    expect(dashArray([1, 2], 2)).toEqual([1, 2]);
    expect(dashArray('dot', 2)).toEqual([2, 2]);
    expect(dashArray('dash', 1)).toEqual([4, 3]);
    expect(dashArray('dashDot', 1)).toEqual([4, 3, 1, 3]);
    expect(dashArray('longDash', 1)).toEqual([8, 3]);
    expect(dashArray('longDashDot', 1)).toEqual([8, 3, 1, 3]);
    expect(insets(4)).toEqual({ top: 4, right: 4, bottom: 4, left: 4 });
    expect(insets({ top: 1 }, 2)).toEqual({ top: 1, right: 2, bottom: 2, left: 2 });
    expect(resolveFont({ weight: 'normal', style: 'italic', tabularNumbers: true }, { family: 'Inter', size: 10, weight: 600, color: '#000' }).font).toEqual({ family: 'Inter', size: 10, weight: 400, style: 'italic', tabularNumbers: true });
    expect(withAlpha('#abc', 0.5)).toBe('rgba(170,187,204,0.5)');
    expect(withAlpha('red', 0.5)).toBe('red');
  });

  it('registers deduplicated defs and converts fills/strokes', () => {
    const p = new PaintRegistry('spec 1');
    const grad = { type: 'linear' as const, angle: 0, stops: [{ offset: 0, color: '#000' }] };
    const a = p.paint(grad);
    expect(p.paint(grad)).toEqual(a);
    expect(p.paint('none')).toBeUndefined();
    expect(p.paint({ type: 'none' })).toBeUndefined();
    expect(p.paint({ type: 'solid', color: '#000000', opacity: 0.5 })).toBe('rgba(0,0,0,0.5)');
    expect(p.paint({ type: 'solid', color: '#123' })).toBe('#123');
    for (const pattern of ['diagonal', 'diagonalReverse', 'crosshatch', 'horizontal', 'vertical', 'grid', 'dots'] as const) {
      expect(p.paint({ type: 'pattern', pattern, foreground: '#000', background: '#fff' })).toHaveProperty('ref');
    }
    expect(p.stroke({ visible: false }, { color: '#000', width: 1 })).toBeUndefined();
    expect(p.stroke(undefined, { color: '#000', width: 0 })).toBeUndefined();
    expect(p.stroke({ dash: 'dash', opacity: 0.4, cap: 'round', join: 'round' }, { color: '#000', width: 1 })).toEqual({ paint: '#000', width: 1, dash: [4, 3], cap: 'round', join: 'round', opacity: 0.4 });
    expect(p.shadow(undefined)).toBeUndefined();
    expect(p.shadow({})).toBe(p.shadow({}));
    expect(p.clip('k', 0, 0, 1, 1)).toMatch(/^c-spec_201-def\d+$/);
    expect(p.defs.length).toBeGreaterThan(8);
  });

  it('escapes ids deterministically', () => {
    expect(escapeIdPart('a b-c')).toBe('a_20b_2dc');
    expect(new IdFactory('x').id('series', 'Plan ned', 3)).toBe('c-x-series-Plan_20ned-3');
  });
});

/** Shape of the fake elements inspected by the tests. */
interface FakeNode {
  tag: string;
  innerHTML: string;
  width: number;
  children: FakeNode[];
  listeners: Map<string, (e: Event) => void>;
}

/** Minimal fake DOM sufficient for mountChart. */
function fakeDom(): { container: HTMLElement; host: () => FakeNode; raf: (t: number) => void } {
  const rafs: ((t: number) => void)[] = [];
  class FakeEl {
    style: Record<string, string> = {};
    children: FakeEl[] = [];
    attrs: Record<string, string> = {};
    listeners = new Map<string, (e: Event) => void>();
    innerHTML = '';
    tabIndex = -1;
    width = 0;
    height = 0;
    parent: FakeEl | null = null;
    constructor(public tag: string) {}
    get ownerDocument(): unknown {
      return doc;
    }
    appendChild(c: FakeEl): FakeEl {
      c.parent = this;
      this.children.push(c);
      return c;
    }
    setAttribute(k: string, v: string): void {
      this.attrs[k] = v;
    }
    addEventListener(t: string, fn: (e: Event) => void): void {
      this.listeners.set(t, fn);
    }
    removeEventListener(t: string): void {
      this.listeners.delete(t);
    }
    remove(): void {
      if (this.parent) this.parent.children = this.parent.children.filter((c) => c !== this);
    }
    getBoundingClientRect(): { left: number; top: number } {
      return { left: 0, top: 0 };
    }
    getContext(): unknown {
      return new Proxy({}, { get: () => () => ({ addColorStop: () => undefined }), set: () => true });
    }
  }
  const win = {
    devicePixelRatio: 2,
    matchMedia: () => ({ matches: false }),
    requestAnimationFrame: (fn: (t: number) => void) => rafs.push(fn),
    cancelAnimationFrame: () => undefined,
    performance: { now: () => 0 },
  };
  const doc = { defaultView: win, createElement: (t: string) => new FakeEl(t) };
  const container = new FakeEl('div');
  return {
    container: container as unknown as HTMLElement,
    host: () => container.children[0] as FakeNode,
    raf: (t: number) => {
      const fns = rafs.splice(0);
      fns.forEach((f) => f(t));
    },
  };
}

describe('DOM glue (fake DOM)', () => {
  it('mounts SVG, forwards input, animates updates and cleans up', () => {
    const dom = fakeDom();
    const scene = compileChart(presets.plannedVsActualShadedGap(), weeklyPva(), { width: 400, height: 250 }).scene;
    const onEvent = vi.fn();
    const view = mountChart(dom.container, scene, { onEvent, interaction: { spec: { crosshair: 'x' } } });
    const host = dom.host();
    expect(host.innerHTML.startsWith('<svg')).toBe(true);
    const p = scene.meta.plotArea;
    const ev = { clientX: p.x + 40, clientY: p.y + 40, shiftKey: false, ctrlKey: false, metaKey: false, deltaY: -100, key: 'ArrowRight', preventDefault: vi.fn() } as unknown as Event;
    for (const t of ['pointermove', 'pointerdown', 'pointerup', 'click', 'wheel', 'keydown', 'pointerleave']) host.listeners.get(t)?.(ev);
    expect(onEvent).toHaveBeenCalled();
    view.update(compileChart(presets.plannedVsActualShadedGap(), weeklyPva(18), { width: 400, height: 250 }).scene);
    dom.raf(100);
    dom.raf(400);
    view.update(scene);
    view.destroy();
    expect(dom.host()).toBeUndefined();
  });

  it('mounts Canvas when requested and skips transitions with reduced motion', () => {
    const dom = fakeDom();
    const scene = compileChart(presets.plannedVsActualShadedGap(), weeklyPva(), { width: 300, height: 200 }).scene;
    const view = mountChart(dom.container, scene, { renderer: 'canvas', reducedMotion: true, pixelRatio: 2 });
    const canvas = dom.host().children[0];
    expect(canvas?.tag).toBe('canvas');
    expect(canvas?.width).toBe(600);
    view.update(scene);
    view.destroy();
  });
});
