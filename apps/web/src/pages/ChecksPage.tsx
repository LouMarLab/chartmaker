/**
 * Check register: every finding of the automatic check run, with severity, counts, evidence (the numbers behind the
 * message, the rule and thresholds used, the data read), source references, and "Show me" (opens Explore with the
 * preset and filter). States exactly which datasets the register covers (QA CM-05) and lists the checks that did not
 * run as "Not run", never as OK (QA CM-03).
 */
import { Fragment, useEffect, useMemo, useState, type ReactElement } from 'react';
import { useRouter } from '../router/router';
import type { CheckGroup, CheckResult, CheckSeverity, DatasetMeta, Finding, ThresholdProfileBody } from '@chartmaker/contracts';
import { KIND_LABELS, profileLabel, useCheckScope, useSession } from '../state/sessionStore';
import { showMe } from '../checks/showMe';
import { CHECK_DEFINITIONS } from '@chartmaker/checks';
import { CheckStatusBadge, EmptyState, notRunReasonOf, PAGE_SIZE, Pager, Segmented, SeverityBadge, Skeleton } from '../components/ui';
import { Icon } from '../components/Icon';
import { fmtInt, plural } from '../lib/format';
import { InspectorContent } from '../shell/Inspector';
import { SourceDialog } from '../components/SourceDialog';
import { toDatumSourceRef } from '../explore/chartSpec';
import { compareFindings, contributors, evidenceValue, findingScope, humanKey, ruleText, runCounts } from '../checks/register';
import { NOT_CHECKED, SCOPE_SLOTS, SLOT_LABELS, slotOf, unitOf, type ScopeSlot } from '../worker/sources';

const GROUPS: { id: CheckGroup; label: string }[] = [
  { id: 'PVA', label: 'Planned vs Actual / PSR' },
  { id: 'P6', label: 'P6 assignments' },
  { id: 'H', label: 'P6 history' },
  { id: 'RB', label: 'Rebalancing data' },
  { id: 'X', label: 'Cross-dataset' },
];

const DEFINITIONS = new Map(CHECK_DEFINITIONS.map((d) => [d.id, d]));
const CHECK_NAMES = new Map(CHECK_DEFINITIONS.map((d) => [d.id, d.name]));

const groupOf = (checkId: string): CheckGroup => (checkId.split('-')[0] ?? 'X') as CheckGroup;

