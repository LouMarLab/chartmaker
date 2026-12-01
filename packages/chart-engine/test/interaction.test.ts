import { describe, expect, it } from 'vitest';
import type { ChartSpec, Scene } from '@chartmaker/contracts';
import { InteractionController } from '../src/interaction/controller.js';
import type { InteractionEvent } from '../src/interaction/controller.js';
import { buildHitIndex } from '../src/interaction/hit-test.js';
import { interpolateScene } from '../src/interaction/transition.js';
import { compileChart } from '../src/index.js';
import { scatterData, teamQuarters, weeklyPva } from './fixtures.js';

const lineSpec: ChartSpec = {
  specVersion: 1,
  id: 'ix',
  type: 'line',
  encodings: { x: 'isoWeek', y: ['planned', 'actual'], tooltip: ['isoWeek'] },
  options: { line: { markers: true } },
  interaction: { tooltip: { shared: true, fields: ['isoWeek'], showSource: true }, crosshair: 'xy', brush: { enabled: true }, crossFilter: { fields: ['isoWeek'] } },
};
const scene = (): Scene => compileChart(lineSpec, weeklyPva(), { width: 600, height: 360 }).scene;

function collect(c: InteractionController): InteractionEvent[] {
  const events: InteractionEvent[] = [];
  for (const t of ['hover', 'crosshair', 'zoom', 'brush', 'select', 'clearSelection', 'legendToggle', 'focus'] as const) c.on(t, (e) => events.push(e));
  return events;
}

describe('hit testing', () => {
  it('indexes datum marks and finds them by point, distance and x', () => {
    const s = scene();
    const idx = buildHitIndex(s);
    const markers = idx.marks.filter((m) => m.role === 'marker');
    expect(markers).toHaveLength(39);
    const m = markers[3];
    if (!m) throw new Error('no marker');
    expect(idx.hit(m.anchor[0], m.anchor[1])?.datum.seriesKey).toBe(m.datum.seriesKey);
    expect(idx.nearest(m.anchor[0] + 2, m.anchor[1] + 2)?.id).toBeDefined();
    expect(idx.atX(m.anchor[0], (x) => x.role === 'marker').length).toBe(2);
    expect(idx.hit(-100, -100)).toBeUndefined();
  });

  it('handles rects, paths, polylines, text, lines and group transforms', () => {
    const d = { seriesKey: 's', index: 0, values: {} };
    const sc = scene();
    const custom: Scene = {
      ...sc,
      root: {
        kind: 'group',
        id: 'g',
        role: 'root',
        transform: { translate: [100, 0], rotate: 0, scale: 1 },
        children: [
          { kind: 'rect', id: 'r', role: 'series-mark', x: 0, y: 0, width: 10, height: 10, datum: d },
          { kind: 'path', id: 'p', role: 'series-mark', d: 'M20,0L30,0L30,10Z', fill: '#000', datum: d },
          { kind: 'path', id: 'po', role: 'series-mark', d: 'M40,0L50,10', stroke: { paint: '#000', width: 2 }, datum: d },
          { kind: 'polyline', id: 'pl', role: 'band', points: [[60, 0], [70, 0], [70, 10]], closed: true, datum: d },
          { kind: 'text', id: 't', role: 'data-label', x: 80, y: 10, text: 'hi', font: { family: 'Inter', size: 10, weight: 400, style: 'normal' }, fill: '#000', anchor: 'end', width: 8, datum: d },
          { kind: 'line', id: 'l', role: 'x', x1: 0, y1: 50, x2: 10, y2: 50, stroke: { paint: '#000', width: 1 }, datum: d },
          { kind: 'image', id: 'im', role: 'x', x: 0, y: 70, width: 5, height: 5, href: '', datum: d },
          { kind: 'group', id: 'g2', role: 'x', transform: { rotate: 90, scale: 2 }, children: [{ kind: 'circle', id: 'c', role: 'marker', cx: 5, cy: 0, r: 1, datum: d }] },
          { kind: 'path', id: 'none', role: 'x', d: '', datum: d },
        ],
      },
    };
    const idx = buildHitIndex(custom);
    expect(idx.hit(105, 5)?.id).toBe('r');
    expect(idx.hit(128, 2)?.id).toBe('p');
    expect(idx.hit(145, 5)?.id).toBe('po');
    expect(idx.hit(69, 1)).toBeUndefined();
    expect(idx.hit(167, 1)?.id).toBe('pl');
    expect(idx.hit(176, 8)?.id).toBe('t');
    expect(idx.hit(105, 50)?.id).toBe('l');
    expect(idx.hit(102, 72)?.id).toBe('im');
    expect(idx.hit(100, 10)?.id).toBe('c');
    expect(idx.nearest(500, 500, 1)).toBeUndefined();
  });
});

