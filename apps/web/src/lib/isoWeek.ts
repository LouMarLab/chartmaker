/**
 * ISO 8601 week helpers for the UI (week-range presets, brush, labels). Weeks run Monday–Sunday; the ISO year is the
 * year of the week's Thursday, so week 53 exists in long years (2026-W53 = 28 Dec 2026 … 3 Jan 2027).
 *
 * TODO(integration): data-engine's calendar is merged; these UI helpers mirror it (same W53 rules, covered by
 * isoWeek.test.ts) and could be replaced by its exports to keep one implementation.
 */

const DAY = 86_400_000;

/** `{ year, week }` of an ISO week. */
export interface IsoWeekParts {
  year: number;
  week: number;
}

/** UTC midnight of a calendar date. */
export function utcDate(y: number, m: number, d: number): Date {
  return new Date(Date.UTC(y, m - 1, d));
}

/** ISO week of a date (UTC). */
export function isoWeekOf(date: Date): IsoWeekParts {
  const d = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()));
  const dow = d.getUTCDay() || 7; // Mon = 1 … Sun = 7
  d.setUTCDate(d.getUTCDate() + 4 - dow); // Thursday of this week
  const year = d.getUTCFullYear();
  const jan1 = Date.UTC(year, 0, 1);
  const week = Math.floor((d.getTime() - jan1) / DAY / 7) + 1;
  return { year, week };
}

/** Number of ISO weeks in an ISO year (52 or 53). */
export function weeksInYear(year: number): 52 | 53 {
  // A year has 53 weeks when 28 December falls in week 53.
  return isoWeekOf(utcDate(year, 12, 28)).week === 53 ? 53 : 52;
}

/** `YYYY-Www` key. */
export function weekKey(year: number, week: number): string {
  return `${year}-W${String(week).padStart(2, '0')}`;
}

/** Parses a `YYYY-Www` key (null when invalid or the week does not exist in that year). */
export function parseWeekKey(key: string): IsoWeekParts | null {
  const m = /^(\d{4})-W(\d{2})$/.exec(key);
  if (!m) return null;
  const year = Number(m[1]);
  const week = Number(m[2]);
  if (week < 1 || week > weeksInYear(year)) return null;
  return { year, week };
}

/** Monday (UTC) of an ISO week. */
export function mondayOf(key: string): Date {
  const p = parseWeekKey(key);
  if (!p) throw new RangeError(`Invalid ISO week key: ${key}`);
  const jan4 = utcDate(p.year, 1, 4);
  const jan4Dow = jan4.getUTCDay() || 7;
  const week1Monday = jan4.getTime() - (jan4Dow - 1) * DAY;
  return new Date(week1Monday + (p.week - 1) * 7 * DAY);
}

/** Sunday (UTC) of an ISO week. */
export function sundayOf(key: string): Date {
  return new Date(mondayOf(key).getTime() + 6 * DAY);
}

/** Week key of a date. */
export function weekKeyOf(date: Date): string {
  const p = isoWeekOf(date);
  return weekKey(p.year, p.week);
}

/** Adds `n` weeks (may be negative). */
export function addWeeks(key: string, n: number): string {
  return weekKeyOf(new Date(mondayOf(key).getTime() + n * 7 * DAY));
}

/** Compares two week keys (keys sort lexicographically). */
export function compareWeeks(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

/** Inclusive list of week keys from `from` to `to`. */
export function weekRange(from: string, to: string): string[] {
  if (compareWeeks(from, to) > 0) return [];
  const out: string[] = [];
  let k = from;
  for (let guard = 0; guard < 2000 && compareWeeks(k, to) <= 0; guard++) {
    out.push(k);
    k = addWeeks(k, 1);
  }
  return out;
}

/** Weeks between two keys (to − from). */
export function weeksBetween(from: string, to: string): number {
  return Math.round((mondayOf(to).getTime() - mondayOf(from).getTime()) / (7 * DAY));
}

/** Quarter key `YYYY-Qn` of a week (quarter of its Thursday). */
export function quarterOfWeek(key: string): string {
  const thu = new Date(mondayOf(key).getTime() + 3 * DAY);
  return `${thu.getUTCFullYear()}-Q${Math.floor(thu.getUTCMonth() / 3) + 1}`;
}

/** First and last ISO week whose Thursday falls in the quarter `YYYY-Qn`. */
export function quarterWeeks(quarter: string): { from: string; to: string } {
  const m = /^(\d{4})-Q([1-4])$/.exec(quarter);
  if (!m) throw new RangeError(`Invalid quarter: ${quarter}`);
  const y = Number(m[1]);
  const q = Number(m[2]);
  const first = utcDate(y, (q - 1) * 3 + 1, 1);
  const last = new Date(utcDate(q === 4 ? y + 1 : y, q === 4 ? 1 : q * 3 + 1, 1).getTime() - DAY);
  // Week containing the first Thursday on/after the quarter start.
  const firstThu = new Date(first.getTime() + ((4 - (first.getUTCDay() || 7) + 7) % 7) * DAY);
  const lastThu = new Date(last.getTime() - (((last.getUTCDay() || 7) - 4 + 7) % 7) * DAY);
  return { from: weekKeyOf(firstThu), to: weekKeyOf(lastThu) };
}

/** `dd Mon yyyy` of a UTC date. */
export function formatDay(d: Date): string {
  const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  return `${d.getUTCDate()} ${months[d.getUTCMonth()]} ${d.getUTCFullYear()}`;
}

/** Human label `W45 2026 (2 Nov – 8 Nov 2026)`. */
export function describeWeek(key: string): string {
  const p = parseWeekKey(key);
  if (!p) return key;
  return `W${String(p.week).padStart(2, '0')} ${p.year} (${formatDay(mondayOf(key))} – ${formatDay(sundayOf(key))})`;
}
