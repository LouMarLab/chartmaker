import { beforeEach, describe, expect, it } from 'vitest';
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import RebalancingPage, { useScenario } from './RebalancingPage';
import { loadDemo, renderUi, resetApp } from '../test/helpers';
import { compareLocal, loadSynthetic, runLocal } from '../integration/rebalance';
import { defaultScenarioInputs } from '@chartmaker/contracts';

function kpi(label: string): string {
  const el = screen.getByText(label, { selector: '.kpi-label' }).parentElement!;
  return within(el).getByText((_, n) => !!n?.classList.contains('kpi-v')).textContent ?? '';
}

describe('rebalancing page', () => {
  beforeEach(() => {
    resetApp();
    useScenario.getState().load({ inputs: defaultScenarioInputs() });
  });

  it('recalculates instantly when a lever moves, and undo restores the result', async () => {
    renderUi(<RebalancingPage />);
    expect(await screen.findByText(/capacity check, not a schedule/i)).toBeInTheDocument();
    await screen.findByText('Capacity in use', { selector: '.kpi-label' });
    // The synthetic base scenario is loaded on first visit.
    await waitFor(() => expect(useScenario.getState().doc.inputs.projects[0]!.code).toBe('P.001'));
    const before = kpi('Capacity in use');
    const factor = screen.getByRole('spinbutton', { name: 'Capacity factor' });
    fireEvent.change(factor, { target: { value: '150' } });
    await waitFor(() => expect(kpi('Capacity in use')).not.toBe(before));
    expect(useScenario.getState().doc.inputs.capacity.factor).toBeCloseTo(1.5, 6);
    useScenario.getState().undo();
    await waitFor(() => expect(kpi('Capacity in use')).toBe(before));
    expect(await screen.findByText('OK – plan is current and optimal')).toBeInTheDocument();
  });

  it('switches result tabs (bottlenecks, capacity scenarios, data checks)', async () => {
    const user = userEvent.setup();
    renderUi(<RebalancingPage />);
    await screen.findByText('Capacity in use', { selector: '.kpi-label' });
    // R-9.4.4: the Results tab draws chart1 per hull as well (one facet panel per hull).
    const hulls = await screen.findByTestId('hull-results');
    await waitFor(() => expect(hulls.querySelectorAll('[aria-label$=" panel"]').length).toBe(useScenario.getState().doc.inputs.projects.filter((p) => p.code).length));
    await user.click(screen.getByRole('tab', { name: 'Capacity scenarios' }));
    expect(await screen.findByText('Best 13-week average', { selector: 'td' })).toBeInTheDocument();
    // m13: trade-family and team capacity-window charts (Capacity history tab).
    await user.click(screen.getByRole('tab', { name: 'Capacity history' }));
    expect(await screen.findByText(/^Trade-family capacity windows/, { selector: 'figcaption' })).toBeInTheDocument();
    const teamPick = screen.getByRole('combobox', { name: 'Team capacity windows' });
    expect(screen.getByText(/^Team .* capacity windows$/, { selector: 'figcaption' })).toBeInTheDocument();
    expect(screen.getByText(/^Best window ends/)).toBeInTheDocument();
    expect(teamPick).toBeInTheDocument();
    await user.click(screen.getByRole('tab', { name: 'Bottlenecks' }));
    expect(await screen.findByRole('heading', { name: 'Teams to watch' })).toBeInTheDocument();
    await user.click(screen.getByRole('tab', { name: 'Data checks' }));
    expect(await screen.findByRole('columnheader', { name: 'Status' })).toBeInTheDocument();
  });

  it('changing the margin method changes the margin applied', async () => {
    const user = userEvent.setup();
    renderUi(<RebalancingPage />);
    await screen.findByText('Margin applied', { selector: '.kpi-label' });
    await waitFor(() => expect(useScenario.getState().doc.inputs.projects[0]!.code).toBe('P.001'));
    const group = screen.getByRole('radiogroup', { name: 'Margin method' });
    await user.click(within(group).getByRole('radio', { name: 'Custom' }));
    await waitFor(() => expect(kpi('Margin applied')).toBe('10.0%'));
  });
});

describe('rebalancing on uploaded P6 data', () => {
  it('runs the model in the engine on the uploaded Rebalancing workbook', async () => {
    resetApp();
    useScenario.getState().load({ inputs: defaultScenarioInputs() });
    await loadDemo(['rebalancing-mini.xlsx']);
    renderUi(<RebalancingPage />);
    expect(await screen.findByText(/P6 data date 15-Nov-2026/)).toBeInTheDocument();
    expect(screen.queryByText(/committed synthetic P6 data/)).toBeNull();
  });

  it('starts from the uploaded workbook’s own Inputs sheet, with a reset to the defaults (m3)', async () => {
    resetApp();
    // A fresh, unsaved and unedited scenario.
    useScenario.setState({ saved: null, dirty: false });
    await loadDemo(['rebalancing-mini.xlsx']);
    const ds = (await import('../state/sessionStore')).useSession.getState().datasets.find((d) => d.kind === 'rebalancing-workbook')!;
    const wb = await (await import('../integration/engineClient')).getEngine().workbookScenarioInputs(ds.id);
    expect(wb).not.toBeNull();
    renderUi(<RebalancingPage />);
    expect(await screen.findByTestId('levers-from-workbook')).toHaveTextContent(/Inputs sheet of .*rebalancing-mini\.xlsx/);
    expect(useScenario.getState().doc.inputs).toEqual(wb);
    fireEvent.click(screen.getByRole('button', { name: 'Reset levers to the defaults' }));
    expect(useScenario.getState().doc.inputs).toEqual(defaultScenarioInputs());
    await waitFor(() => expect(screen.queryByTestId('levers-from-workbook')).toBeNull());
  });
});

describe('rebalancing adapter', () => {
  it('compares 2–4 scenarios on the synthetic data (capacity factor 110% vs base)', async () => {
    const { data, inputs } = await loadSynthetic();
    const plus = structuredClone(inputs);
    plus.capacity.factor = inputs.capacity.factor * 1.1;
    const c = compareLocal(
      [
        { name: 'Base', inputs },
        { name: '+10%', inputs: plus },
      ],
      data,
    );
    expect(c.baseline).toBe('Base');
    expect(c.scenarios.map((s) => s.name)).toEqual(['Base', '+10%']);
    expect(c.scenarios[1]!.capacityInUse).toBeGreaterThan(c.scenarios[0]!.capacityInUse);
    expect(runLocal(inputs, data).planStatus.code).toBe('optimal');
  });
});
