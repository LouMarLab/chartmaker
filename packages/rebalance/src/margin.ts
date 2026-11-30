/**
 * Margin (Inputs section 2, research C §2.1).
 *
 * Historical overrun = Σ actual ÷ Σ budget − 1 over Completed assignments whose team starts "6" and is not in
 * the excluded list (all projects); 0 when Σ budget = 0. Clamped = MIN(cap, MAX(floor, overrun)) – with
 * floor > cap the cap wins. Margin in use: Historical → clamped, Custom → custom, Blend → (clamped + custom) / 2.
 */
import type { MarginInputs } from '@chartmaker/contracts';
import { type Assignment, STATUS_COMPLETED, STATUS_NOT_STARTED, lc } from './prepare';

/** Historical overrun of completed 600s work. */
export function historicalOverrun(
  p6: readonly Assignment[],
  excludedTeams: readonly string[],
): number {
  const excl = new Set(excludedTeams.filter((t) => t !== '').map(lc));
  let sb = 0;
  let sa = 0;
  for (const r of p6) {
    if (r.team.startsWith('6') && r.status === STATUS_COMPLETED && !excl.has(r.teamL)) {
      sb += r.budget;
      sa += r.actual;
    }
  }
  return sb === 0 ? 0 : sa / sb - 1;
}

/** Margin in use for a method, custom value and bounds. */
export function marginInUse(hist: number, m: MarginInputs): number {
  const clamped = Math.min(m.historicalCap, Math.max(m.historicalFloor, hist));
  switch (m.method) {
    case 'historical':
      return clamped;
    case 'custom':
      return m.custom;
    default:
      return (clamped + m.custom) / 2;
  }
}

/**
 * Margin factor of one assignment: 1 + margin × (applyAll + (1 − applyAll) × (status = "Not Started")).
 */
export function marginFactor(r: Assignment, margin: number, applyAll: boolean): number {
  return 1 + margin * (applyAll || r.status === STATUS_NOT_STARTED ? 1 : 0);
}
