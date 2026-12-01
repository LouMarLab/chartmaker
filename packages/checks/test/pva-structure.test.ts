import { describe, expect, it } from 'vitest';
import type { DatasetBundle, DimTeam, PvaBlock, ReportedRow } from '@chartmaker/contracts';
import { pvaBundle, psrBundle, type PsrIn } from './adapter';
import { keys, rep, run, wsRows } from './helpers';
import { headerIssues } from '../src/pva/structure';
import { isProductionCode } from '../src/pva/coverage';

const FILE = 'pva.xlsx';

function header(labels: readonly number[], row = 6): PvaBlock['header'] {
  return labels.map((n, i) => ({
    label: `Week ${n}`,
    reportIndex: n,
    position: i + 1,
    cell: `${String.fromCharCode(68 + i)}${row}`,
  }));
}

function rr(measure: ReportedRow['measure'], values: Record<number, number | null>): ReportedRow {
  const kinds: ReportedRow['kindsByReport'] = {};
  for (const [k, v] of Object.entries(values))
    kinds[Number(k)] = v === null ? 'na' : v === 0 ? 'zero' : 'number';
  return {
    label: measure,
    measure,
    valuesByReport: values,
    kindsByReport: kinds,
    sourceRef: { fileName: FILE, sheet: '610', range: 'D15:G15' },
  };
}

function block(workstream: string, labels: number[], rows: ReportedRow[], all = false): PvaBlock {
  return {
    sheet: '610',
    title: all ? '610 – ALL TABLES' : `${workstream} - Team ${workstream}`,
    workstream: all ? 'ALL' : workstream,
    isAllTables: all,
    header: header(labels),
    reportedRows: rows,
    skipped: [],
    sourceRef: { fileName: FILE, sheet: '610', range: 'B6' },
  };
}

// 612 on sheet 610: positions 1–4 labelled 1, 2, 4, 5 (report 3 missing), 10 h planned / 8 h actual each.
const labels = [1, 2, 4, 5];
const rows612 = wsRows(
  '610',
  '612',
  { S040: rep(4, [10, 8]) },
  { reportOf: (p) => labels[p - 1]! },
);
const goodBlocks = (): PvaBlock[] => [
  block('612', labels, [
    rr('planned', { 1: 10, 2: 10, 4: 10, 5: 10 }),
    rr('actual', { 1: 8, 2: 8, 4: 8, 5: 8 }),
  ]),
  block(
    'ALL',
    [1, 2, 3, 4],
    [
      rr('planned', { 1: 10, 2: 10, 3: 10, 4: 10 }),
      rr('actual', { 1: 8, 2: 8, 3: 8, 4: 8 }),
      rr('cumulativePlanned', { 1: 10, 2: 20, 3: 30, 4: 40 }),
      rr('cumulativeActual', { 1: 8, 2: 16, 3: 24, 4: 32 }),
    ],
    true,
  ),
];
const psr612: PsrIn[] = [1, 2, 3, 4, 5].map((r) => ({
  report: r,
  ship: 'S040',
  code: '612',
  periodProgress: 10,
  periodActual: 8,
}));

function bundle(blocks = goodBlocks(), psr: PsrIn[] | undefined = psr612): DatasetBundle {
  return pvaBundle(rows612, { blocks, ...(psr ? { psr } : {}) });
}

