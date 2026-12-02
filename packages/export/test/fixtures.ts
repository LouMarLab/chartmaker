/**
 * Synthetic, deterministic fixtures for export tests (no company data): compiled chart scenes, a report, rows,
 * pivots, checks and a scenario result.
 */
import type { ChartSpec, DataTable, ReportLayoutBody, Scene, SceneNode } from '@chartmaker/contracts';
import { compileChart, isoWeekKey, isoWeekStart, presets } from '@chartmaker/chart-engine';
import type { ExportMeta } from '../src/meta.js';
import type { ReportExport } from '../src/report/types.js';

/** Weekly planned/actual hours over `weeks` ISO weeks from 2026-W40 (crosses W53 into 2027). */
export function weeklyPva(weeks = 16): DataTable {
  const iso: string[] = [];
  const planned: number[] = [];
  const actual: number[] = [];
  for (let i = 0; i < weeks; i++) {
    iso.push(isoWeekKey(isoWeekStart(2026, 40) + i * 7 * 86_400_000));
    const p = 400 + 120 * Math.sin(i / 3) + i * 6;
    planned.push(Math.round(p));
    actual.push(Math.round(p + 90 * Math.sin(i / 2.2 + 1)));
  }
  return {
    fields: [
      { name: 'Week', type: 'string', semantic: 'isoWeek', label: 'ISO week' },
      { name: 'Planned hours', type: 'number', semantic: 'planned', label: 'Planned' },
      { name: 'Actual hours', type: 'number', semantic: 'actual', label: 'Actual' },
    ],
    columns: { Week: iso, 'Planned hours': planned, 'Actual hours': actual },
  };
}

/** Hours by team and quarter (long format). */
export function teamQuarters(): DataTable {
  const team: string[] = [];
  const quarter: string[] = [];
  const hours: number[] = [];
  ['610', '618', '630'].forEach((t, ti) =>
    ['2026-Q1', '2026-Q2', '2026-Q3'].forEach((q, qi) => {
      team.push(t);
      quarter.push(q);
      hours.push(1000 + ti * 350 + qi * 180);
    }),
  );
  return {
    fields: [
      { name: 'team', type: 'string', semantic: 'team' },
      { name: 'quarter', type: 'string', semantic: 'quarter' },
      { name: 'hours', type: 'number', semantic: 'hours', label: 'Hours' },
    ],
    columns: { team, quarter, hours },
  };
}

/** The shaded-gap "Planned vs Actual" chart (lines, band polygons, legend, axes, labels). */
export function shadedGapScene(width = 640, height = 360): Scene {
  const spec = presets.plannedVsActualShadedGap({ id: 'pva', title: 'Planned vs Actual – team 610' });
  return compileChart(spec, weeklyPva(), { width, height, theme: 'light', instanceId: 'pva' }).scene;
}

/** A clustered column chart. */
export function columnScene(width = 480, height = 300): Scene {
  const spec: ChartSpec = { specVersion: 1, id: 'cols', type: 'column', title: 'Hours by team', encodings: { x: 'team', y: 'hours', series: 'quarter' } };
  return compileChart(spec, teamQuarters(), { width, height, theme: 'light', instanceId: 'cols' }).scene;
}

function mapLeaves(n: SceneNode, fn: (n: SceneNode) => SceneNode): SceneNode {
  return n.kind === 'group' ? { ...n, children: n.children.map((c) => mapLeaves(c, fn)) } : fn(n);
}

/** A column chart whose bars use a gradient with a translucent stop, plus group opacity, italics and a pattern. */
export function fancyScene(): Scene {
  const base = columnScene();
  let first = true;
  const root = mapLeaves(base.root, (n) => {
    if ((n.kind === 'rect' || n.kind === 'path') && n.role === 'series-mark') {
      if (first) {
        first = false;
        return { ...n, fill: { ref: 'pat1' } };
      }
      return { ...n, fill: { ref: 'grad1' } };
    }
    if (n.kind === 'text' && n.role === 'title') return { ...n, font: { ...n.font, style: 'italic' as const } };
    return n;
  });
  return {
    ...base,
    defs: [
      ...base.defs,
      { kind: 'linearGradient', id: 'grad1', x1: 0, y1: 0, x2: 0, y2: 1, stops: [{ offset: 0, color: '#2a6fdb' }, { offset: 1, color: '#2a6fdb', opacity: 0.2 }] },
      { kind: 'pattern', id: 'pat1', size: 6, background: '#ffffff', children: [{ kind: 'line', id: 'pat1-l', role: 'pattern', x1: 0, y1: 6, x2: 6, y2: 0, stroke: { paint: '#c2410c', width: 1.5 } }] },
    ],
    root: { ...(root as Scene['root']), children: [...(root as Scene['root']).children, { kind: 'group', id: 'ghost', role: 'annotation', opacity: 0.5, children: [{ kind: 'rect', id: 'ghost-r', role: 'annotation', x: 10, y: 10, width: 40, height: 20, fill: 'rgba(255,0,0,0.5)' }] }] },
  };
}

