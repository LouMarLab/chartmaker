/**
 * Golden test of the P6 / history / rebalancing data checks against the real exports (sample-data, never
 * committed), parsed by `@chartmaker/data-engine`'s `readUpload`. Skips with a message when either is absent; the
 * synthetic twin is test/fixtures.test.ts. Expected values: docs/research/golden/p6-profile.json, CHECKS.md.
 *
 * Run: CHARTMAKER_SAMPLE_DATA=/path/to/sample-data pnpm vitest run --project checks test/golden.p6.test.ts
 */
import { beforeAll, describe, expect, it } from 'vitest';
import type { DatasetBundle } from '@chartmaker/contracts';
import { reconcileBreakdown, reconcileTable, runAllChecks, runCheck } from '../src';
import {
  golden,
  loadReadUpload,
  sampleDataDir,
  skipReason,
  upload,
  withTable,
} from './golden-helpers';

const MANHOUR = 'Manhour_Rebalancing_S040-S042_QUARTERLY_milestones.xlsx';
const QUERIES = 'Rebalancing Dataset Queries.xlsx';
const readUpload = await loadReadUpload();
const dir = sampleDataDir();
const reason = skipReason(readUpload, dir, [MANHOUR, QUERIES]);
if (reason) process.stderr.write(`[checks golden.p6] ${reason}\n`);

// eslint-disable-next-line @typescript-eslint/no-explicit-any -- golden JSON is deeply nested; read as data
type G = any;

