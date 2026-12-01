/**
 * `Raw Data (Parsed)` – the PSR long table (A…Z) and its report side table (AD…AI) → `fact_psr`, the
 * report calendar and (optionally) `fact_weekly` rows with `source = 'psr-raw'` (Period Progress →
 * planned, Period Actual → actual). Columns are matched by header text, never by letter.
 *
 * @packageDocumentation
 */
import type {
  FactPsr,
  FactWeekly,
  PsrLevel,
  ReportCalendarEntry,
  TeamClass,
} from '@chartmaker/contracts';
import type { SheetData } from '../io/xlsx/sheet';
import { colToLetters } from '../io/xlsx/refs';
import { parseDateText, serialToIsoDate } from '../calendar/excel-serial';
import { parseReportWeekLabel, ReportCalendar } from '../calendar/report-calendar';
import { canonicalProject } from '../normalise/project';
import { classifySlot, emptyKindCounts, norm, type ParseContext, usedRange, lookup } from './context';

/** Long-table headers (normalised) → FactPsr property. */
const PSR_COLUMNS = {
  week: 'week',
  reportWeek: 'report week',
  reportDate: 'report date',
  ship: 'ship',
  shipName: 'ship name',
  level: 'level',
  categoryNo: 'category no',
  category: 'category',
  groupNo: 'group no',
  group: 'group',
  code: 'code',
  description: 'description',
  coordinator: 'coordinator',
  class: 'class',
  classBasis: 'class basis',
  budget: 'budget',
  pctComplete: '% comp',
  overallActual: 'overall actual',
  overallProgress: 'overall progress',
  overallProdPct: 'overall prod %',
  periodActual: 'period actual',
  periodProgress: 'period progress',
  periodProdPct: 'period prod %',
  source: 'source',
  derived: 'derived',
  note: 'note',
} as const;

type PsrCol = keyof typeof PSR_COLUMNS;

/** Headers that must be present for a sheet to be the PSR long table. */
export const PSR_REQUIRED_HEADERS = [
  'Week',
  'Report Week',
  'Report Date',
  'Ship',
  'Level',
  'Period Actual',
  'Period Progress',
];

/** Located PSR header. */
export interface PsrHeader {
  /** Header row. */
  row: number;
  /** Column per long-table field (1-based). */
  cols: Partial<Record<PsrCol, number>>;
  /** Last column of the contiguous long-table header. */
  lastCol: number;
  /** Side table columns, when present. */
  side?: {
    week: number;
    label: number;
    date?: number;
    ships?: number;
    codeRows?: number;
    recovered?: number;
  };
  /** Matched header texts (for detection evidence). */
  matched: string[];
}

/** Finds the PSR header in the first `maxScan` rows; `null` when the required headers are missing. */
export function findPsrHeader(sheet: SheetData, maxScan = 5): PsrHeader | null {
  for (let r = 1; r <= Math.min(maxScan, sheet.maxRow); r++) {
    const cols = sheet.rowColumns(r);
    if (cols.length < PSR_REQUIRED_HEADERS.length) continue;
    // contiguous run from the first non-blank header
    const first = cols.find((c) => !sheet.isBlank(r, c));
    if (first === undefined) continue;
    let c = first;
    const map: Partial<Record<PsrCol, number>> = {};
    const matched: string[] = [];
    const byText = new Map<string, PsrCol>(
      (Object.entries(PSR_COLUMNS) as [PsrCol, string][]).map(([k, v]) => [v, k]),
    );
    while (!sheet.isBlank(r, c)) {
      const t = sheet.text(r, c) ?? '';
      const key = byText.get(norm(t));
      if (key && map[key] === undefined) {
        map[key] = c;
        matched.push(t.trim());
      }
      c++;
    }
    const lastCol = c - 1;
    const ok = PSR_REQUIRED_HEADERS.every((h) => map[byText.get(norm(h))!] !== undefined);
    if (!ok) continue;
    const header: PsrHeader = { row: r, cols: map, lastCol, matched };
    // side table: a later run with Week + Report week
    for (const sc of cols) {
      if (sc <= lastCol + 1) continue;
      if (norm(sheet.text(r, sc)) === 'week' && norm(sheet.text(r, sc + 1)) === 'report week') {
        const side: NonNullable<PsrHeader['side']> = { week: sc, label: sc + 1 };
        for (let k = sc + 2; k < sc + 8; k++) {
          const t = norm(sheet.text(r, k));
          if (t === 'report date') side.date = k;
          else if (t.startsWith('ships with own page')) side.ships = k;
          else if (t === 'code rows') side.codeRows = k;
          else if (t.startsWith('recovered')) side.recovered = k;
        }
        header.side = side;
        break;
      }
    }
    return header;
  }
  return null;
}

