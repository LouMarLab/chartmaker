/**
 * `readUpload` – the pure entry point from file bytes to {@link DatasetBundle}s: open the workbook with the
 * own reader, detect the kind, run the parsers, build the dimensions and the parse report.
 *
 * One file can yield several datasets (`Rebalancing Dataset Queries.xlsx` → Query2 assignments + Query3
 * history). The Rebalancing workbook yields **one** dataset of kind `rebalancing-workbook` that carries
 * `fact_assignment`, `fact_history` and `rebalancing_inputs` (one P6 pull plus its levers). Consumers
 * should pick bundles by the tables they carry, not only by kind.
 *
 * @packageDocumentation
 */
import type {
  CanonicalTables,
  DatasetBundle,
  DatasetKind,
  DetectionEvidence,
  FactAssignment,
  FactHistory,
  FactPsr,
  FactWeekly,
  IsoWeekKey,
  ParseReport,
  PvaWorkbookStructure,
  RebalancingWorkbookInputs,
  SheetRole,
  TableRowCounts,
  WorkbookChart,
} from '@chartmaker/contracts';
import { openWorkbook, type WorkbookReader } from './io/xlsx/workbook';
import { detectWorkbook, type Detection } from './detect';
import { ParseContext } from './parse/context';
import { parsePsrSheet } from './parse/psr';
import { parseTeamSheet } from './parse/pva-team-sheet';
import { looksLikeReview, parseReviewSheet } from './parse/pva-review';
import { historyDuplicates, parseAssignmentsSheet, parseHistorySheet } from './parse/p6';
import { parseRebalancingInputs } from './parse/rebalancing-inputs';
import { defaultReportCalendar, type ReportCalendar } from './calendar/report-calendar';
import { buildDimWeek } from './calendar/index';
import { serialToIsoDate } from './calendar/excel-serial';
import { weekKeyOfSerial } from './calendar/iso-week';
import { DEFAULT_COUNTED_HULLS, makeCountedMatcher } from './normalise/project';
import { buildDimProject, buildDimWbs, projectLookup, TeamMasterBuilder } from './model/dims';
import { Fnv1a, fnv1a } from './util/hash';

/** Options of {@link readUpload}. Only `uploadedAt` is required. */
export interface ReadUploadOptions {
  /** Upload time (ISO date-time) supplied by the caller – engines never read the clock. */
  uploadedAt: string;
  /** Emit both-blank PvA slots after the last reported week too (default false). */
  dense?: boolean;
  /** Also build `fact_weekly` from PSR Code rows (default: true for `psr-raw`, false for `pva-workbook`). */
  psrWeekly?: boolean;
  /** Data date (Excel serial) for a history-only upload (`isAfterDataDate`); default: none. */
  dataDate?: number | null;
  /** Hulls counted in capacity history (raw P6 short names); default: the workbook list. */
  countedHulls?: readonly string[];
}

/** A parsed dataset plus engine-side extras that are not part of the contract. */
export interface ParsedDataset {
  bundle: DatasetBundle;
  /** Per `fact_assignment` row: the Team cell was stored as a number (rebalancing data check 3). */
  teamNumeric?: Uint8Array;
}

/** Thrown when a file cannot be read or is not a known layout; carries the failed parse report. */
export class UnrecognisedFileError extends Error {
  readonly report: ParseReport;
  constructor(message: string, report: ParseReport) {
    super(message);
    this.name = 'UnrecognisedFileError';
    this.report = report;
  }
}

const KIND_LABEL: Record<DatasetKind, string> = {
  'pva-workbook': 'Planned vs Actual',
  'psr-raw': 'PSR extract',
  'p6-assignments': 'P6 assignments',
  'p6-history': 'P6 history',
  'rebalancing-workbook': 'Rebalancing workbook',
};

/** FNV-1a over every 4th byte plus the length (an id seed, not a security hash). */
function hashBytes(bytes: Uint8Array): string {
  let h = 0x811c9dc5 ^ bytes.length;
  for (let i = 0; i < bytes.length; i += 4) {
    h ^= bytes[i]!;
    h = Math.imul(h, 0x01000193);
  }
  return (h >>> 0).toString(16).padStart(8, '0');
}

