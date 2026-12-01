/**
 * Unsaved-work tracking derived from the document stores themselves (m9): the Explore chart, the dashboard, the
 * report and the rebalancing scenario keep their edits after their page unmounts, so their `dirty` flags – not the
 * mounted components – decide whether closing the tab asks first.
 */
import { useBuilder } from '../explore/builderStore';
import { useDashboard, useReport } from '../templates/openStore';
import { useScenario } from '../rebalancing/scenarioStore';
import { useUnsaved } from './unsavedWork';

interface DirtyStore {
  getState(): { dirty: boolean };
  subscribe(fn: (s: { dirty: boolean }) => void): () => void;
}

/** Keeps `useUnsaved` in step with each store's `dirty` flag. Returns an unsubscribe function. */
export function trackDirty(stores: Record<string, DirtyStore>): () => void {
  const unsubs = Object.entries(stores).map(([key, store]) => {
    useUnsaved.getState().setDirty(key, store.getState().dirty);
    return store.subscribe((s) => useUnsaved.getState().setDirty(key, s.dirty));
  });
  return () => unsubs.forEach((u) => u());
}

/** Tracks the app's document stores (called once at start-up). */
export function initUnsavedTracking(): () => void {
  return trackDirty({ explore: useBuilder, dashboard: useDashboard, report: useReport, scenario: useScenario });
}
