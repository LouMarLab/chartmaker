/**
 * Browser code paths in headless Chromium: Canvas PNG export (with FontFace-loaded Inter), vector PDF with
 * svg2pdf, and image-mode PPTX with real rasterised charts. Outputs are verified in Node.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { verifyPdf, verifyPng, verifyPptx, verifySvg, verifyXlsx } from '../src/verify/index.js';
import { b64, loadPlaywright, openHarness } from './helpers/browser.js';
import type { BrowserHarness } from './helpers/browser.js';
import { decodePng } from './helpers/png-decode.js';

const pw = loadPlaywright();
const skip = typeof pw === 'string';
if (skip) console.warn(`[export] browser tests skipped: ${pw}`);

describe.skipIf(skip)('in Chromium', () => {
  let h: BrowserHarness;
  beforeAll(async () => {
    h = await openHarness();
  }, 120_000);
  afterAll(async () => {
    await h?.close();
  });

  it('exports PNG at 1×, 2× and 3× with transparent, theme and custom backgrounds', async () => {
    const out = await h.run<{ scale: number; bg: string; png: string; fontsOk: boolean }[]>(`
      const scene = CM.fixtures.shadedGapScene(400, 240);
      const res = [];
      for (const [scale, bg] of [[1, 'transparent'], [2, 'theme'], [3, '#102030']]) {
        const blob = await CM.exportPng(scene, { scale, background: bg, meta: CM.fixtures.META });
        if (blob.type !== 'image/png') throw new Error('bad type ' + blob.type);
        res.push({ scale, bg, png: CM.toBase64(new Uint8Array(await blob.arrayBuffer())), fontsOk: document.fonts.check('600 12px Inter') });
      }
      return res;
    `);
    for (const r of out) {
      const bytes = b64(r.png);
      const info = await verifyPng(bytes);
      expect(info.width).toBe(400 * r.scale);
      expect(info.height).toBe(240 * r.scale);
      expect(info.text).toMatchObject({ Dataset: 'Synthetic PvA (fixture)', DataDate: '2026-11-15', AppVersion: '0.1.0-test', Filters: 'Team in 610, 618; Week ≥ 2026-W40' });
      expect(info.pixelsPerMetre).toBe(Math.round((96 * r.scale) / 0.0254));
      expect(r.fontsOk).toBe(true);
      const img = decodePng(bytes);
      const corner = img.pixel(1, 1);
      if (r.bg === 'transparent') expect(corner[3]).toBe(0);
      else if (r.bg === 'theme') expect(corner).toEqual([255, 255, 255, 255]);
      else expect(corner).toEqual([0x10, 0x20, 0x30, 255]);
      // Something was drawn: count non-background pixels.
      let ink = 0;
      for (let y = 0; y < img.height; y += 2) for (let x = 0; x < img.width; x += 2) if (img.pixel(x, y).join() !== corner.join()) ink++;
      expect(ink).toBeGreaterThan(500);
    }
  }, 120_000);

  it('exports PNG inside a Web Worker (OffscreenCanvas, self.fonts)', async () => {
    const r = await h.run<{ png?: string; fonts?: boolean; hasDocument?: boolean; error?: string }>(`
      const w = new Worker('/worker.js', { type: 'module' });
      const out = await new Promise((resolve) => { w.onmessage = (e) => resolve(e.data); w.onerror = (e) => resolve({ error: e.message }); w.postMessage({ scale: 2 }); });
      w.terminate();
      return out;
    `);
    expect(r.error).toBeUndefined();
    expect(r.hasDocument).toBe(false);
    expect(r.fonts).toBe(true);
    const info = await verifyPng(b64(r.png as string));
    expect([info.width, info.height]).toEqual([640, 400]);
    expect(info.text.Dataset).toBe('Synthetic PvA (fixture)');
  }, 60_000);

  it('exports XLSX and SVG in the browser too', async () => {
    const r = await h.run<{ xlsx: string; svg: string }>(`
      const xlsx = await CM.exportXlsx({ data: { columns: ['team', 'hours'], rows: [['610', 12.5], ['618', 7]] }, meta: CM.fixtures.META });
      const svg = await CM.exportSvg(CM.fixtures.columnScene(), { meta: CM.fixtures.META, text: 'outline' });
      return { xlsx: CM.toBase64(xlsx), svg };
    `);
    const x = await verifyXlsx(b64(r.xlsx));
    expect(x.sheets.map((s) => s.name)).toEqual(['Data', 'Export info']);
    expect(x.sheets[0]?.rowCount).toBe(3);
    expect(x.customProps.Dataset).toBe('Synthetic PvA (fixture)');
    expect(verifySvg(r.svg).textElements).toBe(0);
  }, 60_000);

  it('draws pattern fills and text in PNG', async () => {
    const png = b64(await h.run<string>(`
      const blob = await CM.exportPng(CM.fixtures.fancyScene(), { scale: 1 });
      return CM.toBase64(new Uint8Array(await blob.arrayBuffer()));
    `));
    const img = decodePng(png);
    expect(img.width).toBe(480);
    // Orange pattern stripes (#c2410c) appear somewhere in the first bar.
    let orange = 0;
    for (let y = 0; y < img.height; y++) for (let x = 0; x < img.width; x++) {
      const [r, g, b] = img.pixel(x, y);
      if (r > 170 && g < 110 && b < 60) orange++;
    }
    expect(orange).toBeGreaterThan(20);
  }, 60_000);

  it('exports a vector multi-page PDF with charts via svg2pdf', async () => {
    const pdf = b64(await h.run<string>(`
      const bytes = await CM.exportPdf(CM.fixtures.chartReport(), CM.fixtures.META);
      return CM.toBase64(bytes);
    `));
    const s = await verifyPdf(pdf);
    expect(s.pageCount).toBe(2);
    expect(s.pages[0]).toMatchObject({ width: 841.89, height: 595.28 });
    // Chart text is real (vector, selectable) text.
    expect(s.pages[0]?.text).toContain('Planned vs Actual');
    expect(s.pages[0]?.text).toContain('Shaded gap');
    expect(s.pages[0]?.text).toMatch(/W4\d/);
    expect(s.pages[1]?.text).toContain('Hours by team');
    expect(s.text).toContain('page 2 of 2');
    expect(s.info.Title).toBe('Chart report');
    // No raster images: charts are vector.
    const raw = Buffer.from(pdf).toString('latin1');
    expect(raw).not.toMatch(/\/Subtype\s*\/Image/);
    expect(raw).toMatch(/\/FontFile2/);
  }, 120_000);

  it('rejects chart PDFs without a DOM but exports the rest', async () => {
    const err = await h.run<string>(`
      try { await CM.exportPdf(CM.fixtures.chartReport(), CM.fixtures.META, { svgElementFactory: () => { throw new Error('no dom'); } }); return 'ok'; }
      catch (e) { return String(e.message); }
    `);
    expect(err).toBe('no dom');
  }, 60_000);

  it('exports PPTX with high-resolution chart images and native fallbacks', async () => {
    const out = await h.run<{ bytes: string; slides: { imageCharts: number; nativeCharts: number; fallbacks: string[] }[] }>(`
      const r = await CM.exportPptx({
        meta: CM.fixtures.META,
        mode: 'native',
        imageScale: 2,
        slides: [
          { title: 'Shaded gap', notes: 'Weekly planned vs actual', scene: CM.fixtures.shadedGapScene() },
          { title: 'Gradient bars', scene: CM.fixtures.fancyScene() },
        ],
      });
      return { bytes: CM.toBase64(r.bytes), slides: r.slides };
    `);
    const s = await verifyPptx(b64(out.bytes));
    expect(s.slideCount).toBe(2);
    expect(out.slides[0]?.nativeCharts).toBe(1);
    expect(out.slides[1]?.imageCharts).toBe(1);
    expect(out.slides[1]?.fallbacks[0]).toMatch(/gradient/);
    expect(s.pictureCounts[1]).toBe(1);
    expect(s.notes[1]).toMatch(/image instead of native shapes/);
  }, 120_000);
});
