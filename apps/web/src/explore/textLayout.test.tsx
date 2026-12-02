/**
 * Stream H1 in the app: title tokens from the dataset and filters (EL-03), automatic titles keep working (CM-13),
 * axis formats linked to source (EL-40) and the Explore drag / resize handles (EL-05, EL-106, FO-75).
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { compileChart } from '@chartmaker/chart-engine';
import type { ChartSpec, DimTeam, FilterClause, QueryResult } from '@chartmaker/contracts';
import { titleTokens } from './titleTokens';
import { axisSourceFormats, fieldFormatHint, hasLinkedAxis, toChartSpec, toDataTable } from './chartSpec';
import { deriveTitle, emptySpec, withAutoTitle, type BuilderSpec } from './model';
import { LayoutHandles, layoutForBox, layoutPath, layoutTarget, targetBox } from './LayoutHandles';

afterEach(cleanup);

const teams: DimTeam[] = ['610', '612', '640', '711'].map((code) => ({ code, isDepartmentCode: false }) as DimTeam);
const values = (field: string, vals: string[], mode: 'include' | 'exclude' = 'include'): FilterClause => ({ id: field, kind: 'values', field, mode, values: vals });

describe('title tokens from the app (EL-03)', () => {
  it('fills dataset, data date, team, hull and filter values; unfiltered fields read "All"', () => {
    const t = titleTokens({ dataset: { name: 'Query2', dataDate: '2026-11-15' }, filters: [values('team', ['610']), values('hull', ['S040', 'S050'])], teams });
    expect(t).toMatchObject({ dataset: 'Query2', dataDate: '2026-11-15', team: 'Team 610', hull: 'Hulls S040, S050', 'filter:team': '610', 'filter:hull': 'S040, S050', 'filter:*': 'All' });
    const none = titleTokens({ filters: [], teams });
    expect(none).toMatchObject({ dataset: '–', dataDate: '–', team: 'All teams', hull: 'All hulls' });
    expect(titleTokens({ filters: [values('hull', ['S040'], 'exclude')] }).hull).toBe('Hulls except S040');
  });

  it('the engine resolves them in the chart title', () => {
    const spec: ChartSpec = { specVersion: 1, id: 't', type: 'column', title: '{measure} – {team}, {filter:hull}, {filter:wbs} ({dataDate})', encodings: { x: 'team', y: 'hours' } };
    const data = { fields: [{ name: 'team', type: 'string' as const }, { name: 'hours', type: 'number' as const, label: 'Remaining hours' }], columns: { team: ['610'], hours: [5] } };
    const r = compileChart(spec, data, { width: 400, height: 260, textTokens: titleTokens({ dataset: { name: 'Q', dataDate: '2026-11-15' }, filters: [values('team', ['610']), values('hull', ['S040'])], teams }) });
    expect(r.scene.meta.title).toBe('Remaining hours – Team 610, S040, All (2026-11-15)');
  });

  it('automatic titles still follow the wells until a title is typed (CM-13)', () => {
    const a: BuilderSpec = { ...emptySpec(), wells: { ...emptySpec().wells, x: ['team'], y: ['remaining'] } };
    const b = withAutoTitle(a, { ...a, wells: { ...a.wells, y: ['planned'] } });
    expect(b.title).toBe(deriveTitle(b));
    const typed = { ...b, title: '{measure} by team', titleAuto: false };
    expect(withAutoTitle(typed, { ...typed, wells: { ...typed.wells, y: ['actual'] } }).title).toBe('{measure} by team');
    expect(toChartSpec(typed).title).toBe('{measure} by team');
  });
});

describe('axis format linked to source (EL-40)', () => {
  const qr: QueryResult = {
    fields: [
      { name: 'team', type: 'string', role: 'dimension' },
      { name: 'remaining', type: 'number', role: 'measure', unit: 'hours' },
      { name: 'ratio', type: 'number', role: 'measure', unit: 'fraction' },
    ],
    columns: [['610'], Float64Array.from([1234.5]), Float64Array.from([0.25])],
    rowCount: 1,
    matchedRows: 1,
  };
  it('adds format hints only for charts with a linked axis', () => {
    expect(toDataTable(qr).fields.every((f) => f.format === undefined)).toBe(true);
    const linked = toDataTable(qr, { formatHints: true });
    expect(linked.fields.map((f) => f.format)).toEqual([undefined, '#,##0', '#,##0.#%']);
    expect(fieldFormatHint({ type: 'number', role: 'dimension' })).toBeUndefined();
  });

  it('knows each axis source format and whether a chart is linked', () => {
    const spec: ChartSpec = { specVersion: 1, id: 'x', type: 'column', encodings: { x: 'team', y: ['remaining', 'ratio'] }, series: [{ key: 'ratio', yAxis: 'secondary' }] };
    const fields = qr.fields.map((f) => ({ name: f.name, type: f.type, role: f.role, ...(f.unit ? { unit: f.unit } : {}) }));
    expect(axisSourceFormats(spec, fields)).toEqual({ y: '#,##0', y2: '#,##0.#%' });
    expect(hasLinkedAxis(spec)).toBe(false);
    expect(hasLinkedAxis({ ...spec, axes: { y2: { numberFormatLinked: true } } })).toBe(true);
  });
});

describe('Explore layout handles (EL-05, EL-106, FO-75)', () => {
  const spec: ChartSpec = { specVersion: 1, id: 'explore', type: 'column', title: 'Hours by team', encodings: { x: 'team', y: 'hours' }, axes: { y: { title: 'Hours' } }, legend: { visible: true } };
  const data = { fields: [{ name: 'team', type: 'string' as const }, { name: 'hours', type: 'number' as const }], columns: { team: ['610', '620'], hours: [5, 8] } };
  const scene = compileChart(spec, data, { width: 500, height: 300 }).scene;

  it('maps selections to targets, paths and boxes', () => {
    expect(layoutTarget({ element: 'series', seriesKey: 'a' })).toBeUndefined();
    expect(layoutPath({ kind: 'plotArea' })).toEqual(['style', 'plotAreaLayout']);
    expect(layoutPath({ kind: 'axisTitle', axis: 'y' })).toEqual(['axes', 'y', 'title', 'layout']);
    expect(layoutPath({ kind: 'title' })).toEqual(['title', 'layout']);
    const title = targetBox(scene, { kind: 'title' });
    expect(title?.y).toBeLessThan(40);
    expect(title?.width).toBeGreaterThan(50);
    expect(targetBox(scene, { kind: 'plotArea' })).toEqual(scene.meta.plotArea);
    const yTitle = targetBox(scene, { kind: 'axisTitle', axis: 'y' });
    expect(yTitle && yTitle.height > yTitle.width).toBe(true);
  });

  it('turns a box into a manual layout (position always, size when resized, lock aspect kept)', () => {
    const size = { width: 500, height: 300 };
    expect(layoutForBox({ kind: 'title' }, { x: 50, y: 30, width: 100, height: 20 }, size, undefined, false)).toEqual({ x: 0.1, y: 0.1 });
    expect(layoutForBox({ kind: 'legend' }, { x: 50, y: 30, width: 100, height: 60 }, size, undefined, true)).toEqual({ x: 0.1, y: 0.1, w: 0.2, h: 0.2 });
    expect(layoutForBox({ kind: 'plotArea' }, { x: 0, y: 0, width: 250, height: 150 }, size, undefined, false)).toEqual({ x: 0, y: 0, w: 0.5, h: 0.5 });
    expect(layoutForBox({ kind: 'title' }, { x: 0, y: 0, width: 250, height: 90 }, size, { w: 0.2, h: 0.1, lockAspect: true }, true)).toEqual({ x: 0, y: 0, w: 0.5, h: 0.25, lockAspect: true });
    expect(layoutForBox({ kind: 'axisTitle', axis: 'y' }, { x: 5, y: 30, width: 20, height: 60 }, size, undefined, true)).toEqual({ x: 0.01, y: 0.1 });
  });

  it('drags and nudges the selected element and commits one undoable layout edit', () => {
    const commit = vi.fn();
    render(<LayoutHandles scene={scene} spec={spec} selection={{ element: 'legend' }} onCommit={commit} />);
    const frame = screen.getByTestId('layout-handles');
    const left = parseFloat(frame.style.left);
    fireEvent.pointerDown(frame, { clientX: 100, clientY: 100, pointerId: 1 });
    fireEvent.pointerMove(frame, { clientX: 140, clientY: 90, pointerId: 1 });
    expect(parseFloat(frame.style.left)).toBeCloseTo(left + 40, 5);
    fireEvent.pointerUp(frame, { clientX: 140, clientY: 90, pointerId: 1 });
    expect(commit).toHaveBeenCalledTimes(1);
    const [path, layout, description] = commit.mock.calls[0] as [string[], { x: number; y: number }, string];
    expect(path).toEqual(['legend', 'layout']);
    expect(description).toBe('Move legend');
    expect(layout.x).toBeCloseTo((left + 2 + 40) / 500, 3);
    fireEvent.keyDown(frame, { key: 'ArrowRight' });
    expect(commit.mock.calls[1]?.[2]).toBe('Move legend');
    fireEvent.keyDown(frame, { key: 'ArrowDown', shiftKey: true });
    expect(commit.mock.calls[2]?.[2]).toBe('Resize legend');
    const resize = screen.getByTestId('layout-resize');
    fireEvent.pointerDown(resize, { clientX: 0, clientY: 0, pointerId: 2 });
    fireEvent.pointerMove(resize, { clientX: 30, clientY: 10, pointerId: 2 });
    fireEvent.pointerUp(resize, { clientX: 30, clientY: 10, pointerId: 2 });
    expect(commit.mock.calls[3]?.[2]).toBe('Resize legend');
    expect((commit.mock.calls[3]?.[1] as { w: number }).w).toBeGreaterThan(0);
  });

  it('draws nothing for elements without handles', () => {
    const { container } = render(<LayoutHandles scene={scene} spec={spec} selection={{ element: 'series', seriesKey: 'hours' }} onCommit={() => {}} />);
    expect(container.innerHTML).toBe('');
  });
});
