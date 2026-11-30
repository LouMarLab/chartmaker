/**
 * The workbook's own (hidden) `610-690 Review` sheet → `structure.pva.reviewSheet`: headline KPIs,
 * the 62 ratings and every table as found (for PVA-38 "rebuilt vs workbook"). The checks package
 * rebuilds the Review live; this only records what the file says.
 *
 * @packageDocumentation
 */
import type { PvaWorkbookStructure, ReviewTableRow } from '@chartmaker/contracts';
import type { SheetData } from '../io/xlsx/sheet';
import { cellRef } from '../io/xlsx/refs';
import { norm, type ParseContext, usedRange } from './context';

type ReviewSheet = NonNullable<PvaWorkbookStructure['reviewSheet']>;

/** Table kinds recognised by their header cells. */
const TABLE_HEADERS: { name: string; col: number; first: string; second: string }[] = [
  { name: 'sheets', col: 1, first: 'sheet', second: 'scope' },
  { name: 'scodes', col: 1, first: 's-code', second: 'coverage' },
  { name: 'workstreams', col: 1, first: 'sheet', second: 'team / workstream' },
  { name: 'weekly', col: 1, first: 'week', second: 'planned hrs' },
  { name: 'negativePairs', col: 8, first: 'sheet', second: 'team / workstream' },
];

function cellValue(sheet: SheetData, r: number, c: number): number | string | null {
  const v = sheet.value(r, c);
  if (v === null) return null;
  if (typeof v === 'boolean') return v ? 'TRUE' : 'FALSE';
  return v;
}

/** `true` when a sheet looks like the Review (title cell mentions data confidence / its header rows exist). */
export function looksLikeReview(sheet: SheetData): boolean {
  for (let r = 1; r <= Math.min(sheet.maxRow, 60); r++) {
    if (norm(sheet.text(r, 1)) === 'sheet' && norm(sheet.text(r, 2)) === 'team / workstream')
      return true;
  }
  return false;
}

/** Reads the Review sheet. */
export function parseReviewSheet(sheet: SheetData, ctx: ParseContext): ReviewSheet {
  const tables: Record<string, ReviewTableRow[]> = {};
  const headline: Record<string, number | string | null> = {};
  const ratings: ReviewSheet['ratings'] = [];

  for (let r = 1; r <= sheet.maxRow; r++) {
    for (const t of TABLE_HEADERS) {
      if (norm(sheet.text(r, t.col)) !== t.first || norm(sheet.text(r, t.col + 1)) !== t.second)
        continue;
      if (tables[t.name]) continue;
      // header cells: contiguous from t.col
      const headers: { col: number; text: string }[] = [];
      for (let c = t.col; c <= sheet.maxCol; c++) {
        const h = sheet.text(r, c);
        if (h === null || h.trim() === '') break;
        headers.push({ col: c, text: h.trim() });
      }
      const rows: ReviewTableRow[] = [];
      for (let rr = r + 1; rr <= sheet.maxRow; rr++) {
        if (sheet.isBlank(rr, t.col) && sheet.isBlank(rr, t.col + 1)) break;
        const values: Record<string, number | string | null> = {};
        for (const h of headers) values[h.text] = cellValue(sheet, rr, h.col);
        rows.push({ row: rr, values });
      }
      tables[t.name] = rows;
    }
  }

  // Headline: a row of labels (PLANNED HOURS …) directly above a row of numbers in the first rows.
  for (let r = 1; r <= Math.min(10, sheet.maxRow); r++) {
    for (const c of sheet.rowColumns(r)) {
      const label = sheet.string(r, c);
      const v = sheet.value(r + 1, c);
      if (label && typeof v === 'number') headline[label.trim()] = v;
    }
  }
  // Narrative texts used by the golden checks (timing sentence, slot audit).
  for (let r = 1; r <= sheet.maxRow; r++) {
    const t = sheet.string(r, 1);
    if (!t) continue;
    if (/^TIMING\s*\|/i.test(t.trim())) headline.timingText = t;
    if (/^Numeric-slot inspection/i.test(t.trim())) headline.auditText = t;
  }
  const totals = tables.workstreams;
  if (totals && totals.length > 0) {
    const after = totals[totals.length - 1]!.row + 1;
    for (const c of sheet.rowColumns(after)) {
      const v = sheet.number(after, c);
      if (v !== null) headline[`total:${cellRef(after, c)}`] = v;
    }
  }

  // Ratings from the workstream table.
  const wsRows = tables.workstreams ?? [];
  const wsHeaderRow = wsRows.length > 0 ? wsRows[0]!.row - 1 : -1;
  let ratingCol = -1;
  if (wsHeaderRow > 0) {
    for (const c of sheet.rowColumns(wsHeaderRow)) {
      if (norm(sheet.text(wsHeaderRow, c)) === 'data confidence') ratingCol = c;
    }
  }
  for (const row of wsRows) {
    const sheetName = row.values['Sheet'];
    const ws = row.values['Team / workstream'];
    if (ratingCol < 0 || ws === null || ws === undefined) continue;
    const rating = sheet.text(row.row, ratingCol);
    if (rating === null) continue;
    ratings.push({
      sheet: sheetName === null || sheetName === undefined ? '' : String(sheetName),
      workstream: String(ws),
      rating: rating.trim(),
      cell: cellRef(row.row, ratingCol),
    });
  }

  ctx.sheet({
    sheet: sheet.name,
    role: 'pva-review',
    status: 'read',
    usedRange: usedRange(sheet),
    rowsRead: Object.values(tables).reduce((n, t) => n + t.length, 0),
    rowsSkipped: 0,
    reason: 'read as reference values only; the Review is rebuilt live by the checks',
  });
  ctx.item({
    action: 'read',
    scope: 'sheet',
    description: `sheet ${sheet.name}: ${ratings.length} ratings, ${Object.keys(tables).length} tables (reference values for PVA-38)`,
    sourceRef: ctx.ref(sheet.name, usedRange(sheet) ?? 'A1'),
  });
  return { ratings, headline, tables };
}
