/**
 * Export adapter: the only place the app calls `@chartmaker/export`. Every export is produced in the browser from the
 * same chart-engine Scene the screen shows, and stamps provenance (dataset, data date, filters, app version).
 * The export package's entry is a thin wrapper: the heavy writers (jsPDF, PptxGenJS, ExcelJS, fontkit) are loaded on
 * first use, so they stay out of the initial bundle.
 */
import type { CheckResult, ExportRowsResult, QueryResult, ReportLayoutBody, Scene, ScenarioResult } from '@chartmaker/contracts';
import type { ExportMeta, ReportExport, ReportExportItem, ReportExportPage } from '@chartmaker/export';
import { EXPORT_FORMATS, exportCsv, exportPdf, exportPng, exportPptx, exportSvg, exportXlsx, toCsv } from '@chartmaker/export';
import type { TableRows } from '@chartmaker/chart-engine';
import { paginate, renderTokens, type TokenContext } from '../reports/model';

export type { ExportMeta };

/** App version (from the build, else the package version). */
export const APP_VERSION: string = (import.meta.env.VITE_APP_VERSION as string | undefined) ?? '0.1.0';

/** Builds export provenance. Dates/time are supplied here (exporters never read the clock). */
export function makeMeta(p: { datasetName?: string | undefined; dataDate?: string | undefined; filters: string[]; title?: string; reportWeek?: string | undefined }): ExportMeta {
  const meta: ExportMeta = {
    datasetName: p.datasetName || 'No dataset',
    dataDate: p.dataDate ?? '',
    filters: p.filters,
    appVersion: APP_VERSION,
    exportedAt: new Date().toISOString(),
  };
  if (p.title) meta.title = p.title;
  if (p.reportWeek) meta.reportWeek = p.reportWeek;
  return meta;
}

