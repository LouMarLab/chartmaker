/**
 * Check register: every finding of the automatic check run, with severity, counts, evidence (the numbers behind the
 * message and the thresholds used), source references, and "Show me" (opens Explore with the preset and filter).
 */
import { Fragment, useEffect, useMemo, useState, type ReactElement } from 'react';
import { useRouter } from '../router/router';
import { SEVERITY_ORDER, type CheckGroup, type CheckSeverity, type Finding, type ThresholdProfileBody } from '@chartmaker/contracts';
import { profileLabel, useSession } from '../state/sessionStore';
import { showMe } from '../checks/showMe';
import { CHECK_DEFINITIONS } from '@chartmaker/checks';
import { EmptyState, Segmented, SeverityBadge, Skeleton } from '../components/ui';
import { Icon } from '../components/Icon';
import { fmtInt, fmtValue, plural } from '../lib/format';
import { InspectorContent } from '../shell/Inspector';
import { SourceDialog } from '../components/SourceDialog';
import { toDatumSourceRef } from '../explore/chartSpec';

const GROUPS: { id: CheckGroup; label: string }[] = [
  { id: 'PVA', label: 'Planned vs Actual / PSR' },
  { id: 'P6', label: 'P6 assignments' },
  { id: 'H', label: 'P6 history' },
  { id: 'RB', label: 'Rebalancing data' },
  { id: 'X', label: 'Cross-dataset' },
];

const CHECK_NAMES = new Map(CHECK_DEFINITIONS.map((d) => [d.id, d.name]));

const groupOf = (checkId: string): CheckGroup => (checkId.split('-')[0] ?? 'X') as CheckGroup;

/** Filters findings for the register (exported for tests). */
export function filterFindings(findings: readonly Finding[], opts: { severities: Set<CheckSeverity>; group: CheckGroup | 'all'; search: string; checkId?: string }): Finding[] {
  const q = opts.search.trim().toLowerCase();
  return findings
    .filter((f) => opts.severities.has(f.severity))
    .filter((f) => opts.group === 'all' || groupOf(f.checkId) === opts.group)
    .filter((f) => !opts.checkId || f.checkId === opts.checkId)
    .filter((f) => !q || f.message.toLowerCase().includes(q) || f.checkId.toLowerCase().includes(q) || (f.entity.label ?? f.entity.key).toLowerCase().includes(q))
    .sort((a, b) => SEVERITY_ORDER.indexOf(b.severity) - SEVERITY_ORDER.indexOf(a.severity) || (b.hours ?? 0) - (a.hours ?? 0));
}

/** PVA-12's recent-window mode in a profile body (default: the workbook's fixed slots). */
export function recentMode(body: ThresholdProfileBody | undefined): string {
  const v = body?.values['PVA-12']?.['recentMode'];
  return typeof v === 'string' ? v : 'fixed-slots';
}

/**
 * The session profile with PVA-12's recent window set (m6): `last-n-reported` (n = 4) follows the latest reported
 * weeks of each upload; `fixed-slots` keeps the workbook-compatible W40–43 columns. Other thresholds are kept.
 */
export function withRecentMode(profile: { id?: string; name: string; body: ThresholdProfileBody } | null, mode: string): { name: string; body: ThresholdProfileBody } {
  const base: ThresholdProfileBody = profile?.body ?? { values: {}, isTeamDefault: false };
  const pva12 = { ...(base.values['PVA-12'] ?? {}), recentMode: mode, ...(mode === 'last-n-reported' ? { recentN: base.values['PVA-12']?.['recentN'] ?? 4 } : {}) };
  const name = `${(profile?.name ?? 'Workbook defaults').replace(/ · (last 4 reported|workbook slots)$/, '')} · ${mode === 'last-n-reported' ? 'last 4 reported' : 'workbook slots'}`;
  return { name, body: { ...base, isTeamDefault: false, values: { ...base.values, 'PVA-12': pva12 } } };
}

