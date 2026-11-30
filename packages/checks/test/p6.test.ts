import { describe, expect, it } from 'vitest';
import { asgBundle, histBundle, rebalanceInputsBundle, type AsgIn } from './adapter';
import { keys, run } from './helpers';

const DD = 46341; // Sun 15 Nov 2026
const PS = DD + 1; // plan start Mon 16 Nov 2026
const b = (rows: AsgIn[]): ReturnType<typeof asgBundle> => asgBundle(rows);

describe('not enough data without assignments', () => {
  it.each([
    'P6-01',
    'P6-02',
    'P6-03',
    'P6-04',
    'P6-05',
    'P6-06',
    'P6-07',
    'P6-08',
    'P6-09',
    'P6-10',
    'P6-11',
    'P6-12',
    'P6-13',
    'P6-14',
    'P6-15',
    'P6-16',
    'P6-17',
    'P6-18',
    'P6-19',
    'P6-20',
    'P6-21',
    'P6-22',
    'P6-23',
    'P6-24',
    'P6-25',
    'P6-26',
    'P6-27',
    'P6-28',
    'P6-29',
    'P6-30',
    'P6-31',
  ])('%s', (id) => {
    const r = run(id, []);
    expect(r.status).toBe('not-enough-data');
    expect(r.severity).toBe('ok');
  });
});

describe('P6-01 growth vs budget', () => {
  it('growth boundary 15 % and team/family severity by budget size', () => {
    const rows: AsgIn[] = [
      { team: '612', budgetHrs: 10000, actualHrs: 11500, remainingHrs: 0, status: 'Completed' }, // exactly 15 %
      { team: '613', budgetHrs: 1000, actualHrs: 1149, remainingHrs: 0 }, // 14.9 %
      { team: '631', budgetHrs: 100, actualHrs: 200, remainingHrs: 0 }, // 100 %, small
      { team: '607', budgetHrs: 0, actualHrs: 5, remainingHrs: 0, status: 'Completed' },
    ];
    const r = run('P6-01', [b(rows)]);
    expect(r.findings.map((f) => [f.entity.key, f.severity])).toEqual([
      ['family:63', 'review'],
      ['team:612', 'high'],
      ['team:631', 'review'],
    ]);
    expect(r.counts).toMatchObject({
      aPlusRNeB: 4,
      overRows: 4,
      underRows: 0,
      growthHighRows: 2,
      growthHighBudget: 10100,
    });
    expect(r.counts.historicalOverrun).toBeCloseTo(0.15);
    expect(r.findings[1]!.message).toContain(
      '15.0% over budget (11,500 h EAC vs 10,000 h budget, VAC -1,500 h',
    );
    expect(run('P6-01', [b(rows)], { growthHigh: 0.2 }).findings.map((f) => f.entity.key)).toEqual([
      'family:63',
      'team:631',
    ]);
  });
});

