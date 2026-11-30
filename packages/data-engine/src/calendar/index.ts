/**
 * Calendar module: Excel serial dates, ISO 8601 weeks, quarters/months (of the Thursday) and the PSR
 * report calendar. Own, tested code – no date library (CLAUDE.md).
 *
 * @packageDocumentation
 */
import type { DimWeek, IsoWeekKey } from '@chartmaker/contracts';
import {
  parseIsoWeekKey,
  weekMonday,
  weekMonth,
  weekQuarter,
  weekRange,
  weekSunday,
} from './iso-week';
import type { ReportCalendar } from './report-calendar';

export * from './excel-serial';
export * from './iso-week';
export * from './report-calendar';

/**
 * Builds `dim_week` rows for every week from the earliest to the latest key given (gaps filled so that
 * dense week axes work), joined to the report calendar where a report covers the week.
 */
export function buildDimWeek(weeks: Iterable<IsoWeekKey>, calendar?: ReportCalendar): DimWeek[] {
  let min: IsoWeekKey | undefined;
  let max: IsoWeekKey | undefined;
  for (const w of weeks) {
    if (!parseIsoWeekKey(w)) continue;
    if (min === undefined || w < min) min = w;
    if (max === undefined || w > max) max = w;
  }
  if (min === undefined || max === undefined) return [];
  return weekRange(min, max).map((key) => dimWeekRow(key, calendar));
}

/** One `dim_week` row. */
export function dimWeekRow(key: IsoWeekKey, calendar?: ReportCalendar): DimWeek {
  const p = parseIsoWeekKey(key);
  if (!p) throw new RangeError(`not an ISO week key: ${key}`);
  const { quarter, quarterKey } = weekQuarter(key);
  const { month, monthKey } = weekMonth(key);
  const row: DimWeek = {
    key,
    isoYear: p.isoYear,
    isoWeek: p.week,
    monday: weekMonday(key),
    sunday: weekSunday(key),
    quarter,
    quarterKey,
    month,
    monthKey,
  };
  const idx = calendar?.reportOfWeek(key);
  if (idx !== undefined && calendar) {
    const e = calendar.entry(idx)!;
    row.reportIndex = idx;
    row.reportLabel = e.reportWeekLabel;
    if (e.reportDate) row.reportDate = e.reportDate;
  }
  return row;
}
