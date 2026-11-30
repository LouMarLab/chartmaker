import { describe, expect, it } from 'vitest';
import type { DatasetBundle } from '@chartmaker/contracts';
import { pvaBundle } from './adapter';
import { keys, rep, run, wsRows, type Slot } from './helpers';
import { weeksSameSign, rollingRatios } from '../src/pva/ratio';
import { sheetStreak } from '../src/pva/review-checks';
import { buildPvaModel } from '../src';

const one = (slots: readonly Slot[], team = '612', sheet = '610', title?: string): DatasetBundle =>
  pvaBundle(wsRows(sheet, team, { S040: slots }, title ? { title } : {}));

/** A workstream whose zero-Planned worked share is `share` of 100 worked hours. */
function zeroPlanned(share: number, team = '612'): DatasetBundle {
  return one([[0, 100 * share], [100, 100 * (1 - share)], ...rep(10, [1, 0])], team);
}

/** A workstream whose W14 Planned share is `share` of 100 Planned hours. */
function spike(share: number, team = '612'): DatasetBundle {
  const s: Slot[] = rep(14, [0, 1]);
  s[0] = [100 * (1 - share), 1];
  s[13] = [100 * share, 1];
  return one(s, team);
}

describe('empty scope → not-enough-data', () => {
  it.each([
    'PVA-01',
    'PVA-02',
    'PVA-03',
    'PVA-04',
    'PVA-05',
    'PVA-06',
    'PVA-07',
    'PVA-08',
    'PVA-09',
    'PVA-10',
    'PVA-11',
    'PVA-12',
    'PVA-13',
    'PVA-22',
    'PVA-23',
  ])('%s', (id) => {
    const r = run(id, []);
    expect(r.status).toBe('not-enough-data');
    expect(r.summary).toMatch(/^Not enough data: /);
    expect(r.findings).toEqual([]);
  });
});

describe('PVA-01 ratio bands', () => {
  const ratio = (planned: number): DatasetBundle => one([[planned, 100]]);
  it('bands at the boundaries: 0.85 and 1.15 are On plan, just outside is Under/Over', () => {
    expect(run('PVA-01', [ratio(84.99)]).counts.Under).toBe(1);
    expect(run('PVA-01', [ratio(85)]).counts['On plan']).toBe(1);
    expect(run('PVA-01', [ratio(115)]).counts['On plan']).toBe(1);
    expect(run('PVA-01', [ratio(115.01)]).counts.Over).toBe(1);
  });
  it('reports n/a when Worked = 0 and excludes fixed-price contracts', () => {
    const r = run('PVA-01', [
      pvaBundle([
        ...wsRows('610', '612', { S040: [[10, 0]] }),
        ...wsRows('700', '711', { S040: [[50, null]] }),
      ]),
    ]);
    expect(r.counts['n/a']).toBe(1);
    expect(r.value).toBeNull();
    expect(r.summary).toContain('n/a');
  });
  it('produces info findings for Under/Over workstreams, sheets and hulls with the rolling ratio', () => {
    const r = run('PVA-01', [ratio(150)], { rollingWeeks: 1 });
    expect(r.severity).toBe('info');
    expect(keys(r)).toEqual(['610:612', 'sheet:610', 'hull:S040']);
    expect(r.findings[0]!.message).toContain('over 1.15 (Over)');
    expect(r.findings[0]!.values.rollingRatio).toBe(1.5);
    expect(r.counts.weeksOver).toBe(1);
    expect(r.value).toBe(1.5);
  });
  it('uses PSR-derived weekly rows when a dataset has no team sheets', () => {
    const b = pvaBundle([
      {
        sheet: 'x',
        team: '612',
        hull: 'S040',
        position: 1,
        planned: 50,
        actual: 100,
        source: 'psr-raw',
      },
    ]);
    const r = run('PVA-01', [b]);
    expect(r.counts.Under).toBe(1);
    expect(keys(r)).toEqual(['team:612', 'hull:S040']);
  });
  it('returns not-enough-data when the scope has rows but no hours at all', () => {
    expect(run('PVA-01', [one([null, null])]).status).toBe('not-enough-data');
  });
});