describe('PVA-14 header label ≠ position', () => {
  it('headerIssues finds mismatches, duplicates and skipped labels', () => {
    const b = block('612', [1, 2, 2, 5], []);
    const h = headerIssues(b);
    expect(h.mismatched.map((x) => x.position)).toEqual([3, 4]);
    expect(h.duplicates).toEqual([2]);
    expect(h.skipped).toEqual([3, 4]);
  });
  it('high for a sub-block with data under mismatched labels; review for ALL TABLES', () => {
    const blocks = goodBlocks();
    blocks[1]!.header = header([1, 2, 4, 5]);
    const r = run('PVA-14', [bundle(blocks)]);
    expect(r.findings.map((f) => [f.entity.key, f.severity])).toEqual([
      ['610:612', 'high'],
      ['610:ALL', 'review'],
    ]);
    expect(r.findings[0]!.message).toContain('positions 3..4 are labelled Week 4..5 (F6:G6)');
    expect(r.findings[0]!.message).toContain('labels skip Week 3');
  });
  it('a correct header gives no finding; no data under a wrong label is review', () => {
    expect(
      run('PVA-14', [
        pvaBundle(wsRows('610', '612', { S040: rep(2, [1, 1]) }), {
          blocks: [block('612', [1, 2], [])],
        }),
      ]).status,
    ).toBe('ok');
    const r = run('PVA-14', [
      pvaBundle(wsRows('610', '612', { S040: [[1, 1], null] }), {
        blocks: [block('612', [1, 3], [])],
      }),
    ]);
    expect(r.findings[0]!.severity).toBe('review');
  });
  it('falls back to the facts when the layout is not provided', () => {
    const r = run('PVA-14', [pvaBundle(rows612)]);
    expect(r.findings).toHaveLength(1);
    expect(r.findings[0]!.values.positions).toBe('3,4');
  });
});

describe('PVA-15 totals reconciliation / PVA-24 sub-team vs team', () => {
  it('no differences when the reported totals equal the recomputation', () => {
    const r = run('PVA-15', [bundle()]);
    expect(r.status).toBe('ok');
    expect(r.counts.cellsCompared).toBe(24);
    expect(run('PVA-24', [bundle()]).status).toBe('ok');
  });
  it('flags differences above the tolerance and #N/A on one side', () => {
    const blocks = goodBlocks();
    blocks[0]!.reportedRows[0] = rr('planned', { 1: 10, 2: 10.4, 4: 11, 5: null });
    const r = run('PVA-15', [bundle(blocks)]);
    expect(r.findings).toHaveLength(1);
    expect(r.findings[0]!.values.differences).toBe(2);
    expect(r.findings[0]!.message).toContain('position 3: reported 11, recomputed 10');
    expect(r.findings[0]!.message).toContain('position 4: reported #N/A');
    expect(run('PVA-15', [bundle(blocks)], { tolerance: 2 }).findings[0]!.values.differences).toBe(
      1,
    );
    const t = run('PVA-24', [bundle(blocks)]);
    expect(t.severity).toBe('high');
    expect(t.findings[0]!.message).toContain('ALL TABLES 10 vs Σ blocks 11');
  });
  it('not-enough-data without a layout', () => {
    expect(run('PVA-15', [pvaBundle(rows612)]).summary).toContain('sheet layout');
    expect(run('PVA-24', []).status).toBe('not-enough-data');
    expect(run('PVA-28', [pvaBundle(rows612)]).status).toBe('not-enough-data');
  });
});

describe('PVA-27 / PVA-28 missing report weeks and label sets', () => {
  it('PVA-27 reports PSR report weeks absent from the sheet headers', () => {
    const r = run('PVA-27', [bundle()]);
    expect(r.findings[0]!.message).toBe(
      "Sheet 610: report week(s) 3 are in the PSR for its codes but missing from the sheet's week headers.",
    );
    expect(r.severity).toBe('high');
    expect(
      run('PVA-27', [
        bundle(
          goodBlocks(),
          psr612.filter((p) => p.report !== 3),
        ),
      ]).status,
    ).toBe('ok');
    expect(run('PVA-27', [pvaBundle(rows612)]).status).toBe('not-enough-data');
  });
  it('PVA-27 uses a separate PSR dataset and the fact labels when no layout exists', () => {
    const r = run('PVA-27', [pvaBundle(rows612), psrBundle(psr612)]);
    expect(r.findings[0]!.values.missing).toBe('3');
  });
  it('PVA-28 compares ALL TABLES labels with the sub-blocks', () => {
    const r = run('PVA-28', [bundle()]);
    expect(r.severity).toBe('review');
    expect(r.findings[0]!.values).toMatchObject({ onlyAllTables: '3', onlySubBlocks: '5' });
    const same = goodBlocks();
    same[1]!.header = header(labels);
    expect(run('PVA-28', [bundle(same)]).status).toBe('ok');
  });
});