const LEVELS: Record<string, PsrLevel> = {
  'yard total': 'Yard Total',
  category: 'Category',
  group: 'Group',
  code: 'Code',
};
const DEPTH: Record<PsrLevel, 0 | 1 | 2 | 3> = { 'Yard Total': 0, Category: 1, Group: 2, Code: 3 };

function toClass(s: string | null): TeamClass | null {
  switch (norm(s)) {
    case 'direct':
      return 'Direct';
    case 'indirect':
      return 'Indirect';
    case 'fixed price':
      return 'Fixed price';
    default:
      return null;
  }
}

/** Number of a numeric cell, or of numeric text; `null` otherwise. */
export function cellNumber(sheet: SheetData, row: number, col: number | undefined): number | null {
  if (col === undefined) return null;
  const v = sheet.value(row, col);
  if (typeof v === 'number') return v;
  if (typeof v === 'string' && sheet.type(row, col) === 'string') {
    const s = v.trim();
    if (s !== '' && /^[-+]?(\d+\.?\d*|\.\d+)([eE][-+]?\d+)?$/.test(s)) return Number(s);
  }
  return null;
}

/** Text of a cell (numbers as text), trimmed; `null` when blank. */
export function cellText(sheet: SheetData, row: number, col: number | undefined): string | null {
  if (col === undefined) return null;
  const t = sheet.text(row, col);
  if (t === null) return null;
  const s = t.trim();
  return s === '' ? null : s;
}

/** Result of parsing the PSR sheet. */
export interface PsrParseResult {
  /** `fact_psr` rows. */
  rows: FactPsr[];
  /** Report calendar (side table, else long-table labels). */
  calendar: ReportCalendar;
  /** `fact_weekly` rows built from Code rows (only when requested). */
  weekly: FactWeekly[];
}

/** Options for {@link parsePsrSheet}. */
export interface PsrParseOptions {
  /** Also emit `fact_weekly` rows (`source = 'psr-raw'`) from Code rows with a hull. */
  weekly: boolean;
}

/**
 * Parses the PSR long table. Rows with an unknown Level or without a report index are skipped (reported).
 */
