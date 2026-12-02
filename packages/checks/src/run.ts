/**
 * Running checks: one check, or the whole library with insights, ratings and filter-panel badges
 * (`CheckRunSummary`, contracts/engine.ts).
 *
 * @packageDocumentation
 */
import type {
  CheckResult,
  CheckRunSummary,
  CheckSeverity,
  DataConfidenceRating,
  DatasetBundle,
  FilterClause,
  FilterState,
  ThresholdProfileBody,
} from '@chartmaker/contracts';
import { SEVERITY_ORDER } from '@chartmaker/contracts';
import { buildInsights } from './insights';
import { resolveThresholds } from './profiles';
import { pvaReviews, workstreamKey } from './pva/review';
import { CHECKS, getCheck } from './registry';
import { applyScope, scopeClauses } from './scope';
import type { CheckContext, RebalanceRun, ThresholdMap } from './types';
import { highestSeverity } from './util/result';

/** Options of {@link runAllChecks} / {@link runCheck}. */
export interface RunOptions {
  /** A rebalancing result to reuse for the RB checks and bottleneck insights. */
  rebalance?: RebalanceRun;
  /** Restrict the run to these check ids. */
  checkIds?: readonly string[];
  /** Clock for `durationMs` (injected in tests; reporting only, never used in logic). */
  clock?: () => number;
  /** Earlier uploads for the between-upload checks only (see {@link CheckContext.previous}). */
  previous?: readonly DatasetBundle[];
}

/** Fields whose values become filter-panel badge keys (`team:618`). */
const BADGE_FIELDS = new Set([
  'team',
  'hull',
  'teamSheet',
  'family',
  'project',
  'department',
  'resource',
]);

function defaultClock(): number {
  return globalThis.performance?.now() ?? 0;
}

function guarded(id: string, ctx: CheckContext): CheckResult {
  const c = getCheck(id);
  if (!c)
    return {
      checkId: id,
      datasetIds: [],
      status: 'error',
      severity: 'ok',
      counts: {},
      hoursInvolved: 0,
      findings: [],
      thresholdsUsed: {},
      error: `unknown check ${id}`,
    };
  try {
    return c.run(ctx);
  } catch (e) {
    return {
      checkId: id,
      datasetIds: ctx.bundles.map((b) => b.meta.id),
      status: 'error',
      severity: 'ok',
      counts: {},
      hoursInvolved: 0,
      findings: [],
      thresholdsUsed: { ...ctx.thresholds },
      error: e instanceof Error ? e.message : String(e),
    };
  }
}

function applySeverityOverride(r: CheckResult, s: CheckSeverity | undefined): CheckResult {
  if (!s || r.findings.length === 0) return r;
  const findings = r.findings.map((f) => ({ ...f, severity: s }));
  return { ...r, findings, severity: highestSeverity(findings) };
}

/** Creates the shared run context for a set of bundles, a profile and a scope. */
export function createContext(
  bundles: readonly DatasetBundle[],
  profile?: ThresholdProfileBody | null,
  scope?: readonly FilterClause[] | FilterState | null,
  rebalance?: RebalanceRun,
  previous?: readonly DatasetBundle[],
): { ctx: CheckContext; thresholds: Record<string, ThresholdMap> } {
  const clauses = scopeClauses(scope);
  const thresholds = resolveThresholds(profile);
  const ctx: CheckContext = {
    bundles: applyScope(bundles, clauses),
    ...(previous?.length ? { previous: applyScope(previous, clauses) } : {}),
    thresholds: {},
    cache: new Map(),
    allThresholds: thresholds,
    ...(clauses.length > 0 ? { scope: clauses } : {}),
    ...(rebalance ? { rebalance } : {}),
  };
  return { ctx, thresholds };
}

/** Runs one check (never throws: unknown ids and rule errors come back with status `error`). */
export function runCheck(
  id: string,
  bundles: readonly DatasetBundle[],
  profile?: ThresholdProfileBody | null,
  scope?: readonly FilterClause[] | FilterState | null,
  options: RunOptions = {},
): CheckResult {
  const { ctx, thresholds } = createContext(bundles, profile, scope, options.rebalance, options.previous);
  const r = guarded(id, { ...ctx, thresholds: thresholds[id] ?? {} });
  return applySeverityOverride(r, profile?.severityOverrides?.[id]);
}

/** PVA-11 ratings keyed `sheet:code` (e.g. `610:612`). */
export function ratingsOf(
  ctx: CheckContext,
  thresholds: Record<string, ThresholdMap>,
): Record<string, DataConfidenceRating> {
  const out: Record<string, DataConfidenceRating> = {};
  for (const r of pvaReviews(ctx, thresholds['PVA-11'] ?? {}))
    for (const w of r.workstreams) {
      const k = workstreamKey(w.ws);
      if (!(k in out)) out[k] = w.outcome.rating;
    }
  return out;
}