describe('PVA-02 gap and sign', () => {
  it('weeksSameSign counts weeks since the cumulative sign last changed', () => {
    expect(weeksSameSign([1, 2, -1, -3, -4])).toEqual({ weeks: 3, sign: -1 });
    expect(weeksSameSign([0, 0])).toEqual({ weeks: 0, sign: 0 });
    expect(weeksSameSign([0, 2, 0, 3])).toEqual({ weeks: 3, sign: 1 });
  });
  it('reports when the sign held at least minWeeksSameSign weeks (8 → yes, 7 → no)', () => {
    const r8 = run('PVA-02', [one(rep(8, [1, 2]))]);
    expect(keys(r8)).toEqual(['all', 'sheet:610', '610:612']);
    expect(r8.value).toBe(8);
    expect(r8.findings[0]!.message).toContain(
      'positive (worked more than credited) for 8 report week(s)',
    );
    expect(run('PVA-02', [one(rep(7, [1, 2]))]).findings).toEqual([]);
    expect(
      run('PVA-02', [one(rep(3, [2, 1]))], { minWeeksSameSign: 3 }).findings[0]!.message,
    ).toContain('negative');
  });
});

describe('PVA-03 worked hours at zero Planned', () => {
  it('boundaries: 5 % none, just above → review, 20 % review, just above → high', () => {
    expect(run('PVA-03', [zeroPlanned(0.05)]).findings).toEqual([]);
    expect(run('PVA-03', [zeroPlanned(0.0501)]).severity).toBe('review');
    expect(run('PVA-03', [zeroPlanned(0.2)]).severity).toBe('review');
    const r = run('PVA-03', [zeroPlanned(0.2001)]);
    expect(r.severity).toBe('high');
    expect(r.counts).toMatchObject({ workstreamsAboveHigh: 1, workstreamsAboveReview: 1 });
    expect(keys(r)).toEqual(['610:612', 'sheet:610', 'hull:S040']);
    expect(r.findings[0]!.message).toContain('20.01% of its worked hours');
  });
  it('blank Planned is not zero', () => {
    expect(
      run('PVA-03', [
        one([
          [null, 50],
          [10, 50],
        ]),
      ]).value,
    ).toBe(0);
  });
});

describe('PVA-04 spike concentration', () => {
  it('boundaries: 25 % none, just above review, 50 % review, just above high', () => {
    expect(
      run('PVA-04', [spike(0.25)]).findings.filter((f) => f.entity.kind === 'workstream'),
    ).toEqual([]);
    expect(run('PVA-04', [spike(0.2501)]).findings[0]!.severity).toBe('review');
    expect(run('PVA-04', [spike(0.5)]).findings[0]!.severity).toBe('review');
    const r = run('PVA-04', [spike(0.5001)]);
    expect(r.findings[0]!.severity).toBe('high');
    expect(r.summary).toBe('W14 and W36 account for 50.0% of Planned hours (50 of 100 h).');
  });
  it('auto-detects weeks above 5× the median nonzero week or above 20 % of the total', () => {
    const s: Slot[] = rep(10, [10, 10]);
    s[4] = [60, 10];
    const r = run('PVA-04', [one(s)]);
    const weeks = r.findings.filter((f) => f.entity.kind === 'week');
    expect(weeks.map((f) => f.entity.key)).toEqual(['week:5']);
    expect(weeks[0]!.severity).toBe('info');
    expect(r.counts.autoSpikeWeeks).toBe(1);
    expect(
      run('PVA-04', [one(s)], { weekShare: 0.5, medianMultiple: 6 }).counts.autoSpikeWeeks,
    ).toBe(0);
  });
  it('honours an edited spike-week list', () => {
    expect(run('PVA-04', [spike(0.6)], { spikeWeeks: ['W1'] }).value).toBeCloseTo(0.4);
  });
});

describe('PVA-05 timing sensitivity', () => {
  it('renders the workbook sentence', () => {
    const s: Slot[] = rep(14, [10, 10]);
    s[13] = [80, 10];
    const r = run('PVA-05', [one(s)]);
    expect(r.value).toBeCloseTo(1);
    expect(r.summary).toBe(
      'W14+W36 account for 38.1% of Planned hours. Excluding those weeks, Planned/worked is 100.0% (timing sensitivity only, not adjusted performance).',
    );
    expect(keys(r)).toEqual(['all', 'sheet:610']);
  });
  it('n/a when all worked hours are in the spike weeks', () => {
    const s: Slot[] = rep(14, null);
    s[13] = [5, 5];
    expect(run('PVA-05', [one(s)]).summary).toContain('Planned/worked is n/a');
  });
});

describe('PVA-06 negative pairs register', () => {
  it('lists every negative pair with its class and cells', () => {
    const r = run('PVA-06', [
      one([
        [-1, -2],
        [-5, 3],
        [4, -1],
        [1, 1],
      ]),
    ]);
    expect(r.counts).toMatchObject({
      twoSided: 1,
      oneSided: 2,
      plannedOnly: 1,
      actualOnly: 1,
      'sheet:610': 3,
    });
    expect(r.findings.map((f) => f.values.classification)).toEqual([
      'two-sided reversal',
      'one-sided adjustment',
      'one-sided adjustment',
    ]);
    expect(r.findings[0]!.message).toContain(
      'Validate reversal / correction; not automatically an error.',
    );
    expect(r.findings[0]!.sourceRefs[0]!.range).toMatch(/^D\d+:D\d+$/);
  });
  it('no negatives → ok', () => {
    expect(run('PVA-06', [one([[1, 1]])]).status).toBe('ok');
  });
});

