/**
 * Unsaved-work tracking for every document store (m9). The stores register themselves on load (see `trackDirty`);
 * this helper re-registers them all, for tests.
 */
import { useBuilder } from '../explore/builderStore';
import { useDashboard, useReport } from '../templates/openStore';
import { useScenario } from '../rebalancing/scenarioStore';
import { trackDirty } from './unsavedWork';

export { trackDirty };

/** Tracks the app's document stores. Returns an unsubscribe function. */
export function initUnsavedTracking(): () => void {
  return trackDirty({ explore: useBuilder, dashboard: useDashboard, report: useReport, scenario: useScenario });
}
