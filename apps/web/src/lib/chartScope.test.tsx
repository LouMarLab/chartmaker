/**
 * Scope on every number (QA improvement 5): chart captions name the upload, the team scope and the hull / week
 * filters; Home's dataset table carries the same labels.
 */
import { beforeEach, describe, expect, it } from 'vitest';
import { screen, waitFor, within } from '@testing-library/react';
import type { DimTeam, FilterClause } from '@chartmaker/contracts';
import { chartScope, datasetScope, scopeCaption, summarise } from './scope';
import { loadDemo, renderUi, resetApp } from '../test/helpers';
import { HomePage } from '../pages/HomePage';
import ExplorePage from '../pages/ExplorePage';
import { ChartTile } from '../components/ChartTile';
import { useBuilder } from '../explore/builderStore';
import { emptySpec } from '../explore/model';
import { toChartSpec } from '../explore/chartSpec';
import { presetSpec } from '../integration/charts';
import { useFilterStore } from '../filters/filterStore';
import { useSession } from '../state/sessionStore';

const team = (code: string, family: string): DimTeam => ({
  code,
  name: code,
  nameHistory: [],
  hasNameDrift: false,
  family,
  department: `${family}00`,
  class: null,
  isSupervisor: false,
  isDepartmentCode: code.length === 4,
  comparableForProductivity: true,
  sources: [],
});
const TEAMS = [team('612', '61'), team('613', '61'), team('711', '71'), team('6100', '61')];
const upload = { name: 'Query2 (q.xlsx)', fileName: 'q.xlsx', uploadedAt: '2026-12-02T10:11:12' };

describe('scope captions of charts', () => {
  it('summarises hull, week and department-code filters', () => {
    expect(summarise({ id: 'h', kind: 'values', field: 'hull', mode: 'include', values: ['S040'] })).toBe('hull S040');
    expect(summarise({ id: 'h', kind: 'values', field: 'hull', mode: 'include', values: ['S040', 'S041'] })).toBe('hulls S040, S041');
    expect(summarise({ id: 'h', kind: 'values', field: 'hull', mode: 'include', values: ['A', 'B', 'C', 'D'] })).toBe('4 hulls');
    expect(summarise({ id: 'h', kind: 'values', field: 'hull', mode: 'exclude', values: ['T.120'] })).toBe('hull not T.120');
    expect(summarise({ id: 'w', kind: 'weekRange', preset: 'custom', from: '2026-W05', to: '2026-W45' })).toBe('weeks 2026-W05–2026-W45');
    expect(summarise({ id: 'w', kind: 'weekRange', preset: 'lastNWeeks', n: 13 })).toBe('last 13 weeks');
    expect(summarise({ id: 'd', kind: 'values', field: 'isDepartmentCode', mode: 'exclude', values: [true] })).toBe('without department-level codes');
    expect(summarise({ id: 's', kind: 'values', field: 'status', mode: 'include', values: ['Active'] })).toBeNull();
  });

  it('names the upload, the teams and the filters; other filters are counted', () => {
    const filters: FilterClause[] = [
      { id: 't', kind: 'values', field: 'team', mode: 'include', values: ['612'] },
      { id: 'h', kind: 'values', field: 'hull', mode: 'include', values: ['S040'] },
      { id: 'w', kind: 'weekRange', preset: 'custom', from: '2026-W05', to: '2026-W45' },
      { id: 's', kind: 'values', field: 'status', mode: 'include', values: ['Active'] },
    ];
    const s = chartScope([upload], filters, TEAMS);
    expect(s.caption).toMatch(/^Query2 · uploaded \d\d:\d\d:\d\d · Team 612 · hull S040 · weeks 2026-W05–2026-W45 · 1 more filter$/);
    expect(s.detail).toContain('Filters: team is 612; hull is S040; Weeks 2026-W05 – 2026-W45; status is Active');
    expect(chartScope([], [], TEAMS).caption).toBe('No data loaded · All teams');
    // A department-level code picked on its own is named, not "No teams".
    expect(scopeCaption([{ id: 't', kind: 'tree', tree: 'org', selections: [{ path: ['6100', '61', '6100'] }] }], TEAMS).caption).toBe('Department-level code 6100');
    expect(scopeCaption([{ id: 'v', kind: 'values', field: 'team', mode: 'include', values: ['612', '6100'] }], TEAMS).caption).toBe('Teams 612, 6100');
    expect(scopeCaption([{ id: 'v', kind: 'values', field: 'team', mode: 'include', values: ['999'] }], TEAMS).caption).toBe('No teams');
    expect(scopeCaption([{ id: 's', kind: 'values', field: 'status', mode: 'include', values: ['Active'] }], TEAMS).caption).toBe('All teams · status is Active');
  });

  it('gives Home the same label plus the weeks a dataset covers', () => {
    const d = datasetScope({ isoWeekRange: { first: '2023-W02', last: '2026-W46' } }, [{ id: 't', kind: 'tree', tree: 'org', selections: [{ path: ['7100'], mode: 'exclude' }] }], TEAMS);
    expect(d.caption).toBe('600-series teams');
    expect(d.covers).toBe('covers 2023-W02–2026-W46');
    expect(datasetScope({ reportWeekRange: { first: 1, last: 46 } }, [], TEAMS).covers).toBe('covers report weeks 1–46');
  });
});

