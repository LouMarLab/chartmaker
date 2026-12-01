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
});
