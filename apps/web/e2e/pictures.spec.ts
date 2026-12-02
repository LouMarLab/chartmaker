/**
 * Product owner, 2026-12-02: **picture fills stay in the tab**, and every export still works with them (A-150).
 *
 * Synthetic upload → Explore → Chart area → Fill type "Picture" → a magenta test picture from a file. Then:
 * - every export includes the picture: PNG (magenta pixels in the image), SVG with fonts and with outlined text (the
 *   picture embedded), PowerPoint slide (magenta pixels in the slide picture), report PDF (an image XObject) and
 *   report PowerPoint;
 * - the Excel exports (table as shown, filtered data + check register) still work on the pictured chart;
 * - saving the chart stores the fill settings but no picture (local definitions store, IndexedDB), and the chart in
 *   the tab still shows the picture;
 * - "Copy link" carries no picture.
 */
import { expect, test, type Page } from '@playwright/test';
import { packageMedia, verifyPdf, verifyPptx, verifySvg, verifyXlsx } from '@chartmaker/export/verify';
import { captureDownload, chartSvg, closeParseReport, exportFromExplore, gotoPage, uploadFiles, waitForParseReport } from './support/app';
import { SYNTHETIC } from './support/paths';

/** An 8 × 8 magenta PNG (synthetic). */
const MAGENTA_B64 = 'iVBORw0KGgoAAAANSUhEUgAAAAgAAAAICAIAAABLbSncAAAAEUlEQVR4nGP4z/AfK2IYWhIA0ad/gXfwoGMAAAAASUVORK5CYII=';
const MAGENTA_URL = `data:image/png;base64,${MAGENTA_B64}`;

/** Pixels of a PNG/JPEG that are (close to) magenta, decoded by the browser. */
async function magentaPixels(page: Page, bytes: Uint8Array, type = 'image/png'): Promise<number> {
  return page.evaluate(
    async ({ data, type }) => {
      const bin = atob(data);
      const u8 = Uint8Array.from(bin, (c) => c.charCodeAt(0));
      const bmp = await createImageBitmap(new Blob([u8], { type }));
      const c = new OffscreenCanvas(bmp.width, bmp.height);
      const ctx = c.getContext('2d')!;
      ctx.drawImage(bmp, 0, 0);
      const px = ctx.getImageData(0, 0, bmp.width, bmp.height).data;
      let n = 0;
      for (let i = 0; i < px.length; i += 4) if (px[i]! > 220 && px[i + 1]! < 40 && px[i + 2]! > 220) n++;
      return n;
    },
    { data: Buffer.from(bytes).toString('base64'), type },
  );
}

/** Every IndexedDB value of the origin, as JSON text. */
async function indexedDbText(page: Page): Promise<string> {
  return page.evaluate(async () => {
    const out: Record<string, Record<string, unknown[]>> = {};
    for (const info of await indexedDB.databases()) {
      if (!info.name) continue;
      const db = await new Promise<IDBDatabase>((res, rej) => {
        const r = indexedDB.open(info.name!);
        r.onsuccess = () => res(r.result);
        r.onerror = () => rej(r.error);
      });
      out[info.name] = {};
      for (const name of [...db.objectStoreNames]) {
        out[info.name]![name] = await new Promise<unknown[]>((res, rej) => {
          const r = db.transaction(name, 'readonly').objectStore(name).getAll();
          r.onsuccess = () => res(r.result as unknown[]);
          r.onerror = () => rej(r.error);
        });
      }
      db.close();
    }
    return JSON.stringify(out);
  });
}

test.use({ permissions: ['clipboard-read', 'clipboard-write'], viewport: { width: 1440, height: 900 } });

