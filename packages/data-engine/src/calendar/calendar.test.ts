import { describe, expect, it } from 'vitest';
import fc from 'fast-check';
import {
  addWeeks,
  buildDimWeek,
  defaultReportCalendar,
  excelSerialToUtcMs,
  isoDateToSerial,
  isoDateToUtcMs,
  isoWeekKey,
  isoWeekOfUtcMs,
  parseDateText,
  parseIsoWeekKey,
  parseReportWeekLabel,
  ReportCalendar,
  reportLabelOfWeek,
  serial1904To1900,
  serialDay,
  serialToIsoDate,
  serialToIsoDateTime,
  utcMsToExcelSerial,
  weekKeyOfIsoDate,
  weekKeyOfSerial,
  weekMonday,
  weekMondaySerial,
  weekMonth,
  weekQuarter,
  weekRange,
  weeksBetween,
  weeksInIsoYear,
  weeksOfQuarter,
  weekSunday,
  monthKeyOfUtcMs,
  quarterKeyOfUtcMs,
  dimWeekRow,
} from './index';

describe('Excel serial dates', () => {
  it('maps the data dictionary examples', () => {
    expect(serialToIsoDate(46341)).toBe('2026-11-15');
    expect(serialToIsoDate(46342)).toBe('2026-11-16');
    expect(serialToIsoDate(46342.25)).toBe('2026-11-16');
    expect(serialToIsoDate(46384)).toBe('2026-12-28');
    expect(isoDateToSerial('2026-11-15')).toBe(46341);
    expect(serialToIsoDate(1)).toBe('1900-01-01');
    expect(serialToIsoDate(59)).toBe('1900-02-28');
    expect(serialToIsoDate(60)).toBe('1900-03-01');
    expect(serialToIsoDate(61)).toBe('1900-03-01');
    expect(utcMsToExcelSerial(Date.UTC(1900, 0, 1))).toBe(1);
  });

  it('keeps time-of-day fractions', () => {
    expect(serialToIsoDateTime(46342.25)).toBe('2026-11-16T06:00');
    expect(serialToIsoDateTime(46342 + 14.5 / 24)).toBe('2026-11-16T14:30');
    expect(serialToIsoDateTime(46341)).toBe('2026-11-15');
    expect(excelSerialToUtcMs(46342.25)).toBe(Date.UTC(2026, 10, 16, 6, 0));
    expect(serialDay(46342.604166)).toBe(46342);
  });

  it('supports the 1904 date system', () => {
    expect(serialToIsoDate(0, true)).toBe('1904-01-01');
    expect(serial1904To1900(0)).toBe(1462);
    expect(serialToIsoDate(serial1904To1900(44879))).toBe(serialToIsoDate(44879, true));
    expect(utcMsToExcelSerial(Date.UTC(1904, 0, 2), true)).toBe(1);
  });

  it('parses source date texts', () => {
    expect(parseDateText('1/6/2026')).toBe(isoDateToSerial('2026-01-06'));
    expect(parseDateText('11/11/2026')).toBe(isoDateToSerial('2026-11-11'));
    expect(parseDateText('2026-11-16')).toBe(46342);
    expect(parseDateText('2026-11-16T06:00')).toBe(46342.25);
    expect(parseDateText('2026-11-16 14:30:00')).toBeCloseTo(46342 + 14.5 / 24, 9);
    expect(parseDateText('')).toBeNull();
    expect(parseDateText('2/30/2026')).toBeNull();
    expect(parseDateText('2026-02-30')).toBeNull();
    expect(parseDateText('soon')).toBeNull();
    expect(() => isoDateToUtcMs('2026/01/01')).toThrow();
    expect(() => isoDateToUtcMs('2026-13-01')).toThrow();
  });

  it('round-trips serial ⇄ ISO date (property)', () => {
    fc.assert(
      fc.property(fc.integer({ min: 61, max: 120000 }), (s) => {
        expect(isoDateToSerial(serialToIsoDate(s))).toBe(s);
      }),
    );
  });
});