describe('PVA-07 / PVA-08 / PVA-09 slot audit', () => {
  it('one-sided blanks between reported slots are high; leading/trailing blanks are not', () => {
    const r = run('PVA-07', [one([null, [1, 1], [1, null], [1, 1], [null, null]])]);
    expect(r.severity).toBe('high');
    expect(r.counts).toMatchObject({ slots: 1, pairSlots: 52, nonblankSlots: 3 });
    expect(r.findings[0]!.message).toContain('S040 slot 3');
    expect(run('PVA-07', [one([null, [1, 1], [1, 1]])]).status).toBe('ok');
  });
  it('internal gaps are high', () => {
    const r = run('PVA-08', [one([[1, 1], null, [1, 1]])]);
    expect(r.counts.slots).toBe(1);
    expect(
      run('PVA-08', [
        one([
          [1, 1],
          [1, 1],
        ]),
      ]).value,
    ).toBe(0);
  });
  it('non-numeric entries are high; #N/A in total rows is an info count per sheet', () => {
    const b = one([
      ['#N/A', 1],
      [1, 'text'],
    ]);
    b.structure.pva = {
      blocks: [
        {
          sheet: '610',
          title: '612',
          workstream: '612',
          isAllTables: false,
          header: [],
          reportedRows: [
            {
              label: 'Total Planned',
              measure: 'planned',
              valuesByReport: { 3: null, 4: null },
              kindsByReport: { 3: 'na', 4: 'na' },
              sourceRef: { fileName: 'x', sheet: '610', range: 'D15:BA15' },
            },
          ],
          skipped: [],
          sourceRef: { fileName: 'x', sheet: '610', range: 'B6' },
        },
      ],
      reportCalendar: [],
      kpiCells: [],
    };
    const r = run('PVA-09', [b]);
    expect(r.counts).toMatchObject({ slotEntries: 2, naInTotals: 2 });
    expect(r.findings.map((f) => f.severity)).toEqual(['high', 'high', 'info']);
    expect(r.findings[0]!.message).toContain('Planned #N/A');
  });
});

describe('PVA-10 active pairs', () => {
  it('review when 0 < active < 10 (boundary 9 / 10), not when 0', () => {
    expect(run('PVA-10', [one(rep(9, [1, 1]))]).findings).toHaveLength(1);
    expect(run('PVA-10', [one(rep(10, [1, 1]))]).findings).toHaveLength(0);
    expect(run('PVA-10', [one(rep(3, [0, 0]))]).findings).toHaveLength(0);
    expect(run('PVA-10', [one(rep(3, [1, 1]))], { minActivePairs: 3 }).findings).toHaveLength(0);
  });
});

describe('PVA-11 data-confidence rating check', () => {
  it('severity per rating and counts', () => {
    const b = pvaBundle([
      ...wsRows('610', '612', { S040: rep(12, [10, 10]) }),
      ...wsRows('610', '613', { S040: [...rep(11, [10, 10]), [-1, 1]] }),
      ...wsRows('610', '614', { S040: [...rep(10, [10, 10]), [0, 100]] }),
      ...wsRows('610', '615', { S040: rep(3, [1, 1]) }),
      ...wsRows('610', '616', { S040: rep(3, [0, 0]) }),
      ...wsRows('690', '693', { S040: rep(12, [0, 5]) }),
    ]);
    const r = run('PVA-11', [b]);
    expect(r.counts).toMatchObject({
      Good: 1,
      Review: 1,
      'High review': 1,
      Insufficient: 1,
      'No evidence': 1,
      'Not comparable': 1,
      workstreams: 6,
    });
    expect(r.findings.map((f) => [f.entity.key, f.severity])).toEqual([
      ['610:613', 'review'],
      ['610:614', 'high'],
      ['610:615', 'review'],
      ['610:616', 'info'],
      ['690:693', 'info'],
    ]);
    expect(r.findings[1]!.message).toMatch(
      /^614 Team 614 \(sheet 610\) is rated High review because /,
    );
  });
  it('report-index slot mode is selectable', () => {
    const r = run('PVA-11', [one(rep(12, [1, 1]))], { slotMode: 'report-index' });
    expect(r.counts.Good).toBe(1);
  });
});

