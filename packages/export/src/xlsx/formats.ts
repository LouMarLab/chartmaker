/**
 * Excel number formats by unit and name heuristics (spec §12: proper number formats; hours `#,##0.0`, ratios
 * `0.00`, shares `0.0%`).
 *
 * @packageDocumentation
 */
import type { FieldUnit } from '@chartmaker/contracts';

/** Number format per field unit. */
export const UNIT_FORMATS: Record<FieldUnit, string> = {
  hours: '#,##0.0',
  'hours/week': '#,##0.0',
  ratio: '0.00',
  percent: '0.0%',
  fraction: '0.0%',
  weeks: '#,##0.0',
  days: '#,##0',
  count: '#,##0',
  'serial-date': 'yyyy-mm-dd',
};

/** Date format used for date columns. */
export const DATE_FORMAT = 'yyyy-mm-dd';

/** Guesses a unit from a column name (used when the caller gives no column metadata). */
export function guessUnit(name: string): FieldUnit | undefined {
  const n = name.toLowerCase();
  if (/(%|percent|pct|share|fraction)/.test(n)) return 'percent';
  if (/(hours\/week|hrs\/wk|per week|rate)/.test(n)) return 'hours/week';
  if (/(ratio|index|\bspi\b|\bcpi\b|factor|\/)/.test(n) || /[a-z]Per[A-Z]|_per_|\sper\s/.test(name)) return 'ratio';
  if (/(hour|hrs|\bh\b|demand|capacity|backlog|remaining|planned|actual|worked|budget)/.test(n)) return 'hours';
  if (/(count|rows|number of|#)/.test(n)) return 'count';
  return undefined;
}

/** Format for a numeric column: explicit format, then unit, then the name heuristic, then `General`-like. */
export function numberFormatFor(name: string, unit?: FieldUnit, explicit?: string, integers = false): string {
  if (explicit) return explicit;
  const u = unit ?? guessUnit(name);
  if (u) return UNIT_FORMATS[u];
  return integers ? '#,##0' : '#,##0.00';
}
