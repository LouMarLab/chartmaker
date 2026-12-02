/**
 * The API the UI thread calls on the analysis worker. The worker (apps/web/src/worker) composes
 * data-engine (load, query, facets), checks (run checks, insights) and rebalance (scenarios). All methods
 * are async over a typed postMessage RPC; uploaded rows never leave the worker except as aggregated query
 * results.
 *
 * @packageDocumentation
 */
import type { Id } from './common';
import type { DatasetMeta, ParseReport, FieldDef, DimTeam, DimProject } from './data';
import type { QuerySpec, QueryResult, FacetRequest, FacetCounts, FilterState } from './query';
import type { CheckResult, Insight, ThresholdProfileBody, DataConfidenceRating } from './checks';
import type { ScenarioInputs, ScenarioResult, ScenarioComparison } from './rebalance';

/** A file handed to the worker (bytes are transferred, not copied). */
export interface UploadFile {
  name: string;
  bytes: ArrayBuffer;
  /** ISO date-time supplied by the UI (the engine never reads the wall clock). */
  uploadedAt: string;
}

/** Result of loading one or more files. One file may yield several datasets (e.g. P6_Data + P6_History). */
export interface LoadResult {
  datasets: DatasetMeta[];
  reports: { fileName: string; report: ParseReport }[];
  /** Files that could not be recognised, with the reason. */
  rejected: { fileName: string; reason: string }[];
}

/** User overrides re-applied after every load (saved as definitions). */
export interface DataOverrides {
  /** Project code → copy flag override. */
  projectCopy?: Record<string, boolean>;
  /** Team master edits (name, family, department, class, comparable flag). */
  teams?: Partial<DimTeam>[];
}

/** Summary of an automatic check run (after every load or profile change). */
export interface CheckRunSummary {
  results: CheckResult[];
  insights: Insight[];
  /** Data-confidence rating per workstream (PVA-11), keyed by `sheet:workstream`. */
  ratings: Record<string, DataConfidenceRating>;
  /** Highest severity per entity for filter-panel badges, keyed by `<field>:<value>` (e.g. `team:618`). */
  badges: Record<string, 'info' | 'review' | 'high'>;
  durationMs: number;
  /**
   * The datasets the run covered (set by the app's worker): `datasetIds` = the scope every check read,
   * `previousDatasetIds` = earlier uploads read only by the between-upload checks.
   */
  scope?: { datasetIds: Id[]; previousDatasetIds: Id[] };
}

/** Rows for the Excel export of the current view (tidy, filtered). */
export interface ExportRowsResult {
  columns: string[];
  rows: (string | number | boolean | null)[][];
}

/** The worker API. */
export interface EngineApi {
  load(files: UploadFile[], overrides?: DataOverrides): Promise<LoadResult>;
  removeDataset(id: Id): Promise<void>;
  listDatasets(): Promise<DatasetMeta[]>;
  setOverrides(overrides: DataOverrides): Promise<void>;
  fields(datasetId: Id): Promise<FieldDef[]>;
  teams(): Promise<DimTeam[]>;
  projects(): Promise<DimProject[]>;
  query(spec: QuerySpec): Promise<QueryResult>;
  /** Facet counts for the first field of the request (kept for simple single-field callers). */
  facets(request: FacetRequest): Promise<FacetCounts>;
  /** Facet counts for every field of the request, in request order (each honours all OTHER clauses). */
  facetsAll(request: FacetRequest): Promise<FacetCounts[]>;
  runChecks(profile?: ThresholdProfileBody, filters?: FilterState): Promise<CheckRunSummary>;
  exportRows(spec: QuerySpec): Promise<ExportRowsResult>;
  runScenario(inputs: ScenarioInputs, datasetId?: Id): Promise<ScenarioResult>;
  compareScenarios(inputs: ScenarioInputs[], datasetId?: Id): Promise<ScenarioComparison>;
}
