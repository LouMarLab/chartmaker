import { readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { create } from 'fontkit';
import { measureText } from '@chartmaker/chart-engine';
import { FONT_ASSETS, loadFontAsset, setFontAssetLoader, snapWeight, ttfAssetFor } from '../src/fonts/assets.js';
import { outlineLine } from '../src/fonts/outline.js';

const require = createRequire(import.meta.url);

describe('bundled fonts', () => {
  it('are byte-identical to the pinned npm packages (provenance)', async () => {
    for (const name of FONT_ASSETS) {
      const src = name.endsWith('.ttf')
        ? require.resolve(`@expo-google-fonts/inter/${name.replace(/^Inter_|\.ttf$/g, '')}/${name}`)
        : require.resolve(`@fontsource-variable/inter/files/${name}`);
      expect(Buffer.compare(Buffer.from(await loadFontAsset(name)), await readFile(src)), name).toBe(0);
    }
  });

  it('are Inter 4.001 with advances equal to the chart engine metrics', async () => {
    const font = create(await loadFontAsset('Inter_400Regular.ttf'));
    expect(font.familyName).toBe('Inter');
    expect(font.version).toMatch(/^Version 4\.001/);
    const size = 13;
    const text = 'Planned vs Actual W53';
    const adv = font.glyphsForString(text).reduce((s, g) => s + g.advanceWidth, 0) * (size / font.unitsPerEm);
    expect(adv).toBeCloseTo(142.124, 3); // research E §7 reference width
    expect(adv).toBeCloseTo(measureText(text, { family: 'Inter', size, weight: 400, style: 'normal' }), 6);
    const bold = create(await loadFontAsset('Inter_700Bold.ttf'));
    const b = bold.glyphsForString(text).reduce((s, g) => s + g.advanceWidth, 0) * (size / bold.unitsPerEm);
    expect(b).toBeCloseTo(measureText(text, { family: 'Inter', size, weight: 700, style: 'normal' }), 6);
  });

  it('maps weights to static instances', () => {
    expect([300, 400, 500, 550, 600, 800].map((w) => snapWeight(w, false))).toEqual([400, 400, 500, 600, 600, 700]);
    expect(ttfAssetFor(650, true)).toBe('Inter_700Bold_Italic.ttf');
    expect(ttfAssetFor(500, false)).toBe('Inter_500Medium.ttf');
  });

  it('outlines glyphs at the measured positions', async () => {
    const font = create(await loadFontAsset('Inter_400Regular.ttf'));
    const t = { font: { family: 'Inter', size: 10, weight: 400, style: 'normal' as const }, anchor: 'end' as const };
    const d = outlineLine(font, t, 'Hi', 100, 50);
    const xs = [...d.matchAll(/[ML](-?[\d.]+) (-?[\d.]+)/g)].map((m) => Number(m[1]));
    const w = measureText('Hi', t.font);
    expect(Math.min(...xs)).toBeGreaterThanOrEqual(100 - w - 0.01);
    expect(Math.max(...xs)).toBeLessThanOrEqual(100.01);
    // Tabular digits sit in their tabular cell.
    const tab = outlineLine(font, { ...t, font: { ...t.font, tabularNumbers: true }, anchor: 'start' }, '1', 0, 0);
    expect(tab).not.toBe(outlineLine(font, { ...t, anchor: 'start' }, '1', 0, 0));
  });

  it('accepts a custom loader', async () => {
    setFontAssetLoader(async () => new Uint8Array([1, 2, 3]));
    expect(await loadFontAsset('Inter_400Regular.ttf')).toEqual(new Uint8Array([1, 2, 3]));
    setFontAssetLoader(async () => {
      throw new Error('offline');
    });
    await expect(loadFontAsset('Inter_500Medium.ttf')).rejects.toThrow('offline');
    setFontAssetLoader(null);
    expect((await loadFontAsset('Inter_500Medium.ttf')).length).toBeGreaterThan(300_000);
  });
});

describe('bundle', () => {
  it('keeps the heavy libraries out of the entry chunk (lazy per format)', async () => {
    const esbuild = await import('esbuild');
    const out = await esbuild.build({
      entryPoints: [fileURLToPath(new URL('../src/index.ts', import.meta.url))],
      bundle: true,
      splitting: true,
      format: 'esm',
      platform: 'browser',
      minify: true,
      write: false,
      outdir: '/virtual',
      logLevel: 'silent',
      metafile: true,
      external: ['@chartmaker/*', 'html2canvas', 'dompurify', 'canvg', 'node:*'],
      loader: { '.ttf': 'file', '.woff2': 'file' },
    });
    const entry = Object.entries(out.metafile.outputs).find(([, o]) => o.entryPoint?.endsWith('src/index.ts'));
    expect(entry).toBeDefined();
    const [, o] = entry as [string, (typeof out.metafile.outputs)[string]];
    const inputs = Object.keys(o.inputs).join('\n');
    expect(inputs).not.toMatch(/node_modules\/(\.pnpm\/)?(jspdf|svg2pdf|pptxgenjs|exceljs|fontkit|jszip|pdfjs-dist)/);
    expect(o.bytes).toBeLessThan(40_000);
    // Every format lives in its own lazily imported chunk.
    expect(Object.keys(out.metafile.outputs).length).toBeGreaterThan(5);
  }, 60_000);
});