export function parsePsrSheet(
  sheet: SheetData,
  header: PsrHeader,
  ctx: ParseContext,
  datasetId: string,
  opts: PsrParseOptions,
): PsrParseResult {
  const C = header.cols;
  const lastLetter = colToLetters(header.lastCol);
  const name = sheet.name;

  // ---- calendar --------------------------------------------------------------------------------
  const shipsByReport = new Map<number, Set<string>>();
  const labelByReport = new Map<number, { label: string; date: string | null; row: number }>();
  for (let r = header.row + 1; r <= sheet.maxRow; r++) {
    const idx = cellNumber(sheet, r, C.week);
    if (idx === null || !Number.isInteger(idx)) continue;
    const ship = cellText(sheet, r, C.ship);
    if (ship) {
      let s = shipsByReport.get(idx);
      if (!s) shipsByReport.set(idx, (s = new Set()));
      s.add(ship);
    }
    const prev = labelByReport.get(idx);
    const label = cellText(sheet, r, C.reportWeek);
    const date = dateText(sheet, r, C.reportDate);
    if (!prev && label) labelByReport.set(idx, { label, date, row: r });
    else if (prev && !prev.date && date) prev.date = date;
  }

  const entries: ReportCalendarEntry[] = [];
  let calSource: 'side-table' | 'long-table-labels' = 'long-table-labels';
  if (header.side) {
    const S = header.side;
    for (let r = header.row + 1; r <= sheet.maxRow; r++) {
      const idx = cellNumber(sheet, r, S.week);
      if (idx === null) {
        if (sheet.isBlank(r, S.week) && sheet.isBlank(r, S.label)) break;
        continue;
      }
      const label = cellText(sheet, r, S.label) ?? '';
      const weeks = parseReportWeekLabel(label);
      if (!weeks) {
        ctx.warn(
          'unparseable-report-week',
          'warning',
          `Report week label "${label}" cannot be read`,
          {
            ref: ctx.ref(name, `${colToLetters(S.label)}${r}`),
          },
        );
        continue;
      }
      const e: ReportCalendarEntry = {
        reportIndex: idx,
        reportWeekLabel: label,
        isoWeeks: weeks,
        reportDate: S.date ? dateText(sheet, r, S.date) : null,
        sourceRef: ctx.ref(
          name,
          `${colToLetters(S.week)}${r}:${colToLetters(S.recovered ?? S.codeRows ?? S.ships ?? S.date ?? S.label)}${r}`,
          r,
        ),
      };
      const ships = shipsByReport.get(idx);
      if (ships) e.ships = [...ships].sort();
      const cr = cellNumber(sheet, r, S.codeRows);
      if (cr !== null) e.codeRows = cr;
      const rr = cellNumber(sheet, r, S.recovered);
      if (rr !== null) e.recoveredRows = rr;
      entries.push(e);
    }
    if (entries.length > 0) calSource = 'side-table';
  }
  if (entries.length === 0) {
    for (const [idx, v] of [...labelByReport.entries()].sort((a, b) => a[0] - b[0])) {
      const weeks = parseReportWeekLabel(v.label);
      if (!weeks) {
        ctx.warn(
          'unparseable-report-week',
          'warning',
          `Report week label "${v.label}" cannot be read`,
          {
            ref: ctx.ref(name, `${colToLetters(C.reportWeek!)}${v.row}`),
          },
        );
        continue;
      }
      const e: ReportCalendarEntry = {
        reportIndex: idx,
        reportWeekLabel: v.label,
        isoWeeks: weeks,
        reportDate: v.date,
        sourceRef: ctx.ref(name, `A${v.row}:${lastLetter}${v.row}`, v.row),
      };
      const ships = shipsByReport.get(idx);
      if (ships) e.ships = [...ships].sort();
      entries.push(e);
    }
  }
  // cross-check long-table labels against the calendar
  const byIdx = new Map(entries.map((e) => [e.reportIndex, e]));
  for (const [idx, v] of labelByReport) {
    const e = byIdx.get(idx);
    if (e && norm(e.reportWeekLabel) !== norm(v.label)) {
      ctx.warn(
        'report-calendar-conflict',
        'warning',
        `Report ${idx}: long table says "${v.label}", side table says "${e.reportWeekLabel}"`,
        { key: String(idx), ref: ctx.ref(name, `B${v.row}`) },
      );
    }
  }
  const calendar = new ReportCalendar(entries, calSource);
  ctx.item({
    action: 'read',
    scope: 'table',
    description: `report calendar (${calSource === 'side-table' ? 'side table' : 'long-table labels'}), ${entries.length} reports`,
    sourceRef: entries[0]?.sourceRef ?? ctx.ref(name, 'A1'),
    count: entries.length,
  });

  // ---- long table --------------------------------------------------------------------------------
  const rows: FactPsr[] = [];
  const weekly: FactWeekly[] = [];
  const kindCounts = emptyKindCounts();
  const dupKeys = new Map<string, number>();
  let skipped = 0;
  let blankDates = 0;
  for (let r = header.row + 1; r <= sheet.maxRow; r++) {
    let any = false;
    for (let c = 1; c <= header.lastCol; c++) {
      if (!sheet.isBlank(r, c)) {
        any = true;
        break;
      }
    }
    if (!any) continue;
    const reportIndex = cellNumber(sheet, r, C.week);
    const levelText = cellText(sheet, r, C.level);
    const level = lookup(LEVELS, norm(levelText));
    if (reportIndex === null || !Number.isInteger(reportIndex) || !level) {
      skipped++;
      ctx.warn(
        'psr-row-skipped',
        'warning',
        'PSR rows without a report index or with an unknown Level were skipped',
        { ref: ctx.ref(name, `A${r}:${lastLetter}${r}`, r) },
      );
      continue;
    }
    const ship = cellText(sheet, r, C.ship) ?? '';
    const isAll = norm(ship) === 'all';
    let hull: string | null = null;
    if (!isAll && ship !== '') {
      const cp = canonicalProject(ship);
      hull = cp.canonical;
      if (!cp.recognised) {
        ctx.warn('unrecognised-project', 'warning', `Unrecognised ship code "${ship}"`, {
          key: ship,
          ref: ctx.ref(name, `${colToLetters(C.ship!)}${r}`),
        });
      }
    }
    const categoryNo = cellText(sheet, r, C.categoryNo);
    const category = cellText(sheet, r, C.category);
    const groupNo = cellText(sheet, r, C.groupNo);
    const code = cellText(sheet, r, C.code);
    const suffix = /\(\s*direct\s*\)/i.test(category ?? '')
      ? 'D'
      : /\(\s*indirect\s*\)/i.test(category ?? '')
        ? 'I'
        : '';
    const catKey = categoryNo ? `C${categoryNo}${suffix}` : 'C?';
    const groupKey = groupNo ? `${catKey}/G${groupNo}` : null;
    let nodeKey: string;
    let parentKey: string | null;
    switch (level) {
      case 'Yard Total':
        nodeKey = 'YT';
        parentKey = null;
        break;
      case 'Category':
        nodeKey = catKey;
        parentKey = 'YT';
        break;
      case 'Group':
        nodeKey = groupKey ?? `${catKey}/G?`;
        parentKey = catKey;
        break;
      default:
        nodeKey = `${groupKey ?? catKey}/${code ?? '?'}`;
        parentKey = groupKey ?? catKey;
    }
    const reportDate = dateText(sheet, r, C.reportDate);
    if (reportDate === null) blankDates++;
    const isoWeeks = calendar.isoWeeksOf(reportIndex);
    const isoWeek = isoWeeks[isoWeeks.length - 1] ?? '';
    const row: FactPsr = {
      datasetId,
      reportIndex,
      reportWeekLabel: cellText(sheet, r, C.reportWeek) ?? '',
      isoWeek,
      isoWeeksCovered: isoWeeks,
      reportDate,
      ship,
      hull,
      isAllShips: isAll,
      shipName: cellText(sheet, r, C.shipName),
      level,
      categoryNo,
      category,
      groupNo,
      group: cellText(sheet, r, C.group),
      code,
      description: cellText(sheet, r, C.description),
      coordinator: cellText(sheet, r, C.coordinator),
      class: toClass(cellText(sheet, r, C.class)),
      classBasis: cellText(sheet, r, C.classBasis),
      budget: cellNumber(sheet, r, C.budget),
      pctComplete: cellNumber(sheet, r, C.pctComplete),
      overallActual: cellNumber(sheet, r, C.overallActual),
      overallProgress: cellNumber(sheet, r, C.overallProgress),
      overallProdPct: cellNumber(sheet, r, C.overallProdPct),
      periodActual: cellNumber(sheet, r, C.periodActual),
      periodProgress: cellNumber(sheet, r, C.periodProgress),
      periodProdPct: cellNumber(sheet, r, C.periodProdPct),
      sourcePdf: cellText(sheet, r, C.source),
      derived: /^(yes|true|y|1)$/i.test(cellText(sheet, r, C.derived) ?? ''),
      note: cellText(sheet, r, C.note),
      levelDepth: DEPTH[level],
      nodeKey,
      parentKey,
      sourceRef: ctx.ref(name, `A${r}:${lastLetter}${r}`, r),
    };
    rows.push(row);
    if (level === 'Code') {
      const k = `${reportIndex}|${ship}|${code}`;
      dupKeys.set(k, (dupKeys.get(k) ?? 0) + 1);
    }
    for (const col of [C.periodActual, C.periodProgress]) {
      if (col !== undefined) kindCounts[classifySlot(sheet, r, col).kind]++;
    }
    if (opts.weekly && level === 'Code' && hull !== null && code !== null) {
      const p = classifySlot(sheet, r, C.periodProgress!);
      const a = classifySlot(sheet, r, C.periodActual!);
      const w: FactWeekly = {
        datasetId,
        source: 'psr-raw',
        hull,
        sourceProject: ship,
        team: code,
        workstream: row.description ? `${code} - ${row.description}` : code,
        isoWeek,
        isoWeeksCovered: isoWeeks,
        reportIndex,
        weekLabel: row.reportWeekLabel,
        position: reportIndex,
        planned: p.value,
        actual: a.value,
        isBlankPlanned: p.kind === 'blank',
        isBlankActual: a.kind === 'blank',
        rawPlanned: p.kind,
        rawActual: a.kind,
        isLabelPositionMismatch: false,
        sourceRef: ctx.ref(
          name,
          `${colToLetters(Math.min(C.periodActual!, C.periodProgress!))}${r}:${colToLetters(Math.max(C.periodActual!, C.periodProgress!))}${r}`,
          r,
        ),
      };
      if (p.text !== undefined) w.rawPlannedText = p.text;
      if (a.text !== undefined) w.rawActualText = a.text;
      weekly.push(w);
    }
  }
  // Code rows whose Group No has no Group row (derived 74/75 rows) hang directly under their category.
  const nodes = new Set(rows.map((p) => `${p.reportIndex}|${p.ship}|${p.nodeKey}`));
  for (const p of rows) {
    if (
      p.level !== 'Code' ||
      p.parentKey === null ||
      nodes.has(`${p.reportIndex}|${p.ship}|${p.parentKey}`)
    )
      continue;
    const cat = p.parentKey.split('/')[0]!;
    if (cat !== p.parentKey && nodes.has(`${p.reportIndex}|${p.ship}|${cat}`)) {
      p.parentKey = cat;
      p.nodeKey = `${cat}/${p.code ?? '?'}`;
    }
  }
  let dups = 0;
  for (const n of dupKeys.values()) if (n > 1) dups += n - 1;
  if (dups > 0) {
    ctx.warn(
      'duplicate-key',
      'info',
      'Code rows repeated for the same report × ship × code (e.g. 699 Direct + Indirect in reports 26–27); both kept',
      { count: dups },
    );
  }
  if (blankDates > 0) {
    ctx.warn(
      'blank-report-date',
      'info',
      'PSR rows without Report Date text; the report calendar date is used',
      { count: blankDates },
    );
  }
  ctx.sheet({
    sheet: name,
    role: 'psr-long-table',
    status: skipped > 0 ? 'partial' : 'read',
    usedRange: usedRange(sheet),
    rowsRead: rows.length,
    rowsSkipped: skipped,
    cellKindCounts: kindCounts,
  });
  ctx.item({
    action: 'read',
    scope: 'table',
    description: `PSR long table: ${rows.length} rows`,
    sourceRef: ctx.ref(name, `A${header.row}:${lastLetter}${sheet.maxRow}`),
    count: rows.length,
  });
  return { rows, calendar, weekly };
}

const dateCache = new Map<string, string | null>();

function dateText(sheet: SheetData, row: number, col: number | undefined): string | null {
  if (col === undefined) return null;
  const v = sheet.value(row, col);
  if (typeof v === 'number') return serialToIsoDate(v);
  if (typeof v === 'string') {
    let r = dateCache.get(v);
    if (r === undefined) {
      const s = parseDateText(v);
      r = s === null ? null : serialToIsoDate(s);
      if (dateCache.size > 5000) dateCache.clear();
      dateCache.set(v, r);
    }
    return r;
  }
  return null;
}