describe('interaction controller', () => {
  it('hover emits a shared tooltip model; crosshair follows the pointer', () => {
    const s = scene();
    const c = new InteractionController(s, { spec: lineSpec.interaction ?? {}, fields: { x: 'isoWeek' } });
    const ev = collect(c);
    const target = buildHitIndex(s).marks.find((m) => m.role === 'marker' && m.datum.index === 2);
    if (!target) throw new Error('no target');
    c.pointerMove(target.anchor[0], target.anchor[1]);
    const hover = ev.find((e) => e.type === 'hover');
    expect(hover && hover.type === 'hover' ? hover.tooltip?.rows.map((r) => r.label) : []).toEqual(['Planned', 'Actual']);
    expect(hover && hover.type === 'hover' ? hover.tooltip?.title : '').toBe('2026-W03');
    expect(hover && hover.type === 'hover' ? hover.tooltip?.showSource : false).toBe(true);
    expect(hover && hover.type === 'hover' ? hover.tooltip?.fields : []).toEqual([{ label: 'isoWeek', value: '2026-W03' }]);
    const ch = ev.find((e) => e.type === 'crosshair');
    expect(ch && ch.type === 'crosshair' ? ch.labels.map((l) => l.axis) : []).toEqual(['x', 'y']);
    expect(c.overlay()?.children.map((n) => n.role)).toEqual(expect.arrayContaining(['crosshair', 'focus-ring']));
    c.pointerMove(target.anchor[0], target.anchor[1]);
    c.pointerMove(1, 1);
    c.pointerLeave();
    expect(ev.filter((e) => e.type === 'hover').at(-1)).toMatchObject({ markId: null });
    expect(c.state.crosshair).toBeNull();
    c.pointerLeave();
  });

  it('click cross-filters (toggle / additive / clear) and toggles legend entries', () => {
    const s = scene();
    const c = new InteractionController(s, { spec: lineSpec.interaction ?? {} });
    const ev = collect(c);
    const idx = buildHitIndex(s);
    const [m1, m2] = idx.marks.filter((m) => m.role === 'marker' && m.datum.seriesKey === 'planned');
    if (!m1 || !m2) throw new Error('markers');
    c.click(m1.anchor[0], m1.anchor[1]);
    expect(ev.at(-1)).toMatchObject({ type: 'select', filter: { isoWeek: '2026-W01' } });
    c.click(m2.anchor[0], m2.anchor[1], { additive: true });
    expect(c.state.selection).toHaveLength(2);
    c.click(m2.anchor[0], m2.anchor[1], { additive: true });
    expect(c.state.selection).toHaveLength(1);
    c.click(m1.anchor[0], m1.anchor[1]);
    expect(ev.at(-1)?.type).toBe('clearSelection');
    c.click(m1.anchor[0], m1.anchor[1]);
    c.click(-50, -50);
    expect(ev.at(-1)?.type).toBe('clearSelection');
    const legend = idx.marks.find((m) => m.role === 'legend-item');
    if (!legend) throw new Error('legend');
    c.click(legend.anchor[0], legend.anchor[1]);
    expect(ev.at(-1)).toMatchObject({ type: 'legendToggle', seriesKey: 'planned', hidden: true, hiddenSeries: ['planned'] });
    c.toggleSeries('planned');
    expect(c.state.hiddenSeries).toEqual([]);
    const off = new InteractionController(s, { spec: { crossFilter: { enabled: false } } });
    const offEv = collect(off);
    off.click(m1.anchor[0], m1.anchor[1]);
    expect(offEv).toEqual([]);
    const fallback = new InteractionController(s, { fields: { x: 'isoWeek', series: 'none' } });
    const fev = collect(fallback);
    fallback.click(m1.anchor[0], m1.anchor[1]);
    expect(fev.at(-1)).toMatchObject({ type: 'select', filter: { isoWeek: '2026-W01' } });
  });

  it('wheel / button zoom, pan and reset produce viewports', () => {
    const s = scene();
    const c = new InteractionController(s, { spec: {}, dragMode: 'pan' });
    const ev = collect(c);
    const p = s.meta.plotArea;
    c.wheel(p.x + p.width / 2, p.y + 10, -200);
    const z = c.state.viewport?.x;
    expect(z && z[1] - z[0]).toBeLessThan(19);
    c.pointerDown(p.x + 100, p.y + 10);
    c.pointerMove(p.x + 60, p.y + 10);
    c.pointerUp(p.x + 60, p.y + 10);
    const panned = c.state.viewport?.x;
    expect(panned && z && panned[0]).toBeGreaterThan(z?.[0] ?? 0);
    c.zoomIn();
    c.zoomOut();
    for (let i = 0; i < 10; i++) c.zoomOut();
    expect(c.state.viewport).toBeNull();
    c.wheel(-10, -10, -100);
    c.zoomIn();
    c.resetZoom();
    expect(ev.filter((e) => e.type === 'zoom').length).toBeGreaterThan(3);
    const locked = new InteractionController(s, { spec: { zoom: { enabled: false } } });
    locked.zoomIn();
    locked.pointerDown(p.x + 10, p.y + 10);
    expect(locked.state.viewport).toBeNull();
    const date = compileChart({ ...lineSpec, axes: { x: { type: 'date' } } }, weeklyPva(), { width: 600, height: 360 }).scene;
    const dc = new InteractionController(date, {});
    dc.wheel(date.meta.plotArea.x + 50, date.meta.plotArea.y + 5, 300);
    dc.wheel(date.meta.plotArea.x + 50, date.meta.plotArea.y + 5, -300);
    dc.wheel(date.meta.plotArea.x + 2, date.meta.plotArea.y + 5, -300);
    expect(dc.state.viewport?.x?.[0]).toBeGreaterThanOrEqual(date.meta.scales[0]?.domain[0] as number);
  });

  it('wheel reports whether it zoomed; zoom recompiles to a narrower category window (M1)', () => {
    const s = scene();
    const c = new InteractionController(s, { spec: {} });
    const p = s.meta.plotArea;
    expect(c.wheel(p.x - 20, p.y + 10, -200)).toBe(false);
    expect(c.wheel(p.x + p.width / 2, p.y + 10, 0)).toBe(false);
    expect(c.wheel(p.x + p.width / 2, p.y + 10, -200)).toBe(true);
    const vp = c.state.viewport;
    expect(vp?.x).toBeDefined();
    // The host passes the viewport back to the compiler: fewer categories fit the plot.
    const zoomed = compileChart(lineSpec, weeklyPva(), { width: 600, height: 360, ...(vp ? { viewport: vp } : {}) }).scene;
    c.setScene(zoomed);
    const step = (sc: Scene): number => sc.meta.scales.find((x) => x.axis === 'x')?.step ?? 0;
    expect(step(zoomed)).toBeGreaterThan(step(s));
    // Zooming back out past the full domain resets and reports a change once.
    expect(c.zoomOut()).toBe(true);
    for (let i = 0; i < 6; i++) c.zoomOut();
    expect(c.state.viewport).toBeNull();
    expect(c.zoomOut()).toBe(false);
    // Brush → zoom: the pixel range becomes the viewport.
    expect(c.zoomToPixels(p.x + 10, p.x + 12)).toBe(false);
    expect(c.zoomToPixels(p.x + p.width * 0.2, p.x + p.width * 0.6)).toBe(true);
    expect(c.state.viewport?.x?.[1]).toBeGreaterThan(c.state.viewport?.x?.[0] ?? 99);
    const locked = new InteractionController(s, { spec: { zoom: { enabled: false } } });
    expect(locked.zoomEnabled).toBe(false);
    expect(locked.zoomToPixels(p.x, p.x + 100)).toBe(false);
    expect(locked.wheel(p.x + 50, p.y + 10, -100)).toBe(false);
  });

  it('legend toggle feeds hiddenSeries back to the compiler (M1)', () => {
    const s = scene();
    const c = new InteractionController(s, { spec: {} });
    const ev = collect(c);
    c.toggleSeries('actual');
    const last = ev.at(-1);
    expect(last).toMatchObject({ type: 'legendToggle', hiddenSeries: ['actual'] });
    const hidden = compileChart(lineSpec, weeklyPva(), { width: 600, height: 360, hiddenSeries: c.state.hiddenSeries }).scene;
    const markers = (sc: Scene, key: string): number => buildHitIndex(sc).marks.filter((m) => m.role === 'marker' && m.datum.seriesKey === key).length;
    expect(markers(s, 'actual')).toBeGreaterThan(0);
    expect(markers(hidden, 'actual')).toBe(0);
    expect(markers(hidden, 'planned')).toBe(markers(s, 'planned'));
  });

  it('brush emits a category range; rubber-band zoom sets the viewport', () => {
    const s = scene();
    const c = new InteractionController(s, { spec: lineSpec.interaction ?? {} });
    const ev = collect(c);
    const xs = s.meta.scales.find((x) => x.axis === 'x');
    const step = xs?.step ?? 1;
    const p = s.meta.plotArea;
    c.pointerDown(p.x + step * 2.1, p.y + 20);
    c.pointerMove(p.x + step * 5.9, p.y + 20);
    expect(c.overlay()?.children.some((n) => n.role === 'brush')).toBe(true);
    c.pointerUp(p.x + step * 5.9, p.y + 20);
    expect(ev.at(-1)).toMatchObject({ type: 'brush', range: { field: 'isoWeek', start: '2026-W03', end: '2026-W06' } });
    c.pointerDown(p.x + 50, p.y + 20);
    c.pointerUp(p.x + 51, p.y + 20);
    expect(ev.at(-1)).toMatchObject({ type: 'brush', range: null });
    const z = new InteractionController(s, { dragMode: 'zoom' });
    z.pointerDown(p.x + step * 2, p.y + 20, { shift: false });
    z.pointerUp(p.x + step * 8, p.y + 20);
    expect(z.state.viewport?.x?.[0]).toBeCloseTo(1.5, 1);
    z.pointerUp(0, 0);
    z.pointerDown(-5, -5);
    const lin = compileChart({ specVersion: 1, id: 'sc', type: 'scatter', encodings: { x: 'x', y: 'y' } }, scatterData(), { width: 500, height: 300 }).scene;
    const lc = new InteractionController(lin, { spec: { brush: { enabled: true } } });
    const lev = collect(lc);
    lc.pointerDown(lin.meta.plotArea.x + 20, lin.meta.plotArea.y + 10);
    lc.pointerUp(lin.meta.plotArea.x + 120, lin.meta.plotArea.y + 10);
    const b = lev.at(-1);
    expect(b && b.type === 'brush' && typeof b.range?.start === 'number').toBe(true);
  });

  it('keyboard navigation moves focus across points and series', () => {
    const s = scene();
    const c = new InteractionController(s, { spec: lineSpec.interaction ?? {} });
    const ev = collect(c);
    expect(c.keyDown('ArrowRight')).toBe(true);
    const f0 = c.state.focusId;
    expect(f0).toContain('planned-point-0');
    c.keyDown('ArrowRight');
    expect(c.state.focusId).toContain('planned-point-1');
    c.keyDown('ArrowLeft');
    c.keyDown('ArrowDown');
    expect(c.state.focusId).toContain('actual-point-0');
    c.keyDown('ArrowUp');
    c.keyDown('End');
    expect(c.state.focusId).toContain('planned-point-19');
    c.keyDown('Home');
    expect(c.state.focusId).toBe(f0);
    expect(c.overlay()?.children.some((n) => n.role === 'focus-ring')).toBe(true);
    c.keyDown('Enter');
    expect(ev.some((e) => e.type === 'select')).toBe(true);
    c.keyDown('+');
    c.keyDown('-');
    c.keyDown('0');
    c.keyDown('=');
    expect(c.keyDown('Escape')).toBe(true);
    expect(c.state.focusId).toBeNull();
    expect(c.keyDown('q')).toBe(false);
    expect(c.keyDown('Enter')).toBe(false);
    for (const k of ['ArrowUp', 'ArrowLeft', 'Home', 'End']) {
      const fresh = new InteractionController(s, {});
      expect(fresh.keyDown(k)).toBe(true);
    }
    expect(new InteractionController(s, { spec: { keyboard: false } }).keyDown('ArrowRight')).toBe(false);
    const empty = compileChart({ specVersion: 1, id: 'e', type: 'column', encodings: {} }, teamQuarters(), { width: 200, height: 100 }).scene;
    expect(new InteractionController(empty).keyDown('ArrowRight')).toBe(false);
  });

  it('bars (rect hit targets), reduced motion and scene replacement', () => {
    const bars = compileChart({ specVersion: 1, id: 'b', type: 'column', encodings: { x: 'team', y: 'hours' }, interaction: { tooltip: { enabled: false } } }, teamQuarters(), { width: 400, height: 300 }).scene;
    const c = new InteractionController(bars, { spec: { tooltip: { enabled: false } }, reducedMotion: true });
    const ev = collect(c);
    const bar = buildHitIndex(bars).marks.find((m) => m.role === 'series-mark');
    if (!bar) throw new Error('bar');
    c.pointerMove(bar.anchor[0], bar.anchor[1]);
    expect(ev.at(-1)).toMatchObject({ type: 'hover', tooltip: null });
    expect(c.transitionDuration()).toBe(0);
    expect(new InteractionController(bars).transitionDuration()).toBe(250);
    c.keyDown('ArrowRight');
    c.setScene(scene());
    expect(c.state.focusId).toBeNull();
    expect(c.overlay()).toBeNull();
    const off = c.on('hover', () => undefined);
    off();
  });
});

