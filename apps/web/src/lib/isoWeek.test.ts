import { describe, expect, it } from 'vitest';
import { addWeeks, describeWeek, isoWeekOf, mondayOf, parseWeekKey, quarterOfWeek, quarterWeeks, sundayOf, weekRange, weeksBetween, weeksInYear } from './isoWeek';

const iso = (d: Date): string => d.toISOString().slice(0, 10);

describe('ISO weeks (UI helpers)', () => {
  it('week 1 of 2027 is Mon 4 Jan – Sun 10 Jan 2027', () => {
    expect(iso(mondayOf('2027-W01'))).toBe('2027-01-04');
    expect(iso(sundayOf('2027-W01'))).toBe('2027-01-10');
  });

  it('2026 and 2020 have 53 weeks; 2027 has 52', () => {
    expect(weeksInYear(2026)).toBe(53);
    expect(weeksInYear(2020)).toBe(53);
    expect(weeksInYear(2027)).toBe(52);
    expect(iso(mondayOf('2026-W53'))).toBe('2026-12-28');
    expect(iso(sundayOf('2026-W53'))).toBe('2027-01-03');
    expect(parseWeekKey('2027-W53')).toBeNull();
  });

  it('crosses year boundaries', () => {
    expect(addWeeks('2026-W52', 1)).toBe('2026-W53');
    expect(addWeeks('2026-W53', 1)).toBe('2027-W01');
    expect(addWeeks('2027-W01', -1)).toBe('2026-W53');
    expect(isoWeekOf(new Date(Date.UTC(2025, 11, 29)))).toEqual({ year: 2026, week: 1 });
    expect(weekRange('2026-W52', '2027-W02')).toEqual(['2026-W52', '2026-W53', '2027-W01', '2027-W02']);
    expect(weeksBetween('2026-W01', '2027-W01')).toBe(53);
  });

  it('assigns quarters by the Thursday', () => {
    expect(quarterOfWeek('2026-W53')).toBe('2026-Q4');
    expect(quarterOfWeek('2027-W01')).toBe('2027-Q1');
    expect(quarterWeeks('2026-Q4')).toEqual({ from: '2026-W40', to: '2026-W53' });
  });

  it('describes a week', () => {
    expect(describeWeek('2026-W45')).toBe('W45 2026 (2 Nov 2026 – 8 Nov 2026)');
  });
});
