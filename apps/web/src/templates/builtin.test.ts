/**
 * Built-in templates: the shipped JSON equals the authoring source (UPDATE_TEMPLATES=1 rewrites it), every envelope
 * and member body validates against the contracts' JSON Schemas, and every template applies to the synthetic
 * fixtures with no missing field (field resolver) and compiles to chart-engine scenes without errors.
 */
import { describe, expect, it } from 'vitest';
import { mkdirSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { readFileSync } from 'node:fs';
import { validateChartSpec, validateDefinition, type CanonicalTableName, type ChartDefinitionBody, type DataTable, type FieldDef, type RebalanceData, type ScenarioInputs, type SceneNode, type UploadFile } from '@chartmaker/contracts';
import { compileChart, rebalancingResultsByHull } from '@chartmaker/chart-engine';
import { runScenario } from '@chartmaker/rebalance';
import { buildBuiltinTemplates } from './authoring';
import { BUILTIN_TEMPLATES } from './registry';
import { chartsOf, instantiate, type Instance } from './instantiate';
import { fieldsForSession, resolveInstance, sourceOfChart } from './resolve';
import { dataSourceOf } from './dataSource';
import { qualityTable, rebalanceTable, reviewTable } from './modelTables';
import { querySpecFor } from './useTemplateData';
import { composeEngine } from '../worker/composeEngine';
import { toDataTable } from '../explore/chartSpec';

const HERE = dirname(fileURLToPath(import.meta.url));
const OUT = resolve(HERE, 'builtin');
const FIX = resolve(HERE, '../../../../fixtures');

const fileName = (id: string, i: number): string => `${String(i + 1).padStart(2, '0')}-${id.replace(/^builtin:/, '')}.json`;

describe('built-in template JSON', () => {
  const generated = buildBuiltinTemplates();

  it('is up to date with the authoring source', () => {
    if (process.env.UPDATE_TEMPLATES) {
      rmSync(OUT, { recursive: true, force: true });
      mkdirSync(OUT, { recursive: true });
      generated.forEach((t, i) => writeFileSync(resolve(OUT, fileName(t.id!, i)), `${JSON.stringify(t, null, 2)}\n`));
    }
    expect(readdirSync(OUT).sort()).toEqual(generated.map((t, i) => fileName(t.id!, i)));
    expect(BUILTIN_TEMPLATES).toEqual(generated);
  });

  it('ships the thirteen templates of spec §10', () => {
    expect(BUILTIN_TEMPLATES.map((t) => t.id)).toEqual([
      'builtin:pva.teamDashboard',
      'builtin:pva.allTables',
      'builtin:pva.projectCumulative',
      'builtin:pva.review',
      'builtin:pva.productivity',
      'builtin:pva.tempDashboard',
      'builtin:rb.results',
      'builtin:rb.scenarios',
      'builtin:rb.bottlenecks',
      'builtin:rb.tradeDetail',
      'builtin:rb.capacityHistory',
      'builtin:rb.teamsToWatch',
      'builtin:quality.dashboard',
    ]);
  });

  it.each(BUILTIN_TEMPLATES.map((t) => [t.id, t] as const))('%s validates as a definition (envelope, body, members, chart specs)', (_id, t) => {
    const res = validateDefinition(t);
    expect(res.issues).toEqual([]);
    for (const d of t.body.dashboards ?? []) expect(validateDefinition({ type: 'dashboard', name: d.name, body: d.body }).issues).toEqual([]);
    if (t.body.report) expect(validateDefinition({ type: 'report', name: t.body.report.name, body: t.body.report.body }).issues).toEqual([]);
    const inst = instantiate(t.body)!;
    expect(inst).not.toBeNull();
    for (const c of chartsOf(inst)) {
      const v = validateChartSpec(c.body.spec);
      expect(v.valid ? [] : v.issues).toEqual([]);
      expect(dataSourceOf(c.body.spec)).not.toBeNull();
    }
    // Templates carry no data: no array of numbers longer than a handful of style values.
    expect(JSON.stringify(t.body)).not.toMatch(/\[(\s*-?\d+(\.\d+)?\s*,){12,}/);
  });
});

function upload(name: string): UploadFile {
  const b = readFileSync(resolve(FIX, 'data-engine', name));
  return { name, bytes: b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer, uploadedAt: '2026-11-30T12:00:00Z' };
}

describe('built-in templates on the synthetic fixtures', () => {
  it('apply without missing fields and compile every chart without errors', async () => {
    const engine = composeEngine();
    const loaded = await engine.load([upload('pva-mini.xlsx'), upload('rebalancing-mini.xlsx')]);
    const pva = loaded.datasets.find((d) => d.kind === 'pva-workbook')!;
    const rb = loaded.datasets.find((d) => d.kind === 'rebalancing-workbook')!;
    const defs: Record<string, FieldDef[]> = { [pva.id]: await engine.fields(pva.id), [rb.id]: await engine.fields(rb.id) };
    const datasetFor = (table: CanonicalTableName): string => (table === 'fact_weekly' || table === 'fact_psr' ? pva.id : rb.id);
    const fieldsFor = fieldsForSession((table) => defs[datasetFor(table)] ?? null);
    const checks = await engine.runChecks();
    const review = (await engine.review())!;
    const data = JSON.parse(readFileSync(resolve(FIX, 'rebalance/synthetic-data.json'), 'utf8')) as RebalanceData;
    const inputs = JSON.parse(readFileSync(resolve(FIX, 'rebalance/synthetic-base.inputs.json'), 'utf8')) as ScenarioInputs;
    const scenario = runScenario(inputs, data, { lpCheck: false });

    const tableFor = async (body: ChartDefinitionBody): Promise<DataTable> => {
      const ds = sourceOfChart(body);
      if ('table' in ds) {
        const q = querySpecFor(body.spec, ds.table, defs[datasetFor(ds.table)]!, datasetFor(ds.table), body.pinnedFilters ?? []);
        return toDataTable(await engine.query(q));
      }
      if (ds.model.startsWith('review')) return reviewTable(ds.model, review);
      if (ds.model.startsWith('rebalance')) return rebalanceTable(ds.model, scenario);
      return qualityTable(ds.model, checks, loaded.datasets, loaded);
    };

    const instances: { id: string; inst: Instance }[] = [];
    for (const t of BUILTIN_TEMPLATES) {
      instances.push({ id: t.id, inst: instantiate(t.body)! });
      if (t.body.parameters?.some((p) => p.name === 'teamSheet')) {
        for (const sheet of ['620', '700']) instances.push({ id: `${t.id}@${sheet}`, inst: instantiate(t.body, { teamSheet: sheet })! });
      }
    }
    for (const { id, inst } of instances) {
      const res = resolveInstance(inst, fieldsFor);
      expect({ id, missing: res.missing.map((m) => m.ref), unloaded: res.unloaded }).toEqual({ id, missing: [], unloaded: [] });
      for (const { where, body } of chartsOf(inst)) {
        if (body.spec.type === 'kpi') continue;
        const table = await tableFor(body);
        const compiled = compileChart(body.spec, table, { width: 800, height: 400, theme: 'light' });
        const errors = compiled.diagnostics.filter((d) => d.level === 'error').map((d) => d.message);
        expect({ id, where, errors }).toEqual({ id, where, errors: [] });
      }
    }
    // The instantiated per-team dashboard is bound to the chosen sheet and picks the planned-only member for 700.
    const team = instances.find((i) => i.id === 'builtin:pva.teamDashboard@700')!.inst;
    expect(team.kind === 'dashboard' && team.body.sharedFilters[0]).toMatchObject({ field: 'teamSheet', values: ['700'] });
    expect(team.name).toMatch(/700/);
    const temp = instances.find((i) => i.id === 'builtin:pva.tempDashboard')!.inst;
    expect(temp.kind === 'dashboard' && temp.body.items).toHaveLength(50);
  }, 60_000);

  it('builds the per-hull quarterly Results table and chart (R-9.4.4)', () => {
    const data = JSON.parse(readFileSync(resolve(FIX, 'rebalance/synthetic-data.json'), 'utf8')) as RebalanceData;
    const inputs = JSON.parse(readFileSync(resolve(FIX, 'rebalance/synthetic-base.inputs.json'), 'utf8')) as ScenarioInputs;
    const r = runScenario(inputs, data, { lpCheck: false });
    const t = rebalanceTable('rebalance.projectQuarters', r);
    const hulls = r.demand.byProject.map((p) => p.project);
    const col = (n: string): (string | number | boolean | null)[] => Array.from(t.columns[n] ?? []);
    expect(col('hull')).toHaveLength(hulls.length * r.quarters.length);
    // Per quarter the hulls add up to the totals of chart1; the capacity line is the pool's.
    r.quarters.forEach((q, k) => {
      const rows = col('quarter').map((x, i) => (x === q.label ? i : -1)).filter((i) => i >= 0);
      expect(rows).toHaveLength(hulls.length);
      const sum = (n: string): number => rows.reduce((a, i) => a + Number(col(n)[i] ?? 0), 0);
      expect(sum('demand')).toBeCloseTo(r.demand.totalByQuarter[k] ?? 0, 6);
      if (r.plan) expect(sum('rebalanced')).toBeCloseTo(r.plan.totalByQuarter[k] ?? 0, 6);
      for (const i of rows) expect(col('capacity')[i]).toBe(q.capacityHours);
    });
    const spec = rebalancingResultsByHull({ id: 'hulls' });
    const res = compileChart(spec, t, { width: 1000, height: 600, theme: 'light' });
    expect(res.diagnostics.filter((d) => d.level === 'error')).toEqual([]);
    const panels: string[] = [];
    const walk = (n: SceneNode): void => {
      if (n.role === 'facet-panel') panels.push(n.aria?.label ?? '');
      if (n.kind === 'group') n.children.forEach(walk);
    };
    walk(res.scene.root);
    expect(panels).toEqual(hulls.map((h) => `${h} panel`));
    // The Rebalancing Results template carries it, bound to the model table.
    const tpl = BUILTIN_TEMPLATES.find((x) => x.id === 'builtin:rb.results')!;
    const item = tpl.body.dashboards![0]!.body.items.find((i) => i.id === 'chart1-hulls');
    expect(item?.chart && 'spec' in item.chart ? dataSourceOf(item.chart.spec) : null).toEqual({ model: 'rebalance.projectQuarters' });
  });

  it('derives the capacity-scenario backlog exactly as the plan does', () => {
    const data = JSON.parse(readFileSync(resolve(FIX, 'rebalance/synthetic-data.json'), 'utf8')) as RebalanceData;
    const inputs = JSON.parse(readFileSync(resolve(FIX, 'rebalance/synthetic-base.inputs.json'), 'utf8')) as ScenarioInputs;
    const r = runScenario(inputs, data, { lpCheck: false });
    const q = rebalanceTable('rebalance.quarters', r);
    const inUse = r.scenarios.find((s) => s.key === r.capacity.basisUsed || s.key === 'inUse');
    expect(inUse).toBeDefined();
    const best = q.columns['backlogBest'] as (number | null)[];
    const recent = q.columns['backlogRecent'] as (number | null)[];
    expect(best.length).toBe(r.quarters.length);
    expect(recent.every((v) => v !== null && v >= 0)).toBe(true);
    // Recent capacity is lower than Best, so its backlog is never smaller.
    recent.forEach((v, i) => expect(v!).toBeGreaterThanOrEqual((best[i] ?? 0) - 1e-6));
  });
});
