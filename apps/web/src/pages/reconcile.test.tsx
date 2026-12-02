/**
 * Reconcile datasets page (QA 2026-12-02 improvement idea 4, stream F) on the synthetic fixtures: the empty state,
 * the summary computed in the (in-process) worker, the breakdown, the filters / sort / paging of the diff table and
 * the CSV export of what the filters show.
 */
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import ReconcilePage from './ReconcilePage';
import { loadDemo, renderUi, resetApp } from '../test/helpers';
import { useSession } from '../state/sessionStore';
import { getEngine } from '../integration/engineClient';
import { NO_FILTERS, useReconcileUi } from '../reconcile/store';
import { breakdownTable, comparableTables, defaultPair, diffExportRows, diffRowOrder, filterDiffRows, numericFields, summaryTable } from '../reconcile/model';
import { fmtInt } from '../lib/format';

const EXP = JSON.parse(readFileSync(resolve(dirname(fileURLToPath(import.meta.url)), '../../../../fixtures/data-engine/p6-queries-changed.expected.json'), 'utf8')) as {
  onlyInA: number;
  onlyInB: number;
  common: number;
  changedKeys: number;
  differing: Record<string, number>;
  removed: { id: number; team: string; project: string; remaining: number };
  remainingA: number;
  remainingB: number;
};

function resetUi(): void {
  useReconcileUi.setState({ table: null, a: null, b: null, tolerance: 0.01, filters: NO_FILTERS, sort: null, page: 0 });
}

const num = (el: HTMLElement): number => Number((el.textContent ?? '').replace(/[^\d−-]/g, '').replace('−', '-'));

