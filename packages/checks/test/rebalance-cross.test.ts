import { describe, expect, it } from 'vitest';
import { defaultScenarioInputs, type DatasetBundle } from '@chartmaker/contracts';
import { runScenario } from '@chartmaker/rebalance';
import {
  asgBundle,
  histBundle,
  psrBundle,
  pvaBundle,
  rebalanceInputsBundle,
  type AsgIn,
  type HistIn,
} from './adapter';
import { keys, run, wsRows } from './helpers';
import {
  createContext,
  rbSummary,
  rebalanceDataOf,
  rebalanceRunOf,
  reconcileTable,
  runCheck,
  scenarioFromWorkbookInputs,
} from '../src';
import { rbSeverity } from '../src/rebalance';

const DD = 46341;
const PS = DD + 1;
const MON = 46342;

function data(extra: AsgIn[] = [], hist: HistIn[] = []): DatasetBundle[] {
  const asg: AsgIn[] = [
    {
      project: 'S.040',
      team: '612',
      remainingHrs: 400,
      remainingStart: PS + 10,
      remainingFinish: PS + 60,
      budgetHrs: 400,
    },
    {
      project: 'S.041',
      team: '671',
      remainingHrs: 300,
      remainingStart: PS + 20,
      remainingFinish: PS + 120,
      budgetHrs: 300,
    },
    {
      project: 'S.042',
      team: '651',
      remainingHrs: 100,
      remainingStart: PS + 30,
      remainingFinish: PS + 200,
      budgetHrs: 100,
    },
    { project: 'S.040', team: '612', status: 'Completed', budgetHrs: 100, actualHrs: 110 },
    ...extra,
  ];
  const h: HistIn[] = [];
  for (let i = 1; i <= 60; i++)
    for (const team of ['612', '671', '651'])
      h.push({ project: 'S.040', team, periodStart: MON - 7 * i, actualHrs: 3000 });
  return [asgBundle(asg, 'p6', 'rb.xlsx'), histBundle([...h, ...hist], 'ph', 'rb.xlsx')];
}

describe('RB-01 … RB-12 from the rebalancing model', () => {
  it('all OK on a clean dataset, with the workbook wording as summary', () => {
    const b = data();
    for (const id of [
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
    ]) {
      const r = run(id, b);
      expect(r.status, id).toBe('ok');
      expect(r.severity, id).toBe('ok');
      expect(r.summary, id).toBe('OK');
    }
    expect(run('RB-01', b).value).toBe(4);
    expect(run('RB-03', b).value).toBe('Text');
  });
  it('Info statuses map to info, action statuses to high', () => {
    const b = data(
      [{ project: 'S.039', team: '612', remainingHrs: 50, remainingFinish: PS + 3 }],
      [
        { project: 'S.040', team: '612', periodStart: MON - 7, actualHrs: -5 },
        { project: 'S.040-Prefab', team: '612', periodStart: MON - 14, actualHrs: 50 },
        { project: 'S.040', team: '612', periodStart: MON + 7, actualHrs: 5 },
      ],
    );
    const r4 = run('RB-04', b);
    expect(r4).toMatchObject({
      status: 'finding',
      severity: 'high',
      value: 50,
      summary: 'Add the project on Inputs',
    });
    expect(r4.findings[0]!.message).toBe(
      'Remaining 600s hours on projects not listed on Inputs: 50 – Add the project on Inputs.',
    );
    expect(run('RB-11', b)).toMatchObject({
      severity: 'info',
      value: 1,
      summary: 'Info – corrections are netted into the weekly totals',
    });
    expect(run('RB-12', b).value).toBe(50);
    expect(run('RB-10', b).severity).toBe('info');
    const ctx = createContext(b).ctx;
    expect(rbSummary(ctx)).toBe('1 check(s) need attention – see Data checks below');
  });
  it('uses the uploaded Rebalancing Inputs (duplicate priorities block the plan)', () => {
    const inputs = rebalanceInputsBundle(
      {
        projects: [
          { code: 'S.040', priority: 1, milestone: null },
          { code: 'S.041', priority: 1, milestone: null },
          { code: 'S.042', priority: 3, milestone: null },
        ],
      },
      'rbi',
      'rb.xlsx',
    );
    const r = run('RB-07', [...data(), inputs]);
    expect(r).toMatchObject({
      severity: 'high',
      summary: 'Fix on Inputs',
      value: 'Use each of 1, 2, 3 once',
    });
    expect(r.datasetIds).toEqual(['p6', 'ph', 'rbi']);
  });
  it('maps workbook Inputs labels onto scenario inputs, falling back to defaults', () => {
    const ri = rebalanceInputsBundle({
      marginMethod: 'Historical',
      capacityBasis: 'Recent 26-week average',
      curve: 'Front-loaded',
      demandBasis: 'Curve',
      applyTo: 'Not-started work only',
      customMargin: null,
      countedHulls: ['S.040'],
      tradeFamilies: [{ code: '61', name: 'Outfitting' }],
      projects: [],
    }).tables.rebalancing_inputs!;
    const s = scenarioFromWorkbookInputs(ri);
    expect(s.margin).toMatchObject({
      method: 'historical',
      applyTo: 'notStartedOnly',
      custom: 0.15,
    });
    expect(s.capacity.basis).toBe('recent26');
    expect(s.demand).toMatchObject({ basis: 'curve', curve: 'frontLoaded' });
    expect(s.lists.countedHulls).toEqual(['S.040']);
    expect(s.projects).toEqual(defaultScenarioInputs().projects);
    expect(scenarioFromWorkbookInputs({ ...ri, marginMethod: '??' }).margin.method).toBe('blend');
  });
  it('reuses a rebalancing result passed in by the caller', () => {
    const [a, h] = data();
    const inputs = defaultScenarioInputs();
    const result = runScenario(inputs, rebalanceDataOf(a!, h!), { lpCheck: false });
    const r = runCheck('RB-09', [], undefined, undefined, {
      rebalance: { inputs, result, datasetIds: ['given'] },
    });
    expect(r.datasetIds).toEqual(['given']);
    expect(r.status).toBe('ok');
  });
  it('not enough data without assignments and history', () => {
    expect(run('RB-01', [data()[0]!]).status).toBe('not-enough-data');
    expect(rebalanceRunOf(createContext([]).ctx)).toBeNull();
    expect(rbSeverity('action')).toBe('high');
  });
});

