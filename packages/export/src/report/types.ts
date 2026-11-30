/**
 * The report model the PDF and PPTX exporters consume: a `ReportLayoutBody` (page setup, grid, header/footer) plus
 * already-evaluated pages whose items carry their content (a compiled chart scene, table rows, KPI values, text).
 * Items are positioned either by grid span (`cell`, same units as `ReportItem`) or by an explicit page box (`box`,
 * pt, origin top-left); both resolve through {@link pageGeometry} so exports match the on-screen preview.
 *
 * @packageDocumentation
 */
import type { PageOrientation, ReportLayoutBody, Scene } from '@chartmaker/contracts';
import type { Box } from '../util.js';
import { gridBox, pageGeometry } from './page.js';
import type { GridSpan } from './page.js';

/** Position of a report item: page box in pt, or a grid span. */
export interface ReportItemPosition {
  /** Page-coordinate box in points (origin top-left). Wins over `cell`. */
  box?: Box;
  /** Grid span (columns/rows of `layout.grid`). */
  cell?: GridSpan;
  /** Item id (for diagnostics). */
  id?: string;
  /** Caption drawn above the item. */
  title?: string;
}

/** A compiled chart (compile it at `box` size × {@link PX_PER_PT} for pixel-exact type sizes). */
export interface ReportChartItem extends ReportItemPosition {
  kind: 'chart';
  scene: Scene;
}

/** Column of a table item. */
export interface ReportTableColumn {
  label: string;
  align?: 'left' | 'center' | 'right';
  /** Relative width weight (default 1). */
  weight?: number;
}

/** A table cell value. Numbers are printed with thousands separators and ≤ 2 decimals unless pre-formatted. */
export type ReportCell = string | number | boolean | null;

/** A table (pivot / check register excerpt). Rows that do not fit are summarised as "… n more rows". */
export interface ReportTableItem extends ReportItemPosition {
  kind: 'table';
  columns: ReportTableColumn[];
  rows: ReportCell[][];
}

/** A KPI tile. */
export interface ReportKpiItem extends ReportItemPosition {
  kind: 'kpi';
  label: string;
  /** Formatted headline value. */
  value: string;
  /** Formatted delta (`+4.2 % vs last week`). */
  delta?: string;
  tone?: 'positive' | 'negative' | 'neutral';
  caption?: string;
}

/** A text block. `{dataDate}`-style fields are substituted. */
export interface ReportTextItem extends ReportItemPosition {
  kind: 'text';
  text: string;
  variant?: 'body' | 'heading' | 'subheading' | 'caption';
  align?: 'left' | 'center' | 'right';
}

/** Any report item. */
export type ReportExportItem = ReportChartItem | ReportTableItem | ReportKpiItem | ReportTextItem;

/** One evaluated page. */
export interface ReportExportPage {
  name?: string;
  /** Overrides the layout orientation for this page. */
  orientation?: PageOrientation;
  items: ReportExportItem[];
}

/** Colours used for non-chart items, headers and footers. */
export interface ReportStyle {
  text: string;
  muted: string;
  border: string;
  headerFill: string;
  positive: string;
  negative: string;
}

/** Default (light) report colours. */
export const DEFAULT_REPORT_STYLE: ReportStyle = {
  text: '#1f2937',
  muted: '#6b7280',
  border: '#d1d5db',
  headerFill: '#f3f4f6',
  positive: '#15803d',
  negative: '#b91c1c',
};

/** A report ready for export. */
export interface ReportExport {
  layout: ReportLayoutBody;
  pages: ReportExportPage[];
  /** Document title (default: the first page name or "Report"). */
  title?: string;
  style?: Partial<ReportStyle>;
}

/** Text sizes (pt) and weights per text variant. */
export const TEXT_VARIANTS: Record<NonNullable<ReportTextItem['variant']>, { size: number; weight: number; muted?: boolean }> = {
  heading: { size: 18, weight: 700 },
  subheading: { size: 13, weight: 600 },
  body: { size: 10, weight: 400 },
  caption: { size: 8, weight: 400, muted: true },
};

/** Page box (pt) of an item on page `pageIndex`. */
export function resolveItemBox(report: ReportExport, pageIndex: number, item: ReportItemPosition): Box {
  if (item.box) return item.box;
  const geom = pageGeometry(report.layout, pageIndex, report.pages[pageIndex]?.orientation);
  if (item.cell) return gridBox(geom, item.cell);
  return geom.grid;
}

/** Formats a table cell deterministically (`en-US` grouping, ≤ 2 decimals). */
export function formatCell(v: ReportCell): string {
  if (v === null || v === undefined) return '';
  if (typeof v === 'number') {
    if (!Number.isFinite(v)) return '';
    return v.toLocaleString('en-US', { maximumFractionDigits: 2 });
  }
  if (typeof v === 'boolean') return v ? 'Yes' : 'No';
  return v;
}

/** Height (pt) reserved for an item's title caption. */
export const ITEM_TITLE_PT = 14;
