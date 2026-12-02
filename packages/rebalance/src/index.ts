/**
 * @chartmaker/rebalance – the manhour rebalancing model (docs/REBALANCING_SPEC.md).
 *
 * Main entry points: {@link runScenario} and {@link compareScenarios}. The building blocks are exported for the
 * UI (help, what-if widgets) and for tests.
 */
export {
  runScenario,
  duplicateHullsToExclude,
  PLAN_OK_TEXT,
  type RunOptions,
  type DuplicateHullPair,
} from './run';
export {
  LEVER_BOUNDS,
  leverIssues,
  leverValue,
  formatLever,
  type LeverBound,
  type LeverKey,
  type LeverIssue,
} from './levers';
export { compareScenarios, runAndCompare, type NamedResult, type NamedInputs } from './compare';
export { solveLp, lpCheck, objectivesAgree } from './lp';
export type { LinearProgram, LpSolution, LpStatus, LpOptions, LpCheckResult } from './lp';
export {
  greedyFill,
  lagRow,
  finishIndex,
  objectiveValue,
  priorityWeight,
  rateNeededRow,
  prioritiesValid,
  UNSCHEDULED_PENALTY,
} from './plan';
export {
  spreadShares,
  curveCdf,
  curveWeights,
  bellBounds,
  firstQuarter,
  lastQuarter,
} from './demand';
export {
  buildQuarters,
  quarterNumber,
  targetQuarterIndex,
  finishLabel,
  quarterStartOf,
  NQ,
} from './quarters';
export type { QuarterDef } from './quarters';
export {
  MAX_DATE_SERIAL,
  serialToIso,
  isoToSerial,
  serialToYmd,
  dateSerial,
  edate,
  eomonth,
  networkdays,
  weekdayMon0,
  quarterLabel,
  formatDdMmmYyyy,
  roundHalfAway,
  roundUp,
  textInt,
  textPct,
  textOneDp,
  normCdf,
  erfc,
} from './excel';
export {
  evidenceText,
  actionText,
  alsoContributing,
  teamReading,
  teamMeasured,
  tradeResultText,
} from './texts';
export { dataChecks, dataChecksSummary, checkLevel } from './checks';
export { severityOf, primaryCauseOf } from './trades';
