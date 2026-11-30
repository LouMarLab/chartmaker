/**
 * Side-by-side comparison of 2–4 scenario results (SPEC §9.4). The first entry is the baseline.
 */
import type {
  ComparedScenario,
  ProjectFinishDiff,
  QuarterDiffRow,
  RebalanceData,
  ScenarioComparison,
  ScenarioInputs,
  ScenarioResult,
} from '@chartmaker/contracts';
import { lc } from './prepare';
import { type RunOptions, runScenario } from './run';

/** A named scenario result. */
export interface NamedResult {
  name: string;
  result: ScenarioResult;
}

/** A named scenario definition. */
export interface NamedInputs {
  name: string;
  inputs: ScenarioInputs;
}

const delta = (a: number | null, b: number | null): number | null =>
  a === null || b === null ? null : a - b;

/** Compares 2–4 scenario results. Throws when fewer than 2 or more than 4 are given. */
export function compareScenarios(entries: readonly NamedResult[]): ScenarioComparison {
  if (entries.length < 2 || entries.length > 4) {
    throw new RangeError(`compareScenarios needs 2 to 4 scenarios, got ${entries.length}`);
  }
  const base = entries[0]!;
  const warnings: string[] = [];
  const dd = new Set(entries.map((e) => e.result.dates.dataDateIso));
  if (dd.size > 1)
    warnings.push(`The scenarios use different P6 data dates (${[...dd].join(', ')}).`);

  // Projects: the baseline's list, then any project only other scenarios model.
  const projectCodes: string[] = [];
  for (const e of entries) {
    for (const d of e.result.demand.byProject) {
      if (!projectCodes.some((p) => lc(p) === lc(d.project))) projectCodes.push(d.project);
    }
  }
  const finishOf = (r: ScenarioResult, code: string) =>
    r.plan?.byProject.find((p) => lc(p.project) === lc(code)) ?? null;

  const scenarios: ComparedScenario[] = entries.map(({ name, result: r }) => ({
    name,
    planStatus: r.planStatus.code,
    capacityInUse: r.capacity.inUse,
    remainingInclMargin: r.summary.remainingInclMargin,
    finishes: projectCodes.map((c) => finishOf(r, c)?.finishLabel ?? ''),
    rebalancedFinish: r.summary.rebalancedFinish,
    longestLag: r.summary.longestLag,
    peakBacklog: r.summary.peakBacklog,
    capacityNeededForTarget: r.summary.capacityNeededForTarget,
    gapToTargetPeople: r.summary.gapToTargetPeople,
    notScheduled: r.plan?.notScheduledTotal ?? 0,
  }));

  // Finish indices are compared on calendar quarters (quarter start), so scenarios on different data dates align.
  const absQuarter = (r: ScenarioResult, idx: number | null): number | null => {
    if (idx === null || idx === 0) return null;
    const q0 = r.quarters[0]!.startIso;
    const y = Number(q0.slice(0, 4));
    const m = Number(q0.slice(5, 7));
    return y * 4 + Math.floor((m - 1) / 3) + (idx - 1);
  };
  const projects: ProjectFinishDiff[] = projectCodes.map((code) => {
    const indices = entries.map((e) => finishOf(e.result, code)?.finishIndex ?? null);
    const abs = entries.map((e, i) => absQuarter(e.result, indices[i]!));
    return {
      project: code,
      labels: entries.map((e) => finishOf(e.result, code)?.finishLabel ?? ''),
      indices,
      deltaQuarters: abs.map((a) => delta(a, abs[0]!)),
    };
  });

  // Quarter table aligned on quarter start dates.
  const starts = [
    ...new Set(entries.flatMap((e) => e.result.quarters.map((q) => q.startIso))),
  ].sort();
  const quarters: QuarterDiffRow[] = starts.map((startIso) => {
    const pick = (e: NamedResult) => e.result.quarters.findIndex((q) => q.startIso === startIso);
    const label =
      entries.map((e) => e.result.quarters[pick(e)]?.label).find((l) => l !== undefined) ??
      startIso;
    const demand = entries.map((e) =>
      pick(e) < 0 ? null : e.result.demand.totalByQuarter[pick(e)]!,
    );
    const capacity = entries.map((e) =>
      pick(e) < 0 ? null : e.result.quarters[pick(e)]!.capacityHours,
    );
    const scheduled = entries.map((e) =>
      pick(e) < 0 || !e.result.plan ? null : e.result.plan.totalByQuarter[pick(e)]!,
    );
    const backlog = entries.map((e) =>
      pick(e) < 0 || !e.result.plan ? null : e.result.plan.backlog[pick(e)]!,
    );
    return {
      label,
      startIso,
      demand,
      capacity,
      scheduled,
      backlog,
      deltaScheduled: scheduled.map((s) => delta(s, scheduled[0]!)),
      deltaBacklog: backlog.map((b) => delta(b, backlog[0]!)),
    };
  });

  return { baseline: base.name, scenarios, projects, quarters, warnings };
}

/** Runs 2–4 scenario definitions on the same data and compares them. */
export function runAndCompare(
  scenarios: readonly NamedInputs[],
  data: RebalanceData,
  options?: RunOptions,
): ScenarioComparison {
  return compareScenarios(
    scenarios.map((s) => ({ name: s.name, result: runScenario(s.inputs, data, options) })),
  );
}
