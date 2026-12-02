/**
 * Export smoke tests of the true 3-D charts (ADR-0006): they are ordinary scene graphs (solid-filled paths, lines and
 * text), so SVG, native PowerPoint shapes, PNG and vector PDF all work unchanged.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { Scene, SceneNode } from '@chartmaker/contracts';
import { exportSvg, nativeSupport, sceneToNativeOps } from '../src/index.js';
import { verifyPdf, verifyPng, verifySvg } from '../src/verify/index.js';
import { b64, loadPlaywright, openHarness } from './helpers/browser.js';
import type { BrowserHarness } from './helpers/browser.js';
import { decodePng } from './helpers/png-decode.js';
import { META, column3dScene, pie3dScene } from './fixtures.js';

function leaves(n: SceneNode): SceneNode[] {
  return n.kind === 'group' ? n.children.flatMap(leaves) : [n];
}
const faces = (s: Scene): SceneNode[] => leaves(s.root).filter((m) => m.kind === 'path' && m.role === 'series-mark');

describe('3-D charts – SVG and native PowerPoint (Node)', () => {
  it.each([
    ['column3d', column3dScene],
    ['pie3d', pie3dScene],
  ] as const)('%s exports to a well-formed, deterministic SVG with every face', async (_, make) => {
    const scene = make();
    const svg = await exportSvg(scene, { meta: META });
    expect(await exportSvg(make(), { meta: META })).toBe(svg);
    const s = verifySvg(svg);
    expect([s.width, s.height]).toEqual([480, 300]);
    expect(s.pathElements).toBeGreaterThanOrEqual(faces(scene).length);
    expect(s.title).toContain('Hours by');
    expect(svg).not.toMatch(/NaN|Infinity/);
  });

  it.each([
    ['column3d', column3dScene],
    ['pie3d', pie3dScene],
  ] as const)('%s maps to native PowerPoint shapes (no image fallback needed)', (_, make) => {
    const scene = make();
    expect(nativeSupport(scene).ok).toBe(true);
    const ops = sceneToNativeOps(scene, { x: 0.5, y: 1, w: 8, h: 5 });
    expect(ops.filter((o) => o.op === 'custGeom').length).toBeGreaterThanOrEqual(faces(scene).length);
    expect(ops.some((o) => o.op === 'text')).toBe(true);
  });
});

const pw = loadPlaywright();
const skip = typeof pw === 'string';
if (skip) console.warn(`[export] 3-D browser tests skipped: ${pw}`);

describe.skipIf(skip)('3-D charts – PNG and PDF (Chromium)', () => {
  let h: BrowserHarness;
  beforeAll(async () => {
    h = await openHarness();
  }, 120_000);
  afterAll(async () => {
    await h?.close();
  });

  it('exports PNG at 2× with the shaded faces drawn', async () => {
    const png = b64(
      await h.run<string>(`
        const blob = await CM.exportPng(CM.fixtures.column3dScene(), { scale: 2, background: 'theme', meta: CM.fixtures.META });
        return CM.toBase64(new Uint8Array(await blob.arrayBuffer()));
      `),
    );
    const info = await verifyPng(png);
    expect([info.width, info.height]).toEqual([960, 600]);
    expect(info.text.Dataset).toBe('Synthetic PvA (fixture)');
    const img = decodePng(png);
    // Several distinct shades of the first series colour (front, lit and dark sides of the cylinders).
    const colours = new Set<string>();
    for (let y = 0; y < img.height; y += 3) for (let x = 0; x < img.width; x += 3) colours.add(img.pixel(x, y).slice(0, 3).join());
    expect(colours.size).toBeGreaterThan(50);
  }, 60_000);

  it('exports a vector PDF page with the 3-D charts', async () => {
    const pdf = b64(await h.run<string>(`return CM.toBase64(await CM.exportPdf(CM.fixtures.threeDReport(), CM.fixtures.META));`));
    const s = await verifyPdf(pdf);
    expect(s.pageCount).toBe(1);
    expect(s.pages[0]?.text).toContain('Hours by quarter and team');
    expect(s.pages[0]?.text).toContain('630');
    expect(Buffer.from(pdf).toString('latin1')).not.toMatch(/\/Subtype\s*\/Image/);
  }, 120_000);
});
