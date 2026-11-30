import { describe, expect, it } from 'vitest';
import type { MarginInputs } from '@chartmaker/contracts';
import { prepare } from './prepare';
import { historicalOverrun, marginFactor, marginInUse } from './margin';
import { row } from '../test/helpers';

const p6 = (rows: Parameters<typeof row>[0][]) =>
  prepare({ assignments: rows.map(row), history: [] }).p6;
const m = (over: Partial<MarginInputs>): MarginInputs => ({
  method: 'blend',
  custom: 0.15,
  historicalFloor: 0,
  historicalCap: 0.4,
  applyTo: 'allRemaining',
  ...over,
});

describe('historical overrun', () => {
  it('Σ actual ÷ Σ budget − 1 over completed 600s rows, excluding listed teams (case-insensitive)', () => {
    const rows = p6([
      { status: 'Completed', team: '671', budgetHrs: 100, actualHrs: 120 },
      { status: 'completed', team: '612', budgetHrs: 300, actualHrs: 300 },
      { status: 'Completed', team: '607', budgetHrs: 100, actualHrs: 900 }, // excluded back-charge team
      { status: 'Completed', team: '701', budgetHrs: 100, actualHrs: 900 }, // not 600s
      { status: 'In Progress', team: '671', budgetHrs: 100, actualHrs: 900 }, // not completed
      { status: 'Completed', team: '655', budgetHrs: null, actualHrs: 50 },
    ]);
    expect(historicalOverrun(rows, ['607', '', '655'])).toBeCloseTo(420 / 400 - 1, 12);
  });

  it('is 0 when there is no completed budget', () => {
    expect(historicalOverrun(p6([{ status: 'Not Started' }]), [])).toBe(0);
  });
});

describe('margin in use', () => {
  it('Historical / Custom / Blend with clamping', () => {
    expect(marginInUse(0.16516613427259985, m({ method: 'historical' }))).toBe(0.16516613427259985);
    expect(marginInUse(0.6, m({ method: 'historical' }))).toBe(0.4);
    expect(marginInUse(-0.2, m({ method: 'historical' }))).toBe(0);
    expect(marginInUse(0.6, m({ method: 'custom', custom: 0.07 }))).toBe(0.07);
    expect(marginInUse(0.16516613427259985, m({}))).toBeCloseTo(0.15758306713629994, 15);
  });

  it('floor above cap: the cap wins (MIN(cap, MAX(floor, h)))', () => {
    expect(
      marginInUse(0.1, m({ method: 'historical', historicalFloor: 0.5, historicalCap: 0.3 })),
    ).toBe(0.3);
  });

  it('margin factor: all remaining vs not-started only', () => {
    const [ns, ip, done] = p6([
      { status: 'Not Started' },
      { status: 'In Progress' },
      { status: 'Completed' },
    ]);
    expect(marginFactor(ns!, 0.2, true)).toBe(1.2);
    expect(marginFactor(ip!, 0.2, true)).toBe(1.2);
    expect(marginFactor(ns!, 0.2, false)).toBe(1.2);
    expect(marginFactor(ip!, 0.2, false)).toBe(1);
    expect(marginFactor(done!, 0.2, false)).toBe(1);
  });
});
