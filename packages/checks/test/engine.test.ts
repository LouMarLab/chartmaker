import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { CHECK_IDS, type FilterClause, type FilterState } from '@chartmaker/contracts';
import {
  applyScope,
  badgesOf,
  CHECK_DEFINITIONS,
  CHECKS,
  defaultThresholds,
  getCheck,
  resolveThresholds,
  runAllChecks,
  runAllChecksAsync,
  CheckRunCancelled,
  runCheck,
  scopeClauses,
  validateProfile,
  validateThresholdValue,
  WORKBOOK_DEFAULTS_PROFILE,
} from '../src';
import { asgBundle, histBundle, pvaBundle, psrBundle } from './adapter';
import { rep, wsRows } from './helpers';

describe('catalogue', () => {
  it('implements every catalogued check in CHECK_IDS order', () => {
    expect(CHECKS.map((c) => c.definition.id)).toEqual([...CHECK_IDS]);
    expect(getCheck('PVA-11')?.definition.name).toBe('Data-confidence rating');
    expect(getCheck('NOPE')).toBeUndefined();
  });
  it('definitions are complete: group, logic, severity rules, preset, thresholds within their bounds', () => {
    const doc = readFileSync(new URL('../../../docs/CHECKS.md', import.meta.url), 'utf8');
    for (const d of CHECK_DEFINITIONS) {
      expect(d.id.startsWith(`${d.group}-`), d.id).toBe(true);
      expect(d.name.length, d.id).toBeGreaterThan(3);
      expect(d.logic.length, d.id).toBeGreaterThan(10);
      expect(d.severityRules.length, d.id).toBeGreaterThan(0);
      expect(d.showMeChartPresetId, d.id).toMatch(/^[a-z0-9]+\./);
      expect(doc, d.id).toContain(`\`${d.showMeChartPresetId}\``);
      for (const t of d.thresholds)
        expect(validateThresholdValue(t, t.default), `${d.id}.${t.key}`).toBeNull();
    }
  });
  it('every check answers "not enough data" (never throws) on an empty upload', () => {
    const s = runAllChecks([], null, null, { clock: () => 0 });
    expect(s.results).toHaveLength(102);
    expect(s.results.every((r) => r.status === 'not-enough-data')).toBe(true);
    expect(s.insights).toEqual([]);
    expect(s.ratings).toEqual({});
    expect(s.durationMs).toBe(0);
  });
});

describe('threshold profiles', () => {
  it('defaults come from the definitions; the built-in profile changes nothing', () => {
    const d = defaultThresholds();
    expect(d['PVA-11']).toMatchObject({
      zeroPlannedHigh: 0.2,
      spikeHigh: 0.5,
      notComparableTeams: ['693', '697'],
      slotMode: 'workbook',
    });
    expect(d['PVA-12']).toMatchObject({ recentMode: 'fixed-slots', recentFrom: 40, recentTo: 43 });
    expect(resolveThresholds(WORKBOOK_DEFAULTS_PROFILE)).toEqual(d);
    expect(WORKBOOK_DEFAULTS_PROFILE.name).toBe('Workbook defaults');
  });
  it('shared keys follow their owner unless a check overrides them', () => {
    const r = resolveThresholds({
      isTeamDefault: false,
      values: {
        'PVA-04': { spikeWeeks: ['13'] },
        'PVA-05': { spikeWeeks: ['12'] },
        'PVA-11': { slotMode: 'report-index' },
      },
    });
    expect(r['PVA-11']!.spikeWeeks).toEqual(['13']);
    expect(r['PVA-05']!.spikeWeeks).toEqual(['12']);
    expect(r['PVA-03']!.slotMode).toBe('report-index');
    expect(r['PVA-04']!.slotMode).toBe('report-index');
  });
  it('validates values against type, options and min/max', () => {
    const issues = validateProfile({
      isTeamDefault: false,
      values: {
        'PVA-03': { review: 1.5, high: 'x' },
        'PVA-12': { recentMode: 'weird' },
        'PVA-04': { spikeWeeks: ['W14', 'abc'] },
        'PVA-11': { notComparableTeams: '693', nope: 1 },
        'Z-01': {},
      },
      disabledChecks: ['Y-01'],
      severityOverrides: { 'P6-16': 'review', 'Q-1': 'info', 'P6-15': 'loud' as 'info' },
    });
    expect(issues.map((i) => i.message)).toEqual([
      'PVA-03: Review above must be at most 1',
      'PVA-03: High above must be a number',
      'PVA-12: Recent window mode must be one of fixed-slots, report-index, last-n-reported',
      'PVA-04: Spike weeks must list week numbers (e.g. 14, 36)',
      'PVA-11: Not-comparable teams must be a list of text values',
      'PVA-11 has no threshold "nope"',
      'unknown check Z-01',
      'unknown check Y-01 in disabledChecks',
      'unknown check Q-1 in severityOverrides',
      'invalid severity loud',
    ]);
    const t = getCheck('PVA-03')!.definition.thresholds[0]!;
    expect(validateThresholdValue(t, -0.1)).toBe('Review above must be at least 0');
    expect(validateThresholdValue({ ...t, default: 'a', options: undefined }, 5)).toBe(
      'Review above must be text',
    );
    expect(validateProfile({ isTeamDefault: true, values: { 'PVA-03': { review: 0.1 } } })).toEqual(
      [],
    );
  });
});

