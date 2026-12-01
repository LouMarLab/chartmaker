/**
 * Golden test against the real Planned vs Actual workbook (sample-data, never committed), parsed by
 * `@chartmaker/data-engine`'s `readUpload`. Skips with a message when either is absent; the synthetic twin is
 * test/fixtures.test.ts. Expected values: docs/research/golden/pva-review.json and SPEC §4.2.
 *
 * Run: CHARTMAKER_SAMPLE_DATA=/path/to/sample-data pnpm vitest run --project checks test/golden.pva.test.ts
 */
import { beforeAll, describe, expect, it } from 'vitest';
import type { DatasetBundle } from '@chartmaker/contracts';
import { createContext, pvaReviews, runAllChecks, runCheck, type PvaReview } from '../src';
import {
  golden,
  loadReadUpload,
  sampleDataDir,
  skipReason,
  upload,
  withTable,
} from './golden-helpers';

const FILE = 'Planned_vs_Actual_PSR-Hours_fixed.xlsx';
const readUpload = await loadReadUpload();
const dir = sampleDataDir();
const reason = skipReason(readUpload, dir, [FILE]);
if (reason) process.stderr.write(`[checks golden.pva] ${reason}\n`);

interface GoldenWs {
  sheet: string;
  code: string;
  planned: number;
  worked: number;
  ratio: number | 'n/a';
  worked_minus_planned: number;
  zero_planned_worked_pct: number;
  spike_pct: number;
  negative_pairs: number;
  active_pairs: number;
  recent_planned: number;
  recent_worked: number;
  rating: string;
}
interface GoldenReview {
  overall: Record<string, number | string>;
  per_sheet: Record<string, number | string>[];
  workstreams: GoldenWs[];
  rating_counts: Record<string, number>;
  negative_pair_register: {
    sheet: string;
    code: string;
    scode: string;
    week_position: number;
    planned: number;
    actual: number;
    cells: string;
    classification: string;
  }[];
  slot_audit: {
    pair_slots: number;
    one_sided_blanks: number;
    internal_gaps: number;
    non_numeric: number;
    nonblank_slots: number;
  };
  recent_alternatives: Record<string, { ratio: number }>;
  workbook_texts: { timing: string };
}

