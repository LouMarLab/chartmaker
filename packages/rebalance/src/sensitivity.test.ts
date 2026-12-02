/**
 * QA CM-02 / CM-21 / CM-11 (synthetic): the "Excluding duplicate hulls" capacity row, people-equivalent and
 * overall finish per capacity scenario, the remaining-hours scope, and the lever bounds.
 */
import { describe, expect, it } from 'vitest';
import type { RebalanceData } from '@chartmaker/contracts';
import { dateSerial } from './excel';
import { duplicateHullsToExclude, runScenario } from './run';
import { LEVER_BOUNDS, formatLever, leverIssues, leverValue } from './levers';
import { PLAN_START, inputs, row, weeklyHistory } from '../test/helpers';

const end = PLAN_START + 14;
/** S.040 books 2,000 h/week on team 612; T.120 is an exact copy of it; T.121 books 500 h/week of its own. */
const data: RebalanceData = {
  assignments: [
    {
      project: 'S.040',
      team: '612',
      remainingHrs: 60000,
      remainingStart: PLAN_START + 0.25,
      remainingFinish: dateSerial(2027, 6, 30),
    },
    {
      project: 'S.041',
      team: '671',
      remainingHrs: 40000,
      remainingStart: dateSerial(2027, 3, 1),
      remainingFinish: dateSerial(2027, 12, 1),
    },
    {
      project: 'S.042',
      team: '612',
      remainingHrs: 20000,
      remainingStart: dateSerial(2027, 6, 1),
      remainingFinish: dateSerial(2028, 1, 1),
    },
    {
      project: 'S.042',
      team: '711',
      remainingHrs: 7000,
      remainingStart: dateSerial(2027, 6, 1),
      remainingFinish: dateSerial(2028, 1, 1),
    },
    {
      project: 'S.033',
      team: '621',
      remainingHrs: 300,
      remainingStart: dateSerial(2027, 1, 1),
      remainingFinish: dateSerial(2027, 2, 1),
    },
    { project: 'S.040', team: '820', remainingHrs: 0, remainingStart: null, remainingFinish: null },
  ].map((p) => row(p)),
  history: [
    ...weeklyHistory(104, 2000, { project: 'S.040', team: '612' }, end),
    ...weeklyHistory(104, 2000, { project: 'T.120', team: '612' }, end),
    ...weeklyHistory(104, 500, { project: 'T.121', team: '671' }, end),
  ],
};
const base = inputs((i) => {
  i.projects.forEach((p) => (p.milestone = null));
  i.capacity.reservedForOtherHulls = 0;
  i.margin.method = 'custom';
  i.margin.custom = 0;
});

describe('duplicateHullsToExclude', () => {
  it('drops a duplicate only while it and its original are both counted, keeping the list spelling', () => {
    const counted = ['S.040', 'T.120', 't.121', 'ST02', ''];
    expect(
      duplicateHullsToExclude(counted, [
        { duplicate: 'T.120', original: 's.040' },
        { duplicate: 'ST01', original: 'T.120' }, // ST01 is not counted
        { duplicate: 'T.121', original: 'ST02' },
        { duplicate: 'ST02', original: 'T.121' }, // T.121 already dropped – keep ST02
        { duplicate: 'S.040', original: 'S.040' },
      ]),
    ).toEqual(['T.120', 't.121']);
    expect(duplicateHullsToExclude(counted, [])).toEqual([]);
  });
});

describe('capacity sensitivity rows', () => {
  it('re-runs the plan without the duplicate hull and reports people and the overall finish', () => {
    const r = runScenario(base, data, {
      lpCheck: false,
      duplicateHulls: [{ duplicate: 'T.120', original: 'S.040' }],
    });
    expect(r.capacity.inUse).toBe(4500);
    const excl = r.scenarios.find((s) => s.key === 'excludingDuplicates')!;
    expect(excl.label).toBe('Excluding duplicate hulls (T.120)');
    expect(excl.excludedHulls).toEqual(['T.120']);
    expect(excl.capacity).toBe(2500);
    expect(excl.people).toBe(2500 / 40);
    // Same as running the model with T.120 removed from the counted list.
    const direct = runScenario(
      {
        ...base,
        lists: {
          ...base.lists,
          countedHulls: base.lists.countedHulls.filter((h) => h !== 'T.120'),
        },
      },
      data,
      { lpCheck: false },
    );
    expect(excl.peakBacklog).toBeCloseTo(direct.summary.peakBacklog!, 6);
    expect(excl.rebalancedFinish).toBe(direct.summary.rebalancedFinish);
    expect(excl.finish).toEqual(direct.plan!.byProject.map((p) => p.finishLabel));
    expect(excl.peakBacklog).toBeGreaterThan(r.summary.peakBacklog!);
    // Every row carries people-equivalent and the overall finish.
    const inUse = r.scenarios.find((s) => s.key === 'inUse')!;
    expect(inUse.people).toBe(4500 / 40);
    expect(inUse.rebalancedFinish).toBe(r.summary.rebalancedFinish);
    const recent = r.scenarios.find((s) => s.key === 'recent26')!;
    expect(recent.people).toBe(recent.capacity / 40);
  });

  it('follows the basis in use (Recent 26-week) and is skipped for a manual capacity or no double counting', () => {
    const pairs = [{ duplicate: 'T.120', original: 'S.040' }];
    const recent = runScenario(
      { ...base, capacity: { ...base.capacity, basis: 'recent26' } },
      data,
      { lpCheck: false, duplicateHulls: pairs },
    );
    expect(recent.scenarios.find((s) => s.key === 'excludingDuplicates')!.capacity).toBe(2500);
    const manual = runScenario(
      { ...base, capacity: { ...base.capacity, basis: 'manual', manualHrsPerWeek: 3000 } },
      data,
      { lpCheck: false, duplicateHulls: pairs },
    );
    expect(manual.scenarios.map((s) => s.key)).toEqual(['inUse', 'recent26', 'best13']);
    const notCounted = runScenario(base, data, {
      lpCheck: false,
      duplicateHulls: [{ duplicate: 'ST01', original: 'S.040' }],
    });
    expect(notCounted.scenarios.map((s) => s.key)).toEqual(['inUse', 'recent26', 'best13']);
    const blocked = runScenario(
      inputs((i) => (i.projects[1]!.priority = 1)),
      data,
      { duplicateHulls: pairs },
    );
    expect(blocked.scenarios).toEqual([]);
  });
});

