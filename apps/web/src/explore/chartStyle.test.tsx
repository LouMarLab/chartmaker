/**
 * Named chart styles (CU-35): save the formatting without data bindings, apply it to another chart (undoable),
 * stored as `style` definitions; a server outage fails visibly with Retry.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { IDBFactory } from 'fake-indexeddb';
import type { StyleDefinitionBody } from '@chartmaker/contracts';
import { looksLikeRowData } from '@chartmaker/contracts/validation';
import { applyChartStyle, formattingOf, styleBodyOf } from './chartStyle';
import { overridesFor, toChartSpec } from './chartSpec';
import { emptySpec, type BuilderSpec } from './model';
import { useBuilder } from './builderStore';
import { ChartStyleMenu } from './ChartStyleMenu';
import { presetSpec } from '../integration/charts';
import { useDefinitions } from '../definitions/definitionsStore';
import { Toaster } from '../shell/Toaster';
import { renderUi, resetApp } from '../test/helpers';

/** A bar chart with inspector formatting: a typed title, axis title, bounds, series colour and a per-point fill. */
function formatted(): BuilderSpec {
  const b = { ...presetSpec('p6.growth.hours'), style: { palette: 'okabeIto' } };
  const next = toChartSpec(b);
  next.title = { text: 'Overrun by team', style: { font: { size: 18, weight: 700 } } };
  next.legend = { position: 'bottom' };
  next.axes = { ...next.axes, y: { ...next.axes?.y, min: 0, max: 50000, title: { text: 'Hours', style: { font: { size: 12 } } }, gridlines: { major: { style: { color: '#cccccc' } } } } };
  next.series = [{ key: 'growthHrs', style: { fill: '#aa3377' }, points: [{ match: { x: '612' }, style: { fill: '#000000' } }] }];
  next.dataLabels = { visible: true };
  return { ...b, overrides: overridesFor(b, next)! };
}

describe('chart style body (CU-35)', () => {
  it('keeps the formatting and drops every data binding: text, bounds, fields, per-point overrides', () => {
    const body = styleBodyOf(formatted());
    expect(body.style).toEqual({ palette: 'okabeIto' });
    const f = body.formatting as Record<string, unknown>;
    expect(f.title).toEqual({ style: { font: { size: 18, weight: 700 } } });
    expect(f.legend).toEqual({ position: 'bottom' });
    expect((f.axes as { y: Record<string, unknown> }).y).toEqual({ title: { style: { font: { size: 12 } } }, gridlines: { major: { style: { color: '#cccccc' } } } });
    expect(f.series).toEqual([{ style: { fill: '#aa3377' } }]);
    expect(f.dataLabels).toEqual({ visible: true });
    const json = JSON.stringify(body);
    for (const bound of ['growthHrs', '612', 'Overrun by team', 'Hours', 'encodings', 'fact_assignment', '50000']) expect(json).not.toContain(bound);
    expect(looksLikeRowData(body)).toBe(false);
  });

  it('removes data sources and table columns from family options', () => {
    expect(formattingOf({ options: { dataSource: { table: 'fact_assignment' }, table: { columns: [{ field: 'team' }], sort: { field: 'team', direction: 'asc' }, zebra: false } } })).toEqual({ options: { table: { zebra: false } } });
    expect(formattingOf({ encodings: { x: 'team' }, transforms: [], filters: {}, annotations: [], interaction: {} })).toEqual({});
  });

  it('applies to another chart: style replaced, formatting laid over, series formats in order; title text kept', () => {
    const body = styleBodyOf(formatted());
    const target: BuilderSpec = { ...presetSpec('pva.shadedGap.weekly'), chartType: 'column', title: 'Weekly hours', titleAuto: false };
    const out = applyChartStyle(target, body);
    const spec = toChartSpec(out);
    expect(out.style).toEqual({ palette: 'okabeIto' });
    expect(spec.title).toEqual({ text: 'Weekly hours', style: { font: { size: 18, weight: 700 } } });
    expect(spec.legend?.position).toBe('bottom');
    expect(spec.series?.find((s) => s.key === 'planned')?.style?.fill).toBe('#aa3377');
    expect(spec.series?.some((s) => s.points?.length)).toBe(false);
    expect(spec.axes?.y?.max).toBeUndefined();
    expect(out.wells).toEqual(target.wells);
  });
});

