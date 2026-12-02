/**
 * "Show me" presets (R-8.1.6): every `showMeChartPresetId` the checks name (and every preset an insight or a finding
 * names) resolves to a preset; every field it reads exists on the table it queries; and on the synthetic fixtures it
 * queries rows and compiles without errors, with the findings' own filter clauses resolving on that table.
 */
import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { CHECK_DEFINITIONS, reconcileTable } from '@chartmaker/checks';
import { compileChart } from '@chartmaker/chart-engine';
import { runScenario } from '@chartmaker/rebalance';
import type { CanonicalTableName, DataTable, DatasetBundle, DatasetMeta, FieldDef, FilterClause, RebalanceData, ScenarioInputs, UploadFile } from '@chartmaker/contracts';
import { composeEngine } from '../worker/composeEngine';
import { toDataTable } from '../explore/chartSpec';
import { querySpecFor } from '../templates/useTemplateData';
import { filterModelRows, MODEL_SCHEMAS, qualityTable, rebalanceTable, reviewTable, tableOf } from '../templates/modelTables';
import { CHART_PRESETS } from '../integration/charts';
import { presetFields, SHOW_ME_PRESETS, showMePreset } from './showMePresets';
import { reconcileData, reconcilePair } from './ShowMePanel';

const HERE = dirname(fileURLToPath(import.meta.url));
const FIX = resolve(HERE, '../../../../fixtures');

/** Preset ids an insight or a finding names directly (insights/index.ts, rebalance/index.ts). */
function idsInSource(): string[] {
  const files = ['insights/index.ts', 'rebalance/index.ts', 'pva/review-checks.ts'].map((f) => readFileSync(resolve(HERE, '../../../../packages/checks/src', f), 'utf8'));
  return [...new Set(files.flatMap((src) => [...src.matchAll(/(?:chartPresetId|preset):\s*'([a-z0-9.]+)'/gi)].map((m) => m[1]!)))];
}

const CHECK_IDS = [...new Set(CHECK_DEFINITIONS.map((d) => d.showMeChartPresetId))].sort();
const ALL_IDS = [...new Set([...CHECK_IDS, ...idsInSource()])].sort();

function upload(name: string): UploadFile {
  const b = readFileSync(resolve(FIX, 'data-engine', name));
  return { name, bytes: b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer, uploadedAt: '2026-11-30T12:00:00Z' };
}

describe('Show me preset registry', () => {
  it('names a preset for every check (the catalogue uses 26 ids, 27 with the rebalancing results)', () => {
    expect(CHECK_IDS.length).toBeGreaterThanOrEqual(26);
    expect(ALL_IDS).toContain('rb.results.columns');
    expect(ALL_IDS.filter((id) => !showMePreset(id))).toEqual([]);
  });

  it('returns null for an unknown id (the panel shows a notice instead of another chart)', () => {
    expect(showMePreset('no.such.preset')).toBeNull();
    expect(showMePreset(undefined)).toBeNull();
  });

  it('covers every builder preset, and every builder link points at a builder preset', () => {
    for (const p of CHART_PRESETS) expect(SHOW_ME_PRESETS[p.id], p.id).toBeDefined();
    for (const p of Object.values(SHOW_ME_PRESETS)) if (p.builderPresetId) expect(CHART_PRESETS.some((c) => c.id === p.builderPresetId), p.id).toBe(true);
  });

  it.each(ALL_IDS)('%s reads only fields of its model table', (id) => {
    const p = showMePreset(id)!;
    if (p.source.kind !== 'model') return;
    const names = new Set(MODEL_SCHEMAS[p.source.model].map((f) => f.name));
    expect(presetFields(p).filter((f) => !names.has(f))).toEqual([]);
  });
});