describe('ISO weeks', () => {
  it('handles the spec examples and 53-week years', () => {
    expect(weekMonday('2027-W01')).toBe('2027-01-04');
    expect(weekSunday('2027-W01')).toBe('2027-01-10');
    expect(weekMonday('2026-W53')).toBe('2026-12-28');
    expect(weekSunday('2026-W53')).toBe('2027-01-03');
    expect(weekKeyOfIsoDate('2027-01-03')).toBe('2026-W53');
    expect(weekKeyOfIsoDate('2027-01-04')).toBe('2027-W01');
    expect(weekKeyOfIsoDate('2020-12-31')).toBe('2020-W53');
    expect(weekKeyOfIsoDate('2021-01-03')).toBe('2020-W53');
    expect(weekKeyOfIsoDate('2021-01-04')).toBe('2021-W01');
    expect(weekKeyOfIsoDate('2025-12-29')).toBe('2026-W01');
    expect(weekKeyOfIsoDate('2025-12-22')).toBe('2025-W52');
    expect(weekKeyOfIsoDate('2008-12-29')).toBe('2009-W01');
    expect(weekKeyOfSerial(46342.25)).toBe('2026-W47');
    expect(weekKeyOfSerial(46341)).toBe('2026-W46');
    for (const y of [2015, 2020, 2026, 2032, 2037]) expect(weeksInIsoYear(y)).toBe(53);
    for (const y of [2021, 2024, 2025, 2027, 2028]) expect(weeksInIsoYear(y)).toBe(52);
  });

  it('validates week keys', () => {
    expect(parseIsoWeekKey('2026-W53')).toEqual({ isoYear: 2026, week: 53 });
    expect(parseIsoWeekKey('2027-W53')).toBeNull();
    expect(parseIsoWeekKey('2027-W00')).toBeNull();
    expect(parseIsoWeekKey('2027W01')).toBeNull();
    expect(() => isoWeekKey(2027, 53)).toThrow();
    expect(() => weekMonday('nope')).toThrow();
  });

  it('adds and counts weeks across year boundaries', () => {
    expect(addWeeks('2026-W52', 1)).toBe('2026-W53');
    expect(addWeeks('2026-W53', 1)).toBe('2027-W01');
    expect(addWeeks('2027-W01', -1)).toBe('2026-W53');
    expect(addWeeks('2025-W52', 1)).toBe('2026-W01');
    expect(weeksBetween('2025-W52', '2026-W45')).toBe(45);
    expect(weekRange('2026-W52', '2027-W02')).toEqual([
      '2026-W52',
      '2026-W53',
      '2027-W01',
      '2027-W02',
    ]);
    expect(weekRange('2027-W02', '2027-W01')).toEqual([]);
    expect(weekMondaySerial('2026-W47')).toBe(46342);
  });

  it('assigns months and quarters by the Thursday', () => {
    // 2026-W53 Thursday = 31 Dec 2026
    expect(weekQuarter('2026-W53')).toEqual({ quarter: 4, quarterKey: '2026-Q4' });
    expect(weekMonth('2026-W53')).toEqual({ month: 12, monthKey: '2026-12' });
    // 2026-W01 Thursday = 1 Jan 2026
    expect(weekQuarter('2026-W01')).toEqual({ quarter: 1, quarterKey: '2026-Q1' });
    // 2026-W14: Mon 30 Mar, Thu 2 Apr → Q2
    expect(weekQuarter('2026-W14').quarterKey).toBe('2026-Q2');
    expect(weekMonth('2026-W14').monthKey).toBe('2026-04');
    const q4 = weeksOfQuarter('2026-Q4');
    expect(q4[0]).toBe('2026-W40');
    expect(q4[q4.length - 1]).toBe('2026-W53');
    expect(weeksOfQuarter('2027-Q1')[0]).toBe('2027-W01');
    expect(() => weeksOfQuarter('2027-Q5')).toThrow();
    expect(monthKeyOfUtcMs(Date.UTC(2026, 0, 31))).toBe('2026-01');
    expect(quarterKeyOfUtcMs(Date.UTC(2026, 6, 1))).toBe('2026-Q3');
  });

  it('round-trips weeks (property)', () => {
    fc.assert(
      fc.property(
        fc.integer({ min: Date.UTC(1990, 0, 1) / 864e5, max: Date.UTC(2100, 0, 1) / 864e5 }),
        (day) => {
          const ms = day * 864e5;
          const { isoYear, week } = isoWeekOfUtcMs(ms);
          const key = isoWeekKey(isoYear, week);
          expect(parseIsoWeekKey(key)).toEqual({ isoYear, week });
          const monday = isoDateToUtcMs(weekMonday(key));
          expect(ms - monday).toBeGreaterThanOrEqual(0);
          expect(ms - monday).toBeLessThan(7 * 864e5);
          expect(addWeeks(addWeeks(key, 7), -7)).toBe(key);
          expect(weeksBetween(key, addWeeks(key, 60))).toBe(60);
        },
      ),
    );
  });
});

