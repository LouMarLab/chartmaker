/**
 * P6 query exports → `fact_assignment` (Query A: `Query2` / `P6_Data`) and `fact_history` (Query B:
 * `Query3` / `P6_History`). Columns are matched by header text (case-insensitive) – missing, extra and
 * reordered columns are reported; dates are decoded by column, never by number format; codes stay text.
 *
 * @packageDocumentation
 */
import type { FactAssignment, FactHistory, P6Status } from '@chartmaker/contracts';
import type { SheetData } from '../io/xlsx/sheet';
import { colToLetters } from '../io/xlsx/refs';
import { parseDateText } from '../calendar/excel-serial';
import { weekKeyOfSerial } from '../calendar/iso-week';
import { canonicalProject } from '../normalise/project';
import {
  expectedDepartment,
  familyPrefix,
  isDepartmentCode,
  isSixHundreds,
} from '../normalise/team';
import { norm, type ParseContext, usedRange, lookup } from './context';

/** Query A header (28 columns, A…AB) → FactAssignment property, in file order. */
export const ASSIGNMENT_HEADERS = [
  ['Project', 'project'],
  ['task_id', 'taskId'],
  ['taskrsrc_id', 'taskrsrcId'],
  ['Activity ID', 'activityId'],
  ['Activity Name', 'activityName'],
  ['Status', 'status'],
  ['Activity Type', 'activityType'],
  ['WBS', 'wbs'],
  ['Team', 'team'],
  ['Department', 'department'],
  ['Location', 'location'],
  ['Resource ID', 'resourceId'],
  ['Role', 'role'],
  ['Budget Hrs', 'budgetHrs'],
  ['Actual Hrs', 'actualHrs'],
  ['Remaining Hrs', 'remainingHrs'],
  ['Planned Start', 'plannedStart'],
  ['Planned Finish', 'plannedFinish'],
  ['Actual Start', 'actualStart'],
  ['Actual Finish', 'actualFinish'],
  ['Remaining Start', 'remainingStart'],
  ['Remaining Finish', 'remainingFinish'],
  ['Early Start', 'earlyStart'],
  ['Early Finish', 'earlyFinish'],
  ['Late Finish', 'lateFinish'],
  ['Total Float Hrs', 'totalFloatHrs'],
  ['Calendar Hrs/Week', 'calendarHrsPerWeek'],
  ['Data Date', 'dataDate'],
] as const;

/** Query B header (8 columns, A…H). */
export const HISTORY_HEADERS = [
  ['Project', 'project'],
  ['Project Group', 'projectGroup'],
  ['Period Name', 'periodName'],
  ['Period Start', 'periodStart'],
  ['Period End', 'periodEnd'],
  ['Team', 'team'],
  ['Actual Hrs', 'actualHrs'],
  ['Activities Worked', 'activitiesWorked'],
] as const;

type AsgKey = (typeof ASSIGNMENT_HEADERS)[number][1];
type HistKey = (typeof HISTORY_HEADERS)[number][1];

const ASG_DATES: AsgKey[] = [
  'plannedStart',
  'plannedFinish',
  'actualStart',
  'actualFinish',
  'remainingStart',
  'remainingFinish',
  'earlyStart',
  'earlyFinish',
  'lateFinish',
  'dataDate',
];

/** Header match result. */
export interface HeaderMap<K extends string> {
  /** Header row (1 unless a title row precedes it). */
  row: number;
  /** Column per field. */
  cols: Partial<Record<K, number>>;
  /** Expected headers not found. */
  missing: string[];
  /** Header cells that are not part of the query. */
  extra: string[];
  /** `true` when the found columns are not in the expected order. */
  reordered: boolean;
  /** Header texts matched. */
  matched: string[];
}

/** `true` when `row` contains both header texts (case-insensitive). */
export function rowHasHeaders(sheet: SheetData, row: number, headers: string[]): boolean {
  const have = new Set(sheet.rowColumns(row).map((c) => norm(sheet.text(row, c))));
  return headers.every((h) => have.has(norm(h)));
}

