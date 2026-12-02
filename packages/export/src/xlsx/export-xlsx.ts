/**
 * Excel export with ExcelJS 4.4.0 (research E §5.1): the filtered tidy data, optional pivot summaries "as shown",
 * the check register with source references and the rebalancing scenario tables. Every sheet gets number formats
 * (hours `#,##0.0`, ratios `0.00`, shares `0.0%`, dates `yyyy-mm-dd`), a styled frozen header row, column widths
 * and an autofilter; an "Export info" sheet, core properties and custom document properties (JSZip post-process)
 * carry the provenance. Dates are written as Excel serials (no time-zone shift); team codes stay text.
 *
 * @packageDocumentation
 */
import type { CheckResult, ExportRowsResult, FieldUnit, QueryResult, ScenarioResult, SemanticFieldType, SourceRef } from '@chartmaker/contracts';
import type ExcelJS from 'exceljs';
import { filtersText, provenanceKeywords, provenanceRecord } from '../meta.js';
import type { ExportMeta } from '../meta.js';
import { addCustomProps } from '../ooxml/custom-props.js';
import { DATE_FORMAT, numberFormatFor, UNIT_FORMATS } from './formats.js';

/** Optional metadata for a data column. */
export interface XlsxColumnMeta {
  /** Column name as in `ExportRowsResult.columns`. */
  name: string;
  /** Header text (default: the name). */
  label?: string;
  type?: SemanticFieldType;
  unit?: FieldUnit;
  /** Explicit Excel number format. */
  numFmt?: string;
  /** Column width in characters. */
  width?: number;
}

/** A pivot summary as shown in the app. */
export interface XlsxPivot {
  title: string;
  result: QueryResult;
}

/** Input of {@link exportXlsx}. */
export interface XlsxExportInput {
  /** The currently filtered rows (tidy). */
  data: ExportRowsResult;
  /** Column metadata (types, units, formats); inferred from values and names when absent. */
  columns?: XlsxColumnMeta[];
  /** Name of the data sheet (default `Data`). */
  dataSheetName?: string;
  /** Pivot summaries (one sheet each). */
  pivots?: (QueryResult | XlsxPivot)[];
  /** Check results → "Check register" sheet. */
  checks?: CheckResult[];
  /** Check id → display name. */
  checkNames?: Record<string, string>;
  /** Rebalancing scenario → "Scenario …" sheets. */
  scenario?: ScenarioResult;
  meta: ExportMeta;
}

type Cell = string | number | boolean | null | Date;

/** Column of a generated sheet. */
interface SheetColumn {
  header: string;
  numFmt?: string;
  width?: number;
}

const HEADER_FILL = 'FF2A6FDB';
const MAX_TEXT = 32_767;

/** Sanitises an Excel sheet name (≤ 31 chars, no `[]:*?/\`), unique within `used`. */
export function sheetName(raw: string, used: Set<string>): string {
  const base = (raw.replace(/[[\]:*?/\\]/g, ' ').replace(/\s+/g, ' ').trim() || 'Sheet').slice(0, 31).replace(/^'|'$/g, '');
  let name = base;
  for (let i = 2; used.has(name.toLowerCase()); i++) {
    const suffix = ` (${i})`;
    name = `${base.slice(0, 31 - suffix.length)}${suffix}`;
  }
  used.add(name.toLowerCase());
  return name;
}

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;

/** Excel serial (1900 system) of a UTC date. */
export function isoToSerial(iso: string): number {
  const [y, m, d] = iso.split('-').map(Number) as [number, number, number];
  return Date.UTC(y, m - 1, d) / 86_400_000 + 25_569;
}

function dateCell(v: Cell): Cell {
  if (typeof v === 'string' && ISO_DATE.test(v)) return isoToSerial(v);
  if (typeof v === 'number' && v > 1e7) return v / 86_400_000 + 25_569; // epoch ms
  if (v instanceof Date) return v.getTime() / 86_400_000 + 25_569;
  return v;
}

function cleanText(v: Cell): Cell {
  return typeof v === 'string' && v.length > MAX_TEXT ? `${v.slice(0, MAX_TEXT - 1)}…` : v;
}