describe('row rules P6-02 … P6-06, P6-10, P6-11, P6-12, P6-16, P6-20, P6-22 … P6-25, P6-31', () => {
  it('P6-02 Completed with Remaining', () => {
    const r = run('P6-02', [
      b([
        { status: 'Completed', remainingHrs: 3 },
        { status: 'Completed', remainingHrs: 0 },
      ]),
    ]);
    expect(r.value).toBe(1);
    expect(r.severity).toBe('high');
    expect(r.findings[0]!.message).toBe(
      'Team 612: 1 row are Completed but still carry Remaining hours (B 0 / A 0 / R 3 h).',
    );
  });
  it('P6-03 Not Started with actuals or an actual start', () => {
    expect(run('P6-03', [b([{ actualHrs: 1 }, { actualStart: DD - 3 }, {}])]).value).toBe(2);
  });
  it('P6-04 unbudgeted work: review from 100 h, info below', () => {
    const r = run('P6-04', [
      b([
        { team: '612', actualHrs: 60, remainingHrs: 40 },
        { team: '613', actualHrs: 99 },
        { team: '614' },
      ]),
    ]);
    expect(r.findings.map((f) => [f.entity.key, f.severity])).toEqual([
      ['612', 'review'],
      ['613', 'info'],
    ]);
    expect(r.counts).toMatchObject({ zeroBudgetRows: 3, withActual: 2, withRemaining: 1 });
  });
  it('P6-05 In Progress with zero Remaining', () => {
    expect(
      run('P6-05', [
        b([
          { status: 'In Progress', budgetHrs: 5 },
          { status: 'In Progress', remainingHrs: 1 },
        ]),
      ]).counts.budget,
    ).toBe(5);
  });
  it('P6-06 zero remaining duration (exact serial) and the same-day variant', () => {
    const r = run('P6-06', [
      b([
        { remainingHrs: 10, remainingStart: PS + 0.25, remainingFinish: PS + 0.25 },
        { remainingHrs: 10, remainingStart: PS + 0.25, remainingFinish: PS + 0.604 },
        { remainingHrs: 0, remainingStart: PS, remainingFinish: PS },
      ]),
    ]);
    expect(r.counts).toMatchObject({ rows: 1, sameDayRows: 2, sameDayRemaining: 20 });
  });
  it('P6-10 actual dates after the data date or out of order', () => {
    const r = run('P6-10', [
      b([
        { actualStart: DD - 5, actualFinish: DD + 87 },
        { actualFinish: DD - 1 },
        { actualStart: DD + 1 },
        { actualStart: DD - 1, actualFinish: DD - 3 },
        { actualStart: DD - 3, actualFinish: DD - 1 },
      ]),
    ]);
    expect(r.counts).toMatchObject({
      rows: 4,
      actualFinishAfterDataDate: 1,
      actualStartAfterDataDate: 1,
      finishWithoutStart: 1,
    });
  });
  it('P6-11 finish before start (with time of day)', () => {
    const r = run('P6-11', [
      b([
        { plannedStart: PS + 1, plannedFinish: PS },
        { remainingStart: PS + 0.44, remainingFinish: PS + 0.25 },
        {
          earlyStart: PS + 5,
          earlyFinish: PS + 4,
          remainingStart: PS + 3,
          remainingFinish: PS + 6,
        },
        { remainingStart: PS - 3, remainingFinish: PS - 2 },
      ]),
    ]);
    expect(r.counts).toMatchObject({
      rows: 3,
      planned: 1,
      remaining: 1,
      early: 2,
      remainingFinishBeforePlanStart: 1,
    });
  });
  it('P6-12 missing (high) and non-600s teams (info)', () => {
    const r = run('P6-12', [b([{ team: '711', budgetHrs: 50 }, { team: ' ' }, { team: '6100' }])]);
    expect(r.findings.map((f) => [f.entity.key, f.severity])).toEqual([
      [' ', 'high'],
      ['711', 'info'],
    ]);
    expect(r.counts).toMatchObject({ missing: 1, fourDigitTeams: 1 });
  });
  it('P6-16 non-standard calendar', () => {
    expect(
      run('P6-16', [b([{ team: '671', calendarHrsPerWeek: 48 }, { calendarHrsPerWeek: 40 }])])
        .value,
    ).toBe(1);
    expect(run('P6-16', [b([{ calendarHrsPerWeek: 48 }])], { standard: 48 }).value).toBe(0);
  });
  it('P6-20 status inconsistent within a task', () => {
    const r = run('P6-20', [
      b([
        { taskId: 7, activityId: 'X1', status: 'Completed' },
        { taskId: 7, activityId: 'X1', status: 'In Progress' },
        { taskId: 8 },
      ]),
    ]);
    expect(keys(r)).toEqual(['X1']);
  });
  it('P6-22 / P6-23 / P6-25 / P6-31', () => {
    expect(
      run('P6-22', [
        b([
          { status: 'Completed', actualStart: DD - 9 },
          { status: 'Completed', actualStart: 1, actualFinish: 2 },
        ]),
      ]).value,
    ).toBe(1);
    expect(
      run('P6-23', [
        b([
          { remainingStart: PS, remainingFinish: PS + 3, totalFloatHrs: null },
          { status: 'Completed' },
          { remainingStart: PS, remainingFinish: PS, totalFloatHrs: 5 },
        ]),
      ]).value,
    ).toBe(1);
    expect(run('P6-25', [b([{ department: null }, { department: ' ' }, {}])]).value).toBe(2);
    expect(run('P6-31', [b([{}, { budgetHrs: 1 }])]).value).toBe(1);
  });
  it('P6-24 bracket code vs department', () => {
    const r = run('P6-24', [
      b([
        { activityName: 'Fit pipes [6300]', department: '6100' },
        { activityName: 'X [ 6100]', team: '612' },
        { activityName: 'Y' },
      ]),
    ]);
    expect(r.value).toBe(1);
    expect(r.findings[0]!.message).toContain('[6300] vs 6100');
  });
});

