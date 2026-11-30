/** Report layout helpers: page sizes, header/footer tokens, pagination (tested in model.test.ts). */
import type { PageOrientation, PageSize, ReportItem, ReportLayoutBody, ReportPage } from '@chartmaker/contracts';

/** Page sizes in millimetres (portrait). `Tabloid` = 11 × 17 in. */
export const PAGE_SIZES_MM: Record<PageSize, { w: number; h: number; label: string }> = {
  Letter: { w: 215.9, h: 279.4, label: 'Letter (8.5 × 11 in)' },
  A4: { w: 210, h: 297, label: 'A4' },
  A3: { w: 297, h: 420, label: 'A3' },
  Tabloid: { w: 279.4, h: 431.8, label: '11 × 17 in (Tabloid)' },
};

/** Page size in mm for a size and orientation. */
export function pageDims(size: PageSize, orientation: PageOrientation): { w: number; h: number } {
  const p = PAGE_SIZES_MM[size];
  return orientation === 'landscape' ? { w: p.h, h: p.w } : { w: p.w, h: p.h };
}

/** A new report (A4 landscape, 12 × 8 grid, header and footer with tokens). */
export function newReport(): ReportLayoutBody {
  return {
    page: { size: 'A4', orientation: 'landscape', marginsMm: { top: 15, right: 12, bottom: 15, left: 12 } },
    grid: { columns: 12, rows: 8, gutterMm: 4, snap: true },
    layoutMode: 'fixed',
    header: { left: '{datasetName}', center: 'Productivity report', right: 'Report week {reportWeek}', heightMm: 8 },
    footer: { left: 'Data date {dataDate} · Filters: {filters}', center: '', right: 'Page {page} of {pages} · Chartmaker {appVersion}', heightMm: 8 },
    pages: [{ id: 'page-1', name: 'Page 1', items: [] }],
  };
}

/** Values substituted into header/footer/text tokens. */
export interface TokenContext {
  dataDate?: string | undefined;
  reportWeek?: string | number | undefined;
  page: number;
  pages: number;
  datasetName?: string | undefined;
  filters?: string | undefined;
  appVersion: string;
}

/** Replaces `{dataDate}`, `{reportWeek}`, `{page}`, `{pages}`, `{datasetName}`, `{filters}`, `{appVersion}`. */
export function renderTokens(text: string, ctx: TokenContext): string {
  const map: Record<string, string> = {
    dataDate: ctx.dataDate ?? '–',
    reportWeek: ctx.reportWeek === undefined ? '–' : String(ctx.reportWeek),
    page: String(ctx.page),
    pages: String(ctx.pages),
    datasetName: ctx.datasetName ?? '–',
    filters: ctx.filters || 'none',
    appVersion: ctx.appVersion,
  };
  return text.replace(/\{(dataDate|reportWeek|page|pages|datasetName|filters|appVersion)\}/g, (_m, k: string) => map[k] ?? '');
}

/**
 * Pages as they print. `fixed`: each page as authored (items keep their grid positions). `flow`: items are laid out
 * top to bottom in authored order, a new page starts when the next item does not fit the grid's rows or at a
 * `pageBreak` item (page-break items themselves are not drawn).
 */
export function paginate(body: ReportLayoutBody): ReportPage[] {
  if (body.layoutMode !== 'flow') {
    return body.pages.map((p) => ({ ...p, items: p.items.filter((i) => i.kind !== 'pageBreak') }));
  }
  const all = body.pages.flatMap((p) => p.items);
  const out: ReportPage[] = [];
  let cur: ReportItem[] = [];
  let y = 0;
  const flush = (): void => {
    out.push({ id: `flow-${out.length + 1}`, name: `Page ${out.length + 1}`, items: cur });
    cur = [];
    y = 0;
  };
  for (const item of all) {
    if (item.kind === 'pageBreak') {
      flush();
      continue;
    }
    const h = Math.min(item.h, body.grid.rows);
    if (y + h > body.grid.rows && cur.length) flush();
    cur.push({ ...item, x: 0, y, w: item.w || body.grid.columns, h });
    y += h;
  }
  if (cur.length || out.length === 0) flush();
  return out;
}

/** Item rectangle in mm inside the page (margins and gutter applied). */
export function itemRectMm(body: ReportLayoutBody, item: Pick<ReportItem, 'x' | 'y' | 'w' | 'h'>, orientation?: PageOrientation): { x: number; y: number; w: number; h: number } {
  const page = pageDims(body.page.size, orientation ?? body.page.orientation);
  const m = body.page.marginsMm;
  const headerH = body.header?.heightMm ?? 0;
  const footerH = body.footer?.heightMm ?? 0;
  const innerW = page.w - m.left - m.right;
  const innerH = page.h - m.top - m.bottom - headerH - footerH;
  const g = body.grid.gutterMm;
  const cw = (innerW - g * (body.grid.columns - 1)) / body.grid.columns;
  const rh = (innerH - g * (body.grid.rows - 1)) / body.grid.rows;
  return {
    x: m.left + item.x * (cw + g),
    y: m.top + headerH + item.y * (rh + g),
    w: item.w * cw + Math.max(0, item.w - 1) * g,
    h: item.h * rh + Math.max(0, item.h - 1) * g,
  };
}
