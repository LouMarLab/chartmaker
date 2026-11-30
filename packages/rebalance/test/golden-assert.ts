/**
 * Compares a {@link ScenarioResult} with a golden file in the format of docs/research/golden/rebalance.json
 * (written by tools/research/C/golden.py; the synthetic fixture uses the same format).
 * Hours ±0.01, ratios ±1e-6, text exact. Returns the list of mismatches (empty = pass) and the number of values compared.
 */
import type { ScenarioInputs, ScenarioResult, TradeRow } from '@chartmaker/contracts';
import { serialToIso } from '../src/excel';

/* eslint-disable @typescript-eslint/no-explicit-any -- golden JSON is untyped test data */
export type Golden = any;

export interface Comparison {
  checked: number;
  failures: string[];
}

export const HOURS = 0.01;
export const RATIO = 1e-6;

export class Comparer {
  checked = 0;
  failures: string[] = [];

  /** Numbers within `tol`; strings / null / '' compared exactly ('' and null are equal blanks). */
  eq(name: string, actual: unknown, expected: unknown, tol = HOURS): void {
    this.checked++;
    const blank = (v: unknown) => v === null || v === undefined || v === '';
    if (blank(expected) && blank(actual)) return;
    if (typeof expected === 'number' && typeof actual === 'number') {
      if (Math.abs(expected - actual) <= tol) return;
    } else if (expected === actual) return;
    this.failures.push(
      `${name}: got ${JSON.stringify(actual)}, expected ${JSON.stringify(expected)}`,
    );
  }

  arr(
    name: string,
    actual: readonly unknown[] | undefined,
    expected: readonly unknown[],
    tol = HOURS,
  ): void {
    if (!actual || actual.length !== expected.length) {
      this.checked++;
      this.failures.push(`${name}: length ${actual?.length} vs ${expected.length}`);
      return;
    }
    expected.forEach((e, i) => this.eq(`${name}[${i}]`, actual[i], e, tol));
  }

  result(): Comparison {
    return { checked: this.checked, failures: this.failures };
  }
}

const TRADE_FIELDS: Record<string, keyof TradeRow> = {
  D: 'remainingInclMargin',
  E: 'recent26',
  F: 'best13',
  G: 'capacityUsed',
  H: 'p6Finish',
  I: 'finishAtCapacity',
  J: 'longestLag',
  K: 'peakBacklog',
  L: 'result',
  M: 'rateNeeded',
  N: 'neededOverCapacity',
  O: 'peakQuarterOverCapacity',
  P: 'firstWeekHours',
  Q: 'completedVsBudget',
  R: 'inProgressVsBudget',
  S: 'crewVsProven',
  T: 'shareRecentOnOtherHulls',
  U: 'averageFloatWeeks',
  V: 'shareNoFloat',
  W: 'rankScore',
  X: 'severity',
  Y: 'primaryCause',
  Z: 'finishQuarterIndex',
};

