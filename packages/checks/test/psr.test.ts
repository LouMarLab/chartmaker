import { describe, expect, it } from 'vitest';
import { pvaBundle, psrBundle, type PsrIn } from './adapter';
import { keys, run, wsRows } from './helpers';
import { calendarOf, excludedFromYardTotal } from '../src/psr';
import { runCheck } from '../src';

const code = (report: number, c: string, p: Partial<PsrIn> = {}): PsrIn => ({
  report,
  ship: 'S040',
  code: c,
  nodeKey: `C6/G61/${c}`,
  parentKey: 'C6/G61',
  ...p,
});

describe('not enough data without PSR rows', () => {
  it.each(['PVA-18', 'PVA-19', 'PVA-20', 'PVA-21', 'PVA-25', 'PVA-34', 'PVA-35', 'PVA-36'])(
    '%s',
    (id) => {
      expect(run(id, []).status).toBe('not-enough-data');
    },
  );
});

describe('PVA-18 PSR roll-up', () => {
  const page = (g: number, yt: number): PsrIn[] => [
    {
      report: 1,
      ship: 'S040',
      level: 'Yard Total',
      nodeKey: 'YT',
      parentKey: null,
      periodActual: yt,
    },
    {
      report: 1,
      ship: 'S040',
      level: 'Category',
      categoryNo: '6',
      category: 'PRODUCTION TOTAL (DIRECT)',
      nodeKey: 'C6',
      parentKey: 'YT',
      periodActual: 30,
    },
    {
      report: 1,
      ship: 'S040',
      level: 'Category',
      categoryNo: '6',
      category: 'PRODUCTION TOTAL (INDIRECT)',
      nodeKey: 'C6I',
      parentKey: 'YT',
      periodActual: 500,
    },
    {
      report: 1,
      ship: 'S040',
      level: 'Category',
      categoryNo: '7',
      category: 'FIXED PRICE LABOR CONTRACTS',
      nodeKey: 'C7',
      parentKey: 'YT',
      periodActual: 900,
    },
    {
      report: 1,
      ship: 'S040',
      level: 'Group',
      groupNo: '61',
      nodeKey: 'C6/G61',
      parentKey: 'C6',
      periodActual: g,
    },
    code(1, '612', { periodActual: 10 }),
    code(1, '613', { periodActual: 20 }),
  ];
  it('Yard Total excludes fixed-price and indirect categories; exact roll-ups are ok', () => {
    expect(excludedFromYardTotal('FIXED PRICE LABOR CONTRACTS')).toBe(true);
    expect(excludedFromYardTotal('PRODUCTION TOTAL (INDIRECT)')).toBe(true);
    expect(excludedFromYardTotal('PRODUCTION TOTAL (DIRECT)')).toBe(false);
    expect(excludedFromYardTotal(null)).toBe(false);
    const r = run('PVA-18', [psrBundle(page(30, 30))]);
    expect(r.status).toBe('ok');
    expect(r.counts.ok).toBe(3);
  });
  it('1 h < diff ≤ 3 h is info; > 3 h is review (tolerance boundary)', () => {
    expect(run('PVA-18', [psrBundle(page(31, 30))]).counts.ok).toBe(3);
    const r = run('PVA-18', [psrBundle(page(33, 30))]);
    expect(r.findings.map((f) => [f.entity.key, f.severity])).toEqual([
      ['S040:C6:periodActual', 'info'],
      ['S040:C6/G61:periodActual', 'info'],
    ]);
    const r2 = run('PVA-18', [psrBundle(page(30, 34))]);
    expect(r2.findings.map((f) => [f.entity.key, f.severity])).toEqual([
      ['S040:YT:periodActual', 'review'],
    ]);
    expect(r2.findings[0]!.message).toContain(
      'Period Actual differs from the sum of its children in 1 report(s) (max 4 h',
    );
  });
});

describe('PVA-19 period vs cumulative', () => {
  it('Period(w) ≈ Overall(w) − Overall(w − 1) within 1 h', () => {
    const rows = [
      code(1, '612', {
        overallActual: 10,
        overallProgress: 10,
        periodActual: 10,
        periodProgress: 10,
      }),
      code(2, '612', {
        overallActual: 25,
        overallProgress: 21,
        periodActual: 15,
        periodProgress: 11,
      }),
      code(3, '612', {
        overallActual: 30,
        overallProgress: 40,
        periodActual: 9,
        periodProgress: 19,
      }),
      code(5, '612', {
        overallActual: 99,
        overallProgress: 99,
        periodActual: 1,
        periodProgress: 1,
      }),
    ];
    const r = run('PVA-19', [psrBundle(rows)]);
    expect(r.counts).toMatchObject({
      progressOk: 2,
      progressOff: 0,
      actualOk: 1,
      actualOff: 1,
      actualOffBy3: 1,
    });
    expect(r.findings[0]!.message).toContain('report 3 Actual 9 vs Δ 5');
    expect(run('PVA-19', [psrBundle(rows)], { tolerance: 4 }).status).toBe('ok');
  });
});