function failedReport(fileName: string, error: string): ParseReport {
  return { fileName, status: 'failed', sheets: [], items: [], warnings: [], rowCounts: {}, error };
}

/**
 * Reads one uploaded file into dataset bundles (pure; deterministic for the same bytes, name and
 * `uploadedAt`). Throws {@link UnrecognisedFileError} when the file is not a readable workbook of a
 * known layout.
 */
export function readUpload(
  bytes: Uint8Array,
  fileName: string,
  opts: ReadUploadOptions,
): DatasetBundle[] {
  return readUploadDetailed(bytes, fileName, opts).map((p) => p.bundle);
}

/**
 * A clear rejection reason for common non-workbook uploads (CSV/text, legacy .xls, PDF), or `null`. Decided by
 * extension and magic bytes; the caller only uses it when the file is not a ZIP.
 */
export function describeNonWorkbook(bytes: Uint8Array, fileName: string): string | null {
  const ext = /\.([a-z0-9]+)$/i.exec(fileName)?.[1]?.toLowerCase() ?? '';
  const b = (i: number): number => bytes[i] ?? -1;
  if (b(0) === 0xd0 && b(1) === 0xcf && b(2) === 0x11 && b(3) === 0xe0) return 'Legacy Excel 97–2003 (.xls) files are not supported: open the file in Excel and save it as .xlsx.';
  if (b(0) === 0x25 && b(1) === 0x50 && b(2) === 0x44 && b(3) === 0x46) return 'PDF files are not supported: upload the .xlsx workbook or P6 export.';
  if (ext === 'csv' || ext === 'tsv' || ext === 'txt') return `${ext.toUpperCase()} files are not supported: export the query or sheet as an Excel workbook (.xlsx) and upload that.`;
  return null;
}

/** {@link readUpload} plus engine-side extras. */
export function readUploadDetailed(
  bytes: Uint8Array,
  fileName: string,
  opts: ReadUploadOptions,
): ParsedDataset[] {
  let wb: WorkbookReader;
  // Say what the file is when it is clearly not a workbook (n4): every .xlsx starts with the ZIP magic "PK".
  const notZip = bytes.length < 4 || bytes[0] !== 0x50 || bytes[1] !== 0x4b;
  const kind = describeNonWorkbook(bytes, fileName);
  if (notZip && kind) throw new UnrecognisedFileError(kind, failedReport(fileName, kind));
  try {
    wb = openWorkbook(bytes);
  } catch (e) {
    const msg = `Not a readable .xlsx workbook: ${(e as Error).message}`;
    throw new UnrecognisedFileError(msg, failedReport(fileName, msg));
  }
  const det = detectWorkbook(wb);
  if (!det.kind || !det.evidence) {
    wb.release?.();
    const msg = det.reason ?? 'Unrecognised workbook layout';
    const report = failedReport(fileName, msg);
    report.sheets = wb.sheets.map((s) => ({
      sheet: s.name,
      role: 'unknown' as SheetRole,
      status: 'skipped' as const,
      rowsRead: 0,
      rowsSkipped: 0,
      reason: 'layout not recognised',
    }));
    throw new UnrecognisedFileError(msg, report);
  }
  const base: Base = {
    fileName,
    fileSize: bytes.length,
    uploadedAt: opts.uploadedAt,
    rawHash: hashBytes(bytes),
    wb,
    det,
    opts,
  };
  let out: ParsedDataset[];
  switch (det.kind) {
    case 'pva-workbook':
    case 'psr-raw':
      out = [readPva(base, det.kind)];
      break;
    case 'rebalancing-workbook':
      out = [readRebalancing(base)];
      break;
    default:
      out = readP6Files(base);
  }
  wb.release?.();
  return out;
}

interface Base {
  fileName: string;
  fileSize: number;
  uploadedAt: string;
  rawHash: string;
  wb: WorkbookReader;
  det: Detection;
  opts: ReadUploadOptions;
}

function datasetId(b: Base, kind: DatasetKind, part: string): string {
  return `${kind}-${b.rawHash}-${fnv1a(`${b.uploadedAt}|${b.fileName}|${part}`)}`;
}

