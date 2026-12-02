import { describe, expect, it } from 'vitest';
import type { RebalanceAssignmentRow, RebalanceData, ScenarioResult } from '@chartmaker/contracts';
import { dateSerial } from './excel';
import { runScenario } from './run';
import { severityOf, primaryCauseOf } from './trades';
import { DATA_DATE, PLAN_START, hist, inputs, row, weeklyHistory } from '../test/helpers';

/** 104 weeks of history for the given teams on S.040, ending 3 weeks after the data date. */
const history = (teams: Record<string, number>) =>
  Object.entries(teams).flatMap(([team, hrs]) =>
    weeklyHistory(104, hrs, { team }, PLAN_START + 14),
  );

function data(
  rows: Partial<RebalanceAssignmentRow>[],
  teams: Record<string, number> = { '671': 2000, '612': 2000 },
): RebalanceData {
  return { assignments: rows.map(row), history: history(teams) };
}

const base = data([
  {
    project: 'S.040',
    team: '671',
    remainingHrs: 5000,
    remainingStart: PLAN_START + 0.25,
    remainingFinish: dateSerial(2027, 6, 30),
  },
  {
    project: 's.041',
    team: '612',
    remainingHrs: 8000,
    remainingStart: dateSerial(2027, 2, 1),
    remainingFinish: dateSerial(2027, 12, 1),
  },
  {
    project: 'S.042',
    team: '612',
    remainingHrs: 3000,
    remainingStart: dateSerial(2027, 6, 1),
    remainingFinish: dateSerial(2028, 1, 1),
    status: 'In Progress',
    actualHrs: 50,
  },
  {
    project: 'S.042',
    team: '671',
    status: 'Completed',
    budgetHrs: 1000,
    actualHrs: 1200,
    remainingHrs: 0,
    remainingStart: null,
    remainingFinish: null,
    totalFloatHrs: null,
  },
]);
const noMilestones = () =>
  inputs((i) => {
    i.projects.forEach((p) => (p.milestone = null));
    i.capacity.reservedForOtherHulls = 0;
  });

const finite = (r: ScenarioResult) => {
  const bad: string[] = [];
  const walk = (v: unknown, path: string) => {
    if (typeof v === 'number' && !Number.isFinite(v)) bad.push(path);
    else if (Array.isArray(v)) v.forEach((x, i) => walk(x, `${path}[${i}]`));
    else if (v && typeof v === 'object')
      Object.entries(v).forEach(([k, x]) => walk(x, `${path}.${k}`));
  };
  walk(r, 'r');
  return bad;
};