describe('PVA-20 Prod % and % Comp', () => {
  it('Prod % within 0.1 points; % Comp decreasing (blank skipped) or above 100', () => {
    const rows = [
      code(1, '612', {
        overallActual: 30,
        overallProgress: 10,
        overallProdPct: 33.3,
        pctComplete: 50,
      }),
      code(2, '612', {
        periodActual: 30,
        periodProgress: 10,
        periodProdPct: 33.5,
        pctComplete: null,
      }),
      code(3, '612', { pctComplete: 40 }),
      code(4, '612', { pctComplete: 101 }),
      code(1, '613', { overallActual: 0, overallProgress: 10, overallProdPct: 5 }),
    ];
    const r = run('PVA-20', [psrBundle(rows)]);
    expect(r.counts).toEqual({
      findings: 1,
      overallProdOk: 1,
      overallProdOff: 0,
      periodProdOk: 0,
      periodProdOff: 1,
      pctCompDecreases: 1,
      pctCompOver100: 1,
    });
    expect(r.findings[0]!.severity).toBe('review');
    expect(r.findings[0]!.message).toContain(
      '% Comp decreases in report(s) 3; % Comp above 100 in report(s) 4; 1 Prod % value(s)',
    );
    const info = run('PVA-20', [
      psrBundle([code(1, '612', { periodActual: 30, periodProgress: 10, periodProdPct: 40 })]),
    ]);
    expect(info.findings[0]!.severity).toBe('info');
  });
});

describe('PVA-21 report-week calendar', () => {
  it('missing reports, repeated weeks, combined weeks, late and unusual dates, row conflicts', () => {
    const b = psrBundle([
      code(1, '612', { reportDate: '2026-01-06' }),
      code(2, '612', { reportDate: '2026-01-13' }),
      code(2, '613', { reportDate: '2026-01-14' }),
      code(4, '612', { reportDate: '2026-02-02' }),
    ]);
    b.structure.pva = {
      blocks: [],
      kpiCells: [],
      reportCalendar: [
        {
          reportIndex: 1,
          reportWeekLabel: '2552 - 2601',
          isoWeeks: ['2025-W52', '2026-W01'],
          reportDate: '2026-01-06',
          sourceRef: { fileName: 'p', sheet: 'Raw Data (Parsed)', cell: 'AD2' },
        },
        {
          reportIndex: 2,
          reportWeekLabel: '2602',
          isoWeeks: ['2026-W02'],
          reportDate: '2026-01-13',
          sourceRef: { fileName: 'p', sheet: 'Raw Data (Parsed)', cell: 'AD3' },
        },
        {
          reportIndex: 4,
          reportWeekLabel: '2602',
          isoWeeks: ['2026-W02', '2026-W04'],
          reportDate: '2026-02-02',
          sourceRef: { fileName: 'p', sheet: 'Raw Data (Parsed)', cell: 'AD4' },
        },
      ],
    };
    const r = run('PVA-21', [b]);
    expect(r.findings.map((f) => [f.entity.key, f.severity])).toEqual([
      ['report:3:missing', 'high'],
      ['report:1:combined', 'info'],
      ['week:2026-W02', 'high'],
      ['report:4:combined', 'info'],
      ['report:4:late', 'info'],
      ['report:4:weekday', 'info'],
      ['report:2:conflict', 'review'],
    ]);
    expect(r.counts).toMatchObject({
      reports: 3,
      missing: 1,
      repeatedWeeks: 1,
      combined: 2,
      late: 1,
      weekday: 1,
      conflicts: 1,
      'weekday:Tue': 2,
      'weekday:Mon': 1,
    });
    expect(
      run('PVA-21', [b], { maxDaysAfterSunday: 10, expectedWeekdays: ['Mon', 'Tue'] }).counts,
    ).toMatchObject({ late: 0, weekday: 0 });
  });
  it('rebuilds the calendar from the rows when there is no side table', () => {
    const cal = calendarOf(
      psrBundle([
        code(2, '612', { reportDate: null }),
        code(2, '613', { reportDate: '2026-01-13' }),
        code(1, '612'),
      ]),
    );
    expect(cal.map((c) => [c.reportIndex, c.reportDate, c.isoWeeks.length])).toEqual([
      [1, null, 2],
      [2, '2026-01-13', 1],
    ]);
  });
});

