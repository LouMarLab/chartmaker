/**
 * Gantt in the app (BX-32): WBS summary rows collapse / expand per chart (click or Enter, "Collapse all" /
 * "Expand all"), and long activity lists are virtualised – only the rows in view are in the DOM while the scene handed
 * to exports keeps every row.
 */
import { beforeEach, describe, expect, it } from 'vitest';
import { act, fireEvent, screen, waitFor } from '@testing-library/react';
import type { ChartSpec, DataTable, Scene } from '@chartmaker/contracts';
import { leafCount } from '@chartmaker/chart-engine';
import { GANTT_ROW, GANTT_VIRTUAL_MIN, InteractiveChart } from './InteractiveChart';
import { renderUi, resetApp } from '../test/helpers';
import { useGanttCollapse } from '../state/ganttCollapse';

function activities(n: number, perGroup = 4): DataTable {
  const day = (k: number): string => new Date(Date.UTC(2026, 0, 5) + k * 86_400_000).toISOString().slice(0, 10);
  const wbs: string[] = [];
  const activity: string[] = [];
  const start: string[] = [];
  const finish: string[] = [];
  for (let i = 0; i < n; i++) {
    wbs.push(`WBS ${String(Math.floor(i / perGroup)).padStart(3, '0')}`);
    activity.push(`Activity ${String(i).padStart(4, '0')}`);
    start.push(day(i % 60));
    finish.push(day((i % 60) + 4));
  }
  return {
    fields: [
      { name: 'wbs', type: 'string', semantic: 'wbs', label: 'WBS' },
      { name: 'activity', type: 'string', semantic: 'activity', label: 'Activity' },
      { name: 'start', type: 'date', semantic: 'start', label: 'Start' },
      { name: 'finish', type: 'date', semantic: 'finish', label: 'Finish' },
    ],
    columns: { wbs, activity, start, finish },
  };
}

const spec: ChartSpec = { specVersion: 1, id: 'gantt-test', type: 'gantt', title: 'Activities', encodings: { x: 'activity', start: 'start', end: 'finish' }, options: { gantt: { group: 'wbs' } } };

const summaryRects = (): Element[] => [...document.querySelectorAll('[data-testid="engine-chart"] [aria-label^="Group "]')];

describe('Gantt collapse and virtualisation (BX-32)', () => {
  beforeEach(() => {
    resetApp();
    useGanttCollapse.setState({ byChart: {} });
  });

  it('Enter on a summary row collapses its group for this chart only; Expand all restores it', async () => {
    renderUi(<InteractiveChart spec={spec} data={activities(12)} height={360} instanceId="g1" theme="light" />);
    await waitFor(() => expect(summaryRects()).toHaveLength(3));
    expect(document.querySelector('[data-testid="gantt-scroll"]')).toBeNull(); // 12 activities: not virtualised
    const chart = document.querySelector('[data-testid="engine-chart"] [tabindex="0"]') as HTMLElement;
    chart.focus();
    // The first focusable mark is the first group's summary row.
    fireEvent.keyDown(chart, { key: 'ArrowRight' });
    fireEvent.keyDown(chart, { key: 'Enter' });
    await waitFor(() => expect(useGanttCollapse.getState().byChart.g1).toEqual(['WBS 000']));
    expect(useGanttCollapse.getState().byChart.other).toBeUndefined();
    await waitFor(() => expect(summaryRects()[0]?.getAttribute('aria-label')).toMatch(/collapsed, 4 activities hidden/));
    fireEvent.click(screen.getByRole('button', { name: 'Collapse all' }));
    expect(useGanttCollapse.getState().byChart.g1).toEqual(['WBS 000', 'WBS 001', 'WBS 002']);
    fireEvent.click(screen.getByRole('button', { name: 'Expand all' }));
    expect(useGanttCollapse.getState().byChart.g1).toEqual([]);
  });

  it('a saved collapsedGroups opens collapsed', async () => {
    renderUi(<InteractiveChart spec={{ ...spec, options: { gantt: { group: 'wbs', collapsedGroups: ['WBS 001'] } } }} data={activities(12)} height={360} instanceId="g2" theme="light" />);
    await waitFor(() => expect(summaryRects()[1]?.getAttribute('aria-label')).toMatch(/collapsed, 4 activities hidden/));
  });

  it(`more than ${GANTT_VIRTUAL_MIN} activities: a scrolling frame with only the rows in view in the DOM; the exported scene has all`, async () => {
    let full: Scene | null = null;
    const n = 1200;
    renderUi(<InteractiveChart spec={spec} data={activities(n, 25)} height={400} instanceId="g3" theme="light" onScene={(s) => (full = s)} />);
    const frame = await screen.findByTestId('gantt-scroll');
    expect(frame).toHaveAttribute('role', 'region');
    expect((document.querySelector('[data-virtual="true"]') as HTMLElement).style.minHeight).toBe(`${(n + n / 25) * GANTT_ROW + 120}px`);
    await waitFor(() => expect(full).not.toBeNull());
    const all = leafCount(full!);
    const inDom = document.querySelectorAll('[data-testid="engine-chart"] svg rect, [data-testid="engine-chart"] svg text, [data-testid="engine-chart"] svg path, [data-testid="engine-chart"] svg line').length;
    expect(inDom).toBeLessThan(all / 5);
    // Every activity is in the scene that exports read.
    const bars = (s: Scene): number => {
      let k = 0;
      const stack = [s.root] as Scene['root']['children'];
      while (stack.length) {
        const m = stack.pop()!;
        if (m.kind === 'group') stack.push(...m.children);
        else if (m.kind === 'rect' && m.role === 'series-mark') k++;
      }
      return k;
    };
    expect(bars(full!)).toBe(n + n / 25);
    // Scrolling brings other rows on screen.
    const first = document.querySelector('[data-testid="engine-chart"] [aria-label^="Activity 0000"]');
    expect(first).not.toBeNull();
    await act(async () => {
      Object.defineProperty(frame, 'clientHeight', { configurable: true, value: 400 });
      frame.scrollTop = 600 * GANTT_ROW;
      fireEvent.scroll(frame);
      await new Promise((r) => setTimeout(r, 50));
    });
    await waitFor(() => expect(document.querySelector('[data-testid="engine-chart"] [aria-label^="Activity 0000"]')).toBeNull());
    expect(document.querySelector('[data-testid="engine-chart"] [aria-label^="Activity 05"]')).not.toBeNull();
  });
});