/** Export provenance used by every test. */
export const META: ExportMeta = {
  datasetName: 'Synthetic PvA (fixture)',
  dataDate: '2026-11-15',
  filters: ['Team in 610, 618', 'Week ≥ 2026-W40'],
  appVersion: '0.1.0-test',
  reportWeek: '2026-W47',
  exportedAt: '2026-11-30T12:00:00Z',
};

/** A 2-page report layout (A4 landscape, 12×8 grid). */
export function reportLayout(over: Partial<ReportLayoutBody> = {}): ReportLayoutBody {
  return {
    page: { size: 'A4', orientation: 'landscape', marginsMm: { top: 12, right: 12, bottom: 12, left: 12 } },
    grid: { columns: 12, rows: 8, gutterMm: 4 },
    header: { left: 'Weekly hours report', right: 'Report week {reportWeek}', heightMm: 8 },
    footer: { left: '{datasetName} · data date {dataDate}', center: 'Filters: {filters}', right: 'Chartmaker {appVersion} · page {page} of {pages}' },
    pages: [
      { id: 'p1', items: [] },
      { id: 'p2', items: [] },
    ],
    ...over,
  };
}

/** A report without charts (exportable in Node). */
export function textReport(layout = reportLayout()): ReportExport {
  return {
    layout,
    title: 'Weekly hours report',
    pages: [
      {
        name: 'Summary',
        items: [
          { kind: 'text', cell: { x: 0, y: 0, w: 12, h: 1 }, text: 'Planned vs Actual — week {reportWeek}', variant: 'heading' },
          { kind: 'kpi', cell: { x: 0, y: 1, w: 3, h: 2 }, label: 'Actual hours', value: '12,345.6', delta: '+4.2 % vs last week', tone: 'positive' },
          { kind: 'kpi', cell: { x: 3, y: 1, w: 3, h: 2 }, label: 'Planned / Worked', value: '0.93', delta: '−0.02', tone: 'negative', caption: 'ratio of sums' },
          {
            kind: 'table',
            title: 'Hours by team',
            cell: { x: 6, y: 1, w: 6, h: 4 },
            columns: [{ label: 'Team' }, { label: 'Planned', align: 'right' }, { label: 'Actual', align: 'right' }],
            rows: Array.from({ length: 40 }, (_, i) => [String(610 + i), 1000 + i * 12.5, 990 + i * 13.25]),
          },
          { kind: 'text', cell: { x: 0, y: 3, w: 6, h: 2 }, text: 'Data date {dataDate}. Filters: {filters}.', variant: 'body' },
        ],
      },
      { name: 'Notes', orientation: 'portrait', items: [{ kind: 'text', cell: { x: 0, y: 0, w: 12, h: 2 }, text: 'Second page Ωμέγα', variant: 'subheading' }] },
    ],
  };
}

/** A report with chart items (browser only). */
export function chartReport(): ReportExport {
  const layout = reportLayout();
  return {
    layout,
    title: 'Chart report',
    pages: [
      { items: [{ kind: 'chart', title: 'Shaded gap', cell: { x: 0, y: 0, w: 8, h: 8 }, scene: shadedGapScene() }, { kind: 'kpi', cell: { x: 8, y: 0, w: 4, h: 2 }, label: 'Gap', value: '+52.0' }] },
      { items: [{ kind: 'chart', cell: { x: 0, y: 0, w: 12, h: 8 }, scene: fancyScene() }] },
    ],
  };
}

/** A true 3-D column chart with series on a depth axis, cylinders (ADR-0006). */
export function column3dScene(width = 480, height = 300): Scene {
  const spec: ChartSpec = { specVersion: 1, id: 'col3d', type: 'column3d', title: 'Hours by quarter and team', encodings: { x: 'quarter', y: 'hours', series: 'team' }, options: { threeD: { shape: 'cylinder' } } };
  return compileChart(spec, teamQuarters(), { width, height, theme: 'light', instanceId: 'col3d' }).scene;
}

/** A 3-D pie with an exploded slice and outside labels. */
export function pie3dScene(width = 480, height = 300): Scene {
  const spec: ChartSpec = {
    specVersion: 1,
    id: 'pie3d',
    type: 'pie3d',
    title: 'Hours by team',
    encodings: { x: 'team', y: 'hours', aggregate: 'sum' },
    series: [{ key: 'hours', points: [{ match: { x: '630' }, explosion: 15 }] }],
    dataLabels: { visible: true, contents: ['categoryName', 'percentage'], position: 'outsideEnd' },
  };
  return compileChart(spec, teamQuarters(), { width, height, theme: 'light', instanceId: 'pie3d' }).scene;
}

/** A report page with the 3-D charts (browser only). */
export function threeDReport(): ReportExport {
  return {
    layout: reportLayout(),
    title: '3-D charts',
    pages: [
      {
        items: [
          { kind: 'chart', title: '3-D column', cell: { x: 0, y: 0, w: 6, h: 6 }, scene: column3dScene() },
          { kind: 'chart', title: '3-D pie', cell: { x: 6, y: 0, w: 6, h: 6 }, scene: pie3dScene() },
        ],
      },
    ],
  };
}