describe('scope', () => {
  const pva = pvaBundle([
    ...wsRows('610', '618', { S040: rep(3, [1, 1]) }),
    ...wsRows('610', '612', { S041: rep(3, [1, 1]) }),
  ]);
  const asg = asgBundle([
    {
      team: '618',
      project: 'S.040',
      remainingStart: 46350,
      remainingFinish: 46360,
      wbs: 'S.040.07.BLK.X.1.2',
    },
    { team: '612', project: 'S.041', remainingStart: 46400, remainingFinish: 46410 },
  ]);
  const hist = histBundle([
    { team: '618', periodStart: 46342, actualHrs: 1 },
    { team: '612', periodStart: 46349, actualHrs: 1 },
  ]);
  const psr = psrBundle([
    { report: 1, ship: 'S040', code: '618', description: 'E/R Final' },
    { report: 2, ship: 'S041', code: '612' },
  ]);
  const count = (clauses: FilterClause[]): number[] => {
    const [a, b, c, d] = applyScope([pva, asg, hist, psr], clauses);
    return [
      a!.tables.fact_weekly!.length,
      b!.tables.fact_assignment!.length,
      c!.tables.fact_history!.length,
      d!.tables.fact_psr!.length,
    ];
  };
  it('values / exclude / text / range clauses on semantic fields across tables', () => {
    expect(
      count([{ id: '1', kind: 'values', field: 'team', mode: 'include', values: ['618'] }]),
    ).toEqual([3, 1, 1, 1]);
    expect(
      count([{ id: '1', kind: 'values', field: 'team', mode: 'exclude', values: ['618'] }]),
    ).toEqual([3, 1, 1, 1]);
    expect(
      count([{ id: '1', kind: 'values', field: 'teamSheet', mode: 'include', values: ['620'] }]),
    ).toEqual([0, 2, 2, 2]);
    expect(
      count([{ id: '1', kind: 'values', field: 'family', mode: 'include', values: ['61'] }]),
    ).toEqual([6, 2, 2, 2]);
    expect(
      count([{ id: '1', kind: 'values', field: 'department', mode: 'include', values: [null] }]),
    ).toEqual([0, 0, 0, 0]);
    expect(
      count([{ id: '1', kind: 'values', field: 'department', mode: 'include', values: ['6100'] }]),
    ).toEqual([6, 2, 2, 2]);
    expect(
      count([{ id: '1', kind: 'text', field: 'teamName', text: 'final', match: 'contains' }]),
    ).toEqual([0, 0, 0, 1]);
    expect(
      count([{ id: '1', kind: 'text', field: 'project', text: 's.04', match: 'startsWith' }]),
    ).toEqual([0, 2, 2, 0]);
    expect(count([{ id: '1', kind: 'text', field: 'team', text: '612', match: 'equals' }])).toEqual(
      [3, 1, 1, 1],
    );
    expect(count([{ id: '1', kind: 'range', field: 'position', min: 2, max: 3 }])).toEqual([
      4, 2, 2, 2,
    ]);
    expect(
      count([
        {
          id: '1',
          kind: 'range',
          field: 'position',
          min: 2,
          includeMin: false,
          max: 3,
          includeMax: false,
        },
      ]),
    ).toEqual([0, 2, 2, 2]);
    expect(
      count([{ id: '1', kind: 'range', field: 'remaining', min: 1, includeNull: true }]),
    ).toEqual([6, 0, 2, 2]);
  });
  it('date, week, report-week and tree clauses', () => {
    expect(
      count([
        {
          id: '1',
          kind: 'dateRange',
          field: 'remainingStart',
          from: '2026-11-20',
          to: '2026-12-31',
        },
      ]),
    ).toEqual([6, 1, 2, 2]);
    expect(
      count([{ id: '1', kind: 'dateRange', field: 'actualStart', includeNull: true }]),
    ).toEqual([6, 2, 2, 2]);
    expect(
      count([{ id: '1', kind: 'weekRange', preset: 'custom', from: '2026-W02', to: '2026-W47' }]),
    ).toEqual([4, 2, 1, 1]);
    expect(count([{ id: '1', kind: 'weekRange', preset: 'all' }])).toEqual([6, 2, 2, 2]);
    expect(count([{ id: '1', kind: 'weekRange', preset: 'lastNWeeks', n: 1 }])).toEqual([
      2, 2, 1, 1,
    ]);
    expect(count([{ id: '1', kind: 'weekRange', preset: 'ytd', anchor: '2026-W02' }])).toEqual([
      4, 2, 0, 2,
    ]);
    expect(count([{ id: '1', kind: 'weekRange', preset: 'quarter', quarter: '2026-Q1' }])).toEqual([
      6, 2, 0, 2,
    ]);
    expect(count([{ id: '1', kind: 'reportWeekRange', from: 1, to: 1 }])).toEqual([2, 2, 2, 1]);
    expect(
      count([
        { id: '1', kind: 'tree', tree: 'org', selections: [{ path: ['6100', '61', '618'] }] },
      ]),
    ).toEqual([3, 1, 1, 1]);
    expect(
      count([
        {
          id: '1',
          kind: 'tree',
          tree: 'org',
          selections: [{ path: ['6100'] }, { path: ['6100', '61', '612'], mode: 'exclude' }],
        },
      ]),
    ).toEqual([3, 1, 1, 1]);
    expect(
      count([
        { id: '1', kind: 'tree', tree: 'wbs', selections: [{ path: ['S.040', '07', 'BLK', 'X'] }] },
      ]),
    ).toEqual([6, 1, 2, 2]);
  });
  it('normalises clause lists and filter states; disabled, flagged and rating clauses are ignored', () => {
    const state: FilterState = {
      global: {
        clauses: [
          { id: 'a', kind: 'values', field: 'team', mode: 'include', values: ['618'] },
          { id: 'b', kind: 'rating', ratings: ['Good'] },
        ],
      },
      pinned: {},
      crossFilter: [
        { id: 'c', kind: 'flagged' },
        {
          id: 'd',
          kind: 'values',
          field: 'hull',
          mode: 'include',
          values: ['S040'],
          enabled: false,
        },
      ],
    };
    expect(scopeClauses(state).map((c) => c.id)).toEqual(['a']);
    expect(scopeClauses(null)).toEqual([]);
    expect(applyScope([pva], [])[0]).toBe(pva);
  });
});

