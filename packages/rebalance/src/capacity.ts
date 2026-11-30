/**
 * Measured capacity (Capacity sheet, research C §2.3).
 *
 * - History anchor HistEnd = latest Period Start in the history (not the data date).
 * - 600s weekly series: 104 weeks starting HistEnd − 7 × (104 − i); hours of teams starting "6" on counted hulls,
 *   matched on the exact Period Start (missing periods = 0; negatives netted).
 * - Recent 26-week = average of weeks 79..104; Best 13-week = MAX(0, max of the 92 rolling 13-week averages).
 * - Families / teams: recent = Σ hrs (start > HistEnd − 182) ÷ 26; windows k = 0..22:
 *   Σ hrs (HistEnd − 28k − 91 < start ≤ HistEnd − 28k) ÷ 13; best = MAX(0, max window).
 * - Capacity if Recent/Best = MAX(0, basis × factor − reserved); Manual is used as typed when > 0, else Best.
 */
import type { CapacityBasis, CapacityInputs, CapacityWeek, MeasuredCapacity, TradeFamily } from '@chartmaker/contracts';
import { CAPACITY_BASIS_LABELS } from '@chartmaker/contracts';
import { serialToIso } from './excel';
import { type HistoryRow, lc, maxOr0, sum } from './prepare';

export const HISTORY_WEEKS = 104;
export const FAMILY_WINDOWS = 23;

/** Team-code predicate. */
export type TeamPredicate = (teamL: string) => boolean;

/** History rows of the counted hulls, plus helpers. */
export class HistoryIndex {
  /** Rows of counted hulls only. */
  readonly counted: HistoryRow[];
  readonly histEnd: number;

  constructor(
    readonly all: readonly HistoryRow[],
    countedHulls: readonly string[],
  ) {
    const inc = new Set(countedHulls.filter((h) => h !== '').map(lc));
    this.counted = all.filter((h) => inc.has(h.projL));
    this.histEnd = maxOr0(all.map((h) => h.start));
  }

  /** Σ hrs of counted-hull rows with lo < start (≤ hi) whose team matches. */
  sumCounted(pred: TeamPredicate, lo: number, hi = Infinity): number {
    let t = 0;
    for (const h of this.counted) if (h.start > lo && h.start <= hi && pred(h.teamL)) t += h.hrs;
    return t;
  }

  /** Σ hrs of rows of the given projects with start > lo whose team matches. */
  sumProjects(pred: TeamPredicate, lo: number, projects: ReadonlySet<string>): number {
    let t = 0;
    for (const h of this.all) if (h.start > lo && projects.has(h.projL) && pred(h.teamL)) t += h.hrs;
    return t;
  }

  /** Recent 26-week average, the 23 window averages and the best window (≥ 0). */
  measure(pred: TeamPredicate): { recent: number; best: number; windows: number[] } {
    const e0 = this.histEnd;
    const wins = new Array<number>(FAMILY_WINDOWS).fill(0);
    let recent = 0;
    for (const h of this.counted) {
      if (!pred(h.teamL)) continue;
      if (h.start > e0 - 182) recent += h.hrs;
      for (let k = 0; k < FAMILY_WINDOWS; k++) {
        const e = e0 - 28 * k;
        if (h.start > e - 91 && h.start <= e) wins[k]! += h.hrs;
      }
    }
    const windows = wins.map((w) => w / 13);
    return { recent: recent / 26, best: Math.max(0, maxOr0(windows)), windows };
  }
}

/** The 600s weekly series and the pool-level figures. */
export interface PoolCapacity {
  weekDates: number[];
  weekly: number[];
  /** 92 rolling 13-week averages (weeks 13..104). */
  rolling: number[];
  recent: number;
  best: number;
  bestWindowEnd: number;
}

