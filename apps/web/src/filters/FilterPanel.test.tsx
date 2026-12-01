import { beforeEach, describe, expect, it } from 'vitest';
import { act, fireEvent, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { FilterPanel, cycleTreeSelection, buildOrgTree } from './FilterPanel';
import { useFilterStore } from './filterStore';
import { loadDemo, renderUi, resetApp } from '../test/helpers';
import { useSession } from '../state/sessionStore';

describe('filter panel', () => {
  beforeEach(async () => {
    resetApp();
    await loadDemo();
  });

  it('shows faceted counts and red/amber dots, and toggles values into a chip', async () => {
    const user = userEvent.setup();
    renderUi(<FilterPanel search="" />);
    const hull = await screen.findByRole('listbox', { name: 'Hull' });
    const options = await within(hull).findAllByRole('option');
    expect(options.map((o) => o.textContent?.slice(0, 4))).toEqual(['S036', 'S037', 'S040', 'S041', 'S042']);
    expect(options[0]!.textContent).toContain('221');
    // Teams with Review findings carry an amber dot with a text alternative.
    const tree = screen.getByRole('tree', { name: 'Organisation' });
    await waitFor(() => expect(within(tree).getAllByTitle('Review finding').length).toBeGreaterThan(0));

    await user.click(options[3]!);
    expect(useFilterStore.getState().state.global.clauses).toEqual([{ id: 'values:hull', kind: 'values', field: 'hull', mode: 'include', values: ['S041'] }]);
    expect(await screen.findByRole('button', { name: /Remove filter Hull is S041/ })).toBeInTheDocument();
    // Counts of the other facets follow the filter.
    await waitFor(() => expect(within(screen.getByRole('listbox', { name: 'Hull' })).getAllByRole('option')[0]!.textContent).toContain('221'));
  });

  it('is keyboard operable: arrows move, Space toggles; include/exclude is a radio group', async () => {
    const user = userEvent.setup();
    renderUi(<FilterPanel search="" />);
    const hull = await screen.findByRole('listbox', { name: 'Hull' });
    const [first] = await within(hull).findAllByRole('option');
    act(() => first!.focus());
    await user.keyboard('{ArrowDown}{ArrowDown} ');
    expect(useFilterStore.getState().state.global.clauses[0]).toMatchObject({ values: ['S040'] });
    const group = screen.getAllByRole('radiogroup', { name: /Hull: include or exclude/ })[0]!;
    await user.click(within(group).getByRole('radio', { name: 'Exclude' }));
    expect(useFilterStore.getState().state.global.clauses[0]).toMatchObject({ mode: 'exclude' });
    expect(screen.getByRole('button', { name: /Remove filter Hull is not S040/ })).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: /Remove filter Hull is not S040/ }));
    expect(useFilterStore.getState().state.global.clauses).toEqual([]);
  });

  it('filters list values with the panel search', async () => {
    renderUi(<FilterPanel search="S041" />);
    const hull = await screen.findByRole('listbox', { name: 'Hull' });
    await waitFor(() => expect(within(hull).getAllByRole('option')).toHaveLength(1));
  });

  it('cycles tree nodes include → exclude → clear and sets week presets', async () => {
    const user = userEvent.setup();
    renderUi(<FilterPanel search="" />);
    await screen.findByRole('listbox', { name: 'Hull' });
    const tree = await screen.findByRole('tree', { name: 'Organisation' });
    const dept = within(tree).getByText('Dept 6100');
    await user.click(dept);
    expect(useFilterStore.getState().state.global.clauses.find((c) => c.id === 'tree:org')).toMatchObject({ selections: [{ path: ['6100'], mode: 'include' }] });
    await user.click(dept);
    expect(useFilterStore.getState().state.global.clauses.find((c) => c.id === 'tree:org')).toMatchObject({ selections: [{ path: ['6100'], mode: 'exclude' }] });
    await user.click(dept);
    expect(useFilterStore.getState().state.global.clauses.find((c) => c.id === 'tree:org')).toBeUndefined();

    await user.click(screen.getByRole('button', { name: '13 wk' }));
    expect(useFilterStore.getState().state.global.clauses.find((c) => c.id === 'week')).toMatchObject({ preset: 'lastNWeeks', n: 13 });
    expect(screen.getByRole('button', { name: '13 wk' })).toHaveAttribute('aria-pressed', 'true');
    await waitFor(() => expect((screen.getByLabelText('From week') as HTMLSelectElement).options.length).toBe(46));
    fireEvent.change(screen.getByLabelText('From week'), { target: { value: '2026-W10' } });
    expect(useFilterStore.getState().state.global.clauses.find((c) => c.id === 'week')).toMatchObject({ preset: 'custom', from: '2026-W10', to: '2026-W45' });
  });

  it('switches the measure selection and the only-flagged filter', async () => {
    const user = userEvent.setup();
    renderUi(<FilterPanel search="" />);
    await screen.findByRole('listbox', { name: 'Hull' });
    await user.click(screen.getByRole('checkbox', { name: 'Gap' }));
    expect(useFilterStore.getState().state.global.measures).toEqual({ measures: ['planned', 'actual', 'gap'] });
    await user.click(screen.getByRole('button', { name: /Check findings/ }));
    await user.click(screen.getByRole('checkbox', { name: /Only flagged/ }));
    expect(useFilterStore.getState().state.global.clauses.find((c) => c.kind === 'flagged')).toMatchObject({ minSeverity: 'review' });
  });

  it('pins edits to the open chart when "Pin to this chart" is chosen', async () => {
    const user = userEvent.setup();
    useFilterStore.getState().setPinTarget('explore');
    renderUi(<FilterPanel search="" />);
    await user.click(await screen.findByRole('radio', { name: 'Pin to this chart' }));
    const hull = await screen.findByRole('listbox', { name: 'Hull' });
    await user.click(within(hull).getAllByRole('option')[0]!);
    const st = useFilterStore.getState().state;
    expect(st.global.clauses).toEqual([]);
    expect(st.pinned.explore?.clauses[0]).toMatchObject({ field: 'hull', values: ['S036'] });
  });

  it('shows P6 lists (status, location, role) with counts for an assignment dataset', async () => {
    await useSession.getState().setActive(useSession.getState().datasets.find((d) => d.kind === 'p6-assignments')!.id);
    renderUi(<FilterPanel search="" />);
    const status = await screen.findByRole('listbox', { name: 'Status' });
    expect(within(status).getAllByRole('option').map((o) => o.textContent?.replace(/\d+\s*rows/, '').trim())).toEqual(['Completed', 'In Progress', 'Not Started']);
    expect(within(status).getAllByRole('option')[2]!.textContent).toContain('10');
    expect(screen.getByRole('button', { name: /Location/ })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Role/ })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /WBS/ })).toBeInTheDocument();
  });
});

