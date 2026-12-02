/**
 * Values of the title tokens (EL-03) that only the app knows: `{dataset}`, `{dataDate}`, `{team}`, `{hull}` and
 * `{filter:<field>}` (the chart engine adds `{measure}` and `{weekRange}` from the plotted data). They come from the
 * active dataset and the filters in effect, so a title such as "{measure} – {team}, {dataDate}" follows the filter
 * panel. Values never contain row data beyond the filter selections the user made.
 */
import type { DatasetMeta, DimTeam, FilterClause } from '@chartmaker/contracts';
import { describeClause } from '../filters/model';
import { scopeCaption } from '../lib/scope';

/** Tokens offered in the title editors' help text. */
export const TITLE_TOKEN_HELP = 'Tokens: {measure}, {dataset}, {team}, {hull}, {weekRange}, {dataDate}, {filter:<field>}';

function active(c: FilterClause): boolean {
  return c.enabled !== false && !(c.kind === 'weekRange' && c.preset === 'all');
}

/** "Hull S040", "Hulls S040, S050", "All hulls" (exclusions: "Hulls except S040"). */
function hullText(filters: readonly FilterClause[]): string {
  const cs = filters.filter((c): c is Extract<FilterClause, { kind: 'values' }> => active(c) && c.kind === 'values' && c.field === 'hull');
  if (!cs.length) return 'All hulls';
  return cs
    .map((c) => {
      const vals = c.values.map((v) => (v === null ? '(blank)' : String(v)));
      if (c.mode === 'exclude') return `Hulls except ${vals.join(', ')}`;
      return `${vals.length === 1 ? 'Hull' : 'Hulls'} ${vals.length > 4 ? `${vals.slice(0, 4).join(', ')} +${vals.length - 4}` : vals.join(', ')}`;
    })
    .join('; ');
}

/** Token values for the chart engine (`CompileOptions.textTokens`). */
export function titleTokens(input: { dataset?: Pick<DatasetMeta, 'name' | 'dataDate'> | undefined; filters: readonly FilterClause[]; teams?: readonly DimTeam[] }): Record<string, string> {
  const { dataset, filters } = input;
  const teamOnly = filters.filter((c) => active(c) && ((c.kind === 'values' && (c.field === 'team' || c.field === 'department' || c.field === 'family')) || (c.kind === 'tree' && c.tree === 'org')));
  const out: Record<string, string> = {
    dataset: dataset?.name ?? '–',
    dataDate: dataset?.dataDate ?? '–',
    team: scopeCaption(teamOnly, input.teams ?? []).caption,
    hull: hullText(filters),
    'filter:*': 'All',
  };
  for (const c of filters) {
    if (!active(c) || !('field' in c) || typeof c.field !== 'string') continue;
    const text = describeClause(c);
    const key = `filter:${c.field}`;
    // "team is 610, 612" → "610, 612"; exclusions keep their wording.
    const value = c.kind === 'values' && c.mode !== 'exclude' ? c.values.map((v) => (v === null ? '(blank)' : String(v))).join(', ') : text;
    out[key] = out[key] && out[key] !== 'All' ? `${out[key]}; ${value}` : value;
  }
  return out;
}
