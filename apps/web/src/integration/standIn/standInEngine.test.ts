import { describe, expect, it } from 'vitest';
import { StandInEngine, STAND_IN_REJECT_REASON } from './standInEngine';
import { DEMO_FILE_NAME } from './demoData';
import { composeEngine, probePackages } from '../../worker/composeEngine';

const demo = () => ({ name: DEMO_FILE_NAME, bytes: new TextEncoder().encode(JSON.stringify({ chartmakerDemo: 1 })).buffer as ArrayBuffer, uploadedAt: '2026-11-30T12:00:00Z' });

describe('stand-in engine', () => {
  it('rejects workbooks with a clear reason and loads the synthetic demo', async () => {
    const e = new StandInEngine();
    const res = await e.load([{ name: 'x.xlsx', bytes: new ArrayBuffer(4), uploadedAt: '2026-11-30T12:00:00Z' }, demo()]);
    expect(res.rejected).toEqual([{ fileName: 'x.xlsx', reason: STAND_IN_REJECT_REASON }]);
    expect(res.datasets.map((d) => d.id)).toEqual(['demo-pva', 'demo-p6']);
    expect(res.datasets[0]!.uploadedAt).toBe('2026-11-30T12:00:00Z');
    expect((await e.fields('demo-pva')).map((f) => f.name)).toContain('planned');
  });

  it('filter then aggregate equals aggregate of filtered rows', async () => {
    const e = new StandInEngine();
    await e.load([demo()]);
    const all = await e.query({ datasetIds: ['demo-pva'], table: 'fact_weekly', filters: [], groupBy: [{ field: 'team' }], measures: [{ as: 'a', agg: 'sum', field: 'actual' }] });
    const one = await e.query({
      datasetIds: ['demo-pva'],
      table: 'fact_weekly',
      filters: [{ id: 'values:team', kind: 'values', field: 'team', mode: 'include', values: ['612'] }],
      groupBy: [],
      measures: [{ as: 'a', agg: 'sum', field: 'actual' }],
    });
    const teams = all.columns[0] as string[];
    const sums = all.columns[1] as number[];
    expect(one.columns[1] ?? one.columns[0]).toBeDefined();
    expect((one.columns[0] as number[])[0]).toBeCloseTo(sums[teams.indexOf('612')]!, 6);
  });

  it('computes faceted counts excluding the field’s own clause', async () => {
    const e = new StandInEngine();
    await e.load([demo()]);
    const filters = [
      { id: 'values:team', kind: 'values' as const, field: 'team', mode: 'include' as const, values: ['612'] },
      { id: 'values:hull', kind: 'values' as const, field: 'hull', mode: 'include' as const, values: ['S040'] },
    ];
    const team = await e.facets({ datasetIds: ['demo-pva'], table: 'fact_weekly', fields: ['team'], filters });
    // Team counts ignore the team clause but respect the hull clause: every team shows its S040 rows (45 weeks).
    expect(team.values.find((v) => v.value === '618')?.count).toBe(45);
    expect(team.values.find((v) => v.value === '612')?.selected).toBe(true);
    const hull = await e.facets({ datasetIds: ['demo-pva'], table: 'fact_weekly', fields: ['hull'], filters });
    expect(hull.values.map((v) => v.count)).toEqual([45, 45, 45]);
  });

  it('applies week presets, trees, ranges and windows', async () => {
    const e = new StandInEngine();
    await e.load([demo()]);
    const q = await e.query({
      datasetIds: ['demo-pva'],
      table: 'fact_weekly',
      filters: [
        { id: 'week', kind: 'weekRange', preset: 'lastNWeeks', n: 4 },
        { id: 'tree:org', kind: 'tree', tree: 'org', selections: [{ path: ['6100'] }, { path: ['6100', '61', '610'], mode: 'exclude' }] },
      ],
      groupBy: [{ field: 'isoWeek' }],
      measures: [{ as: 'p', agg: 'sum', field: 'planned' }],
      windows: [{ kind: 'cumulative', measure: 'p', as: 'cp' }],
    });
    expect(q.columns[0]).toEqual(['2026-W42', '2026-W43', '2026-W44', '2026-W45']);
    const p = q.columns[1] as number[];
    const cp = q.columns[2] as number[];
    expect(cp[3]).toBeCloseTo(p.reduce((a, b) => a + b, 0), 6);
  });

  it('runs stand-in checks with badges, ratings and insights; profile overrides apply', async () => {
    const e = new StandInEngine();
    await e.load([demo()]);
    const s = await e.runChecks();
    expect(s.results.map((r) => r.checkId)).toEqual(['PVA-03', 'PVA-01', 'P6-02', 'P6-09']);
    expect(Object.keys(s.badges).some((k) => k.startsWith('team:'))).toBe(true);
    expect(Object.keys(s.ratings).length).toBeGreaterThan(0);
    expect(s.insights[0]?.severity).toBe('high');
    const off = await e.runChecks({ values: {}, isTeamDefault: false, disabledChecks: ['P6-02'] });
    expect(off.results.map((r) => r.checkId)).not.toContain('P6-02');
  });

  it('copy-flag overrides change projects and rows', async () => {
    const e = new StandInEngine();
    await e.load([demo()]);
    await e.setOverrides({ projectCopy: { 'S.040aa-1': false } });
    expect((await e.projects()).find((p) => p.key === 'S.040aa-1')).toMatchObject({ isCopy: false, classificationSource: 'user' });
  });
});

describe('worker composition', () => {
  it('uses the stand-in until data-engine exports DataEngine', async () => {
    expect(probePackages({}, {})).toEqual({});
    const info = await composeEngine({}).engineInfo();
    expect(info.standIn).toBe(true);
  });

  it('delegates to DataEngine and runAllChecks when they exist', async () => {
    class FakeDataEngine {
      async listDatasets() {
        return [];
      }
      bundles() {
        return [];
      }
    }
    const engine = composeEngine(probePackages({ DataEngine: FakeDataEngine }, { runAllChecks: () => ({ results: [], insights: [], ratings: {}, badges: { 'team:1': 'high' }, durationMs: 1 }) }));
    expect((await engine.engineInfo()).standIn).toBe(false);
    expect(await engine.listDatasets()).toEqual([]);
    expect((await engine.runChecks()).badges).toEqual({ 'team:1': 'high' });
  });
});
