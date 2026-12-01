/**
 * Pure helpers over the filter contracts (`FilterState`, `FilterClause`): merging global, pinned and cross-filter
 * clauses, clause ids used by the panel, chip labels, and the compact URL encoding used for sharing a view.
 */
import type {
  FilterClause,
  FilterGroup,
  FilterState,
  MeasureSelection,
  PinnedFilter,
  Scalar,
  ValuesClause,
  WeekRangeClause,
} from '@chartmaker/contracts';
import { addWeeks, compareWeeks, quarterWeeks } from '../lib/isoWeek';

/** A fresh, empty filter state. */
export function emptyFilterState(): FilterState {
  return { global: { clauses: [] }, pinned: {} };
}

/** Stable clause ids used by the panel (one clause per field and kind). */
export const clauseId = {
  values: (field: string) => `values:${field}`,
  range: (field: string) => `range:${field}`,
  text: (field: string) => `text:${field}`,
  week: 'week',
  reportWeek: 'reportWeek',
  orgTree: 'tree:org',
  wbsTree: 'tree:wbs',
  rating: 'rating',
  flagged: 'flagged',
} as const;

/** Clauses that are switched on. */
export function enabledClauses(clauses: readonly FilterClause[]): FilterClause[] {
  return clauses.filter((c) => c.enabled !== false);
}

/**
 * The clauses a chart sees: global ∧ pinned (`merge`) or pinned only (`override`), plus transient cross-filters.
 */
export function mergedClauses(state: FilterState, chartId?: string): FilterClause[] {
  const pinned: PinnedFilter | undefined = chartId ? state.pinned[chartId] : undefined;
  const base =
    pinned?.mode === 'override'
      ? enabledClauses(pinned.clauses)
      : [...enabledClauses(state.global.clauses), ...enabledClauses(pinned?.clauses ?? [])];
  return [...base, ...enabledClauses(state.crossFilter ?? [])];
}

/** The group an edit goes to: the global panel or one chart's pinned filters. */
export type FilterScope = { kind: 'global' } | { kind: 'chart'; chartId: string };

/** Reads the clause list of a scope. */
export function groupOf(state: FilterState, scope: FilterScope): FilterGroup {
  if (scope.kind === 'global') return state.global;
  const empty: PinnedFilter = { clauses: [], mode: 'merge' };
  return state.pinned[scope.chartId] ?? empty;
}

/** Returns a new state with the group of `scope` replaced. */
export function withGroup(state: FilterState, scope: FilterScope, group: FilterGroup): FilterState {
  if (scope.kind === 'global') return { ...state, global: group };
  const prev = state.pinned[scope.chartId];
  const pinned: PinnedFilter = { mode: prev?.mode ?? 'merge', ...group } as PinnedFilter;
  const next = { ...state.pinned };
  if (pinned.clauses.length === 0 && !pinned.measures) delete next[scope.chartId];
  else next[scope.chartId] = pinned;
  return { ...state, pinned: next };
}

/** Inserts or replaces a clause (by id) in a list. */
export function upsertClause(clauses: readonly FilterClause[], clause: FilterClause): FilterClause[] {
  const i = clauses.findIndex((c) => c.id === clause.id);
  if (i < 0) return [...clauses, clause];
  const out = [...clauses];
  out[i] = clause;
  return out;
}

/** Removes a clause by id. */
export function removeClause(clauses: readonly FilterClause[], id: string): FilterClause[] {
  return clauses.filter((c) => c.id !== id);
}

/** Finds the values clause of a field. */
export function valuesClauseOf(clauses: readonly FilterClause[], field: string): ValuesClause | undefined {
  const c = clauses.find((x) => x.id === clauseId.values(field));
  return c && c.kind === 'values' ? c : undefined;
}

/**
 * Toggles one value of a field's values clause. Removing the last value removes the clause.
 */
