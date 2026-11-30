import { describe, expect, it } from 'vitest';
import { asgBundle, histBundle, type HistIn } from './adapter';
import { keys, run } from './helpers';
import {
  capacityBasis,
  duplicatePairs,
  exactDuplicates,
  histEndOf,
  spikeReversals,
} from '../src/history';
import { historyRow } from './adapter';

const MON = 46342; // Mon 16 Nov 2026 (first period after the data date 46341)
const wk = (n: number): number => MON - 7 * n; // n weeks before
const h = (
  rows: HistIn[],
  id = 'hist',
  file = 'hist.xlsx',
  at = '2026-11-30T00:00:00Z',
): ReturnType<typeof histBundle> => histBundle(rows, id, file, at);

describe('not enough data without history', () => {
  it.each([
    'H-01',
    'H-02',
    'H-03',
    'H-04',
    'H-05',
    'H-06',
    'H-07',
    'H-08',
    'H-09',
    'H-10',
    'H-11',
    'H-12',
    'H-13',
    'H-14',
  ])('%s', (id) => {
    expect(run(id, []).status).toBe('not-enough-data');
  });
});

describe('H-01 negative hours', () => {
  it('info per project; review when a single row is below −5,000 h (boundary)', () => {
    const r = run('H-01', [
      h([
        { periodStart: wk(1), actualHrs: -5000 },
        { periodStart: wk(2), actualHrs: -5000.01, project: 'S.038' },
        { periodStart: wk(1), actualHrs: 5, team: '711' },
        { periodStart: wk(3), actualHrs: -1, team: '711', project: 'S.041-1' },
      ]),
    ]);
    expect(r.findings.map((f) => [f.entity.key, f.severity])).toEqual([
      ['S.038', 'review'],
      ['S.040', 'info'],
      ['S.041-1', 'info'],
    ]);
    expect(r.counts).toMatchObject({ rows: 3, rows6: 2, countedRows: 2, min: -5000.01 });
    expect(r.findings[1]!.message).toContain('netted into the weekly totals');
  });
});

describe('H-02 periods after the data date', () => {
  it('uses the assignment data date, else the rows’ flag', () => {
    const hist = h([
      { periodStart: MON, actualHrs: 10 },
      { periodStart: MON + 7, actualHrs: 5, team: '711' },
      { periodStart: wk(1), actualHrs: 3 },
    ]);
    const r = run('H-02', [hist]);
    expect(r.counts).toMatchObject({ periods: 2, rows: 2, hours: 15, rows6: 1, hours6: 10 });
    const asg = asgBundle([{ dataDate: MON + 3 }], 'asg', 'hist.xlsx');
    expect(run('H-02', [hist, asg]).counts.periods).toBe(1);
  });
});

describe('H-03 calendar integrity', () => {
  it('missing Mondays are review; malformed periods high', () => {
    const r = run('H-03', [
      h([
        { periodStart: wk(3), actualHrs: 1 },
        { periodStart: wk(1), actualHrs: 1 },
        { periodStart: wk(0), actualHrs: 1, periodEnd: MON + 5, periodName: 'x' },
      ]),
    ]);
    expect(r.counts).toMatchObject({
      expectedWeeks: 4,
      presentWeeks: 3,
      missingWeeks: 1,
      malformedRows: 1,
    });
    expect(r.findings.map((f) => [f.entity.key, f.severity])).toEqual([
      ['missing:2026-11-02', 'review'],
      ['malformed:2026-11-16', 'high'],
    ]);
  });
});

describe('H-04 not counted / copies', () => {
  it('recent 600s hours on projects not counted, and exact-duplicate projects', () => {
    const base: HistIn[] = [1, 2, 3, 4].map((i) => ({
      periodStart: wk(i),
      actualHrs: 10 * i,
      team: '612',
    }));
    const rows: HistIn[] = [
      ...base,
      ...base.map((r) => ({ ...r, project: 'S.040aa-1' })),
      { project: 'S.040aa-1', periodStart: wk(40), actualHrs: 999 },
      { project: 'S.040-Prefab', periodStart: wk(2), actualHrs: 0 },
    ];
    const r = run('H-04', [h(rows)]);
    expect(r.counts).toMatchObject({
      recentHoursNotCounted: 100,
      allTimeHoursNotCounted: 1099,
      copies: 1,
    });
    expect(r.findings.map((f) => [f.entity.key, f.severity])).toEqual([
      ['notCounted:S.040aa-1', 'info'],
      ['copy:S.040', 'review'],
    ]);
    expect(run('H-04', [h(rows)], { duplicateShare: 0.8 }).counts.copies).toBe(2);
    const d = exactDuplicates(rows.map((x) => historyRow(x)));
    expect(d[0]).toMatchObject({ project: 'S.040', bestMatch: 'S.040aa-1', share: 1, rows: 4 });
  });
});