describe('report calendar', () => {
  it('parses report week labels', () => {
    expect(parseReportWeekLabel('2552 - 2601')).toEqual(['2025-W52', '2026-W01']);
    expect(parseReportWeekLabel('2645')).toEqual(['2026-W45']);
    expect(parseReportWeekLabel('2653')).toEqual(['2026-W53']);
    expect(parseReportWeekLabel('2753')).toBeNull();
    expect(parseReportWeekLabel('W45')).toBeNull();
    expect(parseReportWeekLabel('2601 - 2602 - 2603')).toBeNull();
    expect(reportLabelOfWeek('2026-W07')).toBe('2607');
  });

  it('provides the default calendar (report 1 = 2025-W52 + 2026-W01)', () => {
    const cal = defaultReportCalendar();
    expect(cal.source).toBe('default');
    expect(cal.isoWeeksOf(1)).toEqual(['2025-W52', '2026-W01']);
    expect(cal.isoWeekOf(1)).toBe('2026-W01');
    expect(cal.isoWeekOf(45)).toBe('2026-W45');
    expect(cal.isoWeekOf(53)).toBe('2026-W53');
    expect(cal.isoWeekOf(54)).toBe('2027-W01');
    expect(cal.reportOfWeek('2025-W52')).toBe(1);
    expect(cal.reportOfWeek('2026-W01')).toBe(1);
    expect(cal.periodEnd(1)).toBe('2026-01-04');
    expect(cal.reportDate(1)).toBeNull();
    expect(cal.entry(2)?.reportWeekLabel).toBe('2602');
  });

  it('extrapolates around and inside known entries', () => {
    const ref = { fileName: 'x', sheet: 'y' };
    const cal = new ReportCalendar(
      [
        {
          reportIndex: 3,
          reportWeekLabel: '2603',
          isoWeeks: ['2026-W03'],
          reportDate: '2026-01-20',
          sourceRef: ref,
        },
        {
          reportIndex: 6,
          reportWeekLabel: '2606',
          isoWeeks: ['2026-W06'],
          reportDate: null,
          sourceRef: ref,
        },
      ],
      'side-table',
    );
    expect(cal.isoWeekOf(1)).toBe('2026-W01');
    expect(cal.isoWeekOf(4)).toBe('2026-W04');
    expect(cal.isoWeekOf(8)).toBe('2026-W08');
    expect(cal.reportDate(3)).toBe('2026-01-20');
    expect(new ReportCalendar([], 'default').isoWeekOf(1)).toBeUndefined();
  });

  it('builds dim_week with gaps filled and report joins', () => {
    const cal = defaultReportCalendar();
    const rows = buildDimWeek(['2026-W02', '2025-W51', 'bad'], cal);
    expect(rows.map((r) => r.key)).toEqual(['2025-W51', '2025-W52', '2026-W01', '2026-W02']);
    expect(rows[0]!.reportIndex).toBeUndefined();
    expect(rows[1]!.reportIndex).toBe(1);
    expect(rows[2]!.reportLabel).toBe('2552 - 2601');
    expect(rows[3]).toMatchObject({
      isoYear: 2026,
      isoWeek: 2,
      monday: '2026-01-05',
      sunday: '2026-01-11',
      quarterKey: '2026-Q1',
      monthKey: '2026-01',
    });
    expect(buildDimWeek([])).toEqual([]);
    expect(() => dimWeekRow('x')).toThrow();
  });
});
