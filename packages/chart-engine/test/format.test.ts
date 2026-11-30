import { describe, expect, it } from 'vitest';
import { autoNumberFormat, createFormatter, formatGeneral, isDateFormat } from '../src/format/number-format.js';
import {
  DAY_MS,
  addMonths,
  isIsoWeekKey,
  isoWeekKey,
  isoWeekOf,
  isoWeekStart,
  isoWeeksInYear,
  parseDateValue,
  startOfIsoWeek,
  startOfMonth,
  startOfQuarter,
  startOfYear,
} from '../src/format/dates.js';

describe('Excel number formats', () => {
  const cases: [string | undefined, number, string][] = [
    [undefined, 1234.5, '1234.5'],
    ['General', -0.25, '-0.25'],
    ['0', 1234.5, '1235'],
    ['0.0', 3.14159, '3.1'],
    ['0.00', -2, '-2.00'],
    ['#,##0', 1234567.8, '1,234,568'],
    ['#,##0.00', 1234.5, '1,234.50'],
    ['#,##0.##', 1234.5, '1,234.5'],
    ['#,##0.##', 1234, '1,234'],
    ['0%', 0.256, '26%'],
    ['0.0%', -0.0375, '-3.8%'],
    ['0.00E+00', 12345, '1.23E+04'],
    ['0.0E+00', 0.000123, '1.2E-04'],
    ['0.0E+00', 9.99, '1.0E+01'],
    ['#,##0,"k"', 12345, '12k'],
    ['#,##0,,"M"', 2_500_000, '3M'],
    ['0" h"', 12, '12 h'],
    ['$#,##0', 1500, '$1,500'],
    ['\\€#,##0.0', 2.25, '€2.3'],
    ['#,##0;(#,##0)', -1500, '(1,500)'],
    ['#,##0;-#,##0;"–"', 0, '–'],
    ['[Red]#,##0', 5, '5'],
    ['#.0', 0.5, '.5'],
    ['000', 7, '007'],
    ['0.0', -0.01, '0.0'],
    ['d3:,.2f', 1234.567, '1,234.57'],
  ];
  it.each(cases)('%s formats %d as %s', (code, value, expected) => {
    expect(createFormatter(code)(value)).toBe(expected);
  });

  it('returns empty strings for non-finite values', () => {
    expect(createFormatter('#,##0')(NaN)).toBe('');
  });

  it('General uses exponents for extreme magnitudes', () => {
    expect(formatGeneral(1.5e12)).toBe('1.5E+12');
    expect(formatGeneral(0)).toBe('0');
    expect(formatGeneral(Infinity)).toBe('Infinity');
    expect(formatGeneral(0.1 + 0.2)).toBe('0.3');
  });

  it('literal-only formats print the literal', () => {
    expect(createFormatter('"n/a"')(5)).toBe('n/a');
  });

  it('chooses automatic axis formats from the tick step', () => {
    expect(autoNumberFormat(50)).toBe('#,##0');
    expect(autoNumberFormat(0.25)).toBe('#,##0.00');
    expect(autoNumberFormat(0.5)).toBe('#,##0.0');
    expect(autoNumberFormat(0.2, true)).toBe('0%');
    expect(autoNumberFormat(0.05, true)).toBe('0%');
    expect(autoNumberFormat(0.025, true)).toBe('0.0%');
  });
});

describe('date formats', () => {
  const ms = Date.UTC(2027, 0, 4); // Monday, ISO 2027-W01
  it.each([
    ['yyyy-mm-dd', '2027-01-04'],
    ['d mmm yy', '4 Jan 27'],
    ['dddd d mmmm yyyy', 'Monday 4 January 2027'],
    ['ddd', 'Mon'],
    ['mmmmm', 'J'],
    ['"W"ww', 'W01'],
    ['"Week" w, GGGG', 'Week 1, 2027'],
    ['"Q"q yyyy', 'Q1 2027'],
    ['m/d', '1/4'],
    ['\\Www', 'W01'],
  ])('%s → %s', (code, expected) => {
    expect(createFormatter(code)(ms)).toBe(expected);
  });

  it('detects date formats', () => {
    expect(isDateFormat('d mmm')).toBe(true);
    expect(isDateFormat('"W"ww')).toBe(true);
    expect(isDateFormat('#,##0')).toBe(false);
    expect(isDateFormat('0" days"')).toBe(false);
  });
});

describe('ISO weeks (Monday–Sunday)', () => {
  it('week 1 of 2027 starts on Monday 4 January 2027', () => {
    expect(isoWeekStart(2027, 1)).toBe(Date.UTC(2027, 0, 4));
    expect(isoWeekOf(Date.UTC(2027, 0, 10))).toEqual({ year: 2027, week: 1 });
    expect(isoWeekKey(Date.UTC(2027, 0, 3))).toBe('2026-W53');
  });

  it('2026 and 2020 have 53 weeks; 2027 has 52', () => {
    expect(isoWeeksInYear(2026)).toBe(53);
    expect(isoWeeksInYear(2020)).toBe(53);
    expect(isoWeeksInYear(2027)).toBe(52);
    expect(isoWeekStart(2026, 53)).toBe(Date.UTC(2026, 11, 28));
  });

  it('handles year boundaries', () => {
    expect(isoWeekOf(Date.UTC(2024, 11, 30))).toEqual({ year: 2025, week: 1 });
    expect(isoWeekOf(Date.UTC(2021, 0, 3))).toEqual({ year: 2020, week: 53 });
    expect(startOfIsoWeek(Date.UTC(2026, 3, 12, 15))).toBe(Date.UTC(2026, 3, 6));
  });

  it('parses axis values', () => {
    expect(parseDateValue('2026-W14')).toBe(Date.UTC(2026, 2, 30));
    expect(parseDateValue('2026W14')).toBe(Date.UTC(2026, 2, 30));
    expect(parseDateValue('2026-W54')).toBeNull();
    expect(parseDateValue('2026-Q3')).toBe(Date.UTC(2026, 6, 1));
    expect(parseDateValue('2026-04')).toBe(Date.UTC(2026, 3, 1));
    expect(parseDateValue('2026-04-06')).toBe(Date.UTC(2026, 3, 6));
    expect(parseDateValue('2026-04-06T12:30:15Z')).toBe(Date.UTC(2026, 3, 6, 12, 30, 15));
    expect(parseDateValue(5)).toBe(5);
    expect(parseDateValue(NaN)).toBeNull();
    expect(parseDateValue(new Date(7))).toBe(7);
    expect(parseDateValue('team 610')).toBeNull();
    expect(parseDateValue(true)).toBeNull();
    expect(isIsoWeekKey('2026-W14')).toBe(true);
    expect(isIsoWeekKey('2026-W00')).toBe(false);
  });

  it('does calendar arithmetic in UTC', () => {
    expect(addMonths(Date.UTC(2026, 0, 31), 1)).toBe(Date.UTC(2026, 1, 28));
    expect(addMonths(Date.UTC(2026, 10, 15), 3)).toBe(Date.UTC(2027, 1, 15));
    expect(startOfMonth(Date.UTC(2026, 4, 20))).toBe(Date.UTC(2026, 4, 1));
    expect(startOfQuarter(Date.UTC(2026, 4, 20))).toBe(Date.UTC(2026, 3, 1));
    expect(startOfYear(Date.UTC(2026, 4, 20))).toBe(Date.UTC(2026, 0, 1));
    expect(DAY_MS).toBe(86_400_000);
  });
});