/** Asserts every value of the golden file (except `derived_not_in_workbook`, see {@link compareDerived}). */
export function compareGolden(r: ScenarioResult, g: Golden, c = new Comparer()): Comparer {
  const di = g.derived_inputs;
  c.eq('priority check', r.margin.priorityCheck, di.priority_check);
  c.eq('historical overrun', r.margin.historicalOverrun, di.historical_overrun_600s, RATIO);
  c.eq('margin in use', r.margin.inUse, di.margin_in_use, RATIO);
  c.eq('apply all', r.margin.appliesToAll ? 1 : 0, di.apply_all_flag, 0);
  c.eq('capacity in use (inputs)', r.capacity.inUse, di.capacity_in_use_hrs_week);
  c.eq('data date', r.dates.dataDateIso, di.data_date);
  c.eq('data date serial', r.dates.dataDateSerial, di.data_date_serial, 0);
  c.eq('plan start', r.dates.planStartIso, di.plan_start);
  c.eq('plan start serial', r.dates.planStartSerial, di.plan_start_serial, 0);
  c.eq('target quarter', r.dates.targetQuarterIndex, di.target_quarter_index, 0);

  const cap = g.capacity;
  c.eq('history end', r.capacity.weekly[103]?.startIso, cap.history_end_week_start);
  c.eq('history end serial', r.dates.historyEndSerial, cap.history_end_serial, 0);
  c.eq('recent 26', r.capacity.recent26, cap.recent_26_week_avg);
  c.eq('best 13', r.capacity.best13, cap.best_13_week_avg);
  c.eq(
    'best window first',
    r.capacity.best13Window.firstWeekIso,
    cap.best_13_week_window.first_week,
  );
  c.eq('best window last', r.capacity.best13Window.lastWeekIso, cap.best_13_week_window.last_week);
  c.eq('if recent', r.capacity.ifRecent, cap.capacity_if_recent);
  c.eq('if best', r.capacity.ifBest, cap.capacity_if_best);
  c.eq('in use', r.capacity.inUse, cap.capacity_in_use);
  c.eq('in use people', r.capacity.inUsePeople, cap.capacity_in_use_people, RATIO);
  c.eq('other hulls now', r.capacity.otherHullsNow, cap.other_hulls_now_last_8_weeks);
  cap.weekly.forEach((w: Golden, i: number) => {
    c.eq(`week ${w.week} start`, r.capacity.weekly[i]?.startIso, w.start);
    c.eq(`week ${w.week} hours`, r.capacity.weekly[i]?.hours, w.hours);
  });
  cap.rolling_13_week_avg.forEach((w: Golden) => {
    c.eq(`rolling ${w.week}`, r.capacity.weekly[w.week - 1]?.rolling13, w.avg);
  });
  c.arr('family window ends', r.capacity.windowEndsIso, cap.family_window_ends);
  c.eq(
    'family count',
    r.capacity.families.length,
    cap.families.filter((f: Golden) => f.code !== '').length,
    0,
  );
  cap.families
    .filter((f: Golden) => f.code !== '')
    .forEach((f: Golden, i: number) => {
      const a = r.capacity.families[i];
      c.eq(`family ${f.code} code`, a?.code, f.code);
      c.eq(`family ${f.code} name`, a?.name, f.name);
      c.eq(`family ${f.code} recent`, a?.recent26, f.recent_26_week_avg);
      c.eq(`family ${f.code} best`, a?.best13, f.best_13_week_avg);
      c.arr(`family ${f.code} windows`, a?.windows, f.windows);
    });
  c.eq('team count', r.capacity.teams.length, cap.teams.length, 0);
  cap.teams.forEach((t: Golden, i: number) => {
    const a = r.capacity.teams[i];
    c.eq(`team ${t.team} family`, a?.name, t.family);
    c.eq(`team ${t.team} recent`, a?.recent26, t.recent_26_week_avg);
    c.eq(`team ${t.team} best`, a?.best13, t.best_13_week_avg);
    c.arr(`team ${t.team} windows`, a?.windows, t.windows);
  });

  g.quarters.rows.forEach((q: Golden, i: number) => {
    const a = r.quarters[i];
    c.eq(`Q${q.n} label`, a?.label, q.label);
    c.eq(`Q${q.n} start`, a?.startIso, q.start);
    c.eq(`Q${q.n} weeks`, a?.workingWeeks, q.working_weeks, 1e-9);
    c.eq(`Q${q.n} next`, a ? serialToIso(a.nextStartSerial) : null, q.next_start);
    c.eq(`Q${q.n} capacity`, a?.capacityHours, q.capacity_hours);
  });

  const pd = g.planned_demand;
  c.eq('total P6 remaining', r.demand.totalP6Remaining, pd.total_p6_remaining_600s);
  c.eq('total incl margin', r.demand.totalInclMargin, pd.total_incl_margin);
  pd.by_project.forEach((p: Golden, j: number) => {
    const a = r.demand.byProject[j];
    c.eq(`${p.project} code`, a?.project, p.project);
    c.eq(`${p.project} total`, a?.totalRequired, p.total);
    c.eq(`${p.project} p6 finish`, a?.p6FinishIso, p.p6_finish_date);
    c.eq(`${p.project} first q`, a?.firstQuarter, p.first_quarter, 0);
    c.eq(`${p.project} last q`, a?.lastQuarter, p.last_quarter, 0);
    c.arr(`${p.project} grid`, a?.p6Grid, p.p6_grid);
    c.arr(`${p.project} weights`, a?.weights, p.weights, RATIO);
    c.arr(`${p.project} demand`, a?.byQuarter, p.by_quarter);
  });
  c.arr('demand total by quarter', r.demand.totalByQuarter, pd.total_by_quarter);
  c.arr('variance', r.demand.varianceByQuarter, pd.variance_by_quarter);

  const rp = g.rebalanced_plan;
  if (rp.plan_status === 'OK – plan is current and optimal')
    c.eq('plan status', r.planStatus.text, rp.plan_status);
  else c.eq('plan status code', r.planStatus.code, 'unscheduled');
  rp.by_project.forEach((p: Golden, j: number) => {
    const a = r.plan?.byProject[j];
    c.arr(`${p.project} scheduled`, a?.scheduled, p.scheduled);
    c.arr(`${p.project} backlog`, a?.backlog, p.backlog);
    c.eq(`${p.project} not scheduled`, a?.notScheduled, p.not_scheduled);
    c.eq(`${p.project} finish idx`, a?.finishIndex, p.finish_quarter_index, 0);
    c.eq(`${p.project} finish`, a?.finishLabel, p.finish);
  });
  c.arr('scheduled total', r.plan?.totalByQuarter, rp.total_by_quarter);
  c.arr('cum planned', r.plan?.cumulativePlanned, rp.cumulative_planned);
  c.arr('cum scheduled', r.plan?.cumulativeScheduled, rp.cumulative_scheduled);
  c.arr('backlog', r.plan?.backlog, rp.backlog);
  c.arr('lag', r.plan?.lag, rp.lag_quarters, 0);
  c.arr('capacity needed row', r.summary.capacityNeededRow, rp.capacity_needed_row);
  c.eq('objective', r.plan?.objective, rp.objective);

  const rs = g.results_summary;
  c.eq('header', r.header, rs.header);
  c.eq('data checks status', r.dataChecksStatus, rs.data_checks_status);
  c.eq('remaining P6', r.summary.remainingP6, rs.remaining_hours_p6);
  c.eq('margin applied', r.summary.marginApplied, rs.margin_applied, RATIO);
  c.eq('remaining incl margin', r.summary.remainingInclMargin, rs.remaining_incl_margin);
  c.eq('capacity in use (results)', r.summary.capacityInUse, rs.capacity_in_use);
  c.eq('P6 finish', r.summary.p6Finish, rs.p6_finish);
  c.eq('rebalanced finish', r.summary.rebalancedFinish, rs.rebalanced_finish);
  c.eq('peak backlog', r.summary.peakBacklog, rs.peak_backlog);
  c.eq('longest lag', r.summary.longestLag, rs.longest_lag_quarters, 0);
  c.eq(
    'capacity needed for target',
    r.summary.capacityNeededForTarget,
    rs.capacity_needed_for_target,
  );
  c.eq('gap people', r.summary.gapToTargetPeople, rs.gap_to_target_people, RATIO);
  c.eq('P6 hours after target', r.summary.p6HoursAfterTarget, rs.p6_hours_after_target);
  rs.by_project.forEach((p: Golden, j: number) => {
    c.eq(
      `${p.project} results remaining`,
      r.demand.byProject[j]?.totalRequired,
      p.remaining_incl_margin,
    );
    c.eq(`${p.project} results P6 finish`, r.demand.byProject[j]?.p6FinishLabel, p.p6_finish);
    c.eq(`${p.project} results finish`, r.plan?.byProject[j]?.finishLabel, p.rebalanced_finish);
    c.eq(
      `${p.project} change`,
      r.plan?.byProject[j]?.changeQuarters ?? 'n/a',
      p.change_quarters,
      0,
    );
  });
  c.eq('families behind', r.trades.familiesBehind, rs.trade_check.families_behind, 0);
  c.eq('furthest behind', r.trades.furthestBehind, rs.trade_check.furthest_behind);
  c.eq('latest trade finish', r.trades.latestTradeFinish, rs.trade_check.latest_trade_finish);

  const sc = g.capacity_scenarios;
  const projects: string[] = pd.by_project.map((p: Golden) => p.project);
  const scen = (key: string) => r.scenarios.find((s) => s.key === key);
  const solver = scen('inUse');
  c.eq('solver scenario capacity', solver?.capacity, sc.solver_plan.capacity);
  projects.forEach((p, j) =>
    c.eq(`solver scenario ${p}`, solver?.finish[j], sc.solver_plan.finish[p]),
  );
  c.eq('solver scenario lag', solver?.longestLag, sc.solver_plan.longest_lag, 0);
  c.eq('solver scenario peak', solver?.peakBacklog, sc.solver_plan.peak_backlog);
  for (const [key, gk] of [
    ['recent26', 'recent_26_week'],
    ['best13', 'best_13_week'],
  ] as const) {
    const a = scen(key);
    const e = sc[gk];
    c.eq(`${key} capacity`, a?.capacity, e.capacity);
    projects.forEach((p, j) => {
      c.eq(`${key} finish ${p}`, a?.finish[j], e.finish[p]);
      c.arr(`${key} scheduled ${p}`, a?.scheduled[j], e.scheduled[p]);
    });
    c.eq(`${key} longest lag`, a?.longestLag, e.longest_lag, 0);
    c.arr(`${key} lag`, a?.lag, e.lag_quarters, 0);
    c.eq(`${key} peak backlog`, a?.peakBacklog, e.peak_backlog);
  }

  const tr = g.trades;
  const gRows = tr.rows.filter((t: Golden) => t.code !== '');
  c.eq('trade rows', r.trades.rows.length, gRows.length, 0);
  gRows.forEach((t: Golden, i: number) => {
    const a = r.trades.rows[i];
    c.eq(`trade ${t.code} name`, a?.name, t.name);
    c.eq(`trade ${t.code} pool`, a?.pool, t.pool);
    for (const [col, field] of Object.entries(TRADE_FIELDS)) {
      const tol = 'NOQRSTUV'.includes(col) ? RATIO : HOURS;
      c.eq(`trade ${t.code} ${col}`, a?.[field], t[col], tol);
    }
    const w = t.workings;
    c.arr(`trade ${t.code} A`, a?.workings.planned, w.A_planned);
    c.arr(`trade ${t.code} B`, a?.workings.worked, w.B_worked);
    c.arr(`trade ${t.code} C`, a?.workings.backlog, w.C_backlog);
    c.arr(`trade ${t.code} cumP`, a?.workings.cumPlanned, w.D_cum_planned);
    c.arr(`trade ${t.code} cumW`, a?.workings.cumWorked, w.E_cum_worked);
    c.arr(`trade ${t.code} lag`, a?.workings.lag, w.F_lag, 0);
    c.arr(`trade ${t.code} rate`, a?.workings.rateNeeded, w.G_rate_needed);
    c.eq(`trade ${t.code} last P6 q`, a?.workings.lastP6Quarter, w.G_last_p6_quarter, 0);
  });
  c.eq('trades total D', r.trades.totalRemaining, tr.total_remaining);
  c.eq('trades total G', r.trades.totalCapacityUsed, tr.total_capacity_used);

  const bn = g.bottlenecks;
  c.eq('top count', r.bottlenecks.top.length, bn.top.length, 0);
  bn.top.forEach((t: Golden, i: number) => {
    const a = r.bottlenecks.top[i];
    c.eq(`top ${t.rank} rank`, a?.rank, t.rank, 0);
    // trades_row counts blank family rows of the Inputs list; tradeIndex indexes the (blank-free) trade rows.
    c.eq(
      `top ${t.rank} row`,
      a ? r.trades.rows[a.tradeIndex - 1]?.code : null,
      tr.rows[t.trades_row - 1].code,
    );
    c.eq(`top ${t.rank} family`, a?.family, t.family);
    c.eq(`top ${t.rank} severity`, a?.severity, t.severity);
    c.eq(`top ${t.rank} lag`, a?.lag, t.lag, 0);
    c.eq(`top ${t.rank} cause`, a?.cause, t.cause);
    c.eq(`top ${t.rank} evidence`, a?.evidence, t.evidence);
    c.eq(`top ${t.rank} action`, a?.action, t.action);
  });
  c.eq('chart title', r.bottlenecks.detail.title, bn.chart_title);
  c.eq('detail rows', r.bottlenecks.detail.rows.length, bn.trade_in_detail.length, 0);
  bn.trade_in_detail.forEach((d: Golden, i: number) => {
    const a = r.bottlenecks.detail.rows[i];
    c.eq(`detail Q${d.q} label`, a?.label, d.label);
    c.eq(`detail Q${d.q} planned`, a?.planned, d.planned);
    c.eq(`detail Q${d.q} worked`, a?.worked, d.worked);
    c.eq(`detail Q${d.q} capacity`, a?.capacity, d.capacity);
    c.eq(`detail Q${d.q} backlog`, a?.backlog, d.backlog);
  });

  c.eq('teams to watch', r.teamsToWatch.length, g.teams_to_watch.rows.length, 0);
  g.teams_to_watch.rows.forEach((t: Golden, i: number) => {
    const a = r.teamsToWatch[i];
    c.eq(`watch ${t.team} team`, a?.team, t.team);
    c.eq(`watch ${t.team} family`, a?.family, t.family);
    c.eq(`watch ${t.team} recent`, a?.recent26, t.recent);
    c.eq(`watch ${t.team} best`, a?.best13, t.best);
    c.eq(`watch ${t.team} remaining`, a?.remainingInclMargin, t.remaining_incl_margin);
    c.eq(`watch ${t.team} first week`, a?.firstWeekHours, t.first_week_hours);
    c.eq(`watch ${t.team} rate`, a?.rateNeeded, t.rate_needed);
    c.eq(`watch ${t.team} reading`, a?.reading, t.reading);
    c.eq(`watch ${t.team} measured`, a?.measured, t.measured);
  });

  c.eq('data checks', r.dataChecks.length, g.data_checks.rows.length, 0);
  g.data_checks.rows.forEach((d: Golden, i: number) => {
    const a = r.dataChecks[i];
    c.eq(`check ${i + 1} label`, a?.check, d.check);
    c.eq(
      `check ${i + 1} value`,
      a?.value,
      d.value,
      typeof d.value === 'number' && !Number.isInteger(d.value) ? 1e-6 : HOURS,
    );
    c.eq(`check ${i + 1} status`, a?.status, d.status);
  });
  c.eq('data checks summary', r.dataChecksStatus, g.data_checks.summary);
  return c;
}

