import { describe, expect, it } from 'vitest';
import type { Scene } from '@chartmaker/contracts';
import { exportPptx, nativeSupport, sceneToNativeOps } from '../src/index.js';
import { apply, multiply } from '../src/pptx/native.js';
import { verifyPptx } from '../src/verify/index.js';
import { META, columnScene, fancyScene, shadedGapScene, textReport } from './fixtures.js';

/** A 1×1 PNG, standing in for the browser rasteriser in Node. */
function onePixelPng(): Uint8Array {
  const b64 = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';
  return new Uint8Array(Buffer.from(b64, 'base64'));
}
const rasterized: { scene: string; scale: number }[] = [];
const fakeRaster = async (scene: Scene, scale: number): Promise<Uint8Array> => {
  rasterized.push({ scene: scene.meta.specId, scale });
  return onePixelPng();
};

describe('native shapes', () => {
  it('composes affine matrices', () => {
    const m = multiply([1, 0, 0, 1, 10, 20], [2, 0, 0, 2, 0, 0]);
    expect(apply(m, 1, 1)).toEqual([12, 22]);
  });

  it('maps a chart scene to rects, lines, text and custGeom paths in the target box', () => {
    const scene = shadedGapScene();
    expect(nativeSupport(scene)).toEqual({ ok: true, reasons: [], notes: [] });
    const box = { x: 0.5, y: 1, w: 12.333, h: 5.9 };
    const ops = sceneToNativeOps(scene, box);
    const kinds = new Set(ops.map((o) => o.op));
    expect(kinds).toEqual(new Set(['rect', 'line', 'text', 'custGeom']));
    for (const o of ops) {
      expect(o.x).toBeGreaterThanOrEqual(box.x - 0.2);
      expect(o.y).toBeGreaterThanOrEqual(box.y - 0.2);
      expect(o.x + o.w).toBeLessThanOrEqual(box.x + box.w + 0.3);
      expect(o.y + o.h).toBeLessThanOrEqual(box.y + box.h + 0.2);
    }
    const band = ops.find((o) => o.op === 'custGeom' && o.fill);
    expect(band && band.op === 'custGeom' && band.points.some((p) => 'close' in p)).toBe(true);
    const title = ops.find((o) => o.op === 'text' && o.text.startsWith('Planned vs Actual'));
    expect(title).toMatchObject({ op: 'text', bold: true, align: 'left' });
    // 13 px title at k = 12.333 / 640 in/px → 13 × k × 72 pt
    expect(title && title.op === 'text' ? title.fontSize : 0).toBeGreaterThan(10);
    const rotated = ops.find((o) => o.op === 'text' && o.rotate !== 0);
    expect(rotated).toBeDefined();
  });

  it('reports what forces an image fallback', () => {
    const s = nativeSupport(fancyScene());
    expect(s.ok).toBe(false);
    expect(s.reasons.join()).toMatch(/gradient fill/);
    expect(s.reasons.join()).toMatch(/pattern fill/);
  });
});

describe('exportPptx (Node)', () => {
  it('writes image slides with titles, notes, footer and custom properties', async () => {
    rasterized.length = 0;
    const res = await exportPptx({
      meta: META,
      rasterize: fakeRaster,
      slides: [
        { title: 'Planned vs Actual', notes: 'Shaded gap: green = below plan', scene: shadedGapScene() },
        { title: 'Prepared image', image: { data: onePixelPng(), width: 4, height: 3 } },
      ],
    });
    expect(rasterized).toEqual([{ scene: 'pva', scale: 3 }]);
    const s = await verifyPptx(res.bytes);
    expect(s.slideCount).toBe(2);
    expect(s.slideSize.width).toBeCloseTo(13.333, 2);
    expect(s.pictureCounts).toEqual([1, 1]);
    expect(s.custGeomCounts).toEqual([0, 0]);
    expect(s.slideTexts[0]).toContain('Planned vs Actual');
    expect(s.slideTexts[0]).toContain('Dataset: Synthetic PvA (fixture)');
    expect(s.notes[0]).toContain('Shaded gap: green = below plan');
    expect(s.notes[0]).toContain('Data date: 2026-11-15');
    expect(s.core.title).toBe('Planned vs Actual');
    expect(s.core.creator).toBe('Chartmaker');
    expect(s.customProps).toMatchObject({ Dataset: 'Synthetic PvA (fixture)', DataDate: '2026-11-15', Filters: 'Team in 610, 618; Week ≥ 2026-W40', AppVersion: '0.1.0-test', ExportMode: 'image' });
    expect(res.slides.map((r) => r.content)).toEqual(['chart', 'image']);
  });

  it('writes editable native shapes and falls back to images for gradients/patterns', async () => {
    rasterized.length = 0;
    const res = await exportPptx({
      meta: META,
      mode: 'native',
      rasterize: fakeRaster,
      slides: [
        { title: 'Shaded gap', scene: shadedGapScene() },
        { title: 'Columns', scene: columnScene() },
        { title: 'Gradient bars', scene: fancyScene() },
      ],
    });
    const s = await verifyPptx(res.bytes);
    expect(s.slideCount).toBe(3);
    expect(s.custGeomCounts[0]).toBeGreaterThan(2); // lines + band polygons
    expect(s.custGeomCounts[1]).toBeGreaterThan(0); // rounded bars are paths
    expect(s.pictureCounts).toEqual([0, 0, 1]);
    expect(s.slideTexts[0]).toContain('W44');
    expect(res.slides[2]).toMatchObject({ nativeCharts: 0, imageCharts: 1 });
    expect(res.slides[2]?.fallbacks[0]).toMatch(/chart cols: image instead of native shapes – \d+ gradient fill\(s\), 1 pattern fill\(s\)/);
    expect(s.notes[2]).toContain('Export note: chart cols: image instead of native shapes');
    expect(rasterized).toEqual([{ scene: 'cols', scale: 3 }]);
    expect(s.customProps.ExportMode).toBe('native');
  });

  it('writes one report page per slide at the page size', async () => {
    const report = textReport();
    const res = await exportPptx({
      meta: META,
      rasterize: fakeRaster,
      slides: report.pages.map((_, i) => ({ reportPage: { report, pageIndex: i }, notes: `Page ${i + 1}` })),
    });
    const s = await verifyPptx(res.bytes);
    expect(s.slideCount).toBe(2);
    expect(s.slideSize.width).toBeCloseTo(841.89 / 72, 2); // A4 landscape
    expect(s.slideTexts[0]).toContain('Planned vs Actual — week 2026-W47');
    expect(s.slideTexts[0]).toContain('12,345.6');
    expect(s.slideTexts[0]).toContain('Chartmaker 0.1.0-test · page 1 of 2');
    expect(s.slideTexts[0]).toMatch(/more rows/);
    expect(s.slideTexts[1]).toContain('Second page');
    expect(s.notes).toEqual([expect.stringContaining('Page 1'), expect.stringContaining('Page 2')]);
    expect(res.slides.every((r) => r.content === 'reportPage')).toBe(true);
  });
});