describe('scope on screen', () => {
  beforeEach(async () => {
    resetApp();
    useBuilder.getState().load(emptySpec());
    await loadDemo(['p6-queries.xlsx']);
    const q2 = useSession.getState().datasets.find((d) => d.kind === 'p6-assignments')!;
    await useSession.getState().setActive(q2.id);
  });

  it('Explore shows the chart scope under the plot, following the filters', async () => {
    renderUi(<ExplorePage />);
    const scope = await screen.findByTestId('chart-scope');
    expect(scope).toHaveTextContent(/Query2 · data date 2026-11-15 · uploaded \d\d:\d\d:\d\d · All teams$/);
    useFilterStore.getState().setValues('hull', ['S040'], 'include');
    await waitFor(() => expect(screen.getByTestId('chart-scope')).toHaveTextContent(/All teams · hull S040$/));
    useBuilder.getState().apply('Leave out', (s) => ({ ...s, excludeDeptCodes: true }));
    await waitFor(() => expect(screen.getByTestId('chart-scope')).toHaveTextContent(/hull S040 · without department-level codes$/));
  });

  it('dashboard chart tiles carry the scope line; printed report items do not', async () => {
    const body = { spec: toChartSpec(presetSpec('p6.float.histogram'), 'tile'), requiredFields: ['team', 'remaining'] };
    const { unmount } = renderUi(<ChartTile chart={body} filters={[]} instanceId="tile" />);
    expect(await screen.findByTestId('chart-scope')).toHaveTextContent(/All teams$/);
    unmount();
    renderUi(<ChartTile chart={body} filters={[]} instanceId="item" dense />);
    await waitFor(() => expect(screen.getByTestId('engine-chart')).toBeInTheDocument());
    expect(screen.queryByTestId('chart-scope')).toBeNull();
  });

  it('Home lists each dataset with its scope label', async () => {
    renderUi(<HomePage />);
    const table = await screen.findByRole('table');
    expect(within(table).getByRole('columnheader', { name: 'Scope' })).toBeInTheDocument();
    const cells = within(table).getAllByTestId('dataset-scope');
    expect(cells).toHaveLength(useSession.getState().datasets.length);
    expect(cells[0]).toHaveTextContent(/^All teams/);
    useFilterStore.getState().setValues('hull', ['S040'], 'include');
    await waitFor(() => expect(within(table).getAllByTestId('dataset-scope')[0]).toHaveTextContent(/^All teams · hull S040/));
  });
});