describe.skipIf(reason !== null)(
  `checks golden: Planned vs Actual workbook${reason ? ` – ${reason}` : ''}`,
  () => {
    const g = golden<GoldenReview>('pva-review.json');
    let bundles: DatasetBundle[];
    let review: PvaReview;

    beforeAll(() => {
      bundles = withTable(upload(readUpload!, dir!, FILE, '2026-11-30T00:00:00Z'), 'fact_weekly');
      const { ctx, thresholds } = createContext(bundles);
      review = pvaReviews(ctx, thresholds['PVA-11']!)[0]!;
    }, 300_000);

    it('reproduces all 62 data-confidence ratings', () => {
      expect(review.workstreams).toHaveLength(62);
      const got = Object.fromEntries(
        review.workstreams.map((w) => [`${w.ws.sheet}:${w.ws.code}`, w.outcome.rating]),
      );
      expect(got).toEqual(
        Object.fromEntries(g.workstreams.map((w) => [`${w.sheet}:${w.code}`, w.rating])),
      );
      expect(runCheck('PVA-11', bundles).counts).toMatchObject(g.rating_counts);
      expect(g.rating_counts).toEqual({
        Review: 35,
        'High review': 12,
        Good: 2,
        'No evidence': 6,
        Insufficient: 5,
        'Not comparable': 2,
      });
    });

    it('reproduces the 54-row negative-pair register with cell refs and classes', () => {
      expect(review.register).toHaveLength(54);
      expect(
        review.register.map((p) => [
          p.sheet,
          p.code,
          p.hull,
          p.slot,
          p.planned,
          p.actual,
          p.cells,
          p.classification,
        ]),
      ).toEqual(
        g.negative_pair_register.map((p) => [
          p.sheet,
          p.code,
          p.scode,
          p.week_position,
          p.planned,
          p.actual,
          p.cells,
          p.classification,
        ]),
      );
      const r = runCheck('PVA-06', bundles);
      expect(r.counts).toMatchObject({
        twoSided: 7,
        oneSided: 47,
        plannedOnly: 37,
        actualOnly: 10,
        'sheet:640': 16,
        'sheet:630': 11,
        'sheet:610': 9,
      });
    });

    it('headline metrics (SPEC §4.2): 2,062,590 / 1,682,592 / 1.2258 / 0.8767 / 32.7 % / 85.8 %', () => {
      const o = review.overall.metrics;
      expect(o.planned).toBe(2062590);
      expect(o.worked).toBe(1682592);
      expect(o.ratio).toBeCloseTo(g.overall.ratio as number, 12);
      expect(runCheck('PVA-12', bundles).value).toBeCloseTo(0.8766611273054186, 12);
      expect(o.spikeShare).toBeCloseTo(0.3265632045147121, 12);
      expect(runCheck('PVA-05', bundles).value).toBeCloseTo(0.8583887043189369, 12);
      expect(runCheck('PVA-05', bundles).summary).toBe(
        g.workbook_texts.timing.replace(/^TIMING \| /, ''),
      );
      expect(o.negativePairs).toBe(54);
      expect(o.activePairs).toBe(g.overall.active_pairs);
      expect(
        runCheck('PVA-12', bundles, {
          isTeamDefault: false,
          values: { 'PVA-12': { recentMode: 'report-index' } },
        }).value,
      ).toBeCloseTo(g.recent_alternatives.report_index_40_43!.ratio, 12);
      expect(
        runCheck('PVA-12', bundles, {
          isTeamDefault: false,
          values: { 'PVA-12': { recentMode: 'last-n-reported' } },
        }).value,
      ).toBeCloseTo(g.recent_alternatives.last_4_reported_42_45!.ratio, 12);
    });

    it('sheet 610 (SPEC §4.2): 311,474 / 230,771 / 1.3497 / −80,703 / recent 0.6710 / 45.19 % / 9 negatives / 8 active teams', () => {
      const s = review.sheets.find((x) => x.key === '610')!;
      const gs = g.per_sheet.find((x) => x.sheet === '610')!;
      expect([
        s.metrics.planned,
        s.metrics.worked,
        s.metrics.gap,
        s.metrics.negativePairs,
        s.activeTeams,
      ]).toEqual([311474, 230771, -80703, 9, 8]);
      expect(s.metrics.ratio).toBeCloseTo(1.3497103188875552, 12);
      expect(s.metrics.spikeShare).toBeCloseTo(0.4519317824280678, 12);
      // Live zero-Planned share 7.47 %; the workbook's hard-coded 7.52 % is its W1–43 snapshot (PVA-38).
      expect(s.metrics.zeroPlannedShare).toBeCloseTo(gs.zero_planned_worked_pct as number, 12);
      const r12 = runCheck('PVA-12', bundles).findings.find((f) => f.entity.key === 'sheet:610')!;
      expect(r12.values.recentRatio).toBeCloseTo(0.6710499637943519, 12);
    });

    it('workstreams 612, 619, 655 (SPEC §4.2) and every workstream metric', () => {
      const ws = (code: string) => review.workstreams.find((w) => w.ws.code === code)!;
      expect([
        ws('612').metrics.planned,
        ws('612').metrics.worked,
        ws('612').metrics.negativePairs,
        ws('612').metrics.activePairs,
        ws('612').outcome.rating,
      ]).toEqual([47187, 38470, 0, 94, 'Review']);
      expect(ws('612').metrics.zeroPlannedShare).toBeCloseTo(0.04203275279438524, 12);
      expect(ws('612').metrics.spikeShare).toBeCloseTo(0.266386928603217, 12);
      expect(ws('619').outcome.rating).toBe('Good');
      expect(ws('655').outcome.rating).toBe('High review');
      expect(ws('655').metrics.zeroPlannedShare).toBeCloseTo(0.9723, 4);
      expect(ws('655').metrics.spikeShare).toBeCloseTo(0.9862, 4);
      for (const e of g.workstreams) {
        const w = review.workstreams.find((x) => x.ws.sheet === e.sheet && x.ws.code === e.code)!;
        expect(
          [
            w.metrics.planned,
            w.metrics.worked,
            w.metrics.gap,
            w.metrics.negativePairs,
            w.metrics.activePairs,
          ],
          e.code,
        ).toEqual([e.planned, e.worked, e.worked_minus_planned, e.negative_pairs, e.active_pairs]);
        expect(w.metrics.zeroPlannedShare, e.code).toBeCloseTo(e.zero_planned_worked_pct, 12);
        expect(w.metrics.spikeShare, e.code).toBeCloseTo(e.spike_pct, 12);
      }
    });

    it('slot audit 16,120 / 0 / 0 / 0 (11,065 non-blank)', () => {
      const o = review.overall.metrics;
      expect([o.slots, o.oneSidedBlanks, o.internalGaps, o.nonNumeric, o.nonblankSlots]).toEqual([
        16120, 0, 0, 0, 11065,
      ]);
      expect(g.slot_audit).toMatchObject({
        pair_slots: 16120,
        one_sided_blanks: 0,
        internal_gaps: 0,
        non_numeric: 0,
      });
    });

    it('check counts from CHECKS.md: PVA-01, 03, 04, 10, 13, 14, 27, 29, 36, 38 and the §8.1 sentence', () => {
      expect(runCheck('PVA-01', bundles).counts).toMatchObject({
        Under: 5,
        'On plan': 22,
        Over: 27,
        'n/a': 8,
      });
      expect(runCheck('PVA-03', bundles).counts).toMatchObject({
        workstreamsAboveReview: 30,
        workstreamsAboveHigh: 9,
      });
      expect(runCheck('PVA-04', bundles).counts).toMatchObject({
        workstreamsAboveHigh: 12,
        workstreamsAboveGood: 31,
        autoSpikeWeeks: 2,
      });
      expect(runCheck('PVA-10', bundles).findings.map((f) => f.entity.key.split(':')[1])).toEqual([
        '631',
        '657',
        '659',
        '669',
        '699',
      ]);
      expect(
        runCheck('PVA-13', bundles)
          .findings.filter((f) => f.severity === 'review')
          .map((f) => f.entity.key),
      ).toEqual(['sheet:610', 'sheet:680']);
      expect(runCheck('PVA-14', bundles).findings).toHaveLength(13);
      expect(
        runCheck('PVA-27', bundles).findings.map((f) => [f.entity.key, f.values.missing]),
      ).toEqual([
        ['sheet:610', '42,43'],
        ['sheet:620', '42,43'],
      ]);
      expect(runCheck('PVA-29', bundles).counts).toMatchObject({
        plannedMatches: 13797,
        actualMatches: 10859,
        mismatches: 0,
      });
      expect(runCheck('PVA-36', bundles).findings).toHaveLength(14);
      // PVA-33 on the reader's chart inventory (research A §5.2/§8): 237 charts; the two 640 charts in the 630
      // band of TEMP Dashboard, 36 charts with unnamed series (35 K4 on 630–690 + the 700 weekly chart), 30 charts
      // labelled from the trapped 610/620 header rows; every series plots its own block's total and header rows.
      const r33 = runCheck('PVA-33', bundles);
      expect(r33.status).toBe('finding');
      expect(r33.counts).toEqual({ findings: 68, charts: 237, 'chart-band': 2, 'chart-unnamed': 36, 'chart-trapped': 30 });
      expect(r33.findings.filter((f) => f.values.issue === 'chart-band').map((f) => [f.values.chart, f.values.band])).toEqual([
        ['chart175.xml', '630'],
        ['chart176.xml', '630'],
      ]);
      expect(runCheck('PVA-38', bundles).counts).toMatchObject({ ratingsDiffering: 0 });
      const s = runAllChecks(bundles);
      expect(s.insights.find((i) => i.id === 'INS-SPIKE-MASK:610:618')?.text).toBe(
        '618 E/R & Machinery Final Outfitting: 64% of its Planned hours were posted in W14 and W36, so its YTD ratio of 1.64 overstates recent performance (W40–43 ratio 0.42).',
      );
      expect(s.badges['team:618']).toBe('high');
    });
  },
);