describe('PVA-25 name drift / PVA-34 derived / PVA-35 coverage / PVA-36 duplicates', () => {
  it('PVA-25: several PSR descriptions per code and team-sheet titles differing from the PSR', () => {
    const b = pvaBundle(
      wsRows('610', '612', { S040: [[1, 1]] }, { title: '612 - General  Services' }),
      {
        psr: [
          code(1, '612', { description: 'General Services' }),
          code(3, '612', { description: 'Deck Machinery', ship: 'ALL' }),
          code(1, '613', { description: 'Deckhouse' }),
          code(2, '613', { description: null }),
        ],
      },
    );
    const r = run('PVA-25', [b]);
    expect(keys(r)).toEqual(['psr:612', 'title:612']);
    expect(r.findings[0]!.message).toContain(
      '612 carries 2 descriptions in the PSR: General Services (S040; reports 1–1); Deck Machinery (ALL; reports 3–3).',
    );
    expect(r.findings[1]!.message).toBe(
      '612: team-sheet title "General Services" differs from the latest PSR description "Deck Machinery".',
    );
  });
  it('PVA-25 falls back to the team master name history', () => {
    const b = pvaBundle(
      wsRows('610', '612', { S040: [[1, 1]] }, { title: '612 - General Services' }),
      {
        teams: [
          {
            code: '612',
            name: 'GS',
            hasNameDrift: true,
            family: '61',
            department: '6100',
            class: 'Direct',
            isSupervisor: false,
            isDepartmentCode: false,
            comparableForProductivity: true,
            sources: [],
            nameHistory: [
              { name: 'A', source: 'psr-raw', firstSeen: null },
              { name: 'B', source: 'psr-raw', firstSeen: null },
            ],
          },
        ],
      },
    );
    expect(run('PVA-25', [b]).findings[0]!.message).toBe('612 carries 2 names: A; B.');
    // m5: the team-master fallback follows the filter scope (team 999 → nothing in scope; team 612 → kept).
    const outside = runCheck('PVA-25', [b], undefined, [{ id: 'v', kind: 'values', field: 'team', mode: 'include', values: ['999'] }]);
    expect(outside.status).toBe('not-enough-data');
    expect(outside.findings).toHaveLength(0);
    const inside = runCheck('PVA-25', [b], undefined, [{ id: 'v', kind: 'values', field: 'team', mode: 'include', values: ['612'] }]);
    expect(inside.findings.map((f) => f.entity.key)).toEqual(['master:612']);
  });
  it('PVA-34 derived rows, PVA-35 coverage, PVA-36 duplicate keys', () => {
    const rows: PsrIn[] = [
      code(1, '612', {
        derived: true,
        note: 'recovered as All Ships minus other ships',
        row: 18004,
      }),
      code(2, '612'),
      code(3, '612'),
      code(1, '612', { ship: 'S035' }),
      code(3, '612', { ship: 'S035' }),
      code(2, '699', { cls: 'Direct', description: 'T&M Turnkey Scope' }),
      code(2, '699', { cls: 'Indirect', description: 'Accuracy control' }),
      code(3, '612', { ship: 'S042' }),
    ];
    const b = psrBundle(rows);
    const d = run('PVA-34', [b]);
    expect(d.value).toBe(1);
    expect(d.findings[0]!.message).toContain(
      'Row 18004 (S040, report 1, Code 612) was recovered rather than read: recovered as All Ships minus other ships.',
    );
    const c = run('PVA-35', [b]);
    expect(c.findings.map((f) => f.message)).toEqual([
      'S035: reports 1, 3 – sporadic: 2 of 3 reports between 1 and 3.',
      'S042: reports 3 – starts at report 3.',
    ]);
    const dup = run('PVA-36', [b]);
    expect(dup.findings).toHaveLength(1);
    expect(dup.findings[0]!.message).toBe(
      'S040 report 2: Code 699 appears 2 times (T&M Turnkey Scope [Direct]; Accuracy control [Indirect]).',
    );
  });
});
