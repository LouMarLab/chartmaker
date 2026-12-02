/**
 * `DataEngine` – the data part of the worker API ({@link EngineApi}): load uploads into datasets, keep
 * them side by side (two pulls of the same kind coexist; week-over-week is a query across both), apply
 * user overrides, resolve the field catalogue, and answer queries, facets and exports from the columnar
 * store. Checks and rebalancing get the canonical bundles via {@link DataEngine.getBundles} and
 * {@link DataEngine.toRebalanceData}.
 *
 * @packageDocumentation
 */
import type {
  CanonicalTableName,
  DataOverrides,
  DatasetBundle,
  DatasetMeta,
  DimProject,
  DimTeam,
  DimWeek,
  EngineApi,
  ExportRowsResult,
  FacetCounts,
  FacetRequest,
  FieldDef,
  Id,
  LoadResult,
  QueryResult,
  QuerySpec,
  RebalanceData,
  UploadFile,
} from '@chartmaker/contracts';
import { FIELD_CATALOGUE } from '@chartmaker/contracts';
import {
  readUploadDetailed,
  UnrecognisedFileError,
  type ParsedDataset,
  type ReadUploadOptions,
} from './read-upload';
import { TableStore } from './store/table-store';
import { executeQuery } from './query/execute';
import { facetAll } from './query/facets';
import type { QueryContext, QueryEnv, QuerySource } from './query/fields';
import { applyTeamOverrides, TeamMasterBuilder } from './model/dims';
import { serialToIsoDateTime, isoDateToSerial } from './calendar/excel-serial';
import { toRebalanceRows } from './rebalance-data';

/** The data methods of {@link EngineApi} that {@link DataEngine} implements. */
export type DataEngineApi = Pick<
  EngineApi,
  | 'load'
  | 'removeDataset'
  | 'listDatasets'
  | 'setOverrides'
  | 'fields'
  | 'teams'
  | 'projects'
  | 'query'
  | 'facets'
  | 'exportRows'
>;

interface Loaded {
  bundle: DatasetBundle;
  teamNumeric?: Uint8Array;
  stores: Map<CanonicalTableName, TableStore>;
  /** Original `isCopy` of fact rows (restored when a project-copy override is removed). */
  origCopy: Map<object, boolean>;
}

/** Engine options. */
export interface DataEngineOptions {
  /** Options passed to {@link readUploadDetailed} for every file (except `uploadedAt`). */
  read?: Omit<ReadUploadOptions, 'uploadedAt'>;
}

/** In-memory dataset registry + query engine (runs in a Web Worker or in Node). */
export class DataEngine implements DataEngineApi {
  private readonly datasets = new Map<Id, Loaded>();
  /** Removed datasets kept for undo, with their former position in load order. */
  private readonly parked = new Map<Id, { loaded: Loaded; position: number }>();
  private overrides: DataOverrides = {};
  private context: QueryContext = {};
  private version = 0;
  private teamCache: DimTeam[] | null = null;
  private projectCache: DimProject[] | null = null;
  private weekCache: Map<string, DimWeek> | null = null;
  private readonly opts: DataEngineOptions;

  constructor(opts: DataEngineOptions = {}) {
    this.opts = opts;
  }

  // ---- loading ------------------------------------------------------------------------------------

  /** Loads files (see {@link DataEngine.loadSync}). */
  async load(files: UploadFile[], overrides?: DataOverrides): Promise<LoadResult> {
    return this.loadSync(files, overrides);
  }