describe('filter helpers', () => {
  it('cycles tree selections', () => {
    let s = cycleTreeSelection([], ['6100']);
    expect(s).toEqual([{ path: ['6100'], mode: 'include' }]);
    s = cycleTreeSelection(s, ['6100']);
    expect(s).toEqual([{ path: ['6100'], mode: 'exclude' }]);
    expect(cycleTreeSelection(s, ['6100'])).toEqual([]);
  });

  it('builds the org tree with summed counts and worst flags', () => {
    const tree = buildOrgTree(
      [
        { code: '612', name: 'A', family: '61', department: '6100' },
        { code: '614', name: 'B', family: '61', department: '6100' },
      ],
      new Map([
        ['612', 3],
        ['614', 4],
      ]),
      { 'team:614': 'high', 'team:612': 'review' },
    );
    expect(tree[0]).toMatchObject({ label: 'Dept 6100', count: 7, flagged: 'high' });
    expect(tree[0]!.children![0]!.children!.map((n) => n.label)).toEqual(['612 – A', '614 – B']);
    // Teams are leaves until the data carries sub-teams.
    expect(tree[0]!.children![0]!.children![0]!.children).toBeUndefined();
  });

  it('adds a sub-team level under a team when the data has sub-teams (m1)', () => {
    const tree = buildOrgTree([{ code: '612', name: 'A', family: '61', department: '6100' }], new Map([['612', 5]]), {}, new Map([['612', [{ value: 'Night shift', count: 2 }, { value: 'Day shift', count: 3 }]]]));
    const team = tree[0]!.children![0]!.children![0]!;
    expect(team.children!.map((n) => [n.label, n.count, n.path])).toEqual([
      ['Day shift', 3, ['6100', '61', '612', 'Day shift']],
      ['Night shift', 2, ['6100', '61', '612', 'Night shift']],
    ]);
  });
});
