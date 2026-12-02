import { describe, expect, it } from 'vitest';
import type { Insight } from '@chartmaker/contracts';
import {
  BOTTLENECK_CAUSES,
  causeNextStep,
  INSIGHT_TEMPLATES,
  rankInsights,
  runAllChecks,
  topFindings,
} from '../src';
import { asgBundle, histBundle, pvaBundle, type AsgIn, type HistIn } from './adapter';
import { rep, wsRows, type Slot } from './helpers';

const PS = 46342;

/** 618 shaped like the real workstream: spike 64.3 %, YTD 1.64, W40–43 ratio 0.42. */
function slots618(): Slot[] {
  const s: Slot[] = rep(43, [0, 0]);
  s[0] = [544, 899];
  s[13] = [1055, 0];
  s[39] = [42, 101];
  return s;
}

describe('insight templates', () => {
  it('cover every rule of CHECKS.md §7', () => {
    expect(INSIGHT_TEMPLATES.map((t) => t.ruleId)).toEqual([
      'INS-SPIKE-MASK',
      'INS-ZERO-PLANNED',
      'INS-RATING',
      'INS-RECENT-DROP',
      'INS-STREAK',
      'INS-NEGATIVE',
      'INS-HEADER-TRAP',
      'INS-GROWTH',
      'INS-OVERDUE',
      'INS-NO-FLOAT',
      'INS-RATE-NEEDED',
      'INS-COUNTED-DUP',
      'INS-COPY-HOURS',
      'INS-BOTTLENECK',
      'INS-WATCH',
    ]);
    expect(Object.keys(BOTTLENECK_CAUSES)).toHaveLength(7);
    expect(causeNextStep('No float')).toBe(
      "Confirm: List the trade's zero-float activities in P6 and confirm the logic driving them. Fix: Protect these activities first when capacity is short. Prevent: Review float trends by trade at each update.",
    );
    expect(causeNextStep('unknown')).toBe('');
  });

  it('renders the spec §8.1 example for 618 from the data (64 %, not 65 %)', () => {
    const b = pvaBundle(
      wsRows(
        '610',
        '618',
        { S040: slots618() },
        { title: '618 - E/R & Machinery Final Outfitting' },
      ),
    );
    const s = runAllChecks([b]);
    const i = s.insights.find((x) => x.ruleId === 'INS-SPIKE-MASK')!;
    expect(i.text).toBe(
      '618 E/R & Machinery Final Outfitting: 64% of its Planned hours were posted in W14 and W36, so its YTD ratio of 1.64 overstates recent performance (W40–43 ratio 0.42).',
    );
    expect(i).toMatchObject({
      severity: 'review',
      impactHours: 1055,
      title: '618 E/R & Machinery Final Outfitting – batch postings',
      sourceCheckIds: ['PVA-04', 'PVA-12'],
    });
    expect(i.numbers).toMatchObject({
      spikeShare: 1055 / 1641,
      ytdRatio: 1641 / 1000,
      recentRatio: 42 / 101,
    });
    // Specific to the team and its numbers (QA CM-24), not the same sentence on every card.
    expect(i.nextStep).toBe(
      'Ask the PSR owner whether the 64% of 618’s Planned hours posted in W14 and W36 are batch credits, and judge 618 on its W40–43 ratio (0.42), not the YTD 1.64.',
    );
    expect(i.showMe?.chartPresetId).toBe('pva.spikeWeeks');
    expect(s.insights.find((x) => x.ruleId === 'INS-RECENT-DROP')!.text).toBe(
      '618 E/R & Machinery Final Outfitting: YTD Planned/Worked is 1.64 but only 0.42 in W40–43; batch postings may mask a recent shortfall of 59 h.',
    );
    expect(s.insights.find((x) => x.ruleId === 'INS-RATING')!.text).toMatch(
      /^618 E\/R & Machinery Final Outfitting is rated Insufficient because it has only 3 active/,
    );
  });

  it('PvA rules: zero-Planned, High review rating, streak, negatives, header trap', () => {
    const rows = [
      ...wsRows(
        '680',
        '681',
        { S036: [...rep(10, [10, 10]), ...rep(6, [0, 30])] },
        { title: '681 - Deck T&C' },
      ),
      ...wsRows(
        '660',
        '667',
        { S040: [[-1, 1], [-2, 2], [-3, -3], ...rep(10, [5, 5])] },
        { title: '667 - Section & GB Outfitting' },
      ),
      ...wsRows(
        '610',
        '612',
        { S040: [...rep(10, [5, 5]), [5, 5], [5, 5]] },
        { reportOf: (p) => (p >= 11 ? p + 1 : p) },
      ),
    ];
    const psr = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13].map((r) => ({
      report: r,
      ship: 'S040',
      code: '612',
      periodProgress: 5,
      periodActual: 5,
    }));
    const s = runAllChecks([pvaBundle(rows, { psr })]);
    const by = (id: string): Insight[] => s.insights.filter((x) => x.ruleId === id);
    expect(by('INS-ZERO-PLANNED')[0]!.text).toBe(
      '681 Deck T&C: 64% of its worked hours (180 h) were booked in weeks with no Planned hours, so its Planned/Worked ratio is not a productivity measure.',
    );
    expect(by('INS-RATING').map((x) => [x.entityLabel, x.severity])).toContainEqual([
      '681 Deck T&C',
      'high',
    ]);
    expect(by('INS-STREAK')[0]!.text).toBe(
      'Sheet 680: Actual has exceeded Planned for 6 weeks in a row (180 h over).',
    );
    expect(by('INS-NEGATIVE')[0]!.text).toBe(
      '667 Section & GB Outfitting has 3 negative Planned/Actual entries (9 h); validate the reversals/corrections – not automatically an error.',
    );
    expect(by('INS-HEADER-TRAP')[0]!.text).toBe(
      'Sheet 610: week headers skip 11; values were mapped by label, so report weeks 11 are missing from this sheet.',
    );
  });

  it('P6 and history rules with Bottlenecks next steps', () => {
    const asg: AsgIn[] = [
      {
        team: '618',
        budgetHrs: 10000,
        actualHrs: 9000,
        remainingHrs: 3000,
        remainingStart: PS,
        remainingFinish: PS + 2,
        totalFloatHrs: -8,
      },
      {
        team: '618',
        budgetHrs: 100,
        remainingHrs: 100,
        remainingStart: PS + 10,
        remainingFinish: PS + 70,
        totalFloatHrs: 50,
      },
    ];
    const hist: HistIn[] = [];
    for (let i = 0; i < 30; i++)
      hist.push({ project: 'S.040', team: '618', periodStart: PS - 7 * i, actualHrs: 10 });
    for (let i = 0; i < 30; i++)
      hist.push({ project: 'T.120', team: '618', periodStart: PS - 7 * i, actualHrs: 10 });
    hist.push({ project: 'S.040aa-1', team: '618', periodStart: PS - 7, actualHrs: 77 });
    const s = runAllChecks([asgBundle(asg), histBundle(hist)]);
    const by = (id: string): Insight | undefined => s.insights.find((x) => x.ruleId === id);
    expect(by('INS-GROWTH')!.text).toBe(
      'Family 61: completed and in-progress work is 20% over budget (12,100 h EAC vs 10,100 h budget), so remaining hours are probably understated.',
    );
    expect(by('INS-GROWTH')!.nextStep).toBe(
      'Re-estimate the remaining work of Family 61 – its EAC 12,100 h is 20% above the 10,100 h budget – or raise its margin on Inputs.',
    );
    // The shared Bottlenecks guidance is named by cause (shown once on the page), not repeated in every next step.
    expect(by('INS-GROWTH')!.cause).toBe('Hours growing beyond budget');
    expect(causeNextStep(by('INS-GROWTH')!.cause!)).toMatch(/^Confirm: Compare budget and actual hours/);
    expect(by('INS-RATE-NEEDED')!.nextStep).toBe(
      'Team 618: find about 290 more hrs/week (310 needed, 20 booked) to finish by 2027-01-25, or plan a later finish and re-date its successors.',
    );
    expect(by('INS-RATE-NEEDED')!.cause).toBe('Not enough capacity');
    const steps = s.insights.map((x) => x.nextStep);
    expect(new Set(steps).size).toBe(steps.length);
    expect(by('INS-OVERDUE')!.text).toBe(
      'Team 618: 97% of its remaining hours (3,000 h) are dated in the first week after the data date – overdue work stacked on the data date.',
    );
    expect(by('INS-NO-FLOAT')!.text).toBe('Team 618: 97% of its remaining hours have no float.');
    expect(by('INS-RATE-NEEDED')!.text).toBe(
      'Team 618 needs 310 hrs/week to finish by 2027-01-25 but has booked 20 hrs/week over the last 26 weeks (15.5×).',
    );
    expect(by('INS-COUNTED-DUP')!.text).toBe(
      "T.120 duplicates 100% of S.040's history and both are counted in capacity, inflating the Best 13-week capacity from 10 to 20 hrs/week.",
    );
    expect(by('INS-COPY-HOURS')!.text).toBe(
      '77 h of 600s history in the last 26 weeks sit on copies/snapshots (S.040aa-1); they are not counted in capacity.',
    );
  });

  it('rebalancing bottleneck and teams-to-watch readings', () => {
    const asg: AsgIn[] = [
      {
        project: 'S.040',
        team: '671',
        remainingHrs: 200000,
        remainingStart: PS + 10,
        remainingFinish: PS + 100,
        budgetHrs: 200000,
      },
      {
        project: 'S.041',
        team: '651',
        remainingHrs: 500,
        remainingStart: PS,
        remainingFinish: PS + 3,
        budgetHrs: 500,
      },
    ];
    const hist: HistIn[] = [];
    for (let i = 1; i <= 60; i++)
      for (const team of ['671', '651'])
        hist.push({ project: 'S.040', team, periodStart: PS - 7 * i, actualHrs: 2500 });
    const s = runAllChecks([asgBundle(asg, 'p6', 'rb.xlsx'), histBundle(hist, 'ph', 'rb.xlsx')]);
    const bott = s.insights.filter((x) => x.ruleId === 'INS-BOTTLENECK');
    expect(bott.length).toBeGreaterThan(0);
    expect(bott[0]!.text.startsWith(`${bott[0]!.entityLabel}: `)).toBe(true);
    const watch = s.insights.filter((x) => x.ruleId === 'INS-WATCH');
    expect(watch.map((w) => w.text)).toContainEqual(
      expect.stringMatching(/^Team 651: Overdue work: /),
    );
    expect(watch.every((w) => w.nextStep.length > 0)).toBe(true);
    // These rules read the rebalancing model's tables, not RB-08 ("hours not scheduled", 0 on the sample): QA CM-24.
    for (const x of [...bott, ...watch]) {
      expect(x.sourceCheckIds).toEqual([]);
      expect(x.derivedFrom).toMatch(/^the rebalancing model’s (Bottlenecks|Teams to watch) table/);
    }
    expect(bott[0]!.nextStep.length).toBeGreaterThan(0);
    expect(bott[0]!.text).not.toContain(bott[0]!.nextStep);
  });

  it('ranks by severity, then impact hours, then id; topFindings takes the first n', () => {
    const mk = (id: string, severity: Insight['severity'], impactHours: number): Insight => ({
      id,
      ruleId: id,
      severity,
      impactHours,
      title: id,
      text: id,
      numbers: {},
      thresholds: {},
      nextStep: '',
      sourceCheckIds: [],
    });
    const list = [
      mk('b', 'review', 10),
      mk('a', 'review', 10),
      mk('c', 'high', 1),
      mk('d', 'info', 99),
      mk('e', 'review', 50),
    ];
    expect(rankInsights(list).map((x) => x.id)).toEqual(['c', 'e', 'a', 'b', 'd']);
    expect(topFindings(list, 2).map((x) => x.id)).toEqual(['c', 'e']);
    expect(topFindings(list, -1)).toEqual([]);
    expect(topFindings(list)).toHaveLength(5);
  });

  it('Top findings follow the current filter', () => {
    const b = pvaBundle([
      ...wsRows(
        '610',
        '618',
        { S040: slots618() },
        { title: '618 - E/R & Machinery Final Outfitting' },
      ),
      ...wsRows(
        '680',
        '681',
        { S036: [...rep(10, [10, 10]), ...rep(3, [0, 30])] },
        { title: '681 - Deck T&C' },
      ),
    ]);
    const all = runAllChecks([b]);
    const only681 = runAllChecks([b], null, [
      { id: 'f', kind: 'values', field: 'team', mode: 'include', values: ['681'] },
    ]);
    expect(all.insights.some((i) => i.entityLabel?.startsWith('618'))).toBe(true);
    expect(only681.insights.length).toBeGreaterThan(0);
    expect(only681.insights.every((i) => !i.entityLabel?.startsWith('618'))).toBe(true);
  });
});
