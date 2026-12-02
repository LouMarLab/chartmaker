/**
 * `runScenario`: the whole manhour rebalancing model for one scenario (pure, synchronous, no DOM – runs in a
 * worker). Port of tools/research/C/rebalance_ref.py, which reproduces all 2,673 workbook formula cells.
 */
import {
  CAPACITY_BASIS_LABELS,
  type CapacityScenario,
  DEMAND_BASIS_LABELS,
  type PlanProject,
  type PlanStatus,
  type ProjectDemand,
  type RebalanceData,
  type RebalancedPlan,
  type ScenarioInputs,
  type ScenarioResult,
} from '@chartmaker/contracts';
import {
  HistoryIndex,
  capacityWeeks,
  chooseCapacity,
  familyCapacity,
  otherHullsNow,
  poolCapacity,
  teamCapacity,
} from './capacity';
import { dataChecks, dataChecksSummary } from './checks';
import { addSpread, curveCdf, curveWeights, firstQuarter, lastQuarter } from './demand';
import {
  eomonth,
  formatDdMmmYyyy,
  isoToSerial,
  quarterLabel,
  serialToIso,
  textInt,
  MAX_DATE_SERIAL,
} from './excel';
import { lpCheck, objectivesAgree } from './lp';
import { historicalOverrun, marginFactor, marginInUse } from './margin';
import {
  finishIndex,
  greedyFill,
  lagRow,
  objectiveValue,
  prioritiesValid,
  priorityListText,
  rateNeededRow,
} from './plan';
import { type Assignment, cumsum, lc, maxOr0, prepare, sum } from './prepare';
import {
  NQ,
  type QuarterDef,
  buildQuarters,
  finishLabel,
  quarterNumber,
  targetQuarterIndex,
} from './quarters';
import { teamsToWatch } from './teams';
import { bottleneckChart, bottleneckTop, tradeDetail, tradeRows, tradeSummary } from './trades';

/** Options of {@link runScenario}. */
export interface RunOptions {
  /**
   * Cross-check the greedy plan against the workbook's LP with the built-in simplex solver when every hour is
   * scheduled (default true; adds a few milliseconds).
   */
  lpCheck?: boolean;
  /**
   * Hull pairs whose capacity history duplicates each other (check H-08: `duplicate` copies `original`). When both
   * hulls of a pair are in the counted list, the capacity scenarios get an extra sensitivity row,
   * "Excluding duplicate hulls": the basis in use re-measured without the duplicates (an app extension; the main
   * plan keeps the counted list as entered).
   */
  duplicateHulls?: readonly DuplicateHullPair[];
}

/** Two hulls with (nearly) identical capacity history (from check H-08). */
export interface DuplicateHullPair {
  /** The hull that copies the other one (H-08 finding value `a`). */
  duplicate: string;
  /** The hull it copies (H-08 finding value `b`). */
  original: string;
}

/**
 * The counted hulls to leave out so that no duplicated history is counted twice: for each pair in order, the
 * duplicate is dropped when it and its original are both still counted (case-insensitive). Returns the codes as
 * written in the counted list.
 */
export function duplicateHullsToExclude(
  countedHulls: readonly string[],
  pairs: readonly DuplicateHullPair[],
): string[] {
  const counted = new Map<string, string>();
  for (const h of countedHulls) if (h.trim() !== '' && !counted.has(lc(h))) counted.set(lc(h), h);
  const out: string[] = [];
  for (const p of pairs) {
    const d = lc(p.duplicate);
    const o = lc(p.original);
    if (d === o || !counted.has(d) || !counted.has(o)) continue;
    out.push(counted.get(d)!);
    counted.delete(d);
  }
  return out;
}

/** Plan status sentence when everything fits and the LP agrees. */
export const PLAN_OK_TEXT = 'OK – plan is current and optimal';

