/**
 * Mapping from the canonical P6 tables to the rebalance model's input rows ({@link RebalanceData}):
 * dates stay Excel serials with their time fraction, blanks are `null`, teams are strings.
 *
 * @packageDocumentation
 */
import type {
  FactAssignment,
  FactHistory,
  RebalanceAssignmentRow,
  RebalanceData,
  RebalanceHistoryRow,
} from '@chartmaker/contracts';

const num = (v: number | null | undefined): number | null =>
  typeof v === 'number' && Number.isFinite(v) ? v : null;

/**
 * Builds {@link RebalanceData} from canonical rows. `teamNumeric[i]` = 1 when assignment `i`'s Team cell
 * was stored as a number in the workbook (rebalancing data check 3); omitted = text.
 */
export function toRebalanceRows(
  assignments: readonly FactAssignment[],
  history: readonly FactHistory[],
  teamNumeric?: Uint8Array,
): RebalanceData {
  const a: RebalanceAssignmentRow[] = assignments.map((r, i) => {
    const row: RebalanceAssignmentRow = {
      project: r.project,
      status: r.status,
      team: r.team,
      budgetHrs: num(r.budgetHrs),
      actualHrs: num(r.actualHrs),
      remainingHrs: num(r.remainingHrs),
      remainingStart: num(r.remainingStart),
      remainingFinish: num(r.remainingFinish),
      totalFloatHrs: num(r.totalFloatHrs),
      dataDate: num(r.dataDate),
    };
    if (teamNumeric && teamNumeric[i] === 1) row.teamStoredAsText = false;
    return row;
  });
  const h: RebalanceHistoryRow[] = history.map((r) => ({
    project: r.project,
    periodStart: r.periodStart,
    team: r.team,
    actualHrs: num(r.actualHrs),
  }));
  return { assignments: a, history: h };
}