/** Locates a header row with the `required` texts in the first `maxScan` rows and maps `spec`. */
export function mapHeader<K extends string>(
  sheet: SheetData,
  spec: readonly (readonly [string, K])[],
  required: string[],
  maxScan = 5,
): HeaderMap<K> | null {
  for (let r = 1; r <= Math.min(maxScan, sheet.maxRow); r++) {
    if (!rowHasHeaders(sheet, r, required)) continue;
    const byText = new Map<string, K>(spec.map(([h, k]) => [norm(h), k]));
    const cols: Partial<Record<K, number>> = {};
    const extra: string[] = [];
    const matched: string[] = [];
    for (const c of sheet.rowColumns(r)) {
      const t = sheet.text(r, c);
      if (t === null || t.trim() === '') continue;
      const k = byText.get(norm(t));
      if (k !== undefined && cols[k] === undefined) {
        cols[k] = c;
        matched.push(t.trim());
      } else extra.push(t.trim());
    }
    const missing = spec.filter(([, k]) => cols[k] === undefined).map(([h]) => h);
    const found = spec.map(([, k]) => cols[k]).filter((c): c is number => c !== undefined);
    const reordered = found.some((c, i) => i > 0 && c < found[i - 1]!);
    return { row: r, cols, missing, extra, reordered, matched };
  }
  return null;
}

/** Required headers that identify Query A / Query B (DATA_DICTIONARY §5). */
export const ASSIGNMENT_SIGNATURE = ['taskrsrc_id', 'Remaining Hrs'];
/** @see ASSIGNMENT_SIGNATURE */
export const HISTORY_SIGNATURE = ['Period Start', 'Activities Worked'];

function reportHeader<K extends string>(ctx: ParseContext, sheet: string, h: HeaderMap<K>): void {
  if (h.missing.length > 0) {
    ctx.warn(
      'missing-column',
      'warning',
      `${sheet}: missing column(s) ${h.missing.join(', ')} (read as blank)`,
      {
        key: sheet,
        ref: ctx.ref(sheet, `A${h.row}`),
      },
    );
  }
  if (h.extra.length > 0) {
    ctx.warn('extra-column', 'info', `${sheet}: extra column(s) ${h.extra.join(', ')} ignored`, {
      key: sheet,
    });
  }
  if (h.reordered) {
    ctx.warn(
      'reordered-columns',
      'info',
      `${sheet}: columns are in a different order (matched by header)`,
      {
        key: sheet,
      },
    );
  }
}

/** Number of a numeric cell (numeric text accepted), else null. */
function num(sheet: SheetData, r: number, c: number | undefined): number | null {
  if (c === undefined) return null;
  const v = sheet.value(r, c);
  if (typeof v === 'number') return v;
  if (typeof v === 'string') {
    const s = v.trim();
    if (s !== '' && /^[-+]?(\d+\.?\d*|\.\d+)([eE][-+]?\d+)?$/.test(s)) return Number(s);
  }
  return null;
}

/** Text of a cell (numbers stringified – codes stay text), trimmed; null when blank. */
function txt(sheet: SheetData, r: number, c: number | undefined): string | null {
  if (c === undefined) return null;
  const t = sheet.text(r, c);
  if (t === null) return null;
  const s = t.trim();
  return s === '' ? null : s;
}

interface DateStats {
  unformatted: number;
  textDates: number;
  bad: number;
}

/** Date cell → serial (number as is, date text parsed); counts General-format and text dates. */
function date(
  sheet: SheetData,
  r: number,
  c: number | undefined,
  stats: DateStats,
  date1904: boolean,
): number | null {
  if (c === undefined) return null;
  const v = sheet.value(r, c);
  if (typeof v === 'number') {
    if (!sheet.isDateFormatted(r, c)) stats.unformatted++;
    return date1904 ? v + 1462 : v;
  }
  if (typeof v === 'string') {
    if (v.trim() === '') return null;
    const s = parseDateText(v);
    if (s === null) stats.bad++;
    else stats.textDates++;
    return s;
  }
  return null;
}

/** Rows of a P6 sheet that hold any value in the mapped columns. */
function dataRows(sheet: SheetData, headerRow: number, cols: number[]): number[] {
  const out: number[] = [];
  for (let r = headerRow + 1; r <= sheet.maxRow; r++) {
    for (const c of cols) {
      if (!sheet.isBlank(r, c)) {
        out.push(r);
        break;
      }
    }
  }
  return out;
}

function reportDates(ctx: ParseContext, sheet: string, stats: DateStats): void {
  if (stats.unformatted > 0) {
    ctx.warn(
      'date-without-format',
      'info',
      `${sheet}: date cells without a date number format (decoded by column header)`,
      { key: sheet, count: stats.unformatted },
    );
  }
  if (stats.textDates > 0) {
    ctx.warn('date-as-text', 'info', `${sheet}: dates stored as text were parsed`, {
      key: sheet,
      count: stats.textDates,
    });
  }
  if (stats.bad > 0) {
    ctx.warn('unreadable-date', 'warning', `${sheet}: date cells that could not be read (blank)`, {
      key: sheet,
      count: stats.bad,
    });
  }
}

