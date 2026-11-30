/**
 * Canonical fact tables (`fact_weekly`, `fact_psr`, `fact_assignment`, `fact_history`).
 *
 * Shapes follow what Phase 0 research found in the real files (docs/research/A, B, C); every field
 * is described in docs/DATA_DICTIONARY.md §3. Rows live in the worker's columnar store; these
 * interfaces describe one logical row.
 *
 * @packageDocumentation
 */
import type {
  ExcelSerial,
  HullCode,
  Id,
  IsoDate,
  IsoWeekKey,
  TeamCode,
} from '../common/primitives';
import type { CellKind, SourceRef } from './source';

/** Which source produced a `fact_weekly` row. */
export type FactWeeklySource =
  /** A PvA team sheet block (`610`…`700`). */
  | 'pva-team-sheet'
  /** A PSR `Code` row (`Period Progress` → planned, `Period Actual` → actual). */
  | 'psr-raw';

/**
 * One S-code (hull) × team × report week value pair. "Planned" = PSR **Period Progress**
 * (hours credited/earned in the week); "Actual" = PSR **Period Actual** (hours worked) – verified on
 * every cell (research A §4.2: 13,797 / 10,859 matches, 0 mismatches by header label).
 *
 * The week is taken from the **header label** (`Week N` → report N), not the column position: on
 * sheets 610/620 positions 42–43 hold reports 44–45 and reports 42–43 are absent (research A §0.1).
 */
export interface FactWeekly {
  /** Dataset this row belongs to. */
  datasetId: Id;
  /** Producing source. */
  source: FactWeeklySource;
  /** Canonical hull (`S040`). */
  hull: HullCode;
  /** Hull spelling as found (`S040` on PvA/PSR). */
  sourceProject: string;
  /**
   * Three-digit team code of the block (`612`), i.e. the PvA **sub-team block** / PSR `Code`.
   * Same meaning as `Team` in P6 data, so the field binds across datasets.
   */
  team: TeamCode;
  /** PvA team-sheet code the block sits on (`610` … `700`); absent for PSR rows. */
  teamSheet?: TeamCode;
  /** Finer split below the team when a source has one (none in the current files). */
  subTeam?: string;
  /**
   * Review "workstream" label: the block title as found (`612 - General Services`); for PSR rows
   * `<code> - <description>`. 62 workstreams on sheets 610…690.
   */
  workstream: string;
  /**
   * ISO week key. Report 1 (`2552 - 2601`) covers 2025-W52 + 2026-W01; it is keyed `2026-W01`
   * (the later week) and `isoWeeksCovered` lists both.
   */
  isoWeek: IsoWeekKey;
  /** All ISO weeks this report period covers (two for report 1, otherwise one). */
  isoWeeksCovered: IsoWeekKey[];
  /** PSR report index (1…45 in the sample). */
  reportIndex: number;
  /** Week header label as found (`Week 44`), kept for PVA-14. */
  weekLabel: string;
  /** 1-based column position within the block (D = 1). Differs from `reportIndex` on 610/620 ≥ 42. */
  position: number;
  /** Planned (earned) hours; `null` when the cell is blank or non-numeric. Negatives kept. */
  planned: number | null;
  /** Actual (worked) hours; `null` when blank or non-numeric. Negatives kept. */
  actual: number | null;
  /** Planned cell is blank (leading blanks = "not yet reported/active", never zero). */
  isBlankPlanned: boolean;
  /** Actual cell is blank (all of sheet 700, fixed-price contracts). */
  isBlankActual: boolean;
  /** Cell kind of the Planned cell. */
  rawPlanned: CellKind;
  /** Cell kind of the Actual cell. */
  rawActual: CellKind;
  /** Original text when `rawPlanned` is `na`, `value-error` or `text`. */
  rawPlannedText?: string;
  /** Original text when `rawActual` is `na`, `value-error` or `text`. */
  rawActualText?: string;
  /** `true` when `weekLabel` ≠ `Week <position>` (PVA-14). */
  isLabelPositionMismatch: boolean;
  /** Pair cells: Planned row above Actual row, e.g. `610!G37:G38`. */
  sourceRef: SourceRef;
}

