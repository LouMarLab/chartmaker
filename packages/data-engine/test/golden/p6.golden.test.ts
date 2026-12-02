/**
 * Golden test: the real P6 exports (Rebalancing Dataset Queries.xlsx) and the Manhour Rebalancing
 * workbook (P6_Data, P6_History, Inputs). Asserts research B / DATA_DICTIONARY §2.3–2.5 facts and the
 * parse-time budget. Skips with a message when sample-data/ is absent; the synthetic twin is
 * test/fixtures.test.ts.
 */
import { describe, expect, it } from 'vitest';
import type { DatasetBundle, FactAssignment, FactHistory } from '@chartmaker/contracts';
import { golden, goldenAvailable, loadGolden, r2, SKIP_MESSAGE } from '../support/golden';
import { DataEngine } from '../../src/engine';
import { serialToIsoDate } from '../../src/calendar/excel-serial';

/** Coverage instrumentation slows parsing ~4×; the 3 s budget applies to uninstrumented runs. */
const vitestWorker = (globalThis as Record<string, unknown>).__vitest_worker__ as
  { config?: { coverage?: { enabled?: boolean } } } | undefined;
/**
 * The strict 3 s budget is asserted by `pnpm bench` (CHARTMAKER_PERF=1, test files run alone). Inside the parallel
 * full suite other test files compete for the CPU, so a 2× contention margin applies there.
 */
const STRICT_PERF = process.env['CHARTMAKER_PERF'] === '1';
const BUDGET_FACTOR = (vitestWorker?.config?.coverage?.enabled ? 4 : 1) * (STRICT_PERF ? 1 : 2);

const available = goldenAvailable();
if (!available) process.stderr.write(`[data-engine golden] ${SKIP_MESSAGE}\n`);

const sum = <T>(rows: readonly T[], f: (r: T) => number): number =>
  rows.reduce((s, r) => s + f(r), 0);
const hulls = new Set(['S.040', 'S.041', 'S.042']);
const rem600 = (rows: readonly FactAssignment[]): number =>
  r2(
    sum(
      rows.filter((r) => r.isSixHundreds && hulls.has(r.project)),
      (r) => r.remainingHrs,
    ),
  );

