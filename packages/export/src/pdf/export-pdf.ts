/**
 * Vector multi-page PDF from the report model: jsPDF 4.2 + svg2pdf.js 2.9 (research E §3), static Inter TTFs
 * embedded per weight (subset on output, selectable/extractable text), page sizes Letter/A4/A3/Tabloid in either
 * orientation, margins, headers/footers with `{field}` tokens, and provenance in the Info dictionary (Title,
 * Subject, Keywords, Creator), XMP metadata and the page footer.
 *
 * Charts go through {@link pdfSafeSvg} and svg2pdf, which needs a DOM `SVGElement`: reports with chart items must
 * be exported on a browser main thread. Tables, KPIs and text are drawn with jsPDF directly, so reports without
 * charts also export in Node and workers.
 *
 * @packageDocumentation
 */
import type { jsPDF as JsPdf } from 'jspdf';
import type { HeaderFooterSpec } from '@chartmaker/contracts';
import { loadFontAsset, snapWeight, ttfAssetFor } from '../fonts/assets.js';
import type { FontAssetName } from '../fonts/assets.js';
import { PROVENANCE_NS, provenanceKeywords, provenanceLine, provenanceXml, substituteFields } from '../meta.js';
import type { ExportMeta } from '../meta.js';
import { JSPDF_FORMATS, pageGeometry, effectiveFooter } from '../report/page.js';
import type { PageGeometry } from '../report/page.js';
import { DEFAULT_REPORT_STYLE, ITEM_TITLE_PT, TEXT_VARIANTS, formatCell, resolveItemBox } from '../report/types.js';
import type { ReportExport, ReportExportItem, ReportStyle } from '../report/types.js';
import { fitBox, toBase64, xmlEscape } from '../util.js';
import type { Box } from '../util.js';
import { PDF_FONT_FAMILY, pdfSafeSvg } from './pdf-svg.js';

/** Options of {@link exportPdf}. */
export interface PdfExportOptions {
  /**
   * Parses SVG markup into an element svg2pdf can read. Default: `DOMParser`, with the element attached to a hidden
   * container in `document.body` while it renders (svg2pdf reads computed styles).
   */
  svgElementFactory?: (svg: string) => { element: Element; dispose(): void };
}

/** Upright and italic TTFs registered with jsPDF, keyed by (weight, italic). */
const FONT_FILES: { weight: number; italic: boolean }[] = [
  { weight: 400, italic: false },
  { weight: 500, italic: false },
  { weight: 600, italic: false },
  { weight: 700, italic: false },
  { weight: 400, italic: true },
  { weight: 700, italic: true },
];

async function registerFonts(doc: JsPdf): Promise<void> {
  // All six instances are registered; `putOnlyUsedFonts` keeps unused ones out of the file.
  const loaded = await Promise.all(
    FONT_FILES.map(async (f) => ({ ...f, asset: ttfAssetFor(f.weight, f.italic) as FontAssetName, bytes: await loadFontAsset(ttfAssetFor(f.weight, f.italic)) })),
  );
  for (const f of loaded) {
    doc.addFileToVFS(f.asset, toBase64(f.bytes));
    // Register by weight with style 'normal'/'italic' (research E §3.2: 'bold' + 700 would register "boldbold").
    doc.addFont(f.asset, PDF_FONT_FAMILY, f.italic ? 'italic' : 'normal', f.weight);
  }
}

function setFont(doc: JsPdf, weight: number, italic = false): void {
  doc.setFont(PDF_FONT_FAMILY, italic ? 'italic' : 'normal', snapWeight(weight, italic));
}

function assertDom(): void {
  const g = globalThis as unknown as { DOMParser?: typeof DOMParser; document?: Document };
  if (!g.DOMParser || !g.document?.body) {
    throw new Error('PDF export of charts needs a DOM (browser main thread): svg2pdf.js renders SVGElements');
  }
}

