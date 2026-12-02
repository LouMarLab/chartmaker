/**
 * Source traceability, dataset metadata and the parse report.
 *
 * @packageDocumentation
 */
import type { Id, IsoDate, IsoDateTime, IsoWeekKey } from '../common/primitives';

/**
 * Pointer from a canonical row (or a check finding) back to the cell(s) it came from, used by
 * "Show source" in tooltips and the check register. Exactly one of `cell` / `range` is set.
 *
 * Example: `{ fileName: 'Planned_vs_Actual_PSR-Hours_fixed.xlsx', sheet: '610', range: 'G37:G38' }`
 * (one S-code × week pair: Planned cell above Actual cell).
 */
export interface SourceRef {
  /** File name as uploaded (no path). */
  fileName: string;
  /** Worksheet name exactly as in the workbook. */
  sheet: string;
  /** Single A1 cell reference without sheet (e.g. `E9`). */
  cell?: string;
  /** A1 range without sheet (e.g. `D7:BA7`, `AS7:AS8`). */
  range?: string;
  /** 1-based worksheet row number, for row-shaped sources (P6 tables, PSR long table). */
  row?: number;
}

/**
 * Kind of an uploaded source, decided by sheet names and header sets (never by file name).
 *
 * - `pva-workbook` – Planned vs Actual PSR-Hours workbook (team sheets 610…700, `Raw Data (Parsed)`, Review …).
 * - `psr-raw` – a stand-alone PSR long table (the `Raw Data (Parsed)` layout without the team sheets).
 * - `p6-assignments` – Query A export (`Query2` / `P6_Data`; header contains `taskrsrc_id` + `Remaining Hrs`).
 * - `p6-history` – Query B export (`Query3` / `P6_History`; header contains `Period Start` + `Activities Worked`).
 * - `rebalancing-workbook` – Manhour Rebalancing workbook (`Inputs`, `Results`, … plus embedded P6 tables).
 */
export type DatasetKind =
  'pva-workbook' | 'psr-raw' | 'p6-assignments' | 'p6-history' | 'rebalancing-workbook';

/** Every {@link DatasetKind}, in display order. */
export const DATASET_KINDS: readonly DatasetKind[] = [
  'pva-workbook',
  'psr-raw',
  'p6-assignments',
  'p6-history',
  'rebalancing-workbook',
];

/**
 * Names of the canonical tables held in the worker's columnar store (one set per dataset).
 * See docs/DATA_DICTIONARY.md §3 for every field.
 */
export type CanonicalTableName =
  | 'fact_weekly'
  | 'fact_psr'
  | 'fact_assignment'
  | 'fact_history'
  | 'dim_team'
  | 'dim_project'
  | 'dim_week'
  | 'dim_wbs'
  | 'rebalancing_inputs';

/** Every {@link CanonicalTableName}. */
export const CANONICAL_TABLES: readonly CanonicalTableName[] = [
  'fact_weekly',
  'fact_psr',
  'fact_assignment',
  'fact_history',
  'dim_team',
  'dim_project',
  'dim_week',
  'dim_wbs',
  'rebalancing_inputs',
];

/** Row counts per canonical table (tables a dataset does not produce are omitted). */
export type TableRowCounts = Partial<Record<CanonicalTableName, number>>;

/** Inclusive range of PSR report indices (report 1 = 2025-W52 + 2026-W01 combined). */
export interface ReportWeekRange {
  /** First report index present (1-based). */
  first: number;
  /** Last report index present. */
  last: number;
}

/** Inclusive range of ISO week keys. */
export interface IsoWeekRange {
  /** First ISO week present. */
  first: IsoWeekKey;
  /** Last ISO week present. */
  last: IsoWeekKey;
}

/**
 * Why the detector decided a file is a given {@link DatasetKind}: the sheet names, header cells
 * and Excel table names it matched. Shown in the parse report.
 */
