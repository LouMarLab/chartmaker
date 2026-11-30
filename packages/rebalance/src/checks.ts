/**
 * Results "Data checks" block (Results A36:C48, research C §6): exactly 12 checks with the workbook's wording.
 * Status classes: text starting "OK" → ok (green); starting "Info" → info (amber); anything else → action (red).
 */
import type { DataCheckLevel, RebalanceDataCheck } from '@chartmaker/contracts';

/** Values computed by the model that the checks report. */
export interface DataCheckInputs {
  remainingCount: number;
  historyCount: number;
  firstTeamIsText: boolean;
  remainingOnUnlistedProjects: number;
  remainingInUnlistedFamilies: number;
  gridMinusRemaining: number;
  /** Priority list text for n hulls, e.g. "1, 2, 3". */
  priorityList: string;
  prioritiesOk: boolean;
  notScheduled: number;
  firstWeekShare: number;
  historyWeeksAfterDataDate: number;
  negativeHistoryRows: number;
  uncountedRecentHours: number;
}

/** Level of a status text. */
export function checkLevel(status: string): DataCheckLevel {
  if (status.startsWith('OK')) return 'ok';
  if (status.startsWith('Info')) return 'info';
  return 'action';
}

/** The 12 data checks in workbook order. */
export function dataChecks(v: DataCheckInputs): RebalanceDataCheck[] {
  const rows: [string, number | string, string][] = [
    [
      'P6_Data rows loaded',
      v.remainingCount,
      v.remainingCount > 0 ? 'OK' : 'Refresh the P6 queries',
    ],
    [
      'P6_History rows loaded',
      v.historyCount,
      v.historyCount > 0 ? 'OK' : 'Refresh the P6 queries',
    ],
    [
      'Team codes stored as text',
      v.firstTeamIsText ? 'Text' : 'Number',
      v.firstTeamIsText ? 'OK' : 'Set the Team column to text in the query',
    ],
    [
      'Remaining 600s hours on projects not listed on Inputs',
      v.remainingOnUnlistedProjects,
      v.remainingOnUnlistedProjects < 1 ? 'OK' : 'Add the project on Inputs',
    ],
    [
      'Remaining 600s hours in trade families not listed on Inputs',
      v.remainingInUnlistedFamilies,
      v.remainingInUnlistedFamilies < 1 ? 'OK' : 'Add the family on Inputs',
    ],
    [
      'Hours in the quarterly grid minus P6 remaining with margin',
      v.gridMinusRemaining,
      Math.abs(v.gridMinusRemaining) < 1 ? 'OK' : 'Check P6 dates',
    ],
    [
      `Priorities ${v.priorityList} each used once`,
      v.prioritiesOk ? 'OK' : `Use each of ${v.priorityList} once`,
      v.prioritiesOk ? 'OK' : 'Fix on Inputs',
    ],
    [
      'Hours not scheduled within 12 quarters',
      v.notScheduled,
      v.notScheduled < 1 ? 'OK' : 'Capacity too low – review Inputs',
    ],
    [
      'Share of 600s hours dated in the first week (overdue work)',
      v.firstWeekShare,
      v.firstWeekShare <= 0.1 ? 'OK' : 'Info – ask the scheduler to re-date overdue work in P6',
    ],
    [
      'History weeks dated after the P6 data date',
      v.historyWeeksAfterDataDate,
      v.historyWeeksAfterDataDate === 0
        ? 'OK'
        : 'Info – confirm the period calendar with the P6 administrator',
    ],
    [
      '600s history rows with negative hours (P6 corrections)',
      v.negativeHistoryRows,
      v.negativeHistoryRows === 0 ? 'OK' : 'Info – corrections are netted into the weekly totals',
    ],
    [
      '600s history hours (last 26 weeks) on hulls not counted',
      v.uncountedRecentHours,
      v.uncountedRecentHours < 1
        ? 'OK'
        : 'Info – copies/snapshots are expected here; add any real hull on Inputs',
    ],
  ];
  return rows.map(([check, value, status], i) => ({
    id: i + 1,
    check,
    value,
    status,
    level: checkLevel(status),
  }));
}

/** Results!B6: "OK", "OK – n item(s) for information below" or "n check(s) need attention – see Data checks below". */
export function dataChecksSummary(checks: readonly RebalanceDataCheck[]): string {
  const nOk = checks.filter((c) => c.level === 'ok').length;
  const nInfo = checks.filter((c) => c.level === 'info').length;
  if (nOk + nInfo === checks.length)
    return nInfo > 0 ? `OK – ${nInfo} item(s) for information below` : 'OK';
  return `${checks.length - nOk - nInfo} check(s) need attention – see Data checks below`;
}
