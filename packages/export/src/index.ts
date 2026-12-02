/**
 * @chartmaker/export — PNG, SVG, PDF, PPTX, XLSX and CSV exports in the browser, driven by the chart engine's scene
 * graph (the same scene the screen shows), offline, with provenance (dataset, data date, filters, app version) in
 * every file. See packages/export/README.md.
 *
 * Every exporter is loaded on first use (`import()` per format), so heavy libraries (jsPDF, svg2pdf, PptxGenJS,
 * ExcelJS, fontkit) stay out of the app's initial bundle. The helpers exported statically are small and pure.
 *
 * @packageDocumentation
 */
import type { Scene } from '@chartmaker/contracts';
import type { ExportMeta } from './meta.js';
import type { PdfExportOptions } from './pdf/export-pdf.js';
import type { PngExportOptions } from './png/export-png.js';
import type { PptxExportInput, PptxExportResult } from './pptx/export-pptx.js';
import type { ReportExport } from './report/types.js';
import type { SvgExportOptions } from './svg/export-svg.js';
import type { XlsxExportInput } from './xlsx/export-xlsx.js';

export type { ExportMeta, HeaderFooterField } from './meta.js';
export { exportCsv, toCsv, csvField } from './csv/export-csv.js';
export type { CsvExportOptions, CsvOptions } from './csv/export-csv.js';
export { filtersText, provenanceLine, provenanceRecord, provenanceKeywords, provenanceXml, substituteFields, PROVENANCE_NS } from './meta.js';
export type { SvgExportOptions, SvgTextMode } from './svg/export-svg.js';
export type { PngExportOptions } from './png/export-png.js';
export type { PdfExportOptions } from './pdf/export-pdf.js';
export type { PptxExportInput, PptxExportResult, PptxSlideInput, PptxSlideImage, PptxSlideReport, SceneRasterizer } from './pptx/export-pptx.js';
export type { XlsxExportInput, XlsxColumnMeta, XlsxPivot } from './xlsx/export-xlsx.js';
export type {
  ReportExport,
  ReportExportPage,
  ReportExportItem,
  ReportChartItem,
  ReportTableItem,
  ReportTableColumn,
  ReportKpiItem,
  ReportTextItem,
  ReportItemPosition,
  ReportCell,
  ReportStyle,
} from './report/types.js';
export { DEFAULT_REPORT_STYLE, TEXT_VARIANTS, resolveItemBox, formatCell } from './report/types.js';
export {
  PAGE_SIZES_PT,
  PT_PER_MM,
  PX_PER_PT,
  DEFAULT_FOOTER,
  mmToPt,
  pageSizePt,
  pageGeometry,
  gridBox,
  reportItemBox,
  effectiveFooter,
} from './report/page.js';
export type { PageGeometry, GridSpan } from './report/page.js';
export type { ExportBackground, SceneFeatures } from './scene/scene-utils.js';
export { withBackground, sceneFeatures, sceneText } from './scene/scene-utils.js';
export { pdfSafeSvg } from './pdf/pdf-svg.js';
export { nativeSupport, sceneToNativeOps } from './pptx/native.js';
export type { NativeOp, NativeSupport } from './pptx/native.js';
export { crc32, readPngInfo, insertPngMetadata } from './png/png-chunks.js';
export type { PngInfo } from './png/png-chunks.js';
export { addCustomProps, readCustomProps } from './ooxml/custom-props.js';
export { setFontAssetLoader, loadFontAsset, fontAssetUrl, FONT_ASSETS } from './fonts/assets.js';
export type { FontAssetName, FontAssetLoader } from './fonts/assets.js';
export type { Box } from './util.js';

/**
 * Standalone SVG string of a scene: Inter embedded as base64 WOFF2 (default) or outlined to paths, provenance in
 * `<metadata>` and `<desc>`. Runs anywhere (Node, worker, browser).
 */
export async function exportSvg(scene: Scene, opts: SvgExportOptions = {}): Promise<string> {
  return (await import('./svg/export-svg.js')).exportSvg(scene, opts);
}

/** PNG Blob of a scene at 1×/2×/3× (browser main thread or worker with OffscreenCanvas). */
export async function exportPng(scene: Scene, opts: PngExportOptions = {}): Promise<Blob> {
  return (await import('./png/export-png.js')).exportPng(scene, opts);
}

/** PNG bytes of a scene (same as {@link exportPng}, without the Blob wrapper). */
export async function exportPngBytes(scene: Scene, opts: PngExportOptions = {}): Promise<Uint8Array> {
  return (await import('./png/export-png.js')).exportPngBytes(scene, opts);
}

/** Vector multi-page PDF of a report (charts need a browser main thread; see README). */
export async function exportPdf(report: ReportExport, meta: ExportMeta, opts: PdfExportOptions = {}): Promise<Uint8Array> {
  return (await import('./pdf/export-pdf.js')).exportPdf(report, meta, opts);
}

/** PowerPoint deck: one chart, image or report page per slide; `image` (default) or `native` shapes. */
export async function exportPptx(input: PptxExportInput): Promise<PptxExportResult> {
  return (await import('./pptx/export-pptx.js')).exportPptx(input);
}

/** Excel workbook: filtered data, pivots, check register, scenario tables, export info. */
export async function exportXlsx(input: XlsxExportInput): Promise<Uint8Array> {
  return (await import('./xlsx/export-xlsx.js')).exportXlsx(input);
}

/** MIME types and file extensions of the formats. */
export const EXPORT_FORMATS = {
  svg: { mime: 'image/svg+xml', ext: 'svg' },
  png: { mime: 'image/png', ext: 'png' },
  pdf: { mime: 'application/pdf', ext: 'pdf' },
  pptx: { mime: 'application/vnd.openxmlformats-officedocument.presentationml.presentation', ext: 'pptx' },
  xlsx: { mime: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', ext: 'xlsx' },
  csv: { mime: 'text/csv;charset=utf-8', ext: 'csv' },
} as const;
