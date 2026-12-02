/**
 * Excel-parity text features (stream H1): title tokens and rich text (EL-03), manual size and position of titles,
 * legend, data labels and the plot area (EL-05, EL-106, FO-75), per-legend-entry formatting (EL-14), legend key in
 * data labels (EL-67), label direction / angle / wrap / margins (EL-79), font effects and text options
 * (FO-63…FO-69) and axis number format linked to source (EL-40). Every option is off by default: the existing
 * snapshots stay byte-identical (checked by the other test files); here each option is switched on.
 */
import { describe, expect, it } from 'vitest';
import type { ChartSpec, DataTable, GroupMark, Scene, SceneNode, TextMark } from '@chartmaker/contracts';
import type { Canvas2DLike } from '../src/render/canvas.js';
import { renderToCanvas } from '../src/render/canvas.js';
import { renderSvgString } from '../src/render/svg.js';
import { compileChart } from '../src/index.js';
import { PaintRegistry } from '../src/scene/style.js';
import { measureText } from '../src/text/measure.js';
import { builtinTokens } from '../src/compile/compile.js';
import { elementBounds } from '../src/interaction/bounds.js';
import { hasTokens, resolveSpecTokens, resolveTokens, weekRangeLabel } from '../src/text/tokens.js';
import {
  SHIFTED_SIZE,
  SMALL_CAPS_SIZE,
  directionRotation,
  fontHasEffects,
  resolveTextStyle,
  richBlock,
  segmentsOf,
  styledBlock,
  styledTextNode,
  styledWidth,
  wavePath,
  wrapWith,
} from '../src/text/styled.js';
import { teamQuarters, weeklyPva } from './fixtures.js';

const W = 480;
const H = 300;

function flat(n: SceneNode): SceneNode[] {
  return n.kind === 'group' ? [n, ...n.children.flatMap(flat)] : [n];
}
const nodes = (s: Scene): SceneNode[] => flat(s.root);
const byId = (s: Scene, suffix: string): SceneNode | undefined => nodes(s).find((n) => n.id.endsWith(suffix));
const texts = (n: SceneNode): TextMark[] => flat(n).filter((m): m is TextMark => m.kind === 'text');
/** Rotation of a text node: a plain text mark's `rotate`, or a styled group's transform. */
const rotationOf = (n: SceneNode | undefined): number | undefined => (n?.kind === 'group' ? n.transform?.rotate : n?.kind === 'text' ? n.rotate : undefined);

const base: ChartSpec = {
  specVersion: 1,
  id: 'tx',
  title: 'Hours by team',
  type: 'column',
  encodings: { x: 'team', y: 'hours', series: 'quarter' },
  axes: { x: { title: 'Team' }, y: { title: 'Hours' } },
};

function compile(s: ChartSpec, data: DataTable = teamQuarters(), extra: Partial<Parameters<typeof compileChart>[2]> = {}): Scene {
  const r = compileChart(s, data, { width: W, height: H, ...extra });
  expect(r.diagnostics.filter((d) => d.level === 'error')).toEqual([]);
  return r.scene;
}

const font = { family: 'Inter', size: 12, weight: 400, style: 'normal' as const };
const paints = (): PaintRegistry => new PaintRegistry('t');

