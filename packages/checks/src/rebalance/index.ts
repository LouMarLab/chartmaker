/**
 * Rebalancing data checks RB-01 … RB-12: the workbook's Results "Data checks" (A36:C48), taken verbatim from
 * `@chartmaker/rebalance` (`runScenario(...).dataChecks`). The run is computed once per check run from the
 * assignment / history datasets and the uploaded Rebalancing Inputs (workbook defaults otherwise), or reused when
 * the caller passes one in the context.
 *
 * @packageDocumentation
 */
import type {
  CheckSeverityOrOk,
  DatasetBundle,
  RebalanceAssignmentRow,
  RebalanceData,
  RebalanceHistoryRow,
  RebalancingWorkbookInputs,
  ScenarioInputs,
} from '@chartmaker/contracts';
import {
  CAPACITY_BASIS_LABELS,
  CURVE_SHAPE_LABELS,
  DEMAND_BASIS_LABELS,
  defaultScenarioInputs,
  MARGIN_APPLY_TO_LABELS,
  MARGIN_METHOD_LABELS,
} from '@chartmaker/contracts';
import { runScenario } from '@chartmaker/rebalance';
import { defineCheck, sev } from '../define';
import type { CheckContext, CheckImplementation, RebalanceRun } from '../types';
import {
  asgBundles,
  asgRows,
  chronological,
  histBundles,
  histRows,
  pairedHistory,
} from '../util/bundles';
import { makeFinding, makeResult, notEnoughData } from '../util/result';

function fromLabel<K extends string>(
  labels: Readonly<Record<K, string>>,
  text: string,
  fallback: K,
): K {
  const t = text.trim().toLowerCase();
  for (const [k, v] of Object.entries(labels) as [K, string][]) if (v.toLowerCase() === t) return k;
  return fallback;
}

/** Scenario inputs from the raw values of an uploaded Rebalancing workbook's Inputs sheet. */
export function scenarioFromWorkbookInputs(ri: RebalancingWorkbookInputs): ScenarioInputs {
  const d = defaultScenarioInputs();
  return {
    ...d,
    projects:
      ri.projects.length > 0
        ? ri.projects.map((p, i) => ({
            code: p.code,
            priority: p.priority ?? i + 1,
            milestone: p.milestone,
          }))
        : d.projects,
    margin: {
      method: fromLabel(MARGIN_METHOD_LABELS, ri.marginMethod, d.margin.method),
      custom: ri.customMargin ?? d.margin.custom,
      historicalFloor: ri.historicalFloor ?? d.margin.historicalFloor,
      historicalCap: ri.historicalCap ?? d.margin.historicalCap,
      applyTo: fromLabel(MARGIN_APPLY_TO_LABELS, ri.applyTo, d.margin.applyTo),
    },
    capacity: {
      basis: fromLabel(CAPACITY_BASIS_LABELS, ri.capacityBasis, d.capacity.basis),
      manualHrsPerWeek: ri.manualCapacity,
      factor: ri.capacityFactor ?? d.capacity.factor,
      reservedForOtherHulls: ri.reservedForOtherHulls ?? d.capacity.reservedForOtherHulls,
      stdHoursPerPersonWeek: ri.stdHoursPerWeek ?? d.capacity.stdHoursPerPersonWeek,
    },
    demand: {
      basis: fromLabel(DEMAND_BASIS_LABELS, ri.demandBasis, d.demand.basis),
      curve: fromLabel(CURVE_SHAPE_LABELS, ri.curve, d.demand.curve),
      bellSigma: ri.bellSigma ?? d.demand.bellSigma,
    },
    targetDate: ri.targetCompletionDate,
    chartFamily: ri.chartFamily ?? d.chartFamily,
    lists: {
      tradeFamilies:
        ri.tradeFamilies.length > 0
          ? ri.tradeFamilies.map((f) => ({ ...f }))
          : d.lists.tradeFamilies,
      countedHulls: ri.countedHulls.length > 0 ? [...ri.countedHulls] : d.lists.countedHulls,
      marginExcludedTeams:
        ri.excludedTeams.length > 0 ? [...ri.excludedTeams] : d.lists.marginExcludedTeams,
      teamsToWatch: ri.teamsToWatch.length > 0 ? [...ri.teamsToWatch] : d.lists.teamsToWatch,
    },
  };
}

