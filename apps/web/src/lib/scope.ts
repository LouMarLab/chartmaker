/**
 * Scope captions for figures (CM-21, QA improvement 5): which teams a KPI or chart covers, derived from the filters
 * in effect, so "Remaining hours 2,478,919 – All teams" is not mistaken for Rebalancing's "Remaining in P6 –
 * 600-series teams". The 600-series are the teams whose code starts with "6" (the rebalancing model's own rule).
 * Hull and week filters are summarised ("hull S040", "weeks 2026-W05–2026-W45"); a chart's caption also names the
 * upload it reads ({@link chartScope}).
 */
import type { DatasetMeta, DimTeam, FilterClause } from '@chartmaker/contracts';
import { describeClause } from '../filters/model';
import { datasetLabel } from './datasetLabel';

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
    // Department-level codes (6100 …) are named when picked on their own or with few others.
    const keptAny = teams.filter((t) => teamCs.every((c) => matches(c, t)));
    if (same(all)) team = 'All teams';
    else if (six.length > 0 && same(six)) team = '600-series teams';
    else if (kept.length === 0 && keptAny.length === 0) team = 'No teams';
    else if (kept.length === 0) team = `Department-level ${keptAny.length === 1 ? 'code' : 'codes'} ${keptAny.map((t) => t.code).join(', ')}`;
    else if (keptAny.length <= 3) team = `${keptAny.length === 1 ? 'Team' : 'Teams'} ${keptAny.map((t) => t.code).join(', ')}`;
    else if (kept.every((t) => is600Series(t.code))) team = `${kept.length} of ${six.length} 600-series teams`;
    else team = `${kept.length} of ${all.length} teams`;
  }
  const summaries = others.map(summarise);
  const short = summaries.filter((x): x is string => x !== null);
  const rest = summaries.length - short.length;
  const unsummarised = others.filter((_, i) => summaries[i] === null);
  const tail = rest === 0 ? [] : rest === 1 && short.length === 0 ? [describeClause(unsummarised[0]!)] : [`${rest} more ${rest === 1 ? 'filter' : 'filters'}`];
  const more = [...short, ...tail].map((x) => ` · ${x}`).join('');
  return { caption: `${team}${more}`, detail: active.length ? `Filters: ${active.map((c) => describeClause(c)).join('; ')}` : 'No filters – every row of the dataset' };
}

/** Hull / project / week filters in a few words (`hull S040`, `3 hulls`, `weeks 2026-W05–2026-W45`); null otherwise. */
export function summarise(c: FilterClause): string | null {
  if (c.kind === 'values' && (c.field === 'hull' || c.field === 'project')) {
    const vals = c.values.map((v) => (v === null ? '(blank)' : String(v)));
    const noun = c.field;
    if (c.mode === 'exclude') return `${noun} not ${vals.length <= 2 ? vals.join(', ') : `${vals.length} ${noun}s`}`;
    return vals.length === 1 ? `${noun} ${vals[0]!}` : vals.length <= 3 ? `${noun}s ${vals.join(', ')}` : `${vals.length} ${noun}s`;
  }
  if (c.kind === 'weekRange') {
    switch (c.preset) {
      case 'lastNWeeks':
        return `last ${c.n ?? 13} weeks`;
      case 'ytd':
        return 'weeks year to date';
      case 'quarter':
        return `weeks of ${c.quarter ?? 'a quarter'}`;
      case 'custom':
        return `weeks ${c.from ?? '…'}–${c.to ?? '…'}`;
      default:
        return null;
    }
  }
  if (c.kind === 'reportWeekRange') return `report weeks ${c.from}–${c.to}`;
  if (c.kind === 'values' && c.field === 'isDepartmentCode' && c.mode === 'exclude' && c.values.includes(true)) return 'without department-level codes';
  return null;
}

/**
 * The scope caption of a chart (QA improvement 5): the upload(s) it reads, then the team scope and summarised
 * filters, e.g. `Query2 · uploaded 15:17:03 · All teams · hull S040 · weeks 2026-W05–2026-W45`. `teams` is the team
 * master; `datasets` the uploads the chart's query reads (several when a template combines them).
 */
export function chartScope(datasets: readonly Pick<DatasetMeta, 'name' | 'fileName' | 'uploadedAt'>[], filters: readonly FilterClause[], teams: readonly DimTeam[], all: readonly Pick<DatasetMeta, 'name' | 'fileName'>[] = datasets): ScopeCaption {
  const s = scopeCaption(filters, teams);
  const names = datasets.map((d) => datasetLabel(d, all));
  const from = names.length === 0 ? 'No data loaded' : names.length <= 2 ? names.join(' + ') : `${names.length} uploads`;
  return { caption: `${from} · ${s.caption}`, detail: `Data: ${names.join('; ') || 'none'}. ${s.detail}` };
}

/**
 * Scope label of a loaded dataset on Home (QA improvement 5): the same team / hull / week caption a chart on it shows
 * under the current filters, and the weeks the dataset covers.
 */
export function datasetScope(d: Pick<DatasetMeta, 'isoWeekRange' | 'reportWeekRange'>, filters: readonly FilterClause[], teams: readonly DimTeam[]): ScopeCaption & { covers: string | null } {
  const s = scopeCaption(filters, teams);
  const covers = d.isoWeekRange ? `covers ${d.isoWeekRange.first}–${d.isoWeekRange.last}` : d.reportWeekRange ? `covers report weeks ${d.reportWeekRange.first}–${d.reportWeekRange.last}` : null;
  return { ...s, covers };
}