  /** Synchronous {@link DataEngine.load}. */
  loadSync(files: UploadFile[], overrides?: DataOverrides): LoadResult {
    if (overrides) this.overrides = overrides;
    const result: LoadResult = { datasets: [], reports: [], rejected: [] };
    for (const f of files) {
      try {
        const parsed = readUploadDetailed(new Uint8Array(f.bytes), f.name, {
          ...this.opts.read,
          uploadedAt: f.uploadedAt,
        });
        for (const p of parsed) {
          this.add(p);
          result.datasets.push(p.bundle.meta);
          result.reports.push({ fileName: f.name, report: p.bundle.report });
        }
      } catch (e) {
        const reason = (e as Error).message;
        result.rejected.push({ fileName: f.name, reason });
        if (e instanceof UnrecognisedFileError)
          result.reports.push({ fileName: f.name, report: e.report });
        else {
          result.reports.push({
            fileName: f.name,
            report: {
              fileName: f.name,
              status: 'failed',
              sheets: [],
              items: [],
              warnings: [],
              rowCounts: {},
              error: reason,
            },
          });
        }
      }
    }
    this.linkHistoryDataDates();
    this.applyOverrides();
    return result;
  }

  /** Adds already-parsed datasets (tests, or bundles produced elsewhere). */
  addDatasets(items: readonly (ParsedDataset | DatasetBundle)[]): void {
    for (const it of items) this.add('bundle' in it ? it : { bundle: it });
    this.linkHistoryDataDates();
    this.applyOverrides();
  }

  private add(p: ParsedDataset): void {
    const loaded: Loaded = { bundle: p.bundle, stores: new Map(), origCopy: new Map() };
    if (p.teamNumeric) loaded.teamNumeric = p.teamNumeric;
    for (const t of ['fact_assignment', 'fact_history'] as const) {
      for (const r of p.bundle.tables[t] ?? []) loaded.origCopy.set(r, r.isCopy);
    }
    for (const r of p.bundle.tables.dim_project) loaded.origCopy.set(r, r.isCopy);
    this.datasets.delete(p.bundle.meta.id);
    this.datasets.set(p.bundle.meta.id, loaded);
    this.changed();
  }

  /** History datasets without a data date take it from an assignments dataset (same file first). */
  private linkHistoryDataDates(): void {
    const all = [...this.datasets.values()];
    for (const l of all) {
      const b = l.bundle;
      const hist = b.tables.fact_history;
      if (!hist || b.meta.dataDate) continue;
      const donor =
        all.find(
          (x) =>
            x.bundle.tables.fact_assignment &&
            x.bundle.meta.dataDate &&
            x.bundle.meta.fileName === b.meta.fileName &&
            x.bundle.meta.uploadedAt === b.meta.uploadedAt,
        ) ??
        [...all].reverse().find((x) => x.bundle.tables.fact_assignment && x.bundle.meta.dataDate);
      if (!donor) continue;
      const dd = donor.bundle.meta.dataDate!;
      const serial = isoDateToSerial(dd);
      for (const r of hist) r.isAfterDataDate = r.periodStart > serial;
      b.meta.dataDate = dd;
      b.report.dataDate = dd;
      b.report.warnings.push({
        code: 'data-date-linked',
        level: 'info',
        message: `Data date ${dd} taken from ${donor.bundle.meta.name} for "after data date" flags`,
      });
      for (const s of l.stores.values()) s.invalidate(true);
      this.changed();
    }
  }

  /** Removes a dataset. */
  async removeDataset(id: Id): Promise<void> {
    this.removeDatasetSync(id);
  }

  /** Synchronous {@link DataEngine.removeDataset}. */
  removeDatasetSync(id: Id): void {
    this.parked.delete(id);
    if (this.datasets.delete(id)) this.changed();
  }

  /**
   * Removes a dataset but keeps its parsed state aside so {@link DataEngine.restoreDatasetSync} can put it back
   * without re-parsing (the UI's "Undo" after Remove). Returns `false` when the id is not loaded.
   */
  parkDatasetSync(id: Id): boolean {
    const loaded = this.datasets.get(id);
    if (!loaded) return false;
    const position = [...this.datasets.keys()].indexOf(id);
    this.parked.set(id, { loaded, position });
    this.datasets.delete(id);
    this.changed();
    return true;
  }

