/**
 * Reconcile datasets (QA 2026-12-02 improvement idea 4, stream F): the row-by-row comparison behind X-07, widened to
 * every table with a stable key, with per-field totals and the breakdown by team and by project.
 */
import { describe, expect, it } from 'vitest';
import { asgBundle, histBundle, psrBundle, pvaBundle } from './adapter';
import { RECONCILE_KEYS, reconcileBreakdown, reconcileTable } from '../src';

const MON = 46342;

describe('reconcileTable – assignments (X-07 table) with totals', () => {
  const a = asgBundle(
    [
      { taskrsrcId: 1, team: '612', project: 'S.040', remainingHrs: 10, budgetHrs: 10, status: 'Not Started' },
      { taskrsrcId: 2, team: '612', project: 'S.041', remainingHrs: 5 },
      { taskrsrcId: 3, team: '6100', project: 'S.040', remainingHrs: 7 },
      { taskrsrcId: 4, team: '755', project: 'S.040', remainingHrs: 1 },
    ],
    'a',
  );
  const b = asgBundle(
    [
      { taskrsrcId: 1, team: '612', project: 'S.040', remainingHrs: 4, budgetHrs: 12, status: 'Not Started' },
      { taskrsrcId: 2, team: '612', project: 'S.041', remainingHrs: 5, status: 'Completed' },
      { taskrsrcId: 3, team: '6100', project: 'S.040', remainingHrs: 7 },
      { taskrsrcId: 5, team: '755', project: 'S.042', remainingHrs: 2 },
    ],
    'b',
  );
  const r = reconcileTable(a, b, 'fact_assignment');

  it('counts one-sided keys, differing fields and the total of every hours field', () => {
    expect(r.summary).toMatchObject({ onlyInA: 1, onlyInB: 1, common: 3, changedKeys: 2, differing: { 'Remaining Hrs': 1, 'Budget Hrs': 1, Status: 1, 'Actual Hrs': 0 } });
    expect(r.summary.totals['Remaining Hrs']).toEqual({ a: 23, b: 18 });
    expect(r.summary.totals['Budget Hrs']!.b - r.summary.totals['Budget Hrs']!.a).toBe(2);
    expect(r.summary.totalA).toBe(23);
  });

  it('breaks the differences down by team (codes in numeric order) and by project', () => {
    const br = reconcileBreakdown(r);
    expect(br.byTeam.map((g) => [g.key, g.onlyInA, g.onlyInB, g.changed, g.deltas.remaining])).toEqual([
      ['612', 0, 0, 2, -6],
      ['755', 1, 1, 0, 1],
    ]);
    expect(br.byProject.map((g) => [g.key, g.onlyInA, g.onlyInB, g.changed])).toEqual([
      ['S.040', 1, 0, 1],
      ['S.041', 0, 0, 1],
      ['S.042', 0, 1, 0],
    ]);
    // The deltas of the differing rows add up to the change in the totals.
    const sum = br.byTeam.reduce((s, g) => s + g.deltas.remaining!, 0);
    expect(sum).toBeCloseTo(r.summary.totals['Remaining Hrs']!.b - r.summary.totals['Remaining Hrs']!.a, 9);
  });
});

describe('reconcileTable – history, PvA weekly and PSR keys', () => {
  it('history joins on project + period start + team', () => {
    const r = reconcileTable(histBundle([{ periodStart: MON, actualHrs: 1 }], 'h1'), histBundle([{ periodStart: MON, actualHrs: 3 }, { periodStart: MON + 7, actualHrs: 2 }], 'h2'), 'fact_history');
    expect(r.summary).toMatchObject({ onlyInA: 0, onlyInB: 1, changedKeys: 1 });
    expect(r.summary.totals['Actual Hrs']).toEqual({ a: 1, b: 5 });
  });

  it('PvA weekly facts join on source + hull + team + report; a blank against a number differs', () => {
    const a = pvaBundle([
      { sheet: '610', team: '612', hull: 'S040', position: 1, report: 1, planned: 10, actual: 8 },
      { sheet: '610', team: '612', hull: 'S040', position: 2, report: 2, planned: 5, actual: null },
    ]);
    const b = pvaBundle(
      [
        { sheet: '610', team: '612', hull: 'S040', position: 1, report: 1, planned: 10, actual: 9 },
        { sheet: '610', team: '612', hull: 'S040', position: 2, report: 2, planned: 5, actual: 0 },
        { sheet: '610', team: '612', hull: 'S040', position: 3, report: 3, planned: 4, actual: 4 },
      ],
      { id: 'pva2' },
    );
    const r = reconcileTable(a, b, 'fact_weekly');
    expect(r.summary).toMatchObject({ onlyInA: 0, onlyInB: 1, common: 2, changedKeys: 2, differing: { 'Planned Hrs': 0, 'Actual Hrs': 2 } });
    expect(r.summary.totals['Planned Hrs']).toEqual({ a: 15, b: 19 });
    expect(r.columns.map((c) => c.label).slice(0, 4)).toEqual(['Source · hull · team · report', 'Team', 'Hull', 'Week']);
  });

  it('PSR rows join on report + ship + node + class, so code 699 Direct and Indirect stay apart', () => {
    const rows = (pa: number) => [
      { report: 26, ship: 'S040', level: 'Code' as const, code: '699', nodeKey: 'C6/G69/699', cls: 'Direct' as const, periodActual: pa },
      { report: 26, ship: 'S040', level: 'Code' as const, code: '699', nodeKey: 'C6/G69/699', cls: 'Indirect' as const, periodActual: 3 },
    ];
    const r = reconcileTable(psrBundle(rows(1), 'p1'), psrBundle(rows(2), 'p2'), 'fact_psr');
    expect(r.summary).toMatchObject({ onlyInA: 0, onlyInB: 0, common: 2, changedKeys: 1, duplicateKeysA: 0, differing: { 'Period Actual': 1 } });
    expect(r.rows[0]).toMatchObject({ team: '699', project: 'S040', periodActualDelta: 1 });
  });

  it('describes the key of every table', () => {
    expect(Object.keys(RECONCILE_KEYS).sort()).toEqual(['fact_assignment', 'fact_history', 'fact_psr', 'fact_weekly']);
    expect(RECONCILE_KEYS.fact_assignment.key).toMatch(/taskrsrc_id/);
  });
});