/** Records roles for sheets the chosen parser does not read. */
function skipOtherSheets(b: Base, ctx: ParseContext, read: Set<string>): void {
  for (const s of b.wb.sheets) {
    if (read.has(s.name)) continue;
    const name = s.name;
    let role: SheetRole = 'unknown';
    let reasonCode = 'unknown-sheet';
    let reason = 'not part of a known layout';
    if (/^productivity report$/i.test(name)) {
      role = 'pva-productivity-report';
      reasonCode = 'layout-only';
      reason = 'static labels only (no data, no charts) – rebuilt as a built-in report template';
    } else if (/dashboard/i.test(name)) {
      role = 'pva-dashboard';
      reasonCode = 'charts-only';
      reason = 'chart copies only – rebuilt as a built-in dashboard';
    } else if (/project cumulative data$/i.test(name)) {
      role = 'pva-project-cumulative';
      reasonCode = 'recomputed';
      reason =
        'cumulative and shaded-gap helper rows are recomputed from the team sheets (cached values stale/missing)';
      const n = b.wb.sheet(name).uncachedFormulaCount();
      if (n > 0) {
        ctx.warn(
          'uncached-formula',
          'info',
          `${name}: ${n} formula cells without a cached value (recomputed by the app)`,
          {
            key: name,
            count: n,
          },
        );
      }
    } else if (/review/i.test(name)) {
      role = 'pva-review';
      reasonCode = 'not-applicable';
      reason = 'review sheet not recognised';
    } else if (
      ['results', 'bottlenecks', '600 rebalance', 'trades', 'capacity'].includes(name.toLowerCase())
    ) {
      role = 'rebalancing-output';
      reasonCode = 'recomputed';
      reason = 'model output – recomputed by the rebalance package (golden reference only)';
    } else if (/^p6_queries$/i.test(name)) {
      role = 'p6-queries-doc';
      reasonCode = 'documentation';
      reason = 'SQL and field documentation (no data)';
    } else if (/^directions$/i.test(name)) {
      role = 'directions';
      reasonCode = 'help-text';
      reason = 'how-to text – reused in the in-app help';
    }
    if (s.kind === 'chartsheet') {
      reasonCode = 'charts-only';
      reason = 'chart sheet (no cells)';
    }
    ctx.sheet({ sheet: name, role, status: 'skipped', rowsRead: 0, rowsSkipped: 0, reason });
    ctx.skip('sheet', `sheet ${name}`, reasonCode, reason, ctx.ref(name, 'A1'));
  }
}

function rowCounts(t: CanonicalTables): TableRowCounts {
  const c: TableRowCounts = {};
  if (t.fact_weekly) c.fact_weekly = t.fact_weekly.length;
  if (t.fact_psr) c.fact_psr = t.fact_psr.length;
  if (t.fact_assignment) c.fact_assignment = t.fact_assignment.length;
  if (t.fact_history) c.fact_history = t.fact_history.length;
  c.dim_team = t.dim_team.length;
  c.dim_project = t.dim_project.length;
  c.dim_week = t.dim_week.length;
  if (t.dim_wbs) c.dim_wbs = t.dim_wbs.length;
  if (t.rebalancing_inputs) c.rebalancing_inputs = 1;
  return c;
}

function fingerprint(t: CanonicalTables): string {
  const h = new Fnv1a();
  for (const r of t.fact_weekly ?? [])
    h.add(`${r.workstream}|${r.hull}|${r.reportIndex}|${r.planned}|${r.actual};`);
  for (const r of t.fact_psr ?? [])
    h.add(`${r.reportIndex}|${r.ship}|${r.nodeKey}|${r.periodActual}|${r.periodProgress};`);
  for (const r of t.fact_assignment ?? []) {
    h.add(
      `${r.taskrsrcId}|${r.status}|${r.team}|${r.budgetHrs}|${r.actualHrs}|${r.remainingHrs}|${r.remainingStart}|${r.remainingFinish}|${r.activityName};`,
    );
  }
  for (const r of t.fact_history ?? [])
    h.add(`${r.project}|${r.periodStart}|${r.team}|${r.actualHrs}|${r.activitiesWorked};`);
  return h.hex();
}