/** PSR hierarchy level (`Level` column). */
export type PsrLevel = 'Yard Total' | 'Category' | 'Group' | 'Code';

/** Team class. Fixed price = 7xx turnkey contracts (no actuals reported). */
export type TeamClass = 'Direct' | 'Indirect' | 'Fixed price';

/**
 * One row of the PSR long table (`Raw Data (Parsed)`, 34,108 rows; Excel table `RawData`), one per
 * report week × ship × hierarchy line, with all 26 columns A…Z plus the derived hierarchy keys.
 */
export interface FactPsr {
  /** Dataset id. */
  datasetId: Id;
  /** `Week` (A): report index 1…45. */
  reportIndex: number;
  /** `Report Week` (B) as found: `2552 - 2601`, `2602` … `2645`. */
  reportWeekLabel: string;
  /** ISO week key of the report (report 1 → `2026-W01`). */
  isoWeek: IsoWeekKey;
  /** ISO weeks the report covers (two for report 1). */
  isoWeeksCovered: IsoWeekKey[];
  /** `Report Date` (C) parsed from `M/D/YYYY` text; `null` when blank (135 rows, report 40) – use dim_week. */
  reportDate: IsoDate | null;
  /** `Ship` (D) as found: `S035`…`S042` or `ALL`. */
  ship: string;
  /** Canonical hull; `null` for `ALL`. */
  hull: HullCode | null;
  /** `true` when `ship = 'ALL'` (All Ships S.036-42, from report 19). */
  isAllShips: boolean;
  /** `Ship Name` (E). */
  shipName: string | null;
  /** `Level` (F). */
  level: PsrLevel;
  /** `Category No` (G) as text (`1`,`3`,`4`,`6`,`7`,`8`,`9`); `null` on Yard Total. */
  categoryNo: string | null;
  /** `Category` (H) as found (three spellings of category 6 over time). */
  category: string | null;
  /** `Group No` (I) as text (`60`…`69`, `669`, `74`, `75`). */
  groupNo: string | null;
  /** `Group` (J) as found (upper-case names). */
  group: string | null;
  /** `Code` (K) as text. */
  code: TeamCode | null;
  /** `Description` (L); 58 blanks (code 699, reports 13–22). */
  description: string | null;
  /** `Coordinator` (M), usually blank. */
  coordinator: string | null;
  /** `Class` (N). */
  class: TeamClass | null;
  /** `Class Basis` (O): `Reported` or `Inferred by code (report not split)` (reports 1–5). */
  classBasis: string | null;
  /** `Budget` (P). */
  budget: number | null;
  /** `% Comp` (Q), 0–100. */
  pctComplete: number | null;
  /** `Overall Actual` (R), cumulative; blank on all fixed-price rows. */
  overallActual: number | null;
  /** `Overall Progress` (S), cumulative. */
  overallProgress: number | null;
  /** `Overall Prod %` (T) = Progress ÷ Actual × 100. */
  overallProdPct: number | null;
  /** `Period Actual` (U) – maps to fact_weekly `actual`. */
  periodActual: number | null;
  /** `Period Progress` (V) – maps to fact_weekly `planned`. */
  periodProgress: number | null;
  /** `Period Prod %` (W). */
  periodProdPct: number | null;
  /** `Source` (X): source PDF (`1.pdf` …). */
  sourcePdf: string | null;
  /** `Derived` (Y) = `Yes` (10 recovered rows). */
  derived: boolean;
  /** `Note` (Z). */
  note: string | null;
  /** Hierarchy depth: Yard Total 0, Category 1, Group 2, Code 3. */
  levelDepth: 0 | 1 | 2 | 3;
  /**
   * Node key within (report, ship): `YT`, `C6`, `C6/G61`, `C6/G61/612` (Code rows under no group: `C7/753`).
   * The split production categories of reports 6–45 get a class suffix so their subtrees stay apart:
   * `PRODUCTION TOTAL (DIRECT)` → `C6D`, `PRODUCTION TOTAL (INDIRECT)` → `C6I` (e.g. `C6D/G61/612`).
   */
  nodeKey: string;
  /** Parent node key; `null` for Yard Total. */
  parentKey: string | null;
  /** Row in the sheet. */
  sourceRef: SourceRef;
}

