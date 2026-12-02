/** Test helpers: a fresh in-process engine with the synthetic demo loaded, and a render wrapper. */
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { render, type RenderResult } from '@testing-library/react';
import type { ReactElement } from 'react';
import { TooltipProvider } from '../components/ui';
import { setEngine } from '../integration/engineClient';
import { composeEngine } from '../worker/composeEngine';
import { useSession } from '../state/sessionStore';
import { useFilterStore } from '../filters/filterStore';
import { emptyFilterState } from '../filters/model';
import { useToasts } from '../state/toastStore';
import { useInspectorSlot } from '../shell/Inspector';

/** Resets the stores and installs a stand-in engine. */
export function resetApp(): void {
  setEngine(composeEngine(undefined));
  useSession.setState({ datasets: [], activeDatasetId: null, fields: {}, teams: [], projects: [], lastLoad: null, reportOpen: false, loading: false, checking: false, checks: null, activeSources: {}, checkSelection: {}, overrides: {}, profile: null, engineInfo: { standIn: true, dataEngine: true, checks: false, rebalance: true } });
  useFilterStore.setState({ state: emptyFilterState(), scope: { kind: 'global' }, pinTarget: null });
  useToasts.setState({ toasts: [] });
}

const FIXTURES = resolve(dirname(fileURLToPath(import.meta.url)), '../../../../fixtures/data-engine');

/** A committed synthetic fixture workbook as a `File`. */
export function fixtureFile(name: string): File {
  return new File([readFileSync(resolve(FIXTURES, name))], name);
}

/** Loads the synthetic demo workbooks through the real engine and waits for the checks. */
export async function loadDemo(files = ['pva-mini.xlsx', 'p6-queries.xlsx', 'rebalancing-mini.xlsx']): Promise<void> {
  await useSession.getState().uploadFiles(files.map(fixtureFile));
  await useSession.getState().runChecks({ quiet: true });
  const pva = useSession.getState().datasets.find((d) => d.kind === 'pva-workbook');
  if (pva) await useSession.getState().setActive(pva.id);
}

/** Renders inside the app providers. */
export function renderUi(ui: ReactElement): RenderResult {
  return render(
    <TooltipProvider>
      {ui}
      <aside aria-label="Inspector" ref={(el) => useInspectorSlot.getState().setEl(el)} />
    </TooltipProvider>,
  );
}