function finalize(
  b: Base,
  ctx: ParseContext,
  kind: DatasetKind,
  id: string,
  name: string,
  tables: CanonicalTables,
  structure: DatasetBundle['structure'],
  detection: DetectionEvidence,
  extra: Pick<DatasetBundle['meta'], 'dataDate' | 'reportWeekRange' | 'isoWeekRange'>,
): DatasetBundle {
  const order = new Map(b.wb.sheets.map((s) => [s.name, s.index]));
  ctx.sheets.sort((x, y) => (order.get(x.sheet) ?? 0) - (order.get(y.sheet) ?? 0));
  const counts = rowCounts(tables);
  const warnings = ctx.warnings();
  const meta: DatasetBundle['meta'] = {
    id,
    name,
    kind,
    fileName: b.fileName,
    fileSize: b.fileSize,
    uploadedAt: b.uploadedAt,
    rowCounts: counts,
    detection,
    sheets: b.wb.sheetNames(),
    contentHash: fingerprint(tables),
  };
  if (extra.dataDate) meta.dataDate = extra.dataDate;
  if (extra.reportWeekRange) meta.reportWeekRange = extra.reportWeekRange;
  if (extra.isoWeekRange) meta.isoWeekRange = extra.isoWeekRange;
  const report: ParseReport = {
    datasetId: id,
    fileName: b.fileName,
    kind,
    detection,
    status: warnings.some((w) => w.level !== 'info') ? 'ok-with-warnings' : 'ok',
    sheets: ctx.sheets,
    items: ctx.items,
    warnings,
    rowCounts: counts,
  };
  if (extra.dataDate) report.dataDate = extra.dataDate;
  if (extra.reportWeekRange) report.reportWeekRange = extra.reportWeekRange;
  if (extra.isoWeekRange) report.isoWeekRange = extra.isoWeekRange;
  return { meta, tables, structure, report };
}

// ---- PvA workbook / PSR extract ------------------------------------------------------------------

function readPva(b: Base, kind: 'pva-workbook' | 'psr-raw'): ParsedDataset {
  const { wb, det } = b;
  const ctx = new ParseContext(b.fileName);
  const id = datasetId(b, kind, 'workbook');
  const read = new Set<string>();
  const psrWeekly = b.opts.psrWeekly ?? kind === 'psr-raw';

  let psrRows: FactPsr[] = [];
  let weekly: FactWeekly[] = [];
  let calendar: ReportCalendar | null = null;
  if (det.psr) {
    const res = parsePsrSheet(wb.sheet(det.psr.sheet), det.psr.header, ctx, id, {
      weekly: psrWeekly,
    });
    read.add(det.psr.sheet);
    psrRows = res.rows;
    weekly = res.weekly;
    if (res.calendar.entries.length > 0) calendar = res.calendar;
  }
  if (!calendar) {
    calendar = defaultReportCalendar();
    ctx.warn(
      'default-report-calendar',
      'warning',
      'No PSR report calendar in the file: report N is mapped with the built-in calendar (report 1 = 2025-W52 + 2026-W01)',
    );
  }

  const structure: PvaWorkbookStructure = {
    blocks: [],
    reportCalendar: [...calendar.entries],
    kpiCells: [],
  };
  const reportsWithData = new Set<number>();
  const teamRows: FactWeekly[] = [];
  if (kind === 'pva-workbook') {
    for (const name of det.teamSheets) {
      const res = parseTeamSheet(wb.sheet(name), ctx, id, calendar, {
        dense: b.opts.dense ?? false,
      });
      read.add(name);
      for (const r of res.rows) teamRows.push(r);
      structure.blocks.push(...res.blocks);
      structure.kpiCells.push(...res.kpiCells);
      for (const i of res.reportsWithData) reportsWithData.add(i);
    }
    structure.charts = chartInventory(wb, det.teamSheets);
    const review = wb.sheets.find((s) => /review/i.test(s.name) && s.kind === 'worksheet');
    if (review) {
      const sh = wb.sheet(review.name);
      if (looksLikeReview(sh)) {
        structure.reviewSheet = parseReviewSheet(sh, ctx);
        read.add(review.name);
      }
    }
  }
  skipOtherSheets(b, ctx, read);
  for (const r of psrRows) reportsWithData.add(r.reportIndex);
  const factWeekly = teamRows.concat(weekly);

  const tm = new TeamMasterBuilder();
  tm.addWeekly(factWeekly, kind);
  tm.addPsr(psrRows, kind);
  const shipNames = new Map<string, string>();
  const raws = new Set<string>();
  for (const r of psrRows) {
    if (r.hull && r.shipName) shipNames.set(r.hull, r.shipName);
    if (!r.isAllShips && r.ship !== '') raws.add(r.ship);
  }
  for (const r of factWeekly) raws.add(r.sourceProject);
  const weeks = new Set<IsoWeekKey>();
  for (const r of factWeekly) for (const w of r.isoWeeksCovered) weeks.add(w);
  for (const r of psrRows) for (const w of r.isoWeeksCovered) weeks.add(w);
  for (const e of calendar.entries) for (const w of e.isoWeeks) weeks.add(w);

  const tables: CanonicalTables = {
    dim_team: tm.build(),
    dim_project: buildDimProject({
      raws,
      shipNames,
      isCounted: makeCountedMatcher(b.opts.countedHulls ?? DEFAULT_COUNTED_HULLS),
    }),
    dim_week: buildDimWeek(weeks, calendar),
  };
  if (kind === 'pva-workbook' || factWeekly.length > 0) tables.fact_weekly = factWeekly;
  if (det.psr) tables.fact_psr = psrRows;

  const idx = [...reportsWithData].sort((x, y) => x - y);
  const first = idx[0];
  const last = idx[idx.length - 1];
  const extra: Pick<DatasetBundle['meta'], 'dataDate' | 'reportWeekRange' | 'isoWeekRange'> = {};
  if (first !== undefined && last !== undefined) {
    extra.reportWeekRange = { first, last };
    extra.isoWeekRange = { first: calendar.isoWeeksOf(first)[0]!, last: calendar.isoWeekOf(last)! };
    const end = calendar.periodEnd(last);
    if (end) extra.dataDate = end;
  }
  const label = extra.reportWeekRange
    ? ` · reports ${extra.reportWeekRange.first}–${extra.reportWeekRange.last}`
    : '';
  return {
    bundle: finalize(
      b,
      ctx,
      kind,
      id,
      `${KIND_LABEL[kind]}${label} (${b.fileName})`,
      tables,
      { pva: structure },
      det.evidence!,
      extra,
    ),
  };
}