/** P6 task status (Query A `status_code` mapping). */
export type P6Status = 'Not Started' | 'In Progress' | 'Completed';

/**
 * One P6 resource assignment (Query A: `Query2` / `P6_Data`, 28 columns A…AB) plus derived fields.
 * Dates are Excel serials (fraction = time of day) or `null` when blank; decode by header, never by
 * number format (research B §2.2).
 */
export interface FactAssignment {
  /** Dataset id. */
  datasetId: Id;
  /** `Project` (A) as found (`S.040`). */
  project: string;
  /** Canonical hull (`S040`). */
  hull: HullCode;
  /** Project is a copy/snapshot/what-if (from dim_project). */
  isCopy: boolean;
  /** `task_id` (B). */
  taskId: number;
  /** `taskrsrc_id` (C), unique assignment key. */
  taskrsrcId: number;
  /** `Activity ID` (D), text. */
  activityId: string;
  /** `Activity Name` (E). */
  activityName: string;
  /** `Status` (F). */
  status: P6Status;
  /** `Activity Type` (G), `TT_Task` in the sample. */
  activityType: string;
  /** `WBS` (H), full dot path beginning with the project code (`S.040.07.Z01.DCNS.OUT.00`). */
  wbs: string;
  /** `Team` (I), activity code type 1571, text (`612`, `6100`, `711`). */
  team: TeamCode;
  /** `Department` (J), type 147 (`6100`…`6900`, `7100`, `P600`); 5 blanks. */
  department: string | null;
  /** `Location` (K), type 1599 (`L0`, `L0/M0` …); 11.8 % blank. */
  location: string | null;
  /** `Resource ID` (L), text. */
  resourceId: string | null;
  /** `Role` (M); 93 % blank. */
  role: string | null;
  /** `Budget Hrs` (N). */
  budgetHrs: number;
  /** `Actual Hrs` (O) = act_reg_qty + act_ot_qty; never null. */
  actualHrs: number;
  /** `Remaining Hrs` (P) – the hours that are rebalanced. */
  remainingHrs: number;
  /** `Planned Start` (Q). */
  plannedStart: ExcelSerial | null;
  /** `Planned Finish` (R). */
  plannedFinish: ExcelSerial | null;
  /** `Actual Start` (S). */
  actualStart: ExcelSerial | null;
  /** `Actual Finish` (T). */
  actualFinish: ExcelSerial | null;
  /** `Remaining Start` (U). */
  remainingStart: ExcelSerial | null;
  /** `Remaining Finish` (V). */
  remainingFinish: ExcelSerial | null;
  /** `Early Start` (W). */
  earlyStart: ExcelSerial | null;
  /** `Early Finish` (X). */
  earlyFinish: ExcelSerial | null;
  /** `Late Finish` (Y). */
  lateFinish: ExcelSerial | null;
  /** `Total Float Hrs` (Z); blank ⇔ early dates blank. */
  totalFloatHrs: number | null;
  /** `Calendar Hrs/Week` (AA): 40, or 48 for team 671. */
  calendarHrsPerWeek: number | null;
  /** `Data Date` (AB) serial (46341 = 15 Nov 2026). */
  dataDate: ExcelSerial;
  /** Derived: `actualHrs + remainingHrs` (estimate at completion). */
  eac: number;
  /** Derived: `eac / budgetHrs − 1`; `null` when budget is 0. */
  growthPct: number | null;
  /** Derived: VAC = `budgetHrs − eac` (negative = overrun). */
  vac: number;
  /** Derived: `totalFloatHrs ÷ calendarHrsPerWeek` (40 when calendar blank/0); `null` when float blank. */
  floatWeeks: number | null;
  /**
   * Derived: `floor(remainingStart) ≤ floor(dataDate) + 1` – compared as **calendar days**
   * (a raw serial compare misses the 06:00 starts; research B §11). 3,581 rows in the sample.
   */
  isOverdue: boolean;
  /**
   * Derived: workbook "first week" rule `remainingFinish < planStart + 7` (planStart = dataDate + 1)
   * – the whole remaining window lies in the first 7 days (6.885 % of 600s remaining in the sample).
   */
  isFirstWeek: boolean;
  /** Derived: first two characters of `team` (`61`); 4-digit codes `6100` → `61`. */
  family: string;
  /** Derived: expected department by rule 60x → P600; 6[1-9]x → 6[1-9]00; 6[1-9]00 → itself; 7xx → 7100. */
  expectedDepartment: string | null;
  /** Derived: team text starts with `6` (the 600s model scope; includes 4-digit department codes). */
  isSixHundreds: boolean;
  /** Derived: 4-digit department-level code used as Team (`6100`…`6900`) – belongs to a family, no team. */
  isDepartmentCode: boolean;
  /**
   * Derived WBS levels: level 1 = project prefix (`S.040`, never split on its dot), then the
   * dot-split remainder (`07`, `Z01`, `DCNS`, `OUT`, `00`).
   */
  wbsLevels: string[];
  /** Derived: bracket code at the end of the activity name (`[6100]` → `6100`), trimmed. */
  nameBracketCode: string | null;
  /** Derived: remaining duration in calendar days, `floor(RF) − floor(RS)`; `null` when either blank. */
  remainingDurationDays: number | null;
  /** Derived: slippage `floor(RF) − floor(PF)` in days; `null` when either blank. */
  slippageDays: number | null;
  /** Source row. */
  sourceRef: SourceRef;
}

