/**
 * Export adapter: the only place the app calls exporters.
 *
 * Until `@chartmaker/export` is integrated, SVG and PNG are produced from the on-screen SVG, tabular data goes out as
 * CSV, the report PDF uses the browser's print dialog on the preview, and PPTX is reported as not available yet.
 *
 * TODO(integration): route `exportChart` to `@chartmaker/export` (scene graph → PNG 1×/2×/3×, SVG with embedded or
 * outlined fonts, PPTX) and `exportRowsXlsx` / `exportReportPdf` to its XLSX and vector-PDF writers.
 */
import type { ExportRowsResult } from '@chartmaker/contracts';

/** Metadata stamped into every export (spec §12). */
export interface ExportMeta {
  datasetName: string;
  dataDate?: string | undefined;
  filters: string;
  appVersion: string;
  title?: string;
}

/** App version (from package.json via Vite define, else a constant). */
export const APP_VERSION: string = (import.meta.env.VITE_APP_VERSION as string | undefined) ?? '0.1.0';

/** Triggers a download of a Blob. */
export function download(blob: Blob, fileName: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = fileName;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function slug(s: string): string {
  return s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'chart';
}

function escapeXml(s: string): string {
  return s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c] ?? c);
}

/** Resolves CSS custom properties used in the on-screen SVG so the file renders outside the app. */
function inlineCssVars(svg: SVGSVGElement): string {
  const clone = svg.cloneNode(true) as SVGSVGElement;
  const style = getComputedStyle(document.documentElement);
  const html = new XMLSerializer().serializeToString(clone);
  return html.replace(/var\((--[a-z0-9-]+)\)/g, (_m, name: string) => style.getPropertyValue(name).trim() || '#000');
}

/** Serialises a chart SVG with export metadata. */
export function chartSvgString(svg: SVGSVGElement, meta: ExportMeta): string {
  let text = inlineCssVars(svg);
  if (!text.includes('xmlns=')) text = text.replace('<svg', '<svg xmlns="http://www.w3.org/2000/svg"');
  const md = `<metadata>${escapeXml(JSON.stringify({ ...meta, exportedBy: 'Chartmaker' }))}</metadata>`;
  return text.replace(/<svg([^>]*)>/, `<svg$1>${md}`);
}

/** Exports a chart as SVG or PNG (scale 1–3). */
export async function exportChart(svg: SVGSVGElement, format: 'svg' | 'png', meta: ExportMeta, scale: 1 | 2 | 3 = 2): Promise<void> {
  const name = slug(meta.title ?? 'chart');
  const text = chartSvgString(svg, meta);
  if (format === 'svg') {
    download(new Blob([text], { type: 'image/svg+xml' }), `${name}.svg`);
    return;
  }
  const vb = svg.viewBox.baseVal;
  const w = (vb?.width || svg.clientWidth || 800) * scale;
  const h = (vb?.height || svg.clientHeight || 400) * scale;
  const img = new Image();
  const url = URL.createObjectURL(new Blob([text], { type: 'image/svg+xml' }));
  await new Promise<void>((resolve, reject) => {
    img.onload = () => resolve();
    img.onerror = () => reject(new Error('Could not rasterise the chart'));
    img.src = url;
  });
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas is not available');
  ctx.drawImage(img, 0, 0, w, h);
  URL.revokeObjectURL(url);
  const blob = await new Promise<Blob | null>((r) => canvas.toBlob(r, 'image/png'));
  if (blob) download(blob, `${name}.png`);
}

/** CSV text of tidy rows with metadata comment lines. */
export function rowsToCsv(rows: ExportRowsResult, meta: ExportMeta): string {
  const esc = (v: unknown): string => {
    if (v === null || v === undefined) return '';
    const s = String(v);
    return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  const header = [
    `# Dataset: ${meta.datasetName}`,
    `# Data date: ${meta.dataDate ?? ''}`,
    `# Filters: ${meta.filters || 'none'}`,
    `# Chartmaker ${meta.appVersion}`,
  ];
  return [...header, rows.columns.map(esc).join(','), ...rows.rows.map((r) => r.map(esc).join(','))].join('\n');
}

/** Exports the filtered data. TODO(integration): XLSX with frozen headers and number formats via @chartmaker/export. */
export function exportRowsCsv(rows: ExportRowsResult, meta: ExportMeta): void {
  download(new Blob([rowsToCsv(rows, meta)], { type: 'text/csv' }), `${slug(meta.title ?? 'data')}.csv`);
}

/** Report PDF. TODO(integration): vector PDF via @chartmaker/export; the print dialog is the stand-in. */
export function exportReportPdf(): void {
  window.print();
}

/** Whether a format is available in this build. */
export function exportAvailable(format: 'png' | 'svg' | 'csv' | 'pdf' | 'pptx' | 'xlsx'): boolean {
  return format === 'png' || format === 'svg' || format === 'csv' || format === 'pdf';
}