// ---- P6 ------------------------------------------------------------------------------------------

interface P6Tables {
  assignments?: { rows: FactAssignment[]; teamNumeric: Uint8Array; dataDate: number | null };
  history?: FactHistory[];
  inputs?: RebalancingWorkbookInputs;
}

function p6Tables(
  b: Base,
  ctx: ParseContext,
  kind: DatasetKind,
  p: P6Tables,
  countedList: readonly string[],
): CanonicalTables {
  const tm = new TeamMasterBuilder();
  if (p.inputs && p.inputs.tradeFamilies.length > 0) {
    tm.setFamilyNames(Object.fromEntries(p.inputs.tradeFamilies.map((f) => [f.code, f.name])));
  }
  const asg = p.assignments?.rows;
  const hist = p.history;
  if (asg) tm.addAssignments(asg, kind);
  if (hist) tm.addHistory(hist, kind);
  const raws = new Set<string>();
  for (const r of asg ?? []) raws.add(r.project);
  for (const r of hist ?? []) raws.add(r.project);
  const dups = hist ? historyDuplicates(hist) : undefined;
  const dimProject = buildDimProject({
    raws,
    isCounted: makeCountedMatcher(countedList),
    ...(dups ? { duplicates: dups } : {}),
  });
  const lookup = projectLookup(dimProject);
  for (const r of asg ?? []) {
    const d = lookup.get(r.project);
    if (d) r.isCopy = d.isCopy;
  }
  for (const r of hist ?? []) {
    const d = lookup.get(r.project);
    if (!d) continue;
    r.isCopy = d.isCopy;
    if (d.duplicateOf) r.duplicateOf = d.duplicateOf;
  }
  const dupProjects = dimProject.filter((d) => d.duplicateOf);
  if (dupProjects.length > 0) {
    ctx.warn(
      'duplicate-project-history',
      'info',
      `Projects whose history rows are ≥ 99 % identical to another project: ${dupProjects.map((d) => `${d.aliases[0]} → ${d.duplicateOf}`).join('; ')}`,
      { count: dupProjects.length },
    );
  }
  const weeks: IsoWeekKey[] = [];
  for (const r of hist ?? []) weeks.push(r.isoWeek);
  if (asg && asg.length > 0) {
    let min = Infinity;
    let max = -Infinity;
    for (const r of asg) {
      for (const v of [
        r.plannedStart,
        r.plannedFinish,
        r.actualStart,
        r.actualFinish,
        r.remainingStart,
        r.remainingFinish,
        r.dataDate,
      ]) {
        if (v === null || !Number.isFinite(v)) continue;
        if (v < min) min = v;
        if (v > max) max = v;
      }
    }
    if (Number.isFinite(min)) weeks.push(weekKeyOfSerial(min), weekKeyOfSerial(max));
  }
  const tables: CanonicalTables = {
    dim_team: tm.build(),
    dim_project: dimProject,
    dim_week: buildDimWeek(weeks),
  };
  if (asg) {
    tables.fact_assignment = asg;
    tables.dim_wbs = buildDimWbs(asg);
  }
  if (hist) tables.fact_history = hist;
  if (p.inputs) tables.rebalancing_inputs = p.inputs;
  return tables;
}

