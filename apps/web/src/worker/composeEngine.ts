/**
 * Composes the worker's `EngineApi` from the analysis packages:
 * - `@chartmaker/data-engine` → `DataEngine` (load, query, facets, teams, projects, overrides, export rows, bundles,
 *   P6 rows for rebalancing, check context for "only flagged" / rating filters),
 * - `@chartmaker/checks` → `runAllChecks(bundles, profile?, scope?)` on the CHECK SCOPE (`checkScope` in
 *   `sources.ts`): per slot (PvA workbook, PSR table, P6 data) the selected or newest upload, identical re-uploads
 *   counted once, the upload before it passed as "previous" for the between-upload checks only – the same distinct
 *   data gives the same register whatever the upload order (QA CM-05),
 * - `@chartmaker/rebalance` → `runScenario` / `compareScenarios` on `DataEngine.toRebalanceData`.
 */
import type {
  CheckRunSummary,
  FilterClause,
  DatasetBundle,
  DatasetMeta,
  EngineApi,
  FilterState,
  Id,
  RebalanceData,
  ScenarioComparison,
  ScenarioInputs,
  ScenarioResult,
  ThresholdProfileBody,
} from '@chartmaker/contracts';
import { DataEngine } from '@chartmaker/data-engine';
import {
  reconcileBreakdown,
  reconcileTable,
  runAllChecksAsync,
  scenarioFromWorkbookInputs,
  type ReconcileBreakdown,
  type ReconcileResult,
  type ReconcileTable,
} from '@chartmaker/checks';
import { compareScenarios, runScenario, type DuplicateHullPair } from '@chartmaker/rebalance';
import { checkScope, roleOf, unitOf, type CheckSelection, type SourceRole } from './sources';
import { buildReviewData, type ReviewData } from './reviewData';

export { checkScope, roleOf, unitOf, type CheckSelection, type SourceRole };

/**
 * The bundles of the active upload per source role (the selected dataset's upload, else the most recently loaded one):
 * the live Review (PvA) and the rebalancing model (P6) read these. Checks use {@link scopeBundles}.
 */
export function activeBundles(bundles: readonly DatasetBundle[], selection: Partial<Record<SourceRole, Id>> = {}): DatasetBundle[] {
  const out: DatasetBundle[] = [];
  for (const role of ['pva', 'p6'] as const) {
    const ofRole = bundles.filter((b) => roleOf(b.meta.kind) === role);
    if (!ofRole.length) continue;
    const selected = ofRole.find((b) => b.meta.id === selection[role]);
    const pick = selected ?? [...ofRole].sort((a, b) => (a.meta.uploadedAt < b.meta.uploadedAt ? -1 : a.meta.uploadedAt > b.meta.uploadedAt ? 1 : 0)).pop()!;
    const unit = unitOf(pick.meta);
    out.push(...ofRole.filter((b) => unitOf(b.meta) === unit));
  }
  return out;
}

/** The bundles of a check run: the scope every check reads and the earlier uploads for between-upload checks. */
export function scopeBundles(bundles: readonly DatasetBundle[], selection: CheckSelection = {}): { current: DatasetBundle[]; previous: DatasetBundle[] } {
  const byId = new Map(bundles.map((b) => [b.meta.id, b]));
  const s = checkScope(bundles.map((b) => b.meta), selection);
  return { current: s.current.map((m) => byId.get(m.id)!), previous: s.previous.map((m) => byId.get(m.id)!) };
}

/** What the worker is running (shown in Settings → Connection). */
export interface EngineInfo {
  /** True when a stand-in replaces one of the packages (none today). */
  standIn: boolean;
  dataEngine: boolean;
  checks: boolean;
  rebalance: boolean;
}

/** Signature of `@chartmaker/checks`' entry point. */
export type RunAllChecks = (
  bundles: DatasetBundle[],
  profile?: ThresholdProfileBody,
  scope?: FilterState,
  previous?: DatasetBundle[],
) => CheckRunSummary | Promise<CheckRunSummary>;

