/**
 * "Reopen exports and verify" helpers (spec §13.5), shared by this package's tests and the app's end-to-end tests:
 * PDF page count / sizes / text / metadata (pdf.js), PPTX slide count / notes / shapes / properties (JSZip), XLSX
 * sheets / row counts / frozen panes / number formats / properties (ExcelJS), PNG size / alpha / text chunks, and
 * SVG well-formedness / fonts / metadata. Import from `@chartmaker/export/verify` (Node or browser test code; not
 * part of the app bundle).
 *
 * @packageDocumentation
 */
import type ExcelJS from 'exceljs';
import { readCustomProps, unescapeXml } from '../ooxml/custom-props.js';
import { readPngInfo } from '../png/png-chunks.js';
import type { PngInfo } from '../png/png-chunks.js';
import { deepText, findAll, parseXml } from './xml.js';

export { parseXml, findAll, deepText } from './xml.js';
export type { XmlElement } from './xml.js';
export { readCustomProps } from '../ooxml/custom-props.js';
export { readPngInfo, readPngChunks, crc32 } from '../png/png-chunks.js';

type Bytes = Uint8Array | ArrayBuffer;
const u8 = (b: Bytes): Uint8Array => (b instanceof Uint8Array ? b : new Uint8Array(b));

// ── PDF ─────────────────────────────────────────────────────────────────────────────────────────

/** What a reopened PDF contains. */
export interface PdfSummary {
  pageCount: number;
  pages: { width: number; height: number; text: string }[];
  /** Info dictionary (Title, Subject, Author, Keywords, Creator, Producer …). */
  info: Record<string, unknown>;
  /** Raw XMP metadata, when present. */
  xmp: string | null;
  /** All page text joined with newlines. */
  text: string;
}

/** Reopens a PDF with pdf.js (legacy build, works in Node ≥ 22.13 and browsers). */
export async function verifyPdf(bytes: Bytes): Promise<PdfSummary> {
  const pdfjs = await import('pdfjs-dist/legacy/build/pdf.mjs');
  const task = pdfjs.getDocument({ data: u8(bytes).slice(), useSystemFonts: false });
  const doc = await task.promise;
  try {
    const pages: PdfSummary['pages'] = [];
    for (let p = 1; p <= doc.numPages; p++) {
      const page = await doc.getPage(p);
      const [x0, y0, x1, y1] = page.view as [number, number, number, number];
      const content = await page.getTextContent();
      const text = content.items
        .map((it) => ('str' in it ? it.str + (it.hasEOL ? '\n' : ' ') : ''))
        .join('')
        .replace(/[ \t]+/g, ' ')
        .trim();
      pages.push({ width: Math.round((x1 - x0) * 100) / 100, height: Math.round((y1 - y0) * 100) / 100, text });
    }
    const meta = await doc.getMetadata();
    const raw = (meta.metadata as { getRaw?: () => string } | null)?.getRaw?.() ?? null;
    return { pageCount: doc.numPages, pages, info: (meta.info ?? {}) as Record<string, unknown>, xmp: raw, text: pages.map((p) => p.text).join('\n') };
  } finally {
    await task.destroy();
  }
}

// ── PPTX ────────────────────────────────────────────────────────────────────────────────────────

/** What a reopened PPTX contains. */
export interface PptxSummary {
  slideCount: number;
  /** Text of each slide's shapes (in document order). */
  slideTexts: string[];
  /** Notes text per slide ('' when none). */
  notes: string[];
  /** Number of `<a:custGeom>` shapes per slide. */
  custGeomCounts: number[];
  /** Number of pictures per slide. */
  pictureCounts: number[];
  /** Core properties (title, subject, creator …). */
  core: Record<string, string>;
  customProps: Record<string, string>;
  /** Slide size in inches. */
  slideSize: { width: number; height: number };
}

