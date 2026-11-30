/**
 * UTC date helpers used by date axes: ISO 8601 weeks (Monday–Sunday, week 1 contains the first Thursday),
 * parsing of axis values (`2026-W14`, `2026-04-06`, `2026-Q2`, `2026-04`) and calendar arithmetic.
 * All functions work on epoch milliseconds in UTC so results never depend on the host time zone.
 *
 * @packageDocumentation
 */

/** Milliseconds per day. */
export const DAY_MS = 86_400_000;
/** Milliseconds per week. */
export const WEEK_MS = 7 * DAY_MS;

/** Floors to 00:00 UTC. */
export function startOfDay(ms: number): number {
  return Math.floor(ms / DAY_MS) * DAY_MS;
}

/** Monday 00:00 UTC of the ISO week containing `ms`. */
export function startOfIsoWeek(ms: number): number {
  const day = startOfDay(ms);
  const weekday = (new Date(day).getUTCDay() + 6) % 7; // Monday = 0
  return day - weekday * DAY_MS;
}

/** ISO week-numbering year and week of `ms`. */
export function isoWeekOf(ms: number): { year: number; week: number } {
  const thursday = startOfIsoWeek(ms) + 3 * DAY_MS;
  const year = new Date(thursday).getUTCFullYear();
  const week = 1 + Math.floor((thursday - Date.UTC(year, 0, 1)) / WEEK_MS);
  return { year, week };
}

/** Monday of ISO week `week` of ISO year `year`. */
export function isoWeekStart(year: number, week: number): number {
  const jan4 = Date.UTC(year, 0, 4);
  return startOfIsoWeek(jan4) + (week - 1) * WEEK_MS;
}

/** Number of ISO weeks in `year` (52 or 53). */
export function isoWeeksInYear(year: number): number {
  return isoWeekOf(Date.UTC(year, 11, 28)).week;
}

/** Formats an ISO week key `YYYY-Www`. */
export function isoWeekKey(ms: number): string {
  const { year, week } = isoWeekOf(ms);
  return `${year}-W${String(week).padStart(2, '0')}`;
}

const WEEK_RE = /^(\d{4})-?W(\d{1,2})$/i;
const DATE_RE = /^(\d{4})-(\d{2})(?:-(\d{2}))?(?:[T ](\d{2}):(\d{2})(?::(\d{2}))?(?:\.\d+)?Z?)?$/;
const QUARTER_RE = /^(\d{4})-?Q([1-4])$/i;

/** True when `s` is an ISO week key like `2026-W14`. */
export function isIsoWeekKey(s: string): boolean {
  const m = WEEK_RE.exec(s);
  return m !== null && Number(m[2]) >= 1 && Number(m[2]) <= 53;
}

/**
 * Parses a date-like axis value to epoch ms (UTC): ISO week keys map to their Monday, `YYYY-Qn` to the first day
 * of the quarter, `YYYY-MM` to the first of the month. Numbers pass through. Returns `null` when not a date.
 */
export function parseDateValue(value: unknown): number | null {
  if (typeof value === 'number') return Number.isFinite(value) ? value : null;
  if (value instanceof Date) return value.getTime();
  if (typeof value !== 'string') return null;
  const s = value.trim();
  let m = WEEK_RE.exec(s);
  if (m) {
    const week = Number(m[2]);
    return week >= 1 && week <= 53 ? isoWeekStart(Number(m[1]), week) : null;
  }
  m = QUARTER_RE.exec(s);
  if (m) return Date.UTC(Number(m[1]), (Number(m[2]) - 1) * 3, 1);
  m = DATE_RE.exec(s);
  if (m) {
    return Date.UTC(
      Number(m[1]),
      Number(m[2]) - 1,
      m[3] ? Number(m[3]) : 1,
      m[4] ? Number(m[4]) : 0,
      m[5] ? Number(m[5]) : 0,
      m[6] ? Number(m[6]) : 0,
    );
  }
  return null;
}

/** Adds `n` calendar months (UTC), clamping the day of month. */
export function addMonths(ms: number, n: number): number {
  const d = new Date(ms);
  const y = d.getUTCFullYear();
  const mo = d.getUTCMonth() + n;
  const target = new Date(Date.UTC(y, mo, 1));
  const lastDay = new Date(Date.UTC(target.getUTCFullYear(), target.getUTCMonth() + 1, 0)).getUTCDate();
  return Date.UTC(target.getUTCFullYear(), target.getUTCMonth(), Math.min(d.getUTCDate(), lastDay), d.getUTCHours());
}

/** Start of the month / quarter / year containing `ms`. */
export function startOfMonth(ms: number): number {
  const d = new Date(ms);
  return Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), 1);
}

/** Start of the quarter containing `ms`. */
export function startOfQuarter(ms: number): number {
  const d = new Date(ms);
  return Date.UTC(d.getUTCFullYear(), Math.floor(d.getUTCMonth() / 3) * 3, 1);
}

/** Start of the year containing `ms`. */
export function startOfYear(ms: number): number {
  return Date.UTC(new Date(ms).getUTCFullYear(), 0, 1);
}
