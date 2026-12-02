/**
 * Export menus for any chart on screen (dashboard tiles, template views) and for a whole dashboard or template
 * view (M5). Every export reads the scene the screen shows (`sceneRegistry`) and the options of the Export options
 * dialog (PNG scale/background, SVG text, PowerPoint image vs native shapes).
 */
import type { ReactElement } from 'react';
import type { DashboardBody, ReportItem, ReportLayoutBody, Scene } from '@chartmaker/contracts';
import { Menu, type MenuItem } from '../components/ui';
import { Icon } from '../components/Icon';
import { kpiRegistry, sceneRegistry } from '../integration/charts';
import { APP_VERSION, exportChart, exportChartsPptx, exportReportPdf, exportReportPptx, exportTable, makeMeta, toReportExport, type ExportMeta } from '../integration/exporters';
import { tableRegistry } from './tableRegistry';
import { useSession } from '../state/sessionStore';
import { useFilterStore } from '../filters/filterStore';
import { describeClause, mergedClauses } from '../filters/model';
import { toast } from '../state/toastStore';
import { plural } from '../lib/format';
import { useExportPrefs } from './exportPrefs';

/** Export provenance for the current session (active dataset, global filters). */
export function currentMeta(title: string): ExportMeta {
  const s = useSession.getState();
  const dataset = s.datasets.find((d) => d.id === s.activeDatasetId);
  const filters = mergedClauses(useFilterStore.getState().state).map((c) => describeClause(c));
  return makeMeta({ datasetName: dataset?.name, dataDate: dataset?.dataDate, filters, title });
}

const fail = (e: unknown): void => void toast('error', 'Export failed', e instanceof Error ? e.message : String(e));

/** Runs an export of the scene registered under `instanceId`. */
function withScene(instanceId: string, fn: (scene: Scene) => Promise<void>): () => void {
  return () => {
    const scene = sceneRegistry.get(instanceId);
    if (!scene) {
      toast('warning', 'Nothing to export yet', 'The chart has no data to draw.');
      return;
    }
    fn(scene).catch(fail);
  };
}

/** Runs a table export of the rows registered under `instanceId` (as shown: columns and sort). */
export function withTable(instanceId: string, format: 'csv' | 'xlsx', title: string): () => void {
  return () => {
    const rows = tableRegistry.get(instanceId);
    if (!rows || rows.rows.length === 0) {
      toast('warning', 'Nothing to export yet', 'The chart has no rows to export.');
      return;
    }
    exportTable(rows, format, currentMeta(title)).catch(fail);
  };
}

/** Menu items exporting one on-screen chart. */
export function chartExportItems(instanceId: string, title: string): MenuItem[] {
  const o = (): ReturnType<typeof useExportPrefs.getState>['options'] => useExportPrefs.getState().options;
  return [
    { label: 'PNG image', icon: 'download', onSelect: withScene(instanceId, (sc) => exportChart(sc, 'png', currentMeta(title), o().pngScale, o().pngBackground)) },
    { label: 'SVG image', onSelect: withScene(instanceId, (sc) => exportChart(sc, o().svgText === 'outline' ? 'svg-outlined' : 'svg', currentMeta(title))) },
    { label: 'PowerPoint slide', onSelect: withScene(instanceId, (sc) => exportChartsPptx([{ title, scene: sc }], currentMeta(title), o().pptxMode)) },
    // The table as shown (a table visual in its in-visual sort; another chart's plotted data), BX-55.
    { label: 'Table (CSV)', onSelect: withTable(instanceId, 'csv', title) },
    { label: 'Table (Excel)', onSelect: withTable(instanceId, 'xlsx', title) },
    { label: 'Export options…', icon: 'settings', onSelect: () => useExportPrefs.getState().setDialogOpen(true) },
  ];
}

/** A compact export menu for one chart (tile header, template chart frame); `extraItems` go first (e.g. Copy link). */
export function ChartExportMenu({ instanceId, title, extraItems }: { instanceId: string; title: string; extraItems?: MenuItem[] }): ReactElement {
  return (
    <Menu
      label={`Export ${title}`}
      trigger={
        <button type="button" className="icon-btn sm" aria-label={`Export ${title}`} title="Export">
          <Icon name="download" size="sm" />
        </button>
      }
      items={extraItems?.length ? [...extraItems, 'separator', ...chartExportItems(instanceId, title)] : chartExportItems(instanceId, title)}
    />
  );
}

