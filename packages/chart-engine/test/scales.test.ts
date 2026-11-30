import { describe, expect, it } from 'vitest';
import { decimalsOf, niceLinear, niceLog, niceStep, roundTo, stepTicks, targetTickCount } from '../src/scales/nice.js';
import {
  addUnits,
  buildCategoryScale,
  buildDateScale,
  buildLinearScale,
  buildLogScale,
  floorUnit,
  inferBaseUnit,
  unitMs,
} from '../src/scales/axis-scale.js';
import { DAY_MS, isoWeekStart } from '../src/format/dates.js';

describe('Excel-like nice bounds', () => {
  it('pins 0 when the range is at least 1/6 of the max (0–100 → 0–120 by 20)', () => {
    const r = niceLinear(0, 100, { targetTicks: 7 });
    expect([r.min, r.max, r.major]).toEqual([0, 120, 20]);
    expect(r.ticks).toEqual([0, 20, 40, 60, 80, 100, 120]);
    expect(r.minor).toBe(4);
    expect(r.minorTicks).toContain(4);
    expect(r.minorTicks).not.toContain(20);
  });

  it('does not pin 0 for tightly clustered positive data (90–100)', () => {
    const r = niceLinear(90, 100, { targetTicks: 6 });
    expect(r.min).toBeGreaterThan(0);
    expect(r.min).toBeLessThanOrEqual(85);
    expect(r.max).toBeGreaterThanOrEqual(100.5);
    expect(r.min % r.major).toBe(0);
  });

  it('mirrors the rule for negative data and includes 0 for mixed signs', () => {
    const neg = niceLinear(-100, -10, { targetTicks: 6 });
    expect(neg.max).toBe(0);
    expect(neg.min).toBeLessThanOrEqual(-100);
    const mixed = niceLinear(-37, 82, { targetTicks: 6 });
    expect(mixed.min).toBeLessThan(-37);
    expect(mixed.max).toBeGreaterThan(82);
    expect(mixed.ticks).toContain(0);
  });

  it('handles degenerate and fixed ranges', () => {
    expect(niceLinear(0, 0).max).toBe(1);
    expect(niceLinear(5, 5).min).toBe(0);
    expect(niceLinear(-5, -5).max).toBe(0);
    expect(niceLinear(NaN, NaN).min).toBe(0);
    const fixed = niceLinear(3, 97, { min: 10, max: 50, majorUnit: 10 });
    expect(fixed.ticks).toEqual([10, 20, 30, 40, 50]);
    expect(niceLinear(10, 2).min).toBe(0);
    expect(niceLinear(0, 1, { min: 5, max: 5 }).max).toBeGreaterThan(5);
    expect(niceLinear(0, 10, { majorUnit: 2, minorUnit: 1 }).minor).toBe(1);
  });

  it('avoids float noise', () => {
    const r = niceLinear(0, 0.3, { targetTicks: 6 });
    expect(r.ticks.every((t) => decimalsOf(t) <= 2)).toBe(true);
    expect(stepTicks(0.1, 0.5, 0.1)).toEqual([0.1, 0.2, 0.3, 0.4, 0.5]);
    expect(stepTicks(0, 1, 0)).toEqual([]);
    expect(roundTo(0.1 + 0.2, 2)).toBe(0.3);
  });

  it('picks {1,2,5}×10^n steps', () => {
    expect(niceStep(0.13)).toBe(0.2);
    expect(niceStep(3)).toBe(5);
    expect(niceStep(7)).toBe(10);
    expect(niceStep(1)).toBe(1);
    expect(niceStep(-1)).toBe(1);
    expect(decimalsOf(0.05)).toBe(2);
    expect(decimalsOf(2.5e-7)).toBe(8);
    expect(decimalsOf(0)).toBe(0);
    expect(targetTickCount(400, 'vertical')).toBe(10);
    expect(targetTickCount(10, 'horizontal')).toBe(2);
  });

  it('computes log bounds on whole powers', () => {
    const r = niceLog(3, 4200);
    expect([r.min, r.max]).toEqual([1, 10000]);
    expect(r.ticks).toEqual([1, 10, 100, 1000, 10000]);
    expect(r.minorTicks).toContain(20);
    const b2 = niceLog(3, 40, 2);
    expect(b2.ticks).toEqual([2, 4, 8, 16, 32, 64]);
    expect(niceLog(-1, 0).min).toBe(1);
    expect(niceLog(5, 5, 10, { min: 10, max: 10 }).max).toBe(100);
    expect(niceLog(0.02, 0.5).min).toBe(0.01);
  });
});