describe('P6-07 overdue work stacked on the data date', () => {
  const rows = (fw: number, team = '612'): AsgIn[] => [
    { team, remainingHrs: fw, remainingStart: PS + 0.25, remainingFinish: PS + 6.6 },
    { team, remainingHrs: 100 - fw, remainingStart: PS + 10, remainingFinish: PS + 20 },
  ];
  it('team and overall bands: 5 % none, > 5 % info, 15 % info, > 15 % review', () => {
    expect(run('P6-07', [b(rows(5))]).findings).toEqual([]);
    expect(run('P6-07', [b(rows(5.01))]).severity).toBe('info');
    expect(run('P6-07', [b(rows(15))]).severity).toBe('info');
    const r = run('P6-07', [b(rows(15.01))]);
    expect(r.findings.map((f) => [f.entity.key, f.severity])).toEqual([
      ['all', 'review'],
      ['612', 'review'],
    ]);
    expect(r.value).toBeCloseTo(0.1501);
    expect(r.counts).toMatchObject({
      teamsWithRemaining: 1,
      overdueRows: 1,
      'overdue:Not Started': 1,
    });
  });
  it('only 600s teams on the modelled hulls count; a blank Remaining Finish counts as first week', () => {
    const r = run('P6-07', [
      b([
        ...rows(50, '711'),
        { project: 'S.039', remainingHrs: 50, remainingFinish: PS },
        { remainingHrs: 10, remainingFinish: null },
        { remainingHrs: 90, remainingFinish: PS + 30 },
      ]),
    ]);
    expect(r.value).toBeCloseTo(0.1);
  });
  it('uses the uploaded Rebalancing Inputs project list', () => {
    const r = run('P6-07', [
      b([{ project: 'S.039', remainingHrs: 10, remainingFinish: PS }]),
      rebalanceInputsBundle({ projects: [{ code: 'S.039', priority: null, milestone: null }] }),
    ]);
    expect(r.value).toBe(1);
  });
});

describe('P6-08 Remaining Finish after the milestone month', () => {
  it('flags 600s remaining work finishing after the month end', () => {
    const r = run('P6-08', [
      b([
        { project: 'S.040', remainingHrs: 10, remainingFinish: 46477.6 }, // 2027-03-31 14:24 → inside the month
        { project: 'S.040', remainingHrs: 10, remainingFinish: 46478.25 }, // 2027-04-01
        { project: 'S.040', team: '711', remainingHrs: 10, remainingFinish: 46600 },
        { project: 'S.039', remainingHrs: 10, remainingFinish: 46600 },
      ]),
    ]);
    expect(keys(r)).toEqual(['S.040']);
    expect(r.findings[0]!.message).toContain('ends 2027-03-31');
    expect(r.findings[0]!.message).toContain('latest Remaining Finish 2027-04-01');
  });
});

describe('P6-09 float', () => {
  it('team share ≥ 30 % (boundary) and hours-weighted float in weeks', () => {
    const rows: AsgIn[] = [
      { team: '612', remainingHrs: 30, totalFloatHrs: 0 },
      { team: '612', remainingHrs: 70, totalFloatHrs: 80 },
      { team: '613', remainingHrs: 29, totalFloatHrs: -8 },
      { team: '613', remainingHrs: 71, totalFloatHrs: 40 },
      { team: '614', remainingHrs: 10, totalFloatHrs: null },
    ];
    const r = run('P6-09', [b(rows)]);
    expect(keys(r)).toEqual(['612']);
    expect(r.counts).toMatchObject({ rows: 2, negativeRows: 1, blankFloatRows: 1, remaining: 59 });
    expect(r.value).toBeCloseTo((70 * 2 + 29 * -0.2 + 71 * 1) / 210);
  });
});

describe('P6-13 team vs resource / department', () => {
  it('department mismatches are review, team ≠ resource info with kinds', () => {
    const r = run('P6-13', [
      b([
        { team: '607', department: 'P600' },
        { team: '607', department: '7100' },
        { team: '618', department: null },
        { team: '6100', resourceId: '610' },
        { team: '618', resourceId: '617' },
        { team: '618', resourceId: '661' },
      ]),
    ]);
    expect(r.counts).toMatchObject({
      teamVsResource: 3,
      supervisorResource: 1,
      sameFamily: 1,
      otherFamily: 1,
      departmentMismatch: 2,
    });
    expect(r.findings.map((f) => [f.entity.key, f.severity])).toEqual([
      ['dept:607', 'review'],
      ['dept:618', 'review'],
      ['rsrc:618', 'info'],
      ['rsrc:6100', 'info'],
    ]);
  });
});