describe('PVA-29 / PVA-37 / PVA-26 / PVA-16 against the PSR', () => {
  const rows = [
    ...wsRows('610', '612', {
      S040: [
        [10, 8],
        [10, 8],
        [0, 0],
      ],
    }),
    ...wsRows('620', '621', { S040: rep(2, [0, 0]) }),
  ];
  const psr: PsrIn[] = [
    { report: 1, ship: 'S040', code: '612', periodProgress: 10, periodActual: 8 },
    { report: 2, ship: 'S040', code: '612', periodProgress: 12, periodActual: 8.4 },
    { report: 1, ship: 'S040', code: '615', periodProgress: 1, periodActual: 1 },
    { report: 1, ship: 'S041', code: '615', periodProgress: 1, periodActual: 1 },
    { report: 1, ship: 'S041', code: '612', periodProgress: 1, periodActual: 1 },
  ];
  const b = pvaBundle(rows, { psr });

  it('PVA-29 matches cells by label, flags mismatches and zero cells without a PSR row', () => {
    const r = run('PVA-29', [b]);
    expect(r.counts).toMatchObject({
      plannedMatches: 1,
      actualMatches: 2,
      mismatches: 1,
      plannedZeroNoPsr: 3,
      actualZeroNoPsr: 3,
      codesAbsent: 1,
    });
    expect(r.findings.map((f) => [f.entity.key, f.severity])).toEqual([
      ['610:612:mismatch', 'high'],
      ['610:612:zero-no-psr', 'info'],
      ['620:621:zero-no-psr', 'info'],
    ]);
    expect(r.findings[0]!.message).toContain('S040 W2 Planned 10 vs PSR 12');
    expect(run('PVA-29', [b], { tolerance: 3 }).counts.mismatches).toBe(0);
  });
  it('PVA-29 flags a nonzero cell without PSR value', () => {
    const r = run('PVA-29', [
      pvaBundle(wsRows('610', '612', { S040: [[5, 5]] }), {
        psr: [{ report: 2, ship: 'S040', code: '612' }],
      }),
    ]);
    expect(r.counts.mismatches).toBe(2);
  });
  it('PVA-37 lists zero-filled blocks without PSR rows', () => {
    const r = run('PVA-37', [b]);
    expect(r.findings.map((f) => f.entity.key)).toEqual(['610:612', '620:621']);
    expect(r.findings[1]!.message).toContain('S040 positions 1–2 (2)');
  });
  it('PVA-26 lists production codes in one source only and counts partial ship coverage', () => {
    const r = run('PVA-26', [b]);
    expect(keys(r)).toEqual(['sheet-only:621', 'psr-only:615']);
    expect(r.counts.codesOnSomeShipsOnly).toBe(0);
    expect(isProductionCode('610')).toBe(false);
    expect(isProductionCode('601')).toBe(false);
    expect(isProductionCode('612')).toBe(true);
    expect(isProductionCode('745')).toBe(true);
  });
  it('without any PSR these checks have not enough data', () => {
    const nb = pvaBundle(rows);
    for (const id of ['PVA-26', 'PVA-29', 'PVA-37'])
      expect(run(id, [nb]).status).toBe('not-enough-data');
    for (const id of [
      'PVA-14',
      'PVA-16',
      'PVA-17',
      'PVA-26',
      'PVA-29',
      'PVA-37',
      'PVA-38',
      'PVA-30',
      'PVA-31',
      'PVA-32',
      'PVA-33',
    ])
      expect(run(id, []).status).toBe('not-enough-data');
  });
  it('PVA-16 flags early stops and late starts per hull', () => {
    const r = run('PVA-16', [
      pvaBundle(
        wsRows('610', '612', {
          S036: [...rep(2, [1, 1]), ...rep(6, null)],
          S040: rep(8, [1, 1]),
          S042: [null, null, null, [1, 1], ...rep(4, [1, 1])],
        }),
      ),
    ]);
    expect(r.findings.map((f) => f.message)).toEqual([
      'S036 rows run 1–2: stops at report 2 while the data runs to 8 – closure or reporting cutoff?.',
      'S042 rows run 4–8: starts at report 4 (data from 1).',
    ]);
    expect(r.counts).toEqual({ findings: 2, rowsStoppingEarly: 1, rowsStartingLate: 1 });
    expect(run('PVA-16', [pvaBundle(wsRows('610', '612', { S040: rep(2, null) }))]).status).toBe(
      'ok',
    );
  });
});