const STATUS: Record<string, P6Status> = {
  'not started': 'Not Started',
  'in progress': 'In Progress',
  completed: 'Completed',
};

/** Splits a WBS path into levels: the project prefix (it contains a dot) first, then the dot-split rest. */
export function wbsLevels(wbs: string, project: string): string[] {
  if (project !== '' && wbs.startsWith(`${project}.`)) {
    return [project, ...wbs.slice(project.length + 1).split('.')];
  }
  if (wbs === project) return [project];
  return wbs.split('.');
}

/** Result of parsing assignments. */
export interface AssignmentParseResult {
  rows: FactAssignment[];
  /** Data date (max serial) of the pull. */
  dataDate: number | null;
  /** Per row: the Team cell was stored as a number (rebalancing data check 3). */
  teamNumeric: Uint8Array;
}

/** Parses a Query A sheet. */
export function parseAssignmentsSheet(
  sheet: SheetData,
  header: HeaderMap<AsgKey>,
  ctx: ParseContext,
  datasetId: string,
  date1904: boolean,
): AssignmentParseResult {
  const name = sheet.name;
  const C = header.cols;
  reportHeader(ctx, name, header);
  const mapped = Object.values(C) as number[];
  const lastLetter = colToLetters(Math.max(...mapped));
  const rowsIdx = dataRows(sheet, header.row, mapped);
  const stats: DateStats = { unformatted: 0, textDates: 0, bad: 0 };
  const rows: FactAssignment[] = [];
  const teamNumeric = new Uint8Array(rowsIdx.length);
  const dataDates = new Map<number, number>();
  let skipped = 0;
  const seenIds = new Map<number, number>();
  for (const r of rowsIdx) {
    const project = txt(sheet, r, C.project) ?? '';
    const team = txt(sheet, r, C.team) ?? '';
    if (project === '' && team === '' && num(sheet, r, C.taskrsrcId) === null) {
      skipped++;
      continue;
    }
    if (C.team !== undefined && sheet.type(r, C.team) === 'number') teamNumeric[rows.length] = 1;
    const cp = canonicalProject(project);
    if (!cp.recognised) {
      ctx.warn('unrecognised-project', 'warning', `Unrecognised project code "${project}"`, {
        key: project,
        ref: ctx.ref(name, `${colToLetters(C.project ?? 1)}${r}`),
      });
    }
    const statusText = txt(sheet, r, C.status) ?? '';
    const status = lookup(STATUS, norm(statusText));
    if (!status) {
      ctx.warn('unknown-status', 'warning', `Unknown status "${statusText}" (kept as text)`, {
        key: statusText,
        ref: ctx.ref(name, `${colToLetters(C.status ?? 6)}${r}`),
      });
    }
    const d: Partial<Record<AsgKey, number | null>> = {};
    for (const k of ASG_DATES) d[k] = date(sheet, r, C[k], stats, date1904);
    const budgetHrs = num(sheet, r, C.budgetHrs) ?? 0;
    const actualHrs = num(sheet, r, C.actualHrs) ?? 0;
    const remainingHrs = num(sheet, r, C.remainingHrs) ?? 0;
    const totalFloatHrs = num(sheet, r, C.totalFloatHrs);
    const calendarHrsPerWeek = num(sheet, r, C.calendarHrsPerWeek);
    const dataDate = d.dataDate ?? null;
    if (dataDate !== null) dataDates.set(dataDate, (dataDates.get(dataDate) ?? 0) + 1);
    const eac = actualHrs + remainingHrs;
    const wbs = txt(sheet, r, C.wbs) ?? '';
    const activityName = txt(sheet, r, C.activityName) ?? '';
    const bracket = /\[([^\]]*)\]\s*$/.exec(activityName);
    const rs = d.remainingStart ?? null;
    const rf = d.remainingFinish ?? null;
    const pf = d.plannedFinish ?? null;
    const taskrsrcId = num(sheet, r, C.taskrsrcId) ?? NaN;
    if (Number.isFinite(taskrsrcId)) seenIds.set(taskrsrcId, (seenIds.get(taskrsrcId) ?? 0) + 1);
    const row: FactAssignment = {
      datasetId,
      project,
      hull: cp.canonical,
      isCopy: cp.isCopy,
      taskId: num(sheet, r, C.taskId) ?? NaN,
      taskrsrcId,
      activityId: txt(sheet, r, C.activityId) ?? '',
      activityName,
      status: status ?? (statusText as P6Status),
      activityType: txt(sheet, r, C.activityType) ?? '',
      wbs,
      team,
      department: txt(sheet, r, C.department),
      location: txt(sheet, r, C.location),
      resourceId: txt(sheet, r, C.resourceId),
      role: txt(sheet, r, C.role),
      budgetHrs,
      actualHrs,
      remainingHrs,
      plannedStart: d.plannedStart ?? null,
      plannedFinish: pf,
      actualStart: d.actualStart ?? null,
      actualFinish: d.actualFinish ?? null,
      remainingStart: rs,
      remainingFinish: rf,
      earlyStart: d.earlyStart ?? null,
      earlyFinish: d.earlyFinish ?? null,
      lateFinish: d.lateFinish ?? null,
      totalFloatHrs,
      calendarHrsPerWeek,
      dataDate: dataDate ?? NaN,
      eac,
      growthPct: budgetHrs === 0 ? null : eac / budgetHrs - 1,
      vac: budgetHrs - eac,
      floatWeeks:
        totalFloatHrs === null
          ? null
          : totalFloatHrs /
            (calendarHrsPerWeek && calendarHrsPerWeek > 0 ? calendarHrsPerWeek : 40),
      isOverdue: rs !== null && dataDate !== null && Math.floor(rs) <= Math.floor(dataDate) + 1,
      isFirstWeek: rf !== null && dataDate !== null && rf < dataDate + 1 + 7,
      family: familyPrefix(team),
      expectedDepartment: expectedDepartment(team),
      isSixHundreds: isSixHundreds(team),
      isDepartmentCode: isDepartmentCode(team),
      wbsLevels: wbsLevels(wbs, project),
      nameBracketCode: bracket ? bracket[1]!.trim() : null,
      remainingDurationDays: rs !== null && rf !== null ? Math.floor(rf) - Math.floor(rs) : null,
      slippageDays: rf !== null && pf !== null ? Math.floor(rf) - Math.floor(pf) : null,
      sourceRef: ctx.ref(name, `A${r}:${lastLetter}${r}`, r),
    };
    rows.push(row);
  }
  reportDates(ctx, name, stats);
  let dup = 0;
  for (const n of seenIds.values()) if (n > 1) dup += n - 1;
  if (dup > 0) {
    ctx.warn('duplicate-key', 'warning', `${name}: taskrsrc_id is not unique`, {
      key: name,
      count: dup,
    });
  }
  if (dataDates.size > 1) {
    ctx.warn(
      'multiple-data-dates',
      'warning',
      `${name}: rows carry ${dataDates.size} different data dates; the latest is used`,
      {
        key: name,
      },
    );
  }
  const numericTeams = teamNumeric.reduce((n, v) => n + v, 0);
  if (numericTeams > 0) {
    ctx.warn(
      'team-stored-as-number',
      'warning',
      `${name}: Team cells stored as numbers (read as text)`,
      {
        key: name,
        count: numericTeams,
      },
    );
  }
  ctx.sheet({
    sheet: name,
    role: 'p6-assignments',
    status: header.missing.length > 0 || skipped > 0 ? 'partial' : 'read',
    usedRange: usedRange(sheet),
    rowsRead: rows.length,
    rowsSkipped: skipped,
  });
  ctx.item({
    action: 'read',
    scope: 'table',
    description: `P6 assignments (${name}): ${rows.length} rows`,
    sourceRef: ctx.ref(name, `A${header.row}:${lastLetter}${sheet.maxRow}`),
    count: rows.length,
  });
  const dd = dataDates.size > 0 ? Math.max(...dataDates.keys()) : null;
  return { rows, dataDate: dd, teamNumeric: teamNumeric.subarray(0, rows.length) };
}

