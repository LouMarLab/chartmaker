/** Tooltip, "Show source", zoom and brush wiring of the shared interactive chart (B1, M1). */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, screen, waitFor, within } from '@testing-library/react';
import type { ChartSpec, DataTable, QueryResult, Scene } from '@chartmaker/contracts';
import { SceneView } from './SceneView';
import { InteractiveChart } from './InteractiveChart';
import { renderUi, resetApp } from '../test/helpers';
import { toDataTable } from '../explore/chartSpec';
import { useFilterStore } from '../filters/filterStore';
import { useChartPrefs } from '../state/chartPrefs';

const WEEKS = ['2026-W01', '2026-W02', '2026-W03', '2026-W04', '2026-W05', '2026-W06'];

/** A query result as the worker returns it: aggregated rows with a source-ref index (two cells per row). */
function result(): QueryResult {
  const offsets = [0];
  const ids: number[] = [];
  const refs = WEEKS.flatMap((_, i) => [
    { fileName: 'synthetic.xlsx', sheet: '610', cell: `G${10 + i}` },
    { fileName: 'synthetic.xlsx', sheet: '620', range: `H${10 + i}:H${11 + i}` },
  ]);
  WEEKS.forEach((_, i) => {
    ids.push(2 * i, 2 * i + 1);
    offsets.push(ids.length);
  });
  return {
    fields: [
      { name: 'isoWeek', type: 'week', role: 'dimension', label: 'ISO week' },
      { name: 'planned', type: 'number', role: 'measure', label: 'Planned' },
      { name: 'actual', type: 'number', role: 'measure', label: 'Actual' },
    ],
    columns: [WEEKS, Float64Array.from([10, 20, 30, 40, 50, 60]), Float64Array.from([12, 18, 33, 39, 52, 58])],
    rowCount: WEEKS.length,
    matchedRows: 12,
    sourceRefs: { refs, rowOffsets: offsets, refIds: ids },
  } as QueryResult;
}

const spec: ChartSpec = {
  specVersion: 1,
  id: 'ic',
  title: 'Weekly hours',
  type: 'line',
  encodings: { x: 'isoWeek', y: ['planned', 'actual'] },
  options: { line: { markers: true } },
  interaction: { tooltip: { shared: true, fields: ['planned'] }, keyboard: true },
};

function host(): HTMLElement {
  const el = screen.getByTestId('engine-chart').querySelector<HTMLElement>('[aria-roledescription="interactive chart"]');
  if (!el) throw new Error('chart not mounted');
  return el;
}