/** A Canvas2D stand-in recording calls and assignments. */
function recorder(withSpacing = false): { ctx: Canvas2DLike; log: string[] } {
  const log: string[] = [];
  const target: Record<string, unknown> = withSpacing ? { letterSpacing: '0px' } : {};
  const ctx = new Proxy(target, {
    has(_t, prop: string) {
      return prop in target;
    },
    get(_t, prop: string) {
      if (prop in target) return target[prop];
      if (prop === 'createLinearGradient' || prop === 'createRadialGradient') return (...a: number[]) => (log.push(`${prop}(${a.map(Math.round).join(',')})`), { addColorStop: () => undefined });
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

describe('title tokens (EL-03)', () => {
  it('replaces known tokens and keeps unknown ones as typed', () => {
    expect(hasTokens('Hours {team}')).toBe(true);
    expect(hasTokens('no tokens {}')).toBe(false);
    expect(resolveTokens('{measure} by team – {team}, {filter:hull} {unknown}', { measure: 'Hours', team: 'Team 610', 'filter:hull': 'S040' })).toBe('Hours by team – Team 610, S040 {unknown}');
    expect(resolveTokens('{filter:hull} / {filter:wbs}', { 'filter:hull': 'S040', 'filter:*': 'All' })).toBe('S040 / All');
  });

  it('labels week ranges', () => {
    expect(weekRangeLabel('2026-W14', '2026-W20')).toBe('W14–W20 2026');
    expect(weekRangeLabel('2026-W14', '2026-W14')).toBe('W14 2026');
    expect(weekRangeLabel('2025-W50', '2026-W3')).toBe('W50 2025 – W03 2026');
    expect(weekRangeLabel('Q1', '2026-W3')).toBeUndefined();
  });

  it('computes {measure} and {weekRange} from the bound data; host tokens win', () => {
    const spec: ChartSpec = {
      specVersion: 1,
      id: 'tok',
      type: 'line',
      title: '{measure}, {weekRange} – {dataset}',
      subtitle: { text: 'Team {team}', runs: [{ text: 'Team ' }, { text: '{team}', font: { weight: 700 } }] },
      encodings: { x: 'isoWeek', y: ['planned', 'actual'] },
      axes: { y: { title: '{measure}' } },
    };
    const r = compileChart(spec, weeklyPva(10), { width: W, height: H, textTokens: { dataset: 'Query2 · 10:15', team: '610' } });
    const title = byId(r.scene, '-title');
    expect(title?.kind === 'text' ? title.text : '').toBe('Planned and Actual, W01–W10 2026 – Query2 · 10:15');
    expect(r.scene.meta.title).toBe('Planned and Actual, W01–W10 2026 – Query2 · 10:15');
    const sub = byId(r.scene, '-subtitle');
    expect(sub?.kind).toBe('group');
    expect(sub?.aria?.label).toBe('Team 610');
    expect(texts(sub as SceneNode).map((t) => [t.text, t.font.weight])).toEqual([
      ['Team ', 400],
      ['610', 700],
    ]);
    expect(byId(r.scene, 'axis-y-title')).toMatchObject({ text: 'Planned and Actual' });
    const tokens = builtinTokens(spec, r.bound);
    expect(tokens).toEqual({ measure: 'Planned and Actual', weekRange: 'W01–W10 2026' });
    // Without tokens the spec is returned untouched.
    expect(resolveSpecTokens(base, {})).toBe(base);
  });

  it('keeps an automatic (plain) title byte-identical', () => {
    const a = renderSvgString(compile(base));
    const b = renderSvgString(compile({ ...base, title: { text: 'Hours by team' } }));
    expect(b).toBe(a);
  });
});

describe('rich text runs (EL-03)', () => {
  it('lays runs out word by word with per-run fonts and wraps between words', () => {
    const p = paints();
    const st = resolveTextStyle(undefined, undefined, { font, color: '#111111' }, p);
    const bold = resolveTextStyle({ weight: 700 }, undefined, { font: { ...font, weight: 700 }, color: '#C00000' }, p);
    const b = richBlock([{ text: 'Planned ', style: st }, { text: 'vs', style: bold }, { text: ' actual hours', style: st }]);
    expect(b.lines).toHaveLength(1);
    // The space after a word belongs to that word's segment.
    expect(b.lines[0]?.segments.map((s) => s.text)).toEqual(['Planned ', 'vs ', 'actual hours']);
    expect(b.width).toBeCloseTo(measureText('Planned actual hours', font) + measureText('vs', { ...font, weight: 700 }) + measureText(' ', font), 1);
    const narrow = richBlock([{ text: 'Planned ', style: st }, { text: 'vs', style: bold }, { text: ' actual hours', style: st }], 60);
    expect(narrow.lines.length).toBeGreaterThan(1);
    expect(narrow.lines.every((l) => l.width <= 60 + 1e-6 || l.segments.length === 1)).toBe(true);
    const capped = richBlock([{ text: 'one two three four five six', style: st }], 40, 2);
    expect(capped.lines).toHaveLength(2);
    expect(capped.lines[1]?.text.endsWith('…')).toBe(true);
    // Runs glued without a space stay one word; explicit line breaks split.
    const glued = richBlock([{ text: 'Hours', style: st }, { text: '²', style: bold }, { text: '\nsecond', style: st }]);
    expect(glued.lines.map((l) => l.text)).toEqual(['Hours²', 'second']);
  });

  it('draws a rich chart title with a bold coloured run (SVG + Canvas)', () => {
    const spec: ChartSpec = { ...base, title: { text: 'Hours by team', runs: [{ text: 'Hours ', font: { weight: 700, color: '#C00000' } }, { text: 'by team', font: { style: 'italic' } }] } };
    const scene = compile(spec);
    const t = byId(scene, '-title') as GroupMark;
    expect(t).toMatchObject({ kind: 'group', role: 'title', aria: { role: 'heading', level: 3, label: 'Hours by team' } });
    expect(texts(t).map((m) => [m.text, m.font.weight, m.font.style, m.fill])).toEqual([
      ['Hours ', 700, 'normal', '#C00000'],
      ['by team', 600, 'italic', '#191919'],
    ]);
    const svg = renderSvgString(scene);
    expect(svg).toContain('aria-label="Hours by team"');
    const { ctx, log } = recorder();
    renderToCanvas(ctx, scene, { pixelRatio: 1 });
    expect(log.some((l) => l.startsWith('fillText(Hours'))).toBe(true);
  });
});

describe('manual layout (EL-05, EL-106, FO-75)', () => {
  it('a manually positioned title leaves the flow: the plot area grows into its space', () => {
    const auto = compile(base).meta.plotArea;
    const scene = compile({ ...base, title: { text: 'Hours by team', layout: { x: 0.6, y: 0.85 } } });
    expect(scene.meta.plotArea.y).toBeLessThan(auto.y);
    expect(scene.meta.plotArea.height).toBeGreaterThan(auto.height);
    const t = byId(scene, '-title') as TextMark;
    expect(t.x).toBeCloseTo(0.6 * W, 0);
    expect(t.y).toBeGreaterThan(0.85 * H);
  });

  it('a fixed-size title box wraps its text and aligns it vertically (FO-68)', () => {
    const title = { text: 'Planned versus actual hours by team and quarter', layout: { x: 0.05, y: 0.02, w: 0.25, h: 0.3 }, style: { fill: { type: 'solid' as const, color: '#EEEEEE' }, text: { verticalAlign: 'bottom' as const } } };
    const scene = compile({ ...base, title });
    const box = byId(scene, 'title-box');
    expect(box).toMatchObject({ kind: 'rect', x: 24, y: 6, width: 120, height: 90 });
    const t = byId(scene, '-title') as TextMark;
    expect(t.lines?.length ?? 1).toBeGreaterThan(1);
    // Bottom aligned: the last baseline sits near the bottom of the box.
    const last = t.y + ((t.lines?.length ?? 1) - 1) * (t.lineHeight ?? 0);
    expect(last).toBeGreaterThan(6 + 90 - 12);
    const middle = compile({ ...base, title: { ...title, style: { ...title.style, text: { verticalAlign: 'middleCentered' } } } });
    const tm = byId(middle, '-title') as GroupMark | TextMark;
    expect(tm.kind === 'text' ? tm.anchor : (texts(tm)[0]?.anchor ?? 'start')).toBeDefined();
  });

  it('an axis title with a manual position takes no space from the plot', () => {
    const auto = compile(base).meta.plotArea;
    const scene = compile({ ...base, axes: { ...base.axes, y: { title: { text: 'Hours', layout: { x: 0.01, y: 0.02 } } } } });
    expect(scene.meta.plotArea.x).toBeLessThan(auto.x);
    expect(scene.meta.plotArea.width).toBeGreaterThan(auto.width);
    const t = byId(scene, 'axis-y-title') as TextMark;
    // Rotated −90 like the automatic title, centred in its manual box near the top-left corner.
    expect(t).toMatchObject({ kind: 'text', rotate: -90, anchor: 'middle' });
    expect(t.y).toBeLessThan(60);
    expect(t.x).toBeLessThan(30);
  });

  it('a manually placed and sized legend reserves no space and flows in its width', () => {
    const auto = compile({ ...base, legend: { position: 'right' } }).meta.plotArea;
    const scene = compile({ ...base, legend: { position: 'right', layout: { x: 0.15, y: 0.15, w: 0.5 } } });
    expect(scene.meta.plotArea.width).toBeGreaterThan(auto.width);
    const items = nodes(scene).filter((n) => n.role === 'legend-item' && n.kind === 'group') as GroupMark[];
    const swatches = nodes(scene).filter((n) => n.role === 'legend-swatch' && n.kind === 'rect');
    expect(items).toHaveLength(4);
    // Two rows of two inside 0.5 × 480 px from x = 72.
    const xs = swatches.map((s) => (s.kind === 'rect' ? s.x : 0));
    expect(Math.min(...xs)).toBeGreaterThanOrEqual(72 - 0.5);
    expect(Math.max(...xs)).toBeLessThan(72 + 240);
    expect(new Set(swatches.map((s) => (s.kind === 'rect' ? s.y : 0))).size).toBeGreaterThan(1);
  });

  it('a manual inner plot-area layout fixes the plot rectangle (EL-106)', () => {
    const scene = compile({ ...base, style: { plotAreaLayout: { x: 0.2, y: 0.15, w: 0.6, h: 0.5 } } });
    expect(scene.meta.plotArea).toEqual({ x: 96, y: 45, width: 288, height: 150 });
    const y = scene.meta.scales.find((s) => s.axis === 'y');
    expect(y?.range).toEqual([195, 45]);
    // Axis labels are drawn outside the fixed rectangle.
    const ylab = nodes(scene).find((n) => n.kind === 'text' && n.role === 'axis-label' && n.id.includes('axis-y-label')) as TextMark;
    expect(ylab.x).toBeLessThan(96);
  });
});

describe('legend entries (EL-14)', () => {
  it('formats one entry differently and keeps the others', () => {
    const scene = compile({ ...base, legend: { entryStyles: { '2026-Q2': { font: { weight: 700, color: '#C00000', size: 13, style: 'italic' } } } } });
    const q2 = byId(scene, 'legend-item-2026_2dQ2-label') as TextMark;
    const q1 = byId(scene, 'legend-item-2026_2dQ1-label') as TextMark;
    expect(q2).toMatchObject({ kind: 'text', fill: '#C00000', font: { weight: 700, size: 13, style: 'italic' } });
    expect(q1).toMatchObject({ kind: 'text', font: { weight: 400 } });
    expect(q2.width).toBeCloseTo(measureText('2026-Q2', { ...font, size: 13, weight: 700, style: 'italic' }), 1);
  });

  it('applies font effects to the legend labels (underline per entry)', () => {
    const scene = compile({ ...base, legend: { entryStyles: { '2026-Q3': { font: { underline: 'double' } } } } });
    const q3 = byId(scene, 'legend-item-2026_2dQ3-label') as GroupMark;
    expect(q3.kind).toBe('group');
    expect(flat(q3).filter((n) => n.role === 'text-decoration')).toHaveLength(2);
  });
});

describe('data labels (EL-67, EL-79)', () => {
  const labelled = (dl: ChartSpec['dataLabels']): ChartSpec => ({ ...base, encodings: { x: 'team', y: 'hours' }, transforms: [{ type: 'filter', field: 'quarter', op: '==', value: '2026-Q1' }], dataLabels: { visible: true, ...dl } });

  it('draws the series legend key inside each label and widens the box', () => {
    const plain = compile(labelled({}));
    const keyed = compile(labelled({ showLegendKey: true }));
    const keys = nodes(keyed).filter((n) => n.role === 'data-label-key');
    expect(keys).toHaveLength(4);
    // 0.75 × the 11-px label font, rounded.
    expect(keys[0]).toMatchObject({ kind: 'rect', width: 8, height: 8 });
    const t0 = nodes(plain).find((n) => n.kind === 'text' && n.role === 'data-label') as TextMark;
    const t1 = nodes(keyed).find((n) => n.kind === 'text' && n.role === 'data-label') as TextMark;
    expect(t1.text).toBe(t0.text);
    // The key sits left of the text.
    const k = keys[0];
    expect(k?.kind === 'rect' ? k.x + k.width : 0).toBeLessThanOrEqual(t1.x + 0.01);
  });

  it('rotates, stacks and wraps label text and honours margins', () => {
    const labelText = (s: Scene): SceneNode | undefined => nodes(s).find((n) => n.role === 'data-label' && n.id.endsWith('-text'));
    const rot = compile(labelled({ style: { text: { direction: 'rotate270' } } }));
    expect(rotationOf(labelText(rot))).toBe(-90);
    const ang = compile(labelled({ style: { text: { angle: 30 } } }));
    expect(rotationOf(labelText(ang))).toBe(30);
    // A rotated label's box is taller than wide.
    const rbox = nodes(compile(labelled({ style: { fill: '#FFFFFF', text: { direction: 'rotate90' } } }))).find((n) => n.kind === 'rect' && n.role === 'data-label');
    expect(rbox?.kind === 'rect' ? rbox.height > rbox.width : false).toBe(true);
    const stacked = compile(labelled({ style: { text: { direction: 'stacked' } } }));
    const sg = labelText(stacked) as TextMark;
    expect(sg.lines?.length ?? 0).toBeGreaterThan(2);
    const wrapped = compile(labelled({ contents: ['seriesName', 'categoryName', 'value'], separator: ' ', layout: { w: 0.08 }, style: { text: { wrap: true } } }));
    const wt = nodes(wrapped).find((n) => n.kind === 'text' && n.role === 'data-label') as TextMark;
    expect(wt.lines?.length ?? 1).toBeGreaterThan(1);
    const margins = compile(labelled({ style: { fill: '#FFFFFF', text: { margins: 8 } } }));
    const bg = nodes(margins).find((n) => n.kind === 'rect' && n.role === 'data-label');
    const tx = nodes(margins).find((n) => n.kind === 'text' && n.role === 'data-label') as TextMark;
    expect(bg?.kind === 'rect' ? bg.width : 0).toBeCloseTo(tx.width + 16, 1);
  });

  it('pie labels take font effects and text options too', () => {
    const pie = (dl: ChartSpec['dataLabels']): Scene => compile({ ...labelled(dl), type: 'pie', axes: {} });
    const plain = nodes(pie({})).filter((n) => n.role === 'data-label' && n.kind === 'text');
    expect(plain.length).toBe(4);
    const styled = pie({ style: { font: { underline: 'single', caps: 'all' }, text: { outline: { color: '#000', width: 0.5 } } } });
    const groups = nodes(styled).filter((n) => n.role === 'data-label' && n.kind === 'group' && n.id.endsWith('-text')) as GroupMark[];
    expect(groups.length).toBe(4);
    expect(flat(groups[0] as GroupMark).some((n) => n.role === 'text-decoration')).toBe(true);
    expect(texts(groups[0] as GroupMark)[0]?.stroke).toEqual({ paint: '#000', width: 0.5 });
  });

  it('moves and sizes a label by its manual layout', () => {
    const auto = compile(labelled({}));
    const moved = compile(labelled({ layout: { x: 0, y: -0.1, w: 0.15, h: 0.1 }, style: { stroke: { color: '#000' } } }));
    const a = nodes(auto).find((n) => n.kind === 'text' && n.role === 'data-label') as TextMark;
    const box = nodes(moved).find((n) => n.kind === 'rect' && n.role === 'data-label');
    expect(box).toMatchObject({ width: 72, height: 30 });
    expect(box?.kind === 'rect' ? box.y : 0).toBeLessThan(a.y - 25);
  });
});

describe('font effects and text options (FO-63…FO-69)', () => {
  it('resolves styles; plain without options', () => {
    const p = paints();
    expect(fontHasEffects(undefined)).toBe(false);
    expect(fontHasEffects({ underline: 'none', strike: 'none', caps: 'none', baselineShift: 0, letterSpacing: 0 })).toBe(false);
    expect(fontHasEffects({ caps: 'all' })).toBe(true);
    const sup = resolveTextStyle({ baselineShift: 30 }, undefined, { font, color: '#000' }, p);
    expect(sup.font.size).toBeCloseTo(12 * SHIFTED_SIZE, 1);
    expect(sup.shift).toBeCloseTo(3.6, 5);
    const grad = resolveTextStyle(undefined, { fill: { type: 'linear', stops: [{ offset: 0, color: '#FF0000' }, { offset: 1, color: '#0000FF' }] }, outline: { color: '#000000', width: 0.5 } }, { font, color: '#000' }, p);
    expect(grad.fill).toEqual({ ref: 'c-t-def0' });
    expect(grad.outline).toEqual({ paint: '#000000', width: 0.5 });
    const pattern = resolveTextStyle(undefined, { fill: { type: 'pattern', pattern: 'dots', foreground: '#00AA00' } }, { font, color: '#000' }, p);
    expect(pattern.fill).toBe('#00AA00');
  });

  it('measures caps, small caps and character spacing', () => {
    const p = paints();
    const all = resolveTextStyle({ caps: 'all' }, undefined, { font, color: '#000' }, p);
    expect(styledWidth('Hours', all)).toBeCloseTo(measureText('HOURS', font), 5);
    const small = resolveTextStyle({ caps: 'small' }, undefined, { font, color: '#000' }, p);
    const segs = segmentsOf('Hours', small);
    expect(segs.map((s) => [s.text, s.font.size])).toEqual([
      ['H', 12],
      ['OURS', Math.round(12 * SMALL_CAPS_SIZE * 100) / 100],
    ]);
    const spaced = resolveTextStyle({ letterSpacing: 2 }, undefined, { font, color: '#000' }, p);
    expect(styledWidth('abc', spaced)).toBeCloseTo(measureText('abc', font) + 6, 5);
    expect(wrapWith('alpha beta gamma', (s) => s.length * 6, 60)).toEqual(['alpha beta', 'gamma']);
    expect(wrapWith('alpha beta gamma delta', (s) => s.length * 6, 40, 1)).toEqual(['alpha…']);
  });

  it('draws every underline style, strikethrough and superscript as scene geometry', () => {
    const p = paints();
    const draw = (f: Parameters<typeof resolveTextStyle>[0]): GroupMark => {
      const st = resolveTextStyle(f, undefined, { font, color: '#333333' }, p);
      return styledTextNode(styledBlock('Two words', st), { id: 'x', role: 'title', x: 10, y: 20, anchor: 'start' }) as GroupMark;
    };
    const deco = (g: GroupMark): SceneNode[] => flat(g).filter((n) => n.role === 'text-decoration');
    expect(deco(draw({ underline: 'single' }))).toHaveLength(1);
    expect(deco(draw({ underline: 'words' }))).toHaveLength(2);
    expect(deco(draw({ underline: 'double' }))).toHaveLength(2);
    expect(deco(draw({ underline: 'heavy' }))[0]).toMatchObject({ kind: 'line', stroke: { width: 1.5 } });
    expect(deco(draw({ underline: 'dotted' }))[0]).toMatchObject({ stroke: { dash: [0.75, 1.13] } });
    expect(deco(draw({ underline: 'dashLongHeavy' }))[0]).toMatchObject({ stroke: { width: 1.5, dash: [12, 4.5] } });
    expect(deco(draw({ underline: 'dotDotDash' }))[0]?.kind).toBe('line');
    expect(deco(draw({ underline: 'wavy' }))[0]?.kind).toBe('path');
    expect(deco(draw({ underline: 'wavyDouble' }))).toHaveLength(2);
    expect(deco(draw({ underline: 'single', underlineColor: '#FF0000' }))[0]).toMatchObject({ stroke: { paint: '#FF0000' } });
    expect(deco(draw({ strike: 'single' }))).toHaveLength(1);
    expect(deco(draw({ strike: 'double' }))).toHaveLength(2);
    const sup = draw({ baselineShift: 30 });
    expect(texts(sup)[0]).toMatchObject({ y: -3.6, font: { size: 8 } });
    const sub = draw({ baselineShift: -25 });
    expect(texts(sub)[0]?.y).toBe(3);
    expect(wavePath(0, 8, 0, 1)).toBe('M0,0Q1,-1 2,0Q3,1 4,0Q5,-1 6,0Q7,1 8,0');
  });

  it('applies text fill, outline, shadow, glow, soft edges and reflection to a title', () => {
    const scene = compile({
      ...base,
      title: {
        text: 'Hours by team',
        style: {
          font: { letterSpacing: 1.5, caps: 'all' },
          text: { fill: { type: 'linear', angle: 0, stops: [{ offset: 0, color: '#1F4E79' }, { offset: 1, color: '#C00000' }] }, outline: { color: '#000000', width: 0.5 }, shadow: { dx: 1, dy: 1, blur: 2 }, reflection: { opacity: 0.4 } },
        },
      },
    });
    const g = byId(scene, '-title') as GroupMark;
    expect(g.shadow).toBeDefined();
    const [t] = texts(g);
    expect(t).toMatchObject({ text: 'HOURS BY TEAM', letterSpacing: 1.5, stroke: { paint: '#000000', width: 0.5 } });
    expect(typeof t?.fill).toBe('object');
    expect(t?.width).toBeCloseTo(measureText('HOURS BY TEAM', { ...font, size: scene.root.children.length ? t?.font.size ?? 0 : 0, weight: 600 }) + 13 * 1.5, 1);
    const refl = flat(g).find((n) => n.role === 'text-reflection') as GroupMark;
    expect(refl).toMatchObject({ opacity: 0.4, transform: { scaleY: -1 } });
    const svg = renderSvgString(scene);
    expect(svg).toContain('letter-spacing="1.5"');
    expect(svg).toContain('scale(1,-1)');
    expect(svg).toMatch(/<text[^>]*fill="url\(#[^"]+\)"[^>]*stroke="#000000"/);
    const glow = compile({ ...base, title: { text: 'Hours', style: { text: { glow: { color: '#FFC000', size: 6 } } } } });
    expect(glow.defs.some((d) => d.kind === 'shadow' && d.color === '#FFC000' && d.dx === 0)).toBe(true);
    const soft = compile({ ...base, title: { text: 'Hours', style: { text: { softEdge: 3 } } } });
    expect(soft.defs.some((d) => d.kind === 'shadow' && d.blur === 3)).toBe(true);
  });

  it('turns text direction into rotation or stacked lines (FO-69)', () => {
    expect(directionRotation({ direction: 'rotate90' })).toBe(90);
    expect(directionRotation({ direction: 'rotate270' })).toBe(-90);
    expect(directionRotation({ direction: 'stacked' })).toBe(0);
    expect(directionRotation({ direction: 'horizontal', angle: 20 })).toBe(20);
    expect(directionRotation(undefined, -90)).toBe(-90);
    const rot = compile({ ...base, title: { text: 'Hours', style: { text: { direction: 'rotate90' } } } });
    expect(rotationOf(byId(rot, '-title'))).toBe(90);
    const stacked = compile({ ...base, axes: { ...base.axes, y: { title: { text: 'Hours', style: { text: { direction: 'stacked' } } } } } });
    const yt = byId(stacked, 'axis-y-title') as TextMark;
    expect(yt.lines).toEqual(['H', 'o', 'u', 'r', 's']);
    const horiz = compile({ ...base, axes: { ...base.axes, y: { title: { text: 'Hours', style: { text: { direction: 'horizontal' } } } } } });
    expect((byId(horiz, 'axis-y-title') as TextMark).rotate).toBeUndefined();
  });

  it('styles axis tick labels: caps, underline, direction', () => {
    const scene = compile({ ...base, axes: { ...base.axes, x: { title: 'Team', labels: { style: { font: { underline: 'single', caps: 'all' } } } }, y: { labels: { style: { text: { direction: 'stacked' } } } } } });
    const l0 = byId(scene, 'axis-x-label-0') as GroupMark;
    expect(l0.kind).toBe('group');
    expect(flat(l0).filter((n) => n.role === 'text-decoration')).toHaveLength(1);
    const y0 = byId(scene, 'axis-y-label-1') as TextMark;
    expect(y0.lines?.length).toBeGreaterThan(1);
    const r90 = compile({ ...base, axes: { ...base.axes, x: { labels: { style: { text: { direction: 'rotate90' } } } } } });
    expect(byId(r90, 'axis-x-label-0')).toMatchObject({ rotate: 90, anchor: 'start' });
    const r270 = compile({ ...base, axes: { ...base.axes, x: { labels: { style: { text: { direction: 'rotate270' } } } } } });
    expect(byId(r270, 'axis-x-label-0')).toMatchObject({ rotate: -90, anchor: 'end' });
  });
});

describe('element bounds for layout handles', () => {
  it('unions an element and its parts, with rotation', () => {
    const scene = compile(base);
    const title = elementBounds(scene, 'c-tx-title');
    const t = byId(scene, '-title') as TextMark;
    expect(title?.x).toBeCloseTo(t.x, 1);
    expect(title?.width).toBeCloseTo(t.width, 1);
    const y = elementBounds(scene, 'c-tx-axis-y-title');
    expect(y && y.height > y.width).toBe(true);
    const legend = elementBounds(scene, 'c-tx-legend');
    expect(legend?.width).toBeGreaterThan(100);
    expect(elementBounds(scene, 'c-tx-nothing')).toBeUndefined();
    const refl = compile({ ...base, title: { text: 'Hours', style: { text: { reflection: {} } } } });
    const rb = elementBounds(refl, 'c-tx-title');
    expect(rb?.height).toBeGreaterThan(20);
  });
});

describe('axis number format linked to source (EL-40)', () => {
  const data = (): DataTable => {
    const t = teamQuarters();
    return { ...t, fields: t.fields.map((f) => (f.name === 'hours' ? { ...f, format: '#,##0.0 "h"' } : f)) };
  };
  it('uses the field format hint while linked and the own format code otherwise', () => {
    const linked = compile({ ...base, axes: { ...base.axes, y: { numberFormat: '0', numberFormatLinked: true } } }, data());
    const own = compile({ ...base, axes: { ...base.axes, y: { numberFormat: '0' } } }, data());
    const label = (s: Scene): string => (nodes(s).find((n) => n.kind === 'text' && n.id.includes('axis-y-label-1')) as TextMark).text;
    expect(label(linked)).toMatch(/^[\d,]+\.0 h$/);
    expect(label(own)).toMatch(/^\d+$/);
    // Linked without a hint: automatic format.
    const none = compile({ ...base, axes: { ...base.axes, y: { numberFormat: '0.000', numberFormatLinked: true } } });
    expect(label(none)).not.toContain('.000');
  });
});

describe('renderers draw the new text properties', () => {
  const scene = (): Scene =>
    compile({
      ...base,
      title: { text: 'Hours', style: { font: { letterSpacing: 2 }, text: { outline: { color: '#000000', width: 0.5 } } } },
    });

  it('Canvas: native letter spacing when available, else per character; outlines with strokeText', () => {
    const native = recorder(true);
    renderToCanvas(native.ctx, scene(), { pixelRatio: 1 });
    expect(native.log).toContain('letterSpacing=2px');
    expect(native.log.some((l) => l.startsWith('strokeText(Hours'))).toBe(true);
    const fallback = recorder(false);
    renderToCanvas(fallback.ctx, scene(), { pixelRatio: 1 });
    expect(fallback.log.filter((l) => /^fillText\([Hours],/.test(l))).toHaveLength(5);
  });

  it('Canvas: gradients on text use the text box; mirrored groups scale y', () => {
    const s = compile({ ...base, title: { text: 'Hours', style: { text: { fill: { type: 'linear', angle: 0, stops: [{ offset: 0, color: '#FF0000' }, { offset: 1, color: '#0000FF' }] }, reflection: {} } } } });
    const { ctx, log } = recorder();
    renderToCanvas(ctx, s, { pixelRatio: 1 });
    const grad = log.find((l) => l.startsWith('createLinearGradient'));
    expect(grad).toMatch(/^createLinearGradient\(0,-\d+,\d+,-\d+\)$/);
    expect(log).toContain('scale(1,-1)');
  });

  it('SVG snapshot of the showcase chart', async () => {
    const showcase: ChartSpec = {
      ...base,
      title: { text: 'Planned vs actual hours', runs: [{ text: 'Planned ', font: { color: '#1F4E79', weight: 700 } }, { text: 'vs', font: { style: 'italic', underline: 'wavy', underlineColor: '#C00000' } }, { text: ' actual hours', font: { caps: 'small' } }], style: { text: { shadow: { dx: 1, dy: 1, blur: 2, opacity: 0.3 } } } },
      subtitle: { text: 'H2O and m² – superscript', layout: { x: 0.55, y: 0.02, w: 0.42, h: 0.08 }, style: { fill: '#FFF2CC', font: { strike: 'single', letterSpacing: 0.5 }, text: { verticalAlign: 'middleCentered' } } },
      legend: { position: 'right', entryStyles: { '2026-Q4': { font: { weight: 700, color: '#C00000', underline: 'single' } } } },
      dataLabels: { visible: true, showLegendKey: true, only: 'last', style: { font: { size: 9 }, text: { angle: -20 } } },
      axes: { x: { title: { text: 'Team', style: { font: { caps: 'all', letterSpacing: 2 } } } }, y: { title: { text: 'Hours', style: { text: { fill: { type: 'linear', stops: [{ offset: 0, color: '#548235' }, { offset: 1, color: '#1F4E79' }] }, outline: { color: '#1F4E79', width: 0.25 } } } } } },
    };
    const svg = renderSvgString(compile(showcase));
    await expect(svg).toMatchFileSnapshot('__snapshots__/text-styles-showcase.svg');
  });
});