export function toggleValue(
  clauses: readonly FilterClause[],
  field: string,
  value: Scalar,
  mode?: 'include' | 'exclude',
): FilterClause[] {
  const existing = valuesClauseOf(clauses, field);
  if (!existing) {
    return upsertClause(clauses, {
      id: clauseId.values(field),
      kind: 'values',
      field,
      mode: mode ?? 'include',
      values: [value],
    });
  }
  const has = existing.values.some((v) => v === value);
  const values = has ? existing.values.filter((v) => v !== value) : [...existing.values, value];
  if (values.length === 0) return removeClause(clauses, existing.id);
  return upsertClause(clauses, { ...existing, values, mode: mode ?? existing.mode });
}

/** Sets include/exclude mode of a field's values clause. */
export function setValuesMode(
  clauses: readonly FilterClause[],
  field: string,
  mode: 'include' | 'exclude',
): FilterClause[] {
  const existing = valuesClauseOf(clauses, field);
  if (!existing) return [...clauses];
  return upsertClause(clauses, { ...existing, mode });
}

/**
 * Resolves a week-range clause to concrete `from`/`to` weeks, given the latest week with data (the anchor of
 * relative presets). Returns `null` for `all`.
 */
export function resolveWeekRange(
  clause: WeekRangeClause,
  latestWeek: string | undefined,
): { from: string; to: string } | null {
  const anchor =
    clause.anchor && clause.anchor !== 'latestWeek' && clause.anchor !== 'dataDate' ? clause.anchor : latestWeek;
  switch (clause.preset) {
    case 'all':
      return null;
    case 'custom':
      if (!clause.from && !clause.to) return null;
      return { from: clause.from ?? '0000-W01', to: clause.to ?? '9999-W52' };
    case 'ytd': {
      if (!anchor) return null;
      return { from: `${anchor.slice(0, 4)}-W01`, to: anchor };
    }
    case 'lastNWeeks': {
      if (!anchor) return null;
      const n = Math.max(1, clause.n ?? 13);
      return { from: addWeeks(anchor, -(n - 1)), to: anchor };
    }
    case 'quarter': {
      if (!clause.quarter) return null;
      return quarterWeeks(clause.quarter);
    }
  }
}

/** True when a week key lies in a resolved range. */
export function weekInRange(week: string, range: { from: string; to: string } | null): boolean {
  if (!range) return true;
  return compareWeeks(week, range.from) >= 0 && compareWeeks(week, range.to) <= 0;
}

/** Plain-language chip label of a clause. `labelOf` maps semantic field names to UI labels. */
export function describeClause(clause: FilterClause, labelOf: (field: string) => string = (f) => f): string {
  if (clause.label) return clause.label;
  switch (clause.kind) {
    case 'values': {
      const vals = clause.values.map((v) => (v === null ? '(blank)' : String(v)));
      const shown = vals.length > 3 ? `${vals.slice(0, 3).join(', ')} +${vals.length - 3}` : vals.join(', ');
      return `${labelOf(clause.field)} ${clause.mode === 'exclude' ? 'is not' : 'is'} ${shown}`;
    }
    case 'range': {
      const lo = clause.min !== undefined ? `≥ ${clause.min}` : '';
      const hi = clause.max !== undefined ? `≤ ${clause.max}` : '';
      return `${labelOf(clause.field)} ${[lo, hi].filter(Boolean).join(' and ') || 'any'}`;
    }
    case 'dateRange':
      return `${labelOf(clause.field)} ${clause.from ?? '…'} – ${clause.to ?? '…'}`;
    case 'weekRange':
      switch (clause.preset) {
        case 'all':
          return 'All weeks';
        case 'ytd':
          return 'Weeks: year to date';
        case 'lastNWeeks':
          return `Weeks: last ${clause.n ?? 13}`;
        case 'quarter':
          return `Weeks: ${clause.quarter ?? 'quarter'}`;
        case 'custom':
          return `Weeks ${clause.from ?? '…'} – ${clause.to ?? '…'}`;
      }
      return 'Weeks';
    case 'reportWeekRange':
      return `Report week ${clause.from}–${clause.to}`;
    case 'tree': {
      const inc = clause.selections.filter((s) => s.mode !== 'exclude').map((s) => s.path[s.path.length - 1]);
      const exc = clause.selections.filter((s) => s.mode === 'exclude').map((s) => s.path[s.path.length - 1]);
      const name = clause.tree === 'org' ? 'Teams' : 'WBS';
      const parts = [inc.length ? inc.join(', ') : '', exc.length ? `not ${exc.join(', ')}` : ''].filter(Boolean);
      return `${name}: ${parts.join('; ')}`;
    }
    case 'flagged':
      return `Only flagged${clause.minSeverity ? ` (${clause.minSeverity}+)` : ''}`;
    case 'rating':
      return `Rating: ${clause.ratings.join(', ')}`;
    case 'text':
      return `${labelOf(clause.field)} contains “${clause.text}”`;
  }
}

