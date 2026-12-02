import { beforeEach, describe, expect, it } from 'vitest';
import { act, fireEvent, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import RebalancingPage, { useScenario } from './RebalancingPage';
import { loadDemo, renderUi, resetApp } from '../test/helpers';
import { compareLocal, loadSynthetic, runLocal } from '../integration/rebalance';
import { defaultScenarioInputs } from '@chartmaker/contracts';
import { useShell } from '../shell/shortcuts';
import { useToasts } from '../state/toastStore';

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
    expect(await screen.findByText('Best 13-week average', { selector: 'th' })).toBeInTheDocument();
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

describe('rebalancing levers are bounded (CM-11) and labelled (CM-19)', () => {
  beforeEach(() => {
    resetApp();
    useScenario.getState().load({ inputs: defaultScenarioInputs() });
  });

  it('refuses to compute on a −50 % custom margin and says "Out of range" instead of OK', async () => {
    renderUi(<RebalancingPage />);
    await screen.findByText('Capacity in use', { selector: '.kpi-label' });
    await waitFor(() => expect(useScenario.getState().doc.inputs.projects[0]!.code).toBe('P.001'));
    const margin = screen.getByRole('spinbutton', { name: 'Custom margin' });
    expect(margin).toHaveAttribute('min', '0');
    expect(margin).toHaveAttribute('max', '100');
    fireEvent.change(margin, { target: { value: '-50' } });
    expect(await screen.findByText(/Out of range – 1 lever value outside the allowed range/)).toBeInTheDocument();
    expect(margin).toHaveAttribute('aria-invalid', 'true');
    expect(screen.getAllByText(/Custom margin must be between 0% and 100% \(entered -50%\)/).length).toBeGreaterThan(0);
    expect(screen.queryByText('OK – plan is current and optimal')).toBeNull();
    expect(screen.queryByText('Capacity in use', { selector: '.kpi-label' })).toBeNull();
    // "Go to the lever" focuses the input.
    fireEvent.click(screen.getByRole('button', { name: 'Go to the lever' }));
    expect(document.activeElement).toBe(margin);
    fireEvent.change(margin, { target: { value: '15' } });
    expect(await screen.findByText('Capacity in use', { selector: '.kpi-label' })).toBeInTheDocument();
    expect(screen.queryByText(/Out of range/)).toBeNull();
  });

  it('flags 500 % margin and a −100 % capacity factor; clearing a field does not store 0', async () => {
    renderUi(<RebalancingPage />);
    await screen.findByText('Capacity in use', { selector: '.kpi-label' });
    const factor = screen.getByRole('spinbutton', { name: 'Capacity factor' });
    const before = useScenario.getState().doc.inputs.capacity.factor;
    fireEvent.change(factor, { target: { value: '' } });
    expect(useScenario.getState().doc.inputs.capacity.factor).toBe(before);
    fireEvent.change(factor, { target: { value: '-100' } });
    fireEvent.change(screen.getByRole('spinbutton', { name: 'Custom margin' }), { target: { value: '500' } });
    expect(await screen.findByText(/Out of range – 2 lever values outside the allowed range/)).toBeInTheDocument();
    expect(screen.getAllByText(/Capacity factor must be between 10% and 300% \(entered -100%\)/).length).toBeGreaterThan(0);
    expect(screen.getAllByText(/entered 500%/).length).toBeGreaterThan(0);
  });

  it('blocks saving a scenario with an out-of-range lever and says why; a loaded one still opens flagged (A-110)', async () => {
    renderUi(<RebalancingPage />);
    await screen.findByText('Capacity in use', { selector: '.kpi-label' });
    await waitFor(() => expect(useScenario.getState().doc.inputs.projects[0]!.code).toBe('P.001'));
    const save = (): HTMLElement => screen.getByRole('button', { name: /^Save/ });
    expect(save()).toBeEnabled();
    fireEvent.change(screen.getByRole('spinbutton', { name: 'Custom margin' }), { target: { value: '-50' } });
    await waitFor(() => expect(save()).toBeDisabled());
    expect(screen.getByTestId('save-blocked')).toHaveTextContent('Save is off: 1 lever value out of range – fix it to save the scenario.');
    expect(save()).toHaveAccessibleDescription(/1 lever value out of range/);
    expect(screen.getByRole('button', { name: 'Duplicate' })).toBeDisabled();
    // Ctrl+S explains instead of saving.
    act(() => useShell.getState().handlers.save?.());
    expect(useToasts.getState().toasts.at(-1)).toMatchObject({ kind: 'error', title: 'Cannot save the scenario' });
    expect(useScenario.getState().saved).toBeNull();
    fireEvent.change(screen.getByRole('spinbutton', { name: 'Custom margin' }), { target: { value: '15' } });
    await waitFor(() => expect(save()).toBeEnabled());
    expect(screen.queryByTestId('save-blocked')).toBeNull();
    // A stored scenario with an out-of-range value (the schema is wider) still opens, flagged.
    const bad = defaultScenarioInputs();
    bad.capacity.factor = 5;
    act(() => useScenario.getState().load({ inputs: bad }, { id: 'sc-1', version: 1, name: 'Old scenario' }));
    expect(await screen.findByText(/Out of range – 1 lever value outside the allowed range/)).toBeInTheDocument();
    expect(save()).toBeDisabled();
  });

  it('names each Priority select and points a clash at the select on this page', async () => {
    renderUi(<RebalancingPage />);
    await screen.findByText('Capacity in use', { selector: '.kpi-label' });
    await waitFor(() => expect(useScenario.getState().doc.inputs.projects[0]!.code).toBe('P.001'));
    const codes = useScenario.getState().doc.inputs.projects.map((p) => p.code);
    for (const c of codes) expect(screen.getByRole('combobox', { name: `Priority for ${c}` })).toBeInTheDocument();
    const second = screen.getByRole('combobox', { name: `Priority for ${codes[1]}` });
    // P.001 has priority 2 in the synthetic base scenario.
    fireEvent.change(second, { target: { value: String(useScenario.getState().doc.inputs.projects[0]!.priority) } });
    await waitFor(() => expect(screen.getByTestId('rb-status')).toHaveTextContent(/Priorities clash – use each priority 1, 2, 3 once/));
    expect(screen.queryByText(/Fix on Inputs/)).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Fix the priorities' }));
    expect(document.activeElement).toBe(screen.getByRole('combobox', { name: `Priority for ${codes[0]}` }));
    expect(second).toHaveAttribute('aria-invalid', 'true');
  });

  it('labels the scope of "Remaining in P6" (CM-21)', async () => {
    renderUi(<RebalancingPage />);
    expect(await screen.findByTestId('rb-scope')).toHaveTextContent(/600-series teams only/);
  });
});

describe('rebalancing on uploaded P6 data', () => {
  it('shows capacity warnings from the check register and the "Excluding duplicate hulls" row (CM-02)', async () => {
    const user = userEvent.setup();
    resetApp();
    useScenario.getState().load({ inputs: defaultScenarioInputs() });
    await loadDemo(['p6-queries.xlsx']);
    // The fixture's measured capacity is small: no reservation, so the plan fits.
    useScenario.getState().load({ inputs: { ...defaultScenarioInputs(), capacity: { ...defaultScenarioInputs().capacity, reservedForOtherHulls: 0 } } });
    renderUi(<RebalancingPage />);
    const warn = await screen.findByTestId('rb-warnings');
    expect(within(warn).getByText(/T\.121 duplicates 100\.00% of its rows in ST02's history/)).toBeInTheDocument();
    const status = await screen.findByTestId('rb-status');
    await waitFor(() => expect(status).toHaveTextContent(/data warning/));
    expect(status).not.toHaveTextContent(/Data checks: OK/);
    await user.click(within(warn).getByRole('button', { name: 'See capacity scenarios' }));
    const table = await screen.findByTestId('rb-scenarios');
    expect(within(table).getByText('Excluding duplicate hulls (T.121)')).toBeInTheDocument();
    expect(within(table).getByRole('columnheader', { name: 'People-equivalent' })).toBeInTheDocument();
    expect(screen.getByTestId('rb-excl-note')).toHaveTextContent(/re-measured without T\.121/);
  });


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