/** Maps canonical P6 tables onto the rebalancing model's input rows. */
export function rebalanceDataOf(asg: DatasetBundle, hist: DatasetBundle): RebalanceData {
  const assignments: RebalanceAssignmentRow[] = asgRows(asg).map((r) => ({
    project: r.project,
    status: r.status,
    team: r.team,
    budgetHrs: r.budgetHrs,
    actualHrs: r.actualHrs,
    remainingHrs: r.remainingHrs,
    remainingStart: r.remainingStart,
    remainingFinish: r.remainingFinish,
    totalFloatHrs: r.totalFloatHrs,
    dataDate: r.dataDate,
  }));
  const history: RebalanceHistoryRow[] = histRows(hist).map((r) => ({
    project: r.project,
    periodStart: r.periodStart,
    team: r.team,
    actualHrs: r.actualHrs,
  }));
  return { assignments, history };
}

/**
 * The rebalancing run the RB checks report: `ctx.rebalance` when given, else computed once (memoised) from the
 * assignment dataset that shares a file with the Rebalancing Inputs (or the latest one), its history and the Inputs.
 * `null` when assignments or history are missing.
 */
export function rebalanceRunOf(ctx: CheckContext): RebalanceRun | null {
  if (ctx.rebalance) return ctx.rebalance;
  if (ctx.cache.has('rebalance-run')) return ctx.cache.get('rebalance-run') as RebalanceRun | null;
  const asg = asgBundles(ctx);
  const hist = histBundles(ctx);
  let run: RebalanceRun | null = null;
  if (asg.length > 0 && hist.length > 0) {
    const inputsBundle = ctx.bundles.find((b) => b.tables.rebalancing_inputs);
    const a =
      (inputsBundle && asg.find((x) => x.meta.fileName === inputsBundle.meta.fileName)) ??
      chronological(asg)[asg.length - 1]!;
    const h = pairedHistory(hist, a);
    const inputs = inputsBundle?.tables.rebalancing_inputs
      ? scenarioFromWorkbookInputs(inputsBundle.tables.rebalancing_inputs)
      : defaultScenarioInputs();
    const result = runScenario(inputs, rebalanceDataOf(a, h), { lpCheck: false });
    run = {
      inputs,
      result,
      datasetIds: [
        ...new Set([a.meta.id, h.meta.id, ...(inputsBundle ? [inputsBundle.meta.id] : [])]),
      ],
    };
  }
  ctx.cache.set('rebalance-run', run);
  return run;
}

/** Catalogue data of the 12 workbook data checks. */
const RB_CATALOGUE: { name: string; logic: string; preset: string }[] = [
  {
    name: 'P6_Data rows loaded',
    logic: 'Count of numeric Remaining cells. Status IF(value>0,"OK","Refresh the P6 queries").',
    preset: 'p6.table',
  },
  {
    name: 'P6_History rows loaded',
    logic: 'Count of numeric Actual Hrs cells. Status IF(value>0,"OK","Refresh the P6 queries").',
    preset: 'hist.weekly.line',
  },
  {
    name: 'Team codes stored as text',
    logic:
      'The workbook inspects the first data row (ISTEXT(P6_Data!I2)); canonical team codes are always text. Status ' +
      'IF(value="Text","OK","Set the Team column to text in the query").',
    preset: 'p6.table',
  },
  {
    name: 'Remaining 600s hours on projects not listed on Inputs',
    logic:
      'Σ Remaining [600s, Project ∉ project list]. Status IF(value<1,"OK","Add the project on Inputs").',
    preset: 'p6.table',
  },
  {
    name: 'Remaining 600s hours in trade families not listed on Inputs',
    logic:
      'Σ Remaining [600s, LEFT(team,2) ∉ family list]. Status IF(value<1,"OK","Add the family on Inputs").',
    preset: 'p6.table',
  },
  {
    name: 'Hours in the quarterly grid minus P6 remaining with margin',
    logic:
      'Σ planned-demand grid − Σ Remaining × margin factor [600s, modelled hulls]. Status IF(ABS(value)<1,"OK","Check P6 dates").',
    preset: 'rb.results.columns',
  },
  {
    name: 'Priorities 1, 2, 3 each used once',
    logic:
      'Each priority 1…n used exactly once. Status IF(value="OK","OK","Fix on Inputs"); the plan is blocked while it fails.',
    preset: 'rb.results.columns',
  },
  {
    name: 'Hours not scheduled within 12 quarters',
    logic:
      'Σ unscheduled hours of the rebalanced plan. Status IF(value<1,"OK","Capacity too low – review Inputs").',
    preset: 'rb.results.columns',
  },
  {
    name: 'Share of 600s hours dated in the first week (overdue work)',
    logic:
      'Σ Remaining [600s, modelled hulls, Remaining Finish < plan start + 7] ÷ Σ Remaining [600s, modelled hulls] (no ' +
      'margin). Status IF(value<=0.1,"OK","Info – ask the scheduler to re-date overdue work in P6").',
    preset: 'p6.firstWeek.histogram',
  },
  {
    name: 'History weeks dated after the P6 data date',
    logic:
      'Weeks of the 104-week capacity grid with start > data date. Status IF(value=0,"OK","Info – confirm the period calendar with the P6 administrator").',
    preset: 'rb.capacity.history',
  },
  {
    name: '600s history rows with negative hours (P6 corrections)',
    logic:
      'History rows with Actual Hrs < 0 and team "6*". Status IF(value=0,"OK","Info – corrections are netted into the weekly totals").',
    preset: 'hist.weekly.line',
  },
  {
    name: '600s history hours (last 26 weeks) on hulls not counted',
    logic:
      'Σ Actual Hrs [Period Start > HistEnd − 182, team "6*"] − Σ same over the counted list. Status ' +
      'IF(value<1,"OK","Info – copies/snapshots are expected here; add any real hull on Inputs").',
    preset: 'hist.byProject.stacked',
  },
];

