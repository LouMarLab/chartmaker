import { describe, expect, it } from 'vitest';
import { MAX_DATE_SERIAL, dateSerial } from './excel';
import {
  NQ,
  buildQuarters,
  finishLabel,
  quarterNumber,
  quarterStartOf,
  targetQuarterIndex,
} from './quarters';

describe('plan quarters', () => {
  const qs = buildQuarters(dateSerial(2026, 11, 16));

  it('quarter 1 is the calendar quarter containing the plan start; 12 quarters', () => {
    expect(qs).toHaveLength(NQ);
    expect(qs[0]!.startIso).toBe('2026-10-01');
    expect(qs.map((q) => q.label)).toEqual([
      'Q4 2026',
      'Q1 2027',
      'Q2 2027',
      'Q3 2027',
      'Q4 2027',
      'Q1 2028',
      'Q2 2028',
      'Q3 2028',
      'Q4 2028',
      'Q1 2029',
      'Q2 2029',
      'Q3 2029',
    ]);
    expect(qs[11]!.next).toBe(MAX_DATE_SERIAL); // open-ended
    expect(qs[0]!.next).toBe(dateSerial(2027, 1, 1));
  });

  it('working weeks = weekdays on/after plan start ÷ 5 (golden)', () => {
    expect(qs.map((q) => q.workingWeeks)).toEqual([
      6.8, 12.8, 13, 13.2, 13.2, 13, 13, 13, 13, 13, 13, 13,
    ]);
  });

  it('a plan start on the last weekend of a quarter gives quarter 1 zero working weeks', () => {
    const z = buildQuarters(dateSerial(2028, 12, 30)); // Saturday; Q4 2028 ends Sunday 31-Dec
    expect(z[0]!.label).toBe('Q4 2028');
    expect(z[0]!.workingWeeks).toBe(0);
  });

  it('quarter numbers and target clamping', () => {
    const ps = dateSerial(2026, 11, 16);
    expect(quarterStartOf(ps)).toBe(dateSerial(2026, 10, 1));
    expect(quarterNumber(dateSerial(2028, 4, 30), ps)).toBe(7);
    expect(targetQuarterIndex(dateSerial(2028, 4, 30), ps)).toBe(7);
    expect(targetQuarterIndex(dateSerial(2025, 1, 1), ps)).toBe(1); // before plan start
    expect(targetQuarterIndex(dateSerial(2035, 1, 1), ps)).toBe(12); // after quarter 12
  });

  it('finish labels', () => {
    expect(finishLabel(0, qs)).toBe('');
    expect(finishLabel(2, qs)).toBe('Q1 2027');
    expect(finishLabel(13, qs)).toBe('After Q3 2029');
  });
});
