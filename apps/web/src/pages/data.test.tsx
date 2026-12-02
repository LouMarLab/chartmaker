/** Data page table (CM-23): no dataset-id column, paging with "Rows X–Y of N", sort and search (synthetic demo). */
import { beforeEach, describe, expect, it } from 'vitest';
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import DataPage from './DataPage';
import { loadDemo, renderUi, resetApp } from '../test/helpers';
import { useSession } from '../state/sessionStore';

describe('Data page table', () => {
  beforeEach(() => resetApp());

  it('pages, sorts and searches the rows of the chosen dataset', async () => {
    await loadDemo(['p6-queries.xlsx']);
    const asg = useSession.getState().datasets.find((d) => d.kind === 'p6-assignments')!;
    const total = asg.rowCounts.fact_assignment!;
    renderUi(<DataPage />);
    fireEvent.change(await screen.findByLabelText('Dataset'), { target: { value: asg.id } });
    const status = await screen.findByTestId('data-table-status');
    await waitFor(() => expect(status.textContent).toMatch(new RegExp(`^Rows 1–${Math.min(100, total)} of ${total.toLocaleString('en-US')}$`)));

    const table = screen.getByRole('table');
    const headers = within(table).getAllByRole('columnheader').map((h) => h.textContent ?? '');
    expect(headers.some((h) => /^dataset$/i.test(h.trim()))).toBe(false);

    if (total > 100) {
      fireEvent.click(screen.getByRole('button', { name: 'Next' }));
      expect(status.textContent).toMatch(/^Rows 101–/);
      fireEvent.click(screen.getByRole('button', { name: 'First' }));
    }

    const first = within(table).getAllByRole('columnheader')[0]!;
    fireEvent.click(within(first).getByRole('button'));
    expect(first).toHaveAttribute('aria-sort', 'ascending');
    fireEvent.click(within(first).getByRole('button'));
    expect(first).toHaveAttribute('aria-sort', 'descending');

    fireEvent.change(screen.getByRole('searchbox', { name: 'Search rows' }), { target: { value: 'zz-no-such-value' } });
    expect(status.textContent).toBe(`Rows 0–0 of 0 matching (${total.toLocaleString('en-US')} in total)`);
  });
});
