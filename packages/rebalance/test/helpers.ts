/** Tiny builders for hand-made test datasets. */
import {
  type RebalanceAssignmentRow,
  type RebalanceHistoryRow,
  type ScenarioInputs,
  defaultScenarioInputs,
} from '@chartmaker/contracts';
import { dateSerial } from '../src/excel';

/** Sun 15-Nov-2026 (the workbook's data date). */
export const DATA_DATE = dateSerial(2026, 11, 15);
/** Mon 16-Nov-2026. */
export const PLAN_START = DATA_DATE + 1;

export function row(p: Partial<RebalanceAssignmentRow> = {}): RebalanceAssignmentRow {
  return {
    project: 'S.040',
    status: 'Not Started',
    team: '671',
    budgetHrs: 100,
    actualHrs: 0,
    remainingHrs: 100,
    remainingStart: PLAN_START + 0.25,
    remainingFinish: PLAN_START + 30.6,
    totalFloatHrs: 80,
    dataDate: DATA_DATE,
    ...p,
  };
}

export function hist(p: Partial<RebalanceHistoryRow> = {}): RebalanceHistoryRow {
  return { project: 'S.040', periodStart: PLAN_START - 7, team: '671', actualHrs: 400, ...p };
}

/** `weeks` weekly history rows ending on `end` (Mondays), constant hours. */
export function weeklyHistory(
  weeks: number,
  hours: number,
  p: Partial<RebalanceHistoryRow> = {},
  end = PLAN_START - 7,
): RebalanceHistoryRow[] {
  return Array.from({ length: weeks }, (_, i) =>
    hist({ periodStart: end - 7 * i, actualHrs: hours, ...p }),
  );
}

/** Workbook defaults with optional overrides of whole sections. */
export function inputs(over: (i: ScenarioInputs) => void = () => {}): ScenarioInputs {
  const i = defaultScenarioInputs();
  over(i);
  return i;
}
