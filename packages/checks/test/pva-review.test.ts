import { describe, expect, it } from 'vitest';
import {
  auditRow,
  buildPvaModel,
  buildReview,
  DEFAULT_RATING_OPTIONS,
  metricsOf,
  negativePairs,
  rateWorkstream,
  ratingOptionsOf,
  type PvaMetrics,
} from '../src';
import { pvaBundle } from './adapter';
import { rep, wsRows, type Slot } from './helpers';

function m(p: Partial<PvaMetrics> = {}): PvaMetrics {
  return {
    planned: 100,
    worked: 100,
    ratio: 1,
    gap: 0,
    zeroPlannedWorked: 0,
    zeroPlannedShare: 0,
    spikePlanned: 0,
    spikeWorked: 0,
    spikeShare: 0,
    negativePairs: 0,
    activePairs: 20,
    nonblankSlots: 20,
    slots: 260,
    oneSidedBlanks: 0,
    internalGaps: 0,
    nonNumeric: 0,
    ...p,
  };
}
const O = DEFAULT_RATING_OPTIONS;
const rate = (code: string, p: Partial<PvaMetrics>): string => rateWorkstream(code, m(p), O).rating;

describe('PVA-11 rating precedence (workbook order, first match wins)', () => {
  it('No evidence: every slot blank, or no nonzero value – before Not comparable', () => {
    expect(rateWorkstream('612', m({ nonblankSlots: 0, activePairs: 0 }), O)).toMatchObject({
      rating: 'No evidence',
      rule: 'no-evidence-blank',
    });
    expect(rateWorkstream('693', m({ activePairs: 0 }), O)).toMatchObject({
      rating: 'No evidence',
      rule: 'no-evidence-zero',
    });
  });
  it('Not comparable precedes Insufficient and High review', () => {
    expect(rate('693', { activePairs: 3, zeroPlannedShare: 1 })).toBe('Not comparable');
    expect(rate('697', { spikeShare: 0.9 })).toBe('Not comparable');
    expect(rate('697', {})).toBe('Not comparable');
  });
  it('Insufficient precedes High review (657: spike 100 %, 1 active pair)', () => {
    expect(rate('657', { activePairs: 1, spikeShare: 1 })).toBe('Insufficient');
    expect(rate('669', { activePairs: 1, zeroPlannedShare: 1 })).toBe('Insufficient');
  });
  it('minActivePairs boundary: 9 → Insufficient, 10 → rated, 11 → rated', () => {
    expect(rate('612', { activePairs: 9 })).toBe('Insufficient');
    expect(rate('612', { activePairs: 10 })).toBe('Good');
    expect(rate('612', { activePairs: 11 })).toBe('Good');
  });
  it('Insufficient when Worked ≤ 0', () => {
    expect(rateWorkstream('612', m({ worked: 0 }), O)).toMatchObject({
      rating: 'Insufficient',
      rule: 'insufficient-worked',
    });
    expect(rate('612', { worked: -5 })).toBe('Insufficient');
    expect(rate('612', { worked: 0.5 })).toBe('Good');
  });
  it('High review is strict ">": zero-Planned share 0.2 / spike 0.5 are not High review', () => {
    expect(rate('612', { zeroPlannedShare: 0.19999 })).toBe('Review');
    expect(rate('612', { zeroPlannedShare: 0.2 })).toBe('Review');
    expect(rate('612', { zeroPlannedShare: 0.20001 })).toBe('High review');
    expect(rate('612', { spikeShare: 0.49999 })).toBe('Review');
    expect(rate('612', { spikeShare: 0.5 })).toBe('Review');
    expect(rate('612', { spikeShare: 0.50001 })).toBe('High review');
  });
  it('any one-sided blank, internal gap or non-numeric slot is High review', () => {
    expect(rate('612', { oneSidedBlanks: 1 })).toBe('High review');
    expect(rate('612', { internalGaps: 1 })).toBe('High review');
    expect(rate('612', { nonNumeric: 1 })).toBe('High review');
    const o = rateWorkstream(
      '612',
      m({
        oneSidedBlanks: 1,
        internalGaps: 2,
        nonNumeric: 3,
        zeroPlannedShare: 0.5,
        spikeShare: 0.6,
      }),
      O,
    );
    expect(o.reason).toContain('50.0% of its worked hours were booked at zero Planned (> 20.0%)');
    expect(o.reason).toContain('60.0% of its Planned hours are in W14 and W36 (> 50.0%)');
    expect(o.reason).toContain('1 one-sided blank');
    expect(o.reason).toContain('2 internal gap');
    expect(o.reason).toContain('3 non-numeric');
  });
  it('Good is "≤": zero-Planned 0.05 and spike 0.25 are Good, just above is Review', () => {
    expect(rate('612', { zeroPlannedShare: 0.04999 })).toBe('Good');
    expect(rate('612', { zeroPlannedShare: 0.05 })).toBe('Good');
    expect(rate('612', { zeroPlannedShare: 0.05001 })).toBe('Review');
    expect(rate('612', { spikeShare: 0.25 })).toBe('Good');
    expect(rate('612', { spikeShare: 0.25001 })).toBe('Review');
  });
  it('negative pairs keep a workstream from Good', () => {
    const o = rateWorkstream('612', m({ negativePairs: 1 }), O);
    expect(o).toMatchObject({ rating: 'Review', rule: 'review' });
    expect(o.reason).toBe('1 negative pair(s)');
    expect(rateWorkstream('612', m(), O).reason).toBe('all Good conditions hold');
  });
  it('rating options come from thresholds with workbook fallbacks', () => {
    expect(ratingOptionsOf({})).toEqual(DEFAULT_RATING_OPTIONS);
    const o = ratingOptionsOf({
      notComparableTeams: '612, 613',
      spikeWeeks: ['W10'],
      minActivePairs: 3,
    });
    expect(o.notComparableTeams).toEqual(['612', '613']);
    expect(o.spikeWeeks).toEqual([10]);
    expect(o.minActivePairs).toBe(3);
    expect(ratingOptionsOf({ spikeWeeks: [] }).spikeWeeks).toEqual([]);
  });
});

