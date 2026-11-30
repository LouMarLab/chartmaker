/**
 * Test helpers: compact builders for workstreams and a one-call check runner.
 */
import type {
  CheckResult,
  DatasetBundle,
  ThresholdProfileBody,
  ThresholdValue,
} from '@chartmaker/contracts';
import { runCheck } from '../src';
import type { WeeklyIn } from './adapter';

/** A slot: `[planned, actual]`, `null` = both blank. Values may be `null` (blank) or text (non-numeric). */
export type Slot = [number | string | null, number | string | null] | null;

let rowBase = 5;

/**
 * Rows of one workstream: per hull an array of slots (index 0 = position 1). Every position up to the array length
 * gets a row (blank cells included, as the parser emits them).
 */
export function wsRows(
  sheet: string,
  team: string,
  hulls: Record<string, readonly Slot[]>,
  opts: { title?: string; reportOf?: (position: number) => number } = {},
): WeeklyIn[] {
  const out: WeeklyIn[] = [];
  const base = rowBase;
  rowBase += 13;
  Object.entries(hulls).forEach(([hull, slots], h) => {
    slots.forEach((s, i) => {
      out.push({
        sheet,
        team,
        title: opts.title ?? `${team} - Team ${team}`,
        hull,
        position: i + 1,
        report: opts.reportOf ? opts.reportOf(i + 1) : i + 1,
        planned: s ? s[0] : null,
        actual: s ? s[1] : null,
        row: base + 1 + 2 * h,
      });
    });
  });
  return out;
}

/** `n` copies of a slot. */
export function rep(n: number, s: Slot): Slot[] {
  return Array.from({ length: n }, () => (s ? [s[0], s[1]] : null));
}

/** A profile overriding thresholds of one check. */
export function profileOf(
  checkId: string,
  values: Record<string, ThresholdValue>,
): ThresholdProfileBody {
  return { values: { [checkId]: values }, isTeamDefault: false };
}

/** Runs one check with optional threshold overrides of that check. */
export function run(
  id: string,
  bundles: DatasetBundle[],
  overrides?: Record<string, ThresholdValue>,
): CheckResult {
  return runCheck(id, bundles, overrides ? profileOf(id, overrides) : undefined);
}

/** Entity keys of a result's findings. */
export function keys(r: CheckResult): string[] {
  return r.findings.map((f) => f.entity.key);
}