/** The engine served by the worker, plus `engineInfo()`. */
export type WorkerEngine = EngineApi & {
  engineInfo(): Promise<EngineInfo>;
  /** Selects the active dataset (its upload) per source role for the live Review and rebalancing. */
  setActiveSources(selection: Partial<Record<SourceRole, Id>>): Promise<void>;
  /** Selects, per scope slot, the upload the checks read (default: the newest; `'none'` leaves the slot out). */
  setCheckSelection(selection: CheckSelection): Promise<void>;
  /** The live 610–690 Review of the active PvA upload (checks-library review model), or `null` without one. */
  review(profile?: ThresholdProfileBody, scope?: FilterClause[] | FilterState): Promise<ReviewData | null>;
  /**
   * Runs a scenario in the worker (m4) on an upload (`datasetId`) or, with `synthetic`, on the committed synthetic
   * P6 fixture; `lpCheck` adds the LP cross-check (slower, run once the levers settle). `duplicateHulls` (from
   * check H-08) adds the "Excluding duplicate hulls" capacity sensitivity row.
   */
  runScenarioWith(inputs: ScenarioInputs, source: { synthetic: true } | { datasetId: Id }, lpCheck: boolean, duplicateHulls?: DuplicateHullPair[]): Promise<ScenarioResult>;
  /** Compares scenarios on the synthetic fixture in the worker. */
  compareSyntheticScenarios(inputs: ScenarioInputs[]): Promise<ScenarioComparison>;
  /**
   * Row-by-row differences of two datasets' P6 assignments (both carry them) or history (X-07's "Show me" diff view):
   * A value, B value and delta per differing key.
   */
  reconcile(aId: Id, bId: Id, tolerance?: number): Promise<ReconcileResult | null>;
  /** Cancels running check runs (they reject with a "cancelled" error at their next chunk). */
  cancelChecks(): Promise<void>;
  /** The levers of an uploaded Rebalancing workbook's own `Inputs` sheet, or `null` (m3). */
  workbookScenarioInputs(datasetId: Id): Promise<ScenarioInputs | null>;
  /** Removes a dataset but keeps it parsed for undo (`restoreDataset`) until `discardParked`. */
  parkDataset(id: Id): Promise<boolean>;
  /** Puts a parked dataset back without re-parsing; `null` when it is no longer parked. */
  restoreDataset(id: Id): Promise<DatasetMeta | null>;
  /** Frees a parked dataset (the undo window closed). */
  discardParked(id: Id): Promise<void>;
  /**
   * "Reconcile datasets" page: one table of two datasets compared row by row on its stable key (assignments,
   * history, PvA weekly facts, PSR), with the breakdown by team and project. Runs here, in the worker; `null` when
   * either dataset is no longer loaded.
   */
  reconcileDatasets(aId: Id, bId: Id, table: ReconcileTable, tolerance?: number): Promise<ReconciliationView | null>;
};

/** The worker's answer for the Reconcile page. */
export interface ReconciliationView {
  result: ReconcileResult;
  breakdown: ReconcileBreakdown;
}

let syntheticData: Promise<RebalanceData> | null = null;
/** The committed synthetic P6 fixture (no company data), loaded on first use. */
function synthetic(): Promise<RebalanceData> {
  syntheticData ??= import('../../../../fixtures/rebalance/synthetic-data.json').then((m) => (m as { default: unknown }).default as RebalanceData);
  return syntheticData;
}

