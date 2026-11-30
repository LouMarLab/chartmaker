import { describe, expect, it } from 'vitest';
import {
  type TradeTextInputs,
  actionText,
  alsoContributing,
  evidenceText,
  teamMeasured,
  teamReading,
  tradeResultText,
} from './texts';

// Paint (family 67) values from the workbook golden file.
const paint: TradeTextInputs = {
  cause: 'Not enough capacity',
  rateNeeded: 7531.153332366066,
  capacityUsed: 6884.096153846154,
  neededOverCapacity: 1.0939930539,
  peakQuarterOverCapacity: 2.356968573953169,
  firstWeekHours: 13068.97,
  lag: 2,
  peakBacklog: 156197.3139,
  completedVsBudget: 0.059,
  inProgressVsBudget: 0.0066,
  crewVsProven: 0.39474792791635127,
  shareOtherHulls: 0.3071,
  shareNoFloat: 0.0064,
  averageFloatWeeks: 35.05,
  recent: 2717.48,
  p6Finish: 'Q4 2027',
  finishAtCapacity: 'Q1 2028',
};

describe('trade result (Trades L)', () => {
  it('covers every outcome', () => {
    expect(tradeResultText(0, false, 0)).toBe('No capacity history');
    expect(tradeResultText(10, true, 3)).toBe('Cannot finish within 12 quarters');
    expect(tradeResultText(10, false, 1)).toBe('Runs 1 quarter behind P6');
    expect(tradeResultText(10, false, 2)).toBe('Runs 2 quarters behind P6');
    expect(tradeResultText(10, false, 0)).toBe('OK');
  });
});

describe('evidence (Bottlenecks F)', () => {
  it('reproduces the Paint sentence verbatim', () => {
    expect(evidenceText(paint)).toBe(
      'Needs 7,531 hrs/week to hold its P6 finish; proven capacity is 6,884 (109% of capacity). The peak quarter asks ' +
        'for 2.4 times capacity. 13,069 hrs are dated in the first week. Work runs up to 2 quarter(s) behind P6; peak ' +
        'backlog 156,197 hrs.\nAlso: The crew is at 39% of its proven rate. 31% of its recent hours went to other hulls. ',
    );
  });

  it('lists every contributing factor in order, or none', () => {
    expect(
      alsoContributing({
        completedVsBudget: 0.2,
        inProgressVsBudget: 0.15,
        crewVsProven: 0.5,
        shareOtherHulls: 0.3,
        shareNoFloat: 0.31,
      }),
    ).toBe(
      'Completed work ran 20% over budget. In-progress work is running 15% over budget. The crew is at 50% of its ' +
        'proven rate. 30% of its recent hours went to other hulls. 31% of its hours have no float. ',
    );
    const none = {
      ...paint,
      crewVsProven: null,
      shareOtherHulls: null,
      completedVsBudget: null,
      inProgressVsBudget: null,
    };
    expect(evidenceText(none).endsWith('\nAlso: no other factors identified.')).toBe(true);
  });

  it('has a fallback for no capacity history', () => {
    expect(evidenceText({ ...paint, cause: 'No capacity history' })).toBe(
      'No hours were booked by this trade on counted hulls in the last two years, so its capacity cannot be measured.',
    );
  });
});

describe('what to do (Bottlenecks G)', () => {
  it('Not enough capacity: people (ROUNDUP) and the quarters', () => {
    expect(actionText(paint, 40)).toBe(
      'Add about 17 people (647 hrs/week) until Q4 2027 to hold P6, or plan for this trade to finish in Q1 2028. ' +
        'It is booking 2,717 hrs/week today.',
    );
  });

  it('Overdue work: weeks of capacity with a minimum of 1 and singular "week"', () => {
    const o = {
      ...paint,
      cause: 'Overdue work dated on the data date',
      firstWeekHours: 66850.11,
      capacityUsed: 10147.58,
    };
    expect(actionText(o, 40)).toBe(
      "Ask the scheduler to re-status and re-date the 66,850 hrs dated in the first week (about 7 weeks of this trade's " +
        'capacity). The rest of its plan fits within capacity.',
    );
    expect(actionText({ ...o, firstWeekHours: 100 }, 40)).toContain('(about 1 week of');
    expect(actionText({ ...o, firstWeekHours: 15000 }, 40)).toContain('(about 1 week of'); // ROUND(1.48) = 1
  });

  it('Peak overload and the fallback', () => {
    expect(
      actionText(
        {
          ...paint,
          cause: 'Peak overload (timing)',
          peakBacklog: 44131.6992,
          lag: 1,
          averageFloatWeeks: 22.74,
        },
        40,
      ),
    ).toBe(
      'Total hours fit within capacity. Level the peak: about 44,132 hrs move later by up to 1 quarter(s). Average float is 23 weeks.',
    );
    expect(actionText({ ...paint, cause: 'No capacity history' }, 40)).toBe(
      'Enter a manual capacity for this trade, or confirm its hours are booked under another Team code.',
    );
  });
});

describe('teams to watch', () => {
  const t = { team: '671', remaining: 1000, firstWeek: 0, rateNeeded: 100, recent: 50, best: 200 };

  it('applies the 8 rules in order', () => {
    expect(teamReading({ ...t, team: '' }, 40)).toBe('');
    expect(teamReading({ ...t, remaining: 0.4 }, 40)).toBe('No remaining hours.');
    expect(teamReading({ ...t, best: 0 }, 40)).toBe('No capacity history for this team.');
    expect(teamReading({ ...t, firstWeek: 500, rateNeeded: 900 }, 40)).toBe(
      'Overdue work: 500 hrs (50% of its hours) are dated in the first week – re-status and re-date in P6.',
    );
    expect(teamReading({ ...t, rateNeeded: 5303.23, best: 3169.44 }, 40)).toBe(
      'Not enough capacity: needs 5,303 hrs/week on average against 3,169 proven – about 54 more people.',
    );
    expect(teamReading({ ...t, firstWeek: 250 }, 40)).toBe(
      'Overdue work: 250 hrs (25% of its hours) are dated in the first week – re-status and re-date in P6.',
    );
    expect(teamReading({ ...t, rateNeeded: 1880.24, recent: 1597.78, best: 2483.69 }, 40)).toBe(
      'Crew must grow: booking 1,598 hrs/week now, needs 1,880 on average.',
    );
    expect(teamReading({ ...t, rateNeeded: 40 }, 40)).toBe('Keeping pace at its current rate.');
  });

  it('measured text: on, over, under budget, none', () => {
    expect(teamMeasured(693.6, 3169.4, 0, 0)).toBe(
      'Recent 694 hrs/week; proven 3,169 hrs/week. No completed work yet.',
    );
    expect(teamMeasured(1, 2, 1000, 1004)).toBe(
      'Recent 1 hrs/week; proven 2 hrs/week. Completed work came in on budget (1,000 budget hrs).',
    );
    expect(teamMeasured(1, 2, 122228, 135673)).toBe(
      'Recent 1 hrs/week; proven 2 hrs/week. Completed work ran 11% over budget (122,228 budget hrs).',
    );
    expect(teamMeasured(1, 2, 1000, 800)).toBe(
      'Recent 1 hrs/week; proven 2 hrs/week. Completed work ran 20% under budget (1,000 budget hrs).',
    );
  });
});