function display(v: Cell, numFmt?: string): string {
  if (v === null || v === undefined) return '';
  if (typeof v === 'number') {
    if (numFmt === DATE_FORMAT) return 'yyyy-mm-dd'; // width estimate only
    if (numFmt?.includes('%')) return `${(v * 100).toFixed(1)}%`;
    return v.toLocaleString('en-US', { maximumFractionDigits: 2 });
  }
  return String(v);
}

/** Adds a sheet with a styled, frozen, filterable header row and auto widths. */
function addTableSheet(wb: ExcelJS.Workbook, name: string, columns: SheetColumn[], rows: Cell[][], opts: { freezeFirstColumn?: boolean; title?: string } = {}): ExcelJS.Worksheet {
  const ws = wb.addWorksheet(name, { views: [{ state: 'frozen', xSplit: opts.freezeFirstColumn ? 1 : 0, ySplit: 1, activeCell: 'A2' }] });
  ws.columns = columns.map((c, i) => {
    let width = c.width;
    if (width === undefined) {
      let max = c.header.length;
      for (let r = 0; r < Math.min(rows.length, 500); r++) max = Math.max(max, display(rows[r]?.[i] ?? null, c.numFmt).length);
      width = Math.min(60, Math.max(8, max + 2));
    }
    return { header: c.header, key: `c${i}`, width, ...(c.numFmt ? { style: { numFmt: c.numFmt } } : {}) };
  });
  for (const r of rows) ws.addRow(r.map(cleanText));
  const header = ws.getRow(1);
  header.font = { bold: true, color: { argb: 'FFFFFFFF' } };
  header.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: HEADER_FILL } };
  header.alignment = { vertical: 'middle' };
  if (columns.length) ws.autoFilter = { from: { row: 1, column: 1 }, to: { row: 1, column: columns.length } };
  return ws;
}

/** Adds a two-column key/value sheet. */
function addKeyValueSheet(wb: ExcelJS.Workbook, name: string, rows: [string, Cell, string?][]): ExcelJS.Worksheet {
  const ws = wb.addWorksheet(name, { views: [{ state: 'frozen', xSplit: 0, ySplit: 1 }] });
  ws.columns = [
    { header: 'Item', key: 'k', width: Math.min(40, Math.max(14, ...rows.map((r) => r[0].length + 2))) },
    { header: 'Value', key: 'v', width: Math.min(80, Math.max(16, ...rows.map((r) => display(r[1], r[2]).length + 2))) },
  ];
  for (const [k, v, fmt] of rows) {
    const row = ws.addRow([k, cleanText(v)]);
    if (fmt) row.getCell(2).numFmt = fmt;
  }
  const header = ws.getRow(1);
  header.font = { bold: true, color: { argb: 'FFFFFFFF' } };
  header.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: HEADER_FILL } };
  return ws;
}

type ColKind = 'string' | 'number' | 'date' | 'boolean';

function inferKind(values: Cell[]): ColKind {
  let kind: ColKind | null = null;
  for (const v of values) {
    if (v === null || v === '') continue;
    const k: ColKind = typeof v === 'number' ? 'number' : typeof v === 'boolean' ? 'boolean' : typeof v === 'string' && ISO_DATE.test(v) ? 'date' : 'string';
    if (kind === null) kind = k;
    else if (kind !== k) return 'string';
  }
  return kind ?? 'string';
}