/** Builds the engine. */
export function composeEngine(runAllChecksIn?: RunAllChecks, data: DataEngine = new DataEngine()): WorkerEngine {
  let selection: Partial<Record<SourceRole, Id>> = {};
  let checkSelection: CheckSelection = {};
  // Check runs (m14) run in chunks that yield to the worker's event loop – queries are answered in between – and a
  // newer run of the same kind (the upload's run, or a filtered Insights run) cancels the older one.
  const generations = { global: 0, scoped: 0 };
  const runAllChecks: RunAllChecks =
    runAllChecksIn ??
    ((bundles, profile, scope, previous) => {
      const kind = scope ? 'scoped' : 'global';
      const mine = ++generations[kind];
      return runAllChecksAsync(bundles, profile, scope, { shouldStop: () => generations[kind] !== mine, ...(previous?.length ? { previous } : {}) });
    });
  /** The dataset whose P6 rows feed the model: the given one, else the newest dataset with assignments. */
  const rebalanceId = (id?: Id): Id => {
    if (id) return id;
    const withAsg = activeBundles(data.getBundles(), selection).filter((b) => b.tables.fact_assignment?.length);
    const last = withAsg[withAsg.length - 1];
    if (!last) throw new Error('Load a Rebalancing workbook or the P6 query export to run the model on your data.');
    return last.meta.id;
  };
  const runChecks = async (profile?: ThresholdProfileBody, filters?: FilterState): Promise<CheckRunSummary> => {
    const { current, previous } = scopeBundles(data.getBundles(), checkSelection);
    const summary = { ...(await runAllChecks(current, profile, filters, previous)) };
    summary.scope = { datasetIds: current.map((b) => b.meta.id), previousDatasetIds: previous.map((b) => b.meta.id) };
    if (!filters) {
      // Feed badges and ratings back into the query layer ("only flagged", rating filter, facet dots).
      const findingsByCheck: Record<string, Record<string, 'info' | 'review' | 'high'>> = {};
      for (const r of summary.results) {
        const m: Record<string, 'info' | 'review' | 'high'> = {};
        for (const f of r.findings) m[`${f.entity.kind}:${f.entity.key}`] = f.severity;
        findingsByCheck[r.checkId] = m;
      }
      data.setQueryContext({ badges: summary.badges, ratings: summary.ratings, findingsByCheck });
    }
    return summary;
  };
  return {
    load: (files, overrides) => data.load(files, overrides),
    removeDataset: (id) => data.removeDataset(id),
    parkDataset: async (id) => data.parkDatasetSync(id),
    restoreDataset: async (id) => data.restoreDatasetSync(id),
    discardParked: async (id) => data.discardParkedSync(id),
    listDatasets: () => data.listDatasets(),
    setOverrides: (o) => data.setOverrides(o),
    fields: (id) => data.fields(id),
    teams: () => data.teams(),
    projects: () => data.projects(),
    query: (spec) => data.query(spec),
    facets: (req) => data.facets(req),
    facetsAll: async (req) => data.facetsAll(req),
    exportRows: (spec) => data.exportRows(spec),
    runChecks,
    async runScenario(inputs: ScenarioInputs, datasetId?: Id): Promise<ScenarioResult> {
      return runScenario(inputs, data.toRebalanceData(rebalanceId(datasetId)));
    },
    async compareScenarios(inputs: ScenarioInputs[], datasetId?: Id): Promise<ScenarioComparison> {
      const d = data.toRebalanceData(rebalanceId(datasetId));
      return compareScenarios(inputs.map((i, k) => ({ name: `Scenario ${k + 1}`, result: runScenario(i, d, { lpCheck: false }) })));
    },
    engineInfo: async () => ({ standIn: false, dataEngine: true, checks: true, rebalance: true }),
    async runScenarioWith(inputs, source, lpCheck, duplicateHulls) {
      const d = 'synthetic' in source ? await synthetic() : data.toRebalanceData(rebalanceId(source.datasetId));
      return runScenario(inputs, d, { lpCheck, duplicateHulls });
    },
    async compareSyntheticScenarios(inputs) {
      const d = await synthetic();
      return compareScenarios(inputs.map((i, k) => ({ name: `Scenario ${k + 1}`, result: runScenario(i, d, { lpCheck: false }) })));
    },
    async workbookScenarioInputs(datasetId) {
      const b = data.getBundles().find((x) => x.meta.id === datasetId);
      const unit = b ? unitOf(b.meta) : null;
      const withInputs = data.getBundles().find((x) => (x.meta.id === datasetId || (unit !== null && unitOf(x.meta) === unit)) && x.tables.rebalancing_inputs);
      return withInputs?.tables.rebalancing_inputs ? scenarioFromWorkbookInputs(withInputs.tables.rebalancing_inputs) : null;
    },
    async reconcile(aId, bId, tolerance) {
      const a = data.getBundles().find((b) => b.meta.id === aId);
      const b = data.getBundles().find((x) => x.meta.id === bId);
      if (!a || !b) return null;
      const asg = (a.tables.fact_assignment?.length ?? 0) > 0 && (b.tables.fact_assignment?.length ?? 0) > 0;
      return reconcileTable(a, b, asg ? 'fact_assignment' : 'fact_history', tolerance);
    },
    async cancelChecks() {
      generations.global++;
      generations.scoped++;
    },
    async setActiveSources(sel) {
      selection = { ...sel };
    },
    async setCheckSelection(sel) {
      checkSelection = { ...sel };
    },
    async review(profile, scope) {
      return buildReviewData(activeBundles(data.getBundles(), selection).filter((b) => roleOf(b.meta.kind) === 'pva'), profile, scope);
    },
    async reconcileDatasets(aId, bId, table, tolerance) {
      const a = data.getBundles().find((b) => b.meta.id === aId);
      const b = data.getBundles().find((x) => x.meta.id === bId);
      if (!a || !b) return null;
      const result = reconcileTable(a, b, table, tolerance);
      return { result, breakdown: reconcileBreakdown(result) };
    },
  };
}
