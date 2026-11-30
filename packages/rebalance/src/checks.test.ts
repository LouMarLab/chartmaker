import { describe, expect, it } from 'vitest';
import { type DataCheckInputs, checkLevel, dataChecks, dataChecksSummary } from './checks';

const ok: DataCheckInputs = {
  remainingCount: 10,
  historyCount: 10,
  firstTeamIsText: true,
  remainingOnUnlistedProjects: 0.9,
  remainingInUnlistedFamilies: 0,
  gridMinusRemaining: -6.66e-8,
  priorityList: '1, 2, 3',
  prioritiesOk: true,
  notScheduled: 0,
  firstWeekShare: 0.1,
  historyWeeksAfterDataDate: 0,
  negativeHistoryRows: 0,
  uncountedRecentHours: 0.5,
};

describe('data checks', () => {
  it('all OK', () => {
    const c = dataChecks(ok);
    expect(c).toHaveLength(12);
    expect(c.every((x) => x.status === 'OK' && x.level === 'ok')).toBe(true);
    expect(c[6]!.check).toBe('Priorities 1, 2, 3 each used once');
    expect(dataChecksSummary(c)).toBe('OK');
  });

  it('every failing status with the workbook wording', () => {
    const c = dataChecks({
      remainingCount: 0,
      historyCount: 0,
      firstTeamIsText: false,
      remainingOnUnlistedProjects: 1,
      remainingInUnlistedFamilies: 5,
      gridMinusRemaining: -1,
      priorityList: '1, 2, 3',
      prioritiesOk: false,
      notScheduled: 1,
      firstWeekShare: 0.11,
      historyWeeksAfterDataDate: 4,
      negativeHistoryRows: 179,
      uncountedRecentHours: 699378.43,
    });
    expect(c.map((x) => x.status)).toEqual([
      'Refresh the P6 queries',
      'Refresh the P6 queries',
      'Set the Team column to text in the query',
      'Add the project on Inputs',
      'Add the family on Inputs',
      'Check P6 dates',
      'Fix on Inputs',
      'Capacity too low – review Inputs',
      'Info – ask the scheduler to re-date overdue work in P6',
      'Info – confirm the period calendar with the P6 administrator',
      'Info – corrections are netted into the weekly totals',
      'Info – copies/snapshots are expected here; add any real hull on Inputs',
    ]);
    expect(c[2]!.value).toBe('Number');
    expect(c[6]!.value).toBe('Use each of 1, 2, 3 once');
    expect(dataChecksSummary(c)).toBe('8 check(s) need attention – see Data checks below');
  });

  it('OK with info items', () => {
    const c = dataChecks({
      ...ok,
      historyWeeksAfterDataDate: 4,
      negativeHistoryRows: 179,
      uncountedRecentHours: 5,
    });
    expect(dataChecksSummary(c)).toBe('OK – 3 item(s) for information below');
  });

  it('status classes', () => {
    expect(checkLevel('OK – x')).toBe('ok');
    expect(checkLevel('Info – x')).toBe('info');
    expect(checkLevel('Fix on Inputs')).toBe('action');
  });
});