describe('InteractiveChart', () => {
  let data: DataTable;
  beforeEach(() => {
    resetApp();
    useChartPrefs.setState({ brushAction: 'filter', wheelZoom: 'focus-or-modifier', distinctPatterns: false });
    data = toDataTable(result());
  });

  it('keeps every source cell of a result row through the DataTable conversion', () => {
    const r = data.sourceRefs?.[2];
    expect(r).toMatchObject({ file: 'synthetic.xlsx', sheet: '610', cell: 'G12' });
    expect(r?.refs?.map((c) => `${c.sheet}!${c.cell}`)).toEqual(['610!G12', '620!H12:H13']);
  });

  it('shows a keyboard-reachable tooltip with configured fields and opens Show source (B1)', async () => {
    renderUi(<SceneView spec={spec} data={data} height={300} instanceId="ic" />);
    await waitFor(() => host());
    const chart = host();
    chart.focus();
    fireEvent.keyDown(chart, { key: 'ArrowRight' });
    const tip = await screen.findByRole('tooltip');
    expect(tip).toHaveTextContent('Planned');
    expect(tip).toHaveTextContent('Actual');
    expect(chart.getAttribute('aria-describedby')).toBe(tip.id);
    // Arrow right again: the tooltip follows the focused mark.
    fireEvent.keyDown(chart, { key: 'ArrowRight' });
    await waitFor(() => expect(screen.getByRole('tooltip')).toHaveTextContent('W02'));
    fireEvent.click(within(screen.getByRole('tooltip')).getByRole('button', { name: 'Show source' }));
    const dialog = await screen.findByRole('dialog', { name: 'Source cells' });
    expect(dialog).toHaveTextContent('synthetic.xlsx');
    expect(within(dialog).getByText('610!G11')).toBeInTheDocument();
    expect(within(dialog).getByText('620!H11:H12')).toBeInTheDocument();
    fireEvent.keyDown(dialog, { key: 'Escape' });
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    // The S shortcut opens the same list from the chart.
    fireEvent.keyDown(host(), { key: 's' });
    expect(await screen.findByRole('dialog', { name: 'Source cells' })).toBeInTheDocument();
  });

  it("the app setting \"don't rely on colour alone\" gives the second series a dash; the chart's own setting wins (IA-15)", async () => {
    const dashOf = (s: Scene | undefined): number[] | undefined => {
      const walk = (n: Scene['root'] | Scene['root']['children'][number]): Scene['root']['children'][number] | undefined =>
        n.id.endsWith('series-actual-line') ? n : n.kind === 'group' ? n.children.map(walk).find(Boolean) : undefined;
      const line = s ? walk(s.root) : undefined;
      return line && line.kind === 'path' ? line.stroke?.dash : undefined;
    };
    const scenes: Scene[] = [];
    useChartPrefs.getState().setDistinctPatterns(true);
    const { unmount } = renderUi(<SceneView spec={spec} data={data} height={300} instanceId="ip" onScene={(s) => s && scenes.push(s)} />);
    await waitFor(() => expect(dashOf(scenes.at(-1))).toBeDefined());
    unmount();
    scenes.length = 0;
    renderUi(<SceneView spec={{ ...spec, accessibility: { distinctPatterns: false } }} data={data} height={300} instanceId="ip2" onScene={(s) => s && scenes.push(s)} />);
    await waitFor(() => expect(scenes.length).toBeGreaterThan(0));
    expect(dashOf(scenes.at(-1))).toBeUndefined();
    useChartPrefs.getState().setDistinctPatterns(false);
    expect(JSON.parse(localStorage.getItem('chartmaker.chartPrefs') ?? '{}')).toMatchObject({ distinctPatterns: false });
  });

  it('zoom buttons recompile the chart with a narrower window and reset restores it (M1)', async () => {
    const scenes: Scene[] = [];
    renderUi(<SceneView spec={spec} data={data} height={300} instanceId="iz" onScene={(s) => s && scenes.push(s)} />);
    await waitFor(() => host());
    const step = (s: Scene | undefined): number => s?.meta.scales.find((x) => x.axis === 'x')?.step ?? 0;
    const before = step(scenes.at(-1));
    const reset = screen.getByRole('button', { name: 'Reset zoom' });
    expect(reset).toBeDisabled();
    fireEvent.click(screen.getByRole('button', { name: 'Zoom in' }));
    await waitFor(() => expect(step(scenes.at(-1))).toBeGreaterThan(before * 1.2));
    expect(screen.getByRole('button', { name: 'Reset zoom' })).toBeEnabled();
    fireEvent.click(screen.getByRole('button', { name: 'Reset zoom' }));
    await waitFor(() => expect(step(scenes.at(-1))).toBeCloseTo(before, 3));
  });

  it('the wheel does not block page scrolling unless the chart has focus or Ctrl is held (M1)', async () => {
    renderUi(<SceneView spec={spec} data={data} height={300} instanceId="iw" />);
    await waitFor(() => host());
    const ev = new WheelEvent('wheel', { deltaY: -200, clientX: 300, clientY: 120, bubbles: true, cancelable: true });
    host().dispatchEvent(ev);
    expect(ev.defaultPrevented).toBe(false);
  });

  it('a brush across week categories sets the global week range (M1)', async () => {
    const view = vi.fn();
    renderUi(<SceneView spec={spec} data={data} height={300} instanceId="ib" onScene={view} />);
    await waitFor(() => host());
    const scene = view.mock.calls.at(-1)?.[0] as Scene;
    const p = scene.meta.plotArea;
    const xs = scene.meta.scales.find((s) => s.axis === 'x');
    const stepPx = xs?.step ?? 1;
    const chart = host();
    act(() => {
      chart.dispatchEvent(new MouseEvent('pointerdown', { clientX: p.x + stepPx * 1.2, clientY: p.y + 20, bubbles: true, shiftKey: true }));
      chart.dispatchEvent(new MouseEvent('pointerup', { clientX: p.x + stepPx * 3.8, clientY: p.y + 20, bubbles: true }));
    });
    await waitFor(() => expect(useFilterStore.getState().state.global.clauses.find((c) => c.kind === 'weekRange')).toMatchObject({ preset: 'custom', from: '2026-W02', to: '2026-W04' }));
  });

  it('renders the engine data-table view under the chart, hidden until "View as table" (R-7.6.9)', async () => {
    const view = vi.fn();
    renderUi(<SceneView spec={spec} data={data} height={300} instanceId="it" onScene={view} />);
    await waitFor(() => host());
    const scene = view.mock.calls.at(-1)?.[0] as Scene;
    const tv = await screen.findByTestId('chart-table-view');
    // Visually hidden but in the accessibility tree: summary + table with the engine's caption, columns and rows.
    expect(tv).toHaveClass('sr-only');
    expect(tv).toHaveTextContent(scene.meta.description.summary);
    const table = within(tv).getByRole('table', { name: scene.meta.description.table.caption });
    expect(within(table).getAllByRole('columnheader').map((c) => c.textContent)).toEqual(scene.meta.description.table.columns);
    expect(within(table).getAllByRole('row')).toHaveLength(WEEKS.length + 1);
    expect(within(table).getByRole('rowheader', { name: scene.meta.description.table.rows[0]![0] })).toBeInTheDocument();
    const toggle = screen.getByRole('button', { name: 'View as table' });
    expect(toggle).toHaveAttribute('aria-expanded', 'false');
    expect(toggle).toHaveAttribute('aria-controls', tv.id);
    fireEvent.click(toggle);
    expect(toggle).toHaveAttribute('aria-expanded', 'true');
    expect(tv).not.toHaveClass('sr-only');
    expect(tv).toHaveClass('chart-table-view');
    fireEvent.click(toggle);
    expect(tv).toHaveClass('sr-only');
  });

  it('can leave the data-table view out (dataTable={false})', async () => {
    renderUi(<InteractiveChart spec={spec} data={data} height={300} instanceId="in" theme="light" dataTable={false} />);
    await waitFor(() => host());
    expect(screen.queryByTestId('chart-table-view')).toBeNull();
    expect(screen.queryByRole('button', { name: 'View as table' })).toBeNull();
  });
});