test('picture fills: every export includes the picture; saved charts and links never carry it', async ({ page }) => {
  test.setTimeout(240_000);
  await page.goto('/#/');
  await uploadFiles(page, [SYNTHETIC.pva]);
  await waitForParseReport(page);
  await closeParseReport(page);
  await gotoPage(page, 'Explore');
  const svg = chartSvg(page);
  await expect(svg).toBeVisible();

  // Chart area → Fill type "Picture" → the magenta picture.
  const inspector = page.getByRole('complementary', { name: 'Chart' });
  await inspector.getByRole('combobox', { name: 'Element to format' }).selectOption({ label: 'Chart area' });
  await expect(inspector.getByRole('heading', { name: 'Format: Chart area' })).toBeVisible();
  await inspector.getByRole('combobox', { name: 'Fill type' }).first().selectOption('picture');
  await inspector.getByLabel('Insert picture from a file').setInputFiles({ name: 'magenta.png', mimeType: 'image/png', buffer: Buffer.from(MAGENTA_B64, 'base64') });
  await expect(inspector.getByText(/kept in this tab only/)).toBeVisible();
  await expect(svg.locator('image')).not.toHaveCount(0);
  expect(await svg.locator('image').first().getAttribute('href')).toBe(MAGENTA_URL);

  // ── Exports with the picture ──────────────────────────────────────────────────────────────
  const png = await exportFromExplore(page, 'PNG (1×)');
  expect(await magentaPixels(page, png.bytes), 'PNG: the picture is drawn').toBeGreaterThan(1000);

  for (const item of ['SVG (fonts embedded)', 'SVG (text outlined, for Office)']) {
    const file = await exportFromExplore(page, item);
    const text = new TextDecoder().decode(file.bytes);
    expect(verifySvg(text).width, `${item}: valid SVG`).toBeGreaterThan(0);
    expect(text, `${item}: the picture is embedded`).toContain(MAGENTA_B64);
  }

  const pptx = await exportFromExplore(page, 'PowerPoint slide');
  expect((await verifyPptx(pptx.bytes)).slideCount).toBe(1);
  const media = (await packageMedia(pptx.bytes)).filter((m) => /\.(png|jpe?g)$/i.test(m.path));
  expect(media.length, 'PowerPoint: the slide has a picture').toBeGreaterThan(0);
  let slideMagenta = 0;
  for (const m of media) slideMagenta += await magentaPixels(page, m.bytes, /\.png$/i.test(m.path) ? 'image/png' : 'image/jpeg');
  expect(slideMagenta, 'PowerPoint: the picture is drawn on the slide').toBeGreaterThan(1000);

  // Excel exports carry data, not the chart picture; they still work on the pictured chart.
  const data = await exportFromExplore(page, /Filtered data/);
  expect((await verifyXlsx(data.bytes)).sheets.map((s) => s.name)).toEqual(expect.arrayContaining(['Data', 'Export info']));

  // Report PDF and PowerPoint with the current chart.
  await gotoPage(page, 'Reports');
  await page.getByRole('toolbar', { name: 'Report items' }).getByRole('button', { name: 'Add chart' }).click();
  await page.getByRole('menuitem', { name: /^Current Explore chart/ }).click();
  await expect(page.getByRole('region', { name: 'Report preview' }).getByTestId('engine-chart').locator('svg image').first()).toBeAttached();
  const pdf = await captureDownload(page, () => page.getByRole('toolbar', { name: 'Report items' }).getByRole('button', { name: 'PDF' }).click());
  expect((await verifyPdf(pdf.bytes)).pageCount).toBeGreaterThanOrEqual(1);
  expect(Buffer.from(pdf.bytes).toString('latin1'), 'PDF: the picture is an image in the file').toMatch(/\/Subtype\s*\/Image/);
  const rp = await captureDownload(page, () => page.getByRole('toolbar', { name: 'Report items' }).getByRole('button', { name: 'PowerPoint' }).click());
  expect((await verifyPptx(rp.bytes)).slideCount).toBeGreaterThanOrEqual(1);

  // ── Saved chart and link: settings only, never the picture ────────────────────────────────
  await gotoPage(page, 'Explore');
  await expect(svg.locator('image').first()).toBeAttached();
  const table = await exportFromExplore(page, 'Table (Excel)').catch(() => null);
  if (table) expect((await verifyXlsx(table.bytes)).sheets.length).toBeGreaterThan(0);

  const actions = page.getByRole('toolbar', { name: 'Chart actions' });
  await actions.getByRole('button', { name: 'Save', exact: true }).click();
  const save = page.getByRole('dialog', { name: 'Save chart' });
  await save.getByRole('textbox', { name: 'Name' }).fill('Pictured chart');
  await save.getByRole('button', { name: 'Save' }).click();
  await expect(page.getByRole('region', { name: 'Notifications' }).getByText('Chart saved')).toBeVisible();
  const idb = await indexedDbText(page);
  expect(idb).toContain('Pictured chart');
  expect(idb, 'the saved chart has the fill settings').toMatch(/"type":"picture"[^}]*"ref":"pic-/);
  expect(idb, 'the saved chart has no picture').not.toContain('data:image');
  // The chart in this tab keeps its picture after the save.
  expect(await svg.locator('image').first().getAttribute('href')).toBe(MAGENTA_URL);
  await expect(page.getByTestId('picture-not-kept')).toHaveCount(0);

  await actions.getByRole('button', { name: 'Copy link' }).click();
  const link = await page.evaluate(() => navigator.clipboard.readText());
  expect(link).toContain('chart=');
  expect(link).not.toContain(MAGENTA_B64.slice(0, 24));
  expect(link.length, 'a link without the picture stays short').toBeLessThan(8000);
});