describe.skipIf(reason !== null)(
  `checks golden: P6 exports and rebalancing data checks${reason ? ` – ${reason}` : ''}`,
  () => {
    const profile: G = golden('p6-profile.json');
    let p6: DatasetBundle[];
    let q: DatasetBundle[];

    beforeAll(() => {
      // Query2/Query3 were pulled before P6_Data/P6_History (same data date), so they are the "previous" upload.
      q = upload(readUpload!, dir!, QUERIES, '2026-11-20T00:00:00Z');
      p6 = upload(readUpload!, dir!, MANHOUR, '2026-11-30T00:00:00Z');
    }, 300_000);

    for (const [label, src, hsrc] of [
      ['P6_Data / P6_History', 'P6_Data', 'P6_History'],
      ['Query2 / Query3', 'Query2', 'Query3'],
    ] as const) {
      describe(label, () => {
        const pick = (): DatasetBundle[] => {
          const set = src === 'P6_Data' ? p6 : q;
          // A Rebalancing workbook is one bundle carrying both tables; a Queries export is two bundles.
          return [
            ...new Set([withTable(set, 'fact_assignment')[0]!, withTable(set, 'fact_history')[0]!]),
          ];
        };
        const a = (): G => profile.checksAssignments[src];
        const h = (): G => profile.checksHistory[hsrc];
        const c = (id: string): Record<string, number> => runCheck(id, pick()).counts;

        it('assignment rows load', () => {
          expect(withTable(pick(), 'fact_assignment')[0]!.tables.fact_assignment).toHaveLength(
            profile.sheets[src].dataRows,
          );
          expect(withTable(pick(), 'fact_history')[0]!.tables.fact_history).toHaveLength(
            profile.sheets[hsrc].dataRows,
          );
        });
        it('P6-01 growth', () => {
          const g = a()['P6-01'];
          expect(c('P6-01')).toMatchObject({
            rows: g.rows,
            aPlusRNeB: g.actualPlusRemainingNotEqualBudget.rows,
            overRows: g.over.rows,
            underRows: g.under.rows,
            growthHighRows: g.growthGE15pct_budgetGT0.rows,
          });
          expect(c('P6-01').overHours).toBeCloseTo(g.over.hours, 1);
          expect(c('P6-01').growthHighBudget).toBeCloseTo(g.growthGE15pct_budgetGT0.budget, 1);
          expect(c('P6-01').historicalOverrun).toBeCloseTo(
            g.historicalOverrun_completed6xx_excl607_655,
            5,
          );
        });
        it('P6-02 … P6-06', () => {
          expect(c('P6-02').rows).toBe(a()['P6-02_completedWithRemaining'].rows);
          expect(c('P6-03').rows).toBe(
            a()['P6-03_notStartedWithActual'].actualGT0_orActualStart.rows,
          );
          expect(c('P6-04')).toMatchObject({
            rows: a()['P6-04_zeroBudget'].withActualOrRemaining.rows,
            zeroBudgetRows: a()['P6-04_zeroBudget'].zeroBudgetRows,
            withRemaining: a()['P6-04_zeroBudget'].withRemaining.rows,
          });
          expect(c('P6-04').actual).toBeCloseTo(
            a()['P6-04_zeroBudget'].withActualOrRemaining.actual,
            1,
          );
          expect(c('P6-05').rows).toBe(a()['P6-05_inProgressZeroRemaining'].rows);
          expect(c('P6-06')).toMatchObject({
            rows: a()['P6-06_remainingZeroDuration'].remainingGT0_RSequalsRF.rows,
            sameDayRows: a()['P6-06_remainingZeroDuration'].remainingGT0_sameCalendarDay.rows,
          });
        });
        it('P6-07 overdue work stacked on the data date (6.885 % on P6_Data)', () => {
          const g = a()['P6-07_overdueStacked'];
          const r = runCheck('P6-07', pick());
          expect(r.value).toBeCloseTo(g.share_RFbeforePlanStartPlus7, 5);
          expect(
            r.findings
              .filter((f) => f.entity.kind === 'team' && f.severity === 'review')
              .map((f) => f.entity.key)
              .sort(),
          ).toEqual(g.teamsByBand_RFdef.gt15pct_Review);
          expect(
            r.findings
              .filter((f) => f.entity.kind === 'team' && f.severity === 'info')
              .map((f) => f.entity.key)
              .sort(),
          ).toEqual(g.teamsByBand_RFdef.gt5pct_Info);
          expect(r.counts).toMatchObject({
            teamsWithRemaining: g.teamsByBand_RFdef.teamsWithRemaining,
            overdueRows: g.rows_RSonPlanStartDay_allTeams,
            'overdue:Not Started': g.notStarted_RSonPlanStartDay.rows,
          });
        });
        it('P6-08 … P6-19', () => {
          const p8 = a()['P6-08_afterMilestoneMonth'];
          const r8 = runCheck('P6-08', pick());
          for (const hull of ['S.040', 'S.041'])
            expect(r8.findings.find((f) => f.entity.key === hull)?.values.rows).toBe(p8[hull].rows);
          const p9 = a()['P6-09_float'];
          const r9 = runCheck('P6-09', pick());
          expect(r9.counts).toMatchObject({
            rows: p9.zeroOrNegativeFloat.rows,
            negativeRows: p9.negativeFloat.rows,
            blankFloatRows: p9.remainingRowsWithFloatBlank,
          });
          expect(r9.value).toBeCloseTo(p9.hoursWeightedFloatWeeks_std40, 2);
          expect(r9.findings.map((f) => f.entity.key).sort()).toEqual(
            [...p9.teamsGE30pctNoFloat].sort(),
          );
          expect(c('P6-10').actualFinishAfterDataDate).toBe(
            a()['P6-10_actualDates'].actualFinishAfterDataDate.rows,
          );
          expect(c('P6-11')).toMatchObject({
            planned: a()['P6-11_finishBeforeStart'].planned,
            remaining: a()['P6-11_finishBeforeStart'].remaining,
            early: a()['P6-11_finishBeforeStart'].early,
          });
          expect(c('P6-12').rows).toBe(a()['P6-12_team'].notStartingWith6.rows);
          expect(c('P6-13')).toMatchObject({
            teamVsResource: a()['P6-13_mismatch'].teamVsResource.rows,
            departmentMismatch: a()['P6-13_mismatch'].teamVsDepartment.rows,
          });
          expect(c('P6-14')).toMatchObject({
            duplicateTaskrsrcId: 0,
            sameTaskSameResource: 0,
            tasksWithMultipleAssignments: a()['P6-14_duplicates'].tasksWithMultipleAssignments,
          });
          expect(c('P6-16').rows).toBe(a()['P6-16_calendarNot40'].rows);
          expect(c('P6-17').rows).toBe(a()['P6-17_backCharge607_655'].rows);
          const s18 = a()['P6-18_slippage'];
          expect(c('P6-18')).toMatchObject({
            rows: s18.rowsWithRemaining,
            later: s18.slipGT0days,
            earlier: s18.slipLT0days,
            maxDays: s18.maxDays,
            minDays: s18.minDays,
          });
          expect(c('P6-19').largestRows).toBe(a()['P6-19_largest'].rows);
          expect(c('P6-20').rows).toBe(a()['P6-20_statusInconsistentWithinTask']);
          expect(c('P6-24').rows).toBe(a().activityNameBracketCode.bracketNotEqualDepartment);
        });
        it('P6-21 rate needed vs recent', () => {
          const g = a()['P6-21_rateNeededVsRecent'];
          expect(c('P6-21')).toMatchObject({
            teams: g.teams,
            needAboveRecent: g.needGTrecent.length,
            needAboveMultiple: g.needGT1_5xRecent.length,
            noRecentHistory: g.noRecentHistory.length,
          });
        });
        it('H-01 … H-07', () => {
          const n = h()['H-01_negative'];
          expect(c('H-01')).toMatchObject({
            rows: n.rows,
            rows6: n.rows6,
            countedRows: n.countedHulls.rows,
          });
          expect(c('H-01').hours).toBeCloseTo(n.hours, 1);
          expect(c('H-02')).toMatchObject({
            periods: h()['H-02_afterDataDate'].periods.length,
            rows: h()['H-02_afterDataDate'].rows,
          });
          expect(runCheck('H-03', pick()).findings.map((f) => f.entity.key)).toEqual(
            h()['H-03_calendar'].missingWeeks.map((w: string) => `missing:${w}`),
          );
          expect(c('H-04').recentHoursNotCounted).toBeCloseTo(
            h()['H-04_notCounted'].hours6_last26,
            1,
          );
          const sr = h()['H-05_spikeReversal'];
          expect(c('H-05')).toMatchObject({
            seriesSpikes: sr.perProjectTeam_countedHulls6.spikes,
            seriesEvents: sr.perProjectTeam_countedHulls6.spikeThenReversal,
            teamSpikes: sr.perTeam_sumCountedHulls6.spikes,
            teamEvents: sr.perTeam_sumCountedHulls6.spikeThenReversal,
          });
          expect(c('H-06')).toMatchObject({ rows: h()['H-06_rollupCodes'].rows, rollupMatches: 0 });
          expect(c('H-07').outliers).toBe(
            h()['H-07_hoursPerActivity'].outliers_logModZ_gt3_5_perTeam,
          );
          expect(c('H-11').rows).toBe(h()['H-01_negative'].zeroHourRows);
        });
      });
    }

    it('H-08: T.120 vs S.040 94.68 % (857,204.83 h) and T.121 = ST02 are High', () => {
      const r = runCheck('H-08', withTable(p6, 'fact_history'));
      const t = r.findings.find((f) => f.entity.key === 'T.120~S.040')!;
      expect(t.severity).toBe('high');
      expect(t.values.share).toBeCloseTo(0.9468, 4);
      expect(t.hours).toBeCloseTo(857204.83, 1);
      expect(
        r.findings.some((f) => f.severity === 'high' && /T\.121|ST02/.test(f.entity.key)),
      ).toBe(true);
    });

    it('RB-01 … RB-12 reproduce the Results data checks ("OK – 3 item(s) for information below")', () => {
      const s = runAllChecks(p6, null, null, {
        checkIds: [
          'RB-01',
          'RB-02',
          'RB-03',
          'RB-04',
          'RB-05',
          'RB-06',
          'RB-07',
          'RB-08',
          'RB-09',
          'RB-10',
          'RB-11',
          'RB-12',
        ],
      });
      const v = Object.fromEntries(s.results.map((r) => [r.checkId, r.value]));
      expect(v).toMatchObject({
        'RB-01': 18560,
        'RB-02': 27495,
        'RB-03': 'Text',
        'RB-04': 0,
        'RB-05': 0,
        'RB-08': 0,
        'RB-10': 4,
        'RB-11': 179,
      });
      expect(v['RB-09']).toBeCloseTo(0.06885048879002126, 12);
      expect(v['RB-12']).toBeCloseTo(699378.43, 1);
      expect(s.results.map((r) => r.severity)).toEqual([
        'ok',
        'ok',
        'ok',
        'ok',
        'ok',
        'ok',
        'ok',
        'ok',
        'ok',
        'info',
        'info',
        'info',
      ]);
    });

    it('X-07 same data date, different content: Query2 vs P6_Data 6 / 38 one-sided, 498 / 357 / 73 differ, −85,728 h', () => {
      // Upload order must not matter (QA CM-05): the workbook is B at the equal data date either way.
      for (const all of [
        [...q, ...p6],
        [...p6, ...q],
      ]) {
        const r = runCheck('X-07', all);
        const asg = r.findings.find((f) => f.severity === 'review' && f.entity.key.startsWith('asg:'))!;
        expect(asg.values).toMatchObject({
          dataDate: '2026-11-15',
          onlyInA: 6,
          onlyInB: 38,
          common: 18522,
          'differing: Remaining Hrs': 498,
          'differing: Budget Hrs': 357,
          'differing: Status': 73,
          'differing: Actual Hrs': 2,
        });
        expect(asg.values.remainingA).toBeCloseTo(2564646.93, 1);
        expect(asg.values.remainingB).toBeCloseTo(2478918.89, 1);
        expect(asg.values.remainingDelta).toBeCloseTo(-85728.04, 1);
        const hist = r.findings.find((f) => f.severity === 'review' && f.entity.key.startsWith('hist:'))!;
        expect(hist.values).toMatchObject({ onlyInA: 159, onlyInB: 831, common: 26664, 'differing: Actual Hrs': 1 });
      }
    });

    it('Reconcile page: workbook (A) vs Query2 (B) reproduces X-07 – 38 / 6 one-sided, 498 / 357 / 73 differ, +85,728 h', () => {
      const wb = withTable(p6, 'fact_assignment')[0]!;
      const q2 = withTable(q, 'fact_assignment')[0]!;
      const r = reconcileTable(wb, q2, 'fact_assignment');
      expect(r.summary).toMatchObject({
        onlyInA: 38,
        onlyInB: 6,
        common: 18522,
        differing: { 'Remaining Hrs': 498, 'Budget Hrs': 357, Status: 73, 'Actual Hrs': 2 },
      });
      const rem = r.summary.totals['Remaining Hrs']!;
      expect(rem.b - rem.a).toBeCloseTo(85728.04, 1);
      const br = reconcileBreakdown(r);
      // Every differing row sits in exactly one team and one project group.
      const n = r.summary.onlyInA + r.summary.onlyInB + r.summary.changedKeys;
      expect(br.byTeam.reduce((s, g) => s + g.onlyInA + g.onlyInB + g.changed, 0)).toBe(n);
      expect(br.byProject.reduce((s, g) => s + g.onlyInA + g.onlyInB + g.changed, 0)).toBe(n);
      expect(br.byTeam.reduce((s, g) => s + g.deltas.remaining!, 0)).toBeCloseTo(85728.04, 1);
    });

    it('upload-to-upload checks: P6-27 renamed 1,072; P6-28 73 In Progress → Completed; H-09 +S.041-1', () => {
      const all = [...q, ...p6];
      expect(runCheck('P6-27', withTable(all, 'fact_assignment')).value).toBe(1072);
      const r28 = runCheck('P6-28', withTable(all, 'fact_assignment'));
      expect(r28.counts).toMatchObject({ statusChanges: 73, regressions: 0 });
      expect(
        runCheck('H-09', withTable(all, 'fact_history')).findings.map((f) => f.entity.key),
      ).toEqual(['new:S.041-1']);
    });
  },
);