describe('P6-14 / P6-15 duplicates and data dates', () => {
  it('duplicate ids and same task + resource twice', () => {
    const r = run('P6-14', [
      b([
        { taskrsrcId: 1, taskId: 5 },
        { taskrsrcId: 1, taskId: 6 },
        { taskrsrcId: 2, taskId: 5, resourceId: '612' },
      ]),
    ]);
    expect(r.counts).toEqual({
      findings: 2,
      duplicateTaskrsrcId: 1,
      sameTaskSameResource: 1,
      tasksWithMultipleAssignments: 1,
    });
  });
  it('more than one data date', () => {
    expect(
      run('P6-15', [b([{ dataDate: DD }, { dataDate: DD + 7, project: 'S.041' }])]).findings,
    ).toHaveLength(1);
    expect(run('P6-15', [b([{ dataDate: DD }, { dataDate: DD + 0.5 }])]).findings).toHaveLength(0);
  });
});

describe('P6-17 back-charge / P6-18 slippage / P6-19 largest', () => {
  it('P6-17 shares and the overrun with and without the back-charge teams', () => {
    const r = run('P6-17', [
      b([
        { team: '607', status: 'Completed', budgetHrs: 10, actualHrs: 100 },
        { team: '612', status: 'Completed', budgetHrs: 100, actualHrs: 110 },
      ]),
    ]);
    expect(r.counts).toMatchObject({ rows: 1, shareBudget: 10 / 110 });
    expect(r.counts.overrunWith).toBeCloseTo(210 / 110 - 1);
    expect(r.counts.overrunWithout).toBeCloseTo(0.1);
    expect(r.findings[0]!.message).toContain('moves the historical overrun from 90.91% to 10.00%');
    expect(run('P6-17', [b([{ team: '612' }])]).status).toBe('ok');
  });
  it('P6-18 raw-serial slippage, later/earlier and team review above 30 days', () => {
    const rows: AsgIn[] = [
      { team: '612', remainingHrs: 10, plannedFinish: PS, remainingFinish: PS + 40 },
      { team: '613', remainingHrs: 10, plannedFinish: PS + 10, remainingFinish: PS + 9 },
      { team: '614', remainingHrs: 10, plannedFinish: PS + 0.25, remainingFinish: PS + 0.6 },
    ];
    const r = run('P6-18', [b(rows)]);
    expect(r.counts).toMatchObject({ rows: 3, later: 1, earlier: 1, maxDays: 40, minDays: -1 });
    expect(r.findings.map((f) => [f.entity.key, f.severity])).toEqual([
      ['all', 'info'],
      ['team:612', 'review'],
    ]);
    expect(run('P6-18', [b(rows)], { reviewDays: 40 }).findings).toHaveLength(1);
    expect(run('P6-18', [b([{ remainingHrs: 0 }])]).status).toBe('not-enough-data');
  });
  it('P6-19 top share of remaining hours and longest durations', () => {
    const rows: AsgIn[] = Array.from({ length: 100 }, (_v, i) => ({
      team: i < 50 ? '612' : '613',
      remainingHrs: i + 1,
      remainingStart: PS,
      remainingFinish: PS + 10,
    }));
    rows.push({ team: '614', remainingHrs: 1, remainingStart: PS, remainingFinish: PS + 400 });
    const r = run('P6-19', [b(rows)]);
    expect(r.counts).toMatchObject({ largestRows: 2, hoursThreshold: 99 });
    expect(keys(r)).toEqual(['613', '614']);
  });
});

describe('P6-21 rate needed vs recent', () => {
  const hist = histBundle([
    { team: '612', periodStart: 46356 - 7 * 30, actualHrs: 9999 },
    { team: '612', periodStart: 46356, actualHrs: 26 * 10 },
    { team: '613', periodStart: 46356, actualHrs: 26 * 10 },
    { team: '614', periodStart: 46356, actualHrs: 26 * 10, project: 'S.040aa-1' },
  ]);
  const asg = b([
    { team: '612', remainingHrs: 100, remainingFinish: PS + 70 }, // need 10/wk = recent 10
    { team: '613', remainingHrs: 150, remainingFinish: PS + 70 }, // need 15 = 1.5 × recent → review
    { team: '614', remainingHrs: 10, remainingFinish: PS + 1 }, // no counted history → high
    { team: '615', remainingHrs: 160, remainingFinish: PS + 70 },
  ]);
  it('review for need > recent, high for > 1.5 × or no recent history', () => {
    const r = run('P6-21', [asg, hist]);
    expect(r.findings.map((f) => [f.entity.key, f.severity])).toEqual([
      ['613', 'review'],
      ['614', 'high'],
      ['615', 'high'],
    ]);
    expect(r.counts).toEqual({
      findings: 3,
      teams: 4,
      needAboveRecent: 3,
      needAboveMultiple: 2,
      noRecentHistory: 2,
    });
    expect(r.findings[1]!.message).toBe(
      'Team 614 needs 10 hrs/week to finish by 2026-11-17 but has booked no hours on counted hulls in the last 26 weeks.',
    );
    expect(run('P6-21', [asg, hist], { multiple: 1.4 }).findings[0]!.severity).toBe('high');
  });
  it('needs history', () => {
    expect(run('P6-21', [asg]).status).toBe('not-enough-data');
  });
});