function p6Extra(
  p: P6Tables,
  dataDate: number | null,
): Pick<DatasetBundle['meta'], 'dataDate' | 'isoWeekRange'> {
  const extra: Pick<DatasetBundle['meta'], 'dataDate' | 'isoWeekRange'> = {};
  if (dataDate !== null) extra.dataDate = serialToIsoDate(dataDate);
  if (p.history && p.history.length > 0) {
    let first = p.history[0]!.isoWeek;
    let last = first;
    for (const r of p.history) {
      if (r.isoWeek < first) first = r.isoWeek;
      if (r.isoWeek > last) last = r.isoWeek;
    }
    extra.isoWeekRange = { first, last };
  }
  return extra;
}

function readRebalancing(b: Base): ParsedDataset {
  const { wb, det } = b;
  const kind: DatasetKind = 'rebalancing-workbook';
  const ctx = new ParseContext(b.fileName);
  const id = datasetId(b, kind, 'workbook');
  const read = new Set<string>();
  const inputs = parseRebalancingInputs(wb.sheet(det.inputsSheet!), ctx, wb.date1904);
  read.add(det.inputsSheet!);
  const countedList =
    inputs.countedHulls.length > 0
      ? inputs.countedHulls
      : (b.opts.countedHulls ?? DEFAULT_COUNTED_HULLS);
  const p: P6Tables = { inputs };
  const a = det.assignments[0];
  if (a) {
    p.assignments = parseAssignmentsSheet(wb.sheet(a.sheet), a.header, ctx, id, wb.date1904);
    read.add(a.sheet);
  } else {
    ctx.warn('missing-p6-table', 'warning', 'No embedded P6 assignments table (P6_Data) found');
  }
  const dataDate = p.assignments?.dataDate ?? b.opts.dataDate ?? null;
  const h = det.history[0];
  if (h) {
    p.history = parseHistorySheet(wb.sheet(h.sheet), h.header, ctx, id, wb.date1904, {
      dataDate,
      isCounted: makeCountedMatcher(countedList),
    });
    read.add(h.sheet);
  } else {
    ctx.warn('missing-p6-table', 'warning', 'No embedded P6 history table (P6_History) found');
  }
  skipOtherSheets(b, ctx, read);
  const tables = p6Tables(b, ctx, kind, p, countedList);
  const extra = p6Extra(p, dataDate);
  const out: ParsedDataset = {
    bundle: finalize(
      b,
      ctx,
      kind,
      id,
      `${KIND_LABEL[kind]}${extra.dataDate ? ` · data date ${extra.dataDate}` : ''} (${b.fileName})`,
      tables,
      {},
      det.evidence!,
      extra,
    ),
  };
  if (p.assignments) out.teamNumeric = p.assignments.teamNumeric;
  return out;
}

