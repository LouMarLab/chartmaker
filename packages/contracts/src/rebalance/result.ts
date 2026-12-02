/**
 * Output of one run of the manhour rebalancing model: everything the workbook's Results, 600 Rebalance, Trades,
 * Bottlenecks and Capacity sheets show, plus the data checks.
 *
 * Conventions: hours are plain numbers (not rounded); per-quarter arrays have 12 entries, index 0 = quarter 1;
 * dates are given as Excel serials (`…Serial`) and ISO dates (`…Iso`). A `null` stands for a cell the workbook
 * leaves blank. Per-project arrays follow the order of `ScenarioInputs.projects`.
 */
import type { CapacityBasis } from './inputs';

/** Number of quarters in the plan window. */
export const PLAN_QUARTERS = 12 as const;

/** One plan quarter ('600 Rebalance' rows 3–7 and 13). */
export interface PlanQuarter {
  /** 1..12. */
  index: number;
  /** e.g. "Q4 2026". */
  label: string;
  startSerial: number;
  startIso: string;
  /** Start of the next quarter; quarter 12 is open-ended (2958465 = 31-Dec-9999). */
  nextStartSerial: number;
  /** Weekdays on/after plan start in the quarter ÷ 5. */
  workingWeeks: number;
  /** Capacity in use × working weeks. */
  capacityHours: number;
}

/** Key dates. */
export interface ScenarioDates {
  /** MAX(Data Date) over the assignment rows. */
  dataDateSerial: number;
  dataDateIso: string;
  /** Data date + 1. */
  planStartSerial: number;
  planStartIso: string;
  /** Latest Period Start in the history (the capacity anchor). */
  historyEndSerial: number;
  historyEndIso: string;
  /** Target date in use (from the inputs, or the latest P6 finish when the input is blank). */
  targetIso: string;
  /** Target quarter # (clamped to 1..12). */
  targetQuarterIndex: number;
}

/** Margin results (Inputs!D9, D16:D18). */
export interface MarginResult {
  /** Σ actual ÷ Σ budget − 1 over completed 600s assignments, excluding the listed teams. */
  historicalOverrun: number;
  /** Margin in use after method and bounds. */
  inUse: number;
  /** True when the margin applies to all remaining work. */
  appliesToAll: boolean;
  /** "OK" or "Use each of 1, 2, 3 once". */
  priorityCheck: string;
}

/** Measured capacity of a trade family or a single team (Capacity rows 26–35 and 40–51). */
export interface MeasuredCapacity {
  code: string;
  /** Family name (families) or the team's family name (teams; "" when its family is not listed). */
  name: string;
  /** Average hrs/week over the last 26 weeks of history. */
  recent26: number;
  /** Best of the 23 13-week windows ending every 4 weeks (≥ 0). */
  best13: number;
  /** The 23 window averages, newest first (window k ends at history end − 28k days). */
  windows: number[];
}

/** One week of the 600s capacity history (Capacity rows 12–13, 16). */
export interface CapacityWeek {
  /** 1..104. */
  week: number;
  startSerial: number;
  startIso: string;
  hours: number;
  /** 13-week rolling average ending this week; `null` for weeks 1–12. */
  rolling13: number | null;
}

/** Capacity sheet results. */
export interface CapacityResult {
  weekly: CapacityWeek[];
  /** Average of weeks 79–104. */
  recent26: number;
  /** MAX(0, best rolling 13-week average). */
  best13: number;
  best13Window: { firstWeekIso: string; lastWeekIso: string };
  /** MAX(0, recent × factor − reserved). */
  ifRecent: number;
  /** MAX(0, best × factor − reserved). */
  ifBest: number;
  /** Manual figure as typed (0 when blank). */
  manual: number;
  /** Capacity in use (hrs/week). */
  inUse: number;
  /** Basis actually used (Manual without a positive figure falls back to Best). */
  basisUsed: CapacityBasis;
  /** Capacity in use ÷ standard hours per person. */
  inUsePeople: number;
  /** Capacity!A8 text, e.g. "Basis selected on Inputs: Best 13-week average". */
  basisText: string;
  /** Informational: last-8-week average minus the modelled hulls' share (Capacity!K6). */
  otherHullsNow: number;
  /** End dates (ISO) of the 23 family/team windows, newest first. */
  windowEndsIso: string[];
  families: MeasuredCapacity[];
  teams: MeasuredCapacity[];
}