  /** Puts a parked dataset back at its former position in load order. Returns its metadata, or `null`. */
  restoreDatasetSync(id: Id): DatasetMeta | null {
    const p = this.parked.get(id);
    if (!p) return null;
    this.parked.delete(id);
    const entries = [...this.datasets.entries()];
    entries.splice(Math.min(p.position, entries.length), 0, [id, p.loaded]);
    this.datasets.clear();
    for (const [k, v] of entries) this.datasets.set(k, v);
    for (const s of p.loaded.stores.values()) s.invalidate(true);
    this.linkHistoryDataDates();
    this.applyOverrides();
    return p.loaded.bundle.meta;
  }

  /** Frees a parked dataset (the undo window closed). */
  discardParkedSync(id: Id): void {
    this.parked.delete(id);
  }

  /** Ids of parked datasets (tests). */
  parkedIds(): Id[] {
    return [...this.parked.keys()];
  }

  /** Metadata of every loaded dataset, in load order. */
  async listDatasets(): Promise<DatasetMeta[]> {
    return this.listDatasetsSync();
  }

  /** Synchronous {@link DataEngine.listDatasets}. */
  listDatasetsSync(): DatasetMeta[] {
    return [...this.datasets.values()].map((l) => l.bundle.meta);
  }

  /** Every loaded bundle (checks and rebalancing read the canonical tables from here). */
  getBundles(): DatasetBundle[] {
    return [...this.datasets.values()].map((l) => l.bundle);
  }

  /** One bundle by id. */
  getBundle(id: Id): DatasetBundle | undefined {
    return this.datasets.get(id)?.bundle;
  }

  // ---- overrides / context ------------------------------------------------------------------------

  /** Replaces the user overrides (project copy flags, team-master edits) and re-applies them. */
  async setOverrides(overrides: DataOverrides): Promise<void> {
    this.setOverridesSync(overrides);
  }

  /** Synchronous {@link DataEngine.setOverrides}. */
  setOverridesSync(overrides: DataOverrides): void {
    this.overrides = overrides;
    this.applyOverrides();
  }

  private applyOverrides(): void {
    const pc = this.overrides.projectCopy ?? {};
    const norm = (s: string): string => s.trim().toUpperCase();
    const map = new Map(Object.entries(pc).map(([k, v]) => [norm(k), v]));
    for (const l of this.datasets.values()) {
      let touched = false;
      for (const t of ['fact_assignment', 'fact_history'] as const) {
        for (const r of l.bundle.tables[t] ?? []) {
          const want = map.get(norm(r.project)) ?? l.origCopy.get(r) ?? r.isCopy;
          if (r.isCopy !== want) {
            r.isCopy = want;
            touched = true;
          }
        }
      }
      for (const d of l.bundle.tables.dim_project) {
        const o = [d.key, ...d.aliases].map(norm).find((k) => map.has(k));
        const want = o !== undefined ? map.get(o)! : (l.origCopy.get(d) ?? d.isCopy);
        if (o !== undefined) d.classificationSource = 'user';
        if (d.isCopy !== want) {
          d.isCopy = want;
          touched = true;
        }
      }
      if (touched) for (const s of l.stores.values()) s.invalidate(true);
    }
    this.changed();
  }

  /** Sets the check-derived query context (badges, findings per check, ratings). */
  setQueryContext(ctx: QueryContext): void {
    this.context = ctx;
    this.changed();
  }

  private changed(): void {
    this.version++;
    this.teamCache = null;
    this.projectCache = null;
    this.weekCache = null;
  }

  // ---- dimensions ---------------------------------------------------------------------------------

  /** Team master: union over all datasets with overrides applied. */
  async teams(): Promise<DimTeam[]> {
    return this.teamsSync();
  }

