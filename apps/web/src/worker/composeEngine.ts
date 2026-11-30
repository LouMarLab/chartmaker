/**
 * Composes the worker's `EngineApi` from the analysis packages:
 * - `@chartmaker/data-engine` → `DataEngine` (load, query, facets, teams, projects, overrides, export rows),
 * - `@chartmaker/checks` → `runAllChecks(bundles, profile?, scope?)`,
 * - `@chartmaker/rebalance` → `runScenario` / `compareScenarios`.
 *
 * The packages are probed at runtime, so this file builds before data-engine and checks export anything; until then
 * the stand-in engine (SYNTHETIC demo only) is used.
 *
 * TODO(integration): once data-engine and checks are merged, import `DataEngine` and `runAllChecks` directly, delete
 * the probe and the stand-in, and confirm the method names marked "assumed" below against the real packages.
 */
import type {
  CheckRunSummary,
  DatasetBundle,
  EngineApi,
  FilterState,
  Id,
  RebalanceData,
  ScenarioComparison,
  ScenarioInputs,
  ScenarioResult,
  ThresholdProfileBody,
} from '@chartmaker/contracts';
import * as dataEngineModule from '@chartmaker/data-engine';
import * as checksModule from '@chartmaker/checks';
import { compareScenarios, runScenario } from '@chartmaker/rebalance';
import { StandInEngine } from '../integration/standIn/standInEngine';

/** What the worker is running (shown in Settings → About and used to hide the synthetic demo). */
export interface EngineInfo {
  standIn: boolean;
  dataEngine: boolean;
  checks: boolean;
  rebalance: boolean;
}

/** The data part of `EngineApi` that `DataEngine` implements, plus the accessors the composition needs. */
type DataEnginePart = Omit<EngineApi, 'runChecks' | 'runScenario' | 'compareScenarios'> & {
  /** Assumed accessor: the loaded datasets as bundles for the checks package. */
  bundles?(): DatasetBundle[];
  /** Assumed accessor: P6 rows of a dataset mapped for the rebalancing model. */
  rebalanceData?(datasetId?: Id): RebalanceData;
};

type RunAllChecks = (
  bundles: DatasetBundle[],
  profile?: ThresholdProfileBody,
  scope?: FilterState,
) => CheckRunSummary | Promise<CheckRunSummary>;

/** Finds the real implementations (undefined until the packages export them). */
export function probePackages(
  de: Record<string, unknown> = dataEngineModule as Record<string, unknown>,
  ch: Record<string, unknown> = checksModule as Record<string, unknown>,
): { DataEngine?: new () => DataEnginePart; runAllChecks?: RunAllChecks } {
  const DataEngine = typeof de.DataEngine === 'function' ? (de.DataEngine as new () => DataEnginePart) : undefined;
  const runAllChecks = typeof ch.runAllChecks === 'function' ? (ch.runAllChecks as RunAllChecks) : undefined;
  return { ...(DataEngine ? { DataEngine } : {}), ...(runAllChecks ? { runAllChecks } : {}) };
}

/** The engine served by the worker, plus `engineInfo()`. */
export type WorkerEngine = EngineApi & { engineInfo(): Promise<EngineInfo> };

/** Builds the engine from whatever is available. */
export function composeEngine(probe = probePackages()): WorkerEngine {
  const { DataEngine, runAllChecks } = probe;
  if (!DataEngine) {
    const standIn = new StandInEngine();
    return Object.assign(standIn, {
      engineInfo: async (): Promise<EngineInfo> => ({ standIn: true, dataEngine: false, checks: !!runAllChecks, rebalance: true }),
    });
  }
  const data = new DataEngine();
  const rebalanceData = (id?: Id): RebalanceData => {
    if (!data.rebalanceData) throw new Error('The data engine does not expose P6 rows for rebalancing yet.');
    return data.rebalanceData(id);
  };
  const engine: WorkerEngine = {
    load: (files, overrides) => data.load(files, overrides),
    removeDataset: (id) => data.removeDataset(id),
    listDatasets: () => data.listDatasets(),
    setOverrides: (o) => data.setOverrides(o),
    fields: (id) => data.fields(id),
    teams: () => data.teams(),
    projects: () => data.projects(),
    query: (spec) => data.query(spec),
    facets: (req) => data.facets(req),
    exportRows: (spec) => data.exportRows(spec),
    async runChecks(profile, filters) {
      if (!runAllChecks || !data.bundles) {
        return { results: [], insights: [], ratings: {}, badges: {}, durationMs: 0 };
      }
      return runAllChecks(data.bundles(), profile, filters);
    },
    async runScenario(inputs: ScenarioInputs, datasetId?: Id): Promise<ScenarioResult> {
      return runScenario(inputs, rebalanceData(datasetId));
    },
    async compareScenarios(inputs: ScenarioInputs[], datasetId?: Id): Promise<ScenarioComparison> {
      const d = rebalanceData(datasetId);
      return compareScenarios(inputs.map((i, k) => ({ name: `Scenario ${k + 1}`, result: runScenario(i, d) })));
    },
    engineInfo: async () => ({ standIn: false, dataEngine: true, checks: !!runAllChecks, rebalance: !!data.rebalanceData }),
  };
  return engine;
}