/** Options for history parsing. */
export interface HistoryOptions {
  /** Data date (serial) of the same pull, for `isAfterDataDate`; `null` → false. */
  dataDate: number | null;
  /** Counted-hull matcher (raw project → counted). */
  isCounted: (project: string) => boolean;
}

/** Parses a Query B sheet. */
export function parseHistorySheet(
  sheet: SheetData,
  header: HeaderMap<HistKey>,
  ctx: ParseContext,
  datasetId: string,
  date1904: boolean,
  opts: HistoryOptions,
): FactHistory[] {
  const name = sheet.name;
  const C = header.cols;
  reportHeader(ctx, name, header);
  const mapped = Object.values(C) as number[];
  const lastLetter = colToLetters(Math.max(...mapped));
  const stats: DateStats = { unformatted: 0, textDates: 0, bad: 0 };
  const rows: FactHistory[] = [];
  let skipped = 0;
  const keys = new Set<string>();
  let dupKeys = 0;
  for (const r of dataRows(sheet, header.row, mapped)) {
    const project = txt(sheet, r, C.project) ?? '';
    const team = txt(sheet, r, C.team) ?? '';
    const periodStart = date(sheet, r, C.periodStart, stats, date1904);
    if (project === '' || periodStart === null) {
      skipped++;
      ctx.warn(
        'history-row-skipped',
        'warning',
        `${name}: rows without Project or Period Start were skipped`,
        {
          key: name,
          ref: ctx.ref(name, `A${r}:${lastLetter}${r}`, r),
        },
      );
      continue;
    }
    const periodEnd = date(sheet, r, C.periodEnd, stats, date1904) ?? periodStart + 6;
    const cp = canonicalProject(project);
    if (!cp.recognised) {
      ctx.warn('unrecognised-project', 'warning', `Unrecognised project code "${project}"`, {
        key: project,
        ref: ctx.ref(name, `${colToLetters(C.project ?? 1)}${r}`),
      });
    }
    const k = `${project}|${periodStart}|${team}`;
    if (keys.has(k)) dupKeys++;
    else keys.add(k);
    rows.push({
      datasetId,
      project,
      hull: cp.canonical,
      isCopy: cp.isCopy,
      projectGroup: txt(sheet, r, C.projectGroup) ?? '',
      periodName: txt(sheet, r, C.periodName) ?? '',
      periodStart,
      periodEnd,
      isoWeek: weekKeyOfSerial(periodStart),
      team,
      actualHrs: num(sheet, r, C.actualHrs) ?? 0,
      activitiesWorked: num(sheet, r, C.activitiesWorked) ?? 0,
      family: familyPrefix(team),
      isCountedHull: opts.isCounted(project),
      isAfterDataDate: opts.dataDate !== null && periodStart > opts.dataDate,
      isDepartmentCode: isDepartmentCode(team),
      isSixHundreds: isSixHundreds(team),
      sourceRef: ctx.ref(name, `A${r}:${lastLetter}${r}`, r),
    });
  }
  reportDates(ctx, name, stats);
  if (dupKeys > 0) {
    ctx.warn('duplicate-key', 'warning', `${name}: Project + Period Start + Team is not unique`, {
      key: name,
      count: dupKeys,
    });
  }
  ctx.sheet({
    sheet: name,
    role: 'p6-history',
    status: header.missing.length > 0 || skipped > 0 ? 'partial' : 'read',
    usedRange: usedRange(sheet),
    rowsRead: rows.length,
    rowsSkipped: skipped,
  });
  ctx.item({
    action: 'read',
    scope: 'table',
    description: `P6 weekly history (${name}): ${rows.length} rows`,
    sourceRef: ctx.ref(name, `A${header.row}:${lastLetter}${sheet.maxRow}`),
    count: rows.length,
  });
  return rows;
}