describe('remaining-hours scope (CM-21)', () => {
  it('splits all remaining P6 hours into the model, other teams and unmodelled 600-series hulls', () => {
    const r = runScenario(base, data, { lpCheck: false });
    expect(r.summary.remainingP6).toBe(120000);
    expect(r.summary.scope).toEqual({
      remainingAllRows: 127300,
      remainingOtherTeams: 7000,
      otherTeamPrefixes: ['7'],
      remainingUnmodelledProjects: 300,
    });
  });
});

describe('lever bounds (CM-11)', () => {
  it('accepts the workbook defaults', () => {
    expect(leverIssues(inputs())).toEqual([]);
  });

  it('rejects a negative or > 100 % margin, a zero or negative capacity factor and other out-of-range values', () => {
    const bad = inputs((i) => {
      i.margin.custom = -0.5;
      i.margin.historicalCap = 5;
      i.capacity.factor = -1;
      i.capacity.reservedForOtherHulls = -10;
      i.capacity.stdHoursPerPersonWeek = 0;
    });
    const issues = leverIssues(bad);
    expect(issues.map((x) => [x.lever, x.level])).toEqual([
      ['margin.custom', 'error'],
      ['margin.historicalCap', 'error'],
      ['capacity.factor', 'error'],
      ['capacity.reservedForOtherHulls', 'error'],
      ['capacity.stdHoursPerPersonWeek', 'error'],
    ]);
    expect(issues[0]!.message).toBe('Custom margin must be between 0% and 100% (entered -50%).');
    expect(issues[2]!.message).toBe(
      'Capacity factor must be between 10% and 300% (entered -100%).',
    );
    expect(leverIssues(inputs((i) => (i.margin.custom = 5)))[0]!.message).toBe(
      'Custom margin must be between 0% and 100% (entered 500%).',
    );
    expect(
      leverIssues(inputs((i) => (i.capacity.factor = Number.NaN))).map((x) => x.message),
    ).toEqual(['Capacity factor must be a number.']);
  });

  it('checks manual capacity and Bell sigma only where they apply, and warns when the floor is above the cap', () => {
    const i = inputs((x) => {
      x.capacity.manualHrsPerWeek = -5;
      x.demand.bellSigma = 0;
    });
    expect(leverIssues(i)).toEqual([]);
    expect(leverValue(i, 'capacity.manualHrsPerWeek')).toBeNull();
    i.capacity.basis = 'manual';
    i.demand.basis = 'curve';
    expect(leverIssues(i).map((x) => x.lever)).toEqual([
      'capacity.manualHrsPerWeek',
      'demand.bellSigma',
    ]);
    i.capacity.manualHrsPerWeek = null;
    expect(leverValue(i, 'capacity.manualHrsPerWeek')).toBeNull();
    const w = leverIssues(
      inputs((x) => ((x.margin.historicalFloor = 0.3), (x.margin.historicalCap = 0.2))),
    );
    expect(w).toEqual([
      {
        lever: 'margin.historicalFloor',
        level: 'warning',
        message: 'Historical floor 30% is above the cap 20% – the cap is used.',
      },
    ]);
    expect(
      leverIssues(
        inputs(
          (x) => (
            (x.margin.method = 'custom'),
            (x.margin.historicalFloor = 0.3),
            (x.margin.historicalCap = 0.2)
          ),
        ),
      ),
    ).toEqual([]);
  });

  it('formats values in their shown unit, and every bound is a valid range', () => {
    expect(formatLever('capacity.reservedForOtherHulls', 4000)).toBe('4,000 hrs/wk');
    expect(formatLever('demand.bellSigma', 0.2)).toBe('0.2');
    for (const b of Object.values(LEVER_BOUNDS)) expect(b.min).toBeLessThan(b.max);
  });
});