/** Planned demand for one hull ('600 Rebalance' rows 9–11 and 48–53). */
export interface ProjectDemand {
  project: string;
  priority: number;
  /** Milestone month end (serial), or `null` when no milestone is set. */
  milestoneEndSerial: number | null;
  /** Total required hours incl. margin. */
  totalRequired: number;
  /** "P6 finish": the milestone month end when set, else the latest Remaining Finish; `null` when no demand. */
  p6FinishSerial: number | null;
  p6FinishIso: string | null;
  /** Quarter label of the P6 finish ("" when none). */
  p6FinishLabel: string;
  /** First / last quarter of the P6-dates grid with > 0.5 h (1 when the total is < 0.5). */
  firstQuarter: number;
  lastQuarter: number;
  /** P6-dates grid (hours incl. margin, milestone-capped). */
  p6Grid: number[];
  /** Spreading weights in use (sum to 1). */
  weights: number[];
  /** Planned demand by quarter (= total × weight). */
  byQuarter: number[];
}

/** Demand block. */
export interface DemandResult {
  /** Σ remaining hours of 600s rows of the modelled hulls (no margin). */
  totalP6Remaining: number;
  totalInclMargin: number;
  /** total incl. margin ÷ P6 remaining − 1. */
  marginApplied: number;
  byProject: ProjectDemand[];
  totalByQuarter: number[];
  /** Quarterly capacity − total demand. */
  varianceByQuarter: number[];
}

/** Plan status. */
export type PlanStatusCode = 'optimal' | 'unscheduled' | 'blocked' | 'lpMismatch';

/** Whether the rebalanced plan is current and optimal, has unscheduled hours, is blocked, or disagrees with the LP check. */
export interface PlanStatus {
  code: PlanStatusCode;
  /** Plain-language status sentence. */
  text: string;
}

/** Result of the optional LP cross-check. */
export interface LpVerification {
  /** Optimum of the workbook's Solver LP. */
  objective: number;
  /** Objective of the greedy plan. */
  greedyObjective: number;
  /** |LP − greedy| ≤ 1e-5 × greedy + 10 (the workbook's tolerance). */
  agrees: boolean;
}

/** Rebalanced plan for one hull ('600 Rebalance' rows 17–19, 39–44). */
export interface PlanProject {
  project: string;
  priority: number;
  scheduled: number[];
  /** Backlog (planned − scheduled, cumulative) of this hull at each quarter end. */
  backlog: number[];
  /** Hours not scheduled within 12 quarters. */
  notScheduled: number;
  /** Last quarter with > 0.5 h; 13 = after the window; 0 = no demand. */
  finishIndex: number;
  /** Quarter label, "After Q3 2029" style for 13, "" for 0. */
  finishLabel: string;
  /** Rebalanced finish quarter − P6 finish quarter; `null` = "n/a". */
  changeQuarters: number | null;
}

/** The rebalanced plan (all hulls). */
export interface RebalancedPlan {
  byProject: PlanProject[];
  totalByQuarter: number[];
  cumulativePlanned: number[];
  cumulativeScheduled: number[];
  /** Cumulative planned − cumulative scheduled at each quarter end. */
  backlog: number[];
  /** Lag behind P6 (quarters) per quarter. */
  lag: number[];
  /** Σ (n + 1 − priority) × quarter# × hours + 1000 × Σ not scheduled. */
  objective: number;
  notScheduledTotal: number;
  /** LP cross-check (only when every hour is scheduled and the check was requested). */
  lp: LpVerification | null;
}