describe('Show me presets on the synthetic fixtures', () => {
  it('query rows from the table they name with no missing field, compile without errors and resolve the findings’ filters', async () => {
    const engine = composeEngine();
    const loaded = await engine.load([upload('pva-mini.xlsx'), upload('p6-queries.xlsx')]);
    const datasets: DatasetMeta[] = loaded.datasets;
    const fields = new Map<string, FieldDef[]>();
    for (const d of datasets) fields.set(d.id, await engine.fields(d.id));
    const datasetOf = (table: CanonicalTableName): DatasetMeta => {
      const d = datasets.find((x) => (x.rowCounts[table] ?? 0) > 0);
      if (!d) throw new Error(`no fixture carries ${table}`);
      return d;
    };
    const checks = await engine.runChecks();
    const review = (await engine.review())!;
    const data = JSON.parse(readFileSync(resolve(FIX, 'rebalance/synthetic-data.json'), 'utf8')) as RebalanceData;
    const inputs = JSON.parse(readFileSync(resolve(FIX, 'rebalance/synthetic-base.inputs.json'), 'utf8')) as ScenarioInputs;
    const scenario = runScenario(inputs, data, { lpCheck: false });

    // Findings per preset (their filter clauses must make sense on the preset's table).
    const findings = checks.results.flatMap((r) => r.findings);
    const report: { id: string; missing: string[]; errors: string[]; rows: number; unresolvedFilters: string[] }[] = [];

    for (const id of ALL_IDS) {
      const p = showMePreset(id)!;
      let table: DataTable;
      let missing: string[] = [];
      let unresolvedFilters: string[] = [];
      if (p.source.kind === 'table') {
        const ds = datasetOf(p.source.table);
        const defs = fields.get(ds.id)!;
        const on = new Set(defs.filter((f) => f.tables.includes((p.source as { table: CanonicalTableName }).table)).map((f) => f.name));
        missing = presetFields(p).filter((f) => !on.has(f));
        const spec = p.spec();
        const r = await engine.query(querySpecFor(spec, p.source.table, defs, ds.id, p.pinned ?? []));
        expect(r.unresolvedFields ?? [], id).toEqual([]);
        table = toDataTable(r);
        // Clauses of this preset's findings must resolve on its table.
        const clauses = findings.filter((f) => f.showMe.chartPresetId === id).flatMap((f) => f.showMe.filter);
        if (clauses.length) {
          const q = await engine.query({ datasetIds: [ds.id], table: p.source.table, filters: clauses.slice(0, 1), groupBy: [], measures: [{ as: 'n', agg: 'count', field: 'rowCount' }] });
          unresolvedFilters = q.unresolvedFields ?? [];
        }
      } else if (p.source.kind === 'model') {
        const m = p.source.model;
        table = m.startsWith('review') ? reviewTable(m, review) : m.startsWith('rebalance') ? rebalanceTable(m, scenario) : qualityTable(m, checks, datasets, loaded);
        if (p.scopeToCheck) {
          const checkId = findings.find((f) => f.showMe.chartPresetId === id)?.checkId;
          if (checkId) table = filterModelRows(table, [{ id: 'c', kind: 'values', field: 'checkId', mode: 'include', values: [checkId] }]).table;
        }
      } else if (p.source.kind === 'reconcile') {
        // The worker's diff of two P6 pulls with one data date (fixtures/checks/x07-synthetic.json), filtered to a team.
        const fx = JSON.parse(readFileSync(resolve(FIX, 'checks/x07-synthetic.json'), 'utf8')) as { assignmentsA: Record<string, unknown>[]; assignmentsB: Record<string, unknown>[] };
        const bundle = (id: string, rows: Record<string, unknown>[]): DatasetBundle =>
          ({ meta: { id }, tables: { fact_assignment: rows.map((r) => ({ ...r, activityName: `Activity ${String(r.taskrsrcId)}`, sourceRef: { fileName: `${id}.xlsx`, sheet: 'P6_Data', row: 2 } })) } }) as unknown as DatasetBundle;
        const rec = reconcileTable(bundle('a', fx.assignmentsA), bundle('b', fx.assignmentsB), 'fact_assignment');
        expect(rec.summary).toMatchObject({ onlyInA: 2, onlyInB: 3, changedKeys: 13 });
        const clauses: FilterClause[] = [{ id: 'd', kind: 'values', field: 'dataset', mode: 'include', values: ['a', 'b'] }, { id: 't', kind: 'values', field: 'team', mode: 'include', values: ['618'] }];
        expect(reconcilePair(clauses)).toEqual(['a', 'b']);
        table = reconcileData(rec, clauses);
        expect(new Set(Array.from(table.columns['team'] ?? []))).toEqual(new Set(['618']));
      } else {
        const [a, b] = p.source.sides(undefined);
        for (const side of [a, b]) {
          const ds = datasetOf(side.table);
          const on = new Set(fields.get(ds.id)!.filter((f) => f.tables.includes(side.table)).map((f) => f.name));
          for (const f of [p.source.by, side.field]) if (!on.has(f)) missing.push(`${side.table}.${f}`);
        }
        const [a6, b6] = p.source.sides('X-06');
        expect([a6.table, b6.table]).toEqual(['fact_assignment', 'fact_history']);
        table = tableOf(
          [
            { name: 'team', type: 'string', semantic: 'team' },
            { name: 'a', type: 'number', semantic: 'a' },
            { name: 'b', type: 'number', semantic: 'b' },
          ],
          [
            { team: '611', a: 120, b: 100 },
            { team: '612', a: 80, b: 95 },
          ],
        );
      }
      const rows = table.fields[0] ? (table.columns[table.fields[0].name]?.length ?? 0) : 0;
      const compiled = compileChart(p.spec(), table, { width: 800, height: 400, theme: 'light' });
      const errors = compiled.diagnostics.filter((d) => d.level === 'error').map((d) => d.message);
      // Charts (not tables) plot at least one point.
      const plotted = p.spec().type === 'table' ? rows : compiled.scene.meta.description.table.rows.length;
      report.push({ id, missing, errors, rows: Math.min(rows, plotted), unresolvedFilters });
    }
    expect(report.filter((r) => r.missing.length || r.errors.length || r.unresolvedFilters.length)).toEqual([]);
    // Every preset draws something on the fixtures except the finding tables of checks with no finding there.
    expect(report.filter((r) => r.rows === 0).map((r) => r.id)).toEqual([]);
  }, 60_000);
});