describe('H-05 spike and reversal', () => {
  it('spikeReversals: spike > 2 × median of the previous weeks, reversal within 2 weeks', () => {
    const v = [10, 10, 10, 10, 30, 0, -12, 10, 25, 10, 10];
    const r = spikeReversals(v, 2, 2, 4);
    expect(r.spikes).toBe(2);
    expect(r.events).toEqual([{ index: 4, spike: 30, median: 10, reversal: -12 }]);
    expect(spikeReversals([0, 0, 0, 50], 2, 2, 3).spikes).toBe(0);
  });
  it('per project × team and per team series of counted 600s history', () => {
    const vals = [10, 10, 10, 10, 10, 10, 10, 10, 10, 10, 10, 10, 10, 40, -20, 10];
    const rows = vals.map((v, i) => ({ periodStart: wk(15 - i), actualHrs: v }));
    const r = run('H-05', [h(rows)]);
    expect(r.counts).toEqual({
      findings: 2,
      seriesSpikes: 1,
      seriesEvents: 1,
      teamSpikes: 1,
      teamEvents: 1,
    });
    expect(r.findings[0]!.message).toContain(
      'booked 40 h, over 2× the 13-week median 10 h, and -20 h were reversed within 2 week(s).',
    );
    expect(run('H-05', [h(rows)], { multiple: 4 }).findings).toEqual([]);
  });
});

describe('H-06 department-level codes / H-07 hours per activity', () => {
  it('H-06 info per 6x00 code; high when a row equals its family sum', () => {
    const r = run('H-06', [
      h([
        { team: '6100', periodStart: wk(1), actualHrs: 30 },
        { team: '612', periodStart: wk(1), actualHrs: 10 },
        { team: '613', periodStart: wk(1), actualHrs: 20 },
        { team: '6300', periodStart: wk(1), actualHrs: 5 },
      ]),
    ]);
    expect(r.findings.map((f) => [f.entity.key, f.severity])).toEqual([
      ['6100', 'high'],
      ['6300', 'info'],
    ]);
    expect(r.counts).toMatchObject({ codes: 2, rows: 2, rollupMatches: 1 });
  });
  it('H-07 log-scale modified z within teams of ≥ 10 rows', () => {
    const rows: HistIn[] = Array.from({ length: 12 }, (_v, i) => ({
      periodStart: wk(i),
      actualHrs: i % 2 ? 100 : 120,
      activitiesWorked: 1,
    }));
    rows.push({ periodStart: wk(20), actualHrs: 5000, activitiesWorked: 1 });
    const r = run('H-07', [h(rows)]);
    expect(r.counts.outliers).toBe(1);
    expect(run('H-07', [h(rows)], { minRows: 20 }).findings).toEqual([]);
    expect(run('H-07', [h(rows.map((x) => ({ ...x, actualHrs: 100 })))]).findings).toEqual([]);
  });
});

describe('H-08 counted hull duplicates another hull', () => {
  const s040 = [1, 2, 3, 4, 5].map((i) => ({
    project: 'S.040',
    periodStart: wk(i),
    actualHrs: 10 * i,
  }));
  it('high when both are counted, review when one is; share is the all-rows share', () => {
    const rows: HistIn[] = [
      ...s040,
      ...s040.slice(0, 4).map((r) => ({ ...r, project: 'T.120' })),
      ...s040.map((r) => ({ ...r, project: 'S.040aa-1' })),
    ];
    const r = run('H-08', [h(rows)]);
    expect(r.findings.map((f) => [f.entity.key, f.severity, f.values.share])).toEqual([
      ['T.120~S.040aa-1', 'review', 1],
      ['S.040aa-1~S.040', 'review', 1],
      ['T.120~S.040', 'high', 1],
    ]);
    expect(r.findings[2]!.message).toContain('T.120 duplicates 100.00% of its rows in S.040');
    expect(r.findings[2]!.message).toContain('double counting');
    expect(r.findings[1]!.message).toContain('; S.040 is counted in capacity.');
    expect(r.findings[1]!.message).toMatch(/^S.040aa-1 duplicates/);
    expect(
      duplicatePairs(
        rows.map((x) => historyRow(x)),
        0.95,
        true,
      ).map((d) => d.a),
    ).toEqual(['T.120', 'S.040aa-1', 'T.120']);
    expect(
      duplicatePairs(
        rows.map((x) => historyRow(x)),
        0.95,
        false,
      ),
    ).toHaveLength(3);
  });
  it('pairs where neither is counted are skipped', () => {
    expect(
      run('H-08', [
        h([
          { project: 'X.1', periodStart: wk(1), actualHrs: 1 },
          { project: 'X.1-1', periodStart: wk(1), actualHrs: 1 },
        ]),
      ]).findings,
    ).toEqual([]);
  });
});

