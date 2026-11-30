import { describe, expect, it } from 'vitest';
import type { PageSize, PageOrientation } from '@chartmaker/contracts';
import { exportPdf, pdfSafeSvg } from '../src/index.js';
import { verifyPdf, parseXml, findAll } from '../src/verify/index.js';
import { DEFAULT_FOOTER, PAGE_SIZES_PT, gridBox, mmToPt, pageGeometry, pageSizePt, reportItemBox } from '../src/report/page.js';
import { substituteFields } from '../src/meta.js';
import { META, chartReport, fancyScene, reportLayout, shadedGapScene, textReport } from './fixtures.js';

describe('report page geometry', () => {
  it('knows the page sizes in points', () => {
    expect(pageSizePt('Letter', 'portrait')).toEqual({ width: 612, height: 792 });
    expect(pageSizePt('A4', 'landscape')).toEqual({ width: 841.89, height: 595.28 });
    expect(pageSizePt('Tabloid', 'portrait')).toEqual({ width: 792, height: 1224 });
    expect(PAGE_SIZES_PT.A3).toEqual({ width: 841.89, height: 1190.55 });
    expect(mmToPt(25.4)).toBeCloseTo(72);
  });

  it('lays out margins, header/footer bands and grid cells', () => {
    const layout = reportLayout();
    const g = pageGeometry(layout, 0);
    expect(g.width).toBe(841.89);
    expect(g.content.x).toBeCloseTo(mmToPt(12));
    expect(g.header.height).toBeCloseTo(mmToPt(8));
    expect(g.footer.height).toBeCloseTo(mmToPt(8));
    expect(g.grid.y).toBeCloseTo(g.header.y + g.header.height);
    expect(g.grid.y + g.grid.height).toBeCloseTo(g.footer.y);
    const full = gridBox(g, { x: 0, y: 0, w: 12, h: 8 });
    expect(full.width).toBeCloseTo(g.grid.width);
    expect(full.height).toBeCloseTo(g.grid.height);
    const cell = reportItemBox(layout, 0, { x: 6, y: 1, w: 6, h: 1 });
    expect(cell.x + cell.width).toBeCloseTo(g.grid.x + g.grid.width);
    expect(cell.x).toBeCloseTo(g.grid.x + 6 * (g.columnWidth + g.gutter));
    // Page-level orientation override.
    expect(pageGeometry({ ...layout, pages: [{ id: 'a', items: [], orientation: 'portrait' }] }, 0).width).toBe(595.28);
    // No header on page 1 when showOnFirstPage is false; default footer when none is given.
    const g2 = pageGeometry({ ...layout, header: { ...layout.header, showOnFirstPage: false }, footer: undefined }, 0);
    expect(g2.header.height).toBe(0);
    expect(g2.footer.height).toBeCloseTo(mmToPt(DEFAULT_FOOTER.heightMm ?? 8));
  });

  it('substitutes header/footer fields', () => {
    expect(substituteFields('{datasetName} {dataDate} {reportWeek} {filters} {appVersion} {page}/{pages} {other}', META, { page: 2, pages: 5 })).toBe(
      'Synthetic PvA (fixture) 2026-11-15 2026-W47 Team in 610, 618; Week ≥ 2026-W40 0.1.0-test 2/5 {other}',
    );
    expect(substituteFields('{page}', META)).toBe('{page}');
  });
});

