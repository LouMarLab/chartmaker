/**
 * Rebalancing adapter. The model (`@chartmaker/rebalance`) is pure and fast, so until the data engine can hand P6
 * rows to the worker it runs here on the main thread against the committed SYNTHETIC fixture
 * (fixtures/rebalance, no company data).
 *
 * TODO(integration): when the worker exposes `runScenario(inputs, datasetId)` with real P6 data (data-engine
 * `rebalanceData`), use `getEngine().runScenario` / `compareScenarios` for `source.kind === 'engine'` (already wired
 * below) and drop the synthetic source from the UI.
 */
import type { RebalanceData, ScenarioComparison, ScenarioInputs, ScenarioResult } from '@chartmaker/contracts';
import { compareScenarios, runScenario } from '@chartmaker/rebalance';
import { getEngine } from './engineClient';

/** Where the P6 rows come from. */
export type RebalanceSource = { kind: 'synthetic' } | { kind: 'engine'; datasetId: string };

let synthetic: Promise<{ data: RebalanceData; inputs: ScenarioInputs }> | null = null;

/** Loads the synthetic fixture and its base inputs (lazy chunk). */
export function loadSynthetic(): Promise<{ data: RebalanceData; inputs: ScenarioInputs }> {
  if (!synthetic) {
    synthetic = Promise.all([
      import('../../../../fixtures/rebalance/synthetic-data.json'),
      import('../../../../fixtures/rebalance/synthetic-base.inputs.json'),
    ]).then(([d, i]) => ({
      data: (d as { default: unknown }).default as RebalanceData,
      inputs: (i as { default: unknown }).default as ScenarioInputs,
    }));
  }
  return synthetic;
}

/** Runs one scenario synchronously on the main thread (no LP cross-check while dragging). */
export function runLocal(inputs: ScenarioInputs, data: RebalanceData, lpCheck = true): ScenarioResult {
  return runScenario(inputs, data, { lpCheck });
}

/** Runs and compares 2–4 named scenarios on the main thread. */
export function compareLocal(entries: { name: string; inputs: ScenarioInputs }[], data: RebalanceData): ScenarioComparison {
  return compareScenarios(entries.map((e) => ({ name: e.name, result: runScenario(e.inputs, data, { lpCheck: false }) })));
}

/** Runs a scenario on the chosen source. */
export async function runOn(source: RebalanceSource, inputs: ScenarioInputs): Promise<ScenarioResult> {
  if (source.kind === 'engine') return getEngine().runScenario(inputs, source.datasetId);
  const { data } = await loadSynthetic();
  return runLocal(inputs, data);
}

/** Compares scenarios on the chosen source (names are applied here: the worker API takes inputs only). */
export async function compareOn(source: RebalanceSource, entries: { name: string; inputs: ScenarioInputs }[]): Promise<ScenarioComparison> {
  if (source.kind === 'engine') {
    const c = await getEngine().compareScenarios(entries.map((e) => e.inputs), source.datasetId);
    return { ...c, baseline: entries[0]?.name ?? c.baseline, scenarios: c.scenarios.map((s, i) => ({ ...s, name: entries[i]?.name ?? s.name })) };
  }
  const { data } = await loadSynthetic();
  return compareLocal(entries, data);
}
