/** The rebalancing scenario being edited (shared by the Rebalancing page and the rebalancing templates). */
import { defaultScenarioInputs, type ScenarioDefinitionBody } from '@chartmaker/contracts';
import { createUndoableDoc } from '../state/undoableDoc';
import { trackDirty } from '../state/unsavedWork';

/** The scenario being edited. */
export const useScenario = createUndoableDoc<ScenarioDefinitionBody>(() => ({ inputs: defaultScenarioInputs() }));

// Unsaved-work flag follows the store, not the mounted page (m9).
trackDirty({ scenario: useScenario });