function dataSheet(wb: ExcelJS.Workbook, input: XlsxExportInput, used: Set<string>): { name: string; rows: number } {
  const { columns, rows } = input.data;
  const meta = new Map((input.columns ?? []).map((c) => [c.name, c]));
  const kinds = columns.map((name, i): ColKind => {
    const m = meta.get(name);
    if (m?.type === 'number') return 'number';
    if (m?.type === 'date' || m?.unit === 'serial-date') return 'date';
    if (m?.type === 'boolean') return 'boolean';
    if (m?.type === 'string' || m?.type === 'week') return 'string';
    return inferKind(rows.map((r) => r[i] ?? null));
  });
  const cols: SheetColumn[] = columns.map((name, i) => {
    const m = meta.get(name);
    const kind = kinds[i];
    const ints = kind === 'number' && rows.every((r) => r[i] === null || Number.isInteger(r[i]));
    const numFmt = kind === 'date' ? DATE_FORMAT : kind === 'number' ? numberFormatFor(name, m?.unit, m?.numFmt, ints) : m?.numFmt;
    return { header: m?.label ?? name, ...(numFmt ? { numFmt } : {}), ...(m?.width ? { width: m.width } : {}) };
  });
  const out = rows.map((r) => r.map((v, i) => (kinds[i] === 'date' ? dateCell(v) : (v as Cell))));
  const name = sheetName(input.dataSheetName ?? 'Data', used);
  addTableSheet(wb, name, cols, out, { freezeFirstColumn: false });
  return { name, rows: rows.length };
}

function columnValue(col: QueryResult['columns'][number], i: number, nullMask?: Uint8Array): Cell {
  if (nullMask && nullMask[i]) return null;
  const v = (col as ArrayLike<number | string | boolean | null>)[i];
  if (typeof v === 'number' && Number.isNaN(v)) return null;
  return v ?? null;
}

function pivotSheet(wb: ExcelJS.Workbook, p: XlsxPivot, used: Set<string>): string {
  const r = p.result;
  const cols: SheetColumn[] = r.fields.map((f) => {
    const header = f.pivotValue !== undefined && f.pivotValue !== null ? (f.label ?? String(f.pivotValue)) : (f.label ?? f.name);
    if (f.type === 'date' || f.unit === 'serial-date') return { header, numFmt: DATE_FORMAT };
    if (f.type !== 'number') return { header };
    return { header, numFmt: numberFormatFor(f.name, f.unit, undefined, f.unit === 'count') };
  });
  const rows: Cell[][] = [];
  for (let i = 0; i < r.rowCount; i++) {
    rows.push(
      r.fields.map((f, c) => {
        const v = columnValue(r.columns[c] as QueryResult['columns'][number], i, f.nullMask);
        return f.type === 'date' ? dateCell(v) : v;
      }),
    );
  }
  const name = sheetName(p.title, used);
  addTableSheet(wb, name, cols, rows, { freezeFirstColumn: true });
  return name;
}

/** One source reference as `file › sheet!A1` text. */
export function sourceRefText(r: SourceRef): string {
  const where = r.cell ?? r.range ?? (r.row !== undefined ? `row ${r.row}` : '');
  return `${r.fileName} › ${r.sheet}${where ? `!${where}` : ''}`;
}

const scalarText = (o: Record<string, unknown>): string =>
  Object.entries(o)
    .map(([k, v]) => `${k}=${Array.isArray(v) ? v.join('|') : String(v)}`)
    .join('; ');

function checksSheet(wb: ExcelJS.Workbook, checks: CheckResult[], names: Record<string, string>, used: Set<string>): { name: string; rows: number } {
  const cols: SheetColumn[] = [
    { header: 'Check', width: 10 },
    { header: 'Check name', width: 32 },
    { header: 'Status', width: 14 },
    { header: 'Severity', width: 10 },
    { header: 'Entity', width: 12 },
    { header: 'Entity key', width: 16 },
    { header: 'Entity label', width: 30 },
    { header: 'Message', width: 70 },
    { header: 'Hours involved', numFmt: UNIT_FORMATS.hours, width: 14 },
    { header: 'Values', width: 40 },
    { header: 'Thresholds', width: 30 },
    { header: 'Source references', width: 60 },
  ];
  const rows: Cell[][] = [];
  for (const c of checks) {
    const name = names[c.checkId] ?? '';
    if (!c.findings.length) {
      // A check without the data it needs did not run: "Not run" with no severity, never "ok" (QA CM-03).
      const notRun = c.status === 'not-enough-data';
      rows.push([c.checkId, name, notRun ? 'Not run' : c.status, notRun ? '' : c.severity, '', '', '', c.summary ?? c.error ?? '', c.hoursInvolved || null, scalarText(c.counts), scalarText(c.thresholdsUsed), '']);
      continue;
    }
    for (const f of c.findings) {
      rows.push([
        c.checkId,
        name,
        c.status,
        f.severity,
        f.entity.kind,
        f.entity.key,
        f.entity.label ?? '',
        f.message,
        f.hours ?? null,
        scalarText(f.values),
        scalarText(f.thresholdsUsed),
        f.sourceRefs.map(sourceRefText).join('; '),
      ]);
    }
  }
  const name = sheetName('Check register', used);
  addTableSheet(wb, name, cols, rows, { freezeFirstColumn: true });
  return { name, rows: rows.length };
}

