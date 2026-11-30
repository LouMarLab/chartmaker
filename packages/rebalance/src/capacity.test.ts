import { describe, expect, it } from 'vitest';
import type { CapacityInputs } from '@chartmaker/contracts';
import {
  HistoryIndex,
  capacityWeeks,
  chooseCapacity,
  familyCapacity,
  familyNameOf,
  otherHullsNow,
  poolCapacity,
  teamCapacity,
} from './capacity';
import { prepare } from './prepare';
import { PLAN_START, hist, weeklyHistory } from '../test/helpers';

const END = PLAN_START + 21; // history runs 3 weeks past the data date
const index = (rows: ReturnType<typeof hist>[], counted = ['S.040', 'S.041']) =>
  new HistoryIndex(prepare({ assignments: [], history: rows }).hist, counted);
const capIn = (over: Partial<CapacityInputs>): CapacityInputs => ({
  basis: 'best13',
  manualHrsPerWeek: null,
  factor: 1,
  reservedForOtherHulls: 0,
  stdHoursPerPersonWeek: 40,
  ...over,
});

describe('600s weekly series', () => {
  const rows = [
    ...weeklyHistory(104, 1000, {}, END),
    hist({ periodStart: END - 7 * 3, actualHrs: -300 }), // correction netted in
    hist({ periodStart: END - 7 * 5 + 2, actualHrs: 999 }), // Wednesday: not on the weekly grid
    hist({ periodStart: END, project: 'COPY.1', actualHrs: 5000 }), // not counted
    hist({ periodStart: END, team: '701', actualHrs: 5000 }), // not 600s
    hist({ periodStart: END, project: 's.041', team: '612', actualHrs: 10 }), // case-insensitive hull
  ];
  const ix = index(rows.filter((r) => r.periodStart !== END - 7 * 10)); // a missing week
  const pool = poolCapacity(ix);

  it('anchors on the latest period start and matches periods exactly', () => {
    expect(ix.histEnd).toBe(END);
    expect(pool.weekDates[103]).toBe(END);
    expect(pool.weekDates[0]).toBe(END - 7 * 103);
    expect(pool.weekly[103]).toBe(1010);
    expect(pool.weekly[100]).toBe(700);
    expect(pool.weekly[93]).toBe(0);
    expect(pool.weekly.includes(1999)).toBe(false);
  });

  it('recent = average of the last 26 weeks; best = best rolling 13-week average', () => {
    expect(pool.recent).toBeCloseTo((26 * 1000 + 10 - 300 - 1000) / 26, 9);
    expect(pool.best).toBeCloseTo(1000, 9);
    expect(pool.rolling).toHaveLength(92);
    const weeks = capacityWeeks(pool);
    expect(weeks[11]!.rolling13).toBeNull();
    expect(weeks[12]!.rolling13).toBeCloseTo(1000, 9);
  });

  it('best is clamped at 0 when every window is negative', () => {
    const neg = poolCapacity(index(weeklyHistory(104, -5, {}, END)));
    expect(neg.best).toBe(0);
  });

  it('family / team windows use range matches (non-Monday periods included)', () => {
    const fam = familyCapacity(ix, [
      { code: '67', name: 'Paint' },
      { code: '', name: '' },
    ]);
    expect(fam).toHaveLength(1);
    expect(fam[0]!.windows).toHaveLength(23);
    // window 0 = 13 weeks ending END (one of them missing): 12 × 1000 − 300 + 999 (Wednesday) → ÷ 13
    expect(fam[0]!.windows[0]).toBeCloseTo((12000 - 300 + 999) / 13, 9);
    const team = teamCapacity(ix, ['671', '', '612'], [{ code: '67', name: 'Paint' }]);
    expect(team.map((t) => [t.code, t.name])).toEqual([
      ['671', 'Paint'],
      ['612', ''],
    ]);
    expect(team[1]!.recent26).toBeCloseTo(10 / 26, 9);
  });

  it('other hulls now = last-8-week average minus the modelled hulls (range match on their periods)', () => {
    // weekly grid: S.041's 10 h; modelled hull S.040 also has the Wednesday 999 h that the grid drops
    expect(otherHullsNow(ix, pool, new Set(['s.040']))).toBeCloseTo((10 - 999) / 8, 9);
  });
});

describe('capacity in use', () => {
  const pool = poolCapacity(index(weeklyHistory(104, 1000, {}, END)));

  it('Best / Recent = MAX(0, basis × factor − reserved)', () => {
    const c = chooseCapacity(pool, capIn({ factor: 1.1, reservedForOtherHulls: 100 }));
    expect(c.inUse).toBeCloseTo(1000, 9);
    expect(c.basisText).toBe('Basis selected on Inputs: Best 13-week average');
    const r = chooseCapacity(pool, capIn({ basis: 'recent26', reservedForOtherHulls: 5000 }));
    expect(r.inUse).toBe(0);
    expect(r.basisUsed).toBe('recent26');
  });

  it('Manual is used as typed (no factor, no reservation); blank falls back to Best', () => {
    const m = chooseCapacity(
      pool,
      capIn({ basis: 'manual', manualHrsPerWeek: 700, factor: 2, reservedForOtherHulls: 300 }),
    );
    expect(m.inUse).toBe(700);
    expect(m.basisUsed).toBe('manual');
    const f = chooseCapacity(
      pool,
      capIn({ basis: 'manual', manualHrsPerWeek: null, reservedForOtherHulls: 300 }),
    );
    expect(f.inUse).toBe(700);
    expect(f.basisUsed).toBe('best13');
    expect(f.basisText).toBe(
      'Basis selected on Inputs: Manual (no manual figure entered – Best 13-week is used)',
    );
    expect(f.manual).toBe(0);
  });

  it('family name lookup by the first two characters', () => {
    expect(familyNameOf('6712', [{ code: '67', name: 'Paint' }])).toBe('Paint');
    expect(familyNameOf('699', [{ code: '67', name: 'Paint' }])).toBe('');
  });
});