/** A dashboard's tiles as a one-page report layout (same grid), for the PDF / PowerPoint exporters. */
export function dashboardToReport(d: DashboardBody): ReportLayoutBody {
  const rows = Math.max(1, ...d.items.map((i) => i.y + i.h));
  const items: ReportItem[] = d.items
    .filter((i) => i.kind === 'chart' || i.kind === 'kpi' || i.kind === 'text' || i.kind === 'insights')
    .map((i) => ({
      id: i.id,
      kind: i.kind as ReportItem['kind'],
      x: i.x,
      y: i.y,
      w: i.w,
      h: i.h,
      ...(i.title ? { title: i.title } : {}),
      ...(i.kpi ? { kpi: i.kpi } : {}),
      ...(i.text ? { text: i.text } : {}),
      ...(i.insights ? { insights: i.insights } : {}),
    }));
  return {
    page: { size: rows > 10 ? 'A3' : 'A4', orientation: 'landscape', marginsMm: { top: 12, right: 10, bottom: 12, left: 10 } },
    grid: { columns: d.layout.columns, rows, gutterMm: 3, snap: true },
    layoutMode: 'fixed',
    header: { left: '{datasetName}', center: '', right: 'Data date {dataDate}', heightMm: 7 },
    footer: { left: 'Filters: {filters}', center: '', right: 'Chartmaker {appVersion}', heightMm: 7 },
    pages: [{ id: 'dashboard', name: 'Dashboard', items }],
  };
}

/** Exports a set of on-screen charts / a dashboard as PDF or PowerPoint. */
export async function exportBoard(kind: 'pdf' | 'pptx' | 'pptx-charts', title: string, layout: ReportLayoutBody, charts: { id: string; title: string }[]): Promise<void> {
  const meta = currentMeta(title);
  if (kind === 'pptx-charts') {
    const slides = charts.flatMap((c) => {
      const scene = sceneRegistry.get(c.id);
      return scene ? [{ title: c.title, scene }] : [];
    });
    if (!slides.length) {
      toast('warning', 'Nothing to export yet', 'No chart on this page has data to draw.');
      return;
    }
    await exportChartsPptx(slides, meta, useExportPrefs.getState().options.pptxMode);
    return;
  }
  const s = useSession.getState();
  const dataset = s.datasets.find((d) => d.id === s.activeDatasetId);
  const findings = s.checks?.results.flatMap((r) => r.findings) ?? [];
  const report = toReportExport(
    layout,
    {
      scenes: sceneRegistry,
      kpiValues: kpiRegistry,
      insights: (s.checks?.insights ?? []).map((i) => i.text),
      checksText: `${plural(findings.filter((f) => f.severity === 'high').length, 'high finding')}, ${plural(findings.filter((f) => f.severity === 'review').length, 'review finding')}.`,
      token: (page, pages) => ({ dataDate: dataset?.dataDate, page, pages, datasetName: dataset?.name, filters: meta.filters.join('; '), appVersion: APP_VERSION }),
    },
    title,
  );
  if (kind === 'pdf') await exportReportPdf(report, meta);
  else await exportReportPptx(report, meta);
}

/** "Export dashboard" / "Export view" menu: PDF page, PowerPoint page, one chart per slide, options. */
export function BoardExportMenu({ label, title, layout, charts }: { label: string; title: string; layout: () => ReportLayoutBody; charts: () => { id: string; title: string }[] }): ReactElement {
  const run = (kind: 'pdf' | 'pptx' | 'pptx-charts') => (): void => void exportBoard(kind, title, layout(), charts()).catch(fail);
  return (
    <Menu
      label={label}
      trigger={
        <button type="button" className="btn">
          <Icon name="download" size="sm" /> {label}
        </button>
      }
      items={[
        { label: 'PDF (as laid out)', onSelect: run('pdf') },
        { label: 'PowerPoint (as laid out)', onSelect: run('pptx') },
        { label: 'PowerPoint (one chart per slide)', onSelect: run('pptx-charts') },
        'separator',
        { label: 'Export options…', icon: 'settings', onSelect: () => useExportPrefs.getState().setDialogOpen(true) },
      ]}
    />
  );
}
