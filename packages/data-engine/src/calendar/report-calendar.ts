/**
 * PSR report calendar: report index → ISO week(s) → Monday…Sunday and publication date.
 * Report 1 (`2552 - 2601`) combines 2025-W52 and 2026-W01 and is keyed by its later week (`2026-W01`);
 * reports 2…45 are 2026-W02…W45 (DATA_DICTIONARY §1.6).
 *
 * @packageDocumentation
 */
import type { IsoDate, IsoWeekKey, ReportCalendarEntry, SourceRef } from '@chartmaker/contracts';
import { addWeeks, isoWeekKey, weekSunday, weeksInIsoYear } from './iso-week';

/**
 * Parses a PSR `Report Week` label (`YYWW`, or two joined with ` - ` for a combined report) into ISO
 * week keys. Two-digit years are 20YY. Returns `null` when the label is not of that shape or a week
 * does not exist.
 *
 * @example parseReportWeekLabel('2552 - 2601') // ['2025-W52', '2026-W01']
 */
export function parseReportWeekLabel(label: string): IsoWeekKey[] | null {
  const parts = label
    .trim()
    .split(/\s*[-–]\s*/)
    .filter((p) => p !== '');
  if (parts.length === 0 || parts.length > 2) return null;
  const keys: IsoWeekKey[] = [];
  for (const p of parts) {
    const m = /^(\d{2})(\d{2})$/.exec(p);
    if (!m) return null;
    const y = 2000 + Number(m[1]);
    const w = Number(m[2]);
    if (w < 1 || w > weeksInIsoYear(y)) return null;
    keys.push(isoWeekKey(y, w));
  }
  return keys;
}

/** `YYWW` label of an ISO week (inverse of {@link parseReportWeekLabel} for one week). */
export function reportLabelOfWeek(key: IsoWeekKey): string {
  return `${key.slice(2, 4)}${key.slice(6, 8)}`;
}

/** Where a calendar came from (for the parse report). */
export type ReportCalendarSource = 'side-table' | 'long-table-labels' | 'default';

/**
 * Lookup over report calendar entries with extrapolation: an index outside the known entries is placed
 * one ISO week per report after the last (or before the first) known entry.
 */
export class ReportCalendar {
  readonly entries: readonly ReportCalendarEntry[];
  readonly source: ReportCalendarSource;
  private readonly byIndex = new Map<number, ReportCalendarEntry>();
  private readonly byWeek = new Map<IsoWeekKey, number>();
  private readonly first: ReportCalendarEntry | undefined;
  private readonly last: ReportCalendarEntry | undefined;

  constructor(entries: ReportCalendarEntry[], source: ReportCalendarSource) {
    const sorted = [...entries].sort((a, b) => a.reportIndex - b.reportIndex);
    this.entries = sorted;
    this.source = source;
    for (const e of sorted) {
      this.byIndex.set(e.reportIndex, e);
      for (const w of e.isoWeeks) this.byWeek.set(w, e.reportIndex);
    }
    this.first = sorted[0];
    this.last = sorted[sorted.length - 1];
  }

  /** Entry of a report index, if known. */
  entry(reportIndex: number): ReportCalendarEntry | undefined {
    return this.byIndex.get(reportIndex);
  }

  /** ISO weeks a report covers (extrapolated for unknown indices; empty when the calendar is empty). */
  isoWeeksOf(reportIndex: number): IsoWeekKey[] {
    const e = this.byIndex.get(reportIndex);
    if (e) return [...e.isoWeeks];
    if (!this.first || !this.last) return [];
    if (reportIndex > this.last.reportIndex) {
      const lastWeek = this.last.isoWeeks[this.last.isoWeeks.length - 1]!;
      return [addWeeks(lastWeek, reportIndex - this.last.reportIndex)];
    }
    if (reportIndex < this.first.reportIndex) {
      return [addWeeks(this.first.isoWeeks[0]!, reportIndex - this.first.reportIndex)];
    }
    // A hole inside the known range: interpolate from the previous known entry.
    let prev = reportIndex - 1;
    while (!this.byIndex.has(prev)) prev--;
    const p = this.byIndex.get(prev)!;
    return [addWeeks(p.isoWeeks[p.isoWeeks.length - 1]!, reportIndex - prev)];
  }

  /** Key week of a report: the last ISO week it covers (report 1 → `2026-W01`). */
  isoWeekOf(reportIndex: number): IsoWeekKey | undefined {
    const ws = this.isoWeeksOf(reportIndex);
    return ws[ws.length - 1];
  }

  /** Report index whose period includes an ISO week (known entries only). */
  reportOfWeek(week: IsoWeekKey): number | undefined {
    return this.byWeek.get(week);
  }

  /** Publication date of a report (known entries only). */
  reportDate(reportIndex: number): IsoDate | null {
    return this.byIndex.get(reportIndex)?.reportDate ?? null;
  }

  /** Sunday that ends a report period (ISO date), extrapolated. */
  periodEnd(reportIndex: number): IsoDate | undefined {
    const w = this.isoWeekOf(reportIndex);
    return w ? weekSunday(w) : undefined;
  }
}

const DEFAULT_REF: SourceRef = { fileName: '(built-in)', sheet: '(default report calendar)' };

/**
 * The built-in report calendar used when an upload has no PSR side table or labels: report 1 =
 * 2025-W52 + 2026-W01, report n = 2026-Wn for n = 2…53. No publication dates.
 */
export function defaultReportCalendar(): ReportCalendar {
  const entries: ReportCalendarEntry[] = [
    {
      reportIndex: 1,
      reportWeekLabel: '2552 - 2601',
      isoWeeks: ['2025-W52', '2026-W01'],
      reportDate: null,
      sourceRef: DEFAULT_REF,
    },
  ];
  for (let n = 2; n <= weeksInIsoYear(2026); n++) {
    const w = isoWeekKey(2026, n);
    entries.push({
      reportIndex: n,
      reportWeekLabel: reportLabelOfWeek(w),
      isoWeeks: [w],
      reportDate: null,
      sourceRef: DEFAULT_REF,
    });
  }
  return new ReportCalendar(entries, 'default');
}
