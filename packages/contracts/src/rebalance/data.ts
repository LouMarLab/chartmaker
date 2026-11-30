/**
 * Input rows of the manhour rebalancing model.
 *
 * These are the minimal columns of the two P6 query tables (Query A → `P6_Data`, Query B → `P6_History`) that the
 * model reads. The data-engine maps its canonical tables (`fact_assignment`, `fact_history`) onto them.
 *
 * **Dates are Excel serial numbers** (1900 date system, epoch 1899-12-30, so 46342 = Mon 16-Nov-2026) and keep
 * their time-of-day fraction (Remaining Start is typically `.25` = 06:00). The model reproduces the workbook's
 * date arithmetic exactly: some comparisons use the raw serial (e.g. "Remaining Finish < plan start + 7"), others
 * floor it to a calendar day (spreading). A blank cell is `null` and counts as 0 in arithmetic, as in Excel.
 * Team and project codes are **strings**; never coerce team codes to numbers.
 */

/** One P6 resource assignment (a row of Query A / `P6_Data`). */
export interface RebalanceAssignmentRow {
  /** Project short name as in P6 (e.g. "S.040"). Matched case-insensitively against the scenario projects. */
  project: string;
  /** P6 status text: "Not Started", "In Progress" or "Completed" (compared case-insensitively). */
  status: string;
  /** Team activity code as text (e.g. "671", "6100"). The model uses teams whose text starts with "6". */
  team: string;
  /** Budget Hrs (`target_qty`); `null` when blank. */
  budgetHrs: number | null;
  /** Actual Hrs (regular + overtime); `null` when blank. */
  actualHrs: number | null;
  /** Remaining Hrs (`remain_qty`) – the hours that are rebalanced; `null` when blank. */
  remainingHrs: number | null;
  /** Remaining Start as an Excel serial (with time fraction); `null` when blank. */
  remainingStart: number | null;
  /** Remaining Finish as an Excel serial (with time fraction); `null` when blank. */
  remainingFinish: number | null;
  /** Total Float Hrs; `null` when blank (counts as 0 float). */
  totalFloatHrs: number | null;
  /** Data Date (`last_recalc_date`) as an Excel serial; `null` when blank. */
  dataDate: number | null;
  /**
   * Whether the Team cell was stored as text in the source workbook (data check 3 looks at the first row only).
   * Omitted = text.
   */
  teamStoredAsText?: boolean;
}

/** One weekly actual-hours row of Query B / `P6_History`. */
export interface RebalanceHistoryRow {
  /** Project short name (e.g. "S.040", "T.120"); matched case-insensitively against the counted-hulls list. */
  project: string;
  /** Period Start (Monday) as an Excel serial. */
  periodStart: number;
  /** Team code as text. */
  team: string;
  /** Actual Hrs booked in the period (negative values are P6 corrections and are netted in); `null` when blank. */
  actualHrs: number | null;
}

/** The two tables the model runs on. */
export interface RebalanceData {
  assignments: readonly RebalanceAssignmentRow[];
  history: readonly RebalanceHistoryRow[];
}
