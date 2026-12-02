/**
 * Check-register findings that bear on the Rebalancing model's capacity basis (QA CM-02). The Rebalancing page shows
 * them next to its status banner and feeds the H-08 duplicate pairs into the "Excluding duplicate hulls" capacity
 * sensitivity row. Read-only over the session's check run: the check engine is not changed.
 */
import type { CheckResult, CheckRunSummary, CheckSeverity, Finding } from '@chartmaker/contracts';
import type { DuplicateHullPair } from '@chartmaker/rebalance';

/**
 * History checks that change what the capacity basis means: hours on uncounted hulls / copies (H-04), counted hulls
 * duplicating another hull (H-08) and the capacity swing of one hull (H-14). Every RB-xx check is relevant as well.
 */
export const CAPACITY_CHECK_IDS: readonly string[] = ['H-04', 'H-08', 'H-14'];

/** Whether a check bears on the Rebalancing model. */
export function isCapacityCheck(checkId: string): boolean {
  return CAPACITY_CHECK_IDS.includes(checkId) || checkId.startsWith('RB-');
}

/** Severities the page treats as warnings that affect the plan (High and Review). */
const WARNING: ReadonlySet<CheckSeverity> = new Set<CheckSeverity>(['high', 'review']);

/** One check's warnings for the Rebalancing page. */
export interface CapacityWarningGroup {
  checkId: string;
  /** Highest severity among the warnings. */
  severity: 'high' | 'review';
  findings: Finding[];
}

/** Results of a run that cover one of `datasetIds` (all results when `datasetIds` is empty). */
function resultsFor(checks: CheckRunSummary | null, datasetIds: readonly string[]): CheckResult[] {
  if (!checks) return [];
  if (datasetIds.length === 0) return checks.results;
  const ids = new Set(datasetIds);
  return checks.results.filter((r) => r.datasetIds.some((d) => ids.has(d)));
}

/**
 * High and Review findings of the capacity-relevant checks (H-04, H-08, H-14, RB-xx), grouped by check, High
 * groups first. `datasetIds` limits them to the upload the model runs on.
 */
export function capacityWarnings(checks: CheckRunSummary | null, datasetIds: readonly string[] = []): CapacityWarningGroup[] {
  const groups: CapacityWarningGroup[] = [];
  for (const r of resultsFor(checks, datasetIds)) {
    if (!isCapacityCheck(r.checkId) || r.status === 'error') continue;
    const findings = r.findings.filter((f) => WARNING.has(f.severity));
    if (findings.length === 0) continue;
    groups.push({ checkId: r.checkId, severity: findings.some((f) => f.severity === 'high') ? 'high' : 'review', findings });
  }
  return groups.sort((a, b) => (a.severity === b.severity ? 0 : a.severity === 'high' ? -1 : 1));
}

/** Number of warning findings in the groups. */
export function warningCount(groups: readonly CapacityWarningGroup[]): number {
  return groups.reduce((n, g) => n + g.findings.length, 0);
}

/**
 * Duplicate hull pairs reported by H-08 (`a` copies `b`), in the check's order. Whether a pair is excluded depends on
 * the scenario's own counted list (`duplicateHullsToExclude` in the rebalance package), not on the finding's
 * severity, so the row follows the levers.
 */
export function duplicateHullPairs(checks: CheckRunSummary | null, datasetIds: readonly string[] = []): DuplicateHullPair[] {
  const out: DuplicateHullPair[] = [];
  for (const r of resultsFor(checks, datasetIds)) {
    if (r.checkId !== 'H-08') continue;
    for (const f of r.findings) {
      const a = f.values['a'];
      const b = f.values['b'];
      if (typeof a === 'string' && typeof b === 'string') out.push({ duplicate: a, original: b });
    }
  }
  return out;
}