describe('runScenario – end to end on a hand-made dataset', () => {
  it('produces a consistent, optimal plan', () => {
    const r = runScenario(noMilestones(), base);
    expect(r.planStatus).toEqual({ code: 'optimal', text: 'OK – plan is current and optimal' });
    expect(r.dates.dataDateIso).toBe('2026-11-15');
    expect(r.dates.historyEndIso).toBe('2026-11-30');
    expect(r.header).toBe(
      'P6 data date 15-Nov-2026   |   plan starts 16-Nov-2026   |   capacity basis: Best 13-week average   |   demand basis: P6 dates',
    );
    // case-insensitive project match (s.041 in the data)
    expect(r.demand.byProject[1]!.totalRequired).toBeGreaterThan(8000);
    expect(r.dataChecks[3]!.status).toBe('OK');
    expect(r.scenarios.map((s) => s.key)).toEqual(['inUse', 'recent26', 'best13']);
    expect(finite(r)).toEqual([]);
  });

  it('blank milestone: P6 finish = latest Remaining Finish; blank target = latest P6 finish', () => {
    const i = noMilestones();
    i.targetDate = null;
    const r = runScenario(i, base);
    expect(r.demand.byProject[2]!.p6FinishIso).toBe('2028-01-01');
    expect(r.demand.byProject[2]!.milestoneEndSerial).toBeNull();
    expect(r.dates.targetIso).toBe('2028-01-01');
    expect(r.dates.targetQuarterIndex).toBe(6);
    expect(r.plan!.byProject[2]!.changeQuarters).toBe(0);
  });

  it('milestone set: P6 finish is the milestone month end', () => {
    const i = noMilestones();
    i.projects[0]!.milestone = '2027-03';
    const r = runScenario(i, base);
    expect(r.demand.byProject[0]!.p6FinishIso).toBe('2027-03-31');
    expect(r.demand.byProject[0]!.lastQuarter).toBe(2); // hours clipped into Q1 2027
  });

  it('duplicate priorities block the plan and show the check', () => {
    const i = noMilestones();
    i.projects[1]!.priority = 1;
    const r = runScenario(i, base);
    expect(r.plan).toBeNull();
    expect(r.scenarios).toEqual([]);
    expect(r.planStatus.code).toBe('blocked');
    // CM-11: the lever is on the Rebalancing page, so the status does not send the user to "Inputs".
    expect(r.planStatus.text).toBe(
      'Priorities clash – use each priority 1, 2, 3 once; the plan is blocked until every hull has its own priority',
    );
    expect(r.margin.priorityCheck).toBe('Use each of 1, 2, 3 once');
    expect(r.dataChecks[6]!.status).toBe('Fix on Inputs');
    expect(r.summary.rebalancedFinish).toBe('');
    expect(r.summary.peakBacklog).toBeNull();
    expect(r.dataChecksStatus).toBe('1 check(s) need attention – see Data checks below');
  });

  it('no capacity: every hour unscheduled, finishes after the window, status says so plainly', () => {
    const i = noMilestones();
    i.capacity.reservedForOtherHulls = 1e7;
    const r = runScenario(i, base);
    expect(r.capacity.inUse).toBe(0);
    expect(r.planStatus.code).toBe('unscheduled');
    expect(r.planStatus.text).toMatch(
      /^Capacity too low – 18,\d{3} hrs cannot be scheduled within the 12 quarters \(to Q3 2029\)/,
    );
    expect(
      r.plan!.byProject.every(
        (p) => p.finishLabel === 'After Q3 2029' && p.changeQuarters === null,
      ),
    ).toBe(true);
    expect(r.plan!.lp).toBeNull();
    expect(r.dataChecks[7]!.status).toBe('Capacity too low – review Inputs');
  });

  it('generalises to n hulls: weight n + 1 − priority and the priority check text', () => {
    const i = noMilestones();
    i.projects.push({ code: 'S.043', priority: 4, milestone: null });
    const d = data([...base.assignments, { project: 'S.043', team: '612', remainingHrs: 100 }]);
    const r = runScenario(i, d);
    expect(r.dataChecks[6]!.check).toBe('Priorities 1, 2, 3, 4 each used once');
    expect(r.planStatus.code).toBe('optimal');
    const obj = r.plan!.byProject.reduce(
      (a, p) => a + p.scheduled.reduce((s, x, q) => s + (5 - p.priority) * (q + 1) * x, 0),
      0,
    );
    expect(r.plan!.objective).toBeCloseTo(obj, 6);
  });

  it('manual capacity is used as typed', () => {
    const i = noMilestones();
    i.capacity.basis = 'manual';
    i.capacity.manualHrsPerWeek = 1234;
    i.capacity.factor = 2;
    const r = runScenario(i, base);
    expect(r.capacity.inUse).toBe(1234);
    expect(r.quarters[0]!.capacityHours).toBeCloseTo(1234 * 6.8, 9);
  });

  it('flags hours dated before the first plan quarter and blank dates (data check 6)', () => {
    const d = data([
      ...base.assignments,
      {
        project: 'S.040',
        remainingHrs: 50,
        remainingStart: dateSerial(2026, 9, 1),
        remainingFinish: dateSerial(2026, 9, 2),
      },
      { project: 'S.041', remainingHrs: 70, remainingStart: null, remainingFinish: null },
    ]);
    const r = runScenario(noMilestones(), d);
    expect(r.dataChecks[5]!.status).toBe('Check P6 dates');
    expect(r.dataChecks[5]!.value).toBeCloseTo(-120 * (1 + r.margin.inUse), 6);
  });

  it('uses the latest data date when projects differ; team-as-number check; unlisted project/family', () => {
    const d = data([
      { ...base.assignments[0]!, teamStoredAsText: false },
      ...base.assignments.slice(1),
      { project: 'S.041', dataDate: DATA_DATE - 7, remainingHrs: 1 },
      { project: 'X.1', team: '6X1', remainingHrs: 40 },
    ]);
    const r = runScenario(noMilestones(), d);
    expect(r.dates.dataDateSerial).toBe(DATA_DATE);
    expect(r.dataChecks[2]!.value).toBe('Number');
    expect(r.dataChecks[3]!.value).toBe(40);
    expect(r.dataChecks[4]!.value).toBe(40);
  });

  it('weeks of history after the data date are Info', () => {
    const r = runScenario(noMilestones(), base);
    expect(r.dataChecks[9]!.value).toBe(3); // periods 16-, 23- and 30-Nov-2026
    expect(r.dataChecks[9]!.level).toBe('info');
  });

  it('survives empty data', () => {
    const r = runScenario(noMilestones(), { assignments: [], history: [] });
    expect(r.dataChecks[0]!.status).toBe('Refresh the P6 queries');
    expect(r.demand.totalInclMargin).toBe(0);
    expect(r.plan!.byProject.every((p) => p.finishIndex === 0)).toBe(true);
    expect(finite(r)).toEqual([]);
  });

  it('a plan start at a quarter-end weekend (0 working weeks in quarter 1) stays finite', () => {
    const dd = dateSerial(2028, 12, 29); // Friday → plan starts Saturday 30-Dec-2028
    const d: RebalanceData = {
      assignments: [
        row({
          dataDate: dd,
          remainingStart: dd + 1.25,
          remainingFinish: dd + 1.6,
          remainingHrs: 500,
        }),
        row({
          dataDate: dd,
          project: 'S.041',
          team: '612',
          remainingStart: dd + 1.25,
          remainingFinish: dd + 200,
          remainingHrs: 900,
        }),
      ],
      history: [
        ...weeklyHistory(104, 50, { team: '671' }, dd - 4),
        ...weeklyHistory(104, 50, { team: '612' }, dd - 4),
      ],
    };
    const r = runScenario(noMilestones(), d);
    expect(r.quarters[0]!.workingWeeks).toBe(0);
    expect(finite(r)).toEqual([]);
    const paint = r.trades.rows.find((t) => t.code === '67')!;
    expect(paint.peakQuarterOverCapacity).toBe(0); // the zero-capacity quarter is skipped, not divided by
    expect(paint.rateNeeded).toBeGreaterThan(0); // one working day is used instead of 0 weeks
  });

  it('curve basis keeps each total and its first/last quarter', () => {
    const i = noMilestones();
    i.demand.basis = 'curve';
    i.demand.curve = 'backLoaded';
    const r = runScenario(i, base);
    for (const p of r.demand.byProject) {
      expect(p.byQuarter.reduce((a, b) => a + b, 0)).toBeCloseTo(p.totalRequired, 6);
      p.byQuarter.forEach((v, q) => {
        if (q + 1 < p.firstQuarter || q + 1 > p.lastQuarter) expect(v).toBe(0);
      });
    }
    expect(r.header.endsWith('demand basis: Curve')).toBe(true);
  });
});