const EMU = 914_400;
const slideNo = (n: string): number => Number(/(\d+)\.xml$/.exec(n)?.[1] ?? 0);
const texts = (xml: string): string =>
  [...xml.matchAll(/<a:t>([\s\S]*?)<\/a:t>/g)]
    .map((m) => unescapeXml(m[1] as string))
    .join(' ')
    .trim();

function coreProps(xml: string | undefined): Record<string, string> {
  const out: Record<string, string> = {};
  if (!xml) return out;
  for (const m of xml.matchAll(/<(?:dc|cp|dcterms):(\w+)[^>]*>([^<]*)<\/(?:dc|cp|dcterms):\1>/g)) out[m[1] as string] = unescapeXml(m[2] as string);
  return out;
}

/** The pictures stored in an Office package (`ppt/media`, `xl/media`, `word/media`), by path. */
export async function packageMedia(bytes: Bytes): Promise<{ path: string; bytes: Uint8Array }[]> {
  const { default: JSZip } = await import('jszip');
  const zip = await JSZip.loadAsync(u8(bytes));
  const paths = Object.keys(zip.files).filter((n) => /^(ppt|xl|word)\/media\/[^/]+$/.test(n)).sort();
  return Promise.all(paths.map(async (path) => ({ path, bytes: await zip.file(path)!.async('uint8array') })));
}

/** Reopens a PPTX package with JSZip. */
export async function verifyPptx(bytes: Bytes): Promise<PptxSummary> {
  const { default: JSZip } = await import('jszip');
  const zip = await JSZip.loadAsync(u8(bytes));
  const names = Object.keys(zip.files);
  const slides = names.filter((n) => /^ppt\/slides\/slide\d+\.xml$/.test(n)).sort((a, b) => slideNo(a) - slideNo(b));
  const read = async (n: string): Promise<string> => (await zip.file(n)?.async('string')) ?? '';
  const slideTexts: string[] = [];
  const notes: string[] = [];
  const custGeomCounts: number[] = [];
  const pictureCounts: number[] = [];
  for (const s of slides) {
    const xml = await read(s);
    slideTexts.push(texts(xml));
    custGeomCounts.push((xml.match(/<a:custGeom>/g) ?? []).length);
    pictureCounts.push((xml.match(/<p:pic>/g) ?? []).length);
    const rels = await read(s.replace('slides/', 'slides/_rels/').replace('.xml', '.xml.rels'));
    const target = /Target="\.\.\/notesSlides\/(notesSlide\d+\.xml)"/.exec(rels)?.[1];
    notes.push(target ? texts(await read(`ppt/notesSlides/${target}`)) : '');
  }
  const pres = await read('ppt/presentation.xml');
  const sz = /<p:sldSz[^>]*cx="(\d+)"[^>]*cy="(\d+)"/.exec(pres);
  return {
    slideCount: slides.length,
    slideTexts,
    notes,
    custGeomCounts,
    pictureCounts,
    core: coreProps(await zip.file('docProps/core.xml')?.async('string')),
    customProps: await readCustomProps(u8(bytes)),
    slideSize: { width: sz ? Number(sz[1]) / EMU : 0, height: sz ? Number(sz[2]) / EMU : 0 },
  };
}

// ── XLSX ────────────────────────────────────────────────────────────────────────────────────────

/** One reopened worksheet. */
export interface XlsxSheetSummary {
  name: string;
  /** Rows with content, including the header row. */
  rowCount: number;
  columnCount: number;
  header: string[];
  /** Frozen pane split, when frozen. */
  frozen: { xSplit: number; ySplit: number } | null;
  autoFilter: boolean;
  /** Number format per column (from row 2 cells, '' = General). */
  numFmts: string[];
  /** Column widths (characters). */
  widths: number[];
}

/** What a reopened XLSX contains. */
export interface XlsxSummary {
  sheets: XlsxSheetSummary[];
  core: Record<string, string>;
  customProps: Record<string, string>;
  /** Cell values of a sheet as rows (for spot checks). */
  values(sheet: string): unknown[][];
}