describe('PVA-17 excluded from productivity comparisons', () => {
  it('fixed-price sheets, not-comparable, supervisor and Indirect codes', () => {
    const teams: DimTeam[] = [
      {
        code: '699',
        name: 'Accuracy control',
        nameHistory: [],
        hasNameDrift: false,
        family: '69',
        department: '6900',
        class: 'Indirect',
        isSupervisor: false,
        isDepartmentCode: false,
        comparableForProductivity: false,
        sources: [],
      },
      {
        code: '698',
        name: 'Scaffolding',
        nameHistory: [],
        hasNameDrift: false,
        family: '69',
        department: '6900',
        class: 'Direct',
        isSupervisor: false,
        isDepartmentCode: false,
        comparableForProductivity: false,
        sources: [],
      },
    ];
    const b = pvaBundle(
      [
        ...wsRows('700', '711', {
          S040: [
            [5, null],
            [5, null],
          ],
        }),
        ...wsRows('690', '693', { S040: [[0, 5]] }),
        ...wsRows('690', '699', { S040: [[1, 5]] }),
        ...wsRows('690', '698', { S040: [[1, 5]] }),
        ...wsRows('690', '696', { S040: [[1, 5]] }),
      ],
      { psr: [{ report: 1, ship: 'S040', code: '690' }], teams },
    );
    b.structure.pva = {
      blocks: [{ ...block('711', [1, 2], [rr('actual', { 1: null, 2: null })]), sheet: '700' }],
      reportCalendar: [],
      kpiCells: [],
    };
    const r = run('PVA-17', [b]);
    expect(keys(r)).toEqual(['sheet:700', '690', '693', '698', '699']);
    expect(r.findings[0]!.message).toContain(
      '1 fixed-price contract block(s) with 2 blank Actual cells and 2 #N/A Actual totals',
    );
    expect(r.findings.map((f) => f.values.reason ?? null)).toEqual([
      null,
      'a supervisor code (6x0)',
      'in the not-comparable list (693, 697)',
      'marked not comparable in the team master',
      'an Indirect code',
    ]);
  });
});

