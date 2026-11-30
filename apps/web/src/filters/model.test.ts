import { describe, expect, it } from 'vitest';
import type { FilterState } from '@chartmaker/contracts';
import {
  activeCount,
  decodeFilterState,
  describeClause,
  emptyFilterState,
  encodeFilterState,
  mergedClauses,
  resolveWeekRange,
  setValuesMode,
  toggleValue,
} from './model';

const sample = (): FilterState => ({
  global: {
    clauses: [
      { id: 'values:team', kind: 'values', field: 'team', mode: 'include', values: ['612', '618'] },
      { id: 'week', kind: 'weekRange', preset: 'lastNWeeks', n: 13 },
      { id: 'tree:org', kind: 'tree', tree: 'org', selections: [{ path: ['6100', '61'] }, { path: ['6700'], mode: 'exclude' }] },
      { id: 'rating', kind: 'rating', ratings: ['High review'] },
      { id: 'range:remaining', kind: 'range', field: 'remaining', min: 100, enabled: false },
    ],
    measures: { measures: ['planned', 'actual'], cumulative: true },
  },
  pinned: { explore: { mode: 'merge', clauses: [{ id: 'values:hull', kind: 'values', field: 'hull', mode: 'exclude', values: ['S042', null] }] } },
  crossFilter: [{ id: 'cross:isoWeek', kind: 'values', field: 'isoWeek', mode: 'include', values: ['2026-W14'] }],
});

describe('filter state URL encoding', () => {
  it('round-trips every part of the state (unicode included)', () => {
    const s = sample();
    s.global.clauses.push({ id: 'text:activityName', kind: 'text', field: 'activityName', text: 'Ölrohr – “Z01”' });
    const enc = encodeFilterState(s);
    expect(enc).toMatch(/^[A-Za-z0-9_-]+$/);
    expect(decodeFilterState(enc)).toEqual(s);
  });

  it('encodes an empty state as an empty string and rejects garbage', () => {
    expect(encodeFilterState(emptyFilterState())).toBe('');
    expect(decodeFilterState('')).toBeNull();
    expect(decodeFilterState('not-base64!!')).toBeNull();
    expect(decodeFilterState(btoa(JSON.stringify({ g: [{ kind: 'nope' }] })))).toBeNull();
  });
});

describe('filter model', () => {
  it('merges global, pinned and cross-filter clauses (disabled ones skipped)', () => {
    const s = sample();
    expect(mergedClauses(s).map((c) => c.id)).toEqual(['values:team', 'week', 'tree:org', 'rating', 'cross:isoWeek']);
    expect(mergedClauses(s, 'explore').map((c) => c.id)).toContain('values:hull');
    s.pinned.explore!.mode = 'override';
    expect(mergedClauses(s, 'explore').map((c) => c.id)).toEqual(['values:hull', 'cross:isoWeek']);
    expect(activeCount(sample())).toBe(6);
  });

  it('toggles values, drops empty clauses and switches include/exclude', () => {
    let cs = toggleValue([], 'team', '612');
    cs = toggleValue(cs, 'team', '618');
    expect(cs[0]).toMatchObject({ kind: 'values', values: ['612', '618'], mode: 'include' });
    cs = setValuesMode(cs, 'team', 'exclude');
    expect(describeClause(cs[0]!, (f) => (f === 'team' ? 'Team' : f))).toBe('Team is not 612, 618');
    cs = toggleValue(cs, 'team', '612');
    cs = toggleValue(cs, 'team', '618');
    expect(cs).toEqual([]);
  });

  it('resolves week presets against the latest week (W53-aware)', () => {
    expect(resolveWeekRange({ id: 'w', kind: 'weekRange', preset: 'lastNWeeks', n: 4 }, '2027-W02')).toEqual({ from: '2026-W52', to: '2027-W02' });
    expect(resolveWeekRange({ id: 'w', kind: 'weekRange', preset: 'ytd' }, '2026-W45')).toEqual({ from: '2026-W01', to: '2026-W45' });
    expect(resolveWeekRange({ id: 'w', kind: 'weekRange', preset: 'quarter', quarter: '2026-Q1' }, undefined)).toEqual({ from: '2026-W01', to: '2026-W13' });
    expect(resolveWeekRange({ id: 'w', kind: 'weekRange', preset: 'all' }, '2026-W45')).toBeNull();
  });

  it('labels chips in plain language', () => {
    const labels = sample().global.clauses.map((c) => describeClause(c));
    expect(labels).toEqual(['team is 612, 618', 'Weeks: last 13', 'Teams: 61; not 6700', 'Rating: High review', 'remaining ≥ 100']);
  });
});
