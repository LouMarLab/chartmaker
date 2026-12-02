/**
 * Rebalancing adapter. With uploaded P6 data (a Rebalancing workbook or the Queries export) the model runs in the
 * worker on `DataEngine.toRebalanceData` (`source.kind === 'engine'`). Without P6 data the page runs the pure model
 * here on the main thread against the committed SYNTHETIC fixture (fixtures/rebalance, no company data), clearly
 * labelled, so the levers can be explored before an upload.
 */
import type { RebalanceData, ScenarioComparison, ScenarioInputs, ScenarioResult } from '@chartmaker/contracts';
import { compareScenarios, runScenario, type DuplicateHullPair } from '@chartmaker/rebalance';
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

/** The synthetic fixture's base scenario inputs only (small; the P6 rows stay in the worker). */
export async function loadSyntheticInputs(): Promise<ScenarioInputs> {
  const m = await import('../../../../fixtures/rebalance/synthetic-base.inputs.json');
  return (m as { default: unknown }).default as ScenarioInputs;
}

/** Runs one scenario synchronously on the main thread (no LP cross-check while dragging). */
export function runLocal(inputs: ScenarioInputs, data: RebalanceData, lpCheck = true): ScenarioResult {
  return runScenario(inputs, data, { lpCheck });
}

/** Runs and compares 2–4 named scenarios on the main thread. */
export function compareLocal(entries: { name: string; inputs: ScenarioInputs }[], data: RebalanceData): ScenarioComparison {
  return compareScenarios(entries.map((e) => ({ name: e.name, result: runScenario(e.inputs, data, { lpCheck: false }) })));
}

/**
 * Runs a scenario on the chosen source, in the worker (m4); `lpCheck` adds the LP cross-check, `duplicateHulls`
 * (check H-08 pairs) the "Excluding duplicate hulls" capacity sensitivity row.
 */
export async function runOn(source: RebalanceSource, inputs: ScenarioInputs, lpCheck = true, duplicateHulls: DuplicateHullPair[] = []): Promise<ScenarioResult> {
  return getEngine().runScenarioWith(inputs, source.kind === 'engine' ? { datasetId: source.datasetId } : { synthetic: true }, lpCheck, duplicateHulls);
}

/** Compares scenarios on the chosen source (names are applied here: the worker API takes inputs only). */
export async function compareOn(source: RebalanceSource, entries: { name: string; inputs: ScenarioInputs }[]): Promise<ScenarioComparison> {
  if (source.kind === 'engine') {
    const c = await getEngine().compareScenarios(entries.map((e) => e.inputs), source.datasetId);
    return { ...c, baseline: entries[0]?.name ?? c.baseline, scenarios: c.scenarios.map((s, i) => ({ ...s, name: entries[i]?.name ?? s.name })) };
  }
  const c = await getEngine().compareSyntheticScenarios(entries.map((e) => e.inputs));
  return { ...c, baseline: entries[0]?.name ?? c.baseline, scenarios: c.scenarios.map((s, i) => ({ ...s, name: entries[i]?.name ?? s.name })) };
}
