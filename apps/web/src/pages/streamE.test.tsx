/**
 * Leftovers of the 2026-12-02 QA, stream E (Explore and Home): department-level codes included by default (product
 * owner decision), chart-type gating, scope captions, table sort / export, chart styles and share links.
 */
import { beforeEach, describe, expect, it } from 'vitest';
import { fireEvent, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import ExplorePage from './ExplorePage';
import { loadDemo, renderUi, resetApp } from '../test/helpers';
import { useBuilder } from '../explore/builderStore';
import { emptySpec } from '../explore/model';
import { useSession } from '../state/sessionStore';

/** Makes the synthetic Queries export's Query2 dataset the active one. */
async function activateQuery2(): Promise<void> {
  const q2 = useSession.getState().datasets.find((d) => d.kind === 'p6-assignments');
  expect(q2).toBeDefined();
  await useSession.getState().setActive(q2!.id);
}

describe('department-level codes (product owner, 2026-12-02)', () => {
  beforeEach(async () => {
    resetApp();
    useBuilder.getState().load(emptySpec());
    await loadDemo(['p6-queries.xlsx']);
    await activateQuery2();
  });

  it('includes them in team charts on P6 tables by default, names them, and leaves them out on request', async () => {
    const user = userEvent.setup();
    renderUi(<ExplorePage />);
    await waitFor(() => expect(useBuilder.getState().spec.presetId).toBe('p6.float.histogram'));
    const note = await screen.findByTestId('dept-codes-note');
    expect(note).toHaveTextContent(/^Includes \d+ department-level codes? \(6\d00/);
    expect(useBuilder.getState().spec.excludeDeptCodes).toBeUndefined();
    const box = screen.getByRole('checkbox', { name: /Include department-level codes/ });
    expect(box).toBeChecked();
    await user.click(screen.getByRole('button', { name: 'Leave them out' }));
    expect(useBuilder.getState().spec.excludeDeptCodes).toBe(true);
    await waitFor(() => expect(screen.getByTestId('dept-codes-note')).toHaveTextContent(/left out/));
    expect(screen.getByRole('checkbox', { name: /Include department-level codes/ })).not.toBeChecked();
    await user.click(screen.getByRole('button', { name: 'Include them' }));
    expect(useBuilder.getState().spec.excludeDeptCodes).toBeUndefined();
  });
});

describe('chart-type picker gating (QA improvement 3)', () => {
  beforeEach(async () => {
    resetApp();
    useBuilder.getState().load(emptySpec());
    await loadDemo(['p6-queries.xlsx']);
    await activateQuery2();
  });

  it('disables only what cannot be drawn, with the reason, and says what the wells lack', async () => {
    renderUi(<ExplorePage />);
    await waitFor(() => expect(useBuilder.getState().spec.presetId).toBe('p6.float.histogram'));
    const picker = await screen.findByRole('combobox', { name: 'Chart type' });
    const options = [...picker.querySelectorAll('option')];
    const gantt = options.find((o) => o.value === 'gantt')!;
    expect(gantt.disabled).toBe(true);
    expect(gantt.textContent).toMatch(/^Gantt \/ timeline \(needs start and finish date/);
    const disabled = options.filter((o) => o.disabled).map((o) => o.value);
    expect(disabled.sort()).toEqual(['gantt', 'map', 'stock', 'sunburst', 'treemap']);
    fireEvent.change(picker, { target: { value: 'scatter' } });
    expect(useBuilder.getState().spec.chartType).toBe('scatter');
    expect(await screen.findByTestId('type-needs')).toHaveTextContent('Scatter needs more fields: X axis – a numeric measure.');
  });
});