/**
 * Content rule (H-04b/H-08): for each project, the share of its history rows (Period Start, Team,
 * Actual Hrs, Activities Worked) that occur identically in another project. Returns, per project, the
 * best match with share ≥ `threshold`.
 */
export function historyDuplicates(
  rows: readonly FactHistory[],
  threshold = 0.99,
): Map<string, { of: string; share: number }[]> {
  const byTuple = new Map<string, string[]>();
  const count = new Map<string, number>();
  for (const r of rows) {
    const k = `${r.periodStart}|${r.team}|${r.actualHrs}|${r.activitiesWorked}`;
    const list = byTuple.get(k);
    if (list) list.push(r.project);
    else byTuple.set(k, [r.project]);
    count.set(r.project, (count.get(r.project) ?? 0) + 1);
  }
  const shared = new Map<string, Map<string, number>>();
  for (const list of byTuple.values()) {
    if (list.length < 2) continue;
    const uniq = [...new Set(list)];
    for (const a of uniq) {
      let m = shared.get(a);
      if (!m) shared.set(a, (m = new Map()));
      for (const b of uniq) if (a !== b) m.set(b, (m.get(b) ?? 0) + 1);
    }
  }
  const out = new Map<string, { of: string; share: number }[]>();
  for (const [a, m] of shared) {
    const n = count.get(a) ?? 1;
    const matches = [...m.entries()]
      .map(([b, k]) => ({ of: b, share: k / n }))
      .filter((x) => x.share >= threshold)
      .sort((x, y) => y.share - x.share || (x.of < y.of ? -1 : 1));
    if (matches.length > 0) out.set(a, matches);
  }
  return out;
}