/** XMP packet: Dublin Core title/creator/description, PDF keywords/producer and the Chartmaker provenance. */
export function xmpPacket(title: string, meta: ExportMeta): string {
  const e = xmlEscape;
  return (
    `<x:xmpmeta xmlns:x="adobe:ns:meta/"><rdf:RDF xmlns:rdf="http://www.w3.org/1999/02/22-rdf-syntax-ns#">` +
    `<rdf:Description rdf:about="" xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:pdf="http://ns.adobe.com/pdf/1.3/" xmlns:xmp="http://ns.adobe.com/xap/1.0/" xmlns:cm="${PROVENANCE_NS}">` +
    `<dc:title><rdf:Alt><rdf:li xml:lang="x-default">${e(title)}</rdf:li></rdf:Alt></dc:title>` +
    `<dc:creator><rdf:Seq><rdf:li>${e(meta.author ?? 'Chartmaker')}</rdf:li></rdf:Seq></dc:creator>` +
    `<dc:description><rdf:Alt><rdf:li xml:lang="x-default">${e(provenanceLine(meta))}</rdf:li></rdf:Alt></dc:description>` +
    `<pdf:Keywords>${e(provenanceKeywords(meta))}</pdf:Keywords>` +
    `<xmp:CreatorTool>Chartmaker ${e(meta.appVersion)}</xmp:CreatorTool>` +
    (meta.exportedAt ? `<xmp:CreateDate>${e(meta.exportedAt)}</xmp:CreateDate>` : '') +
    provenanceXml(meta) +
    `</rdf:Description></rdf:RDF></x:xmpmeta>`
  );
}

function defaultSvgElementFactory(svg: string): { element: Element; dispose(): void } {
  assertDom();
  const g = globalThis as unknown as { DOMParser: typeof DOMParser; document: Document };
  const element = new g.DOMParser().parseFromString(svg, 'image/svg+xml').documentElement;
  const host = g.document.createElement('div');
  host.setAttribute('aria-hidden', 'true');
  host.style.cssText = 'position:fixed;left:-100000px;top:0;width:0;height:0;overflow:hidden;visibility:hidden';
  host.appendChild(g.document.importNode(element, true));
  g.document.body.appendChild(host);
  return { element: host.firstElementChild as Element, dispose: () => host.remove() };
}

/** Truncates `text` with an ellipsis to `max` pt at the current font. */
function fitText(doc: JsPdf, text: string, max: number): string {
  if (max <= 0) return '';
  if (doc.getTextWidth(text) <= max) return text;
  let lo = 0;
  let hi = text.length;
  while (lo < hi) {
    const mid = Math.ceil((lo + hi) / 2);
    if (doc.getTextWidth(`${text.slice(0, mid)}…`) <= max) lo = mid;
    else hi = mid - 1;
  }
  return lo > 0 ? `${text.slice(0, lo)}…` : '';
}

function drawBand(doc: JsPdf, spec: HeaderFooterSpec, band: Box, meta: ExportMeta, page: { page: number; pages: number }, style: ReportStyle, rule: 'top' | 'bottom'): void {
  if (band.height <= 0) return;
  const size = 8;
  doc.setFontSize(size);
  setFont(doc, 400);
  doc.setTextColor(style.muted);
  doc.setDrawColor(style.border);
  doc.setLineWidth(0.5);
  const ry = rule === 'top' ? band.y : band.y + band.height;
  doc.line(band.x, ry, band.x + band.width, ry);
  const baseline = band.y + band.height / 2 + size * 0.35;
  const slot = band.width / 3;
  const slots: [string | undefined, number, 'left' | 'center' | 'right'][] = [
    [spec.left, band.x, 'left'],
    [spec.center, band.x + band.width / 2, 'center'],
    [spec.right, band.x + band.width, 'right'],
  ];
  for (const [tpl, x, align] of slots) {
    if (!tpl) continue;
    const t = fitText(doc, substituteFields(tpl, meta, page), slot - 4);
    if (t) doc.text(t, x, baseline, { align });
  }
}

