/**
 * Core types of the check library: a check implementation is its catalogue definition plus a pure `run`.
 *
 * @packageDocumentation
 */
import type {
  CheckDefinition,
  CheckResult,
  DatasetBundle,
  FilterClause,
  ScenarioInputs,
  ScenarioResult,
  ThresholdValue,
} from '@chartmaker/contracts';

/** Resolved thresholds of one check (key → value; defaults already merged with the profile). */
export type ThresholdMap = Readonly<Record<string, ThresholdValue>>;

/** A rebalancing run whose data checks the RB checks report (computed once, shared). */
export interface RebalanceRun {
  /** Scenario inputs used. */
  inputs: ScenarioInputs;
  /** The model result (`runScenario`). */
  result: ScenarioResult;
  /** Dataset ids the run covered (assignments, history, inputs). */
  datasetIds: string[];
}

/**
 * Everything a check needs: the (scope-filtered) bundles, its resolved thresholds and a memo shared by all
 * checks of one run (derived models such as the PvA slot grid are built once).
 */
export interface CheckContext {
  /** Datasets in scope (facts already filtered by {@link CheckContext.scope}). */
  bundles: readonly DatasetBundle[];
  /**
   * Earlier uploads of the datasets in scope (distinct content, at most one per kind), read only by the checks that
   * compare two uploads (P6-26…28, H-09/10, X-05, X-07). Every other check sees {@link CheckContext.bundles} only, so
   * an earlier pull is never counted twice.
   */
  previous?: readonly DatasetBundle[];
  /** Resolved thresholds of this check. */
  thresholds: ThresholdMap;
  /** Entity filter that was applied to the facts ("Top findings for the current filters"). */
  scope?: readonly FilterClause[];
  /** Memo shared by every check of one run. */
  cache: Map<string, unknown>;
  /** A rebalancing result to reuse for the RB checks (otherwise computed from the bundles). */
  rebalance?: RebalanceRun;
  /** Thresholds of every check (for checks that read another check's settings, e.g. milestones). */
  allThresholds?: Readonly<Record<string, ThresholdMap>>;
}

/** One check of the library: catalogue entry plus its rule. `run` never throws (the runner guards it). */
export interface CheckImplementation {
  /** Catalogue entry (docs/CHECKS.md). */
  definition: CheckDefinition;
  /** Runs the rule on the context. */
  run(ctx: CheckContext): CheckResult;
}
