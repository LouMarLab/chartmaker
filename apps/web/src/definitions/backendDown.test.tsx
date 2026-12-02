/**
 * Backend down (QA §4, improvement 10): when the definitions server stops answering after start-up, a save or delete
 * fails visibly (error toast with Retry, the document stays open and unsaved) and the shell shows a banner; when it
 * comes back, Retry saves and the banner goes. In local mode a save says it went to this browser.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { IDBFactory } from 'fake-indexeddb';
import { useDefinitions } from './definitionsStore';
import { DefinitionBar } from '../components/DefinitionBar';
import { DefinitionsBanner } from '../shell/DefinitionsBanner';
import { Toaster } from '../shell/Toaster';
import { useDashboard } from '../templates/openStore';
import { newDashboard } from '../dashboards/layout';
import { renderUi, resetApp } from '../test/helpers';
import type { DashboardBody } from '@chartmaker/contracts';

const me = { id: 'dev.user', displayName: 'Dev User', isTeamAdmin: false, roles: [] };
const saved = (body: unknown) => ({
  id: 'd1',
  type: 'dashboard',
  name: 'Weekly',
  tags: [],
  schemaVersion: 1,
  ownerId: 'dev.user',
  visibility: 'private',
  isTeamDefault: false,
  version: 1,
  createdAt: '2026-12-02T00:00:00Z',
  updatedAt: '2026-12-02T00:00:00Z',
  canEdit: true,
  body,
});

/** A server that answers until `down.value` is set, then fails like a stopped backend (network error). */
function server() {
  const down = { value: false };
  const fetchImpl = vi.fn(async (url: string, init: RequestInit = {}) => {
    if (down.value) throw new TypeError('Failed to fetch');
    const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
    if (url.endsWith('/me')) return json(200, me);
    if (url.includes('/definitions') && init.method === 'POST') return json(201, saved(JSON.parse(String(init.body)).body));
    if (url.includes('/definitions')) return json(200, { items: [], page: 1, pageSize: 200, total: 0 });
    return json(404, {});
  });
  return { down, fetchImpl };
}

function Bar() {
  return <DefinitionBar type="dashboard" noun="dashboard" store={useDashboard} newDoc={newDashboard} toBody={(x: DashboardBody) => x} fromBody={(b: DashboardBody) => b} defaultName="Weekly" />;
}

describe('definitions backend down', () => {
  beforeEach(() => {
    resetApp();
    useDashboard.getState().load(newDashboard());
  });

  it('a failed save shows an error with Retry and a banner; Retry saves once the server is back', async () => {
    const s = server();
    await useDefinitions.getState().connect({ fetchImpl: s.fetchImpl, idbFactory: new IDBFactory() });
    expect(useDefinitions.getState().client?.mode).toBe('remote');
    useDashboard.getState().apply('Edit', (d) => ({ ...d, crossFilter: false }));
    renderUi(
      <>
        <DefinitionsBanner />
        <Bar />
        <Toaster />
      </>,
    );
    expect(useDashboard.getState().dirty).toBe(true);

    s.down.value = true;
    fireEvent.click(screen.getByRole('button', { name: 'Save (unsaved changes)' }));
    const dialog = await screen.findByRole('dialog', { name: 'Save dashboard' });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Save' }));

    const alert = await screen.findByText('Could not save the dashboard – server unavailable');
    expect(screen.getByTestId('server-banner')).toHaveTextContent('Definitions server unavailable');
    // Nothing lost: the document is still open and marked unsaved.
    expect(useDashboard.getState().dirty).toBe(true);
    expect(useDashboard.getState().saved).toBeNull();

    s.down.value = false;
    fireEvent.click(within(alert.closest('.toast') as HTMLElement).getByRole('button', { name: 'Retry' }));
    await waitFor(() => expect(useDashboard.getState().saved?.id).toBe('d1'));
    expect(useDashboard.getState().dirty).toBe(false);
    await waitFor(() => expect(screen.queryByTestId('server-banner')).toBeNull());
  });

  it('the banner retries the connection', async () => {
    const s = server();
    await useDefinitions.getState().connect({ fetchImpl: s.fetchImpl, idbFactory: new IDBFactory() });
    renderUi(<DefinitionsBanner />);
    s.down.value = true;
    await expect(useDefinitions.getState().client!.list({ type: 'chart' })).rejects.toThrow(/Cannot reach/);
    expect(await screen.findByTestId('server-banner')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Retry connection' }));
    expect(await screen.findByText(/Still not answering/)).toBeInTheDocument();
    s.down.value = false;
    fireEvent.click(screen.getByRole('button', { name: 'Retry connection' }));
    await waitFor(() => expect(screen.queryByTestId('server-banner')).toBeNull());
  });

  it('in local mode a save says it is stored in this browser because the server is unavailable', async () => {
    const down = vi.fn(async () => {
      throw new TypeError('Failed to fetch');
    });
    await useDefinitions.getState().connect({ fetchImpl: down, idbFactory: new IDBFactory() });
    expect(useDefinitions.getState().client?.mode).toBe('local');
    renderUi(
      <>
        <Bar />
        <Toaster />
      </>,
    );
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    fireEvent.click(within(await screen.findByRole('dialog', { name: 'Save dashboard' })).getByRole('button', { name: 'Save' }));
    expect(await screen.findByText(/Saved locally in this browser – the server is unavailable\./)).toBeInTheDocument();
  });

  it('the toolbar keeps its buttons in place across the first save (CM-26)', async () => {
    const s = server();
    await useDefinitions.getState().connect({ fetchImpl: s.fetchImpl, idbFactory: new IDBFactory() });
    renderUi(<Bar />);
    const names = (): string[] => within(screen.getByRole('toolbar', { name: 'dashboard actions' })).getAllByRole('button').map((b) => b.getAttribute('aria-label') ?? b.textContent ?? '');
    const before = names();
    expect(before[0]).toBe('Save');
    expect(before[before.length - 1]).toBe('Delete');
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    fireEvent.click(within(await screen.findByRole('dialog', { name: 'Save dashboard' })).getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(useDashboard.getState().saved?.id).toBe('d1'));
    expect(names()).toEqual(before);
    expect(screen.getByRole('button', { name: 'Delete' })).toBeEnabled();
  });
});
