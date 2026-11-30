import { describe, expect, it } from 'vitest';
import {
  bellBounds,
  curveCdf,
  curveWeights,
  firstQuarter,
  lastQuarter,
  spreadShares,
} from './demand';
import { MAX_DATE_SERIAL, dateSerial, eomonth } from './excel';
import { buildQuarters } from './quarters';

const ps = dateSerial(2026, 11, 16);
const qs = buildQuarters(ps);
const d = dateSerial;

describe('calendar-day spreading', () => {
  it('spreads over calendar days including weekends, finish day inclusive, time of day dropped', () => {
    // 29-Dec-2026 06:00 .. 03-Jan-2027 14:30 = 6 calendar days: 3 in Q4 2026, 3 in Q1 2027
    const sh = spreadShares(d(2026, 12, 29) + 0.25, d(2027, 1, 3) + 0.6041667, MAX_DATE_SERIAL, qs);
    expect(sh[0]).toBeCloseTo(0.5, 12);
    expect(sh[1]).toBeCloseTo(0.5, 12);
    expect(sh.slice(2).every((x) => x === 0)).toBe(true);
  });

  it('a zero-duration row puts all hours on its day', () => {
    const sh = spreadShares(d(2027, 2, 10) + 0.25, d(2027, 2, 10) + 0.6, MAX_DATE_SERIAL, qs);
    expect(sh[1]).toBe(1);
  });

  it('milestone clips the window and re-spreads evenly over [start, milestone month end]', () => {
    const cap = eomonth(d(2027, 3, 15));
    // 22-Mar-2027 .. 30-Apr-2027 clipped to 22..31 Mar: all in Q1 2027
    const sh = spreadShares(d(2027, 3, 22), d(2027, 4, 30), cap, qs);
    expect(sh[1]).toBe(1);
    // 25-Dec-2026 .. 30-Apr-2027 clipped to 31-Mar: 7 days in Q4, 90 in Q1
    const sh2 = spreadShares(d(2026, 12, 25), d(2027, 4, 30), cap, qs);
    expect(sh2[0]).toBeCloseTo(7 / 97, 12);
    expect(sh2[1]).toBeCloseTo(90 / 97, 12);
  });

  it('work starting after the milestone month lands on its last day', () => {
    const cap = eomonth(d(2027, 3, 1));
    const sh = spreadShares(d(2027, 8, 1), d(2027, 9, 1), cap, qs);
    expect(sh[1]).toBe(1);
  });

  it('hours dated after quarter 12 start fall into quarter 12 (open-ended)', () => {
    const sh = spreadShares(d(2029, 9, 1), d(2031, 1, 1), MAX_DATE_SERIAL, qs);
    expect(sh[11]).toBeCloseTo(1, 12);
  });

  it('hours before the first plan quarter are lost (flagged by data check 6)', () => {
    const sh = spreadShares(d(2026, 9, 1), d(2026, 9, 30), MAX_DATE_SERIAL, qs);
    expect(sh.reduce((a, b) => a + b, 0)).toBe(0);
    // blank dates (0) with remaining hours: window [0, 0] → dropped
    expect(spreadShares(0, 0, MAX_DATE_SERIAL, qs).reduce((a, b) => a + b, 0)).toBe(0);
  });

  it('finish before start is treated as zero duration on the start day (never divides by ≤ 0)', () => {
    const sh = spreadShares(d(2027, 5, 10), d(2027, 5, 1), MAX_DATE_SERIAL, qs);
    expect(sh[2]).toBe(1);
  });
});

describe('first / last quarter', () => {
  it('finds the quarters with > 0.5 h', () => {
    const row = [0, 0.4, 10, 0, 5, 0.6, 0, 0, 0, 0, 0, 0];
    expect(firstQuarter(row)).toBe(3);
    expect(lastQuarter(row)).toBe(6);
  });
  it('total < 0.5 → 1 / 1; no single quarter > 0.5 → 13 / 0', () => {
    expect(firstQuarter(new Array(12).fill(0))).toBe(1);
    expect(lastQuarter(new Array(12).fill(0))).toBe(1);
    const thin = new Array(12).fill(0.3);
    expect(firstQuarter(thin)).toBe(13);
    expect(lastQuarter(thin)).toBe(0);
  });
});

describe('curves (by quarter index)', () => {
  const sum = (xs: number[]) => xs.reduce((a, b) => a + b, 0);

  it('Flat spreads evenly between B and D and sums to 1', () => {
    const w = curveWeights(2, 5, curveCdf('flat', 0.2))!;
    expect(w.slice(1, 5).every((x) => Math.abs(x - 0.25) < 1e-12)).toBe(true);
    expect(w[0]).toBe(0);
    expect(w[5]).toBe(0);
    expect(sum(w)).toBeCloseTo(1, 12);
  });

  it('Front-loaded F = 1 − (1 − x)², Back-loaded F = x²', () => {
    const f = curveWeights(1, 2, curveCdf('frontLoaded', 0.2))!;
    expect(f[0]).toBeCloseTo(0.75, 12);
    expect(f[1]).toBeCloseTo(0.25, 12);
    const b = curveWeights(1, 2, curveCdf('backLoaded', 0.2))!;
    expect(b[0]).toBeCloseTo(0.25, 12);
    expect(b[1]).toBeCloseTo(0.75, 12);
  });

  it('Bell is normalised by Φ(±0.5/σ) and symmetric', () => {
    const { lo, hi } = bellBounds(0.2);
    expect(lo).toBeCloseTo(0.006209665325776133, 15);
    expect(hi).toBeCloseTo(0.9937903346742238, 15);
    const w = curveWeights(1, 4, curveCdf('bell', 0.2))!;
    expect(sum(w)).toBeCloseTo(1, 12);
    expect(w[0]).toBeCloseTo(w[3]!, 12);
    expect(w[1]).toBeGreaterThan(w[0]!);
    // a non-positive sigma is guarded (schema requires > 0)
    expect(sum(curveWeights(1, 3, curveCdf('bell', 0))!)).toBeCloseTo(1, 9);
  });

  it('an empty window returns null', () => {
    expect(curveWeights(13, 0, curveCdf('flat', 0.2))).toBeNull();
  });
});
