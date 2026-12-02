/**
 * Check badges on charts (m2): the number of check findings in a chart's scope, coloured by the highest severity,
 * with "Show findings" opening the check register filtered to them.
 *
 * Scope rule: findings of the check groups that read the chart's table (weekly/PSR → PVA, assignments → P6 and the
 * cross-dataset checks, history → H) and, when the chart's filters include teams (a values clause on `team`, or a
 * team in the org tree), only findings about those teams.
 */
import type { ReactElement } from 'react';
import type { CanonicalTableName, CheckSeverity, FilterClause, Finding } from '@chartmaker/contracts';
import { SEVERITY_ORDER } from '@chartmaker/contracts';
import { useSession } from '../state/sessionStore';
import { useRouter } from '../router/router';

const GROUPS_BY_TABLE: Partial<Record<CanonicalTableName, string[]>> = {
  fact_weekly: ['PVA'],
  fact_psr: ['PVA'],
  fact_assignment: ['P6', 'RB', 'X'],
  fact_history: ['H'],
};

/** Team codes a set of filter clauses restricts to, or null when unrestricted. */
function teamsOf(filters: readonly FilterClause[]): Set<string> | null {
  let out: Set<string> | null = null;
  for (const c of filters) {
    if (c.enabled === false) continue;
    if (c.kind === 'values' && c.field === 'team' && c.mode === 'include') out = new Set([...(out ?? []), ...c.values.map(String)]);
    if (c.kind === 'tree' && c.tree === 'org') {
      for (const s of c.selections) if ((s.mode ?? 'include') === 'include' && s.path.length >= 3) (out ??= new Set()).add(String(s.path[2]));
    }
  }
  return out;
}

/** Findings in a chart's scope (exported for tests). */
export function findingsForChart(findings: readonly Finding[], table: CanonicalTableName, filters: readonly FilterClause[]): Finding[] {
  const groups = GROUPS_BY_TABLE[table] ?? [];
  const teams = teamsOf(filters);
  return findings.filter((f) => {
    if (!groups.includes(f.checkId.split('-')[0] ?? '')) return false;
    if (!teams) return true;
    if (f.entity.kind === 'team') return teams.has(f.entity.key);
    const clauseTeams = f.showMe.filter.flatMap((c) => (c.kind === 'values' && c.field === 'team' ? c.values.map(String) : []));
    return clauseTeams.some((t) => teams.has(t));
  });
}

/** Highest severity of findings. */
export function highest(findings: readonly Finding[]): CheckSeverity | null {
  let best: CheckSeverity | null = null;
  for (const f of findings) if (!best || SEVERITY_ORDER.indexOf(f.severity) > SEVERITY_ORDER.indexOf(best)) best = f.severity;
  return best;
}

/** Badge + "Show findings" for one chart. Renders nothing without findings. */
export function ChartFindingsBadge({ table, filters, title, compact }: { table: CanonicalTableName; filters: readonly FilterClause[]; title: string; /** Count only (tile headers, where the title has priority). */ compact?: boolean }): ReactElement | null {
  const checks = useSession((s) => s.checks);
  const navigate = useRouter((s) => s.navigate);
  if (!checks) return null;
  const list = findingsForChart(checks.results.flatMap((r) => r.findings), table, filters);
  const sev = highest(list);
  if (!list.length || !sev) {
    // No findings is only "clean" when the checks for this table ran (QA CM-03).
    const groups = GROUPS_BY_TABLE[table] ?? [];
    const relevant = checks.results.filter((r) => groups.includes(r.checkId.split('-')[0] ?? ''));
    if (relevant.length && relevant.every((r) => r.status === 'not-enough-data'))
      return (
        <span className="badge neutral chart-findings" data-testid="chart-findings-not-run" title="The checks for this chart’s data did not run: the data they need is not in the check scope.">
          Checks not run
        </span>
      );
    return null;
  }
  const teams = teamsOf(filters);
  const group = (GROUPS_BY_TABLE[table] ?? [])[0];
  return (
    <button
      type="button"
      className={`badge ${sev} chart-findings`}
      data-testid="chart-findings"
      title={`${list.length} finding${list.length === 1 ? '' : 's'} – show the check findings for this chart`}
      onClick={(e) => {
        e.stopPropagation();
        navigate('/checks', { ...(group ? { group } : {}), ...(teams && teams.size === 1 ? { q: [...teams][0] } : {}) }, { replaceParams: true });
      }}
    >
      {compact ? (
        <>
          <span aria-hidden="true">{list.length}</span>
          <span className="sr-only">
            {`${list.length} finding${list.length === 1 ? '' : 's'}`} for {title}, highest {sev} – show findings
          </span>
        </>
      ) : (
        <>
          {list.length} finding{list.length === 1 ? '' : 's'}
          <span className="sr-only">
            {' '}
            for {title}, highest {sev} – show findings
          </span>
        </>
      )}
    </button>
  );
}
