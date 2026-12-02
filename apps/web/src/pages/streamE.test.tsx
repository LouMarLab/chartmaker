/**
 * Leftovers of the 2026-12-02 QA, stream E (Explore and Home): department-level codes included by default (product
 * owner decision), chart-type gating, scope captions, table sort / export, chart styles and share links.
 */
import { beforeEach, describe, expect, it } from 'vitest';
import { act, fireEvent, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import ExplorePage from './ExplorePage';
import { loadDemo, renderUi, resetApp } from '../test/helpers';
import { useBuilder } from '../explore/builderStore';
import { emptySpec } from '../explore/model';
import { fromChartSpec, toChartSpec } from '../explore/chartSpec';
import { presetSpec } from '../integration/charts';
import { ChartTile } from '../components/ChartTile';
import { tableRegistry } from '../exports/tableRegistry';
import { withTable } from '../exports/ChartExportMenu';
import { useSession } from '../state/sessionStore';
import { SpecTable } from '../components/SpecChart';
import type { ChartSpec, DataTable } from '@chartmaker/contracts';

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

describe('table visual: in-visual sort and Export table (BX-55)', () => {
  beforeEach(async () => {
    resetApp();
    useBuilder.getState().load(emptySpec());
    await loadDemo(['p6-queries.xlsx']);
    await activateQuery2();
  });

  /** First-column texts of the engine table, top to bottom. */
  const firstColumn = (): string[] =>
    [...screen.getByTestId('engine-chart').querySelectorAll('text[id*="-table-r"][id$="-cell-0-text"]')].map((t) => t.textContent ?? '');

  it('Explore: a header click sorts ascending, then descending, then data order; the sort is part of the chart', async () => {
    renderUi(<ExplorePage />);
    await waitFor(() => expect(useBuilder.getState().spec.presetId).toBe('p6.float.histogram'));
    act(() => useBuilder.getState().load(presetSpec('p6.table')));
    await waitFor(() => expect(screen.getByTestId('engine-chart').querySelector('[role="columnheader"]')).not.toBeNull());
    const header = (): Element => screen.getByTestId('engine-chart').querySelectorAll('[role="columnheader"]')[1]!;
    expect(header()).not.toHaveAttribute('aria-sort');
    fireEvent.click(header());
    expect(useBuilder.getState().spec.tableSort).toEqual({ field: 'remaining', direction: 'asc' });
    await waitFor(() => expect(header()).toHaveAttribute('aria-sort', 'ascending'));
    expect(toChartSpec(useBuilder.getState().spec).options?.table?.sort).toEqual({ field: 'remaining', direction: 'asc' });
    expect(fromChartSpec(toChartSpec(useBuilder.getState().spec))?.tableSort).toEqual({ field: 'remaining', direction: 'asc' });
    fireEvent.click(header());
    await waitFor(() => expect(header()).toHaveAttribute('aria-sort', 'descending'));
    // Rows as shown are registered for "Export table": largest remaining first.
    const rows = tableRegistry.get('explore')!;
    const values = rows.rows.map((r) => r[1]).filter((v): v is number => typeof v === 'number');
    expect(values).toEqual([...values].sort((a, b) => b - a));
    fireEvent.click(header());
    expect(useBuilder.getState().spec.tableSort).toBeUndefined();
    // Keyboard alternative: the Sort table select.
    fireEvent.change(await screen.findByRole('combobox', { name: 'Sort table' }), { target: { value: 'team:desc' } });
    expect(useBuilder.getState().spec.tableSort).toEqual({ field: 'team', direction: 'desc' });
    await waitFor(() => expect(firstColumn()[0]).not.toBe(''));
  });

  it('a dashboard tile keeps its own sort and exports the table as shown to CSV', async () => {
    const body = { spec: { ...toChartSpec(presetSpec('p6.table'), 'tile'), id: 'tile' }, requiredFields: ['team'] };
    renderUi(<ChartTile chart={body} filters={[]} instanceId="tile" />);
    const select = await screen.findByRole('combobox', { name: 'Sort table' });
    fireEvent.change(select, { target: { value: 'team:asc' } });
    await waitFor(() => expect(screen.getByTestId('engine-chart').querySelector('[aria-sort="ascending"]')).not.toBeNull());
    const shown = firstColumn();
    const natural = [...shown].sort((a, b) => a.localeCompare(b, 'en', { numeric: true }));
    expect(shown).toEqual(natural);
    const blobs: Blob[] = [];
    const url = URL as unknown as { createObjectURL?: (b: Blob) => string; revokeObjectURL?: (u: string) => void };
    const saved = { create: url.createObjectURL, revoke: url.revokeObjectURL };
    url.createObjectURL = (b: Blob) => {
      blobs.push(b);
      return 'blob:test';
    };
    url.revokeObjectURL = () => undefined;
    try {
      withTable('tile', 'csv', 'Remaining by team')();
      await waitFor(() => expect(blobs).toHaveLength(1));
      const text = await blobs[0]!.text();
      const lines = text.replace(/^﻿/, '').trim().split('\r\n');
      expect(lines[0]).toBe('Team,Remaining hours (sum),Budget hours (sum)');
      expect(lines.slice(1).map((l) => l.split(',')[0])).toEqual(tableRegistry.get('tile')!.rows.map((r) => String(r[0] ?? '')));
      expect(lines.slice(1, 1 + shown.length).map((l) => l.split(',')[0])).toEqual(shown);
    } finally {
      url.createObjectURL = saved.create;
      url.revokeObjectURL = saved.revoke;
    }
  });

  it('template tables (HTML) sort by header buttons with aria-sort and register the rows as shown', async () => {
    const data: DataTable = {
      fields: [
        { name: 'team', type: 'string', label: 'Team' },
        { name: 'h', type: 'number', label: 'Hours' },
      ],
      columns: { team: ['612', '6100', '607'], h: [3, 1, 2] },
    };
    const spec: ChartSpec = { specVersion: 1, id: 'tt', type: 'table', encodings: {} };
    renderUi(<SpecTable spec={spec} data={data} instanceId="tt" />);
    const teamCells = (): string[] => screen.getAllByRole('rowheader').map((c) => c.textContent ?? '');
    expect(teamCells()).toEqual(['612', '6100', '607']);
    fireEvent.click(screen.getByRole('button', { name: 'Team' }));
    expect(screen.getByRole('columnheader', { name: /Team/ })).toHaveAttribute('aria-sort', 'ascending');
    expect(teamCells()).toEqual(['607', '612', '6100']);
    fireEvent.click(screen.getByRole('button', { name: /Team/ }));
    expect(teamCells()).toEqual(['6100', '612', '607']);
    expect(tableRegistry.get('tt')!.rows.map((r) => r[0])).toEqual(['6100', '612', '607']);
    fireEvent.click(screen.getByRole('button', { name: /Team/ }));
    expect(screen.getByRole('columnheader', { name: /Team/ })).toHaveAttribute('aria-sort', 'none');
    expect(teamCells()).toEqual(['612', '6100', '607']);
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
