/**
 * Stand-in implementation of the worker `EngineApi`, used until `@chartmaker/data-engine` and `@chartmaker/checks`
 * are integrated. It cannot parse workbooks (uploads are reported as "not recognised yet"); it serves a SYNTHETIC
 * demo dataset so every page can be exercised end to end.
 *
 * TODO(integration): the worker (src/worker/engine.worker.ts) switches to the real packages automatically when they
 * export `DataEngine` / `runAllChecks`; delete this folder once they are merged.
 */
import type {
  CheckRunSummary,
  DataOverrides,
  DatasetMeta,
  DimProject,
  DimTeam,
  EngineApi,
  ExportRowsResult,
  FacetCounts,
  FacetRequest,
  FieldDef,
  FilterState,
  Id,
  LoadResult,
  ParseReport,
  QueryResult,
  QuerySpec,
  ScenarioComparison,
  ScenarioInputs,
  ScenarioResult,
  ThresholdProfileBody,
  UploadFile,
  CanonicalTableName,
} from '@chartmaker/contracts';
import { FIELD_CATALOGUE } from '@chartmaker/contracts';
import { mergedClauses } from '../../filters/model';
import {
  DEMO_FILE_NAME,
  DEMO_FIRST_WEEK,
  DEMO_LAST_WEEK,
  demoAssignments,
  demoProjects,
  demoTeams,
  demoWeekly,
  type DemoRow,
} from './demoData';
import { runFacets, runQuery, filterRows, type FilterContext } from './queryEngine';
import { rateWorkstream, runStandInChecks } from './standInChecks';

/** Message used when a workbook arrives before the data engine is integrated. */
export const STAND_IN_REJECT_REASON =
  'Workbook parsing is not available in this build yet (the data engine is being integrated). Try the synthetic demo.';

interface Table {
  table: CanonicalTableName;
  rows: DemoRow[];
}

/** The stand-in engine. */
export class StandInEngine implements EngineApi {
  /** True for the stand-in (the UI shows a "synthetic demo" banner). */
  readonly isStandIn = true;
  private datasets = new Map<Id, { meta: DatasetMeta; data: Table }>();
  private overrides: DataOverrides = {};
  private lastSummary: CheckRunSummary | null = null;

  async load(files: UploadFile[], overrides?: DataOverrides): Promise<LoadResult> {
    if (overrides) this.overrides = overrides;
    const result: LoadResult = { datasets: [], reports: [], rejected: [] };
    for (const f of files) {
      if (!isDemoFile(f)) {
        result.rejected.push({ fileName: f.name, reason: STAND_IN_REJECT_REASON });
        result.reports.push({
          fileName: f.name,
          report: { fileName: f.name, status: 'failed', sheets: [], items: [], warnings: [], rowCounts: {}, error: STAND_IN_REJECT_REASON },
        });
        continue;
      }
      for (const [meta, data] of this.buildDemo(f)) {
        this.datasets.set(meta.id, { meta, data });
        result.datasets.push(meta);
        result.reports.push({ fileName: f.name, report: demoReport(meta) });
      }
    }
    this.applyOverrides();
    return result;
  }

  async removeDataset(id: Id): Promise<void> {
    this.datasets.delete(id);
  }

  async listDatasets(): Promise<DatasetMeta[]> {
    return [...this.datasets.values()].map((d) => d.meta);
  }

  async setOverrides(overrides: DataOverrides): Promise<void> {
    this.overrides = overrides;
    this.applyOverrides();
  }

  async fields(datasetId: Id): Promise<FieldDef[]> {
    const d = this.datasets.get(datasetId);
    if (!d) return [];
    const keys = new Set(Object.keys(d.data.rows[0] ?? {}));
    return FIELD_CATALOGUE.filter((f) => keys.has(f.name)).map((f) => ({ ...f, tables: [d.data.table] }));
  }

  async teams(): Promise<DimTeam[]> {
    if (this.datasets.size === 0) return [];
    const teams = demoTeams();
    for (const e of this.overrides.teams ?? []) {
      const t = teams.find((x) => x.code === e.code);
      if (t) Object.assign(t, e, { isEdited: true });
    }
    return teams;
  }