function readP6Files(b: Base): ParsedDataset[] {
  const { wb, det } = b;
  const out: ParsedDataset[] = [];
  const countedList = b.opts.countedHulls ?? DEFAULT_COUNTED_HULLS;
  const allRead = new Set<string>([
    ...det.assignments.map((x) => x.sheet),
    ...det.history.map((x) => x.sheet),
  ]);
  let sharedDataDate: number | null = null;
  let first = true;
  for (const a of det.assignments) {
    const kind: DatasetKind = 'p6-assignments';
    const ctx = new ParseContext(b.fileName);
    const id = datasetId(b, kind, a.sheet);
    const res = parseAssignmentsSheet(wb.sheet(a.sheet), a.header, ctx, id, wb.date1904);
    sharedDataDate ??= res.dataDate;
    if (first) skipOtherSheets(b, ctx, allRead);
    first = false;
    const p: P6Tables = { assignments: res };
    const tables = p6Tables(b, ctx, kind, p, countedList);
    const extra = p6Extra(p, res.dataDate);
    const evidence: DetectionEvidence = {
      ...det.evidence!,
      kind,
      matchedSheets: [a.sheet],
      matchedHeaders: a.header.matched,
    };
    out.push({
      bundle: finalize(
        b,
        ctx,
        kind,
        id,
        `${KIND_LABEL[kind]} – ${a.sheet}${extra.dataDate ? ` · data date ${extra.dataDate}` : ''} (${b.fileName})`,
        tables,
        {},
        evidence,
        extra,
      ),
      teamNumeric: res.teamNumeric,
    });
  }
  for (const h of det.history) {
    const kind: DatasetKind = 'p6-history';
    const ctx = new ParseContext(b.fileName);
    const id = datasetId(b, kind, h.sheet);
    const dataDate = sharedDataDate ?? b.opts.dataDate ?? null;
    if (dataDate === null) {
      ctx.warn(
        'no-data-date',
        'info',
        'No data date in this upload: "after data date" flags are set once an assignments dataset of the same pull is loaded',
      );
    }
    const rows = parseHistorySheet(wb.sheet(h.sheet), h.header, ctx, id, wb.date1904, {
      dataDate,
      isCounted: makeCountedMatcher(countedList),
    });
    if (first) skipOtherSheets(b, ctx, allRead);
    first = false;
    const p: P6Tables = { history: rows };
    const tables = p6Tables(b, ctx, kind, p, countedList);
    const extra = p6Extra(p, dataDate);
    const evidence: DetectionEvidence = {
      ...det.evidence!,
      kind,
      rule: 'header:Period Start+Activities Worked',
      matchedSheets: [h.sheet],
      matchedHeaders: h.header.matched,
    };
    out.push({
      bundle: finalize(
        b,
        ctx,
        kind,
        id,
        `${KIND_LABEL[kind]} – ${h.sheet}${extra.isoWeekRange ? ` · ${extra.isoWeekRange.first}…${extra.isoWeekRange.last}` : ''} (${b.fileName})`,
        tables,
        {},
        evidence,
        extra,
      ),
    });
  }
  return out;
}

/**
 * The workbook's chart inventory (PVA-33) with dashboard bands: on sheets that are not team sheets (TEMP
 * Dashboard), a chart's band is the nearest text label at or above its top row in column A (`610`, `620`, `Cumu` …).
 * `undefined` when the reader cannot inventory charts.
 */
function chartInventory(wb: WorkbookReader, teamSheets: readonly string[]): WorkbookChart[] | undefined {
  if (!wb.charts) return undefined;
  let items: ReturnType<NonNullable<WorkbookReader['charts']>>;
  try {
    items = wb.charts();
  } catch {
    return undefined;
  }
  const team = new Set(teamSheets);
  const bands = new Map<string, { row: number; label: string }[]>();
  const bandsOf = (sheet: string): { row: number; label: string }[] => {
    let b = bands.get(sheet);
    if (!b) {
      b = [];
      if (wb.hasSheet(sheet)) {
        const sh = wb.sheet(sheet);
        for (const r of sh.rowNumbers()) {
          const t = sh.text(r, 1)?.trim();
          if (t) b.push({ row: r, label: t });
        }
      }
      bands.set(sheet, b);
    }
    return b;
  };
  return items.map(({ fromRow, ...c }) => {
    if (team.has(c.sheet) || fromRow <= 0) return c;
    let band: string | undefined;
    for (const b of bandsOf(c.sheet)) if (b.row <= fromRow) band = b.label;
    return band ? { ...c, band } : c;
  });
}