describe('PDF-safe SVG', () => {
  it('avoids the svg2pdf limitations', () => {
    const svg = pdfSafeSvg(fancyScene());
    const root = parseXml(svg);
    expect(svg).not.toMatch(/stop-opacity|dominant-baseline|letter-spacing|<style|filter=|rgba\(/);
    // Translucent stop pre-blended against white: 20 % of #2a6fdb over #fff.
    const stops = findAll(root, 'stop').map((s) => s.attrs['stop-color']);
    expect(stops).toContain('#d4e2f8');
    // Group opacity pushed down to the leaf: 0.5 group × 0.5 rgba alpha.
    const ghost = findAll(root, 'rect').find((r) => r.attrs.id === 'ghost-r');
    expect(ghost?.attrs['fill-opacity']).toBe('0.25');
    expect(findAll(root, 'g').every((g) => g.attrs.opacity === undefined)).toBe(true);
    // Fonts reference the embedded family with snapped weights.
    const texts = findAll(root, 'text');
    expect(texts.every((t) => t.attrs['font-family'] === 'Inter')).toBe(true);
    expect(texts.every((t) => !t.attrs['font-weight'] || ['500', '600', '700'].includes(t.attrs['font-weight']))).toBe(true);
    expect(texts.some((t) => t.attrs['font-style'] === 'italic')).toBe(true);
  });

  it('keeps the screen geometry', () => {
    const scene = shadedGapScene();
    const svg = pdfSafeSvg(scene);
    expect(parseXml(svg).attrs.viewBox).toBe('0 0 640 360');
    const root = parseXml(svg);
    expect(findAll(root, 'path').length + findAll(root, 'polyline').length + findAll(root, 'polygon').length).toBeGreaterThan(3);
  });
});

describe('exportPdf (Node, no charts)', () => {
  it('writes a multi-page vector PDF with fonts, header/footer fields and metadata', async () => {
    const bytes = await exportPdf(textReport(), META);
    const s = await verifyPdf(bytes);
    expect(s.pageCount).toBe(2);
    expect(s.pages[0]).toMatchObject({ width: 841.89, height: 595.28 });
    expect(s.pages[1]).toMatchObject({ width: 595.28, height: 841.89 }); // page orientation override
    const p1 = s.pages[0]?.text ?? '';
    expect(p1).toContain('Planned vs Actual — week 2026-W47');
    expect(p1).toContain('12,345.6');
    expect(p1).toContain('Hours by team');
    expect(p1).toMatch(/more rows/);
    expect(p1).toContain('Report week 2026-W47');
    expect(p1).toContain('Synthetic PvA (fixture) · data date 2026-11-15');
    expect(p1).toContain('Filters: Team in 610, 618; Week ≥ 2026-W40');
    expect(p1).toContain('Chartmaker 0.1.0-test · page 1 of 2');
    expect(s.pages[1]?.text).toContain('Second page Ωμέγα');
    expect(s.pages[1]?.text).toContain('page 2 of 2');
    expect(s.info.Title).toBe('Weekly hours report');
    expect(s.info.Subject).toContain('Synthetic PvA (fixture)');
    expect(s.info.Keywords).toContain('dataDate=2026-11-15');
    expect(s.info.Keywords).toContain('filters=Team in 610, 618; Week ≥ 2026-W40');
    expect(s.info.Creator).toBe('Chartmaker 0.1.0-test');
    expect(s.xmp).toContain('urn:chartmaker:export:1');
    expect(s.xmp).toContain('<cm:appVersion>0.1.0-test</cm:appVersion>');
    const raw = Buffer.from(bytes).toString('latin1');
    expect(raw).toMatch(/\/FontFile2/);
    expect(raw).toMatch(/Inter/);
  });

  it.each<[PageSize, PageOrientation, number, number]>([
    ['Letter', 'portrait', 612, 792],
    ['A4', 'portrait', 595.28, 841.89],
    ['A3', 'landscape', 1190.55, 841.89],
    ['Tabloid', 'portrait', 792, 1224],
    ['Tabloid', 'landscape', 1224, 792],
  ])('page size %s %s', async (size, orientation, w, h) => {
    const layout = reportLayout({ page: { size, orientation, marginsMm: { top: 10, right: 10, bottom: 10, left: 10 } }, pages: [{ id: 'p', items: [] }] });
    const s = await verifyPdf(await exportPdf({ layout, pages: [{ items: [{ kind: 'text', cell: { x: 0, y: 0, w: 12, h: 1 }, text: `${size} page` }] }] }, META));
    expect(s.pageCount).toBe(1);
    expect(s.pages[0]?.width).toBeCloseTo(w, 1);
    expect(s.pages[0]?.height).toBeCloseTo(h, 1);
    expect(s.text).toContain(`${size} page`);
  });

  it('uses the default provenance footer when the layout has none', async () => {
    const layout = reportLayout({ footer: undefined, header: undefined });
    const s = await verifyPdf(await exportPdf({ layout, pages: [{ items: [] }] }, META));
    expect(s.text).toContain('Synthetic PvA (fixture) · Data date 2026-11-15');
    expect(s.text).toContain('Filters: Team in 610, 618; Week ≥ 2026-W40');
    expect(s.text).toContain('Chartmaker 0.1.0-test · Page 1 of 1');
  });

  it('explains that charts need a DOM', async () => {
    await expect(exportPdf(chartReport(), META)).rejects.toThrow(/needs a DOM/);
  });
});
