/**
 * R-7.6.9: every chart the app renders – dashboard tiles, template charts and report items, not only Explore – carries
 * the engine's accessible data-table view (summary + table) and a "View as table" toggle.
 */
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { cleanup, screen, waitFor } from '@testing-library/react';
import { instantiate } from '../templates/instantiate';
import { builtinTemplate } from '../templates/registry';
import { useDashboard, useReport } from '../templates/openStore';
import DashboardsPage from '../pages/DashboardsPage';
import ReportsPage from '../pages/ReportsPage';
import ExplorePage from '../pages/ExplorePage';
import { loadDemo, renderUi, resetApp } from '../test/helpers';
import { useDefinitions } from '../definitions/definitionsStore';

/** Waits until engine charts are drawn, then checks each has its own table view and toggle. */
async function expectEveryChartHasATable(min: number): Promise<void> {
  await waitFor(() => expect(screen.getAllByTestId('engine-chart').filter((c) => c.querySelector('svg, canvas')).length).toBeGreaterThanOrEqual(min), { timeout: 8000 });
  // The table view follows the scene a frame after the chart is drawn.
  await waitFor(() => expect(screen.queryAllByTestId('chart-table-view').length).toBe(screen.getAllByTestId('engine-chart').length));
  const views = screen.getAllByTestId('chart-table-view');
  for (const v of views) {
    expect(v.querySelector('table caption')?.textContent?.length).toBeGreaterThan(0);
    expect(v.querySelectorAll('tbody tr').length).toBeGreaterThan(0);
    expect(document.querySelector(`[aria-controls="${v.id}"]`)).toHaveAccessibleName('View as table');
  }
}

describe('data-table view on every rendered chart', () => {
  beforeEach(async () => {
    resetApp();
    useDefinitions.setState({ client: null });
    await loadDemo(['pva-mini.xlsx', 'rebalancing-mini.xlsx']);
  });
  afterEach(() => cleanup());

  it('Explore', async () => {
    renderUi(<ExplorePage />);
    await expectEveryChartHasATable(1);
  });

  it('dashboard tiles of a template dashboard', async () => {
    const inst = instantiate(builtinTemplate('builtin:rb.results')!.body)!;
    if (inst.kind !== 'dashboard') throw new Error('expected a dashboard');
    useDashboard.getState().load(structuredClone(inst.body));
    renderUi(<DashboardsPage />);
    await expectEveryChartHasATable(1);
  });

  it('report items of a template report', async () => {
    const inst = instantiate(builtinTemplate('builtin:pva.review')!.body)!;
    if (inst.kind !== 'report') throw new Error('expected a report');
    useReport.getState().load(structuredClone(inst.body));
    renderUi(<ReportsPage />);
    await expectEveryChartHasATable(1);
  });
});
