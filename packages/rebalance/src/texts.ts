/**
 * Sentence templates reproduced verbatim from the workbook (Trades L, Bottlenecks F/G, Teams to watch F/G).
 * Number formats follow Excel TEXT(): "#,##0" and "0%" and "0.0", rounded half away from zero.
 */
import { roundHalfAway, roundUp, textInt, textOneDp, textPct } from './excel';

/** Trades column L (D ≥ 0.5 assumed). */
export function tradeResultText(capacityUsed: number, unfinished: boolean, lag: number): string {
  if (capacityUsed <= 0) return 'No capacity history';
  if (unfinished) return 'Cannot finish within 12 quarters';
  if (lag >= 1) return `Runs ${lag} quarter${lag > 1 ? 's' : ''} behind P6`;
  return 'OK';
}

/** Values the evidence / action sentences use. */
export interface TradeTextInputs {
  cause: string;
  /** M */ rateNeeded: number;
  /** G */ capacityUsed: number;
  /** N */ neededOverCapacity: number | null;
  /** O */ peakQuarterOverCapacity: number | null;
  /** P */ firstWeekHours: number;
  /** J */ lag: number;
  /** K */ peakBacklog: number;
  /** Q */ completedVsBudget: number | null;
  /** R */ inProgressVsBudget: number | null;
  /** S */ crewVsProven: number | null;
  /** T */ shareOtherHulls: number | null;
  /** V */ shareNoFloat: number | null;
  /** U */ averageFloatWeeks: number | null;
  /** E */ recent: number;
  /** H */ p6Finish: string;
  /** I */ finishAtCapacity: string;
}

/** N() of a possibly blank cell. */
const N = (v: number | null): number => (v === null ? 0 : v);

/** Bottlenecks column F ("Evidence"). */
export function evidenceText(t: TradeTextInputs): string {
  if (t.cause === 'No capacity history') {
    return 'No hours were booked by this trade on counted hulls in the last two years, so its capacity cannot be measured.';
  }
  const s =
    `Needs ${textInt(t.rateNeeded)} hrs/week to hold its P6 finish; proven capacity is ${textInt(t.capacityUsed)} ` +
    `(${textPct(N(t.neededOverCapacity))} of capacity). The peak quarter asks for ${textOneDp(N(t.peakQuarterOverCapacity))} times capacity. ` +
    `${textInt(t.firstWeekHours)} hrs are dated in the first week. Work runs up to ${t.lag} quarter(s) behind P6; ` +
    `peak backlog ${textInt(t.peakBacklog)} hrs.\nAlso: `;
  return s + (alsoContributing(t) || 'no other factors identified.');
}

/** The "Also:" fragments (each ends with a space); "" when none applies. */
export function alsoContributing(
  t: Pick<
    TradeTextInputs,
    'completedVsBudget' | 'inProgressVsBudget' | 'crewVsProven' | 'shareOtherHulls' | 'shareNoFloat'
  >,
): string {
  let also = '';
  if (N(t.completedVsBudget) >= 0.15)
    also += `Completed work ran ${textPct(N(t.completedVsBudget))} over budget. `;
  if (N(t.inProgressVsBudget) >= 0.15)
    also += `In-progress work is running ${textPct(N(t.inProgressVsBudget))} over budget. `;
  if (t.crewVsProven !== null && t.crewVsProven < 0.6)
    also += `The crew is at ${textPct(t.crewVsProven)} of its proven rate. `;
  if (N(t.shareOtherHulls) >= 0.3)
    also += `${textPct(N(t.shareOtherHulls))} of its recent hours went to other hulls. `;
  if (N(t.shareNoFloat) >= 0.3)
    also += `${textPct(N(t.shareNoFloat))} of its hours have no float. `;
  return also;
}

/** Bottlenecks column G ("What to do"). */
export function actionText(t: TradeTextInputs, stdHours: number): string {
  switch (t.cause) {
    case 'Not enough capacity': {
      const d = t.rateNeeded - t.capacityUsed;
      return (
        `Add about ${roundUp(d / stdHours)} people (${textInt(d)} hrs/week) until ${t.p6Finish} to hold P6, or plan ` +
        `for this trade to finish in ${t.finishAtCapacity}. It is booking ${textInt(t.recent)} hrs/week today.`
      );
    }
    case 'Overdue work dated on the data date': {
      const wk = roundHalfAway(t.firstWeekHours / t.capacityUsed);
      return (
        `Ask the scheduler to re-status and re-date the ${textInt(t.firstWeekHours)} hrs dated in the first week (about ` +
        `${Math.max(1, wk)}${wk <= 1 ? ' week' : ' weeks'} of this trade's capacity). The rest of its plan fits within capacity.`
      );
    }
    case 'Peak overload (timing)':
      return (
        `Total hours fit within capacity. Level the peak: about ${textInt(t.peakBacklog)} hrs move later by up to ` +
        `${t.lag} quarter(s). Average float is ${textInt(N(t.averageFloatWeeks))} weeks.`
      );
    default:
      return 'Enter a manual capacity for this trade, or confirm its hours are booked under another Team code.';
  }
}

/** Teams-to-watch values for the reading. */
export interface TeamTextInputs {
  team: string;
  /** C */ remaining: number;
  /** D */ firstWeek: number;
  /** E */ rateNeeded: number | null;
  recent: number;
  best: number;
}

/** Teams to watch column F ("Reading"), first rule that holds. */
export function teamReading(t: TeamTextInputs, stdHours: number): string {
  if (t.team === '') return '';
  if (t.remaining < 0.5) return 'No remaining hours.';
  if (t.best <= 0) return 'No capacity history for this team.';
  const overdue = `Overdue work: ${textInt(t.firstWeek)} hrs (${textPct(t.firstWeek / t.remaining)} of its hours) are dated in the first week – re-status and re-date in P6.`;
  const e = t.rateNeeded ?? 0;
  if (t.firstWeek >= 0.5 * t.remaining) return overdue;
  if (e > t.best) {
    return `Not enough capacity: needs ${textInt(e)} hrs/week on average against ${textInt(t.best)} proven – about ${roundUp((e - t.best) / stdHours)} more people.`;
  }
  if (t.firstWeek >= 0.25 * t.remaining) return overdue;
  if (e > t.recent)
    return `Crew must grow: booking ${textInt(t.recent)} hrs/week now, needs ${textInt(e)} on average.`;
  return 'Keeping pace at its current rate.';
}

/** Teams to watch column G ("Measured"). */
export function teamMeasured(
  recent: number,
  best: number,
  completedBudget: number,
  completedActual: number,
): string {
  let s = `Recent ${textInt(recent)} hrs/week; proven ${textInt(best)} hrs/week. `;
  if (completedBudget === 0) return s + 'No completed work yet.';
  const ratio = completedActual / completedBudget - 1;
  if (Math.abs(ratio) < 0.005) s += 'Completed work came in on budget (';
  else
    s += `Completed work ran ${textPct(Math.abs(ratio))}${completedActual >= completedBudget ? ' over' : ' under'} budget (`;
  return s + `${textInt(completedBudget)} budget hrs).`;
}