const H = UNIT_FORMATS.hours;

function scenarioSheets(wb: ExcelJS.Workbook, s: ScenarioResult, used: Set<string>): string[] {
  const names: string[] = [];
  const q = s.quarters.map((x) => x.label);
  const add = (title: string, cols: SheetColumn[], rows: Cell[][], freezeFirst = true): void => {
    const n = sheetName(title, used);
    addTableSheet(wb, n, cols, rows, { freezeFirstColumn: freezeFirst });
    names.push(n);
  };
  const summary = sheetName('Scenario summary', used);
  addKeyValueSheet(wb, summary, [
    ['Header', s.header],
    ['Plan status', s.planStatus.text],
    ['Data checks', s.dataChecksStatus],
    ['Data date', isoToSerial(s.dates.dataDateIso), DATE_FORMAT],
    ['Plan start', isoToSerial(s.dates.planStartIso), DATE_FORMAT],
    ['History end', isoToSerial(s.dates.historyEndIso), DATE_FORMAT],
    ['Target date', ISO_DATE.test(s.dates.targetIso) ? isoToSerial(s.dates.targetIso) : s.dates.targetIso, ISO_DATE.test(s.dates.targetIso) ? DATE_FORMAT : undefined],
    ['Historical overrun', s.margin.historicalOverrun, '0.0%'],
    ['Margin in use', s.margin.inUse, '0.0%'],
    ['Remaining P6 hours', s.summary.remainingP6, H],
    ['Margin applied', s.summary.marginApplied, '0.0%'],
    ['Remaining incl. margin', s.summary.remainingInclMargin, H],
    ['Capacity in use (hrs/week)', s.summary.capacityInUse, H],
    ['Capacity basis', s.capacity.basisText],
    ['P6 finish', s.summary.p6Finish],
    ['Rebalanced finish', s.summary.rebalancedFinish],
    ['Peak backlog', s.summary.peakBacklog, H],
    ['Longest lag (quarters)', s.summary.longestLag, '0'],
    ['Capacity needed for target (hrs/week)', s.summary.capacityNeededForTarget, H],
    ['Gap to target (people)', s.summary.gapToTargetPeople, '0.0'],
    ['P6 hours after target', s.summary.p6HoursAfterTarget, H],
  ]);
  names.push(summary);

  add(
    'Scenario quarters',
    [{ header: 'Quarter' }, { header: 'Start', numFmt: DATE_FORMAT }, { header: 'Working weeks', numFmt: '0.0' }, { header: 'Capacity hours', numFmt: H }, { header: 'Demand', numFmt: H }, { header: 'Variance', numFmt: H }],
    s.quarters.map((x, i) => [x.label, isoToSerial(x.startIso), x.workingWeeks, x.capacityHours, s.demand.totalByQuarter[i] ?? null, s.demand.varianceByQuarter[i] ?? null]),
  );

  add(
    'Scenario demand',
    [{ header: 'Project' }, { header: 'Priority', numFmt: '0' }, { header: 'Total required', numFmt: H }, { header: 'P6 finish' }, ...q.map((l) => ({ header: l, numFmt: H }))],
    s.demand.byProject.map((p) => [p.project, p.priority, p.totalRequired, p.p6FinishLabel, ...q.map((_, i) => p.byQuarter[i] ?? null)]),
  );

  if (s.plan) {
    const plan = s.plan;
    const rows: Cell[][] = plan.byProject.map((p) => [p.project, p.priority, p.finishLabel, p.changeQuarters, p.notScheduled, ...q.map((_, i) => p.scheduled[i] ?? null)]);
    rows.push(['Total scheduled', null, '', null, plan.notScheduledTotal, ...q.map((_, i) => plan.totalByQuarter[i] ?? null)]);
    rows.push(['Cumulative planned', null, '', null, null, ...q.map((_, i) => plan.cumulativePlanned[i] ?? null)]);
    rows.push(['Cumulative scheduled', null, '', null, null, ...q.map((_, i) => plan.cumulativeScheduled[i] ?? null)]);
    rows.push(['Backlog', null, '', null, null, ...q.map((_, i) => plan.backlog[i] ?? null)]);
    rows.push(['Lag (quarters)', null, '', null, null, ...q.map((_, i) => plan.lag[i] ?? null)]);
    add('Scenario plan', [{ header: 'Project' }, { header: 'Priority', numFmt: '0' }, { header: 'Finish' }, { header: 'Change (quarters)', numFmt: '0' }, { header: 'Not scheduled', numFmt: H }, ...q.map((l) => ({ header: l, numFmt: H }))], rows);
  }

  if (s.scenarios.length) {
    const projects = s.demand.byProject.map((p) => p.project);
    // People-equivalent as on the Rebalancing page's Scenarios tab: blank when the standard hours are unknown (no
    // capacity in use), like the page's "–".
    const hasPeople = s.capacity.inUse > 0 && s.capacity.inUsePeople > 0;
    add(
      'Scenario capacity cases',
      [
        { header: 'Scenario' },
        { header: 'Capacity (hrs/week)', numFmt: H },
        { header: 'Longest lag', numFmt: '0' },
        { header: 'Peak backlog', numFmt: H },
        { header: 'Not scheduled', numFmt: H },
        ...projects.map((p) => ({ header: `Finish ${p}` })),
        { header: 'People-equivalent', numFmt: '#,##0.0' },
        { header: 'Rebalanced finish' },
        { header: 'Note', width: 50 },
      ],
      s.scenarios.map((c) => [
        c.label,
        c.capacity,
        c.longestLag,
        c.peakBacklog,
        c.notScheduled,
        ...projects.map((_, i) => c.finish[i] ?? ''),
        hasPeople ? c.people : null,
        c.rebalancedFinish,
        c.key === 'excludingDuplicates' ? `Sensitivity: without ${(c.excludedHulls ?? []).join(', ')} (duplicate capacity history, check H-08)` : '',
      ]),
    );
  }

  add(
    'Scenario trades',
    [
      { header: 'Code' },
      { header: 'Family' },
      { header: 'Pool' },
      { header: 'Remaining incl. margin', numFmt: H },
      { header: 'Recent 26 wk (hrs/week)', numFmt: H },
      { header: 'Best 13 wk (hrs/week)', numFmt: H },
      { header: 'Capacity used (hrs/week)', numFmt: H },
      { header: 'P6 finish' },
      { header: 'Finish at capacity' },
      { header: 'Longest lag', numFmt: '0' },
      { header: 'Peak backlog', numFmt: H },
      { header: 'Result' },
      { header: 'Rate needed (hrs/week)', numFmt: H },
      { header: 'Needed / capacity', numFmt: '0.00' },
      { header: 'Severity' },
      { header: 'Primary cause' },
      { header: 'Rank score', numFmt: '0.00' },
    ],
    s.trades.rows.map((t) => [t.code, t.name, t.pool, t.remainingInclMargin, t.recent26, t.best13, t.capacityUsed, t.p6Finish, t.finishAtCapacity, t.longestLag, t.peakBacklog, t.result, t.rateNeeded, t.neededOverCapacity, t.severity, t.primaryCause, t.rankScore]),
  );

  add(
    'Scenario bottlenecks',
    [{ header: 'Rank', numFmt: '0' }, { header: 'Family' }, { header: 'Severity' }, { header: 'Lag', numFmt: '0' }, { header: 'Cause' }, { header: 'Evidence', width: 70 }, { header: 'Action', width: 60 }],
    s.bottlenecks.top.map((b) => [b.rank, b.family, b.severity, b.lag, b.cause, b.evidence.replace(/\n/g, ' '), b.action]),
  );

  if (s.teamsToWatch.length) {
    add(
      'Scenario teams to watch',
      [{ header: 'Team' }, { header: 'Family' }, { header: 'Recent 26 wk', numFmt: H }, { header: 'Best 13 wk', numFmt: H }, { header: 'Remaining incl. margin', numFmt: H }, { header: 'First-week hours', numFmt: H }, { header: 'Rate needed', numFmt: H }, { header: 'Reading', width: 50 }, { header: 'Measured', width: 30 }],
      s.teamsToWatch.map((t) => [t.team, t.family, t.recent26, t.best13, t.remainingInclMargin, t.firstWeekHours, t.rateNeeded, t.reading, t.measured]),
    );
  }

  add(
    'Scenario data checks',
    [{ header: 'No.', numFmt: '0' }, { header: 'Check', width: 50 }, { header: 'Value' }, { header: 'Status', width: 50 }, { header: 'Level' }],
    s.dataChecks.map((c) => [c.id, c.check, c.value, c.status, c.level]),
  );
  return names;
}