describe('runAllChecks', () => {
  const pva = pvaBundle([
    ...wsRows(
      '610',
      '618',
      { S040: [...rep(13, [10, 10]), [500, 10], ...rep(26, [1, 10]), ...rep(3, [1, 10])] },
      { title: '618 - E/R & Machinery Final Outfitting' },
    ),
    ...wsRows('610', '612', { S040: rep(12, [10, 10]) }),
  ]);
  it('returns results in catalogue order, ratings keyed sheet:code and badges by field value', () => {
    const s = runAllChecks([pva]);
    expect(s.results.map((r) => r.checkId)).toEqual([...CHECK_IDS]);
    expect(s.ratings).toEqual({ '610:618': 'High review', '610:612': 'Good' });
    expect(s.badges['team:618']).toBe('high');
    expect(s.badges['teamSheet:610']).toBe('high');
    expect(s.badges['team:612']).toBeUndefined();
    expect(s.insights[0]!.severity).toBe('high');
    expect(s.durationMs).toBeGreaterThanOrEqual(0);
  });
  it('runs in chunks with progress, yields between them and matches the synchronous run (m14)', async () => {
    const progress: number[] = [];
    let yields = 0;
    const s = await runAllChecksAsync([pva], null, null, {
      clock: () => 0,
      chunkSize: 10,
      onProgress: (done) => progress.push(done),
      yieldNow: async () => {
        yields++;
      },
    });
    const sync = runAllChecks([pva], null, null, { clock: () => 0 });
    expect(s).toEqual(sync);
    expect(yields).toBe(Math.ceil(CHECK_IDS.length / 10) - 1);
    expect(progress.at(-1)).toBe(CHECK_IDS.length);
    expect(progress[0]).toBe(10);
  });
  it('a cancelled run stops at the next chunk with CheckRunCancelled (m14)', async () => {
    let chunks = 0;
    const run = runAllChecksAsync([pva], null, null, { chunkSize: 5, shouldStop: () => chunks >= 2, yieldNow: async () => void chunks++ });
    await expect(run).rejects.toBeInstanceOf(CheckRunCancelled);
    await expect(runAllChecksAsync([pva], null, null, { shouldStop: () => true })).rejects.toThrow(/cancelled/);
    // Default yield (a macrotask) works too.
    expect((await runAllChecksAsync([pva], null, null, { checkIds: ['PVA-01', 'PVA-11'] })).results.map((r) => r.checkId)).toEqual(['PVA-01', 'PVA-11']);
  });
  it('applies disabled checks, severity overrides, a check subset and a scope', () => {
    const s = runAllChecks(
      [pva],
      {
        isTeamDefault: false,
        values: {},
        disabledChecks: ['PVA-01'],
        severityOverrides: { 'PVA-04': 'info' },
      },
      null,
      { checkIds: ['PVA-01', 'PVA-04', 'PVA-11'] },
    );
    expect(s.results.map((r) => r.checkId)).toEqual(['PVA-04', 'PVA-11']);
    expect(s.results[0]!.severity).toBe('info');
    expect(s.results[0]!.findings.every((f) => f.severity === 'info')).toBe(true);
    const scoped = runAllChecks(
      [pva],
      null,
      [{ id: 's', kind: 'values', field: 'team', mode: 'include', values: ['612'] }],
      { checkIds: ['PVA-11'] },
    );
    expect(scoped.ratings).toEqual({ '610:612': 'Good' });
    const r = runCheck('PVA-04', [pva], {
      isTeamDefault: false,
      values: {},
      severityOverrides: { 'PVA-04': 'review' },
    });
    expect(r.severity).toBe('review');
  });
  it('guards rule errors and unknown ids', () => {
    expect(runCheck('NOPE', [])).toMatchObject({ status: 'error', error: 'unknown check NOPE' });
    const broken = pvaBundle(wsRows('610', '612', { S040: [[1, 1]] }));
    (broken.tables as { fact_weekly: unknown }).fact_weekly = [null];
    const r = runCheck('PVA-01', [broken]);
    expect(r.status).toBe('error');
    expect(r.error).toBeTruthy();
  });
  it('badgesOf keeps the highest severity and ignores non-badge fields', () => {
    const f = (sev: 'info' | 'high', field: string): Parameters<typeof badgesOf>[0][number] =>
      ({
        checkId: 'X',
        datasetIds: [],
        status: 'finding',
        severity: sev,
        counts: {},
        hoursInvolved: 0,
        thresholdsUsed: {},
        findings: [
          {
            id: 'x',
            checkId: 'X',
            entity: { kind: 'team', key: '1' },
            severity: sev,
            message: '',
            values: {},
            thresholdsUsed: {},
            sourceRefs: [],
            showMe: {
              chartPresetId: 'p',
              filter: [{ id: 'a', kind: 'values', field, mode: 'include', values: ['618', null] }],
            },
          },
        ],
      }) as never;
    expect(badgesOf([f('high', 'team'), f('info', 'team'), f('high', 'level')])).toEqual({
      'team:618': 'high',
    });
  });
});