/** Results summary row (Results row 11) and target metrics ('600 Rebalance' rows 36–37). */
export interface ResultsSummary {
  remainingP6: number;
  marginApplied: number;
  remainingInclMargin: number;
  capacityInUse: number;
  /** Quarter label of the latest P6 finish. */
  p6Finish: string;
  /** Quarter label of the latest rebalanced finish ("" when the plan is blocked). */
  rebalancedFinish: string;
  peakBacklog: number | null;
  longestLag: number | null;
  /** Per quarter q ≤ target: Σ demand q..T ÷ Σ working weeks q..T; 0 after T. */
  capacityNeededRow: number[];
  /** Max of the row above (hrs/week). */
  capacityNeededForTarget: number;
  /** MAX(0, needed − capacity in use) ÷ std hours (people, not rounded). */
  gapToTargetPeople: number;
  /** Demand P6 places after the target quarter. */
  p6HoursAfterTarget: number;
  /** What `remainingP6` covers compared with all remaining P6 hours (the scope note of the Rebalancing page). */
  scope: RemainingScope;
}

/**
 * Scope of `remainingP6`: the model counts 600-series teams on the modelled hulls only. These figures explain the
 * difference to "Remaining hours" over every P6 row (all teams, all projects) shown elsewhere in the app.
 */
export interface RemainingScope {
  /** Σ Remaining over every P6 row (all teams, all projects). */
  remainingAllRows: number;
  /** Σ Remaining of teams that do not start with "6" (all projects). */
  remainingOtherTeams: number;
  /** Distinct first characters of those teams' codes, sorted (e.g. `["7"]` → "7xx teams"). */
  otherTeamPrefixes: string[];
  /** Σ Remaining of 600-series teams on projects that are not modelled (data check 4). */
  remainingUnmodelledProjects: number;
}

/**
 * Capacity scenario keys. `excludingDuplicates` is an app sensitivity row (not in the workbook): the basis in use
 * re-measured without the counted hulls whose history duplicates another counted hull (check H-08).
 */
export type CapacityScenarioKey = 'inUse' | 'recent26' | 'best13' | 'excludingDuplicates';

/** One capacity scenario (Results rows 23–25, plus the app's sensitivity rows). */
export interface CapacityScenario {
  key: CapacityScenarioKey;
  label: string;
  /** Capacity in hrs/week. */
  capacity: number;
  /** Capacity ÷ standard hours per person-week (people-equivalent). */
  people: number;
  /** Quarter label of the latest finish over all hulls ("After Q3 2029" when hours are left unscheduled). */
  rebalancedFinish: string;
  /** Counted hulls left out of the capacity history for this row (`excludingDuplicates` only). */
  excludedHulls?: string[];
  /** Finish label per project (input order). */
  finish: string[];
  finishIndex: number[];
  lag: number[];
  longestLag: number;
  peakBacklog: number;
  /** Scheduled hours per project (input order) per quarter. */
  scheduled: number[][];
  notScheduled: number;
}

/** Trade-family severity. */
export type Severity = '' | 'None' | 'Low' | 'Medium' | 'High';

/** Primary cause of a bottleneck. */
export type PrimaryCause =
  | ''
  | 'No capacity history'
  | 'No bottleneck'
  | 'Not enough capacity'
  | 'Overdue work dated on the data date'
  | 'Peak overload (timing)';

/** Workings behind a trade row (Trades rows 30–117). */
export interface TradeWorkings {
  /** (A) P6 planned hours incl. margin (no milestone cap, always P6 dates). */
  planned: number[];
  /** (B) Hours worked at capacity. */
  worked: number[];
  /** (C) Backlog at quarter end. */
  backlog: number[];
  cumPlanned: number[];
  cumWorked: number[];
  /** (F) Lag. */
  lag: number[];
  /** (G) Rate needed per quarter. */
  rateNeeded: number[];
  /** Last quarter with planned > 0.5 h (0 when none). */
  lastP6Quarter: number;
}

/** One trade family row of the Trades sheet (columns A–Z). */
export interface TradeRow {
  code: string;
  name: string;
  pool: string;
  /** D */ remainingInclMargin: number;
  /** E */ recent26: number;
  /** F */ best13: number;
  /** G – capacity used: (Recent or Best per the basis) × factor; no reservation. */ capacityUsed: number;
  /** H */ p6Finish: string;
  /** I */ finishAtCapacity: string;
  /** J */ longestLag: number | null;
  /** K */ peakBacklog: number | null;
  /** L */ result: string;
  /** M */ rateNeeded: number | null;
  /** N */ neededOverCapacity: number | null;
  /** O */ peakQuarterOverCapacity: number | null;
  /** P */ firstWeekHours: number;
  /** Q */ completedVsBudget: number | null;
  /** R */ inProgressVsBudget: number | null;
  /** S */ crewVsProven: number | null;
  /** T */ shareRecentOnOtherHulls: number | null;
  /** U */ averageFloatWeeks: number | null;
  /** V */ shareNoFloat: number | null;
  /** W */ rankScore: number;
  /** X */ severity: Severity;
  /** Y */ primaryCause: PrimaryCause;
  /** Z */ finishQuarterIndex: number;
  workings: TradeWorkings;
}

