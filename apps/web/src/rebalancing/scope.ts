/**
 * Scope of the rebalancing figures (QA CM-21): the model covers 600-series teams on the modelled hulls. Pure text
 * helpers shared by the Rebalancing page and the rebalancing template tables (KPI captions).
 */
import type { ScenarioResult } from '@chartmaker/contracts';
import { fmtInt } from '../lib/format';

/** Words for the teams outside the model, from their code prefixes (`["7"]` → "7xx teams"). */
function otherTeamsText(prefixes: readonly string[]): string {
  if (prefixes.length === 0) return 'other teams';
  return `${prefixes.map((p) => `${p}xx`).join(' / ')} teams`;
}

/**
 * The scope of "Remaining in P6": 600-series teams on the modelled hulls, with the hours that the all-team
 * "Remaining hours" figure elsewhere includes and the model does not (computed from the data).
 */
export function scopeText(r: ScenarioResult): string {
  const s = r.summary.scope;
  const parts = ['600-series teams only'];
  parts.push(s.remainingOtherTeams >= 0.5 ? `excludes ${fmtInt(s.remainingOtherTeams)} h in ${otherTeamsText(s.otherTeamPrefixes)}` : 'no remaining hours in other teams');
  if (s.remainingUnmodelledProjects >= 0.5) parts.push(`excludes ${fmtInt(s.remainingUnmodelledProjects)} h of 600-series work on hulls not modelled`);
  return parts.join(' · ');
}

/** Short scope caption of a rebalancing figure (the KPI tile caption; the full {@link scopeText} is its tooltip). */
export const REBALANCE_SCOPE_CAPTION = '600-series teams';