describe('transitions', () => {
  it('interpolates matching marks and fades in new ones', () => {
    const a = compileChart(lineSpec, weeklyPva(), { width: 600, height: 360 }).scene;
    const b = compileChart(lineSpec, weeklyPva(), { width: 500, height: 300 }).scene;
    const mid = interpolateScene(a, b, 0.5);
    expect(mid.width).toBe(500);
    expect(interpolateScene(a, b, 1)).toBe(b);
    const empty = { ...a, root: { ...a.root, children: [] } };
    const fade = interpolateScene(empty, b, 0.5);
    expect(JSON.stringify(fade)).toContain('"opacity":0.5');
    const bars1 = compileChart({ specVersion: 1, id: 'b', type: 'column', encodings: { x: 'team', y: 'hours' }, options: { bar: { depth: 4 } } }, teamQuarters(), { width: 400, height: 300 }).scene;
    const bars2 = compileChart({ specVersion: 1, id: 'b', type: 'column', encodings: { x: 'team', y: 'capacity' }, options: { bar: { depth: 4 } } }, teamQuarters(), { width: 400, height: 300 }).scene;
    expect(interpolateScene(bars1, bars2, 0.3).root.children.length).toBe(bars2.root.children.length);
    const g1 = compileChart({ specVersion: 1, id: 'g', type: 'shadedGap', encodings: { x: 'isoWeek', y: ['planned', 'actual'] } }, weeklyPva(), { width: 400, height: 300 }).scene;
    const g2 = compileChart({ specVersion: 1, id: 'g', type: 'shadedGap', encodings: { x: 'isoWeek', y: ['planned', 'actual'] } }, weeklyPva(18), { width: 400, height: 300 }).scene;
    expect(interpolateScene(g1, g2, 0.5).root.id).toBe(g2.root.id);
  });
});