describe('P6-29 / P6-30 times of day and resources', () => {
  it('P6-29 counts non-standard times', () => {
    const r = run('P6-29', [
      b([
        { plannedStart: PS + 0.45, plannedFinish: PS + 0.25 },
        { plannedStart: PS + 0.25, plannedFinish: PS + 0.6041667 },
      ]),
    ]);
    expect(r.counts).toMatchObject({ 'start 10:48': 1, 'finish 06:00': 1 });
    expect(
      run('P6-29', [b([{ plannedStart: PS + 0.45 }])], { startTime: '10:48' }).findings,
    ).toEqual([]);
  });
  it('P6-30 supervisor resources other than the own team and non-team resources', () => {
    const r = run('P6-30', [
      b([
        { team: '6100', resourceId: '610' },
        { team: '680', resourceId: '680' },
        { team: '612', resourceId: '300' },
        { team: '612', resourceId: null },
      ]),
    ]);
    expect(r.counts).toMatchObject({ rows: 2, supervisorRows: 1, nonTeamRows: 1 });
    expect(keys(r)).toEqual(['300', '610']);
  });
});

describe('P6-26 / P6-27 / P6-28 between two uploads', () => {
  const prev = asgBundle(
    [
      {
        taskrsrcId: 1,
        lateFinish: PS + 10,
        totalFloatHrs: 0,
        activityName: 'A',
        status: 'In Progress',
        remainingHrs: 5,
      },
      {
        taskrsrcId: 2,
        lateFinish: PS + 10,
        totalFloatHrs: 8,
        activityName: 'B',
        status: 'Completed',
      },
      { taskrsrcId: 3, lateFinish: PS, activityName: 'C' },
    ],
    'q2',
    'q.xlsx',
    '2026-11-20T00:00:00Z',
  );
  const cur = asgBundle(
    [
      {
        taskrsrcId: 1,
        lateFinish: PS + 50,
        totalFloatHrs: 216,
        activityName: 'A',
        status: 'Completed',
        remainingHrs: 0,
      },
      {
        taskrsrcId: 2,
        lateFinish: PS + 12,
        totalFloatHrs: 8,
        activityName: 'B2',
        status: 'In Progress',
      },
      { taskrsrcId: 3, lateFinish: PS, activityName: 'C' },
    ],
    'p6',
    'm.xlsx',
    '2026-11-30T00:00:00Z',
  );
  it('P6-26 Late Finish / float shifts with the same data date', () => {
    const r = run('P6-26', [cur, prev]);
    expect(r.counts).toMatchObject({
      lateFinishChanged: 2,
      floatChanged: 1,
      medianLateFinishShiftDays: 21,
      medianFloatChangeHrs: 216,
    });
    expect(r.findings).toHaveLength(1);
    expect(r.findings[0]!.values.rows).toBe(1);
  });
  it('P6-27 renamed activities', () => {
    expect(run('P6-27', [prev, cur]).value).toBe(1);
  });
  it('P6-28 progress without a data-date change; regressions are high', () => {
    const r = run('P6-28', [prev, cur]);
    expect(r.counts).toEqual({ findings: 2, statusChanges: 2, regressions: 1, hoursChanges: 1 });
    expect(r.findings.map((f) => [f.entity.key, f.severity])).toEqual([
      ['In Progress → Completed', 'review'],
      ['Completed → In Progress', 'high'],
    ]);
  });
  it('different data dates or a single upload → not enough data', () => {
    const later = asgBundle(
      [{ taskrsrcId: 1, dataDate: DD + 7 }],
      'x',
      'x.xlsx',
      '2026-12-01T00:00:00Z',
    );
    expect(run('P6-26', [prev, later]).status).toBe('not-enough-data');
    expect(run('P6-28', [prev]).status).toBe('not-enough-data');
    expect(run('P6-27', [prev, later]).value).toBe(1);
  });
});
