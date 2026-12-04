/**
 * Share links with the chart configuration (QA improvement 8): round trip, damaged / old / newer links, no data in
 * the link, restore after upload, Copy link and the long-link warning.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, screen, waitFor } from '@testing-library/react';
import { SHARE_URL_WARN, ShareLinkError, builderSpecOf, canCompress, decodeSharedChart, encodeSharedChart, shareUrl, shareableFilters, sharedChartOf } from './shareLinkCodec';
import { compatibleDataset, linkFilters, neededFiles, useShareLink } from './ShareLink';
import { overridesFor, toChartSpec } from './chartSpec';
import { useBuilder } from './builderStore';
import { emptySpec, type BuilderSpec } from './model';
import { presetSpec } from '../integration/charts';
import { loadDemo, renderUi, resetApp } from '../test/helpers';
import ExplorePage from '../pages/ExplorePage';
import { Toaster } from '../shell/Toaster';
import { useRouter } from '../router/router';
import { useSession } from '../state/sessionStore';
import { useFilterStore } from '../filters/filterStore';
import { decodeFilterState, emptyFilterState } from '../filters/model';
import { getEngine } from '../integration/engineClient';
import type { FilterState } from '@chartmaker/contracts';

/** A chart with every kind of configuration: type, wells, aggregation, window, Top-N, gaps, sort, formatting. */
function richSpec(): BuilderSpec {
  const b: BuilderSpec = {
    ...presetSpec('p6.float.histogram'),
    chartType: 'bar',
    title: 'Remaining by team – link test',
    titleAuto: false,
    aggregation: 'sum',
    window: { kind: 'shareOfTotal' },
    topN: 10,
    hideEmpty: true,
    excludeDeptCodes: true,
    tooltipFields: ['budget'],
    style: { palette: 'okabeIto' },
  };
  const next = toChartSpec(b);
  next.legend = { position: 'bottom' };
  next.emptyCells = 'zero';
  return { ...b, overrides: overridesFor(b, next)! };
}

describe('share link encoding', () => {
  it('round-trips the full chart configuration, compressed (1z…) and plain (1j…)', async () => {
    expect(canCompress()).toBe(true);
    const b = richSpec();
    for (const compress of [true, false]) {
      const p = await encodeSharedChart(sharedChartOf(b, 'p6-assignments'), { compress });
      expect(p.slice(0, 2)).toBe(compress ? '1z' : '1j');
      expect(p).toMatch(/^1[zj][A-Za-z0-9_-]+$/);
      const c = await decodeSharedChart(p);
      expect(c.datasetKinds).toEqual(['p6-assignments']);
      // Everything a saved chart keeps (the preset id is not part of a chart's configuration).
      // `titleAuto: false` and an omitted flag both mean a typed title.
      const { presetId: _p, titleAuto: _t, ...expected } = b;
      expect(builderSpecOf(c)).toEqual(expected);
    }
  });

  it('compresses: the link is much shorter than the JSON', async () => {
    const c = sharedChartOf(richSpec(), 'p6-assignments');
    const p = await encodeSharedChart(c);
    expect(p.length).toBeLessThan(JSON.stringify(c).length * 0.8);
  });

  it('fails gracefully on damaged, cut, old, newer and non-chart links', async () => {
    const good = await encodeSharedChart(sharedChartOf(richSpec(), 'p6-assignments'));
    const cases: [string, RegExp][] = [
      ['', /damaged or incomplete/],
      ['hello', /damaged or incomplete/],
      ['2zAAAA', /newer version/],
      ['0jAAAA', /old format/],
      [good.slice(0, Math.floor(good.length / 2)), /damaged or incomplete/],
      ['1z!!', /unexpected characters/],
      [`1j${btoa('{"v":1,"s":{"specVersion":1}}').replace(/=+$/, '')}`, /does not describe a chart/],
      [`1j${btoa('[1,2,3]').replace(/=+$/, '')}`, /does not describe a chart/],
      [`1j${btoa('not json').replace(/=+$/, '')}`, /damaged or incomplete/],
    ];
    for (const [p, msg] of cases) {
      await expect(decodeSharedChart(p), p).rejects.toThrow(ShareLinkError);
      await expect(decodeSharedChart(p), p).rejects.toThrow(msg);
    }
  });

  it('builds the URL with the filters but without the sender’s dataset ids', () => {
    const state: FilterState = { ...emptyFilterState(), global: { clauses: [{ id: 'values:team', kind: 'values', field: 'team', mode: 'include', values: ['612'] }], datasetIds: ['ds-1'] } };
    const f = shareableFilters(state);
    expect(decodeFilterState(f)?.global).toEqual({ clauses: state.global.clauses });
    const url = shareUrl('http://host/app/?x=1#/data', '1zABC', f);
    expect(url).toBe(`http://host/app/?x=1#/explore?chart=1zABC&f=${f}`);
    const pinned = decodeFilterState(linkFilters(emptyFilterState(), { clauses: state.global.clauses, mode: 'merge' }));
    expect(pinned?.pinned.explore?.clauses).toEqual(state.global.clauses);
  });
});