/** Trades block plus the Results trade-check summary (Results B31:B33). */
export interface TradesResult {
  rows: TradeRow[];
  totalRemaining: number;
  totalCapacityUsed: number;
  /** Count of results starting "Runs", "Cannot" or "No cap". */
  familiesBehind: number;
  /** e.g. "Paint – 2 quarters" or "None". */
  furthestBehind: string;
  /** Label of the latest family finish. */
  latestTradeFinish: string;
}

/** One row of the top-8 bottleneck table. */
export interface BottleneckRow {
  rank: number;
  /** 1-based row of the family in `TradesResult.rows`. */
  tradeIndex: number;
  /** "67 – Paint". */
  family: string;
  code: string;
  name: string;
  severity: Severity;
  lag: number;
  cause: PrimaryCause;
  /** Evidence sentence (contains "\n"). */
  evidence: string;
  /** What-to-do sentence. */
  action: string;
}

/** Bottlenecks bar-chart data (rank order). */
export interface BottleneckChartRow {
  name: string;
  recent26: number;
  /** "Proven capacity" = capacity used (G). */
  proven: number;
  rateNeeded: number;
}

/** One quarter of the "Trade in detail" chart. */
export interface TradeDetailRow {
  quarter: number;
  label: string;
  planned: number;
  worked: number;
  capacity: number;
  backlog: number;
}

/** Quarterly detail for the trade family shown in the "Trade in detail" chart. */
export interface TradeDetail {
  familyCode: string;
  /** e.g. "Trade in detail: 67 – Paint". */
  title: string;
  /** 1-based index in the trades table, 0 when the family is not listed. */
  familyIndex: number;
  rows: TradeDetailRow[];
}

/** Ranked bottleneck rows plus the teams-to-watch readings (the Bottlenecks sheet). */
export interface BottlenecksResult {
  top: BottleneckRow[];
  chart: BottleneckChartRow[];
  detail: TradeDetail;
}

/** One "Teams to watch" row (Bottlenecks rows 39–50). */
export interface TeamWatchRow {
  team: string;
  family: string;
  recent26: number;
  best13: number;
  remainingInclMargin: number;
  firstWeekHours: number;
  /** Average hrs/week needed to the team's last Remaining Finish; `null` when no remaining hours. */
  rateNeeded: number | null;
  reading: string;
  measured: string;
}

/** Status class of a data check: OK (green), Info (amber), action needed (red). */
export type DataCheckLevel = 'ok' | 'info' | 'action';

/** One row of the Results "Data checks" block. */
export interface RebalanceDataCheck {
  /** 1..12 in workbook order. */
  id: number;
  check: string;
  value: number | string;
  status: string;
  level: DataCheckLevel;
}

/** Complete result of `runScenario`. */
export interface ScenarioResult {
  /** "P6 data date 15-Nov-2026   |   plan starts …" (Results!A2). */
  header: string;
  planStatus: PlanStatus;
  /** "OK – 3 item(s) for information below" (Results!B6). */
  dataChecksStatus: string;
  dates: ScenarioDates;
  margin: MarginResult;
  quarters: PlanQuarter[];
  capacity: CapacityResult;
  demand: DemandResult;
  /** `null` when the inputs block the plan (priorities not each used once). */
  plan: RebalancedPlan | null;
  summary: ResultsSummary;
  /** In use, Recent, Best (empty when the plan is blocked). */
  scenarios: CapacityScenario[];
  trades: TradesResult;
  bottlenecks: BottlenecksResult;
  teamsToWatch: TeamWatchRow[];
  dataChecks: RebalanceDataCheck[];
}