describe('slot model and metrics', () => {
  const slots: Slot[] = [
    null, // leading both-blank: excluded from the audit
    [10, 8],
    [0, 5], // zero-Planned worked 5
    [null, 3], // one-sided blank
    null, // internal gap
    ['#N/A', 2], // non-numeric Planned
    [-4, -6], // two-sided reversal
    [7, -1], // one-sided adjustment (Actual)
    [0, 0],
    null, // trailing
  ];
  const b = pvaBundle(wsRows('610', '612', { S036: slots }, { title: '612 - General Services' }));
  const model = buildPvaModel(b, 'workbook');
  const row = model.workstreams[0]!.rows[0]!;

  it('audits one-sided blanks, internal gaps and non-numeric entries between the first and last present slot', () => {
    const a = auditRow(row);
    expect(a).toMatchObject({
      first: 2,
      last: 9,
      oneSidedBlanks: [4],
      internalGaps: [5],
      nonNumeric: [6],
    });
  });
  it('sums numeric cells (negatives kept), zero-Planned worked, active and negative pairs', () => {
    const met = metricsOf(model.workstreams[0]!.rows, { spikeSlots: [2] });
    expect(met.planned).toBe(10 + 0 - 4 + 7 + 0);
    expect(met.worked).toBe(8 + 5 + 3 + 2 - 6 - 1 + 0);
    expect(met.zeroPlannedWorked).toBe(5);
    expect(met.zeroPlannedShare).toBeCloseTo(5 / 11);
    expect(met.spikePlanned).toBe(10);
    expect(met.spikeShare).toBeCloseTo(10 / 13);
    expect(met.activePairs).toBe(6);
    expect(met.negativePairs).toBe(2);
    expect(met.nonblankSlots).toBe(7);
    expect(met.slots).toBe(52);
    expect(met.ratio).toBeCloseTo(13 / 11);
  });
  it('classifies the negative pairs and keeps their cell refs', () => {
    const neg = negativePairs(model.workstreams[0]!);
    expect(neg.map((n) => [n.cells, n.slot, n.classification, n.side])).toEqual([
      ['610!J6:J7', 7, 'two-sided reversal', 'both'],
      ['610!K6:K7', 8, 'one-sided adjustment', 'actual'],
    ]);
  });
  it('ratio is null and shares 0 when Worked/Planned are not positive', () => {
    const z = buildPvaModel(pvaBundle(wsRows('610', '621', { S036: rep(3, [0, 0]) })), 'workbook');
    const met = metricsOf(z.workstreams[0]!.rows, { spikeSlots: [1] });
    expect(met).toMatchObject({ ratio: null, zeroPlannedShare: 0, spikeShare: 0, activePairs: 0 });
  });
  it('fixed-price 7xx blocks are kept apart and never rated', () => {
    const mm = buildPvaModel(
      pvaBundle([
        ...wsRows('700', '711', { S040: rep(3, [5, null]) }),
        ...wsRows('610', '612', { S040: rep(3, [5, 5]) }),
      ]),
      'workbook',
    );
    expect(mm.fixedPrice.map((w) => w.code)).toEqual(['711']);
    expect(mm.workstreams.map((w) => w.code)).toEqual(['612']);
  });
  it('every block gets every S-code of its sheet (5 × 52 slots per workstream)', () => {
    const mm = buildPvaModel(
      pvaBundle([
        ...wsRows('610', '612', { S036: rep(2, [1, 1]) }),
        ...wsRows('610', '613', { S040: rep(2, [1, 1]) }),
      ]),
      'workbook',
    );
    expect(mm.workstreams.map((w) => w.rows.map((r) => r.hull))).toEqual([
      ['S036', 'S040'],
      ['S036', 'S040'],
    ]);
  });
});

describe('slot modes on the 610/620 header trap', () => {
  // positions 1–3 labelled Week 1, 2, 4 (report 3 missing from the sheet), as positions 42–43 hold reports 44–45.
  const reportOf = (p: number): number => (p >= 3 ? p + 1 : p);
  const rows = wsRows(
    '610',
    '612',
    {
      S040: [
        [1, 1],
        [2, 2],
        [4, 4],
      ],
    },
    { reportOf },
  );
  const psr = [{ report: 3, ship: 'S040', code: '612', periodProgress: 3, periodActual: 3 }];

  it('workbook mode maps by column position (no gap)', () => {
    const r = buildReview(buildPvaModel(pvaBundle(rows, { psr }), 'workbook'), O);
    expect(r.workstreams[0]!.metrics.internalGaps).toBe(0);
  });
  it('report-index mode without a PSR row leaves the missing report as an internal gap', () => {
    const r = buildReview(buildPvaModel(pvaBundle(rows, { lastReport: 4 }), 'report-index'), O);
    expect(r.workstreams[0]!.metrics.internalGaps).toBe(1);
    expect(r.workstreams[0]!.outcome.rating).toBe('Insufficient');
  });
  it('report-index mode back-fills the missing report from the PSR Code row', () => {
    const model = buildPvaModel(pvaBundle(rows, { psr }), 'report-index');
    const cell = model.workstreams[0]!.rows[0]!.cells[2]!;
    expect(cell).toMatchObject({ planned: 3, actual: 3, backfilled: true, reportIndex: 3 });
    expect(buildReview(model, O).workstreams[0]!.metrics.internalGaps).toBe(0);
  });
});