/** 600s weekly series, recent and best (Capacity rows 6–16). */
export function poolCapacity(index: HistoryIndex): PoolCapacity {
  const histEnd = index.histEnd;
  const weekDates = Array.from({ length: HISTORY_WEEKS }, (_, i) => histEnd - 7 * (HISTORY_WEEKS - 1 - i));
  const byStart = new Map<number, number>();
  for (const h of index.counted) {
    if (h.team.startsWith('6')) byStart.set(h.start, (byStart.get(h.start) ?? 0) + h.hrs);
  }
  const weekly = weekDates.map((d) => byStart.get(d) ?? 0);
  const rolling: number[] = [];
  for (let i = 12; i < HISTORY_WEEKS; i++) rolling.push(sum(weekly.slice(i - 12, i + 1)) / 13);
  const recent = sum(weekly.slice(78, HISTORY_WEEKS)) / 26;
  const maxRoll = maxOr0(rolling);
  const best = Math.max(0, maxRoll);
  const bestWindowEnd = weekDates[12 + rolling.indexOf(maxRoll)] ?? histEnd;
  return { weekDates, weekly, rolling, recent, best, bestWindowEnd };
}

/** Capacity in use and the alternatives. */
export interface CapacityChoice {
  ifRecent: number;
  ifBest: number;
  manual: number;
  inUse: number;
  basisUsed: CapacityBasis;
  basisText: string;
}

/** Applies factor, reservation and the basis choice (Capacity!G6:J6, A8). */
export function chooseCapacity(pool: PoolCapacity, c: CapacityInputs): CapacityChoice {
  const ifRecent = Math.max(0, pool.recent * c.factor - c.reservedForOtherHulls);
  const ifBest = Math.max(0, pool.best * c.factor - c.reservedForOtherHulls);
  const manual = typeof c.manualHrsPerWeek === 'number' && Number.isFinite(c.manualHrsPerWeek) ? c.manualHrsPerWeek : 0;
  let basisUsed: CapacityBasis;
  let inUse: number;
  if (c.basis === 'manual' && manual > 0) {
    basisUsed = 'manual';
    inUse = manual;
  } else if (c.basis === 'recent26') {
    basisUsed = 'recent26';
    inUse = ifRecent;
  } else {
    basisUsed = 'best13';
    inUse = ifBest;
  }
  let basisText = `Basis selected on Inputs: ${CAPACITY_BASIS_LABELS[c.basis]}`;
  if (c.basis === 'manual' && !(manual > 0)) basisText += ' (no manual figure entered – Best 13-week is used)';
  return { ifRecent, ifBest, manual, inUse, basisUsed, basisText };
}

/** Capacity history weeks for the result. */
export function capacityWeeks(pool: PoolCapacity): CapacityWeek[] {
  return pool.weekDates.map((d, i) => ({
    week: i + 1,
    startSerial: d,
    startIso: serialToIso(d),
    hours: pool.weekly[i]!,
    rolling13: i >= 12 ? pool.rolling[i - 12]! : null,
  }));
}

/** Family capacity rows (Capacity rows 26–35); blank codes are skipped. */
export function familyCapacity(index: HistoryIndex, families: readonly TradeFamily[]): MeasuredCapacity[] {
  return families
    .filter((f) => f.code !== '')
    .map((f) => {
      const code = lc(f.code);
      const m = index.measure((t) => t.startsWith(code));
      return { code: f.code, name: f.name, recent26: m.recent, best13: m.best, windows: m.windows };
    });
}

/** Family name of a team: name of the family whose code equals the team's first two characters ("" if none). */
export function familyNameOf(team: string, families: readonly TradeFamily[]): string {
  const k = lc(team.slice(0, 2));
  return families.find((f) => f.code !== '' && lc(f.code) === k)?.name ?? '';
}

/** Team capacity rows (Capacity rows 40–51); blank codes are skipped. */
export function teamCapacity(
  index: HistoryIndex,
  teams: readonly string[],
  families: readonly TradeFamily[],
): MeasuredCapacity[] {
  return teams
    .filter((t) => t !== '')
    .map((t) => {
      const code = lc(t);
      const m = index.measure((x) => x === code);
      return { code: t, name: familyNameOf(t, families), recent26: m.recent, best13: m.best, windows: m.windows };
    });
}

/** "Other hulls now (last 8 weeks)" (Capacity!K6, informational). */
export function otherHullsNow(index: HistoryIndex, pool: PoolCapacity, projects: ReadonlySet<string>): number {
  const last8 = sum(pool.weekly.slice(HISTORY_WEEKS - 8)) / 8;
  const own8 = index.sumProjects((t) => t.startsWith('6'), index.histEnd - 56, projects) / 8;
  return last8 - own8;
}