  /** Synchronous {@link DataEngine.teams}. */
  teamsSync(): DimTeam[] {
    if (!this.teamCache) {
      const b = new TeamMasterBuilder();
      for (const l of this.datasets.values()) {
        const fam = l.bundle.tables.rebalancing_inputs?.tradeFamilies;
        if (fam && fam.length > 0)
          b.setFamilyNames(Object.fromEntries(fam.map((f) => [f.code, f.name])));
        b.addDimTeams(l.bundle.tables.dim_team);
      }
      this.teamCache = applyTeamOverrides(b.build(), this.overrides.teams);
    }
    return this.teamCache;
  }

  /** Projects: union over all datasets (by key; aliases merged), overrides applied. */
  async projects(): Promise<DimProject[]> {
    return this.projectsSync();
  }

  /** Synchronous {@link DataEngine.projects}. */
  projectsSync(): DimProject[] {
    if (!this.projectCache) {
      const m = new Map<string, DimProject>();
      for (const l of this.datasets.values()) {
        for (const d of l.bundle.tables.dim_project) {
          const e = m.get(d.key);
          if (!e) {
            m.set(d.key, { ...d, aliases: [...d.aliases] });
            continue;
          }
          for (const a of d.aliases) if (!e.aliases.includes(a)) e.aliases.push(a);
          e.aliases.sort();
          if (d.isCountedHull) e.isCountedHull = true;
          if (!e.name && d.name) e.name = d.name;
          if (!e.duplicateOf && d.duplicateOf) e.duplicateOf = d.duplicateOf;
          if (d.classificationSource !== 'rule') {
            e.classificationSource = d.classificationSource;
            e.isCopy = d.isCopy;
          }
        }
      }
      this.projectCache = [...m.values()].sort((a, b) =>
        a.key < b.key ? -1 : a.key > b.key ? 1 : 0,
      );
    }
    return this.projectCache;
  }

  private weeks(): Map<string, DimWeek> {
    if (!this.weekCache) {
      const m = new Map<string, DimWeek>();
      for (const l of this.datasets.values()) {
        for (const w of l.bundle.tables.dim_week) {
          const e = m.get(w.key);
          if (!e || (e.reportIndex === undefined && w.reportIndex !== undefined)) m.set(w.key, w);
        }
      }
      this.weekCache = m;
    }
    return this.weekCache;
  }

  /** Catalogue fields available on the tables a dataset carries. */
  async fields(datasetId: Id): Promise<FieldDef[]> {
    return this.fieldsSync(datasetId);
  }

  /** Synchronous {@link DataEngine.fields}. */
  fieldsSync(datasetId: Id): FieldDef[] {
    const l = this.datasets.get(datasetId);
    if (!l) return [];
    const tables = (Object.keys(l.bundle.tables) as CanonicalTableName[]).filter((t) => {
      const v = l.bundle.tables[t];
      return Array.isArray(v) ? v.length > 0 : v !== undefined;
    });
    return FIELD_CATALOGUE.filter((f) => f.tables.some((t) => tables.includes(t)));
  }

  // ---- queries ------------------------------------------------------------------------------------

  private env(): QueryEnv {
    const teams = new Map(this.teamsSync().map((t) => [t.code, t]));
    const weeks = this.weeks();
    return { teams, week: (k) => weeks.get(k), context: this.context, version: this.version };
  }

  private store(l: Loaded, table: CanonicalTableName): TableStore | null {
    let s = l.stores.get(table);
    if (!s) {
      const v = l.bundle.tables[table];
      if (v === undefined) return null;
      const rows = (Array.isArray(v) ? v : [v]) as object[];
      s = new TableStore(l.bundle.meta.id, table, rows);
      l.stores.set(table, s);
    }
    return s;
  }

