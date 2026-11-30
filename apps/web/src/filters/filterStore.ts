/**
 * The app-wide filter state (global panel, per-chart pinned filters, transient cross-filters), kept in sync with the
 * `f` URL parameter so a view can be shared by copying the address.
 */
import { create } from 'zustand';
import type {
  FilterClause,
  FilterState,
  MeasureSelection,
  Scalar,
} from '@chartmaker/contracts';
import { useRouter } from '../router/router';
import {
  decodeFilterState,
  emptyFilterState,
  encodeFilterState,
  groupOf,
  removeClause,
  setValuesMode,
  toggleValue,
  upsertClause,
  withGroup,
  type FilterScope,
} from './model';

interface FilterStore {
  state: FilterState;
  /** Where panel edits go: the global filters, or the filters pinned to one chart. */
  scope: FilterScope;
  setScope(scope: FilterScope): void;
  /** Id of the chart currently open for editing (enables "pin to this chart"); null elsewhere. */
  pinTarget: string | null;
  setPinTarget(chartId: string | null): void;
  /** Replaces the whole state (URL load, saved filter set). */
  replace(state: FilterState): void;
  setClause(clause: FilterClause, scope?: FilterScope): void;
  removeClause(id: string, scope?: FilterScope): void;
  toggleEnabled(id: string, scope?: FilterScope): void;
  toggleValue(field: string, value: Scalar, scope?: FilterScope): void;
  setValues(field: string, values: Scalar[], mode: 'include' | 'exclude', scope?: FilterScope): void;
  setValuesMode(field: string, mode: 'include' | 'exclude', scope?: FilterScope): void;
  setMeasures(measures: MeasureSelection | undefined): void;
  /** Pins clauses to a chart (e.g. "Show me" from the check register). */
  pinToChart(chartId: string, clauses: FilterClause[], mode?: 'merge' | 'override'): void;
  setPinMode(chartId: string, mode: 'merge' | 'override'): void;
  /** Adds/replaces a cross-filter clause from a chart click (same id replaces). */
  crossFilter(clause: FilterClause): void;
  clearCrossFilter(): void;
  /** Clears the clauses of a scope (default: everything). */
  clear(scope?: FilterScope): void;
}

export const useFilterStore = create<FilterStore>((set, get) => {
  const edit = (scope: FilterScope | undefined, fn: (clauses: FilterClause[]) => FilterClause[]): void => {
    const sc = scope ?? get().scope;
    const st = get().state;
    const group = groupOf(st, sc);
    set({ state: withGroup(st, sc, { ...group, clauses: fn(group.clauses) }) });
  };
  return {
    state: emptyFilterState(),
    scope: { kind: 'global' },
    setScope: (scope) => set({ scope }),
    pinTarget: null,
    setPinTarget: (chartId) =>
      set({ pinTarget: chartId, ...(chartId === null || (get().scope.kind === 'chart' && (get().scope as { chartId: string }).chartId !== chartId) ? { scope: { kind: 'global' } } : {}) }),
    replace: (state) => set({ state }),
    setClause: (clause, scope) => edit(scope, (cs) => upsertClause(cs, clause)),
    removeClause: (id, scope) => edit(scope, (cs) => removeClause(cs, id)),
    toggleEnabled: (id, scope) =>
      edit(scope, (cs) => cs.map((c) => (c.id === id ? { ...c, enabled: c.enabled === false } : c))),
    toggleValue: (field, value, scope) => edit(scope, (cs) => toggleValue(cs, field, value)),
    setValues: (field, values, mode, scope) =>
      edit(scope, (cs) =>
        values.length === 0
          ? removeClause(cs, `values:${field}`)
          : upsertClause(cs, { id: `values:${field}`, kind: 'values', field, mode, values }),
      ),
    setValuesMode: (field, mode, scope) => edit(scope, (cs) => setValuesMode(cs, field, mode)),
    setMeasures: (measures) => {
      const st = get().state;
      const global = { ...st.global };
      if (measures) global.measures = measures;
      else delete global.measures;
      set({ state: { ...st, global } });
    },
    pinToChart: (chartId, clauses, mode = 'merge') => {
      const st = get().state;
      set({ state: { ...st, pinned: { ...st.pinned, [chartId]: { mode, clauses } } } });
    },
    setPinMode: (chartId, mode) => {
      const st = get().state;
      const p = st.pinned[chartId] ?? { mode, clauses: [] };
      set({ state: { ...st, pinned: { ...st.pinned, [chartId]: { ...p, mode } } } });
    },
    crossFilter: (clause) => {
      const st = get().state;
      const existing = st.crossFilter ?? [];
      // Clicking the same mark again removes the cross-filter (toggle).
      const same = existing.find((c) => c.id === clause.id);
      const next =
        same && JSON.stringify(same) === JSON.stringify(clause)
          ? existing.filter((c) => c.id !== clause.id)
          : upsertClause(existing, clause);
      set({ state: { ...st, crossFilter: next.length ? next : undefined } as FilterState });
    },
    clearCrossFilter: () => {
      const st = { ...get().state };
      delete st.crossFilter;
      set({ state: st });
    },
    clear: (scope) => {
      if (!scope) {
        set({ state: emptyFilterState() });
        return;
      }
      edit(scope, () => []);
    },
  };
});

/**
 * Two-way sync between the filter store and the `f` URL parameter. Returns an unsubscribe function.
 */
export function initFilterUrlSync(): () => void {
  const fromUrl = decodeFilterState(useRouter.getState().params.f);
  if (fromUrl) useFilterStore.getState().replace(fromUrl);
  let lastEncoded = encodeFilterState(useFilterStore.getState().state);
  const unsubFilters = useFilterStore.subscribe((s) => {
    const enc = encodeFilterState(s.state);
    if (enc === lastEncoded) return;
    lastEncoded = enc;
    useRouter.getState().setParams({ f: enc || undefined });
  });
  const unsubRouter = useRouter.subscribe((r) => {
    const enc = r.params.f ?? '';
    if (enc === lastEncoded) return;
    lastEncoded = enc;
    useFilterStore.getState().replace(decodeFilterState(enc) ?? emptyFilterState());
  });
  return () => {
    unsubFilters();
    unsubRouter();
  };
}
