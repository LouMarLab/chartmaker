/**
 * Teams to watch (Bottlenecks rows 39–50, research C §5): the trade reading for single team codes
 * (exact team match, all projects).
 */
import type { MeasuredCapacity, TeamWatchRow } from '@chartmaker/contracts';
import { marginFactor } from './margin';
import { type Assignment, STATUS_COMPLETED, lc, maxOr0, sum } from './prepare';
import { teamMeasured, teamReading } from './texts';

export interface TeamContext {
  p6: readonly Assignment[];
  margin: number;
  applyAll: boolean;
  planStart: number;
  stdHours: number;
}

/** One row per measured team (blank codes already removed). */
export function teamsToWatch(teams: readonly MeasuredCapacity[], ctx: TeamContext): TeamWatchRow[] {
  const firstWeekEnd = ctx.planStart + 7;
  return teams.map((tm) => {
    const code = lc(tm.code);
    const rows = ctx.p6.filter((r) => r.teamL === code);
    const C = sum(rows.map((r) => r.rem * marginFactor(r, ctx.margin, ctx.applyAll)));
    // First-week hours always carry the full margin (workbook behaviour, regardless of "apply to").
    const D = sum(rows.filter((r) => r.fin < firstWeekEnd).map((r) => r.rem)) * (1 + ctx.margin);
    let E: number | null = null;
    if (C >= 0.5) {
      const lastFin = maxOr0(rows.filter((r) => r.rem > 0).map((r) => r.fin));
      E = C / Math.max(1, (lastFin - ctx.planStart) / 7);
    }
    const done = rows.filter((r) => r.status === STATUS_COMPLETED);
    return {
      team: tm.code,
      family: tm.name,
      recent26: tm.recent26,
      best13: tm.best13,
      remainingInclMargin: C,
      firstWeekHours: D,
      rateNeeded: E,
      reading: teamReading(
        {
          team: tm.code,
          remaining: C,
          firstWeek: D,
          rateNeeded: E,
          recent: tm.recent26,
          best: tm.best13,
        },
        ctx.stdHours,
      ),
      measured: teamMeasured(
        tm.recent26,
        tm.best13,
        sum(done.map((r) => r.budget)),
        sum(done.map((r) => r.actual)),
      ),
    };
  });
}
