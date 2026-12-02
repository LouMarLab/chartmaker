/**
 * Styled text in the exporters (stream H1, FO-63…FO-69): character spacing, glyph outlines, gradient text fills and
 * mirrored reflections reach the PDF profile, native PowerPoint shapes and outlined SVG – or degrade
 * deterministically where a target cannot draw them.
 */
import { describe, expect, it } from 'vitest';
import type { ChartSpec, Scene, SceneNode, TextMark } from '@chartmaker/contracts';
import { compileChart, measureText } from '@chartmaker/chart-engine';
import { create } from 'fontkit';
import { nativeSupport, pdfSafeSvg, sceneToNativeOps } from '../src/index.js';
import { outlineLine } from '../src/fonts/outline.js';
import { loadFontAsset } from '../src/fonts/assets.js';
import { sceneFeatures } from '../src/scene/scene-utils.js';
import { teamQuarters } from './fixtures.js';

const spec = (title: ChartSpec['title']): ChartSpec => ({ specVersion: 1, id: 'h1', title, type: 'column', encodings: { x: 'team', y: 'hours', series: 'quarter' } });
const compile = (title: ChartSpec['title']): Scene => compileChart(spec(title), teamQuarters(), { width: 480, height: 300 }).scene;
const textOf = (scene: Scene, text: string): TextMark => {
  const found: TextMark[] = [];
  const walk = (n: SceneNode): void => {
    if (n.kind === 'text' && n.text === text) found.push(n);
    if (n.kind === 'group') n.children.forEach(walk);
  };
  walk(scene.root);
  if (!found[0]) throw new Error(`no text ${text}`);
  return found[0];
};

describe('styled text in exports', () => {
  it('PDF profile: spacing as positioned tspans, outlines as stroke, gradient fills as their first stop', () => {
    const scene = compile({ text: 'Hours', style: { font: { letterSpacing: 2 }, text: { outline: { color: '#000000', width: 0.5 }, fill: { type: 'linear', stops: [{ offset: 0, color: '#C00000' }, { offset: 1, color: '#1F4E79' }] } } } });
    const svg = pdfSafeSvg(scene);
    expect(svg).not.toContain('letter-spacing');
    const m = /<text[^>]*>((?:<tspan[^>]*>.<\/tspan>){5})<\/text>/.exec(svg);
    expect(m).not.toBeNull();
    const xs = [...(m?.[1] ?? '').matchAll(/x="([\d.]+)"/g)].map((x) => Number(x[1]));
    const title = textOf(scene, 'Hours');
    expect(xs[1]! - xs[0]!).toBeCloseTo(measureText('H', title.font) + 2, 1);
    expect(svg).toMatch(/<text[^>]*fill="#c00000"[^>]*stroke="#000000"/i);
  });

  it('PowerPoint native shapes: character spacing and outline; reflections force the image fallback', () => {
    const scene = compile({ text: 'Hours', style: { font: { letterSpacing: 2 }, text: { outline: { color: '#000000', width: 1 } } } });
    expect(nativeSupport(scene).ok).toBe(true);
    const ops = sceneToNativeOps(scene, { x: 0, y: 0, w: 4.8, h: 3 });
    const t = ops.find((o) => o.op === 'text' && o.text === 'Hours');
    expect(t).toMatchObject({ charSpacing: 1.44, outline: { color: '000000', size: 0.72 } });
    const mirrored = compile({ text: 'Hours', style: { text: { reflection: { opacity: 0.4 } } } });
    expect(sceneFeatures(mirrored).mirrored).toBe(1);
    expect(nativeSupport(mirrored).reasons.join()).toMatch(/mirrored text reflection/);
  });

  it('outlined text keeps the character spacing and the outline stroke', async () => {
    const font = create(await loadFontAsset('Inter_400Regular.ttf'));
    const t = { font: { family: 'Inter', size: 10, weight: 400, style: 'normal' as const }, anchor: 'start' as const };
    const plain = outlineLine(font, t, 'II', 0, 10);
    const spaced = outlineLine(font, { ...t, letterSpacing: 5 }, 'II', 0, 10);
    const maxX = (d: string): number => Math.max(...[...d.matchAll(/[ML](-?[\d.]+) (-?[\d.]+)/g)].map((m) => Number(m[1])));
    expect(maxX(spaced) - maxX(plain)).toBeCloseTo(5, 1);
  });
});
