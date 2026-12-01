/**
 * Week labels and ranges for the UI, on top of the data-engine's ISO-week calendar (`@chartmaker/data-engine/calendar`,
 * the single tested implementation: Monday–Sunday weeks, ISO year of the Thursday, W53 in long years such as 2020
 * and 2026). Only presentation helpers live here.
 */
import { addWeeks, parseIsoWeekKey, weekMonday, weekQuarter, weekSunday, weeksOfQuarter } from '@chartmaker/data-engine/calendar';

export { addWeeks };

/** Compares two week keys (`YYYY-Www` keys sort lexicographically). */
export function compareWeeks(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

/** Quarter key `YYYY-Qn` of a week (the quarter of its Thursday). */
export function quarterOfWeek(key: string): string {
  return weekQuarter(key).quarterKey;
}

/** First and last ISO week whose Thursday falls in the quarter `YYYY-Qn`. */
export function quarterWeeks(quarter: string): { from: string; to: string } {
  const weeks = weeksOfQuarter(quarter);
  return { from: weeks[0]!, to: weeks[weeks.length - 1]! };
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/** `d Mon yyyy` of an ISO date (`2026-11-02` → `2 Nov 2026`). */
export function formatIsoDay(iso: string): string {
  const [y, m, d] = iso.split('-').map(Number);
  return `${d} ${MONTHS[(m ?? 1) - 1]} ${y}`;
}

/** Human label `W45 2026 (2 Nov 2026 – 8 Nov 2026)`; unknown keys are returned as they are. */
export function describeWeek(key: string): string {
  const p = parseIsoWeekKey(key);
  if (!p) return key;
  return `W${String(p.week).padStart(2, '0')} ${p.isoYear} (${formatIsoDay(weekMonday(key))} – ${formatIsoDay(weekSunday(key))})`;
}