  /** Sources for a table: the given datasets (all datasets carrying the table when `ids` is empty). */
  sources(ids: readonly Id[], table: CanonicalTableName): QuerySource[] {
    const list =
      ids.length > 0
        ? ids.map((id) => this.datasets.get(id)).filter((l): l is Loaded => !!l)
        : [...this.datasets.values()];
    const out: QuerySource[] = [];
    for (const l of list) {
      const s = this.store(l, table);
      if (s) out.push({ store: s, meta: l.bundle.meta });
    }
    return out;
  }

  /** Runs a query. */
  async query(spec: QuerySpec): Promise<QueryResult> {
    return this.querySync(spec);
  }

  /** Synchronous {@link DataEngine.query}. */
  querySync(spec: QuerySpec): QueryResult {
    return executeQuery(spec, this.sources(spec.datasetIds, spec.table), this.env());
  }

  /** Facet counts of the **first** requested field (EngineApi shape); see {@link DataEngine.facetsAll}. */
  async facets(request: FacetRequest): Promise<FacetCounts> {
    const all = this.facetsAll(request);
    return all[0] ?? { field: request.fields[0] ?? '', values: [], total: 0, truncated: false };
  }

  /** Facet counts for every requested field (each ignoring its own clauses). */
  facetsAll(request: FacetRequest): FacetCounts[] {
    return facetAll(request, this.sources(request.datasetIds, request.table), this.env());
  }

  /** Tidy rows of a query for the Excel export (dates as ISO text, nulls as null). */
  async exportRows(spec: QuerySpec): Promise<ExportRowsResult> {
    return this.exportRowsSync(spec);
  }

  /** Synchronous {@link DataEngine.exportRows}. */
  exportRowsSync(spec: QuerySpec): ExportRowsResult {
    const res = this.querySync(spec);
    const columns = res.fields.map((f) => f.name);
    const rows: (string | number | boolean | null)[][] = [];
    for (let i = 0; i < res.rowCount; i++) {
      rows.push(
        res.fields.map((f, k) => {
          const c = res.columns[k]!;
          if (f.nullMask?.[i]) return null;
          const v = (c as ArrayLike<string | number | boolean | null>)[i] ?? null;
          if (typeof v === 'number' && Number.isNaN(v)) return null;
          if (f.type === 'date' && typeof v === 'number') return serialToIsoDateTime(v);
          return v;
        }),
      );
    }
    return { columns, rows };
  }

  // ---- rebalancing --------------------------------------------------------------------------------

  /**
   * P6 tables of a dataset as the rebalance model's {@link RebalanceData}. The history comes from
   * `historyDatasetId`, else the same dataset, else a history dataset from the same upload, else the
   * most recently loaded history dataset.
   */
  toRebalanceData(datasetId: Id, historyDatasetId?: Id): RebalanceData {
    const l = this.datasets.get(datasetId);
    if (!l) throw new RangeError(`unknown dataset ${datasetId}`);
    const asg = l.bundle.tables.fact_assignment;
    if (!asg) throw new RangeError(`dataset ${datasetId} has no P6 assignments`);
    let hist = historyDatasetId
      ? this.datasets.get(historyDatasetId)?.bundle.tables.fact_history
      : l.bundle.tables.fact_history;
    if (!hist) {
      const all = [...this.datasets.values()];
      const m = l.bundle.meta;
      hist =
        all.find(
          (x) =>
            x.bundle.tables.fact_history &&
            x.bundle.meta.fileName === m.fileName &&
            x.bundle.meta.uploadedAt === m.uploadedAt,
        )?.bundle.tables.fact_history ??
        [...all].reverse().find((x) => x.bundle.tables.fact_history)?.bundle.tables.fact_history ??
        [];
    }
    return toRebalanceRows(asg, hist, l.teamNumeric);
  }

  /** ISO data date (P6) of a dataset, as an Excel serial; `null` when unknown. */
  dataDateSerial(datasetId: Id): number | null {
    const dd = this.datasets.get(datasetId)?.bundle.meta.dataDate;
    return dd ? isoDateToSerial(dd) : null;
  }
}