/** Status class → check severity (OK → ok, Info → info, action → high). */
export function rbSeverity(level: 'ok' | 'info' | 'action'): CheckSeverityOrOk {
  return level === 'action' ? 'high' : level;
}

function rbCheck(n: number): CheckImplementation {
  const c = RB_CATALOGUE[n - 1]!;
  const id = `RB-${String(n).padStart(2, '0')}`;
  return defineCheck(
    {
      id,
      name: c.name,
      datasets: ['p6-assignments', 'p6-history', 'rebalancing-workbook'],
      description: `Rebalancing workbook data check ${n} (Results row ${36 + n}): ${c.name}.`,
      logic: c.logic,
      thresholds: [],
      severityRules: [
        sev('ok', 'status "OK"'),
        sev('info', 'status "Info – …"'),
        sev('high', 'any other status (an action)'),
      ],
      entity: 'scenario',
      showMeChartPresetId: c.preset,
    },
    (ctx, def) => {
      const run = rebalanceRunOf(ctx);
      if (!run)
        return notEnoughData(
          def,
          ctx.thresholds,
          'needs P6 assignments and P6 history to run the rebalancing model',
        );
      const dc = run.result.dataChecks[n - 1];
      if (!dc)
        return notEnoughData(
          def,
          ctx.thresholds,
          'the rebalancing model returned no such data check',
          run.datasetIds,
        );
      const severity = rbSeverity(dc.level);
      const findings =
        severity === 'ok'
          ? []
          : [
              makeFinding(def, ctx.thresholds, {
                key: id,
                label: dc.check,
                severity,
                message: `${dc.check}: ${typeof dc.value === 'number' ? String(dc.value) : dc.value} – ${dc.status}.`,
                values: { value: dc.value, status: dc.status, level: dc.level },
                ...(run.datasetIds[0] ? { datasetId: run.datasetIds[0] } : {}),
                filter: [],
              }),
            ];
      return makeResult(def, ctx.thresholds, findings, {
        datasetIds: run.datasetIds,
        value: dc.value,
        summary: dc.status,
        severity,
        counts: { checkNumber: n },
      });
    },
  );
}

/** RB-01 … RB-12. */
export const RB_CHECKS: CheckImplementation[] = Array.from({ length: 12 }, (_v, i) =>
  rbCheck(i + 1),
);

/** The Results B6 summary sentence of the run ("OK – 3 item(s) for information below"), or `null`. */
export function rbSummary(ctx: CheckContext): string | null {
  return rebalanceRunOf(ctx)?.result.dataChecksStatus ?? null;
}