describe('parser-reported audits PVA-30 / 31 / 32 / 33 and PVA-38 vintage', () => {
  function withWarnings(): DatasetBundle {
    const b = pvaBundle(rows612);
    b.report.warnings = [
      {
        code: 'hardcoded-total',
        level: 'info',
        message: 'Values where totals formulas are expected',
        count: 94,
        sourceRefs: [{ fileName: FILE, sheet: '620', range: 'D15:AT16' }],
      },
      {
        code: 'uncached-formula',
        level: 'info',
        message: 'Formula without cached value',
        sourceRefs: [{ fileName: FILE, sheet: '630 Project Cumulative Data', cell: 'D5' }],
      },
      { code: 'stale-cache', level: 'info', message: 'Cached value disagrees', count: 3 },
      {
        code: 'stale-label',
        level: 'info',
        message: '"Latest week with data" says Week 43; data runs to report 45',
      },
      { code: 'chart-series-unnamed', level: 'info', message: 'Chart without series names' },
    ];
    b.structure.pva = {
      blocks: [],
      reportCalendar: [],
      kpiCells: [
        { sheet: '610', cell: 'BH9', formula: '=SUM(...)', kind: 'value-error' },
        { sheet: '630', cell: 'BJ9', kind: 'number' },
      ],
    };
    return b;
  }
  it('turn parser warnings into info findings', () => {
    const b = withWarnings();
    const r30 = run('PVA-30', [b]);
    expect(r30.findings).toHaveLength(1);
    expect(r30.findings[0]!.message).toBe(
      'Values where totals formulas are expected (94 cell(s)).',
    );
    expect(run('PVA-31', [b]).findings).toHaveLength(2);
    const r32 = run('PVA-32', [b]);
    expect(r32.findings.map((f) => f.entity.key)).toEqual([
      expect.stringContaining('stale-label'),
      '610!BH9',
    ]);
    expect(r32.findings[1]!.message).toContain('formula =SUM(...)');
    // PVA-33 reads the chart inventory, not parser warnings: without an inventory there is nothing to audit.
    expect(run('PVA-33', [b]).status).toBe('not-enough-data');
    expect(run('PVA-33', [pvaBundle(rows612)]).status).toBe('not-enough-data');
    expect(run('PVA-30', [pvaBundle(rows612)]).status).toBe('ok');
  });
  it('PVA-38 compares the workbook Review ratings, tables and headline with the live values', () => {
    const b = pvaBundle(wsRows('610', '612', { S040: rep(12, [10, 10]) }));
    b.structure.pva = {
      blocks: [],
      reportCalendar: [],
      kpiCells: [],
      reviewSheet: {
        ratings: [
          { workstream: '612 - Team 612', sheet: '610', rating: 'Good', cell: 'G37' },
          { workstream: '613 - Other', sheet: '610', rating: 'Review', cell: 'G38' },
        ],
        headline: {
          'PLANNED HOURS': 120,
          'WORKED HOURS': 110,
          'Planned / WORKED': 'x',
          unknown: 3,
        },
        tables: {
          workstreams: [
            {
              row: 37,
              values: {
                Sheet: 610,
                'Team / workstream': '612 - Team 612',
                'Planned hrs': 120,
                'Active pairs': 11,
                '0-Planned worked %': 0.05,
                Note: 'x',
              },
            },
            {
              row: 38,
              values: { Sheet: 610, 'Team / workstream': '699 - Gone', 'Planned hrs': 1 },
            },
          ],
          sheets: [
            {
              row: 17,
              values: {
                Sheet: 610,
                'Planned hrs': 120,
                'Active teams': 1,
                'W14+36 Planned %': null,
              },
            },
          ],
        },
      },
    };
    const r = run('PVA-38', [b]);
    expect(r.counts).toEqual({
      findings: 3,
      valuesCompared: 9,
      valuesDiffering: 4,
      ratingsDiffering: 1,
    });
    expect(r.findings.map((f) => f.entity.key)).toEqual([
      '610:613:rating',
      '610:612:table',
      'headline:WORKED HOURS',
    ]);
    expect(r.findings[0]!.message).toContain('"not found" live');
    expect(r.findings[1]!.message).toBe(
      'Review row 37 (612 - Team 612): Active pairs 11 (workbook) vs 12 (live); 0-Planned worked % 5.00% (workbook) vs 0.00% (live) – the Review holds an earlier snapshot.',
    );
    expect(r.summary).toContain('4 of 9 Review values differ');
    const same = pvaBundle(wsRows('610', '612', { S040: rep(12, [10, 10]) }));
    same.structure.pva = {
      blocks: [],
      reportCalendar: [],
      kpiCells: [],
      reviewSheet: {
        ratings: [{ workstream: '612', sheet: '610', rating: 'Good', cell: 'G37' }],
        headline: {},
      },
    };
    expect(run('PVA-38', [same]).summary).toBe(
      'The Review sheet agrees with the live recomputation.',
    );
    expect(run('PVA-38', [pvaBundle(rows612)]).summary).toContain('no 610-690 Review sheet');
  });
});