/** The Checks page. */
export default function ChecksPage(): ReactElement {
  const checks = useSession((s) => s.checks);
  const checking = useSession((s) => s.checking);
  const datasets = useSession((s) => s.datasets);
  const runChecks = useSession((s) => s.runChecks);
  const setProfile = useSession((s) => s.setProfile);
  const profile = useSession((s) => s.profile);
  const profileSource = useSession((s) => s.profileSource);
  const [severities, setSeverities] = useState<Set<CheckSeverity>>(new Set(['high', 'review', 'info']));
  // Deep link from a chart's "Show findings" badge: ?group=PVA&q=612.
  const params = useRouter((s) => s.params);
  const [group, setGroup] = useState<CheckGroup | 'all'>(GROUPS.some((g) => g.id === params.group) ? (params.group as CheckGroup) : 'all');
  const [search, setSearch] = useState(params.q ?? '');
  useEffect(() => {
    if (params.group && GROUPS.some((g) => g.id === params.group)) setGroup(params.group as CheckGroup);
    if (params.q !== undefined) setSearch(params.q);
  }, [params.group, params.q]);
  const [checkId, setCheckId] = useState('');
  const [expanded, setExpanded] = useState<string | null>(null);
  const [sourceOf, setSourceOf] = useState<Finding | null>(null);
  const all = useMemo(() => checks?.results.flatMap((r) => r.findings) ?? [], [checks]);
  const shown = useMemo(() => filterFindings(all, { severities, group, search, ...(checkId ? { checkId } : {}) }), [all, severities, group, search, checkId]);
  const count = (s: CheckSeverity): number => all.filter((f) => f.severity === s).length;

  return (
    <div className="stack" style={{ gap: 16 }}>
      <div className="page-header">
        <div className="grow">
          <h1>Checks</h1>
          <p>Every upload is checked automatically by the built-in rule library. Each finding names its rule, the thresholds used and the source cells.</p>
        </div>
        <span className="small muted" data-testid="active-profile">
          Thresholds: {profileLabel(profile, profileSource)} · <a href="#/settings">change</a>
        </span>
        <button type="button" className="btn" onClick={() => void runChecks()} disabled={checking || datasets.length === 0}>
          <Icon name="refresh" size="sm" /> Re-run checks
        </button>
      </div>
      {datasets.some((d) => d.kind === 'pva-workbook') ? (
        <div className="row small">
          <Segmented
            label="PVA-12 recent window"
            hideLabel={false}
            value={recentMode(profile?.body) === 'last-n-reported' ? 'last-n-reported' : 'fixed-slots'}
            options={[
              { value: 'fixed-slots', label: 'Workbook slots (W40–43)' },
              { value: 'last-n-reported', label: 'Last 4 reported weeks' },
            ]}
            onChange={(v) => void setProfile(withRecentMode(profile, v))}
          />
          <span className="xs muted">The workbook's own Review uses fixed column slots; “last 4 reported” moves with each new upload.</span>
        </div>
      ) : null}
      {datasets.length === 0 ? (
        <EmptyState icon="check" title="No data checked yet" action={<a href="#/">Upload on Home</a>}>
          Checks run as soon as a workbook is loaded.
        </EmptyState>
      ) : checking && !checks ? (
        <Skeleton count={6} height={28} />
      ) : (
        <>
          <div className="kpis">
            {(['high', 'review', 'info'] as const).map((s) => (
              <div className="kpi" key={s}>
                <div className="kpi-label">
                  <SeverityBadge severity={s} />
                </div>
                <div className="kpi-v">{fmtInt(count(s))}</div>
              </div>
            ))}
            <div className="kpi">
              <div className="kpi-label">Checks run</div>
              <div className="kpi-v">{fmtInt(checks?.results.length ?? 0)}</div>
            </div>
          </div>
          <section className="card" aria-labelledby="reg-h">
            <div className="card-title">
              <h2 id="reg-h">Finding register</h2>
              <span className="small muted" role="status">
                {plural(shown.length, 'finding')} shown of {fmtInt(all.length)}
              </span>
            </div>
            <div className="row" style={{ marginBottom: 12 }}>
              <fieldset className="row">
                <legend className="sr-only">Severity</legend>
                {(['high', 'review', 'info'] as const).map((s) => (
                  <label key={s} className="check">
                    <input
                      type="checkbox"
                      checked={severities.has(s)}
                      onChange={(e) => {
                        const n = new Set(severities);
                        if (e.target.checked) n.add(s);
                        else n.delete(s);
                        setSeverities(n);
                      }}
                    />
                    {s === 'high' ? 'High' : s === 'review' ? 'Review' : 'Info'}
                  </label>
                ))}
              </fieldset>
              <select className="select" aria-label="Check group" value={group} onChange={(e) => setGroup(e.target.value as CheckGroup | 'all')}>
                <option value="all">All groups</option>
                {GROUPS.map((g) => (
                  <option key={g.id} value={g.id}>
                    {g.label}
                  </option>
                ))}
              </select>
              <select className="select" aria-label="Check" value={checkId} onChange={(e) => setCheckId(e.target.value)}>
                <option value="">All checks</option>
                {checks?.results.map((r) => (
                  <option key={r.checkId} value={r.checkId}>
                    {r.checkId} {CHECK_NAMES.get(r.checkId) ?? ''} ({r.findings.length})
                  </option>
                ))}
              </select>
              <input className="input" type="search" placeholder="Search findings" aria-label="Search findings" value={search} onChange={(e) => setSearch(e.target.value)} />
            </div>
            {shown.length === 0 ? (
              <EmptyState icon="check" title="No findings match">
                Relax the severity or group filters.
              </EmptyState>
            ) : (
              <div className="table-wrap" tabIndex={0} style={{ maxHeight: 560 }}>
                <table className="table">
                  <thead>
                    <tr>
                      <th scope="col">Severity</th>
                      <th scope="col">Check</th>
                      <th scope="col">Entity</th>
                      <th scope="col">Finding</th>
                      <th scope="col" className="num">Hours</th>
                      <th scope="col">
                        <span className="sr-only">Actions</span>
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {shown.map((f) => (
                      <Fragment key={f.id}>
                        <tr>
                          <td>
                            <SeverityBadge severity={f.severity} />
                          </td>
                          <td className="nowrap" title={CHECK_NAMES.get(f.checkId)}>
                            {f.checkId}
                            <div className="xs muted">{CHECK_NAMES.get(f.checkId)}</div>
                          </td>
                          <td>{f.entity.label ?? f.entity.key}</td>
                          <td>{f.message}</td>
                          <td className="num">{f.hours !== undefined ? fmtInt(f.hours) : ''}</td>
                          <td className="nowrap">
                            <button type="button" className="btn sm" aria-expanded={expanded === f.id} onClick={() => setExpanded(expanded === f.id ? null : f.id)}>
                              Evidence
                            </button>{' '}
                            <button type="button" className="btn sm" disabled={f.sourceRefs.length === 0} title={f.sourceRefs.length === 0 ? 'Aggregate finding – no single source cell' : undefined} onClick={() => setSourceOf(f)}>
                              Show source
                            </button>{' '}
                            <button type="button" className="btn sm primary" onClick={() => showMe(f.showMe, f.checkId)}>
                              Show me
                            </button>
                          </td>
                        </tr>
                        {expanded === f.id ? (
                          <tr>
                            <td colSpan={6}>
                              <div className="grid grid-3 small">
                                <div>
                                  <h3 className="section-label">Values</h3>
                                  <ul style={{ margin: 0, paddingLeft: 18 }}>
                                    {Object.entries(f.values).map(([k, v]) => (
                                      <li key={k}>
                                        {k}: {fmtValue(v)}
                                      </li>
                                    ))}
                                  </ul>
                                </div>
                                <div>
                                  <h3 className="section-label">Thresholds used</h3>
                                  <ul style={{ margin: 0, paddingLeft: 18 }}>
                                    {Object.entries(f.thresholdsUsed).map(([k, v]) => (
                                      <li key={k}>
                                        {k}: {Array.isArray(v) ? v.join(', ') : fmtValue(v)}
                                      </li>
                                    ))}
                                    {Object.keys(f.thresholdsUsed).length === 0 ? <li>None (structural check)</li> : null}
                                  </ul>
                                </div>
                                <div>
                                  <h3 className="section-label">Source</h3>
                                  <ul style={{ margin: 0, paddingLeft: 18 }}>
                                    {f.sourceRefs.slice(0, 12).map((r, i) => (
                                      <li key={i}>
                                        {r.fileName} · {r.sheet}!{r.cell ?? r.range ?? (r.row ? `row ${r.row}` : '')}
                                      </li>
                                    ))}
                                    {f.sourceRefs.length === 0 ? <li>Aggregate finding – see the chart.</li> : null}
                                    {f.sourceRefs.length > 12 ? <li>… {f.sourceRefs.length - 12} more</li> : null}
                                  </ul>
                                </div>
                              </div>
                            </td>
                          </tr>
                        ) : null}
                      </Fragment>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>
        </>
      )}
      {sourceOf ? (
        <SourceDialog open onOpenChange={(o) => !o && setSourceOf(null)} subject={`${sourceOf.checkId} · ${sourceOf.entity.label ?? sourceOf.entity.key}`} cells={sourceOf.sourceRefs.map(toDatumSourceRef)} />
      ) : null}
      <InspectorContent title="Check results">
        <ul className="stack" style={{ listStyle: 'none', margin: 0, padding: 0, gap: 6 }}>
          {checks?.results.map((r) => (
            <li key={r.checkId} className="row between small">
              <button type="button" className="btn sm ghost" onClick={() => setCheckId(r.checkId)} aria-label={`Show ${r.checkId} findings`}>
                {r.checkId}
              </button>
              <span className="muted" title={r.summary ?? r.error}>{r.status === 'not-enough-data' ? 'not enough data' : r.status === 'error' ? 'error' : `${r.findings.length} findings`}</span>
              <SeverityBadge severity={r.severity} />
            </li>
          ))}
        </ul>
      </InspectorContent>
    </div>
  );
}