/** Triggers a download of bytes or a Blob. */
export function download(data: Blob | Uint8Array | string, fileName: string, mime: string): void {
  const blob = data instanceof Blob ? data : new Blob([data as BlobPart], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = fileName;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/** File-name slug. */
export function slug(s: string): string {
  return s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'chart';
}

/** Chart as SVG (embedded or outlined fonts) or PNG (1×/2×/3×, theme or transparent background). */
export async function exportChart(scene: Scene, format: 'svg' | 'svg-outlined' | 'png', meta: ExportMeta, scale: 1 | 2 | 3 = 2, background: 'theme' | 'transparent' = 'theme'): Promise<void> {
  const name = slug(meta.title ?? scene.meta.title);
  if (format === 'png') {
    download(await exportPng(scene, { scale, meta, background }), `${name}.png`, EXPORT_FORMATS.png.mime);
    return;
  }
  const svg = await exportSvg(scene, { meta, text: format === 'svg-outlined' ? 'outline' : 'embed' });
  download(svg, `${name}.svg`, EXPORT_FORMATS.svg.mime);
}

/** Chart(s) as PowerPoint, one chart per slide. */
export async function exportChartsPptx(slides: { title: string; scene: Scene }[], meta: ExportMeta, mode: 'image' | 'native' = 'image'): Promise<void> {
  const res = await exportPptx({ slides: slides.map((s) => ({ title: s.title, scene: s.scene, notes: s.scene.meta.description.summary })), mode, meta, title: meta.title ?? 'Chartmaker' });
  download(res.bytes, `${slug(meta.title ?? 'charts')}.pptx`, EXPORT_FORMATS.pptx.mime);
}

/**
 * Filtered data (tidy) to Excel, optionally with the chart's summary as shown (pivot sheet), the check register and
 * the rebalancing scenario tables.
 */
export async function exportRowsXlsx(rows: ExportRowsResult, meta: ExportMeta, extras: { checks?: CheckResult[]; scenario?: ScenarioResult; pivots?: QueryResult[] } = {}): Promise<void> {
  const bytes = await exportXlsx({ data: rows, meta, ...(extras.checks ? { checks: extras.checks } : {}), ...(extras.scenario ? { scenario: extras.scenario } : {}), ...(extras.pivots?.length ? { pivots: extras.pivots } : {}) });
  download(bytes, `${slug(meta.title ?? 'data')}.xlsx`, EXPORT_FORMATS.xlsx.mime);
}

/**
 * A table visual (or a chart's data) as shown – columns and rows in the on-screen sort – to CSV or Excel (BX-55).
 * Values are written raw; the Excel file carries the provenance on its "Export info" sheet.
 */
export async function exportTable(rows: TableRows, format: 'csv' | 'xlsx', meta: ExportMeta): Promise<void> {
  const data = { columns: rows.columns, rows: rows.rows };
  const name = slug(meta.title ?? 'table');
  if (format === 'csv') {
    download(toCsv(data), `${name}.csv`, EXPORT_FORMATS.csv.mime);
    return;
  }
  const bytes = await exportXlsx({ data, meta, dataSheetName: 'Table', columns: rows.columns.map((c, i) => ({ name: c, type: rows.numeric[i] ? 'number' : 'string' })) });
  download(bytes, `${name}.xlsx`, EXPORT_FORMATS.xlsx.mime);
}

/** Item content the report exporter cannot read from the layout alone (scenes, KPI values, rendered text). */
export interface ReportContent {
  scenes: Map<string, Scene>;
  /** Rows of `table` items as shown in the preview (m7). */
  tables?: Map<string, { columns: string[]; rows: (string | number | boolean | null)[][]; numeric: boolean[] }>;
  kpiValues: Map<string, string>;
  insights: string[];
  checksText: string;
  token: (page: number, pages: number) => TokenContext;
}

/** Converts the report layout (+ rendered content) to the exporter's page model. Exported for tests. */
export function toReportExport(layout: ReportLayoutBody, content: ReportContent, title: string): ReportExport {
  const pages = paginate(layout);
  const out: ReportExportPage[] = pages.map((p, pi) => {
    const ctx = content.token(pi + 1, pages.length);
    const items: ReportExportItem[] = [];
    for (const it of p.items) {
      const cell = { x: it.x, y: it.y, w: Math.max(1, it.w), h: Math.max(1, it.h) };
      const base = { id: it.id, cell, ...(it.title ? { title: it.title } : {}) };
      switch (it.kind) {
        case 'chart': {
          const scene = content.scenes.get(it.id);
          if (scene) items.push({ ...base, kind: 'chart', scene });
          else items.push({ ...base, kind: 'text', text: `${it.title ?? 'Chart'} (no data)`, variant: 'caption' });
          break;
        }
        case 'kpi':
          items.push({ ...base, kind: 'kpi', label: it.kpi?.label ?? it.title ?? 'KPI', value: content.kpiValues.get(it.id) ?? '–' });
          break;
        case 'text':
          items.push({ ...base, kind: 'text', text: renderTokens(it.text?.text ?? '', ctx), variant: 'body', align: it.text?.align ?? 'left' });
          break;
        case 'sectionTitle':
          items.push({ ...base, kind: 'text', text: renderTokens(it.text?.text ?? it.title ?? '', ctx), variant: 'heading' });
          break;
        case 'filtersSummary':
          items.push({ ...base, kind: 'text', text: `Filters: ${ctx.filters || 'none'}`, variant: 'caption' });
          break;
        case 'insights':
          items.push({ ...base, kind: 'text', text: [it.title ?? 'Top findings', ...content.insights.slice(0, it.insights?.max ?? 5).map((s, i) => `${i + 1}. ${s}`)].join('\n'), variant: 'body' });
          break;
        case 'checks':
          items.push({ ...base, kind: 'text', text: `${it.title ?? 'Checks'}\n${content.checksText}`, variant: 'body' });
          break;
        case 'table': {
          const t = content.tables?.get(it.id);
          if (t) items.push({ ...base, kind: 'table', columns: t.columns.map((label, i) => ({ label, align: t.numeric[i] ? 'right' : 'left' })), rows: t.rows });
          else items.push({ ...base, kind: 'text', text: `${it.title ?? 'Table'} (no data)`, variant: 'caption' });
          break;
        }
        case 'image':
          // Images are bundled asset names; none are shipped, so the slot prints its caption rather than vanishing.
          items.push({ ...base, kind: 'text', text: it.title ?? `Image ${it.imageAsset ?? ''}`.trim(), variant: 'caption' });
          break;
        default:
          break;
      }
    }
    return { ...(p.name ? { name: p.name } : {}), ...(p.orientation ? { orientation: p.orientation } : {}), items };
  });
  return { layout: { ...layout, layoutMode: 'fixed', pages: pages.map((p) => ({ ...p })) }, pages: out, title };
}

/** Report as a vector PDF (same page geometry as the preview). */
export async function exportReportPdf(report: ReportExport, meta: ExportMeta): Promise<void> {
  const bytes = await exportPdf(report, meta);
  download(bytes, `${slug(report.title ?? 'report')}.pdf`, EXPORT_FORMATS.pdf.mime);
}

/** Report pages as PowerPoint slides. */
export async function exportReportPptx(report: ReportExport, meta: ExportMeta): Promise<void> {
  const res = await exportPptx({ slides: report.pages.map((_, i) => ({ reportPage: { report, pageIndex: i } })), meta, title: report.title ?? 'Report' });
  download(res.bytes, `${slug(report.title ?? 'report')}.pptx`, EXPORT_FORMATS.pptx.mime);
}

/**
 * A table of differences (Reconcile page) as CSV or Excel. Excel: the rows on a "Differences" sheet plus summary
 * sheets (`sheets`, e.g. totals, by team, by project) and the Export info sheet; CSV: the rows only, with header
 * labels.
 */
export async function exportTableFile(
  format: 'csv' | 'xlsx',
  table: { data: ExportRowsResult; labels: Record<string, string> },
  meta: ExportMeta,
  sheets: { title: string; result: QueryResult }[] = [],
  sheetName = 'Differences',
): Promise<void> {
  const name = slug(meta.title ?? 'differences');
  if (format === 'csv') {
    download(exportCsv(table.data, { labels: table.labels }), `${name}.csv`, EXPORT_FORMATS.csv.mime);
    return;
  }
  const bytes = await exportXlsx({
    data: table.data,
    dataSheetName: sheetName,
    columns: table.data.columns.map((c) => ({ name: c, label: table.labels[c] ?? c, ...(c === 'team' || c === 'key' ? { type: 'string' as const } : {}) })),
    pivots: sheets,
    meta,
  });
  download(bytes, `${name}.xlsx`, EXPORT_FORMATS.xlsx.mime);
}
