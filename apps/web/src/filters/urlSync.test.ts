import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { formatHash, parseHash, useRouter, initRouter } from '../router/router';
import { initFilterUrlSync, useFilterStore } from './filterStore';
import { emptyFilterState, encodeFilterState } from './model';

describe('router', () => {
  it('parses and formats hashes with sorted, non-empty parameters', () => {
    expect(parseHash('#/explore?f=abc&ds=x')).toEqual({ path: '/explore', params: { f: 'abc', ds: 'x' } });
    expect(parseHash('')).toEqual({ path: '/', params: {} });
    expect(formatHash({ path: '/checks', params: { z: '1', a: '', b: '2' } })).toBe('#/checks?b=2&z=1');
  });
});

describe('filter state ⇄ URL', () => {
  let stop: () => void = () => undefined;
  let stopRouter: () => void = () => undefined;
  beforeEach(() => {
    window.history.replaceState(null, '', '/#/');
    useRouter.setState({ path: '/', params: {} });
    useFilterStore.getState().replace(emptyFilterState());
  });
  afterEach(() => {
    stop();
    stopRouter();
  });

  it('writes filter changes to the URL and reads them back after a reload', () => {
    stop = initFilterUrlSync();
    useFilterStore.getState().toggleValue('team', '612');
    useFilterStore.getState().setClause({ id: 'week', kind: 'weekRange', preset: 'lastNWeeks', n: 13 });
    const f = useRouter.getState().params.f;
    expect(f).toBeTruthy();
    expect(window.location.hash).toContain(`f=${f}`);
    const saved = useFilterStore.getState().state;
    stop();

    // "Reload": fresh store, URL still carries the state.
    useFilterStore.getState().replace(emptyFilterState());
    stop = initFilterUrlSync();
    expect(useFilterStore.getState().state).toEqual(saved);
  });

  it('follows back/forward navigation', () => {
    stopRouter = initRouter();
    stop = initFilterUrlSync();
    const enc = encodeFilterState({ global: { clauses: [{ id: 'values:hull', kind: 'values', field: 'hull', mode: 'include', values: ['S041'] }] }, pinned: {} });
    window.location.hash = `#/explore?f=${enc}`;
    window.dispatchEvent(new HashChangeEvent('hashchange'));
    expect(useRouter.getState().path).toBe('/explore');
    expect(useFilterStore.getState().state.global.clauses[0]).toMatchObject({ field: 'hull', values: ['S041'] });
    useFilterStore.getState().clear();
    expect(useRouter.getState().params.f).toBeUndefined();
  });
});