/** Count of active clauses in a state (global + pinned + cross). */
export function activeCount(state: FilterState): number {
  let n = enabledClauses(state.global.clauses).length + (state.crossFilter?.length ?? 0);
  for (const p of Object.values(state.pinned)) n += enabledClauses(p.clauses).length;
  return n;
}

/** Default measure selection (Planned and Actual). */
export const DEFAULT_MEASURES: MeasureSelection = { measures: ['planned', 'actual'] };

// ── URL encoding ─────────────────────────────────────────────────────────────────────────────

function toBase64Url(s: string): string {
  const bytes = new TextEncoder().encode(s);
  let bin = '';
  for (const b of bytes) bin += String.fromCharCode(b);
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function fromBase64Url(s: string): string {
  const b64 = s.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((s.length + 3) % 4);
  const bin = atob(b64);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return new TextDecoder().decode(bytes);
}

/** Encodes a filter state for the `f` URL parameter (empty string when nothing is set). */
export function encodeFilterState(state: FilterState): string {
  const compact: Record<string, unknown> = {};
  if (state.global.clauses.length) compact.g = state.global.clauses;
  if (state.global.measures) compact.m = state.global.measures;
  if (state.global.datasetIds?.length) compact.d = state.global.datasetIds;
  if (Object.keys(state.pinned).length) compact.p = state.pinned;
  if (state.crossFilter?.length) compact.x = state.crossFilter;
  if (Object.keys(compact).length === 0) return '';
  return toBase64Url(JSON.stringify(compact));
}

const CLAUSE_KINDS = new Set([
  'values',
  'range',
  'dateRange',
  'weekRange',
  'reportWeekRange',
  'tree',
  'flagged',
  'rating',
  'text',
]);

function isClauseList(v: unknown): v is FilterClause[] {
  return (
    Array.isArray(v) &&
    v.every(
      (c) =>
        typeof c === 'object' &&
        c !== null &&
        typeof (c as { id?: unknown }).id === 'string' &&
        CLAUSE_KINDS.has(String((c as { kind?: unknown }).kind)),
    )
  );
}

/** Decodes the `f` URL parameter. Returns `null` when it is missing or not a valid filter state. */
export function decodeFilterState(param: string | null | undefined): FilterState | null {
  if (!param) return null;
  try {
    const raw = JSON.parse(fromBase64Url(param)) as Record<string, unknown>;
    if (typeof raw !== 'object' || raw === null) return null;
    const state = emptyFilterState();
    if (raw.g !== undefined) {
      if (!isClauseList(raw.g)) return null;
      state.global.clauses = raw.g;
    }
    if (raw.m && typeof raw.m === 'object' && Array.isArray((raw.m as MeasureSelection).measures)) {
      state.global.measures = raw.m as MeasureSelection;
    }
    if (Array.isArray(raw.d)) state.global.datasetIds = raw.d.map(String);
    if (raw.p && typeof raw.p === 'object') {
      for (const [k, v] of Object.entries(raw.p as Record<string, unknown>)) {
        const p = v as Partial<PinnedFilter>;
        if (!isClauseList(p.clauses)) return null;
        state.pinned[k] = { mode: p.mode === 'override' ? 'override' : 'merge', clauses: p.clauses, ...(p.measures ? { measures: p.measures } : {}) };
      }
    }
    if (raw.x !== undefined) {
      if (!isClauseList(raw.x)) return null;
      state.crossFilter = raw.x;
    }
    return state;
  } catch {
    return null;
  }
}