/** Exports the workbook. Returns the XLSX bytes. */
export async function exportXlsx(input: XlsxExportInput): Promise<Uint8Array> {
  const mod = await import('exceljs');
  const Excel = ((mod as unknown as { default?: typeof ExcelJS }).default ?? mod) as typeof ExcelJS;
  const wb = new Excel.Workbook();
  const meta = input.meta;
  const when = meta.exportedAt ? new Date(meta.exportedAt) : undefined;
  wb.creator = `Chartmaker ${meta.appVersion}`;
  wb.lastModifiedBy = `Chartmaker ${meta.appVersion}`;
  wb.title = meta.title ?? `${meta.datasetName} – export`;
  wb.subject = meta.datasetName;
  wb.keywords = provenanceKeywords(meta);
  wb.category = 'Chartmaker export';
  wb.description = `Filters: ${filtersText(meta)}`;
  wb.company = 'Chartmaker';
  if (when) {
    wb.created = when;
    wb.modified = when;
  }
  const used = new Set<string>();
  const data = dataSheet(wb, input, used);
  const sheets: [string, string][] = [[data.name, `${data.rows.toLocaleString('en-US')} filtered rows`]];
  (input.pivots ?? []).forEach((p, i) => {
    const pivot: XlsxPivot = 'result' in p ? p : { title: `Pivot ${i + 1}`, result: p };
    sheets.push([pivotSheet(wb, pivot, used), `Pivot summary: ${pivot.title}`]);
  });
  if (input.checks) {
    const c = checksSheet(wb, input.checks, input.checkNames ?? {}, used);
    sheets.push([c.name, `${c.rows} check register rows`]);
  }
  if (input.scenario) for (const n of scenarioSheets(wb, input.scenario, used)) sheets.push([n, 'Rebalancing scenario']);

  const info = sheetName('Export info', used);
  const rows: [string, Cell, string?][] = [
    ['Dataset', meta.datasetName],
    ['Data date', ISO_DATE.test(meta.dataDate) ? isoToSerial(meta.dataDate) : meta.dataDate, ISO_DATE.test(meta.dataDate) ? DATE_FORMAT : undefined],
  ];
  if (meta.reportWeek) rows.push(['Report week', meta.reportWeek]);
  rows.push(['Filters applied', filtersText(meta)]);
  meta.filters.forEach((f, i) => rows.push([`Filter ${i + 1}`, f]));
  rows.push(['App version', meta.appVersion]);
  if (meta.exportedAt) rows.push(['Exported at', meta.exportedAt]);
  rows.push(['Rows exported', data.rows, '#,##0']);
  for (const [n, what] of sheets) rows.push([`Sheet: ${n}`, what]);
  addKeyValueSheet(wb, info, rows);

  const raw = new Uint8Array((await wb.xlsx.writeBuffer()) as ArrayBuffer);
  return addCustomProps(raw, provenanceRecord(meta));
}