describe('cross-dataset checks', () => {
  it('X-01 PSR worked vs P6 history by hull, team and ISO week (report 1 = W52 + W01)', () => {
    const pva = pvaBundle(
      wsRows('610', '612', {
        S040: [
          [1, 100],
          [1, 100],
          [1, 30],
        ],
      }),
    );
    const hist = histBundle([
      { project: 'S.040', team: '612', periodStart: 46013, actualHrs: 50 }, // 2025-W52
      { project: 'S.040', team: '612', periodStart: 46020, actualHrs: 50 }, // 2026-W01
      { project: 'S.040', team: '612', periodStart: 46027, actualHrs: 90 }, // 2026-W02
      { project: 'S.040', team: '612', periodStart: 46034, actualHrs: 30 }, // 2026-W03
      { project: 'S.040-1', team: '612', periodStart: 46027, actualHrs: 1000 },
    ]);
    const r = run('X-01', [pva, hist]);
    expect(r.counts).toEqual({ findings: 1, compared: 2, off: 1 });
    expect(r.findings[0]!.message).toContain('2026-W02: PSR 100 vs P6 90 h (11.1%)');
    expect(run('X-01', [pva, hist], { tolerance: 0.2 }).findings).toEqual([]);
    expect(run('X-01', [pva]).status).toBe('not-enough-data');
  });
  it('X-02 teams and hulls on one side only', () => {
    const asg = asgBundle([{ team: '611' }, { team: '612' }]);
    const hist = histBundle([
      { team: '612', periodStart: MON, actualHrs: 1 },
      { team: '602', project: 'S.038', periodStart: MON, actualHrs: 1 },
    ]);
    const pva = pvaBundle(wsRows('620', '621', { S040: [[0, 0]] }), {
      psr: [{ report: 1, ship: 'S040', code: '615' }],
    });
    const r = run('X-02', [asg, hist, pva]);
    expect(keys(r)).toEqual([
      'team:P6 assignments-only',
      'team:P6 history-only',
      'hull:P6 history-only',
      'team:team sheets-only',
      'team:PSR-only',
    ]);
    expect(r.findings[1]!.message).toBe(
      '1 team code(s) appear in P6 history but not in P6 assignments: 602.',
    );
    expect(run('X-02', [asg]).status).toBe('not-enough-data');
  });
  it('X-03 collisions, unrecognised codes and content duplicates across hulls', () => {
    const asg = asgBundle([{ project: 'S.040' }, { project: 'S040' }]);
    asg.report.warnings.push({
      code: 'unrecognised-project',
      level: 'warning',
      message: 'Project code "XYZ" not recognised',
    });
    const rows: HistIn[] = [1, 2, 3].map((i) => ({
      project: 'T.120',
      periodStart: MON - 7 * i,
      actualHrs: i,
    }));
    const hist = histBundle([...rows, ...rows.map((r) => ({ ...r, project: 'ST01' }))]);
    const r = run('X-03', [asg, hist]);
    expect(r.counts).toEqual({
      findings: 3,
      nameCollisions: 1,
      unrecognised: 1,
      contentDuplicates: 1,
    });
    expect(run('X-03', []).status).toBe('not-enough-data');
  });
  it('X-04 data date vs the last PSR report week', () => {
    const asg1 = asgBundle([{ remainingHrs: 5 }], 'q2', 'q.xlsx', '2026-11-20T00:00:00Z');
    const asg2 = asgBundle([{ remainingHrs: 7 }], 'p6', 'm.xlsx', '2026-11-30T00:00:00Z');
    const psr = psrBundle([{ report: 45, ship: 'S040', code: '612' }]);
    psr.meta.dataDate = '2026-11-08';
    const ok = run('X-04', [asg1, psr]);
    expect(ok.status).toBe('ok');
    expect(ok.counts.weeksApart).toBe(1);
    const far = psrBundle([{ report: 40, ship: 'S040', code: '612' }]);
    const r = run('X-04', [asg1, asg2, far]);
    expect(r.findings.map((f) => f.entity.key)).toEqual(['q2~psr', 'p6~psr']);
    expect(run('X-04', [asg1]).status).toBe('not-enough-data');
    expect(run('X-04', [asg1, asg2]).status).toBe('not-enough-data');
  });
  it('X-07 same data date, different content: assignments row by row, history by project/period/team', () => {
    // A = the raw pull (Query2-like), B = the Rebalancing workbook built on it (same data date).
    const a = asgBundle(
      [
        { taskrsrcId: 1, team: '612', remainingHrs: 10, budgetHrs: 10 },
        { taskrsrcId: 2, team: '612', remainingHrs: 5, status: 'In Progress' },
        { taskrsrcId: 3, team: '671', remainingHrs: 7 },
        { taskrsrcId: 4, team: '671', remainingHrs: 1 },
      ],
      'q2',
      'q.xlsx',
      '2026-11-30T00:00:00Z',
    );
    a.meta.contentHash = 'a';
    const b = asgBundle(
      [
        { taskrsrcId: 1, team: '612', remainingHrs: 4, budgetHrs: 12 },
        { taskrsrcId: 2, team: '612', remainingHrs: 5.004, status: 'Completed' },
        { taskrsrcId: 3, team: '671', remainingHrs: 7 },
        { taskrsrcId: 5, team: '671', remainingHrs: 2 },
      ],
      'wb',
      'm.xlsx',
      '2026-11-20T00:00:00Z',
    );
    b.meta.kind = 'rebalancing-workbook';
    b.meta.contentHash = 'b';
    // Upload order does not matter: the workbook is B even though it was uploaded first.
    for (const order of [
      [a, b],
      [b, a],
    ]) {
      const r = run('X-07', order);
      expect(r.status).toBe('finding');
      const pair = r.findings.find((f) => f.entity.key === 'asg:q2~wb')!;
      expect(pair.severity).toBe('review');
      expect(pair.values).toMatchObject({
        onlyInA: 1,
        onlyInB: 1,
        common: 3,
        'differing: Remaining Hrs': 1,
        'differing: Budget Hrs': 1,
        'differing: Status': 1,
        remainingA: 23,

      });
      expect(pair.values.remainingB).toBeCloseTo(18.004, 9);
      expect(pair.values.remainingDelta).toBeCloseTo(-4.996, 9);
      expect(pair.showMe.chartPresetId).toBe('x.reconcile.table');
      expect(pair.showMe.filter[0]).toMatchObject({ field: 'dataset', values: ['q2', 'wb'] });
      expect(r.findings.filter((f) => f.severity === 'info').map((f) => f.entity.key)).toEqual([
        'asg:q2~wb:612',
        'asg:q2~wb:671',
      ]);
    }
    const rec = reconcileTable(a, b, 'fact_assignment');
    expect(rec.rows.map((r) => [r.key, r.change, r.fields])).toEqual([
      ['1', 'changed', 'Remaining Hrs, Budget Hrs'],
      ['2', 'changed', 'Status'],
      ['4', 'only in A', ''],
      ['5', 'only in B', ''],
    ]);
    expect(rec.rows[0]).toMatchObject({ remainingA: 10, remainingB: 4, remainingDelta: -6, statusA: 'Not Started' });
    // Identical content (same hash) → nothing to report; different data dates → not run.
    const same = asgBundle([{ taskrsrcId: 1 }], 's1', 'x.xlsx');
    const same2 = asgBundle([{ taskrsrcId: 1 }], 's2', 'y.xlsx');
    same.meta.contentHash = same2.meta.contentHash = 'h';
    expect(run('X-07', [same, same2]).status).toBe('ok');
    const later = asgBundle([{ taskrsrcId: 1, dataDate: DD + 7 }], 'later', 'z.xlsx');
    expect(run('X-07', [same, later]).status).toBe('not-enough-data');
    expect(run('X-07', [same]).status).toBe('not-enough-data');
    // History: project + period start + team.
    const h1 = histBundle([{ periodStart: MON, actualHrs: 1 }], 'h1', 'q.xlsx', '2026-11-20T00:00:00Z');
    const h2 = histBundle([{ periodStart: MON, actualHrs: 2 }], 'h2', 'm.xlsx', '2026-11-30T00:00:00Z');
    expect(run('X-07', [h1, h2]).status).toBe('not-enough-data');
    h1.meta.dataDate = h2.meta.dataDate = '2026-11-15';
    const rh = run('X-07', [h1, h2]);
    expect(rh.findings.map((f) => f.entity.key)).toEqual(['hist:h1~h2', 'hist:h1~h2:612']);
    expect(rh.findings[0]!.values).toMatchObject({ 'differing: Actual Hrs': 1, actualA: 1, actualB: 2 });
  });
  it('between-upload checks read the previous upload; the other checks do not', () => {
    const prev = asgBundle([{ taskrsrcId: 1, remainingHrs: 10 }], 'old', 'a.xlsx', '2026-11-20T00:00:00Z');
    const cur = asgBundle([{ taskrsrcId: 1, remainingHrs: 4 }], 'new', 'b.xlsx', '2026-11-30T00:00:00Z');
    expect(runCheck('X-05', [cur]).status).toBe('not-enough-data');
    const r = runCheck('X-05', [cur], null, null, { previous: [prev] });
    expect(r.findings.map((f) => f.entity.key)).toEqual(['assignments:team 612']);
    expect(runCheck('P6-12', [cur], null, null, { previous: [prev] }).datasetIds).toEqual(['new']);
  });
  it('X-05 changes between two uploads of one source', () => {
    const a1 = asgBundle(
      [{ taskrsrcId: 1, remainingHrs: 10 }, { taskrsrcId: 2 }],
      'a1',
      'a.xlsx',
      '2026-11-20T00:00:00Z',
    );
    const a2 = asgBundle(
      [{ taskrsrcId: 1, remainingHrs: 4 }, { taskrsrcId: 3 }],
      'a2',
      'b.xlsx',
      '2026-11-30T00:00:00Z',
    );
    const h1 = histBundle(
      [{ periodStart: MON, actualHrs: 10 }],
      'h1',
      'a.xlsx',
      '2026-11-20T00:00:00Z',
    );
    const h2 = histBundle(
      [{ periodStart: MON, actualHrs: 10.4 }],
      'h2',
      'b.xlsx',
      '2026-11-30T00:00:00Z',
    );
    const p1 = psrBundle([{ report: 1, ship: 'S040', code: '612', periodActual: 5 }], 'p1');
    const p2 = psrBundle([{ report: 1, ship: 'S040', code: '612', periodActual: null }], 'p2');
    p2.meta.uploadedAt = '2026-12-01T00:00:00Z';
    const vr = wsRows('610', '612', { S040: [[1, 1]] });
    const v1 = pvaBundle(vr, { id: 'v1' });
    const v2 = pvaBundle(
      vr.map((x) => ({ ...x, planned: 2 })),
      { id: 'v2' },
    );
    v2.meta.uploadedAt = '2026-12-01T00:00:00Z';
    const r = run('X-05', [a1, a2, h1, h2, p1, p2, v1, v2]);
    expect(r.counts).toMatchObject({
      'assignments:Remaining': 1,
      'assignments:added': 1,
      'assignments:removed': 1,
      'history:added': 0,
      'PSR:Period Actual': 1,
      'team sheets:Planned': 1,
    });
    expect(r.findings.map((f) => [f.entity.key, f.severity])).toEqual([
      ['assignments:team 612', 'review'],
      ['assignments:keys:a1~a2', 'info'],
      ['PSR:S040 report 1', 'review'],
      ['team sheets:610 612', 'review'],
    ]);
    expect(run('X-05', [a1]).status).toBe('not-enough-data');
  });
  it('X-06 assignment actuals vs history up to the data date', () => {
    const asg = asgBundle([
      { team: '612', actualHrs: 100 },
      { team: '613', actualHrs: 100 },
    ]);
    const hist = histBundle([
      { team: '612', periodStart: MON - 7, actualHrs: 98 },
      { team: '612', periodStart: MON, actualHrs: 50 },
      { team: '613', periodStart: MON - 7, actualHrs: 50 },
      { team: '614', project: 'S.036', periodStart: MON - 7, actualHrs: 50 },
    ]);
    const r = run('X-06', [asg, hist]);
    expect(keys(r)).toEqual(['asg:613']);
    expect(r.counts.teamsCompared).toBe(2);
    expect(run('X-06', [asg]).status).toBe('not-enough-data');
  });
});