/** Highest severity per `<field>:<value>` from the findings' "Show me" filters. */
export function badgesOf(results: readonly CheckResult[]): Record<string, CheckSeverity> {
  const out: Record<string, CheckSeverity> = {};
  for (const r of results)
    for (const f of r.findings)
      for (const c of f.showMe.filter) {
        if (c.kind !== 'values' || c.mode !== 'include' || !BADGE_FIELDS.has(c.field)) continue;
        for (const v of c.values) {
          if (v === null) continue;
          const k = `${c.field}:${String(v)}`;
          const cur = out[k];
          if (!cur || SEVERITY_ORDER.indexOf(f.severity) > SEVERITY_ORDER.indexOf(cur))
            out[k] = f.severity;
        }
      }
  return out;
}

/**
 * Runs the whole library (or `options.checkIds`) on the bundles with a threshold profile and an optional scope,
 * and returns the results in catalogue order, the ranked insights, the PVA-11 ratings and the filter badges.
 * Checks disabled by the profile are skipped; severity overrides are applied to their findings.
 */
export function runAllChecks(
  bundles: readonly DatasetBundle[],
  profile?: ThresholdProfileBody | null,
  scope?: readonly FilterClause[] | FilterState | null,
  options: RunOptions = {},
): CheckRunSummary {
  const clock = options.clock ?? defaultClock;
  const t0 = clock();
  const { ctx, thresholds } = createContext(bundles, profile, scope, options.rebalance, options.previous);
  const disabled = new Set(profile?.disabledChecks ?? []);
  const wanted = options.checkIds ? new Set(options.checkIds) : null;
  const results: CheckResult[] = [];
  for (const c of CHECKS) {
    const id = c.definition.id;
    if (disabled.has(id) || (wanted && !wanted.has(id))) continue;
    const r = guarded(id, { ...ctx, thresholds: thresholds[id] ?? {} });
    results.push(applySeverityOverride(r, profile?.severityOverrides?.[id]));
  }
  const insights = buildInsights({ ctx, thresholds, results });
  return {
    results,
    insights,
    ratings: ratingsOf(ctx, thresholds),
    badges: badgesOf(results),
    durationMs: Math.max(0, clock() - t0),
  };
}

/** Thrown by {@link runAllChecksAsync} when its run was cancelled. */
export class CheckRunCancelled extends Error {
  constructor() {
    super('Check run cancelled (a newer run replaced it).');
    this.name = 'CheckRunCancelled';
  }
}

/** Options of {@link runAllChecksAsync}. */
export interface AsyncRunOptions extends RunOptions {
  /** Checked between chunks; returning true stops the run with {@link CheckRunCancelled}. */
  shouldStop?: () => boolean;
  /** Progress after each chunk (checks done, total). */
  onProgress?: (done: number, total: number) => void;
  /** Checks per chunk before yielding to the event loop (default 8). */
  chunkSize?: number;
  /** How to yield (default: a macrotask, so queued worker messages – queries, cancels – run in between). */
  yieldNow?: () => Promise<void>;
}

/**
 * {@link runAllChecks} in chunks (m14): yields to the event loop every few checks so a worker keeps answering
 * queries during a long run, reports progress, and can be cancelled between chunks. Same results as the
 * synchronous run.
 */
export async function runAllChecksAsync(
  bundles: readonly DatasetBundle[],
  profile?: ThresholdProfileBody | null,
  scope?: readonly FilterClause[] | FilterState | null,
  options: AsyncRunOptions = {},
): Promise<CheckRunSummary> {
  const clock = options.clock ?? defaultClock;
  const t0 = clock();
  const yieldNow = options.yieldNow ?? ((): Promise<void> => new Promise((r) => setTimeout(r, 0)));
  const chunk = Math.max(1, options.chunkSize ?? 8);
  const { ctx, thresholds } = createContext(bundles, profile, scope, options.rebalance, options.previous);
  const disabled = new Set(profile?.disabledChecks ?? []);
  const wanted = options.checkIds ? new Set(options.checkIds) : null;
  const todo = CHECKS.filter((c) => !disabled.has(c.definition.id) && (!wanted || wanted.has(c.definition.id)));
  const results: CheckResult[] = [];
  for (let i = 0; i < todo.length; i++) {
    if (i % chunk === 0) {
      if (i > 0) {
        options.onProgress?.(i, todo.length);
        await yieldNow();
      }
      if (options.shouldStop?.()) throw new CheckRunCancelled();
    }
    const id = (todo[i] as (typeof CHECKS)[number]).definition.id;
    const r = guarded(id, { ...ctx, thresholds: thresholds[id] ?? {} });
    results.push(applySeverityOverride(r, profile?.severityOverrides?.[id]));
  }
  options.onProgress?.(todo.length, todo.length);
  if (options.shouldStop?.()) throw new CheckRunCancelled();
  const insights = buildInsights({ ctx, thresholds, results });
  return {
    results,
    insights,
    ratings: ratingsOf(ctx, thresholds),
    badges: badgesOf(results),
    durationMs: Math.max(0, clock() - t0),
  };
}