describe('Reconcile datasets page', () => {
  beforeEach(() => {
    resetApp();
    resetUi();
  });
  afterEach(() => vi.restoreAllMocks());

  it('shows a clear empty state with no data and with only one upload per table', async () => {
    renderUi(<ReconcilePage />);
    expect(screen.getByRole('heading', { level: 1, name: 'Reconcile datasets' })).toBeInTheDocument();
    expect(screen.getByTestId('rc-empty')).toHaveTextContent(/No data is loaded/);
    await loadDemo(['p6-queries.xlsx']);
    await waitFor(() => expect(screen.getByTestId('rc-empty')).toHaveTextContent(/2 datasets loaded, but no table is in two of them/));
    expect(screen.getByText(/P6 assignments: 1 upload/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Go to Home to upload' })).toBeInTheDocument();
  });

  it('compares two Queries exports in the worker: summary, breakdown, filters, sort, export', async () => {
    await loadDemo(['p6-queries.xlsx']);
    await loadDemo(['p6-queries-changed.xlsx']);
    const tables = comparableTables(useSession.getState().datasets);
    const asg = tables.find((t) => t.table === 'fact_assignment')!;
    expect(asg.comparable).toBe(true);
    expect(tables.find((t) => t.table === 'fact_weekly')!.comparable).toBe(false);
    const [aId, bId] = defaultPair(asg)!;
    const view = (await getEngine().reconcileDatasets(aId, bId, 'fact_assignment', 0.01))!;
    const s = view.result.summary;
    const total = s.onlyInA + s.onlyInB + s.changedKeys;
    // The fixture's own expected differences (fixtures/data-engine/gen/changed-queries.ts): A = original, B = changed.
    expect(useSession.getState().datasets.find((d) => d.id === aId)!.fileName).toBe('p6-queries.xlsx');
    expect(s).toMatchObject({ onlyInA: EXP.onlyInA, onlyInB: EXP.onlyInB, common: EXP.common, changedKeys: EXP.changedKeys, differing: EXP.differing });
    expect(s.totals['Remaining Hrs']).toEqual({ a: EXP.remainingA, b: EXP.remainingB });

    renderUi(<ReconcilePage />);
    const summary = await screen.findByTestId('rc-summary');
    expect(within(summary).getByTestId('rc-only-a')).toHaveTextContent(fmtInt(s.onlyInA));
    expect(within(summary).getByTestId('rc-only-b')).toHaveTextContent(fmtInt(s.onlyInB));
    expect(within(summary).getByTestId('rc-changed')).toHaveTextContent(`${fmtInt(s.changedKeys)} of ${fmtInt(s.common)}`);
    const rem = s.totals['Remaining Hrs']!;
    expect(num(within(summary).getByTestId('rc-delta-Remaining Hrs'))).toBe(Math.round(rem.b - rem.a));
    expect(screen.getByTestId('rc-key')).toHaveTextContent(/taskrsrc_id/);
    expect(screen.getByTestId('rc-not-comparable')).toHaveTextContent(/Planned vs Actual weekly hours \(not loaded\)/);

    // Breakdown by team: every differing row in one group.
    const teamTable = screen.getByTestId('breakdown-team');
    expect(within(teamTable).getAllByRole('row')).toHaveLength(view.breakdown.byTeam.length + 1);

    // Paged diff table with every difference.
    expect(screen.getByTestId('rc-status')).toHaveTextContent(`of ${fmtInt(total)} differences`);
    // Filter: only in B.
    fireEvent.change(screen.getByRole('combobox', { name: 'Change' }), { target: { value: 'only in B' } });
    expect(screen.getByTestId('rc-status')).toHaveTextContent(`of ${fmtInt(s.onlyInB)} differences matching the filters`);
    // Field filter from the summary table.
    const remainingDiffers = s.differing['Remaining Hrs']!;
    fireEvent.click(within(summary).getByRole('button', { name: 'Remaining Hrs' }));
    expect((screen.getByRole('combobox', { name: 'Field that differs' }) as HTMLSelectElement).value).toBe('Remaining Hrs');
    expect(screen.getByTestId('rc-status')).toHaveTextContent(remainingDiffers ? `of ${fmtInt(remainingDiffers)} differences` : /0 of 0/);
    // Team filter from the breakdown.
    const firstTeam = view.breakdown.byTeam[0]!;
    fireEvent.click(within(teamTable).getByRole('button', { name: firstTeam.key }));
    expect(screen.getByTestId('rc-status')).toHaveTextContent(`of ${fmtInt(firstTeam.onlyInA + firstTeam.onlyInB + firstTeam.changed)} differences`);
    fireEvent.click(screen.getByRole('button', { name: 'Clear filters' }));
    // Sort by the remaining delta, descending (second click).
    const header = screen.getByRole('button', { name: /^Δ Remaining Hrs/ });
    fireEvent.click(header);
    fireEvent.click(header);
    expect(header.closest('th')).toHaveAttribute('aria-sort', 'descending');

    // CSV export of what the table shows (all rows, not one page), written in the browser.
    const blobs: Blob[] = [];
    URL.createObjectURL = vi.fn((b: Blob) => (blobs.push(b), 'blob:test'));
    URL.revokeObjectURL = vi.fn();
    fireEvent.click(within(screen.getByRole('group', { name: 'Export differences' })).getByRole('button', { name: 'CSV' }));
    await waitFor(() => expect(blobs).toHaveLength(1));
    const csv = await blobs[0]!.text();
    const lines = csv.replace(/^﻿/, '').trim().split('\r\n');
    expect(lines[0]!.split(',').slice(0, 3)).toEqual(['taskrsrc_id', 'Team', 'Project']);
    expect(lines).toHaveLength(total + 1);

    // Swap A and B mirrors the counts.
    fireEvent.click(screen.getByRole('button', { name: 'Swap A and B' }));
    await waitFor(() => expect(within(screen.getByTestId('rc-summary')).getByTestId('rc-only-a')).toHaveTextContent(fmtInt(s.onlyInB)));
  });

  it('model: filters, order, export rows and summary sheets agree with the worker result', async () => {
    await loadDemo(['p6-queries.xlsx']);
    await loadDemo(['p6-queries-changed.xlsx']);
    const asg = comparableTables(useSession.getState().datasets).find((t) => t.table === 'fact_assignment')!;
    const [aId, bId] = defaultPair(asg)!;
    const { result: r, breakdown } = (await getEngine().reconcileDatasets(aId, bId, 'fact_assignment'))!;
    expect(filterDiffRows(r, { ...NO_FILTERS, change: 'only in A' })).toHaveLength(r.summary.onlyInA);
    expect(filterDiffRows(r, { ...NO_FILTERS, field: 'Status' })).toHaveLength(r.summary.differing['Status']!);
    const order = diffRowOrder(r, r.rows, '', { col: r.columns.findIndex((c) => c.name === 'remainingDelta'), dir: 'asc' });
    const deltas = order.map((i) => Number(r.rows[i]!.remainingDelta));
    expect(deltas).toEqual([...deltas].sort((x, y) => x - y));
    const ex = diffExportRows(r, r.rows);
    expect(ex.data.columns).toEqual(r.columns.map((c) => c.name));
    expect(ex.labels.remainingDelta).toBe('Δ Remaining Hrs (B − A)');
    expect(numericFields(r).map((f) => f.label)).toEqual(['Remaining Hrs', 'Budget Hrs', 'Actual Hrs']);
    const st = summaryTable(r);
    expect(st.rowCount).toBe(Object.keys(r.summary.differing).length);
    const bt = breakdownTable(r, breakdown.byTeam, 'team');
    expect(bt.rowCount).toBe(breakdown.byTeam.length);
    expect(bt.matchedRows).toBe(r.rows.length);
  });
});