/** Runs the rebalancing model for one scenario on one dataset. */
export function runScenario(
  inputs: ScenarioInputs,
  data: RebalanceData,
  options: RunOptions = {},
): ScenarioResult {
  const prep = prepare(data);
  const { p6, hist } = prep;
  const six = p6.filter((r) => r.team.startsWith('6'));
  const projects = inputs.projects;
  const nP = projects.length;
  const projL = projects.map((p) => lc(p.code));
  const projSet = new Set(projL);
  const priorities = projects.map((p) => p.priority);
  const prioOk = prioritiesValid(priorities);
  const prioList = priorityListText(nP);
  const std = inputs.capacity.stdHoursPerPersonWeek;

  // ---- margin
  const hist600 = historicalOverrun(p6, inputs.lists.marginExcludedTeams);
  const margin = marginInUse(hist600, inputs.margin);
  const applyAll = inputs.margin.applyTo === 'allRemaining';
  const mf = (r: Assignment): number => marginFactor(r, margin, applyAll);

  // ---- dates and quarters
  const dataDate = maxOr0(p6.map((r) => r.dd));
  const planStart = dataDate + 1;
  const quarters = buildQuarters(planStart);
  const weeks = quarters.map((q) => q.workingWeeks);
  const q1Start = quarters[0]!.start;

  // ---- capacity
  const index = new HistoryIndex(hist, inputs.lists.countedHulls);
  const pool = poolCapacity(index);
  const choice = chooseCapacity(pool, inputs.capacity);
  const capUse = choice.inUse;
  const families = familyCapacity(index, inputs.lists.tradeFamilies);
  const teams = teamCapacity(index, inputs.lists.teamsToWatch, inputs.lists.tradeFamilies);
  const capq = weeks.map((w) => capUse * w);

  // ---- planned demand
  const byProject = new Map<string, Assignment[]>();
  for (const r of six) {
    const list = byProject.get(r.projL);
    if (list) list.push(r);
    else byProject.set(r.projL, [r]);
  }
  const cdf = curveCdf(inputs.demand.curve, inputs.demand.bellSigma);
  const demand: ProjectDemand[] = projects.map((p, j) => {
    const ms = isoToSerial(p.milestone);
    const msEnd = ms !== null && ms > 0 ? eomonth(ms) : null;
    const cap = msEnd ?? MAX_DATE_SERIAL;
    const rows = byProject.get(projL[j]!) ?? [];
    const grid = new Array<number>(NQ).fill(0);
    for (const r of rows) {
      const w = r.rem * mf(r);
      if (w !== 0) addSpread(grid, w, r.start, r.fin, cap, quarters);
    }
    const total = sum(grid);
    const b = firstQuarter(grid);
    const d = lastQuarter(grid);
    let weights: number[];
    if (total < 0.5) weights = new Array<number>(NQ).fill(0);
    else {
      const p6w = grid.map((g) => g / total);
      // App guard: with no quarter > 0.5 h the curve window is empty; the P6-dates weights are kept.
      weights = inputs.demand.basis === 'curve' ? (curveWeights(b, d, cdf) ?? p6w) : p6w;
    }
    let p6Finish: number | null = null;
    if (total >= 0.5) p6Finish = msEnd ?? maxOr0(rows.filter((r) => r.rem > 0).map((r) => r.fin));
    return {
      project: p.code,
      priority: p.priority,
      milestoneEndSerial: msEnd,
      totalRequired: total,
      p6FinishSerial: p6Finish,
      p6FinishIso: p6Finish === null ? null : serialToIso(p6Finish),
      p6FinishLabel: p6Finish === null ? '' : quarterLabel(p6Finish),
      firstQuarter: b,
      lastQuarter: d,
      p6Grid: grid,
      weights,
      byQuarter: weights.map((w) => total * w),
    };
  });
  const demandRows = demand.map((d) => d.byQuarter);
  const demTot = quarters.map((_, q) => sum(demandRows.map((r) => r[q]!)));
  const cumPlanned = cumsum(demTot);

  // ---- target
  const p6FinishMax = maxOr0(demand.map((d) => d.p6FinishSerial ?? 0));
  const targetSerial =
    isoToSerial(inputs.targetDate) ?? (p6FinishMax > 0 ? p6FinishMax : planStart);
  const targetIdx = targetQuarterIndex(targetSerial, planStart);

  // ---- rebalanced plan (greedy) and capacity scenarios
  const order = projects.map((_, j) => j).sort((a, b) => priorities[a]! - priorities[b]! || a - b);
  const runGreedy = (cap: readonly number[]) => {
    const g = greedyFill(
      order.map((j) => demandRows[j]!),
      cap,
    );
    const scheduled: number[][] = new Array(nP);
    const backlog: number[][] = new Array(nP);
    order.forEach((j, k) => {
      scheduled[j] = g.scheduled[k]!;
      backlog[j] = g.backlog[k]!;
    });
    return { scheduled, backlog };
  };

  let plan: RebalancedPlan | null = null;
  let planStatus: PlanStatus;
  const scenarios: CapacityScenario[] = [];
  if (!prioOk) {
    planStatus = {
      code: 'blocked',
      text: `Priorities clash – use each priority ${prioList} once; the plan is blocked until every hull has its own priority`,
    };
  } else {
    const g = runGreedy(capq);
    const notScheduled = g.backlog.map((b) => b[NQ - 1]!);
    const objective = objectiveValue(g.scheduled, priorities, notScheduled);
    const totalByQuarter = quarters.map((_, q) => sum(g.scheduled.map((r) => r[q]!)));
    const cumScheduled = cumsum(totalByQuarter);
    const byProj: PlanProject[] = projects.map((p, j) => {
      const fi = finishIndex(g.scheduled[j]!, notScheduled[j]!);
      const pf = demand[j]!.p6FinishSerial;
      const change = pf === null || fi === 0 || fi > NQ ? null : fi - quarterNumber(pf, q1Start);
      return {
        project: p.code,
        priority: p.priority,
        scheduled: g.scheduled[j]!,
        backlog: g.backlog[j]!,
        notScheduled: notScheduled[j]!,
        finishIndex: fi,
        finishLabel: finishLabel(fi, quarters),
        changeQuarters: change,
      };
    });
    const notScheduledTotal = sum(notScheduled);
    plan = {
      byProject: byProj,
      totalByQuarter,
      cumulativePlanned: cumPlanned,
      cumulativeScheduled: cumScheduled,
      backlog: cumPlanned.map((c, q) => c - cumScheduled[q]!),
      lag: lagRow(demTot, cumPlanned, cumScheduled),
      objective,
      notScheduledTotal,
      lp: null,
    };
    if (notScheduled.some((u) => u > 0.5)) {
      planStatus = {
        code: 'unscheduled',
        text:
          `Capacity too low – ${textInt(notScheduledTotal)} hrs cannot be scheduled within the 12 quarters ` +
          `(to ${quarters[NQ - 1]!.label}). Every other hour is scheduled as early as capacity allows, in priority order.`,
      };
    } else {
      planStatus = { code: 'optimal', text: PLAN_OK_TEXT };
      if (options.lpCheck !== false) {
        const lp = lpCheck(demandRows, capq, priorities);
        const agrees = lp.status === 'optimal' && objectivesAgree(lp.objective, objective);
        plan.lp = { objective: lp.objective, greedyObjective: objective, agrees };
        if (!agrees) {
          planStatus = {
            code: 'lpMismatch',
            text: `Check – the LP cross-check gives ${textInt(lp.objective)} against ${textInt(objective)} for the plan; please report this`,
          };
        }
      }
    }
    const scenario = (
      key: CapacityScenario['key'],
      capacity: number,
      s: { scheduled: number[][]; backlog: number[][] },
    ): CapacityScenario => {
      const tot = cumsum(quarters.map((_, q) => sum(s.scheduled.map((r) => r[q]!))));
      const lag = lagRow(demTot, cumPlanned, tot);
      const fin = s.scheduled.map((row, j) => finishIndex(row, s.backlog[j]![NQ - 1]!));
      return {
        key,
        label:
          key === 'inUse' ? 'Capacity in use' : CAPACITY_BASIS_LABELS[key as 'recent26' | 'best13'],
        capacity,
        people: capacity / std,
        rebalancedFinish: finishLabel(maxOr0(fin), quarters),
        finish: fin.map((f) => finishLabel(f, quarters)),
        finishIndex: fin,
        lag,
        longestLag: maxOr0(lag),
        peakBacklog: maxOr0(quarters.map((_, q) => sum(s.backlog.map((b) => b[q]!)))),
        scheduled: s.scheduled,
        notScheduled: sum(s.backlog.map((b) => b[NQ - 1]!)),
      };
    };
    scenarios.push(scenario('inUse', capUse, g));
    scenarios.push(
      scenario(
        'recent26',
        choice.ifRecent,
        runGreedy(weeks.map((w) => Math.max(0, choice.ifRecent * w))),
      ),
    );
    scenarios.push(
      scenario(
        'best13',
        choice.ifBest,
        runGreedy(weeks.map((w) => Math.max(0, choice.ifBest * w))),
      ),
    );
    // Sensitivity (app extension, CM-02): the basis in use without hulls that duplicate another counted hull.
    const excluded = duplicateHullsToExclude(
      inputs.lists.countedHulls,
      options.duplicateHulls ?? [],
    );
    if (excluded.length > 0 && choice.basisUsed !== 'manual') {
      const ex = new Set(excluded.map(lc));
      const reduced = inputs.lists.countedHulls.filter((h) => !ex.has(lc(h)));
      const alt = chooseCapacity(poolCapacity(new HistoryIndex(hist, reduced)), inputs.capacity);
      const capAlt = choice.basisUsed === 'recent26' ? alt.ifRecent : alt.ifBest;
      scenarios.push({
        ...scenario(
          'excludingDuplicates',
          capAlt,
          runGreedy(weeks.map((w) => Math.max(0, capAlt * w))),
        ),
        label: `Excluding duplicate hulls (${excluded.join(', ')})`,
        excludedHulls: excluded,
      });
    }
  }

  // ---- summary
  const remP6 = sum(six.filter((r) => projSet.has(r.projL)).map((r) => r.rem));
  const remIncl = sum(demand.map((d) => d.totalRequired));
  const needRow = rateNeededRow(demTot, weeks, targetIdx);
  const capNeeded = maxOr0(needRow);
  const summary = {
    remainingP6: remP6,
    marginApplied: remP6 === 0 ? 0 : remIncl / remP6 - 1,
    remainingInclMargin: remIncl,
    capacityInUse: capUse,
    p6Finish: p6FinishMax === 0 ? '' : quarterLabel(p6FinishMax),
    rebalancedFinish: plan
      ? finishLabel(maxOr0(plan.byProject.map((p) => p.finishIndex)), quarters)
      : '',
    peakBacklog: plan ? maxOr0(plan.backlog) : null,
    longestLag: plan ? maxOr0(plan.lag) : null,
    capacityNeededRow: needRow,
    capacityNeededForTarget: capNeeded,
    gapToTargetPeople: Math.max(0, capNeeded - capUse) / std,
    p6HoursAfterTarget: targetIdx >= NQ ? 0 : sum(demTot.slice(targetIdx)),
    scope: {
      remainingAllRows: sum(p6.map((r) => r.rem)),
      remainingOtherTeams: sum(p6.filter((r) => !r.team.startsWith('6')).map((r) => r.rem)),
      otherTeamPrefixes: [
        ...new Set(
          p6
            .filter((r) => !r.team.startsWith('6') && r.rem !== 0 && r.team !== '')
            .map((r) => r.team[0]!),
        ),
      ].sort(),
      remainingUnmodelledProjects: sum(six.filter((r) => !projSet.has(r.projL)).map((r) => r.rem)),
    },
  };

  // ---- trades, bottlenecks, teams
  const trades = tradeRows(inputs.lists.tradeFamilies, families, {
    p6,
    quarters,
    margin,
    applyAll,
    planStart,
    basis: inputs.capacity.basis,
    factor: inputs.capacity.factor,
    stdHours: std,
    history: index,
    projects: projSet,
  });
  const top = bottleneckTop(trades, std);
  const watch = teamsToWatch(teams, { p6, margin, applyAll, planStart, stdHours: std });

  // ---- data checks
  const famCodes = new Set(inputs.lists.tradeFamilies.map((f) => lc(f.code)));
  const firstWeekEnd = planStart + 7;
  const inModel = six.filter((r) => projSet.has(r.projL));
  const hist6 = hist.filter((h) => h.team.startsWith('6'));
  const recentLo = index.histEnd - 182;
  const countedSet = new Set(inputs.lists.countedHulls.filter((h) => h !== '').map(lc));
  const checks = dataChecks({
    remainingCount: prep.remainingCount,
    historyCount: prep.historyCount,
    firstTeamIsText: prep.firstTeamIsText,
    remainingOnUnlistedProjects: sum(six.filter((r) => !projSet.has(r.projL)).map((r) => r.rem)),
    remainingInUnlistedFamilies: sum(
      six.filter((r) => !famCodes.has(r.teamL.slice(0, 2))).map((r) => r.rem),
    ),
    gridMinusRemaining: remIncl - sum(inModel.map((r) => r.rem * mf(r))),
    priorityList: prioList,
    prioritiesOk: prioOk,
    notScheduled: plan ? plan.notScheduledTotal : 0,
    firstWeekShare:
      remP6 === 0 ? 0 : sum(inModel.filter((r) => r.fin < firstWeekEnd).map((r) => r.rem)) / remP6,
    historyWeeksAfterDataDate: pool.weekDates.filter((d) => d > dataDate).length,
    negativeHistoryRows: hist6.filter((h) => h.hrs < 0).length,
    uncountedRecentHours:
      sum(hist6.filter((h) => h.start > recentLo).map((h) => h.hrs)) -
      sum(hist6.filter((h) => h.start > recentLo && countedSet.has(h.projL)).map((h) => h.hrs)),
  });

  const header =
    `P6 data date ${formatDdMmmYyyy(dataDate)}   |   plan starts ${formatDdMmmYyyy(planStart)}   |   ` +
    `capacity basis: ${CAPACITY_BASIS_LABELS[inputs.capacity.basis]}   |   demand basis: ${DEMAND_BASIS_LABELS[inputs.demand.basis]}`;

  return {
    header,
    planStatus,
    dataChecksStatus: dataChecksSummary(checks),
    dates: {
      dataDateSerial: dataDate,
      dataDateIso: serialToIso(dataDate),
      planStartSerial: planStart,
      planStartIso: serialToIso(planStart),
      historyEndSerial: index.histEnd,
      historyEndIso: serialToIso(index.histEnd),
      targetIso: serialToIso(targetSerial),
      targetQuarterIndex: targetIdx,
    },
    margin: {
      historicalOverrun: hist600,
      inUse: margin,
      appliesToAll: applyAll,
      priorityCheck: prioOk ? 'OK' : `Use each of ${prioList} once`,
    },
    quarters: quarters.map((q: QuarterDef, i) => ({
      index: q.index,
      label: q.label,
      startSerial: q.start,
      startIso: q.startIso,
      nextStartSerial: q.next,
      workingWeeks: q.workingWeeks,
      capacityHours: capq[i]!,
    })),
    capacity: {
      weekly: capacityWeeks(pool),
      recent26: pool.recent,
      best13: pool.best,
      best13Window: {
        firstWeekIso: serialToIso(pool.bestWindowEnd - 84),
        lastWeekIso: serialToIso(pool.bestWindowEnd),
      },
      ifRecent: choice.ifRecent,
      ifBest: choice.ifBest,
      manual: choice.manual,
      inUse: capUse,
      basisUsed: choice.basisUsed,
      inUsePeople: capUse / std,
      basisText: choice.basisText,
      otherHullsNow: otherHullsNow(index, pool, projSet),
      windowEndsIso: Array.from({ length: 23 }, (_, k) => serialToIso(index.histEnd - 28 * k)),
      families,
      teams,
    },
    demand: {
      totalP6Remaining: remP6,
      totalInclMargin: remIncl,
      marginApplied: summary.marginApplied,
      byProject: demand,
      totalByQuarter: demTot,
      varianceByQuarter: capq.map((c, q) => c - demTot[q]!),
    },
    plan,
    summary,
    scenarios,
    trades: {
      rows: trades,
      totalRemaining: sum(trades.map((t) => t.remainingInclMargin)),
      totalCapacityUsed: sum(trades.map((t) => t.capacityUsed)),
      ...tradeSummary(trades, quarters),
    },
    bottlenecks: {
      top,
      chart: bottleneckChart(top, trades),
      detail: tradeDetail(inputs.chartFamily, trades, inputs.lists.tradeFamilies, quarters),
    },
    teamsToWatch: watch,
    dataChecks: checks,
  };
}
