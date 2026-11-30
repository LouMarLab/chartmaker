/**
 * Side-by-side comparison of 2–4 rebalancing scenarios (SPEC §9.4).
 * The first scenario is the baseline; every delta is "scenario − baseline".
 */
import type { PlanStatusCode } from './result';

/** Headline figures of one scenario. */
export interface ComparedScenario {
  name: string;
  planStatus: PlanStatusCode;
  capacityInUse: number;
  remainingInclMargin: number;
  /** Rebalanced finish label per project of the baseline's project list ("" when absent or blocked). */
  finishes: string[];
  /** Latest rebalanced finish label. */
  rebalancedFinish: string;
  longestLag: number | null;
  peakBacklog: number | null;
  capacityNeededForTarget: number;
  gapToTargetPeople: number;
  notScheduled: number;
}

/** Finish of one project across the scenarios. */
export interface ProjectFinishDiff {
  project: string;
  /** Finish label per scenario. */
  labels: string[];
  /** Finish quarter index per scenario (13 = after the window; `null` = not modelled / blocked). */
  indices: (number | null)[];
  /** Quarters later than the baseline (`null` when either side has no finish). */
  deltaQuarters: (number | null)[];
}

/** One quarter of the comparison table (aligned by quarter start date). */
export interface QuarterDiffRow {
  label: string;
  startIso: string;
  /** Per scenario (`null` when the scenario has no such quarter or no plan). */
  demand: (number | null)[];
  capacity: (number | null)[];
  scheduled: (number | null)[];
  backlog: (number | null)[];
  /** scheduled − baseline scheduled. */
  deltaScheduled: (number | null)[];
  /** backlog − baseline backlog. */
  deltaBacklog: (number | null)[];
}

/** Side-by-side comparison of 2–4 scenario results against the first (baseline) scenario. */
export interface ScenarioComparison {
  /** Name of the baseline (first) scenario. */
  baseline: string;
  scenarios: ComparedScenario[];
  projects: ProjectFinishDiff[];
  quarters: QuarterDiffRow[];
  /** Plain-language warnings (e.g. scenarios run on different data dates). */
  warnings: string[];
}
