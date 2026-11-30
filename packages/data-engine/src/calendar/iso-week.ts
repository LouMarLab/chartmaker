/**
 * ISO 8601 week maths (Monday–Sunday weeks; the week belongs to the ISO year of its Thursday).
 * Week keys are `YYYY-Www`. 2026 has 53 weeks (`2026-W53` = 28 Dec 2026 … 3 Jan 2027); W1 2027 =
 * 4 … 10 Jan 2027. Quarter and month of a week are those of its Thursday, so a week never belongs
 * to two quarters.
 *
 * @packageDocumentation
 */
import type { IsoDate, IsoWeekKey } from '@chartmaker/contracts';
import {
  DAY_MS,
  excelSerialToUtcMs,
  isoDateToUtcMs,
  utcMsToExcelSerial,
  utcMsToIsoDate,
} from './excel-serial';

/** Year + week number. */
export interface IsoWeekParts {
  /** ISO week-numbering year. */
  isoYear: number;
  /** Week 1…53. */
  week: number;
}

const WEEK_KEY_RE = /^(\d{4})-W(\d{2})$/;

/** Day of week with Monday = 0 … Sunday = 6. */
export function weekdayMon0(ms: number): number {
  return (new Date(ms).getUTCDay() + 6) % 7;
}

/** Number of ISO weeks (52 or 53) in an ISO year: 53 when 1 Jan is a Thursday, or a Wednesday in leap years. */
export function weeksInIsoYear(year: number): number {
  const jan1 = new Date(Date.UTC(year, 0, 1)).getUTCDay();
  const leap = (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0;
  return jan1 === 4 || (leap && jan1 === 3) ? 53 : 52;
}

/** ISO week of a UTC instant (time of day ignored). */
export function isoWeekOfUtcMs(ms: number): IsoWeekParts {
  const dayMs = Math.floor(ms / DAY_MS) * DAY_MS;
  const thu = dayMs + (3 - weekdayMon0(dayMs)) * DAY_MS;
  const isoYear = new Date(thu).getUTCFullYear();
  const week = 1 + Math.floor((thu - Date.UTC(isoYear, 0, 1)) / (7 * DAY_MS));
  return { isoYear, week };
}

/** Formats a week key `YYYY-Www`; validates the week number against the year. */
export function isoWeekKey(isoYear: number, week: number): IsoWeekKey {
  if (!Number.isInteger(week) || week < 1 || week > weeksInIsoYear(isoYear)) {
    throw new RangeError(`week ${week} does not exist in ISO year ${isoYear}`);
  }
  return `${String(isoYear).padStart(4, '0')}-W${String(week).padStart(2, '0')}`;
}

/** Parses `YYYY-Www` (validated); returns `null` for malformed or non-existent weeks. */
export function parseIsoWeekKey(key: string): IsoWeekParts | null {
  const m = WEEK_KEY_RE.exec(key);
  if (!m) return null;
  const isoYear = Number(m[1]);
  const week = Number(m[2]);
  if (week < 1 || week > weeksInIsoYear(isoYear)) return null;
  return { isoYear, week };
}

function mustParse(key: IsoWeekKey): IsoWeekParts {
  const p = parseIsoWeekKey(key);
  if (!p) throw new RangeError(`not an ISO week key: ${key}`);
  return p;
}

/** UTC ms of the Monday 00:00 of an ISO week. */
export function isoWeekMondayUtcMs(isoYear: number, week: number): number {
  const jan4 = Date.UTC(isoYear, 0, 4);
  const mondayW1 = jan4 - weekdayMon0(jan4) * DAY_MS;
  return mondayW1 + (week - 1) * 7 * DAY_MS;
}

/** Week key of a UTC instant. */
export function weekKeyOfUtcMs(ms: number): IsoWeekKey {
  const p = isoWeekOfUtcMs(ms);
  return isoWeekKey(p.isoYear, p.week);
}

/** Week key of an Excel serial (1900 system unless `date1904`). */
export function weekKeyOfSerial(serial: number, date1904 = false): IsoWeekKey {
  return weekKeyOfUtcMs(excelSerialToUtcMs(Math.floor(serial), date1904));
}

/** Week key of an ISO date. */
export function weekKeyOfIsoDate(date: IsoDate): IsoWeekKey {
  return weekKeyOfUtcMs(isoDateToUtcMs(date));
}

/** Monday of a week as `YYYY-MM-DD`. */
export function weekMonday(key: IsoWeekKey): IsoDate {
  const p = mustParse(key);
  return utcMsToIsoDate(isoWeekMondayUtcMs(p.isoYear, p.week));
}

/** Sunday of a week as `YYYY-MM-DD`. */
export function weekSunday(key: IsoWeekKey): IsoDate {
  const p = mustParse(key);
  return utcMsToIsoDate(isoWeekMondayUtcMs(p.isoYear, p.week) + 6 * DAY_MS);
}

/** Thursday of a week (UTC ms) – decides the ISO year, the month and the quarter. */
export function weekThursdayUtcMs(key: IsoWeekKey): number {
  const p = mustParse(key);
  return isoWeekMondayUtcMs(p.isoYear, p.week) + 3 * DAY_MS;
}

/** Excel serial of the Monday of a week. */
export function weekMondaySerial(key: IsoWeekKey): number {
  const p = mustParse(key);
  return Math.round(utcMsToExcelSerial(isoWeekMondayUtcMs(p.isoYear, p.week)));
}

/** Adds `n` weeks (may be negative). */
export function addWeeks(key: IsoWeekKey, n: number): IsoWeekKey {
  const p = mustParse(key);
  return weekKeyOfUtcMs(isoWeekMondayUtcMs(p.isoYear, p.week) + n * 7 * DAY_MS);
}

/** Signed number of weeks from `a` to `b` (`b − a`). */
export function weeksBetween(a: IsoWeekKey, b: IsoWeekKey): number {
  const pa = mustParse(a);
  const pb = mustParse(b);
  return Math.round(
    (isoWeekMondayUtcMs(pb.isoYear, pb.week) - isoWeekMondayUtcMs(pa.isoYear, pa.week)) /
      (7 * DAY_MS),
  );
}

/** Every week from `from` to `to` inclusive (empty when `to < from`). */
export function weekRange(from: IsoWeekKey, to: IsoWeekKey): IsoWeekKey[] {
  const n = weeksBetween(from, to);
  const out: IsoWeekKey[] = [];
  for (let i = 0; i <= n; i++) out.push(addWeeks(from, i));
  return out;
}

/** Month 1…12 and `YYYY-MM` key of a week's Thursday. */
export function weekMonth(key: IsoWeekKey): { month: number; monthKey: string } {
  const d = new Date(weekThursdayUtcMs(key));
  const month = d.getUTCMonth() + 1;
  return { month, monthKey: `${d.getUTCFullYear()}-${String(month).padStart(2, '0')}` };
}

/** Quarter 1…4 and `YYYY-Qn` key of a week's Thursday. */
export function weekQuarter(key: IsoWeekKey): { quarter: number; quarterKey: string } {
  const d = new Date(weekThursdayUtcMs(key));
  const quarter = Math.floor(d.getUTCMonth() / 3) + 1;
  return { quarter, quarterKey: `${d.getUTCFullYear()}-Q${quarter}` };
}

/** Month key `YYYY-MM` of a UTC instant (for date fields, not weeks). */
export function monthKeyOfUtcMs(ms: number): string {
  const d = new Date(ms);
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`;
}

/** Quarter key `YYYY-Qn` of a UTC instant (for date fields, not weeks). */
export function quarterKeyOfUtcMs(ms: number): string {
  const d = new Date(ms);
  return `${d.getUTCFullYear()}-Q${Math.floor(d.getUTCMonth() / 3) + 1}`;
}

/** ISO weeks whose Thursday lies in quarter `YYYY-Qn`. */
export function weeksOfQuarter(quarterKey: string): IsoWeekKey[] {
  const m = /^(\d{4})-Q([1-4])$/.exec(quarterKey);
  if (!m) throw new RangeError(`not a quarter key: ${quarterKey}`);
  const y = Number(m[1]);
  const q = Number(m[2]);
  const first = weekKeyOfUtcMs(Date.UTC(y, (q - 1) * 3, 1));
  const last = weekKeyOfUtcMs(Date.UTC(y, q * 3, 0));
  return weekRange(first, last).filter((w) => weekQuarter(w).quarterKey === quarterKey);
}
