/**
 * "Show me" end to end in the app (R-8.1.6): clicking the button on a P6 and on a P6-history finding of the check
 * register opens Explore with that finding's preset – the right table, chart type and filter – and an unknown preset
 * id shows a notice instead of another chart.
 */
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import ChecksPage from '../pages/ChecksPage';
import ExplorePage from '../pages/ExplorePage';
import { loadDemo, renderUi, resetApp } from '../test/helpers';
import { useSession } from '../state/sessionStore';
import { useRouter } from '../router/router';
import { showMePreset } from './showMePresets';
import { showMe, useShowMeContext } from './showMe';
import { useFilterStore } from '../filters/filterStore';
import { EXPLORE_CHART_ID } from '../explore/builderStore';

async function openFrom(group: RegExp): Promise<{ checkId: string; presetId: string }> {
  const results = useSession.getState().checks!.results;
  const r = results.find((x) => group.test(x.checkId) && x.findings.length > 0)!;
  expect(r, `a ${group} finding on the synthetic demo`).toBeDefined();
  renderUi(<ChecksPage />);
  fireEvent.change(await screen.findByRole('combobox', { name: 'Check' }), { target: { value: r.checkId } });
  for (const box of screen.getAllByRole('checkbox')) if (!(box as HTMLInputElement).checked) fireEvent.click(box);
  const table = await screen.findByRole('table');
  const row = within(table).getAllByRole('row').find((tr) => tr.textContent?.includes(r.checkId))!;
  fireEvent.click(within(row).getByRole('button', { name: 'Show me' }));
  const f = r.findings[0]!;
  return { checkId: r.checkId, presetId: f.showMe.chartPresetId };
}

describe('Show me from the check register', () => {
  beforeEach(async () => {
    resetApp();
    await loadDemo();
  });
  afterEach(() => cleanup());

  it.each([
    ['a P6 assignment finding', /^P6-/, 'fact_assignment'],
    ['a P6 history finding', /^H-/, 'fact_history'],
  ])('opens the preset of %s on Explore', async (_name, group, table) => {
    const { checkId, presetId } = await openFrom(group);
    expect(useRouter.getState().path).toBe('/explore');
    expect(useRouter.getState().params).toMatchObject({ preset: presetId, check: checkId });
    const preset = showMePreset(presetId)!;
    expect(preset.source).toMatchObject({ kind: 'table', table });
    cleanup();
    renderUi(<ExplorePage />);
    const panel = await screen.findByTestId('show-me');
    expect(panel).toHaveAttribute('data-preset', presetId);
    expect(within(panel).getByRole('heading', { level: 2 })).toHaveTextContent(`Show me · ${checkId}: ${preset.name}`);
    expect(within(panel).queryByTestId('show-me-unknown')).toBeNull();
    // The chart (an engine scene or the preset's HTML table) is drawn from the preset's table.
    await waitFor(() => expect(within(panel).queryByTestId('engine-chart') ?? within(panel).queryByRole('table')).not.toBeNull(), { timeout: 5000 });
    const chartType = preset.spec().type;
    if (chartType === 'table') expect(within(panel).getByRole('table')).toBeInTheDocument();
    else await waitFor(() => expect(panel.querySelector('svg, canvas')).not.toBeNull(), { timeout: 5000 });
    // Close returns to the builder alone.
    fireEvent.click(within(panel).getByRole('button', { name: 'Close' }));
    expect(screen.queryByTestId('show-me')).toBeNull();
  });

  it('X-07: keeps the compared dataset pair for the diff view instead of pinning it to the Explore chart (CM-04)', () => {
    showMe(
      {
        chartPresetId: 'x.reconcile.table',
        filter: [
          { id: 'dataset=a,b', kind: 'values', field: 'dataset', mode: 'include', values: ['a', 'b'] },
          { id: 'team=612', kind: 'values', field: 'team', mode: 'include', values: ['612'] },
        ],
      },
      'X-07',
    );
    expect(useShowMeContext.getState().pair).toEqual(['a', 'b']);
    const pinned = useFilterStore.getState().state.pinned[EXPLORE_CHART_ID]?.clauses ?? [];
    expect(pinned.map((c) => ('field' in c ? c.field : c.kind))).toEqual(['team']);
    expect(useRouter.getState().params).toMatchObject({ preset: 'x.reconcile.table', check: 'X-07' });
  });

  it('shows a notice for an unknown preset id instead of drawing another chart', async () => {
    useRouter.getState().navigate('/explore', { preset: 'no.such.preset', check: 'X-99' });
    renderUi(<ExplorePage />);
    const notice = await screen.findByTestId('show-me-unknown');
    expect(notice).toHaveTextContent('There is no chart preset named “no.such.preset”');
    expect(within(screen.getByTestId('show-me')).queryByTestId('engine-chart')).toBeNull();
  });
});
