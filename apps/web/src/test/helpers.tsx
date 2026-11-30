/** Test helpers: a fresh in-process engine with the synthetic demo loaded, and a render wrapper. */
import { render, type RenderResult } from '@testing-library/react';
import type { ReactElement } from 'react';
import { TooltipProvider } from '../components/ui';
import { setEngine } from '../integration/engineClient';
import { composeEngine } from '../worker/composeEngine';
import { useSession } from '../state/sessionStore';
import { useFilterStore } from '../filters/filterStore';
import { emptyFilterState } from '../filters/model';
import { useToasts } from '../state/toastStore';

/** Resets the stores and installs a stand-in engine. */
export function resetApp(): void {
  setEngine(composeEngine({}));
  useSession.setState({ datasets: [], activeDatasetId: null, fields: {}, teams: [], projects: [], lastLoad: null, reportOpen: false, loading: false, checking: false, checks: null, overrides: {}, profile: null, engineInfo: { standIn: true, dataEngine: false, checks: false, rebalance: true } });
  useFilterStore.setState({ state: emptyFilterState(), scope: { kind: 'global' }, pinTarget: null });
  useToasts.setState({ toasts: [] });
}

/** Loads the synthetic demo and waits for the checks. */
export async function loadDemo(): Promise<void> {
  await useSession.getState().loadDemo();
  await useSession.getState().runChecks({ quiet: true });
}

/** Renders inside the app providers. */
export function renderUi(ui: ReactElement): RenderResult {
  return render(<TooltipProvider>{ui}</TooltipProvider>);
}