describe.skipIf(!available)(
  `P6 exports and Rebalancing workbook golden${available ? '' : ` – ${SKIP_MESSAGE}`}`,
  () => {
    // describe bodies run during collection even when skipped: keep top-level access null-safe
    const g = (available ? loadGolden() : { timings: [], bundles: [] }) as ReturnType<
      typeof loadGolden
    >;
    const reb = g.rebalancing?.bundle as DatasetBundle;
    const q2 = g.queryAssignments?.bundle as DatasetBundle;
    const q3 = g.queryHistory?.bundle as DatasetBundle;
    const p6data = reb?.tables.fact_assignment as FactAssignment[];
    const p6hist = reb?.tables.fact_history as FactHistory[];
    const profile = golden<{
      keyFacts: Record<string, number | string>;
      diffAssignments: {
        totals: Record<string, { budget: number; actual: number; remaining: number }>;
      };
      diffHistory: { totals: Record<string, { hours: number; activitiesWorked: number }> };
      wbs: Record<
        string,
        { depthLevels_projectAsOneLevel: Record<string, number>; level3_top: [string, number][] }
      >;
      projects: { canonicalGroups: Record<string, string[]> };
      checksHistory: Record<
        string,
        {
          'H-01_negative': { rows: number; rows6: number };
          'H-02_afterDataDate': { rows: number; hours: number };
          'H-03_calendar': { missingWeeks: string[] };
        }
      >;
    }>('p6-profile.json');

    it('parses all three workbooks within the 3 s budget', () => {
      const total = g.timings.reduce((s, t) => s + t.ms, 0);
      process.stderr.write(
        `[data-engine golden] parse times: ${g.timings.map((t) => `${t.file} ${t.ms.toFixed(0)} ms`).join('; ')}; total ${total.toFixed(0)} ms\n`,
      );
      expect(g.timings).toHaveLength(3);
      expect(total).toBeLessThan(3000 * BUDGET_FACTOR);
    });

    it('detects the kinds by headers and table names (never the file name)', () => {
      expect(reb.meta.kind).toBe('rebalancing-workbook');
      expect(reb.meta.detection.tableNames).toEqual(['Query2', 'Query3']);
      expect(q2.meta.kind).toBe('p6-assignments');
      expect(q3.meta.kind).toBe('p6-history');
      expect(q2.meta.detection.matchedSheets).toEqual(['Query2']);
      expect(q3.meta.detection.matchedSheets).toEqual(['Query3']);
    });

    it('reads the documented row counts 18,528 / 18,560 / 26,823 / 27,495', () => {
      expect(q2.tables.fact_assignment).toHaveLength(18528);
      expect(p6data).toHaveLength(18560);
      expect(q3.tables.fact_history).toHaveLength(26823);
      expect(p6hist).toHaveLength(27495);
      expect(p6data.length).toBe(profile.keyFacts.p6DataRows);
    });

    it('keeps totals, the data date and the 600s remaining hours (2,163,851.39)', () => {
      for (const [name, rows] of [
        ['P6_Data', p6data],
        ['Query2', q2.tables.fact_assignment!],
      ] as const) {
        const t = profile.diffAssignments.totals[name]!;
        expect(r2(sum(rows, (r) => r.budgetHrs))).toBe(t.budget);
        expect(r2(sum(rows, (r) => r.actualHrs))).toBe(t.actual);
        expect(r2(sum(rows, (r) => r.remainingHrs))).toBe(t.remaining);
      }
      expect(rem600(p6data)).toBe(2163851.39);
      expect(rem600(q2.tables.fact_assignment!)).toBe(2249579.43);
      expect(reb.meta.dataDate).toBe('2026-11-15');
      expect(q2.meta.dataDate).toBe('2026-11-15');
      expect(new Set(p6data.map((r) => r.dataDate))).toEqual(new Set([46341]));
      for (const [name, rows] of [
        ['P6_History', p6hist],
        ['Query3', q3.tables.fact_history!],
      ] as const) {
        const t = profile.diffHistory.totals[name]!;
        expect(r2(sum(rows, (r) => r.actualHrs))).toBe(t.hours);
        expect(sum(rows, (r) => r.activitiesWorked)).toBe(t.activitiesWorked);
      }
    });

    it('derives isOverdue by calendar day (3,581 rows; Query2 3,635) and the first-week share 6.885 %', () => {
      expect(p6data.filter((r) => r.isOverdue)).toHaveLength(3581);
      expect(q2.tables.fact_assignment!.filter((r) => r.isOverdue)).toHaveLength(3635);
      const ip = p6data.filter((r) => r.status === 'In Progress');
      expect(ip.filter((r) => r.isOverdue)).toHaveLength(848);
      expect(p6data.filter((r) => r.status === 'Not Started' && r.isOverdue)).toHaveLength(2733);
      const scope = p6data.filter((r) => r.isSixHundreds && hulls.has(r.project));
      const share =
        sum(
          scope.filter((r) => r.isFirstWeek),
          (r) => r.remainingHrs,
        ) / sum(scope, (r) => r.remainingHrs);
      expect(share).toBeCloseTo(
        profile.keyFacts.shareFirstWeek_RFbeforePlanStartPlus7 as number,
        5,
      );
    });

    it('derives eac, growth, float weeks, family, departments and bracket codes', () => {
      const st: Record<string, number> = {};
      for (const r of p6data) st[r.status] = (st[r.status] ?? 0) + 1;
      expect(st).toEqual({ 'Not Started': 9690, Completed: 8017, 'In Progress': 853 });
      for (const r of p6data.slice(0, 500)) {
        expect(r.eac).toBeCloseTo(r.actualHrs + r.remainingHrs, 9);
        if (r.budgetHrs === 0) expect(r.growthPct).toBeNull();
        expect(r.family).toBe(r.team.slice(0, 2));
        if (r.totalFloatHrs === null) expect(r.floatWeeks).toBeNull();
      }
      expect(p6data.filter((r) => r.calendarHrsPerWeek === 48).every((r) => r.team === '671')).toBe(
        true,
      );
      const r671 = p6data.find((r) => r.team === '671' && r.totalFloatHrs !== null)!;
      expect(r671.floatWeeks).toBeCloseTo(r671.totalFloatHrs! / 48, 9);
      expect(p6data.filter((r) => r.nameBracketCode !== null)).toHaveLength(12081);
      expect(p6data.filter((r) => r.isDepartmentCode)).toHaveLength(35);
      expect(p6data.filter((r) => r.department === null)).toHaveLength(5);
      expect(
        p6data.every((r) => typeof r.team === 'string' && typeof r.activityId === 'string'),
      ).toBe(true);
      expect(
        p6data.filter(
          (r) => r.department !== null && r.department !== r.expectedDepartment && r.isSixHundreds,
        ),
      ).toHaveLength(11);
    });

    it('splits WBS paths after the project prefix (depth 6 for 18,535 rows; level 3 BLK / ZOO / Z01 …)', () => {
      const depth: Record<string, number> = {};
      const l3: Record<string, number> = {};
      for (const r of p6data) {
        depth[r.wbsLevels.length] = (depth[r.wbsLevels.length] ?? 0) + 1;
        if (r.wbsLevels[2]) l3[r.wbsLevels[2]] = (l3[r.wbsLevels[2]] ?? 0) + 1;
        expect(r.wbsLevels[0]).toBe(r.project);
      }
      expect(depth).toEqual(profile.wbs.P6_Data!.depthLevels_projectAsOneLevel);
      expect(Object.entries(l3).sort((a, b) => b[1] - a[1])).toEqual(
        profile.wbs.P6_Data!.level3_top,
      );
      const wbs = reb.tables.dim_wbs!;
      expect(wbs.filter((w) => w.depth === 1).map((w) => w.path)).toEqual([
        'S.040',
        'S.041',
        'S.042',
      ]);
      expect(sum(wbs, (w) => w.assignmentCount)).toBe(18560);
    });

    it('decodes dates by column even without a date number format', () => {
      expect(
        reb.report.warnings.find(
          (w) => w.code === 'date-without-format' && w.message.startsWith('P6_Data'),
        )?.count,
      ).toBe(32 * 8);
      expect(
        reb.report.warnings.find(
          (w) => w.code === 'date-without-format' && w.message.startsWith('P6_History'),
        )?.count,
      ).toBe(672 * 2);
      const last = p6data[p6data.length - 1]!;
      expect(last.plannedStart).toBeGreaterThan(45000);
      const periods = new Set(p6hist.map((r) => r.periodStart));
      expect(periods.size).toBe(154);
      expect(
        [...periods].every((s) => new Date(Date.UTC(1899, 11, 30) + s * 864e5).getUTCDay() === 1),
      ).toBe(true);
      expect(
        p6hist.every(
          (r) =>
            r.periodEnd === r.periodStart + 6 && r.periodName === serialToIsoDate(r.periodStart),
        ),
      ).toBe(true);
    });

    it('flags history after the data date (410 rows / 271,786 h; Query3 262 / 172,767.75 h) and the 4 missing weeks', () => {
      const after = (rows: readonly FactHistory[]) => rows.filter((r) => r.isAfterDataDate);
      const h02 = profile.checksHistory.P6_History!['H-02_afterDataDate'];
      expect(after(p6hist)).toHaveLength(h02.rows);
      expect(r2(sum(after(p6hist), (r) => r.actualHrs))).toBe(h02.hours);
      expect(after(q3.tables.fact_history!)).toHaveLength(262);
      expect(r2(sum(after(q3.tables.fact_history!), (r) => r.actualHrs))).toBe(172767.75);
      const weeks = new Set(p6hist.map((r) => r.isoWeek));
      const dims = reb.tables.dim_week
        .map((w) => w.key)
        .filter((k) => k >= '2023-W49' && k <= '2026-W50');
      const missing = dims
        .filter((k) => !weeks.has(k))
        .map((k) => reb.tables.dim_week.find((w) => w.key === k)!.monday);
      expect(missing).toEqual(profile.checksHistory.P6_History!['H-03_calendar'].missingWeeks);
      const h01 = profile.checksHistory.P6_History!['H-01_negative'];
      expect(p6hist.filter((r) => r.actualHrs < 0)).toHaveLength(h01.rows);
      expect(p6hist.filter((r) => r.actualHrs < 0 && r.isSixHundreds)).toHaveLength(h01.rows6);
      const dept = p6hist.filter((r) => r.isDepartmentCode);
      expect(dept).toHaveLength(3181);
      expect(r2(sum(dept, (r) => r.actualHrs))).toBe(583138.8);
    });

    it('canonicalises project codes per research B §6 and detects content duplicates', () => {
      const projects = reb.tables.dim_project;
      const groups: Record<string, string[]> = {};
      for (const p of projects) for (const a of p.aliases) (groups[p.canonical] ??= []).push(a);
      for (const k of Object.keys(groups)) groups[k]!.sort();
      const expected = profile.projects.canonicalGroups;
      for (const k of Object.keys(expected)) expected[k]!.sort();
      expect(groups).toEqual(expected);
      const byRaw = (raw: string) => projects.find((p) => p.aliases.includes(raw))!;
      expect(byRaw('S.041-1')).toMatchObject({
        isCopy: true,
        copyKind: 'copy',
        duplicateOf: 'S.041',
      });
      expect(byRaw('S.037-JJS SIM')).toMatchObject({ copyKind: 'what-if', duplicateOf: 'S.037' });
      expect(byRaw('038 - IMS - 12/25')).toMatchObject({
        canonical: 'S038',
        copyKind: 'snapshot-ims',
      });
      expect(byRaw('S.040 - REV 3 - 01/25')).toMatchObject({ copyKind: 'snapshot-revision' });
      expect(byRaw('S.040-Prefab')).toMatchObject({ copyKind: 'partial' });
      expect(byRaw('ST01')).toMatchObject({
        isCopy: true,
        copyOf: 'T120',
        duplicateOf: 'T.120',
        classificationSource: 'content',
      });
      expect(byRaw('ST02')).toMatchObject({
        isCopy: false,
        duplicateOf: 'T.121',
        isCountedHull: true,
      });
      expect(byRaw('T.121')).toMatchObject({ isCopy: false, duplicateOf: 'ST02' });
      expect(byRaw('T.120')).toMatchObject({ isCopy: false, isCountedHull: true });
      expect(byRaw('T.120').duplicateOf).toBeUndefined();
      const counted = new Set(p6hist.filter((r) => r.isCountedHull).map((r) => r.project));
      expect([...counted].sort()).toEqual([...reb.tables.rebalancing_inputs!.countedHulls].sort());
      expect(
        p6hist
          .filter((r) => r.project === 'S.041-1')
          .every((r) => r.isCopy && r.duplicateOf === 'S.041'),
      ).toBe(true);
    });

    it('reads the Rebalancing Inputs exactly as the dictionary records them', () => {
      const i = reb.tables.rebalancing_inputs!;
      expect(i.projects).toEqual([
        { code: 'S.040', priority: 1, milestone: '2027-03-31' },
        { code: 'S.041', priority: 2, milestone: '2027-09-30' },
        { code: 'S.042', priority: 3, milestone: '2028-02-29' },
      ]);
      expect(i).toMatchObject({
        priorityCheck: 'OK',
        marginMethod: 'Blend',
        customMargin: 0.15,
        historicalFloor: 0,
        historicalCap: 0.4,
        applyTo: 'All remaining work',
        historicalOverrunCached: 0.16516613427259985,
        marginInUseCached: 0.15758306713629994,
        capacityBasis: 'Best 13-week average',
        manualCapacity: null,
        capacityFactor: 1,
        reservedForOtherHulls: 4000,
        stdHoursPerWeek: 40,
        capacityInUseCached: 76379.83769230769,
        demandBasis: 'P6 dates',
        curve: 'Bell',
        bellSigma: 0.2,
        targetCompletionDate: '2028-04-30',
        chartFamily: '67',
        dataDateCached: '2026-11-15',
        planStartCached: '2026-11-16',
        targetQuarterIndexCached: 7,
        excludedTeams: ['607', '655'],
        teamsToWatch: [
          '671',
          '672',
          '673',
          '651',
          '653',
          '654',
          '617',
          '646',
          '618',
          '698',
          '697',
          '645',
        ],
      });
      expect(i.countedHulls).toEqual([
        'S.033',
        'S.034',
        'S.035',
        'S.036',
        'S.037',
        'S.038',
        'S.040',
        'S.041',
        'S.042',
        'ST02',
        'T.120',
        'T.121',
      ]);
      expect(i.tradeFamilies.map((f) => `${f.code} ${f.name}`)).toEqual([
        '60 Production general',
        '61 Outfitting',
        '62 Engine room',
        '63 Prefab',
        '64 Section assembly',
        '65 Hull erection',
        '66 Shop outfitting',
        '67 Paint',
        '68 Test & commissioning',
        '69 Field support',
      ]);
    });

    it('maps the canonical tables to RebalanceData and keeps uploads side by side in the engine', () => {
      const engine = new DataEngine();
      engine.addDatasets([g.rebalancing!, g.queryAssignments!, g.queryHistory!]);
      const data = engine.toRebalanceData(reb.meta.id);
      expect(data.assignments).toHaveLength(18560);
      expect(data.history).toHaveLength(27495);
      expect(data.assignments.every((a) => a.teamStoredAsText !== false)).toBe(true);
      const first = data.assignments.find((a) => a.remainingStart !== null)!;
      expect(first.remainingStart! % 1).toBeCloseTo(0.25, 9);
      const fromQueries = engine.toRebalanceData(q2.meta.id);
      expect(fromQueries.history).toHaveLength(26823);
      // week-over-week: the two pulls coexist and can be compared in one query
      const res = engine.querySync({
        datasetIds: [reb.meta.id, q2.meta.id],
        table: 'fact_assignment',
        filters: [
          { id: 'f', kind: 'values', field: 'isSixHundreds', mode: 'include', values: [true] },
        ],
        groupBy: [{ field: 'dataset' }],
        measures: [{ as: 'remaining', agg: 'sum', field: 'remaining' }],
      });
      const byDs = Object.fromEntries(
        (res.columns[0] as string[]).map((d, k) => [d, (res.columns[1] as Float64Array)[k]!]),
      );
      expect(r2(byDs[reb.meta.id]!)).toBe(
        r2(
          sum(
            p6data.filter((r) => r.isSixHundreds),
            (r) => r.remainingHrs,
          ),
        ),
      );
      expect(Object.keys(byDs)).toHaveLength(2);
    });

    it('computes growth vs budget hours-weighted and sorts team codes numerically (QA CM-01, CM-15)', () => {
      const engine = new DataEngine();
      engine.addDatasets([g.queryAssignments!]);
      const res = engine.querySync({
        datasetIds: [q2.meta.id],
        table: 'fact_assignment',
        filters: [],
        groupBy: [{ field: 'team' }],
        // A "sum" of the ratio measure is still the ratio of sums.
        measures: [
          { as: 'g', agg: 'sum', field: 'growthPct' },
          { as: 'h', agg: 'sum', field: 'growthHrs' },
        ],
      });
      const teams = res.columns[0] as string[];
      const at = (t: string, k: number): number => (res.columns[k] as Float64Array)[teams.indexOf(t)]!;
      // QA log: team 613 hours-weighted growth +25.4 %, team 632 EAC − budget = +16,908 h.
      expect(at('613', 1)).toBeCloseTo(0.2536, 4);
      expect(Math.round(at('632', 2))).toBe(16908);
      expect(res.fields[1]).toMatchObject({ unit: 'fraction', sourceField: 'growthPct' });
      // Natural order: every 3-digit team before the 4-digit department-level codes.
      expect(teams.indexOf('755')).toBeLessThan(teams.indexOf('6100'));
      expect(teams.slice(-7)).toEqual(['6100', '6300', '6400', '6500', '6600', '6700', '6900']);
    });
  },
);