export interface DetectionEvidence {
  /** Kind chosen. */
  kind: DatasetKind;
  /** Short rule name that fired (e.g. `sheets:610..700+Raw Data (Parsed)`). */
  rule: string;
  /** 0…1; 1 = every required sheet/header found. */
  confidence: number;
  /** Sheet names that matched the rule. */
  matchedSheets: string[];
  /** Header labels that matched (exact text). */
  matchedHeaders: string[];
  /** Excel table names seen (`Query2`, `Query3`, `RawData` …) – a stronger hint than sheet names. */
  tableNames?: string[];
  /** Other kinds that also matched, with lower confidence. */
  alternatives?: { kind: DatasetKind; confidence: number }[];
  /** Free-text notes (missing optional sheets, extra columns …). */
  notes?: string[];
}

/**
 * Metadata of one uploaded dataset, sent to the UI thread (the rows stay in the worker).
 * Several datasets of the same kind can live side by side (e.g. "P6 pull 15-Nov-2026").
 */
export interface DatasetMeta {
  /** Dataset id (deterministic, e.g. derived from kind + content hash + upload sequence). */
  id: Id;
  /** Display name, editable by the user. */
  name: string;
  /** Source kind. */
  kind: DatasetKind;
  /** Uploaded file name. */
  fileName: string;
  /** File size in bytes. */
  fileSize?: number;
  /** Upload time – **passed in by the caller**, never read from the clock inside engines. */
  uploadedAt: IsoDateTime;
  /** P6 data date (P6 sources) or the last report's Sunday (PvA/PSR). */
  dataDate?: IsoDate;
  /** PSR report indices covered (PvA/PSR sources). */
  reportWeekRange?: ReportWeekRange;
  /** ISO weeks covered by the weekly facts / history periods. */
  isoWeekRange?: IsoWeekRange;
  /** Rows per canonical table. */
  rowCounts: TableRowCounts;
  /** Detection evidence. */
  detection: DetectionEvidence;
  /** Worksheet names in the file, in workbook order. */
  sheets?: string[];
  /**
   * Content fingerprint (hash of the canonical rows' key columns and values, computed by the data engine). Two P6
   * pulls can share a data date but differ (research B §3), so X-07 compares this, not only the data date; the app's
   * check scope treats two uploads of one kind with the same hash as one dataset (QA CM-05).
   */
  contentHash?: string;
}

/**
 * Classification of a cell that should hold a number (PvA Planned/Actual slots, PSR measures).
 *
 * - `number` – a finite number > 0.
 * - `zero` – numeric 0.
 * - `negative` – a finite number < 0 (P6/PSR corrections; kept as-is).
 * - `blank` – empty cell (means "not reported / not active", never zero).
 * - `na` – `#N/A` (used by total formulas to suppress future periods).
 * - `value-error` – `#VALUE!` or any other Excel error (`#DIV/0!`, `#REF!` …; the exact text is kept).
 * - `text` – any other non-numeric content.
 */
export type CellKind = 'number' | 'zero' | 'negative' | 'blank' | 'na' | 'value-error' | 'text';

/** Every {@link CellKind}. */
export const CELL_KINDS: readonly CellKind[] = [
  'number',
  'zero',
  'negative',
  'blank',
  'na',
  'value-error',
  'text',
];

/** Granularity of a parse-report item. */
export type ParseItemScope = 'file' | 'sheet' | 'block' | 'table' | 'row' | 'column' | 'cell';

/**
 * Something the parser read or skipped, with the reason. The parse report lists these so the user
 * can see exactly what was ignored (e.g. "sheet `Productivity Report`: no data, layout only").
 */
export interface ParseItem {
  /** Whether the item was read into the canonical model or skipped. */
  action: 'read' | 'skipped';
  /** Granularity. */
  scope: ParseItemScope;
  /** What it is (`sheet 610`, `block 612 - General Services`, `row 18530` …). */
  description: string;
  /** Machine-readable reason code for skipped items (e.g. `no-data`, `layout-only`, `unknown-sheet`, `duplicate-key`). */
  reasonCode?: string;
  /** Plain-language reason. */
  reason?: string;
  /** Where it is. */
  sourceRef?: SourceRef;
  /** How many units this item stands for (rows, cells …). */
  count?: number;
}

/** Severity of a parse warning (independent of check severities). */
export type ParseWarningLevel = 'info' | 'warning' | 'error';