/**
 * One P6 weekly-actuals row (Query B: `Query3` / `P6_History`, 8 columns A…H) plus derived flags.
 * Key: project + periodStart + team (unique).
 */
export interface FactHistory {
  /** Dataset id. */
  datasetId: Id;
  /** `Project` (A) as found (42 codes incl. copies such as `S.041-1`, `038 - IMS - 12/25`). */
  project: string;
  /** Canonical hull. */
  hull: HullCode;
  /** Project is a copy/snapshot/what-if (rule or user override). */
  isCopy: boolean;
  /** `Project Group` (B): `In Scope` (S.040–S.042) or `Other Project`. */
  projectGroup: string;
  /** `Period Name` (C): `YYYY-MM-DD` text, equal to Period Start. */
  periodName: string;
  /** `Period Start` (D): Monday 00:00 serial. */
  periodStart: ExcelSerial;
  /** `Period End` (E): Sunday 00:00 serial (start + 6). */
  periodEnd: ExcelSerial;
  /** ISO week of `periodStart`. */
  isoWeek: IsoWeekKey;
  /** `Team` (F), text. */
  team: TeamCode;
  /** `Actual Hrs` (G); negatives are P6 corrections (netted into weekly totals). */
  actualHrs: number;
  /** `Activities Worked` (H), ≥ 1. */
  activitiesWorked: number;
  /** Derived: first two characters of `team`. */
  family: string;
  /** Derived: project is in the "hulls counted in capacity history" list (workbook default: S.033–S.038, S.040–S.042, ST02, T.120, T.121). */
  isCountedHull: boolean;
  /** Derived: `periodStart > dataDate` (4 periods in the sample). */
  isAfterDataDate: boolean;
  /** Derived: 4-digit department-level code (`6100`…`6900`); added, not de-duplicated (research B §7.3). */
  isDepartmentCode: boolean;
  /** Derived: team text starts with `6`. */
  isSixHundreds: boolean;
  /** Derived: raw project code this project's rows duplicate (≥ 99 % identical rows, H-04b/H-08). */
  duplicateOf?: string;
  /** Source row. */
  sourceRef: SourceRef;
}
