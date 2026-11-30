import { describe, expect, it } from 'vitest';
import {
  MAX_DATE_SERIAL,
  dateSerial,
  edate,
  eomonth,
  erfc,
  formatDdMmmYyyy,
  isoToSerial,
  networkdays,
  normCdf,
  quarterLabel,
  roundHalfAway,
  roundUp,
  serialToIso,
  serialToYmd,
  textInt,
  textOneDp,
  textPct,
  weekdayMon0,
} from './excel';

describe('Excel date serials', () => {
  it('uses the 1900 system with epoch 1899-12-30', () => {
    expect(dateSerial(2026, 11, 15)).toBe(46341);
    expect(dateSerial(2026, 11, 16)).toBe(46342);
    expect(serialToIso(46363)).toBe('2026-12-07');
    expect(serialToIso(MAX_DATE_SERIAL)).toBe('9999-12-31');
    expect(serialToYmd(46342.6041667)).toEqual({ y: 2026, m: 11, d: 16 }); // time of day dropped
  });

  it('parses ISO dates and months', () => {
    expect(isoToSerial('2026-11-16')).toBe(46342);
    expect(isoToSerial('2027-03')).toBe(dateSerial(2027, 3, 1));
    expect(isoToSerial(null)).toBeNull();
    expect(isoToSerial(undefined)).toBeNull();
    expect(isoToSerial('16/11/2026')).toBeNull();
  });

  it('EDATE clamps to the month end and EOMONTH handles leap years', () => {
    expect(serialToIso(edate(dateSerial(2027, 1, 31), 1))).toBe('2027-02-28');
    expect(serialToIso(edate(dateSerial(2028, 1, 31), 1))).toBe('2028-02-29');
    expect(serialToIso(edate(dateSerial(2026, 10, 1), 3))).toBe('2027-01-01');
    expect(serialToIso(edate(dateSerial(2026, 3, 15), -3))).toBe('2025-12-15');
    expect(serialToIso(eomonth(dateSerial(2028, 2, 3)))).toBe('2028-02-29');
    expect(serialToIso(eomonth(dateSerial(2027, 12, 31.5)))).toBe('2027-12-31');
    expect(serialToIso(eomonth(dateSerial(2027, 11, 5), 2))).toBe('2028-01-31');
  });

  it('weekday and NETWORKDAYS (Mon–Fri, inclusive, no holidays)', () => {
    expect(weekdayMon0(46342)).toBe(0); // Monday
    expect(weekdayMon0(46341)).toBe(6); // Sunday
    expect(networkdays(46342, 46342)).toBe(1);
    expect(networkdays(46341, 46341)).toBe(0);
    // 16-Nov-2026 .. 31-Dec-2026 = 34 weekdays (6.8 weeks)
    expect(networkdays(46342, dateSerial(2026, 12, 31))).toBe(34);
    expect(networkdays(dateSerial(2026, 12, 31), 46342)).toBe(-34);
    expect(networkdays(dateSerial(2027, 1, 1), dateSerial(2027, 3, 31))).toBe(64);
  });

  it('labels and TEXT(date,"dd-mmm-yyyy")', () => {
    expect(quarterLabel(46342)).toBe('Q4 2026');
    expect(quarterLabel(dateSerial(2028, 4, 1))).toBe('Q2 2028');
    expect(formatDdMmmYyyy(46341)).toBe('15-Nov-2026');
    expect(formatDdMmmYyyy(dateSerial(2027, 1, 5))).toBe('05-Jan-2027');
  });
});

describe('Excel number formats', () => {
  it('ROUND is half away from zero', () => {
    expect(roundHalfAway(2.5)).toBe(3);
    expect(roundHalfAway(-2.5)).toBe(-3);
    expect(roundHalfAway(0.4)).toBe(0);
    expect(Object.is(roundHalfAway(-0.4), 0)).toBe(true);
    expect(roundHalfAway(2.35, 1)).toBe(2.4);
  });

  it('ROUNDUP goes away from zero', () => {
    expect(roundUp(16.2)).toBe(17);
    expect(roundUp(-1.2)).toBe(-2);
    expect(roundUp(3)).toBe(3);
    expect(roundUp(0)).toBe(0);
  });

  it('TEXT formats', () => {
    expect(textInt(156197.31)).toBe('156,197');
    expect(textInt(1234567.5)).toBe('1,234,568');
    expect(textInt(-647.5)).toBe('-648');
    expect(textInt(0.2)).toBe('0');
    expect(textPct(1.094)).toBe('109%');
    expect(textPct(0.395)).toBe('40%');
    expect(textOneDp(2.356968573953169)).toBe('2.4');
    expect(textOneDp(1)).toBe('1.0');
  });
});

describe('NORMSDIST', () => {
  it('matches reference values', () => {
    expect(normCdf(0)).toBe(0.5);
    expect(normCdf(-2.5)).toBeCloseTo(0.006209665325776133, 15);
    expect(normCdf(2.5)).toBeCloseTo(0.9937903346742238, 15);
    expect(normCdf(1)).toBeCloseTo(0.8413447460685429, 15);
    expect(normCdf(-0.3)).toBeCloseTo(0.3820885778110474, 15);
    expect(normCdf(-5)).toBeCloseTo(2.866515718791939e-7, 18);
    expect(normCdf(6)).toBeCloseTo(0.9999999990134123, 15);
  });

  it('erfc tails', () => {
    expect(erfc(30)).toBe(0);
    expect(erfc(-30)).toBe(2);
    expect(erfc(0)).toBe(1);
    expect(erfc(0.3)).toBeCloseTo(0.6713732405408726, 15);
    expect(erfc(5)).toBeCloseTo(1.5374597944280349e-12, 22);
  });
});