/**
 * Known parse-warning codes (open set – parsers may emit others).
 *
 * - `label-position-mismatch` – week header label ≠ column position (610/620 positions 42–50).
 * - `report-weeks-missing` – report weeks present in the PSR but absent from a team sheet (610/620: 42, 43).
 * - `uncached-formula` – formula cell without a cached value (Project Cumulative sheets).
 * - `stale-cache` – cached value disagrees with recomputation.
 * - `hardcoded-total` – a value where a total formula is expected.
 * - `missing-column` / `extra-column` / `reordered-columns` – P6 header differs from Query A/B.
 * - `date-without-format` – date column cell stored as a General-format serial (decoded anyway).
 * - `unrecognised-project` – project code that does not match the normalisation pattern.
 * - `duplicate-key` – duplicate natural key (e.g. PSR code 699 twice in reports 26–27).
 * - `blank-report-date` – PSR row without Report Date text (report 40); the side table date is used.
 */
export type KnownParseWarningCode =
  | 'label-position-mismatch'
  | 'report-weeks-missing'
  | 'uncached-formula'
  | 'stale-cache'
  | 'hardcoded-total'
  | 'missing-column'
  | 'extra-column'
  | 'reordered-columns'
  | 'date-without-format'
  | 'unrecognised-project'
  | 'duplicate-key'
  | 'blank-report-date';

/** A warning raised while parsing. */
export interface ParseWarning {
  /** Warning code – one of {@link KnownParseWarningCode} or a parser-specific code. */
  code: string;
  /** Level. */
  level: ParseWarningLevel;
  /** Plain-language message. */
  message: string;
  /** Number of occurrences summarised by this warning. */
  count?: number;
  /** Example locations (capped by the parser, e.g. first 20). */
  sourceRefs?: SourceRef[];
}

/** Role a worksheet plays for the parser. */
export type SheetRole =
  | 'pva-team-sheet'
  | 'psr-long-table'
  | 'pva-review'
  | 'pva-productivity-report'
  | 'pva-dashboard'
  | 'pva-project-cumulative'
  | 'p6-assignments'
  | 'p6-history'
  | 'p6-queries-doc'
  | 'rebalancing-inputs'
  | 'rebalancing-output'
  | 'directions'
  | 'unknown';

/** Per-sheet summary in the parse report. */
export interface SheetParseSummary {
  /** Sheet name. */
  sheet: string;
  /** Role assigned by the detector. */
  role: SheetRole;
  /** `read` = fully parsed, `partial` = parsed with skips, `skipped` = not parsed. */
  status: 'read' | 'partial' | 'skipped';
  /** Used range (A1 notation) as reported by the reader. */
  usedRange?: string;
  /** Data rows read. */
  rowsRead: number;
  /** Data rows skipped. */
  rowsSkipped: number;
  /** Blocks found (PvA team sheets). */
  blocksFound?: number;
  /** Counts of numeric-slot cell kinds (PvA team sheets, PSR measures). */
  cellKindCounts?: Partial<Record<CellKind, number>>;
  /** Reason when skipped or partial. */
  reason?: string;
}

/**
 * Everything the user sees after an upload: what was read, what was skipped and why, warnings,
 * counts per sheet and table, the week range and the data date.
 */
export interface ParseReport {
  /** Dataset produced (absent when the file could not be parsed at all). */
  datasetId?: Id;
  /** File name. */
  fileName: string;
  /** Detected kind (absent when detection failed). */
  kind?: DatasetKind;
  /** Detection evidence. */
  detection?: DetectionEvidence;
  /** Overall outcome. */
  status: 'ok' | 'ok-with-warnings' | 'failed';
  /** Per-sheet summaries in workbook order. */
  sheets: SheetParseSummary[];
  /** Items read / skipped with reasons. */
  items: ParseItem[];
  /** Warnings. */
  warnings: ParseWarning[];
  /** Rows per canonical table. */
  rowCounts: TableRowCounts;
  /** Report weeks covered. */
  reportWeekRange?: ReportWeekRange;
  /** ISO weeks covered. */
  isoWeekRange?: IsoWeekRange;
  /** Data date (P6) or last report Sunday (PvA/PSR). */
  dataDate?: IsoDate;
  /** Fatal error message when `status = 'failed'`. */
  error?: string;
}
