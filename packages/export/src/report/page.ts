/**
 * Report page geometry shared by the PDF/PPTX exporters and the app's on-screen report preview, so the preview and
 * the exported pages use the same layout boxes. All values are PDF points (1 pt = 1/72 in), origin top-left.
 *
 * @packageDocumentation
 */
import type { HeaderFooterSpec, PageOrientation, PageSize, ReportLayoutBody } from '@chartmaker/contracts';
import type { Box } from '../util.js';

/** Points per millimetre. */
export const PT_PER_MM = 72 / 25.4;
/** CSS pixels per point (96 dpi / 72). */
export const PX_PER_PT = 96 / 72;

/** Portrait page sizes in points (Tabloid = 11 × 17 in). */
export const PAGE_SIZES_PT: Record<PageSize, { width: number; height: number }> = {
  Letter: { width: 612, height: 792 },
  A4: { width: 595.28, height: 841.89 },
  A3: { width: 841.89, height: 1190.55 },
  Tabloid: { width: 792, height: 1224 },
};

/** jsPDF format names. */
export const JSPDF_FORMATS: Record<PageSize, string> = { Letter: 'letter', A4: 'a4', A3: 'a3', Tabloid: 'tabloid' };

/** Millimetres → points. */
export function mmToPt(mm: number): number {
  return mm * PT_PER_MM;
}

/** Page size in points for a size and orientation. */
export function pageSizePt(size: PageSize, orientation: PageOrientation): { width: number; height: number } {
  const p = PAGE_SIZES_PT[size];
  return orientation === 'landscape' ? { width: p.height, height: p.width } : { ...p };
}

/** Default footer used when a report defines none, so every export carries its provenance. */
export const DEFAULT_FOOTER: HeaderFooterSpec = {
  left: '{datasetName} · Data date {dataDate}',
  center: 'Filters: {filters}',
  right: 'Chartmaker {appVersion} · Page {page} of {pages}',
  heightMm: 8,
};

/** Default header/footer band height (mm) when a spec gives none. */
export const DEFAULT_BAND_MM = 8;

/** The footer in effect for a layout (its own, or {@link DEFAULT_FOOTER}). */
export function effectiveFooter(layout: ReportLayoutBody): HeaderFooterSpec {
  return layout.footer ?? DEFAULT_FOOTER;
}

/** Computed geometry of one report page. */
export interface PageGeometry {
  size: PageSize;
  orientation: PageOrientation;
  width: number;
  height: number;
  /** Page minus margins. */
  content: Box;
  /** Header band at the top of the content box (height 0 when there is no header on this page). */
  header: Box;
  /** Footer band at the bottom of the content box. */
  footer: Box;
  /** Area the grid fills (content minus header and footer bands). */
  grid: Box;
  columnWidth: number;
  rowHeight: number;
  gutter: number;
}

const showsOn = (hf: HeaderFooterSpec | undefined, pageIndex: number): boolean =>
  !!hf && (pageIndex > 0 || hf.showOnFirstPage !== false) && !!(hf.left || hf.center || hf.right);

/** Geometry of page `pageIndex` (0-based) of a report layout. */
export function pageGeometry(layout: ReportLayoutBody, pageIndex = 0, orientationOverride?: PageOrientation): PageGeometry {
  const orientation = orientationOverride ?? layout.pages[pageIndex]?.orientation ?? layout.page.orientation;
  const { width, height } = pageSizePt(layout.page.size, orientation);
  const m = layout.page.marginsMm;
  const content: Box = {
    x: mmToPt(m.left),
    y: mmToPt(m.top),
    width: width - mmToPt(m.left + m.right),
    height: height - mmToPt(m.top + m.bottom),
  };
  const footerSpec = effectiveFooter(layout);
  const hH = showsOn(layout.header, pageIndex) ? mmToPt(layout.header?.heightMm ?? DEFAULT_BAND_MM) : 0;
  const fH = showsOn(footerSpec, pageIndex) ? mmToPt(footerSpec.heightMm ?? DEFAULT_BAND_MM) : 0;
  const header: Box = { x: content.x, y: content.y, width: content.width, height: hH };
  const footer: Box = { x: content.x, y: content.y + content.height - fH, width: content.width, height: fH };
  const grid: Box = { x: content.x, y: content.y + hH, width: content.width, height: Math.max(0, content.height - hH - fH) };
  const gutter = mmToPt(layout.grid.gutterMm);
  const cols = Math.max(1, layout.grid.columns);
  const rows = Math.max(1, layout.grid.rows);
  return {
    size: layout.page.size,
    orientation,
    width,
    height,
    content,
    header,
    footer,
    grid,
    columnWidth: (grid.width - gutter * (cols - 1)) / cols,
    rowHeight: (grid.height - gutter * (rows - 1)) / rows,
    gutter,
  };
}

/** A grid cell span (grid units, as in `ReportItem`). */
export interface GridSpan {
  x: number;
  y: number;
  w: number;
  h: number;
}

/** Page-coordinate box (pt) of a grid span on a page. Spans covering no cell get zero size. */
export function gridBox(geom: PageGeometry, span: GridSpan): Box {
  const { grid, columnWidth: cw, rowHeight: rh, gutter: g } = geom;
  return {
    x: grid.x + span.x * (cw + g),
    y: grid.y + span.y * (rh + g),
    width: Math.max(0, span.w * cw + Math.max(0, span.w - 1) * g),
    height: Math.max(0, span.h * rh + Math.max(0, span.h - 1) * g),
  };
}

/** Box (pt) of a report item on page `pageIndex` of `layout`. */
export function reportItemBox(layout: ReportLayoutBody, pageIndex: number, span: GridSpan): Box {
  return gridBox(pageGeometry(layout, pageIndex), span);
}