describe('H-09 / H-10 between two history uploads', () => {
  const a = h(
    [
      { project: 'S.040', periodStart: wk(2), actualHrs: 5 },
      { project: 'S.040', periodStart: wk(1), actualHrs: 5 },
    ],
    'q3',
    'q.xlsx',
    '2026-11-20T00:00:00Z',
  );
  const b = h(
    [
      { project: 'S.040', periodStart: wk(1), actualHrs: 5 },
      { project: 'S.041-1', periodStart: wk(0), actualHrs: 7 },
    ],
    'ph',
    'm.xlsx',
    '2026-11-30T00:00:00Z',
  );
  it('H-09 new and removed projects', () => {
    const r = run('H-09', [b, a]);
    expect(keys(r)).toEqual(['new:S.041-1']);
  });
  it('H-10 dropped and added weeks', () => {
    const r = run('H-10', [a, b]);
    expect(r.findings.map((f) => f.message)).toEqual([
      'Week 2026-11-02 was dropped between q3 and ph (1 rows, 5 h).',
      'Week 2026-11-16 was added between q3 and ph (1 rows, 7 h).',
    ]);
    expect(run('H-10', [a]).status).toBe('not-enough-data');
    expect(run('H-09', [a]).status).toBe('not-enough-data');
  });
});

describe('H-11 / H-12 / H-13 / H-14', () => {
  it('H-11 zero-hour rows with activities', () => {
    expect(
      run('H-11', [
        h([
          { periodStart: wk(1), actualHrs: 0, activitiesWorked: 2 },
          { periodStart: wk(2), actualHrs: 1 },
        ]),
      ]).value,
    ).toBe(1);
  });
  it('H-12 periods on or after first period + window', () => {
    const r = run(
      'H-12',
      [
        h([
          { periodStart: wk(10), actualHrs: 1 },
          { periodStart: wk(8), actualHrs: 2 },
          { periodStart: wk(7), actualHrs: 3 },
        ]),
      ],
      { windowWeeks: 2 },
    );
    expect(r.findings.map((f) => f.entity.key)).toEqual(['2026-09-21', '2026-09-28']);
  });
  it('H-13 In Scope ⇔ project of the assignment upload', () => {
    const hist = h([
      { project: 'S.040', periodStart: wk(1), actualHrs: 1 },
      { project: 'S.036', projectGroup: 'In Scope', periodStart: wk(1), actualHrs: 1 },
      { project: 'S.041', projectGroup: 'Other Project', periodStart: wk(1), actualHrs: 1 },
    ]);
    const asg = asgBundle([{ project: 'S.040' }, { project: 'S.041' }]);
    expect(keys(run('H-13', [hist, asg]))).toEqual(['S.036', 'S.041']);
    expect(run('H-13', [hist]).status).toBe('not-enough-data');
  });
  it('H-14 capacity swing per counted hull', () => {
    const rows: HistIn[] = [];
    for (let i = 0; i < 30; i++)
      rows.push({ project: 'S.040', periodStart: wk(i), actualHrs: 100 });
    rows.push({ project: 'T.120', periodStart: wk(50), actualHrs: 13 * 50 });
    rows.push({ project: 'S.041', periodStart: wk(0), actualHrs: 5 });
    const end = histEndOf(rows.map((x) => historyRow(x)));
    expect(end).toBe(MON);
    const base = capacityBasis(
      rows.map((x) => historyRow(x)),
      end,
      () => true,
    );
    expect(base.recent26).toBeCloseTo((26 * 100 + 5) / 26);
    const r = run('H-14', [h(rows)]);
    expect(r.findings.map((f) => f.entity.key)).toEqual([
      'S.040:Best 13-week',
      'S.040:Recent 26-week',
    ]);
    expect(run('H-14', [h([{ project: 'X.1', periodStart: wk(1), actualHrs: 1 }])]).status).toBe(
      'not-enough-data',
    );
  });
});