/** Reopens an XLSX workbook with ExcelJS. */
export async function verifyXlsx(bytes: Bytes): Promise<XlsxSummary> {
  const mod = await import('exceljs');
  const Excel = ((mod as unknown as { default?: typeof ExcelJS }).default ?? mod) as typeof ExcelJS;
  const wb = new Excel.Workbook();
  const data = u8(bytes);
  await wb.xlsx.load(data.slice().buffer);
  const sheets: XlsxSheetSummary[] = wb.worksheets.map((ws) => {
    const view = ws.views[0] as { state?: string; xSplit?: number; ySplit?: number } | undefined;
    const header = (ws.getRow(1).values as unknown[]).slice(1).map((v) => (v === null || v === undefined ? '' : String(v)));
    const cols = Math.max(ws.columnCount, header.length);
    const row2 = ws.getRow(2);
    return {
      name: ws.name,
      rowCount: ws.actualRowCount,
      columnCount: cols,
      header,
      frozen: view?.state === 'frozen' ? { xSplit: view.xSplit ?? 0, ySplit: view.ySplit ?? 0 } : null,
      autoFilter: !!ws.autoFilter,
      numFmts: Array.from({ length: cols }, (_, i) => row2.getCell(i + 1).numFmt ?? ws.getColumn(i + 1).numFmt ?? ''),
      widths: Array.from({ length: cols }, (_, i) => ws.getColumn(i + 1).width ?? 0),
    };
  });
  const { default: JSZip } = await import('jszip');
  const zip = await JSZip.loadAsync(data);
  return {
    sheets,
    core: coreProps(await zip.file('docProps/core.xml')?.async('string')),
    customProps: await readCustomProps(data),
    values: (name) => {
      const ws = wb.getWorksheet(name);
      if (!ws) throw new Error(`No sheet ${name}`);
      const out: unknown[][] = [];
      ws.eachRow({ includeEmpty: false }, (row) => out.push((row.values as unknown[]).slice(1)));
      return out;
    },
  };
}

// ── PNG / SVG ───────────────────────────────────────────────────────────────────────────────────

/** Reads a PNG's size, alpha channel and text chunks. */
export async function verifyPng(data: Bytes | Blob): Promise<PngInfo> {
  const bytes = data instanceof Blob ? new Uint8Array(await data.arrayBuffer()) : u8(data);
  return readPngInfo(bytes);
}

/** What an exported SVG contains. */
export interface SvgSummary {
  width: number;
  height: number;
  title: string;
  desc: string;
  /** Text of `<metadata>`'s provenance elements (dataset, dataDate, filters, appVersion …). */
  provenance: Record<string, string>;
  /** `@font-face` rules with embedded data. */
  embeddedFonts: number;
  textElements: number;
  pathElements: number;
  /** Visible strings of `<text>` elements. */
  texts: string[];
}

/** Parses an exported SVG (throws when it is not well-formed). */
export function verifySvg(svg: string): SvgSummary {
  const root = parseXml(svg);
  if (root.name !== 'svg') throw new Error(`Root element is <${root.name}>, not <svg>`);
  const styles = findAll(root, 'style').map(deepText).join('');
  const provenance: Record<string, string> = {};
  for (const p of findAll(root, 'cm:provenance')) for (const c of p.children) provenance[c.name.replace(/^cm:/, '')] = deepText(c);
  const textEls = findAll(root, 'text');
  return {
    width: Number(root.attrs.width),
    height: Number(root.attrs.height),
    title: findAll(root, 'title').map(deepText)[0] ?? '',
    desc: findAll(root, 'desc').map(deepText)[0] ?? '',
    provenance,
    embeddedFonts: (styles.match(/@font-face\{[^}]*url\(data:font\/woff2;base64,/g) ?? []).length,
    textElements: textEls.length,
    pathElements: findAll(root, 'path').length,
    texts: textEls.map(deepText),
  };
}