describe('axis scales', () => {
  const vertical = { axis: 'y' as const, orientation: 'vertical' as const, start: 300, end: 0 };

  it('maps linear values with display units and reverse', () => {
    const s = buildLinearScale({ ...vertical, spec: { displayUnits: 'thousands' } }, 0, 9500);
    expect(s.map(0)).toBe(300);
    expect(s.unitsLabel).toBe('Thousands');
    expect(s.ticks.map((t) => t.label)).toContain('10');
    expect(s.invert(s.map(4000))).toBeCloseTo(4000);
    const r = buildLinearScale({ ...vertical, spec: { reverse: true } }, 0, 100);
    expect(r.map(0)).toBe(0);
    expect(buildLinearScale({ ...vertical, spec: { displayUnits: 'millions', showDisplayUnitsLabel: false } }, 0, 5e6).unitsLabel).toBeUndefined();
    expect(buildLinearScale({ ...vertical, spec: { numberFormat: '0.0' } }, 0, 1).ticks[1]?.label).toMatch(/^0\.\d$/);
  });

  it('places the crossing (baseline)', () => {
    const s = buildLinearScale({ ...vertical, spec: {} }, -50, 100);
    expect(s.baseline).toBeCloseTo(s.map(0));
    expect(buildLinearScale({ ...vertical, spec: { crossesAt: 'max' } }, 0, 100).baseline).toBe(0);
    expect(buildLinearScale({ ...vertical, spec: { crossesAt: 'min' } }, 10, 100).baseline).toBe(300);
    expect(buildLinearScale({ ...vertical, spec: { crossesAt: 50 } }, 0, 100).baseline).toBeCloseTo(s.map(50) === 0 ? 0 : buildLinearScale({ ...vertical, spec: {} }, 0, 100).map(50));
    expect(s.info().type).toBe('linear');
  });

  it('builds log scales and clamps non-positive values', () => {
    const s = buildLogScale({ ...vertical, spec: { logBase: 10 } }, 1, 1000);
    expect(s.map(10)).toBeCloseTo(200);
    expect(s.map(-5)).toBe(s.map(1));
    expect(s.info().logBase).toBe(10);
    expect(s.invert(s.map(100))).toBeCloseTo(100);
    expect(buildLogScale({ ...vertical, spec: {} }, 0.01, 1).ticks[0]?.label).toBe('0.01');
  });

  it('builds category scales between and on tick marks', () => {
    const h = { axis: 'x' as const, orientation: 'horizontal' as const, start: 0, end: 400, spec: {} };
    const between = buildCategoryScale(h, ['a', 'b', 'c', 'd']);
    expect(between.step).toBe(100);
    expect(between.map(0)).toBe(50);
    expect(between.majorPositions).toEqual([0, 100, 200, 300, 400]);
    expect(between.invert(150)).toBeCloseTo(1);
    const on = buildCategoryScale({ ...h, spec: { categoryPosition: 'onTicks' } }, ['a', 'b', 'c']);
    expect(on.map(0)).toBe(0);
    expect(on.map(2)).toBe(400);
    expect(on.invert(200)).toBe(1);
    const fmt = buildCategoryScale({ ...h, spec: { numberFormat: '0.0' } }, ['1', 'x'], { labels: ['1', 'x'] });
    expect(fmt.ticks.map((t) => t.label)).toEqual(['1.0', 'x']);
    expect(buildCategoryScale({ ...h, spec: { reverse: true } }, ['a', 'b']).map(0)).toBe(300);
    expect(between.info().step).toBe(100);
  });

  it('builds ISO-week date scales with Monday ticks and W labels', () => {
    const start = isoWeekStart(2026, 50);
    const end = isoWeekStart(2027, 6);
    const s = buildDateScale({ axis: 'x', orientation: 'horizontal', start: 0, end: 1200, spec: {} }, start, end, 'week');
    expect(s.baseUnit).toBe('week');
    for (const t of s.ticks) expect(new Date(t.value).getUTCDay()).toBe(1);
    expect(s.ticks[0]?.label).toBe('W50 2026');
    expect(s.ticks.some((t) => t.label === 'W53')).toBe(true);
    expect(s.ticks.some((t) => t.label === 'W01 2027')).toBe(true);
    expect(s.step).toBeGreaterThan(0);
    const padded = buildDateScale({ axis: 'x', orientation: 'horizontal', start: 0, end: 1200, spec: {} }, start, end, 'week', { padHalfUnit: true });
    expect(padded.domain[0]).toBe(start - 3.5 * DAY_MS);
    const narrow = buildDateScale({ axis: 'x', orientation: 'horizontal', start: 0, end: 200, spec: {} }, start, isoWeekStart(2027, 40), 'week');
    expect(narrow.ticks.length).toBeLessThanOrEqual(6);
    expect(narrow.minorPositions.length).toBeGreaterThan(0);
  });

  it('supports month, quarter, day and year units and fixed bounds', () => {
    const h = { axis: 'x' as const, orientation: 'horizontal' as const, start: 0, end: 600 };
    const m = buildDateScale({ ...h, spec: {} }, Date.UTC(2026, 0, 1), Date.UTC(2026, 11, 1), 'month');
    expect(m.ticks[0]?.label).toBe('Jan 26');
    const q = buildDateScale({ ...h, spec: {} }, Date.UTC(2026, 0, 1), Date.UTC(2027, 9, 1), 'quarter');
    expect(q.ticks[0]?.label).toBe('Q1 2026');
    const d = buildDateScale({ ...h, spec: { numberFormat: 'yyyy-mm-dd', min: '2026-03-02', max: '2026-03-09' } }, 0, 1, 'day');
    expect(d.ticks[0]?.label).toBe('2026-03-02');
    const y = buildDateScale({ ...h, spec: { majorUnit: 2 } }, Date.UTC(2020, 0, 1), Date.UTC(2030, 0, 1), 'year');
    expect(y.ticks.map((t) => t.label)).toEqual(['2020', '2022', '2024', '2026', '2028', '2030']);
    const empty = buildDateScale({ ...h, spec: { crossesAt: 'max' } }, NaN, NaN, 'day');
    expect(empty.ticks.length).toBeGreaterThan(0);
  });

  it('infers base units and does unit arithmetic', () => {
    const weeks = [0, 1, 2].map((i) => isoWeekStart(2026, 10 + i));
    expect(inferBaseUnit(weeks)).toBe('week');
    expect(inferBaseUnit([Date.UTC(2026, 0, 1), Date.UTC(2026, 1, 1)])).toBe('month');
    expect(inferBaseUnit([Date.UTC(2026, 0, 1), Date.UTC(2026, 3, 1)])).toBe('quarter');
    expect(inferBaseUnit([Date.UTC(2026, 0, 1), Date.UTC(2026, 0, 2)])).toBe('day');
    expect(addUnits(0, 'week', 2)).toBe(14 * DAY_MS);
    expect(addUnits(Date.UTC(2026, 0, 1), 'quarter', 1)).toBe(Date.UTC(2026, 3, 1));
    expect(addUnits(Date.UTC(2026, 0, 1), 'year', 1)).toBe(Date.UTC(2027, 0, 1));
    expect(addUnits(0, 'day', 1)).toBe(DAY_MS);
    expect(floorUnit(Date.UTC(2026, 4, 20), 'quarter')).toBe(Date.UTC(2026, 3, 1));
    expect(floorUnit(Date.UTC(2026, 4, 20), 'year')).toBe(Date.UTC(2026, 0, 1));
    expect(floorUnit(Date.UTC(2026, 4, 20, 5), 'day')).toBe(Date.UTC(2026, 4, 20));
    expect(unitMs('month')).toBeGreaterThan(unitMs('week'));
    expect(unitMs('year')).toBeGreaterThan(unitMs('quarter'));
  });
});
