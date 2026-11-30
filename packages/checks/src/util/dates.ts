/**
 * Excel-serial and ISO-week helpers needed by the checks (UTC, 1900 date system, epoch 1899-12-30).
 * Day comparisons always use `Math.floor(serial)` (docs/DATA_DICTIONARY.md §1.2).
 *
 * @packageDocumentation
 */

const MS_PER_DAY = 86_400_000;
const EPOCH_MS = Date.UTC(1899, 11, 30);

/** Calendar day of a serial (drops the time of day). */
export function day(serial: number): number {
  return Math.floor(serial);
}

/** ISO date `YYYY-MM-DD` of a serial. */
export function serialToIso(serial: number): string {
  return new Date(EPOCH_MS + day(serial) * MS_PER_DAY).toISOString().slice(0, 10);
}

/** Serial (midnight) of an ISO date; `null` when the text is not a date. */
export function isoToSerial(iso: string): number | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso);
  if (!m) return null;
  return Math.round(
    (Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])) - EPOCH_MS) / MS_PER_DAY,
  );
}

/** Time of day of a serial as `HH:MM` (rounded to the minute). */
export function timeOfDay(serial: number): string {
  const minutes = Math.round((serial - Math.floor(serial)) * 1440) % 1440;
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
}

/** Weekday of a serial: 0 = Monday … 6 = Sunday. */
export function weekdayMon0(serial: number): number {
  // Serial 2 (1900-01-01) was a Monday in the 1900 system with the 1899-12-30 epoch.
  return (((day(serial) - 2) % 7) + 7) % 7;
}

/** Short English weekday name of an ISO date (`Tue`). */
export function weekdayName(iso: string): string {
  const s = isoToSerial(iso);
  return s === null
    ? ''
    : (['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'][weekdayMon0(s)] ?? '');
}

/** ISO 8601 week key `YYYY-Www` of a serial (Monday–Sunday weeks, year of the Thursday). */
export function isoWeekKeyOfSerial(serial: number): string {
  const d = day(serial);
  const thursday = d - weekdayMon0(d) + 3;
  const year = new Date(EPOCH_MS + thursday * MS_PER_DAY).getUTCFullYear();
  const jan4 = isoToSerial(`${year}-01-04`)!;
  const week1Monday = jan4 - weekdayMon0(jan4);
  const week = Math.floor((thursday - 3 - week1Monday) / 7) + 1;
  return `${year}-W${String(week).padStart(2, '0')}`;
}

/** Monday serial of an ISO week key; `null` when malformed. */
export function mondayOfIsoWeek(key: string): number | null {
  const m = /^(\d{4})-W(\d{2})$/.exec(key);
  if (!m) return null;
  const jan4 = isoToSerial(`${m[1]}-01-04`)!;
  return jan4 - weekdayMon0(jan4) + (Number(m[2]) - 1) * 7;
}

/** Last day (serial) of the month containing `serial` (Excel `EOMONTH(serial, 0)`). */
export function endOfMonth(serial: number): number {
  const d = new Date(EPOCH_MS + day(serial) * MS_PER_DAY);
  const last = Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0);
  return Math.round((last - EPOCH_MS) / MS_PER_DAY);
}
