/**
 * Exports of the stream-H2 formatting (FO-04, FO-08, FO-23, FO-41/42, CO-06): every effect reaches the PDF profile and
 * the PPTX mapping through the same scene graph, degrading deterministically where a backend cannot draw it.
 */
import { describe, expect, it } from 'vitest';
import type { ChartSpec, DataTable } from '@chartmaker/contracts';
import { compileChart, shadowPreset } from '@chartmaker/chart-engine';
import { nativeSupport, pdfSafeSvg, sceneToNativeOps } from '../src/index.js';

const PNG = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAgAAAAECAIAAAA8r+mnAAAAFUlEQVR42mNQrX0AR+9yteGIgXoSAHjrMIFEeh1BAAAAAElFTkSuQmCC';
const data: DataTable = {
  fields: [
    { name: 'cat', type: 'string' },
    { name: 'a', type: 'number' },
    { name: 'b', type: 'number' },
  ],
  columns: { cat: ['N', 'E', 'S'], a: [4, 7, 2], b: [3, 1, 6] },
};
const spec = (series: ChartSpec['series'], extra: Partial<ChartSpec> = {}): ChartSpec => ({ specVersion: 1, id: 'x', type: 'column', encodings: { x: 'cat', y: ['a', 'b'] }, series, ...extra });
const scene = (s: ChartSpec) => compileChart(s, data, { width: 400, height: 240 }).scene;

describe('PDF profile', () => {
  it('keeps picture tiles (origin, size, stretch and mirroring) and textures', () => {
    const svg = pdfSafeSvg(
      scene(
        spec([
          { key: 'a', style: { fill: { type: 'picture', src: PNG, width: 2, height: 1, mode: 'tile', tile: { mirror: 'horizontal', scaleX: 400, scaleY: 400 } } } },
          { key: 'b', style: { fill: { type: 'texture', texture: 'granite' } } },
        ]),
      ),
    );
    expect(svg).toMatch(/<pattern id="[^"]+" patternUnits="userSpaceOnUse" x="[\d.]+" y="[\d.]+" width="16" height="4">/);
    expect(svg).toContain('preserveAspectRatio="none"');
    expect(svg).toContain('transform="matrix(-1,0,0,1,24,0)"');
    expect(svg).toContain(`xlink:href="${PNG}"`);
    expect(svg).toContain('width="32" height="32"');
  });

  it('draws compound lines as plain strokes and perspective silhouettes sharp (no filters in PDF)', () => {
    const svg = pdfSafeSvg(scene(spec([{ key: 'a', style: { stroke: { width: 3, color: '#000000', compound: 'triple' }, shadow: shadowPreset('perspectiveBelow') } }])));
    expect(svg).not.toContain('compound');
    expect(svg).not.toContain('<filter');
    expect(svg).toMatch(/id="[^"]+-persp"[^>]*fill="#000000" fill-opacity="0.25"/);
  });
});

describe('PPTX native shapes', () => {
  it('falls back to a picture for pattern-based fills and notes shadows it cannot draw', () => {
    const pic = nativeSupport(scene(spec([{ key: 'a', style: { fill: { type: 'rectangular', stops: [{ offset: 0, color: '#ffffff' }, { offset: 1, color: '#000000' }] } } }])));
    expect(pic.ok).toBe(false);
    expect(pic.reasons.join()).toMatch(/pattern fill/);
    const inner = nativeSupport(scene(spec([{ key: 'a', style: { shadow: shadowPreset('innerTop') } }])));
    expect(inner.ok).toBe(true);
    expect(inner.notes.join()).toMatch(/shadow/);
  });

  it('exports compound lines natively as parallel lines', () => {
    const s = scene(spec([], { axes: { x: { line: { width: 6, compound: 'double', color: '#000000' } } } }));
    expect(nativeSupport(s).ok).toBe(true);
    const lines = sceneToNativeOps(s, { x: 0, y: 0, w: 10, h: 6 }).filter((o) => o.op === 'line' && o.name.includes('axis-x-line-cmpd'));
    expect(lines).toHaveLength(2);
  });
});