describe('PVA-12 recent window vs YTD', () => {
  // 43 positions: YTD ratio 1.5 driven by early credits, recent (40–43) 0.5.
  const slots: Slot[] = [...rep(39, [20, 10]), ...rep(4, [5, 10])];
  it('flags YTD ≥ 1 with recent < 0.9 in fixed-slot mode, with sheet roll-up', () => {
    const r = run('PVA-12', [one(slots)]);
    expect(keys(r)).toEqual(['610:612', 'sheet:610']);
    expect(r.value).toBeCloseTo(0.5);
    expect(r.findings[0]!.message).toContain('in W40–43');
    expect(r.findings[0]!.values.window).toBe('W40–43');
  });
  it('boundaries: recent exactly 0.9 is not flagged; YTD just below 1 is not flagged', () => {
    expect(run('PVA-12', [one([...rep(39, [20, 10]), ...rep(4, [9, 10])])]).findings).toEqual([]);
    expect(run('PVA-12', [one([...rep(39, [9.9, 10.2]), ...rep(4, [5, 10])])]).findings).toEqual(
      [],
    );
  });
  it('report-index and last-n-reported windows', () => {
    const shifted = pvaBundle(
      wsRows('610', '612', { S040: slots }, { reportOf: (p) => (p >= 42 ? p + 2 : p) }),
    );
    expect(run('PVA-12', [shifted], { recentMode: 'report-index' }).value).toBeCloseTo(
      (5 * 2) / 20,
    );
    const last = run('PVA-12', [shifted], { recentMode: 'last-n-reported', recentN: 2 });
    expect(last.summary).toContain('W44–45');
    expect(last.value).toBeCloseTo(0.5);
  });
  it('n/a recent when the window has no worked hours', () => {
    const r = run('PVA-12', [one(rep(10, [1, 1]))]);
    expect(r.value).toBeNull();
    expect(r.summary).toContain('n/a');
  });
});

describe('PVA-13 streak', () => {
  it('sheetStreak counts weeks with Actual > Planned, longest and current streak', () => {
    const m = buildPvaModel(one([[1, 2], [1, 2], [2, 1], [1, 2], ['#N/A', 3], null]), 'workbook');
    expect(sheetStreak(m.workstreams[0]!.rows)).toEqual({
      count: 4,
      weeks: 5,
      longest: 2,
      current: 2,
      currentHours: 4,
    });
  });
  it('review at a current streak of 6 weeks, info at 5', () => {
    expect(run('PVA-13', [one(rep(6, [1, 2]))]).severity).toBe('review');
    const r = run('PVA-13', [one(rep(5, [1, 2]))]);
    expect(r.severity).toBe('info');
    expect(r.findings[0]!.message).toBe(
      'Sheet 610: Actual exceeded Planned in 5 of 5 weeks; longest streak 5, current streak 5 week(s) (5 h over).',
    );
  });
  it('skips sheets without numeric Actual', () => {
    expect(run('PVA-13', [one([[1, null]])]).findings).toEqual([]);
  });
});

describe('PVA-22 robust outlier weeks / PVA-23 deteriorating trend', () => {
  it('flags |modified z| > 3.5; review when the week holds > 20 % of Planned', () => {
    const s: Slot[] = [
      ...rep(9, [9, 10]).map((x, i) => (i % 2 ? ([11, 10] as Slot) : x)),
      [400, 10],
    ];
    const r = run('PVA-22', [one(s)]);
    expect(r.findings).toHaveLength(1);
    expect(r.findings[0]!.severity).toBe('review');
    expect(r.findings[0]!.message).toContain('W10 Planned 400');
    expect(run('PVA-22', [one(s)], { minWeeks: 11 }).findings).toEqual([]);
    expect(run('PVA-22', [one(rep(10, [10, 10]))]).findings).toEqual([]);
  });
  it('info when the outlier week holds a small share', () => {
    const s: Slot[] = rep(30, [10, 10]).map((x, i) => (i % 2 ? [11, 10] : x)) as Slot[];
    s[29] = [10, 60];
    const r = run('PVA-22', [one(s)]);
    expect(r.findings[0]!.severity).toBe('info');
  });
  it('rollingRatios and a falling rolling ratio', () => {
    expect(
      rollingRatios(
        [
          { planned: 1, worked: 1 },
          { planned: 2, worked: 0 },
          { planned: 3, worked: 0 },
        ],
        2,
      ),
    ).toEqual([3, null]);
    const falling: Slot[] = [
      [10, 10],
      [10, 10],
      [9, 10],
      [8, 10],
      [7, 10],
      [6, 10],
    ];
    const r = run('PVA-23', [one(falling)], { window: 2, consecutive: 3 });
    expect(r.findings).toHaveLength(1);
    expect(r.findings[0]!.values.windows).toBe(4);
    expect(run('PVA-23', [one(falling)], { window: 2, consecutive: 5 }).findings).toEqual([]);
  });
});
