/**
 * Excel serial date ⇄ UTC conversions (1900 and 1904 date systems).
 *
 * All arithmetic is done in UTC milliseconds; no local time zone is ever involved.
 * In the 1900 system the epoch is 1899-12-30 for serials ≥ 61 (serial 1 = 1900-01-01; serial 60 is
 * Lotus' fictitious 29-Feb-1900 and is mapped to 1900-03-01). In the 1904 system the epoch is 1904-01-01.
 *
 * @packageDocumentation
 */
import type { ExcelSerial, IsoDate } from '@chartmaker/contracts';

/** Milliseconds per day. */
export const DAY_MS = 86_400_000;

const EPOCH_1900 = Date.UTC(1899, 11, 30);
const EPOCH_1904 = Date.UTC(1904, 0, 1);
/** Offset in days between the two date systems (1904 serial + 1462 = 1900 serial). */
export const DATE1904_OFFSET_DAYS = 1462;

/**
 * Excel serial → UTC milliseconds. Fractions are times of day (rounded to the millisecond to absorb
 * floating-point drift). Serials 1–59 of the 1900 system are shifted by one day (Excel's leap-year bug);
 * serial 60 (the non-existent 29-Feb-1900) maps to 1900-03-01. Never observed in the source files.
 */
export function excelSerialToUtcMs(serial: number, date1904 = false): number {
  if (date1904) return EPOCH_1904 + Math.round(serial * DAY_MS);
  if (serial < 60) return Date.UTC(1899, 11, 31) + Math.round(serial * DAY_MS);
  if (serial < 61) return Date.UTC(1900, 2, 1) + Math.round((serial - 60) * DAY_MS);
  return EPOCH_1900 + Math.round(serial * DAY_MS);
}

/** UTC milliseconds → Excel serial (inverse of {@link excelSerialToUtcMs} for dates ≥ 1900-03-01). */
export function utcMsToExcelSerial(ms: number, date1904 = false): ExcelSerial {
  if (date1904) return (ms - EPOCH_1904) / DAY_MS;
  if (ms < Date.UTC(1900, 2, 1)) return (ms - Date.UTC(1899, 11, 31)) / DAY_MS;
  return (ms - EPOCH_1900) / DAY_MS;
}

/** Converts a 1904-system serial to the 1900 system (all serials in the canonical model use 1900). */
export function serial1904To1900(serial: number): ExcelSerial {
  return serial + DATE1904_OFFSET_DAYS;
}

function pad(n: number, w = 2): string {
  return String(n).padStart(w, '0');
}

/** UTC ms → `YYYY-MM-DD`. */
export function utcMsToIsoDate(ms: number): IsoDate {
  const d = new Date(ms);
  return `${pad(d.getUTCFullYear(), 4)}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`;
}

/** `YYYY-MM-DD` → UTC ms at midnight; throws on malformed input. */
export function isoDateToUtcMs(date: IsoDate): number {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(date);
  if (!m) throw new RangeError(`not an ISO date: ${date}`);
  const y = Number(m[1]);
  const mo = Number(m[2]);
  const d = Number(m[3]);
  const ms = Date.UTC(y, mo - 1, d);
  const back = new Date(ms);
  if (back.getUTCMonth() !== mo - 1 || back.getUTCDate() !== d) {
    throw new RangeError(`invalid calendar date: ${date}`);
  }
  return ms;
}

/** Excel serial → `YYYY-MM-DD` of its calendar day (time of day dropped, i.e. `floor`). */
export function serialToIsoDate(serial: number, date1904 = false): IsoDate {
  return utcMsToIsoDate(excelSerialToUtcMs(Math.floor(serial), date1904));
}

/**
 * Excel serial → `YYYY-MM-DD` when the time is midnight, else `YYYY-MM-DDTHH:mm` (minutes rounded).
 * Used for exports and labels.
 */
export function serialToIsoDateTime(serial: number, date1904 = false): string {
  const ms = excelSerialToUtcMs(serial, date1904);
  const minutes = Math.round((ms - Math.floor(ms / DAY_MS) * DAY_MS) / 60_000);
  const dayMs = Math.floor(ms / DAY_MS) * DAY_MS + minutes * 60_000;
  const d = new Date(dayMs);
  const date = utcMsToIsoDate(dayMs);
  if (d.getUTCHours() === 0 && d.getUTCMinutes() === 0) return date;
  return `${date}T${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())}`;
}

/** `YYYY-MM-DD` → Excel serial (1900 system, integer). */
export function isoDateToSerial(date: IsoDate): ExcelSerial {
  return Math.round(utcMsToExcelSerial(isoDateToUtcMs(date)));
}

/**
 * Parses date text as found in sources: `M/D/YYYY` (PSR Report Date), `YYYY-MM-DD` (P6 Period Name) or
 * an ISO date-time. Returns the Excel serial of the day (with time fraction for date-times) or `null`.
 */
export function parseDateText(text: string): ExcelSerial | null {
  const s = text.trim();
  if (s === '') return null;
  let m = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(s);
  if (m) {
    const mo = Number(m[1]);
    const d = Number(m[2]);
    const y = Number(m[3]);
    const ms = Date.UTC(y, mo - 1, d);
    const back = new Date(ms);
    if (back.getUTCMonth() !== mo - 1 || back.getUTCDate() !== d) return null;
    return Math.round(utcMsToExcelSerial(ms));
  }
  m = /^(\d{4})-(\d{2})-(\d{2})(?:[T ](\d{2}):(\d{2})(?::(\d{2}(?:\.\d+)?))?)?(Z)?$/.exec(s);
  if (m) {
    try {
      const day = isoDateToUtcMs(`${m[1]}-${m[2]}-${m[3]}`);
      const secs = (Number(m[4] ?? 0) * 60 + Number(m[5] ?? 0)) * 60 + Number(m[6] ?? 0);
      return utcMsToExcelSerial(day + secs * 1000);
    } catch {
      return null;
    }
  }
  return null;
}

/** Calendar day of a serial (`floor`). Day comparisons in the data dictionary always use this. */
export function serialDay(serial: number): number {
  return Math.floor(serial);
}
