/** Check register: PVA-12 window toggle (m6) and Show source (B1). */
import { beforeEach, describe, expect, it } from 'vitest';
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import ChecksPage, { recentMode, withRecentMode } from './ChecksPage';
import { loadDemo, renderUi, resetApp } from '../test/helpers';
import { useSession } from '../state/sessionStore';

describe('PVA-12 recent window (m6)', () => {
  it('switches between the workbook slots and the last 4 reported weeks, keeping other thresholds', () => {
    expect(recentMode(undefined)).toBe('fixed-slots');
    const p = withRecentMode({ name: 'Team', body: { values: { 'PVA-01': { x: 1 } }, isTeamDefault: true } }, 'last-n-reported');
    expect(p.name).toBe('Team · last 4 reported');
    expect(p.body.values['PVA-12']).toEqual({ recentMode: 'last-n-reported', recentN: 4 });
    expect(p.body.values['PVA-01']).toEqual({ x: 1 });
    expect(p.body.isTeamDefault).toBe(false);
    expect(recentMode(p.body)).toBe('last-n-reported');
    const back = withRecentMode(p, 'fixed-slots');
    expect(back.name).toBe('Team · workbook slots');
    expect(recentMode(back.body)).toBe('fixed-slots');
    expect(withRecentMode(null, 'fixed-slots').name).toBe('Workbook defaults · workbook slots');
  });
});

describe('Checks page', () => {
  beforeEach(async () => {
    resetApp();
    await loadDemo(['pva-mini.xlsx']);
  });

  it('re-runs checks with the last-4-weeks window and opens a finding’s source cells', async () => {
    renderUi(<ChecksPage />);
    const group = await screen.findByRole('radiogroup', { name: 'PVA-12 recent window' });
    fireEvent.click(within(group).getByRole('radio', { name: 'Last 4 reported weeks' }));
    await waitFor(() => expect(useSession.getState().profile?.body.values['PVA-12']?.['recentMode']).toBe('last-n-reported'));
    expect(useSession.getState().profileSource).toBe('user');
    expect(screen.getByTestId('active-profile')).toHaveTextContent('chosen for this session');
    const buttons = await screen.findAllByRole('button', { name: 'Show source' });
    const enabled = buttons.find((b) => !(b as HTMLButtonElement).disabled);
    expect(enabled).toBeDefined();
    fireEvent.click(enabled!);
    const dlg = await screen.findByRole('dialog', { name: 'Source cells' });
    expect(within(dlg).getAllByRole('listitem').length).toBeGreaterThan(0);
    expect(dlg).toHaveTextContent('pva-mini.xlsx');
  });

  it('counts only the checks that ran and shows the others as "Not run" with the reason, never OK (CM-03)', async () => {
    renderUi(<ChecksPage />);
    const results = useSession.getState().checks!.results;
    const notRun = results.filter((r) => r.status === 'not-enough-data');
    expect(notRun.length).toBeGreaterThan(0);
    expect(screen.getByTestId('checks-run')).toHaveTextContent(`Checks run${results.length - notRun.length} of ${results.length}`);
    const list = screen.getByTestId('not-run');
    expect(list).toHaveTextContent(`${notRun.length} checks not run`);
    expect(list).toHaveTextContent(notRun[0]!.notRunReason!);
    // The inspector: a not-run check carries the grey "Not run" badge, not "OK".
    const item = screen.getByRole('button', { name: `Show ${notRun[0]!.checkId} findings` }).closest('li')!;
    expect(item).toHaveAttribute('data-status', 'not-enough-data');
    expect(within(item).getByText('Not run')).toHaveClass('badge', 'neutral');
    expect(within(item).queryByText('OK')).toBeNull();
  });

  it('states which datasets the register covers (CM-05) and gives aggregate findings real evidence (CM-18)', async () => {
    renderUi(<ChecksPage />);
    const scope = screen.getByTestId('check-scope');
    expect(scope).toHaveTextContent('Planned vs Actual workbook');
    expect(scope).toHaveTextContent('Checked pva-mini.xlsx');
    // An aggregate finding (no source cells): no disabled "Show source" button, the numbers in the Evidence panel.
    const agg = useSession.getState().checks!.results.flatMap((r) => r.findings).find((f) => f.sourceRefs.length === 0 && Object.keys(f.values).length > 1)!;
    expect(screen.queryAllByRole('button', { name: /Aggregate finding/ })).toEqual([]);
    fireEvent.change(screen.getByRole('combobox', { name: 'Check' }), { target: { value: agg.checkId } });
    fireEvent.change(screen.getByRole('searchbox', { name: 'Search findings' }), { target: { value: agg.entity.label ?? agg.entity.key } });
    const row = screen.getAllByText(agg.message)[0]!.closest('tr')!;
    expect(within(row).queryByRole('button', { name: 'Show source' })).toBeNull();
    fireEvent.click(within(row).getByRole('button', { name: 'Evidence' }));
    const ev = screen.getByTestId('evidence');
    expect(ev).toHaveTextContent('Numbers');
    expect(ev).toHaveTextContent('Rule and thresholds');
    expect(ev).toHaveTextContent('An aggregate over many rows');
    expect(ev).toHaveTextContent('Read: ');
  });
});

describe('Checks page – P6 scope and paging', () => {
  beforeEach(async () => {
    resetApp();
    await loadDemo();
  });

  it('lists the checked P6 upload and the compared one; the register is paged (CM-05, CM-14)', async () => {
    renderUi(<ChecksPage />);
    const scope = screen.getByTestId('check-scope');
    const slot = scope.querySelector('[data-slot="p6"]')!;
    expect(slot).toHaveTextContent('Checked rebalancing-mini.xlsx');
    expect(slot).toHaveTextContent('Compared p6-queries.xlsx');
    const total = useSession.getState().checks!.results.flatMap((r) => r.findings).length;
    expect(total).toBeGreaterThan(100);
    expect(screen.getByRole('navigation', { name: 'Pages of findings' })).toHaveTextContent(`Findings 1–100 of ${total.toLocaleString('en-US')}`);
    expect(document.querySelectorAll('tr.finding-row')).toHaveLength(100);
    fireEvent.click(screen.getByRole('button', { name: 'Next' }));
    expect(screen.getByRole('navigation', { name: 'Pages of findings' })).toHaveTextContent('Findings 101–');
    // Choosing the Queries export re-runs the checks on it.
    fireEvent.change(within(slot as HTMLElement).getByRole('combobox'), { target: { value: useSession.getState().datasets.find((d) => d.kind === 'p6-assignments')!.id } });
    await waitFor(() => expect([...(useSession.getState().checks?.scope?.datasetIds ?? [])].sort()).toEqual(useSession.getState().datasets.filter((d) => d.kind !== 'rebalancing-workbook').map((d) => d.id).sort()));
  });
});
