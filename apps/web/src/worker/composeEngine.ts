/**
 * Composes the worker's `EngineApi`:
 * - `@chartmaker/data-engine` → `DataEngine` (load, query, facets, teams, projects, overrides, export rows, bundles,
 *   P6 rows for rebalancing, check context for "only flagged" / rating filters),
 * - `@chartmaker/checks` → `runAllChecks(bundles, profile?, scope?)` – probed at runtime because that package is
 *   merged separately; until it exports `runAllChecks` the interim checks (integration/interimChecks.ts) run,
 * - `@chartmaker/rebalance` → `runScenario` / `compareScenarios` on `DataEngine.toRebalanceData`.
 *
 * TODO(integration): when `@chartmaker/checks` is merged, import `runAllChecks` directly and delete the probe and the
 * interim checks.
 */
import type {
  CheckRunSummary,
  DatasetBundle,
  EngineApi,
  FilterState,
  Id,
  ScenarioComparison,
  ScenarioInputs,
  ScenarioResult,
  ThresholdProfileBody,
} from '@chartmaker/contracts';
import { DataEngine } from '@chartmaker/data-engine';
import * as checksModule from '@chartmaker/checks';
import { compareScenarios, runScenario } from '@chartmaker/rebalance';
import { runInterimChecks } from '../integration/interimChecks';

/** What the worker is running (shown in Settings → Connection). */
export interface EngineInfo {
  /** True while the interim checks stand in for `@chartmaker/checks`. */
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
) => CheckRunSummary | Promise<CheckRunSummary>;

/** Finds `runAllChecks` (undefined until the checks package exports it). */
export function probeChecks(ch: Record<string, unknown> = checksModule as Record<string, unknown>): RunAllChecks | undefined {
  return typeof ch.runAllChecks === 'function' ? (ch.runAllChecks as RunAllChecks) : undefined;
}

/** The engine served by the worker, plus `engineInfo()`. */
export type WorkerEngine = EngineApi & { engineInfo(): Promise<EngineInfo> };

/** Builds the engine. */
export function composeEngine(runAllChecks: RunAllChecks | undefined = probeChecks(), data: DataEngine = new DataEngine()): WorkerEngine {
  /** The dataset whose P6 rows feed the model: the given one, else the newest dataset with assignments. */
  const rebalanceId = (id?: Id): Id => {
    if (id) return id;
    const withAsg = data.getBundles().filter((b) => b.tables.fact_assignment?.length);
    const last = withAsg[withAsg.length - 1];
    if (!last) throw new Error('Load a Rebalancing workbook or the P6 query export to run the model on your data.');
    return last.meta.id;
  };
  const runChecks = async (profile?: ThresholdProfileBody, filters?: FilterState): Promise<CheckRunSummary> => {
    const bundles = data.getBundles();
    const summary = runAllChecks ? await runAllChecks(bundles, profile, filters) : runInterimChecks(bundles, profile, filters);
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
    engineInfo: async () => ({ standIn: !runAllChecks, dataEngine: true, checks: !!runAllChecks, rebalance: true }),
  };
}
