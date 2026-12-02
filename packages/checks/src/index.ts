/**
 * `@chartmaker/checks` – the rule-based check library (docs/CHECKS.md): 102 checks over PvA / PSR, P6 assignments,
 * P6 history, rebalancing data checks and cross-dataset comparisons; threshold profiles; the PVA-11 data-confidence
 * rating and negative-pair register; and the deterministic insight engine. No AI: every finding names its rule,
 * numbers and thresholds.
 *
 * Main entry points: {@link runAllChecks}, {@link runCheck}, {@link resolveThresholds}, {@link buildInsights}.
 *
 * @packageDocumentation
 */
export type { CheckContext, CheckImplementation, RebalanceRun, ThresholdMap } from './types';
export { CHECKS, CHECK_DEFINITIONS, getCheck } from './registry';
export { runAllChecks, runAllChecksAsync, CheckRunCancelled, runCheck, createContext, ratingsOf, badgesOf, type RunOptions, type AsyncRunOptions } from './run';
export {
  defaultThresholds,
  resolveThresholds,
  validateProfile,
  validateThresholdValue,
  WORKBOOK_DEFAULTS_PROFILE,
  type ThresholdIssue,
} from './profiles';
export { applyScope, scopeClauses } from './scope';
export {
  buildInsights,
  rankInsights,
  topFindings,
  INSIGHT_TEMPLATES,
  BOTTLENECK_CAUSES,
  causeNextStep,
  type InsightInput,
} from './insights';
export {
  buildReview,
  pvaReviews,
  rateWorkstream,
  ratingOptionsOf,
  workstreamKey,
  DEFAULT_RATING_OPTIONS,
  type PvaReview,
  type RatedWorkstream,
  type RatingOptions,
  type RatingOutcome,
  type PvaRollup,
} from './pva/review';
export {
  buildPvaModel,
  metricsOf,
  negativePairs,
  auditRow,
  PVA_SLOTS,
  type PvaModel,
  type PvaMetrics,
  type NegativePair,
  type SlotMode,
  type Workstream,
  type ScodeRow,
  type SlotCell,
  windowSums,
} from './pva/model';
export { recentWindowOf, sheetStreak } from './pva/review-checks';
export {
  rebalanceRunOf,
  scenarioFromWorkbookInputs,
  rebalanceDataOf,
  rbSummary,
} from './rebalance';
export { formatNumber, renderTemplate } from './util/format';
export {
  reconcileTable,
  type ReconcileResult,
  type ReconcileTable,
  type ReconcileColumn,
  type ReconcileSummary,
  RECONCILE_KEYS,
  reconcileBreakdown,
  type ReconcileBreakdown,
  type ReconcileGroup,
} from './cross/reconcile';
export { chronological, dataDateOf } from './util/bundles';
