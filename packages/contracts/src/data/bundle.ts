/**
 * The unit the data engine hands to checks, rebalancing and the query layer: one parsed dataset with its
 * canonical tables plus the source-structure facts some checks need (reported totals, header labels …).
 *
 * @packageDocumentation
 */
import type { CellKind, DatasetMeta, ParseReport, SourceRef } from './source';
import type { DimProject, DimTeam, DimWbs, DimWeek } from './dims';
import type { FactAssignment, FactHistory, FactPsr, FactWeekly } from './facts';
import type { RebalancingWorkbookInputs } from './rebalancing-inputs';

/** Canonical tidy tables of one dataset. Fact tables are present only for the source kinds that carry them. */
export interface CanonicalTables {
  /** PvA team-sheet pairs (and/or PSR Code rows mapped to planned/actual). */
  fact_weekly?: FactWeekly[];
  /** PSR long table (`Raw Data (Parsed)`) with its Yard Total → Category → Group → Code hierarchy. */
  fact_psr?: FactPsr[];
  /** P6 resource assignments (Query2 / P6_Data). */
  fact_assignment?: FactAssignment[];
  /** P6 weekly actuals (Query3 / P6_History). */
  fact_history?: FactHistory[];
  /** Team master built from every source in this dataset. */
  dim_team: DimTeam[];
  /** Projects/hulls with aliases and copy flags. */
  dim_project: DimProject[];
  /** ISO weeks covered (Mon–Sun), with report index/label where known. */
  dim_week: DimWeek[];
  /** WBS tree nodes (P6 assignments only). */
  dim_wbs?: DimWbs[];
  /** Raw values of the Rebalancing workbook's `Inputs` sheet. */
  rebalancing_inputs?: RebalancingWorkbookInputs;
}

/** One numeric row as it appears in the workbook (a reported total, ALL TABLES or cumulative row). */
export interface ReportedRow {
  /** Row label as found, e.g. `Total Planned`, `Cumulative Actual`. */
  label: string;
  /** Measure the row carries. */
  measure: 'planned' | 'actual' | 'cumulativePlanned' | 'cumulativeActual';
  /** Values by report index (from the header label); `null` = blank/#N/A. */
  valuesByReport: Record<number, number | null>;
  /** Cell kind per report index (to count #N/A used for future-period suppression). */
  kindsByReport: Record<number, CellKind>;
  /** Where the row lives. */
  sourceRef: SourceRef;
}

/** One sub-team block (or the ALL TABLES block) on a PvA team sheet. */
export interface PvaBlock {
  /** Team sheet name (`610` … `700`). */
  sheet: string;
  /** Block title as found, e.g. `612 - General Services`, or `610 – ALL TABLES`. */
  title: string;
  /** Workstream / sub-team code (string), or `ALL` for the ALL TABLES block. */
  workstream: string;
  /** True for the `<team> – ALL TABLES` block. */
  isAllTables: boolean;
  /** Header cells in column order: label text, parsed report index (null if unparseable), column position (1-based). */
  header: { label: string; reportIndex: number | null; position: number; cell: string }[];
  /** Reported total rows (`Total Planned`, `Total Actual`, cumulative rows). */
  reportedRows: ReportedRow[];
  /** Rows that could not be interpreted, with the reason (defensive parsing, e.g. sheet 700). */
  skipped: { cell: string; reason: string }[];
  /** Whole block range. */
  sourceRef: SourceRef;
}

/** One report of the PSR side table (report calendar). */
export interface ReportCalendarEntry {
  /** Report index 1…N. */
  reportIndex: number;
  /** `YYWW` label as found, e.g. `2552 - 2601`. */
  reportWeekLabel: string;
  /** ISO week keys combined into this report (report 1 = 2025-W52 + 2026-W01). */
  isoWeeks: string[];
  /** Publication date (ISO date). */
  reportDate: string | null;
  /** Ships with their own page, code rows and recovered rows, when present in the side table. */
  ships?: string[];
  codeRows?: number;
  recoveredRows?: number;
  sourceRef: SourceRef;
}

/** One series of a workbook chart: its name and the references it plots (no cached values). */
export interface WorkbookChartSeries {
  /** Literal name, `=<ref>` for a referenced name, or `null` when the series has no name (Excel shows "Series n"). */
  name: string | null;
  /** Category (or scatter x) reference as written, e.g. `'610'!$D$6:$BA$6`; `(literal)` for inline values. */
  cat: string | null;
  /** Value (or scatter y) reference as written. */
  val: string | null;
}

/**
 * A chart part of the workbook (`xl/charts/chartN.xml`) with the sheet and drawing anchor it is placed at
 * (workbook → sheet rels → drawing → drawing rels). Inventory only: series caches are not read (PVA-33).
 */
export interface WorkbookChart {
  /** Chart part file name, e.g. `chart12.xml`. */
  part: string;
  /** Sheet the chart is anchored on. */
  sheet: string;
  /** Drawing anchor kind. */
  anchorType: 'twoCellAnchor' | 'oneCellAnchor' | 'absoluteAnchor';
  /** `BP12:CC26` for two-cell anchors, the top-left cell (`BD43`) for one-cell anchors, `''` for absolute ones. */
  anchor: string;
  /** Graphic-frame name (`Chart 1`). */
  frameName?: string;
  /** Title text, `=<ref>` for a referenced title, or `null` without a title. */
  title: string | null;
  /** Chart groups in plot order (`lineChart`, `barChart` …) with their series. */
  groups: { type: string; grouping?: string; series: WorkbookChartSeries[] }[];
  /** Dashboard band (the nearest label above the anchor in column A of a dashboard sheet), when there is one. */
  band?: string;
}

/** Structure facts of a Planned vs Actual workbook, used by reconciliation and header checks. */
export interface PvaWorkbookStructure {
  blocks: PvaBlock[];
  reportCalendar: ReportCalendarEntry[];
  /** The broken streak KPI cells (`BH9`/`BJ9`) as found: formula text and cached kind. */
  kpiCells: { sheet: string; cell: string; formula?: string; kind: CellKind }[];
  /** Every chart of the workbook (absent when the reader did not inventory charts). */
  charts?: WorkbookChart[];
  /** Values of the workbook's own `610-690 Review` sheet, when present (for "rebuilt vs workbook" comparison). */
  reviewSheet?: {
    ratings: { workstream: string; sheet: string; rating: string; cell: string }[];
    headline: Record<string, number | string | null>;
    /**
     * Every table of the Review as found, keyed `sheets`, `scodes`, `workstreams`, `weekly`, `negativePairs`
     * (PVA-38 compares the hard-coded columns with the live recomputation). Added by data-engine.
     */
    tables?: Record<string, ReviewTableRow[]>;
  };
}

/** One row of a table on the `610-690 Review` sheet, values keyed by the column header text as found. */
export interface ReviewTableRow {
  /** Worksheet row number. */
  row: number;
  /** Cell values keyed by header text (`Planned hrs`, `Data confidence` …); errors as their text. */
  values: Record<string, number | string | null>;
}

/** Source-structure facts by dataset kind. */
export interface DatasetStructure {
  pva?: PvaWorkbookStructure;
}

/** One parsed dataset: metadata, canonical tables, structure facts and the parse report. */
export interface DatasetBundle {
  meta: DatasetMeta;
  tables: CanonicalTables;
  structure: DatasetStructure;
  report: ParseReport;
}