/** A definitions server that stores styles until `down.value` is set. */
function server() {
  const down = { value: false };
  const stored: unknown[] = [];
  const fetchImpl = vi.fn(async (url: string, init: RequestInit = {}) => {
    if (down.value) throw new TypeError('Failed to fetch');
    const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
    if (url.endsWith('/me')) return json(200, { id: 'dev.user', displayName: 'Dev User', isTeamAdmin: false, roles: [] });
    if (url.includes('/definitions') && init.method === 'POST') {
      const env = JSON.parse(String(init.body)) as { type: string; name: string; body: unknown };
      const rec = { id: `s${stored.length + 1}`, type: env.type, name: env.name, tags: [], schemaVersion: 1, ownerId: 'dev.user', visibility: 'private', isTeamDefault: false, version: 1, createdAt: '2026-12-02T00:00:00Z', updatedAt: '2026-12-02T00:00:00Z', canEdit: true, body: env.body };
      stored.push(rec);
      return json(201, rec);
    }
    if (url.includes('/definitions')) return json(200, { items: stored, page: 1, pageSize: 200, total: stored.length });
    return json(404, {});
  });
  return { down, stored, fetchImpl };
}

describe('Chart style menu (CU-35)', () => {
  beforeEach(() => {
    resetApp();
    useBuilder.getState().load(formatted());
  });

  it('saves the current formatting as a named style and applies it to another chart (undoable)', async () => {
    const user = userEvent.setup();
    const s = server();
    await useDefinitions.getState().connect({ fetchImpl: s.fetchImpl, idbFactory: new IDBFactory() });
    renderUi(
      <>
        <ChartStyleMenu />
        <Toaster />
      </>,
    );
    await user.click(screen.getByRole('button', { name: 'Chart style' }));
    await user.click(await screen.findByRole('menuitem', { name: 'Save as chart style…' }));
    const dlg = await screen.findByRole('dialog', { name: 'Save as chart style' });
    await user.type(within(dlg).getByRole('textbox', { name: 'Name' }), 'Board pack');
    await user.click(within(dlg).getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(s.stored).toHaveLength(1));
    const saved = s.stored[0] as { type: string; body: StyleDefinitionBody };
    expect(saved.type).toBe('style');
    expect(JSON.stringify(saved.body)).not.toContain('growthHrs');

    useBuilder.getState().load({ ...emptySpec('fact_weekly'), chartType: 'line', wells: { ...emptySpec().wells, x: ['isoWeek'], y: ['planned'] } });
    await user.click(screen.getByRole('button', { name: 'Chart style' }));
    await user.click(await screen.findByRole('menuitem', { name: 'Board pack' }));
    const spec = toChartSpec(useBuilder.getState().spec);
    expect(spec.legend?.position).toBe('bottom');
    expect(spec.series?.find((x) => x.key === 'planned')?.style?.fill).toBe('#aa3377');
    expect(useBuilder.getState().undoLabel).toBe('Apply chart style “Board pack”');
    useBuilder.getState().undo();
    expect(toChartSpec(useBuilder.getState().spec).legend?.position).not.toBe('bottom');
  });

  it('a save while the server is down fails with an error toast and Retry; Retry saves once it is back', async () => {
    const s = server();
    await useDefinitions.getState().connect({ fetchImpl: s.fetchImpl, idbFactory: new IDBFactory() });
    renderUi(
      <>
        <ChartStyleMenu />
        <Toaster />
      </>,
    );
    s.down.value = true;
    fireEvent.pointerDown(screen.getByRole('button', { name: 'Chart style' }), { button: 0, ctrlKey: false });
    fireEvent.click(await screen.findByRole('menuitem', { name: 'Save as chart style…' }));
    const dlg = await screen.findByRole('dialog', { name: 'Save as chart style' });
    fireEvent.change(within(dlg).getByRole('textbox', { name: 'Name' }), { target: { value: 'Board pack' } });
    fireEvent.click(within(dlg).getByRole('button', { name: 'Save' }));
    const alert = await screen.findByText('Could not save the chart style – server unavailable');
    expect(screen.getByRole('dialog', { name: 'Save as chart style' })).toBeInTheDocument();
    s.down.value = false;
    fireEvent.click(within(alert.closest('.toast') as HTMLElement).getByRole('button', { name: 'Retry' }));
    await waitFor(() => expect(s.stored).toHaveLength(1));
  });
});