describe('trades and bottlenecks', () => {
  it('family without history: No capacity history, top rank, fallback sentences', () => {
    const d = data([...base.assignments, { project: 'S.040', team: '631', remainingHrs: 900 }]);
    const r = runScenario(noMilestones(), d);
    const prefab = r.trades.rows.find((t) => t.code === '63')!;
    expect(prefab.capacityUsed).toBe(0);
    expect(prefab.result).toBe('No capacity history');
    expect(prefab.rankScore).toBe(1e9);
    expect(prefab.severity).toBe('High');
    expect(prefab.neededOverCapacity).toBeNull();
    expect(r.bottlenecks.top[0]!.code).toBe('63');
    expect(r.bottlenecks.top[0]!.action).toBe(
      'Enter a manual capacity for this trade, or confirm its hours are booked under another Team code.',
    );
    expect(r.trades.familiesBehind).toBeGreaterThanOrEqual(1);
  });

  it('a family with hours but no quarter above 0.5 h shows a blank P6 finish', () => {
    const thin = Array.from({ length: 12 }, (_, k) => ({
      project: 'S.040',
      team: '681',
      remainingHrs: 0.1,
      remainingStart: dateSerial(2027, 1 + 3 * Math.floor(k / 3), 5),
      remainingFinish: dateSerial(2027, 1 + 3 * Math.floor(k / 3), 5),
    }));
    const r = runScenario(noMilestones(), data([...base.assignments, ...thin]));
    const t = r.trades.rows.find((x) => x.code === '68')!;
    expect(t.remainingInclMargin).toBeGreaterThanOrEqual(0.5);
    expect(t.p6Finish).toBe('');
    expect(t.workings.lastP6Quarter).toBe(0);
  });

  it('ranks by score; on an exact tie the later family ranks first; at most 8 rows', () => {
    const fams = ['60', '61', '62', '63', '64', '65', '66', '67', '68', '69'];
    const rows = fams.map((f) => ({
      project: 'S.040',
      team: `${f}1`,
      remainingHrs: 50000,
      remainingFinish: PLAN_START + 0.6,
    }));
    const teams = Object.fromEntries(fams.map((f) => [`${f}1`, 100]));
    const r = runScenario(noMilestones(), data(rows, teams));
    expect(r.bottlenecks.top).toHaveLength(8);
    expect(r.bottlenecks.top.map((b) => b.code)).toEqual([
      '69',
      '68',
      '67',
      '66',
      '65',
      '64',
      '63',
      '62',
    ]);
    expect(r.bottlenecks.chart).toHaveLength(8);
    expect(r.trades.furthestBehind).toMatch(/^Production general – \d+ quarters?$/);
  });

  it('trade detail for an unknown family', () => {
    const i = noMilestones();
    i.chartFamily = '99';
    const r = runScenario(i, base);
    expect(r.bottlenecks.detail).toEqual({
      familyCode: '99',
      title: 'Trade in detail: 99 – not found – check the code on Inputs',
      familyIndex: 0,
      rows: [],
    });
  });

  it('severity and primary cause rules', () => {
    expect(severityOf(0, 10, false, 0)).toBe('None');
    expect(severityOf(1e9, 0, false, 0)).toBe('High');
    expect(severityOf(5e8, 10, true, 0)).toBe('High');
    expect(severityOf(2e7, 10, false, 2)).toBe('High');
    expect(severityOf(1e7, 10, false, 1)).toBe('Medium');
    expect(severityOf(0.5, 10, false, 0)).toBe('Low');
    expect(primaryCauseOf(0, 1e9, null, 0, 0)).toBe('No capacity history');
    expect(primaryCauseOf(10, 0, 0.5, 0, 0)).toBe('No bottleneck');
    expect(primaryCauseOf(10, 1, 1.01, 0, 0)).toBe('Not enough capacity');
    expect(primaryCauseOf(10, 1, 0.9, 50, 100)).toBe('Overdue work dated on the data date');
    expect(primaryCauseOf(10, 1, 0.9, 49, 100)).toBe('Peak overload (timing)');
  });

  it('teams to watch: unknown team has no remaining hours', () => {
    const i = noMilestones();
    i.lists.teamsToWatch = ['671', '', '999'];
    const r = runScenario(i, base);
    expect(r.teamsToWatch.map((t) => t.team)).toEqual(['671', '999']);
    expect(r.teamsToWatch[1]!.reading).toBe('No remaining hours.');
    expect(r.teamsToWatch[1]!.rateNeeded).toBeNull();
    expect(r.teamsToWatch[0]!.measured).toContain(
      'Completed work ran 20% over budget (1,000 budget hrs).',
    );
  });
});

describe('history helper sanity', () => {
  it('builds weekly rows', () => {
    expect(hist().team).toBe('671');
    expect(weeklyHistory(3, 1)).toHaveLength(3);
  });
});
