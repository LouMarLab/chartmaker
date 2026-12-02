/**
 * Scope captions for single figures (CM-21): which teams a KPI covers, derived from the filters in effect, so
 * "Remaining hours 2,478,919 – All teams" is not mistaken for Rebalancing's "Remaining in P6 – 600-series teams".
 * The 600-series are the teams whose code starts with "6" (the rebalancing model's own rule).
 */
import type { DimTeam, FilterClause } from '@chartmaker/contracts';
import { describeClause } from '../filters/model';

/** Fields whose filters restrict the team set. */
const TEAM_FIELDS = new Set(['team', 'department', 'family']);

/** True for a 600-series team code: it starts with "6" (`612`, `6100`; `P600` and `711` do not). */
export const is600Series = (code: string): boolean => code.startsWith('6');

function teamClause(c: FilterClause): boolean {
  return (c.kind === 'values' && TEAM_FIELDS.has(c.field)) || (c.kind === 'tree' && c.tree === 'org');
}

/** Clauses that restrict nothing (the "all weeks" preset, disabled clauses). */
function inert(c: FilterClause): boolean {
  return c.enabled === false || (c.kind === 'weekRange' && c.preset === 'all');
}

function matches(c: FilterClause, t: DimTeam): boolean {
  if (c.kind === 'values') {
    const v = c.field === 'team' ? t.code : c.field === 'department' ? t.department : t.family;
    const hit = c.values.some((x) => x !== null && String(x) === v);
    return c.mode === 'exclude' ? !hit : hit;
  }
  if (c.kind === 'tree') {
    const path = [t.department ?? '', t.family ?? '', t.code];
    const under = (p: string[]): boolean => p.every((seg, i) => path[i] === seg);
    const inc = c.selections.filter((s) => s.mode !== 'exclude');
    const exc = c.selections.filter((s) => s.mode === 'exclude');
    return (inc.length === 0 || inc.some((s) => under(s.path))) && !exc.some((s) => under(s.path));
  }
  return true;
}

/** Caption and full description of the scope of a figure. */
export interface ScopeCaption {
  /** Short caption: `All teams`, `600-series teams`, `Teams 610, 612`, plus a note of other filters. */
  caption: string;
  /** Every filter in effect, for the tooltip. */
  detail: string;
}

/** The team scope (and other filters) of a figure computed under `filters`, given the team master. */
export function scopeCaption(filters: readonly FilterClause[], teams: readonly DimTeam[]): ScopeCaption {
  const active = filters.filter((c) => !inert(c));
  const teamCs = active.filter(teamClause);
  const others = active.filter((c) => !teamClause(c));
  let team: string;
  if (teamCs.length === 0) team = 'All teams';
  else if (teams.length === 0) team = teamCs.map((c) => describeClause(c)).join('; ');
  else {
    const all = teams.filter((t) => !t.isDepartmentCode);
    const kept = all.filter((t) => teamCs.every((c) => matches(c, t)));
    const six = all.filter((t) => is600Series(t.code));
    const keptCodes = new Set(kept.map((t) => t.code));
    const same = (a: readonly DimTeam[]): boolean => a.length === kept.length && a.every((t) => keptCodes.has(t.code));
    if (same(all)) team = 'All teams';
    else if (six.length > 0 && same(six)) team = '600-series teams';
    else if (kept.length === 0) team = 'No teams';
    else if (kept.length <= 3) team = `${kept.length === 1 ? 'Team' : 'Teams'} ${kept.map((t) => t.code).join(', ')}`;
    else if (kept.every((t) => is600Series(t.code))) team = `${kept.length} of ${six.length} 600-series teams`;
    else team = `${kept.length} of ${all.length} teams`;
  }
  const more = others.length === 0 ? '' : others.length === 1 ? ` · ${describeClause(others[0]!)}` : ` · ${others.length} more filters`;
  return { caption: `${team}${more}`, detail: active.length ? `Filters: ${active.map((c) => describeClause(c)).join('; ')}` : 'No filters – every row of the dataset' };
}