describe('share links in the app', () => {
  beforeEach(() => {
    resetApp();
    useBuilder.getState().load(emptySpec());
    useShareLink.setState({ pending: null, error: null, dialogUrl: null });
    useRouter.setState({ path: '/explore', params: {} });
  });
  afterEach(() => vi.unstubAllGlobals());

  it('never puts data in the link: no value of the uploaded rows appears in it', async () => {
    await loadDemo(['p6-queries.xlsx']);
    const q2 = useSession.getState().datasets.find((d) => d.kind === 'p6-assignments')!;
    useFilterStore.getState().setValues('team', ['612'], 'include');
    const c = sharedChartOf(richSpec(), q2.kind);
    const decoded = JSON.stringify(await decodeSharedChart(await encodeSharedChart(c))) + decodeURIComponent(linkFilters(useFilterStore.getState().state));
    const rows = await getEngine().exportRows({ datasetIds: [q2.id], table: 'fact_assignment', filters: [], groupBy: [], measures: [] });
    const nameCol = rows.columns.findIndex((x) => /activity ?name/i.test(x));
    const idCol = rows.columns.findIndex((x) => /activity ?id/i.test(x));
    expect(nameCol).toBeGreaterThanOrEqual(0);
    const values = new Set(rows.rows.flatMap((r) => [r[nameCol], r[idCol]]).filter((v): v is string => typeof v === 'string' && v.length > 3));
    expect(values.size).toBeGreaterThan(10);
    for (const v of values) expect(decoded.includes(v), 'a row value is in the link').toBe(false);
    // Hours: none of the dataset's remaining-hours values is in the link either.
    const remCol = rows.columns.findIndex((x) => /remaining/i.test(x));
    const hours = rows.rows.map((r) => r[remCol]).filter((v): v is number => typeof v === 'number' && v > 1000 && !Number.isInteger(v));
    for (const h of hours.slice(0, 200)) expect(decoded.includes(String(h))).toBe(false);
  });

  it('with no compatible data: "Load a … file to see this chart", then restores the chart after the upload', async () => {
    const b = richSpec();
    const p = await encodeSharedChart(sharedChartOf(b, 'p6-assignments'));
    renderUi(
      <>
        <ExplorePage />
        <Toaster />
      </>,
    );
    act(() => useRouter.setState({ params: { chart: p } }));
    expect(await screen.findByRole('heading', { name: 'Load a P6 assignments (Query2) or Rebalancing workbook file to see this chart' })).toBeInTheDocument();
    expect(screen.getByTestId('shared-chart-waiting')).toHaveTextContent('“Remaining by team – link test” was shared with you');
    // A Planned vs Actual upload is not compatible: still waiting.
    await act(() => loadDemo(['pva-mini.xlsx']));
    expect(screen.getByTestId('shared-chart-waiting')).toBeInTheDocument();
    await act(() => loadDemo(['p6-queries.xlsx']));
    await waitFor(() => expect(useBuilder.getState().spec.title).toBe('Remaining by team – link test'));
    const restored = useBuilder.getState().spec;
    expect(restored.window).toEqual({ kind: 'shareOfTotal' });
    expect(restored.topN).toBe(10);
    expect(restored.excludeDeptCodes).toBe(true);
    expect(toChartSpec(restored).legend?.position).toBe('bottom');
    expect(useSession.getState().datasets.find((d) => d.id === useSession.getState().activeDatasetId)?.kind).toBe('p6-assignments');
    expect(useRouter.getState().params.chart).toBeUndefined();
    expect(await screen.findByText('Shared chart opened')).toBeInTheDocument();
    expect(useBuilder.getState().dirty).toBe(false);
  });

  it('an invalid link shows a message and changes nothing', async () => {
    await loadDemo(['p6-queries.xlsx']);
    const undoBefore = useBuilder.getState().canUndo;
    renderUi(
      <>
        <ExplorePage />
        <Toaster />
      </>,
    );
    act(() => useRouter.setState({ params: { chart: '1zAAAAbroken' } }));
    expect(await screen.findByTestId('share-error')).toHaveTextContent(/Could not open the chart link: The chart link is damaged/);
    expect(useRouter.getState().params.chart).toBeUndefined();
    expect(useShareLink.getState().pending).toBeNull();
    expect(useBuilder.getState().canUndo).toBe(undoBefore);
    fireEvent.click(screen.getByRole('button', { name: 'Dismiss' }));
    expect(screen.queryByTestId('share-error')).toBeNull();
  });

  it('Copy link puts the URL on the clipboard; a long link warns; without a clipboard a dialog shows it', async () => {
    await loadDemo(['p6-queries.xlsx']);
    const q2 = useSession.getState().datasets.find((d) => d.kind === 'p6-assignments')!;
    await useSession.getState().setActive(q2.id);
    const writes: string[] = [];
    vi.stubGlobal('navigator', { ...navigator, clipboard: { writeText: async (t: string) => void writes.push(t) } });
    renderUi(
      <>
        <ExplorePage />
        <Toaster />
      </>,
    );
    await waitFor(() => expect(useBuilder.getState().spec.presetId).toBe('p6.float.histogram'));
    fireEvent.click(screen.getByRole('button', { name: 'Copy link' }));
    await waitFor(() => expect(writes).toHaveLength(1));
    expect(writes[0]).toMatch(/#\/explore\?chart=1z[A-Za-z0-9_-]+/);
    const back = await decodeSharedChart(new URLSearchParams(writes[0]!.split('?').pop()).get('chart')!);
    expect(builderSpecOf(back)).toMatchObject({ chartType: 'bar', table: 'fact_assignment', wells: { x: ['team'], y: ['remaining'] } });
    expect(await screen.findByText('Link copied')).toBeInTheDocument();

    // A title of pseudo-random text does not compress: the link passes 8,000 characters and the copy warns.
    let x = 7;
    const noise = Array.from({ length: 12000 }, () => String.fromCharCode(97 + ((x = (x * 48271) % 2147483647) % 26))).join('');
    act(() => useBuilder.getState().apply('Long title', (s) => ({ ...s, title: noise, titleAuto: false })));
    fireEvent.click(screen.getByRole('button', { name: 'Copy link' }));
    await waitFor(() => expect(writes).toHaveLength(2));
    expect(writes[1]!.length).toBeGreaterThan(SHARE_URL_WARN);
    expect(await screen.findByText('Link copied – but it is long')).toBeInTheDocument();

    vi.stubGlobal('navigator', { ...navigator, clipboard: undefined });
    act(() => useBuilder.getState().apply('Short title', (s) => ({ ...s, title: 'Short' })));
    fireEvent.click(screen.getByRole('button', { name: 'Copy link' }));
    const box = await screen.findByRole('textbox', { name: 'Chart link' });
    expect((box as HTMLTextAreaElement).value).toMatch(/#\/explore\?chart=1z/);
  });

  it('picks the active dataset when compatible, else the newest compatible upload', async () => {
    await loadDemo(['p6-queries.xlsx', 'rebalancing-mini.xlsx']);
    const c = sharedChartOf(richSpec(), 'p6-assignments');
    const ds = useSession.getState().datasets;
    const pva = { ...ds[0]!, id: 'x', kind: 'pva-workbook' as const };
    expect(compatibleDataset(c, [pva], 'x')).toBeUndefined();
    const q2 = ds.find((d) => d.kind === 'p6-assignments')!;
    const rb = ds.find((d) => d.kind === 'rebalancing-workbook')!;
    expect(compatibleDataset(c, ds, rb.id)?.id).toBe(rb.id);
    expect(compatibleDataset(c, ds, 'none')?.id).toBe(q2.id);
    expect(neededFiles(c)).toBe('a P6 assignments (Query2) or Rebalancing workbook');
  });
});
