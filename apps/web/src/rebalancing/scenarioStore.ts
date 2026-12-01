/** The rebalancing scenario being edited (shared by the Rebalancing page and the rebalancing templates). */
import { defaultScenarioInputs, type ScenarioDefinitionBody } from '@chartmaker/contracts';
import { createUndoableDoc } from '../state/undoableDoc';

/** The scenario being edited. */
export const useScenario = createUndoableDoc<ScenarioDefinitionBody>(() => ({ inputs: defaultScenarioInputs() }));
