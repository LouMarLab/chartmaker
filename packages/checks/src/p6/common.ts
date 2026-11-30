/**
 * Shared helpers of the P6 assignment checks: rule checks that flag rows and report them grouped by team.
 *
 * @packageDocumentation
 */
import type {
  CheckDefinition,
  CheckResult,
  CheckSeverity,
  DatasetBundle,
  FactAssignment,
  Finding,
  ScenarioProject,
} from '@chartmaker/contracts';
import { DEFAULT_SCENARIO_INPUTS } from '@chartmaker/contracts';
import type { CheckContext, ThresholdMap } from '../types';
import { asgBundles, asgRows, ids } from '../util/bundles';
import { fmtHours } from '../util/format';
import { makeFinding, makeResult, notEnoughData, valuesClause } from '../util/result';
import { compareCodes } from '../util/stats';

/** Hours tolerance for "= 0" and equality tests on P6 hours. */
export const HOURS_EPS = 0.005;

/** Totals of a set of assignment rows. */
export interface RowTotals {
  rows: number;
  budget: number;
  actual: number;
  remaining: number;
}

/** Sums budget/actual/remaining. */
export function totals(rows: readonly FactAssignment[]): RowTotals {
  const t = { rows: rows.length, budget: 0, actual: 0, remaining: 0 };
  for (const r of rows) {
    t.budget += r.budgetHrs;
    t.actual += r.actualHrs;
    t.remaining += r.remainingHrs;
  }
  return t;
}

/** `B 1,200 / A 1,124 / R 0` text. */
export function totalsText(t: RowTotals): string {
  return `B ${fmtHours(t.budget)} / A ${fmtHours(t.actual)} / R ${fmtHours(t.remaining)} h`;
}

/** Filter isolating a team on a dataset. */
export function teamFilter(team: string): Finding['showMe']['filter'] {
  return [valuesClause('team', [team])];
}

/** `not-enough-data` for checks without assignments. */
export function noAsg(def: CheckDefinition, ctx: CheckContext): CheckResult {
  return notEnoughData(def, ctx.thresholds, 'no P6 assignment rows in the current scope');
}

/** Options of {@link groupedRowCheck}. */
export interface GroupedRule {
  /** Which rows the rule flags. */
  flag: (r: FactAssignment, b: DatasetBundle) => boolean;
  /** Severity of a team group. */
  severity: (rows: FactAssignment[], t: RowTotals) => CheckSeverity;
  /** Sentence after `Team 612: ` (`3 rows are Completed with Remaining > 0`). */
  describe: (rows: FactAssignment[], t: RowTotals) => string;
  /** Hours to rank by (default remaining + actual). */
  hours?: (t: RowTotals) => number;
  /** Extra counts for the whole run. */
  extraCounts?: (flagged: FactAssignment[], all: FactAssignment[]) => Record<string, number>;
  /** Group key (default team). */
  groupBy?: (r: FactAssignment) => string;
  /** Group label prefix (default `Team`). */
  groupLabel?: string;
  /** Rows considered (default all). */
  population?: (r: FactAssignment) => boolean;
}

/**
 * Runs a row rule on every assignment dataset and reports one finding per team (or other group), with the
 * flagged rows as source references (first 50) and totals in the values.
 */
export function groupedRowCheck(
  def: CheckDefinition,
  ctx: CheckContext,
  rule: GroupedRule,
): CheckResult {
  const t: ThresholdMap = ctx.thresholds;
  const bundles = asgBundles(ctx);
  if (bundles.length === 0) return noAsg(def, ctx);
  const findings: Finding[] = [];
  const counts: Record<string, number> = { rows: 0, budget: 0, actual: 0, remaining: 0 };
  const keyOf = rule.groupBy ?? ((r: FactAssignment) => r.team);
  const label = rule.groupLabel ?? 'Team';
  for (const b of bundles) {
    const pop = asgRows(b).filter((r) => (rule.population ? rule.population(r) : true));
    const flagged = pop.filter((r) => rule.flag(r, b));
    const tt = totals(flagged);
    counts.rows! += tt.rows;
    counts.budget! += tt.budget;
    counts.actual! += tt.actual;
    counts.remaining! += tt.remaining;
    if (rule.extraCounts)
      for (const [k, v] of Object.entries(rule.extraCounts(flagged, pop)))
        counts[k] = (counts[k] ?? 0) + v;
    const groups = new Map<string, FactAssignment[]>();
    for (const r of flagged) {
      const k = keyOf(r);
      const list = groups.get(k);
      if (list) list.push(r);
      else groups.set(k, [r]);
    }
    for (const [k, rows] of [...groups.entries()].sort((a, c) => compareCodes(a[0], c[0]))) {
      const gt = totals(rows);
      findings.push(
        makeFinding(def, t, {
          key: k,
          label: `${label} ${k}`,
          datasetId: b.meta.id,
          severity: rule.severity(rows, gt),
          message: `${label} ${k}: ${rule.describe(rows, gt)} (${totalsText(gt)}).`,
          values: { rows: gt.rows, budget: gt.budget, actual: gt.actual, remaining: gt.remaining },
          hours: rule.hours ? rule.hours(gt) : gt.remaining + gt.actual,
          sourceRefs: rows.map((r) => r.sourceRef),
          filter: label === 'Team' ? teamFilter(k) : [],
        }),
      );
    }
  }
  return makeResult(def, t, findings, {
    datasetIds: ids(bundles),
    counts,
    value: counts.rows ?? 0,
  });
}

/** Plural helper: `1 row` / `3 rows`. */
export function rowsText(n: number): string {
  return `${n} row${n === 1 ? '' : 's'}`;
}

/** Scenario projects (modelled hulls with milestones): the uploaded Rebalancing Inputs, else the workbook defaults. */
export function scenarioProjects(ctx: CheckContext): ScenarioProject[] {
  if (ctx.rebalance) return ctx.rebalance.inputs.projects;
  for (const b of ctx.bundles) {
    const ri = b.tables.rebalancing_inputs;
    if (ri && ri.projects.length > 0)
      return ri.projects.map((p, i) => ({
        code: p.code,
        priority: p.priority ?? i + 1,
        milestone: p.milestone,
      }));
  }
  return DEFAULT_SCENARIO_INPUTS.projects.map((p) => ({ ...p }));
}

/** Lower-cased project codes of the modelled hulls. */
export function modelledProjects(ctx: CheckContext): Set<string> {
  return new Set(scenarioProjects(ctx).map((p) => p.code.trim().toLowerCase()));
}

/** Plan start serial of an assignment dataset (max data date + 1). */
export function planStartOf(rows: readonly FactAssignment[]): number {
  let dd = 0;
  for (const r of rows) dd = Math.max(dd, r.dataDate);
  return Math.floor(dd) + 1;
}

/** Historical overrun Σ actual ÷ Σ budget − 1 of completed 600s rows, excluding the listed teams. */
export function historicalOverrun(
  rows: readonly FactAssignment[],
  excluded: readonly string[],
): number | null {
  let a = 0;
  let bud = 0;
  for (const r of rows) {
    if (r.status !== 'Completed' || !r.team.startsWith('6') || excluded.includes(r.team)) continue;
    a += r.actualHrs;
    bud += r.budgetHrs;
  }
  return bud === 0 ? null : a / bud - 1;
}