  async projects(): Promise<DimProject[]> {
    if (this.datasets.size === 0) return [];
    return demoProjects().map((p) => {
      const o = this.overrides.projectCopy?.[p.key];
      return o === undefined ? p : { ...p, isCopy: o, classificationSource: 'user' };
    });
  }

  async query(spec: QuerySpec): Promise<QueryResult> {
    return runQuery(this.rowsFor(spec.datasetIds, spec.table), spec, this.ctx());
  }

  async facets(request: FacetRequest): Promise<FacetCounts> {
    // EngineApi returns one FacetCounts: the UI asks per field (see `facetsFor`); only the first field is answered.
    const all = runFacets(this.rowsFor(request.datasetIds, request.table), { ...request, fields: request.fields.slice(0, 1) }, this.ctx());
    return all[0] ?? { field: '', values: [], total: 0, truncated: false };
  }

  async runChecks(profile?: ThresholdProfileBody, filters?: FilterState): Promise<CheckRunSummary> {
    const clauses = filters ? mergedClauses(filters) : [];
    const ctx = this.ctx();
    const weekly = filterRows(this.allRows('fact_weekly'), clauses, ctx);
    const asg = filterRows(this.allRows('fact_assignment'), clauses, ctx);
    const summary = runStandInChecks(weekly, asg, [...this.datasets.keys()], profile);
    if (!filters) this.lastSummary = summary;
    return summary;
  }

  async exportRows(spec: QuerySpec): Promise<ExportRowsResult> {
    const res = runQuery(this.rowsFor(spec.datasetIds, spec.table), spec, this.ctx());
    const rows: (string | number | boolean | null)[][] = [];
    for (let i = 0; i < res.rowCount; i++) {
      rows.push(res.columns.map((c) => (c as ReadonlyArray<string | number | boolean | null>)[i] ?? null));
    }
    return { columns: res.fields.map((f) => f.label ?? f.name), rows };
  }

  async runScenario(_inputs: ScenarioInputs, _datasetId?: Id): Promise<ScenarioResult> {
    throw new Error('Rebalancing runs on the main thread until the data engine provides P6 rows (stand-in engine).');
  }

  async compareScenarios(_inputs: ScenarioInputs[], _datasetId?: Id): Promise<ScenarioComparison> {
    throw new Error('Rebalancing runs on the main thread until the data engine provides P6 rows (stand-in engine).');
  }

  // ── internals ──────────────────────────────────────────────────────────────────────────────

  private ctx(): FilterContext {
    const ratingCache = new Map<string, string>();
    const weekly = this.allRows('fact_weekly');
    return {
      latestWeek: DEMO_LAST_WEEK,
      badges: this.lastSummary?.badges ?? {},
      ratingOf: (row) => {
        const ws = row.workstream;
        if (typeof ws !== 'string') return undefined;
        let r = ratingCache.get(ws);
        if (!r) {
          r = rateWorkstream(weekly.filter((w) => w.workstream === ws));
          ratingCache.set(ws, r);
        }
        return r;
      },
    };
  }

  private allRows(table: CanonicalTableName): DemoRow[] {
    return [...this.datasets.values()].filter((d) => d.data.table === table).flatMap((d) => d.data.rows);
  }

  private rowsFor(ids: Id[], table: CanonicalTableName): DemoRow[] {
    const chosen = ids.length ? ids.map((id) => this.datasets.get(id)).filter((d) => !!d) : [...this.datasets.values()];
    return chosen.filter((d) => d.data.table === table).flatMap((d) => d.data.rows);
  }

  private applyOverrides(): void {
    const copy = this.overrides.projectCopy ?? {};
    for (const d of this.datasets.values()) {
      for (const r of d.data.rows) {
        const key = String(r.project ?? '');
        if (key in copy) r.isCopy = !!copy[key];
        else if (key === 'S.040aa-1') r.isCopy = true;
      }
    }
  }