function drawItemTitle(doc: JsPdf, title: string, box: Box, style: ReportStyle): Box {
  doc.setFontSize(9);
  setFont(doc, 600);
  doc.setTextColor(style.text);
  doc.text(fitText(doc, title, box.width), box.x, box.y + 9);
  return { x: box.x, y: box.y + ITEM_TITLE_PT, width: box.width, height: Math.max(0, box.height - ITEM_TITLE_PT) };
}

function drawText(doc: JsPdf, item: Extract<ReportExportItem, { kind: 'text' }>, box: Box, meta: ExportMeta, page: { page: number; pages: number }, style: ReportStyle): void {
  const v = TEXT_VARIANTS[item.variant ?? 'body'];
  doc.setFontSize(v.size);
  setFont(doc, v.weight);
  doc.setTextColor(v.muted ? style.muted : style.text);
  const lh = v.size * 1.3;
  const lines = (doc.splitTextToSize(substituteFields(item.text, meta, page), box.width) as string[]).slice(0, Math.max(1, Math.floor(box.height / lh)));
  const align = item.align ?? 'left';
  const x = align === 'center' ? box.x + box.width / 2 : align === 'right' ? box.x + box.width : box.x;
  lines.forEach((l, i) => doc.text(l, x, box.y + v.size + i * lh, { align }));
}

function drawKpi(doc: JsPdf, item: Extract<ReportExportItem, { kind: 'kpi' }>, box: Box, style: ReportStyle): void {
  doc.setDrawColor(style.border);
  doc.setLineWidth(0.75);
  doc.roundedRect(box.x, box.y, box.width, box.height, 4, 4, 'S');
  const pad = 8;
  const inner = box.width - 2 * pad;
  let y = box.y + pad + 9;
  doc.setFontSize(9);
  setFont(doc, 500);
  doc.setTextColor(style.muted);
  doc.text(fitText(doc, item.label, inner), box.x + pad, y);
  const valueSize = Math.min(24, Math.max(10, box.height * 0.35));
  y += valueSize + 4;
  doc.setFontSize(valueSize);
  setFont(doc, 700);
  doc.setTextColor(style.text);
  doc.text(fitText(doc, item.value, inner), box.x + pad, y);
  if (item.delta) {
    y += 13;
    doc.setFontSize(9);
    setFont(doc, 600);
    doc.setTextColor(item.tone === 'positive' ? style.positive : item.tone === 'negative' ? style.negative : style.muted);
    doc.text(fitText(doc, item.delta, inner), box.x + pad, y);
  }
  if (item.caption) {
    doc.setFontSize(8);
    setFont(doc, 400);
    doc.setTextColor(style.muted);
    doc.text(fitText(doc, item.caption, inner), box.x + pad, box.y + box.height - pad);
  }
}

function drawTable(doc: JsPdf, item: Extract<ReportExportItem, { kind: 'table' }>, box: Box, style: ReportStyle): void {
  const size = 8;
  const rowH = size * 1.9;
  const weights = item.columns.map((c) => c.weight ?? 1);
  const total = weights.reduce((a, b) => a + b, 0) || 1;
  const widths = weights.map((w) => (w / total) * box.width);
  const capacity = Math.max(0, Math.floor(box.height / rowH) - 1);
  const overflow = item.rows.length > capacity;
  const shown = overflow ? item.rows.slice(0, Math.max(0, capacity - 1)) : item.rows;
  const cellX = (i: number): number => box.x + widths.slice(0, i).reduce((a, b) => a + b, 0);
  const pad = 3;
  const drawRow = (cells: string[], y: number, header: boolean): void => {
    cells.forEach((c, i) => {
      const align = item.columns[i]?.align ?? 'left';
      const w = widths[i] ?? 0;
      const x = align === 'right' ? cellX(i) + w - pad : align === 'center' ? cellX(i) + w / 2 : cellX(i) + pad;
      doc.text(fitText(doc, c, w - 2 * pad), x, y + rowH / 2 + size * 0.35, { align });
    });
    if (!header) {
      doc.setDrawColor(style.border);
      doc.setLineWidth(0.25);
      doc.line(box.x, y + rowH, box.x + box.width, y + rowH);
    }
  };
  doc.setFillColor(style.headerFill);
  doc.rect(box.x, box.y, box.width, rowH, 'F');
  doc.setFontSize(size);
  setFont(doc, 600);
  doc.setTextColor(style.text);
  drawRow(item.columns.map((c) => c.label), box.y, true);
  setFont(doc, 400);
  shown.forEach((r, i) => drawRow(r.map(formatCell), box.y + rowH * (i + 1), false));
  if (overflow) {
    setFont(doc, 400, true);
    doc.setTextColor(style.muted);
    const more = item.rows.length - shown.length;
    doc.text(`… ${more.toLocaleString('en-US')} more row${more === 1 ? '' : 's'}`, box.x + pad, box.y + rowH * (shown.length + 1) + rowH / 2 + size * 0.35);
  }
}