/** Golden key → curve shape. */
export const DERIVED_CURVES = {
  curve_Flat: 'flat',
  'curve_Front-loaded': 'frontLoaded',
  'curve_Back-loaded': 'backLoaded',
  curve_Bell: 'bell',
} as const;

/** Inputs for a derived variant. */
export function derivedInputs(base: ScenarioInputs, key: string): ScenarioInputs {
  const i = structuredClone(base);
  if (key in DERIVED_CURVES) {
    i.demand.basis = 'curve';
    i.demand.curve = DERIVED_CURVES[key as keyof typeof DERIVED_CURVES];
  } else if (key === 'not_started_only') {
    i.margin.applyTo = 'notStartedOnly';
  }
  return i;
}

/** Compares one `derived_not_in_workbook` entry. */
export function compareDerived(
  key: string,
  r: ScenarioResult,
  e: Golden,
  projects: string[],
  c: Comparer,
): void {
  projects.forEach((p, j) =>
    c.arr(`${key} demand ${p}`, r.demand.byProject[j]?.byQuarter, e.demand[p]),
  );
  c.eq(`${key} objective`, r.plan?.objective, e.objective);
  if (key === 'not_started_only') {
    c.eq(`${key} remaining incl margin`, r.summary.remainingInclMargin, e.remaining_incl_margin);
    c.eq(`${key} margin applied`, r.summary.marginApplied, e.margin_applied, RATIO);
  } else {
    c.arr(
      `${key} finish`,
      r.plan?.byProject.map((p) => p.finishLabel),
      e.finish,
    );
    c.eq(`${key} peak backlog`, r.summary.peakBacklog, e.peak_backlog);
    c.eq(`${key} longest lag`, r.summary.longestLag, e.longest_lag, 0);
    c.eq(`${key} capacity needed`, r.summary.capacityNeededForTarget, e.capacity_needed);
  }
}