  private buildDemo(f: UploadFile): [DatasetMeta, Table][] {
    const weekly = demoWeekly();
    const asg = demoAssignments();
    const base = {
      fileName: f.name,
      fileSize: f.bytes.byteLength,
      uploadedAt: f.uploadedAt,
      sheets: ['610', '620', '630', '640', '650', '670', '680', '690', 'Raw Data (Parsed)', 'P6_Data'],
    };
    const pva: DatasetMeta = {
      ...base,
      id: 'demo-pva',
      name: 'Synthetic demo – Planned vs Actual',
      kind: 'pva-workbook',
      dataDate: '2026-11-08',
      reportWeekRange: { first: 1, last: 45 },
      isoWeekRange: { first: DEMO_FIRST_WEEK, last: DEMO_LAST_WEEK },
      rowCounts: { fact_weekly: weekly.length, dim_team: demoTeams().length },
      detection: {
        kind: 'pva-workbook',
        rule: 'stand-in:synthetic-demo',
        confidence: 1,
        matchedSheets: ['610', '620'],
        matchedHeaders: ['Planned', 'Actual'],
        notes: ['Synthetic demo data generated in the browser (no company data).'],
      },
    };
    const p6: DatasetMeta = {
      ...base,
      id: 'demo-p6',
      name: 'Synthetic demo – P6 assignments',
      kind: 'p6-assignments',
      dataDate: '2026-11-15',
      rowCounts: { fact_assignment: asg.length },
      detection: {
        kind: 'p6-assignments',
        rule: 'stand-in:synthetic-demo',
        confidence: 1,
        matchedSheets: ['P6_Data'],
        matchedHeaders: ['taskrsrc_id', 'Remaining Hrs'],
      },
    };
    return [
      [pva, { table: 'fact_weekly', rows: weekly }],
      [p6, { table: 'fact_assignment', rows: asg }],
    ];
  }
}

function isDemoFile(f: UploadFile): boolean {
  if (f.name !== DEMO_FILE_NAME) return false;
  try {
    const json = JSON.parse(new TextDecoder().decode(f.bytes)) as { chartmakerDemo?: number };
    return json.chartmakerDemo === 1;
  } catch {
    return false;
  }
}

function demoReport(meta: DatasetMeta): ParseReport {
  const rows = Object.values(meta.rowCounts).reduce((a, b) => a + (b ?? 0), 0);
  const report: ParseReport = {
    datasetId: meta.id,
    fileName: meta.fileName,
    kind: meta.kind,
    detection: meta.detection,
    status: 'ok-with-warnings',
    sheets:
      meta.kind === 'pva-workbook'
        ? [
            { sheet: '610', role: 'pva-team-sheet', status: 'read', rowsRead: Math.round(rows / 2), rowsSkipped: 0, blocksFound: 2 },
            { sheet: '670', role: 'pva-team-sheet', status: 'read', rowsRead: rows - Math.round(rows / 2), rowsSkipped: 0, blocksFound: 2 },
            { sheet: 'Productivity Report', role: 'pva-productivity-report', status: 'skipped', rowsRead: 0, rowsSkipped: 0, reason: 'Layout only – no data.' },
          ]
        : [{ sheet: 'P6_Data', role: 'p6-assignments', status: 'read', rowsRead: rows, rowsSkipped: 0 }],
    items: [
      { action: 'read', scope: 'table', description: `${rows.toLocaleString('en-US')} synthetic rows`, count: rows },
      { action: 'skipped', scope: 'sheet', description: 'sheet Productivity Report', reasonCode: 'layout-only', reason: 'Layout only, no data to read.' },
    ],
    warnings: [
      { code: 'synthetic', level: 'info', message: 'This is generated demo data (stand-in engine), not an uploaded workbook.' },
    ],
    rowCounts: meta.rowCounts,
  };
  if (meta.reportWeekRange) report.reportWeekRange = meta.reportWeekRange;
  if (meta.isoWeekRange) report.isoWeekRange = meta.isoWeekRange;
  if (meta.dataDate) report.dataDate = meta.dataDate;
  return report;
}