/** Exports a report as a vector PDF. Returns the PDF bytes. */
export async function exportPdf(report: ReportExport, meta: ExportMeta, opts: PdfExportOptions = {}): Promise<Uint8Array> {
  const { jsPDF } = await import('jspdf');
  const style: ReportStyle = { ...DEFAULT_REPORT_STYLE, ...report.style };
  const pages = report.pages.length ? report.pages : [{ items: [] }];
  const geoms: PageGeometry[] = pages.map((p, i) => pageGeometry(report.layout, i, p.orientation));
  const first = geoms[0] as PageGeometry;
  const doc = new jsPDF({
    unit: 'pt',
    format: JSPDF_FORMATS[report.layout.page.size],
    orientation: first.orientation, // always explicit (research E §3.1 pitfall)
    compress: true,
    putOnlyUsedFonts: true,
  });
  const hasCharts = pages.some((p) => p.items.some((it) => it.kind === 'chart'));
  const factory = opts.svgElementFactory ?? defaultSvgElementFactory;
  if (hasCharts && !opts.svgElementFactory) assertDom();
  await registerFonts(doc);
  const svg2pdf = hasCharts ? (await import('svg2pdf.js')).svg2pdf : null;

  const title = meta.title ?? report.title ?? pages[0]?.name ?? 'Report';
  doc.setDocumentProperties({
    title,
    subject: `${meta.datasetName} — data date ${meta.dataDate}`,
    author: meta.author ?? 'Chartmaker',
    keywords: provenanceKeywords(meta),
    creator: `Chartmaker ${meta.appVersion}`,
  });
  if (meta.exportedAt) doc.setCreationDate(new Date(meta.exportedAt));
  doc.addMetadata(xmpPacket(title, meta), true);

  const footer = effectiveFooter(report.layout);
  for (let i = 0; i < pages.length; i++) {
    const page = pages[i] as (typeof pages)[number];
    const geom = geoms[i] as PageGeometry;
    if (i > 0) doc.addPage(JSPDF_FORMATS[report.layout.page.size], geom.orientation);
    const pageNo = { page: i + 1, pages: pages.length };
    for (const item of page.items) {
      let box = resolveItemBox(report, i, item);
      if (box.width <= 0 || box.height <= 0) continue;
      if (item.title) box = drawItemTitle(doc, item.title, box, style);
      switch (item.kind) {
        case 'chart': {
          if (!svg2pdf) break;
          const fit = fitBox(item.scene.width, item.scene.height, box);
          const { element, dispose } = factory(pdfSafeSvg(item.scene));
          try {
            await svg2pdf(element, doc, { x: fit.x, y: fit.y, width: fit.width, height: fit.height });
          } finally {
            dispose();
          }
          break;
        }
        case 'table':
          drawTable(doc, item, box, style);
          break;
        case 'kpi':
          drawKpi(doc, item, box, style);
          break;
        default:
          drawText(doc, item, box, meta, pageNo, style);
      }
    }
    // Bands last, so chart backgrounds never cover their rules.
    if (report.layout.header) drawBand(doc, report.layout.header, geom.header, meta, pageNo, style, 'bottom');
    drawBand(doc, footer, geom.footer, meta, pageNo, style, 'top');
  }
  return new Uint8Array(doc.output('arraybuffer'));
}