/** Filters findings for the register, in the register's deterministic order (exported for tests). */
export function filterFindings(findings: readonly Finding[], opts: { severities: Set<CheckSeverity>; group: CheckGroup | 'all'; search: string; checkId?: string }): Finding[] {
  const q = opts.search.trim().toLowerCase();
  return findings
    .filter((f) => opts.severities.has(f.severity))
    .filter((f) => opts.group === 'all' || groupOf(f.checkId) === opts.group)
    .filter((f) => !opts.checkId || f.checkId === opts.checkId)
    .filter((f) => !q || f.message.toLowerCase().includes(q) || f.checkId.toLowerCase().includes(q) || (f.entity.label ?? f.entity.key).toLowerCase().includes(q))
    .sort(compareFindings);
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

/** `2026-12-02T14:05:00Z` → `2026-12-02 14:05` (local time). */
function fmtUploaded(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  const p = (n: number): string => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`;
}

/** One upload (its datasets) as a line: file, kinds, upload time, data date. */
function uploadLine(members: readonly DatasetMeta[]): string {
  const first = members[0]!;
  const dates = [...new Set(members.map((m) => m.dataDate).filter(Boolean))];
  return `${first.fileName} – ${members.map((m) => KIND_LABELS[m.kind]).join(' + ')} · uploaded ${fmtUploaded(first.uploadedAt)}${dates.length ? ` · data date ${dates.join(', ')}` : ''}`;
}

/** "What this register covers": the check scope per slot, with the choice of upload (QA CM-05). */
function ScopePanel(): ReactElement | null {
  const datasets = useSession((s) => s.datasets);
  const selection = useSession((s) => s.checkSelection);
  const setCheckSelection = useSession((s) => s.setCheckSelection);
  const checking = useSession((s) => s.checking);
  const scope = useCheckScope();
  const slots = SCOPE_SLOTS.filter((slot) => datasets.some((d) => slotOf(d.kind) === slot));
  if (!slots.length) return null;
  const dupCount = Object.keys(scope.duplicateOf).length;
  return (
    <section className="card scope-panel" aria-labelledby="scope-h" data-testid="check-scope">
      <div className="card-title">
        <h2 id="scope-h">What this register covers</h2>
        {checking ? <span className="small muted">Re-running…</span> : null}
      </div>
      <ul className="stack scope-list">
        {slots.map((slot) => {
          const inSlot = datasets.filter((d) => slotOf(d.kind) === slot && !scope.duplicateOf[d.id]);
          const uploads = [...new Map(inSlot.map((d) => [unitOf(d), inSlot.filter((x) => unitOf(x) === unitOf(d))])).values()];
          const current = scope.current.filter((d) => slotOf(d.kind) === slot);
          const previous = scope.previous.filter((d) => slotOf(d.kind) === slot);
          const sel = selection[slot];
          const value = sel === NOT_CHECKED ? NOT_CHECKED : sel ? (uploads.find((u) => u.some((m) => m.id === sel || m.id === scope.duplicateOf[sel]))?.[0]?.id ?? '') : '';
          return (
            <li key={slot} className="scope-slot" data-slot={slot}>
              <div className="row between" style={{ alignItems: 'baseline' }}>
                <strong className="small">{SLOT_LABELS[slot]}</strong>
                <select
                  className="select sm"
                  aria-label={`${SLOT_LABELS[slot]} the checks read`}
                  value={value}
                  onChange={(e) => void setCheckSelection(slot as ScopeSlot, e.target.value === '' ? null : e.target.value)}
                  disabled={checking}
                >
                  <option value="">Newest data (default)</option>
                  {uploads.length > 1
                    ? uploads.map((u) => (
                        <option key={u[0]!.id} value={u[0]!.id}>
                          {u[0]!.fileName} · uploaded {fmtUploaded(u[0]!.uploadedAt)}
                        </option>
                      ))
                    : null}
                  <option value={NOT_CHECKED}>Leave out of the checks</option>
                </select>
              </div>
              {current.length ? (
                <p className="small" style={{ margin: '4px 0 0' }}>
                  <span className="badge ok">Checked</span> {uploadLine(current)}
                </p>
              ) : (
                <p className="small muted" style={{ margin: '4px 0 0' }}>
                  <span className="badge neutral">Left out</span> No check reads this data.
                </p>
              )}
              {previous.length ? (
                <p className="small" style={{ margin: '4px 0 0' }}>
                  <span className="badge neutral">Compared</span> {uploadLine(previous)} <span className="muted">– read only by the between-upload checks (P6-26…28, H-09/10, X-05, X-07).</span>
                </p>
              ) : null}
            </li>
          );
        })}
      </ul>
      {dupCount ? (
        <p className="xs muted" style={{ margin: '8px 0 0' }}>
          {plural(dupCount, 'dataset')} repeat an earlier upload exactly (same content) and {dupCount === 1 ? 'is' : 'are'} counted once.
        </p>
      ) : null}
      <p className="xs muted" style={{ margin: '4px 0 0' }}>
        By default the checks read, per slot, the upload with the newest data date; at an equal data date the Rebalancing workbook is preferred over the raw P6 pull it was built on, and the two are compared. The same files always give the same register, whatever order they were uploaded in.
      </p>
    </section>
  );
}

/** The numbers behind a finding, its rule, the data it read and its source (QA CM-18). */
function Evidence({ f, result, all, names }: { f: Finding; result: CheckResult | undefined; all: readonly Finding[]; names: Map<string, string> }): ReactElement {
  const def = DEFINITIONS.get(f.checkId);
  const scope = findingScope(f);
  const counts = Object.entries(result?.counts ?? {}).filter(([k]) => k !== 'findings');
  const others = f.sourceRefs.length === 0 ? contributors(f, all) : [];
  const values = Object.entries(f.values).filter(([k]) => !/Id$/.test(k));
  return (
    <div className="evidence" data-testid="evidence">
      <div>
        <h3 className="section-label">Numbers</h3>
        {values.length ? (
          <dl className="evidence-list">
            {values.map(([k, v]) => (
              <Fragment key={k}>
                <dt>{humanKey(k)}</dt>
                <dd>{evidenceValue(k, v)}</dd>
              </Fragment>
            ))}
            {f.hours !== undefined ? (
              <>
                <dt>Hours involved</dt>
                <dd>{evidenceValue('hours', f.hours)}</dd>
              </>
            ) : null}
          </dl>
        ) : (
          <p className="small muted">The message states the numbers.</p>
        )}
      </div>
      <div>
        <h3 className="section-label">Rule and thresholds</h3>
        {def ? <p className="small" style={{ margin: '0 0 6px' }}>{ruleText(def.logic, f.thresholdsUsed)}</p> : null}
        {Object.keys(f.thresholdsUsed).length ? (
          <dl className="evidence-list">
            {Object.entries(f.thresholdsUsed).map(([k, v]) => (
              <Fragment key={k}>
                <dt>{def?.thresholds.find((t) => t.key === k)?.label ?? humanKey(k)}</dt>
                <dd>{evidenceValue(k, v)}</dd>
              </Fragment>
            ))}
          </dl>
        ) : (
          <p className="small muted">No thresholds (structural check).</p>
        )}
      </div>
      <div>
        <h3 className="section-label">Data and source</h3>
        {result?.datasetIds.length ? <p className="small" style={{ margin: '0 0 6px' }}>Read: {result.datasetIds.map((id) => names.get(id) ?? id).join('; ')}.</p> : null}
        {scope.length ? <p className="small" style={{ margin: '0 0 6px' }}>Scope: {scope.join('; ')}.</p> : null}
        {counts.length ? (
          <p className="small muted" style={{ margin: '0 0 6px' }}>
            Check totals: {counts.map(([k, v]) => `${humanKey(k)} ${evidenceValue(k, v)}`).join(' · ')}
          </p>
        ) : null}
        {f.sourceRefs.length ? (
          <ul style={{ margin: 0, paddingLeft: 18 }} className="small">
            {f.sourceRefs.slice(0, 12).map((r, i) => (
              <li key={i}>
                {r.fileName} · {r.sheet}!{r.cell ?? r.range ?? (r.row ? `row ${r.row}` : '')}
              </li>
            ))}
            {f.sourceRefs.length > 12 ? <li>… {f.sourceRefs.length - 12} more (Show source lists them all)</li> : null}
          </ul>
        ) : (
          <p className="small" style={{ margin: 0 }}>
            An aggregate over many rows, so there is no single source cell. <em>Show me</em> opens the rows behind it.
          </p>
        )}
        {others.length ? (
          <>
            <h4 className="section-label" style={{ marginTop: 8 }}>
              Largest other findings of {f.checkId}
            </h4>
            <ul style={{ margin: 0, paddingLeft: 18 }} className="small">
              {others.map((o) => (
                <li key={o.id}>
                  {o.entity.label ?? o.entity.key}: {evidenceValue('hours', o.hours ?? 0)} h
                </li>
              ))}
            </ul>
          </>
        ) : null}
      </div>
    </div>
  );
}

/** The checks that did not run, with the reason and the data they need (QA CM-03). */
function NotRunList({ results }: { results: readonly CheckResult[] }): ReactElement | null {
  if (!results.length) return null;
  return (
    <details className="card not-run" data-testid="not-run">
      <summary>
        <strong>{plural(results.length, 'check')} not run</strong> <span className="small muted">– the data they need is not in the register's scope (not counted as OK)</span>
      </summary>
      <ul className="stack small" style={{ listStyle: 'none', margin: '8px 0 0', padding: 0, gap: 4 }}>
        {results.map((r) => {
          const def = DEFINITIONS.get(r.checkId);
          return (
            <li key={r.checkId}>
              <span className="badge neutral">Not run</span> <strong>{r.checkId}</strong> {def?.name} – {notRunReasonOf(r)}
              {def?.datasets.length ? <span className="muted"> (reads: {def.datasets.map((k) => KIND_LABELS[k]).join(' / ')})</span> : null}
            </li>
          );
        })}
      </ul>
    </details>
  );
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
  const [page, setPage] = useState(0);
  const all = useMemo(() => checks?.results.flatMap((r) => r.findings) ?? [], [checks]);
  const resultOf = useMemo(() => new Map((checks?.results ?? []).map((r) => [r.checkId, r])), [checks]);
  const names = useMemo(() => new Map(datasets.map((d) => [d.id, d.name])), [datasets]);
  const shown = useMemo(() => filterFindings(all, { severities, group, search, ...(checkId ? { checkId } : {}) }), [all, severities, group, search, checkId]);
  useEffect(() => setPage(0), [severities, group, search, checkId, checks]);
  const pageRows = shown.slice(page * PAGE_SIZE, (page + 1) * PAGE_SIZE);
  const count = (s: CheckSeverity): number => all.filter((f) => f.severity === s).length;
  const run = runCounts(checks);

  return (
    <div className="stack checks-page" style={{ gap: 16 }}>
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
      ) : (
        <>
          <ScopePanel />
          {checking && !checks ? (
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
                <div className="kpi" data-testid="checks-run">
                  <div className="kpi-label">Checks run</div>
                  <div className="kpi-v">
                    {fmtInt(run.ran)} <span className="small muted">of {fmtInt(run.total)}</span>
                  </div>
                  {run.notRun ? <div className="xs muted">{fmtInt(run.notRun)} not run – no data for them</div> : null}
                </div>
              </div>
              <NotRunList results={run.notRunResults} />
              <section className="card register" aria-labelledby="reg-h">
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
                        {r.checkId} {CHECK_NAMES.get(r.checkId) ?? ''} ({r.status === 'not-enough-data' ? 'not run' : r.status === 'error' ? 'error' : r.findings.length})
                      </option>
                    ))}
                  </select>
                  <input className="input" type="search" placeholder="Search findings" aria-label="Search findings" value={search} onChange={(e) => setSearch(e.target.value)} />
                </div>
                {checkId && resultOf.get(checkId)?.status === 'not-enough-data' ? (
                  <p className="callout small" role="status">
                    {checkId} did not run: {notRunReasonOf(resultOf.get(checkId)!)}.
                  </p>
                ) : null}
                {shown.length === 0 ? (
                  <EmptyState icon="check" title="No findings match">
                    Relax the severity or group filters.
                  </EmptyState>
                ) : (
                  <>
                    <div className="table-wrap register-wrap">
                      <table className="table register-table">
                        <colgroup>
                          <col className="c-sev" />
                          <col className="c-check" />
                          <col className="c-entity" />
                          <col className="c-finding" />
                          <col className="c-hours" />
                          <col className="c-actions" />
                        </colgroup>
                        <thead>
                          <tr>
                            <th scope="col">Severity</th>
                            <th scope="col">Check</th>
                            <th scope="col">Entity</th>
                            <th scope="col">Finding</th>
                            <th scope="col" className="num">
                              Hours
                            </th>
                            <th scope="col">
                              <span className="sr-only">Actions</span>
                            </th>
                          </tr>
                        </thead>
                        <tbody>
                          {pageRows.map((f) => (
                            <Fragment key={f.id}>
                              <tr className="finding-row">
                                <td className="c-sev">
                                  <SeverityBadge severity={f.severity} />
                                </td>
                                <td className="c-check" title={CHECK_NAMES.get(f.checkId)}>
                                  <span className="nowrap">{f.checkId}</span>
                                  <div className="xs muted">{CHECK_NAMES.get(f.checkId)}</div>
                                </td>
                                <td className="c-entity">{f.entity.label ?? f.entity.key}</td>
                                <td className="c-finding">{f.message}</td>
                                <td className="c-hours num">{f.hours !== undefined ? fmtInt(f.hours) : ''}</td>
                                <td className="c-actions">
                                  <div className="register-actions">
                                    <button type="button" className="btn sm" aria-expanded={expanded === f.id} onClick={() => setExpanded(expanded === f.id ? null : f.id)}>
                                      Evidence
                                    </button>
                                    {f.sourceRefs.length ? (
                                      <button type="button" className="btn sm" onClick={() => setSourceOf(f)}>
                                        Show source
                                      </button>
                                    ) : null}
                                    <button type="button" className="btn sm primary" onClick={() => showMe(f.showMe, f.checkId)}>
                                      Show me
                                    </button>
                                  </div>
                                </td>
                              </tr>
                              {expanded === f.id ? (
                                <tr className="evidence-row">
                                  <td colSpan={6}>
                                    <Evidence f={f} result={resultOf.get(f.checkId)} all={all} names={names} />
                                  </td>
                                </tr>
                              ) : null}
                            </Fragment>
                          ))}
                        </tbody>
                      </table>
                    </div>
                    <Pager page={page} total={shown.length} onPage={setPage} label="findings" />
                  </>
                )}
              </section>
            </>
          )}
        </>
      )}
      {sourceOf ? (
        <SourceDialog open onOpenChange={(o) => !o && setSourceOf(null)} subject={`${sourceOf.checkId} · ${sourceOf.entity.label ?? sourceOf.entity.key}`} cells={sourceOf.sourceRefs.map(toDatumSourceRef)} />
      ) : null}
      <InspectorContent title="Check results">
        <p className="xs muted" style={{ marginTop: 0 }}>
          {fmtInt(run.ran)} of {fmtInt(run.total)} checks ran; “Not run” = no data for the check in the register's scope.
        </p>
        <ul className="stack" style={{ listStyle: 'none', margin: 0, padding: 0, gap: 6 }}>
          {checks?.results.map((r) => (
            <li key={r.checkId} className="row between small" data-status={r.status}>
              <button type="button" className="btn sm ghost" onClick={() => setCheckId(r.checkId)} aria-label={`Show ${r.checkId} findings`}>
                {r.checkId}
              </button>
              <span className="muted" title={r.status === 'not-enough-data' ? notRunReasonOf(r) : (r.summary ?? r.error)}>
                {r.status === 'not-enough-data' ? 'no data' : r.status === 'error' ? 'error' : plural(r.findings.length, 'finding')}
              </span>
              <CheckStatusBadge result={r} />
            </li>
          ))}
        </ul>
      </InspectorContent>
    </div>
  );
}
