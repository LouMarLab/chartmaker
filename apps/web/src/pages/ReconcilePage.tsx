/**
 * Reconcile datasets (QA 2026-12-02 improvement idea 4): pick two uploads that carry the same table (P6
 * assignments, P6 history, Planned vs Actual weekly hours, the PSR long table), see what is only in A, only in B and
 * which fields differ, broken down by team and by project, and page through the differences with filters and sort.
 * The comparison runs in the analysis worker (`reconcileDatasets`, the same code as check X-07); rows reach only this
 * tab's UI thread; exports are written in the browser.
 */
import { useEffect, useMemo, useState, type ReactElement } from 'react';
import type { DatasetMeta, Scalar } from '@chartmaker/contracts';
import { RECONCILE_KEYS, type ReconcileGroup, type ReconcileTable } from '@chartmaker/checks';
import { KIND_LABELS, useSession } from '../state/sessionStore';
import { getEngine } from '../integration/engineClient';
import type { ReconciliationView } from '../worker/composeEngine';
import { EmptyState, Skeleton, Tabs } from '../components/ui';
import { fmtDelta, fmtInt, fmtValue, plural } from '../lib/format';
import { datasetLabel, datasetTitle, shortName } from '../lib/datasetLabel';
import { exportTableFile, makeMeta } from '../integration/exporters';
import { toast } from '../state/toastStore';
import { useRouter } from '../router/router';
import {
  breakdownTable,
  comparableTables,
  defaultPair,
  diffExportRows,
  diffRowOrder,
  filterDiffRows,
  NO_FILTERS,
  numericFields,
  summaryTable,
  type DiffFilters,
} from '../reconcile/model';
import { useReconcileUi } from '../reconcile/store';

/** Rows per page of the differences table. */
const PAGE = 100;

function hours(v: number): string {
  return Math.abs(v) >= 100 ? fmtInt(v) : v.toLocaleString('en-US', { maximumFractionDigits: 2 });
}

/** A row-level B − A delta with up to two decimals (`+12.5`, `−0.25`, `0`). */
function signed(v: number): string {
  if (Math.abs(v) < 0.005) return '0';
  return `${v > 0 ? '+' : '−'}${Math.abs(v).toLocaleString('en-US', { maximumFractionDigits: 2 })}`;
}

function Stat({ label, value, testId }: { label: string; value: string; testId: string }): ReactElement {
  return (
    <div className="kpi" data-testid={testId}>
      <div className="kpi-label">{label}</div>
      <div className="kpi-v">{value}</div>
    </div>
  );
}

function DatasetSelect({ id, label, value, options, all, onChange }: { id: string; label: string; value: string; options: DatasetMeta[]; all: DatasetMeta[]; onChange(v: string): void }): ReactElement {
  const cur = options.find((d) => d.id === value);
  return (
    <div className="stack" style={{ gap: 4, minWidth: 0, flex: '1 1 260px' }}>
      <label htmlFor={id} className="small muted">
        {label}
      </label>
      <select id={id} className="select" value={value} onChange={(e) => onChange(e.target.value)} title={cur ? datasetTitle(cur, KIND_LABELS) : undefined} style={{ maxWidth: '100%' }}>
        {options.map((d) => (
          <option key={d.id} value={d.id} title={datasetTitle(d, KIND_LABELS)}>
            {datasetLabel(d, all)} ({KIND_LABELS[d.kind]}){d.dataDate ? ` · data date ${d.dataDate}` : ''}
          </option>
        ))}
      </select>
    </div>
  );
}

function Breakdown({ groups, title, keyLabel, fields, onPick }: { groups: ReconcileGroup[]; title: string; keyLabel: string; fields: { label: string; name: string }[]; onPick(key: string): void }): ReactElement {
  if (!groups.length) return <p className="small muted">No differences.</p>;
  return (
    <div className="table-wrap" tabIndex={0} role="region" aria-label={title} style={{ maxHeight: 360 }}>
      <table className="table" data-testid={`breakdown-${keyLabel.toLowerCase()}`}>
        <caption className="sr-only">{title}</caption>
        <thead>
          <tr>
            <th scope="col">{keyLabel}</th>
            <th scope="col" className="num">
              Only in A
            </th>
            <th scope="col" className="num">
              Only in B
            </th>
            <th scope="col" className="num">
              Changed
            </th>
            {fields.map((f) => (
              <th key={f.name} scope="col" className="num">
                Δ {f.label}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {groups.map((g) => (
            <tr key={g.key}>
              <th scope="row">
                <button type="button" className="link-button" onClick={() => onPick(g.key)} title={`Show the differences of ${keyLabel.toLowerCase()} ${g.key || '–'}`}>
                  {g.key || '–'}
                </button>
              </th>
              <td className="num">{fmtInt(g.onlyInA)}</td>
              <td className="num">{fmtInt(g.onlyInB)}</td>
              <td className="num">{fmtInt(g.changed)}</td>
              {fields.map((f) => (
                <td key={f.name} className="num">
                  {fmtDelta(g.deltas[f.name] ?? 0)}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function DiffTable({ view, a, b }: { view: ReconciliationView; a: DatasetMeta; b: DatasetMeta }): ReactElement {
  const r = view.result;
  const ui = useReconcileUi();
  const f = ui.filters;
  const filtered = useMemo(() => filterDiffRows(r, f), [r, f]);
  const order = useMemo(() => diffRowOrder(r, filtered, f.query, ui.sort), [r, filtered, f.query, ui.sort]);
  const pages = Math.max(1, Math.ceil(order.length / PAGE));
  const pg = Math.min(ui.page, pages - 1);
  const shown = order.slice(pg * PAGE, (pg + 1) * PAGE);
  const setF = (patch: Partial<DiffFilters>): void => ui.set({ filters: { ...f, ...patch }, page: 0 });
  const fieldLabels = Object.keys(r.summary.differing);
  const teams = view.breakdown.byTeam.map((g) => g.key);
  const projects = view.breakdown.byProject.map((g) => g.key);
  const teamLabel = r.columns.find((c) => c.name === 'team')?.label ?? 'Team';
  const projectLabel = r.columns.find((c) => c.name === 'project')?.label ?? 'Project';
  const toggleSort = (col: number): void => ui.set({ sort: ui.sort?.col === col ? (ui.sort.dir === 'asc' ? { col, dir: 'desc' } : null) : { col, dir: 'asc' }, page: 0 });
  const status = `Rows ${fmtInt(order.length ? pg * PAGE + 1 : 0)}–${fmtInt(pg * PAGE + shown.length)} of ${fmtInt(order.length)} differences${order.length !== r.rows.length ? ` matching the filters (${fmtInt(r.rows.length)} in total)` : ''}`;
  const active = !!(f.change || f.field || f.team || f.project || f.query.trim());
  const doExport = (format: 'csv' | 'xlsx'): void => {
    const rows = order.map((i) => filtered[i]!);
    const shownFilters = [
      f.change ? `change: ${f.change}` : '',
      f.field ? `field: ${f.field}` : '',
      f.team ? `${teamLabel.toLowerCase()}: ${f.team || '–'}` : '',
      f.project ? `${projectLabel.toLowerCase()}: ${f.project || '–'}` : '',
      f.query.trim() ? `search: ${f.query.trim()}` : '',
    ].filter(Boolean);
    const meta = makeMeta({
      datasetName: `A = ${shortName(a)} · B = ${shortName(b)}`,
      dataDate: b.dataDate ?? a.dataDate,
      filters: [`table: ${RECONCILE_KEYS[r.table].table}`, `key: ${RECONCILE_KEYS[r.table].key}`, ...shownFilters],
      title: `Differences ${shortName(a)} vs ${shortName(b)}`,
    });
    void exportTableFile(format, diffExportRows(r, rows), meta, [
      { title: 'Summary', result: summaryTable(r) },
      { title: `By ${teamLabel.toLowerCase()}`, result: breakdownTable(r, view.breakdown.byTeam, 'team') },
      { title: `By ${projectLabel.toLowerCase()}`, result: breakdownTable(r, view.breakdown.byProject, 'project') },
    ]).catch((e: unknown) => toast('error', 'Export failed', e instanceof Error ? e.message : String(e)));
  };
  return (
    <section className="card stack" aria-labelledby="rc-diff-h" style={{ gap: 8 }}>
      <div className="row" style={{ justifyContent: 'space-between', flexWrap: 'wrap', gap: 8 }}>
        <h2 id="rc-diff-h" style={{ margin: 0 }}>
          Differences
        </h2>
        <div className="row" style={{ gap: 6 }} role="group" aria-label="Export differences">
          <span className="small muted">Export differences{active ? ' (filtered)' : ''}:</span>
          <button type="button" className="btn sm" onClick={() => doExport('csv')} disabled={!order.length} title={`Exports the ${plural(order.length, 'row')} the filters show`}>
            CSV
          </button>
          <button type="button" className="btn sm" onClick={() => doExport('xlsx')} disabled={!order.length} title={`Exports the ${plural(order.length, 'row')} the filters show, plus the summary and breakdowns`}>
            Excel
          </button>
        </div>
      </div>
      <div className="row rc-filters" style={{ flexWrap: 'wrap', gap: 8 }}>
        <select className="select" aria-label="Change" value={f.change} onChange={(e) => setF({ change: e.target.value as DiffFilters['change'] })}>
          <option value="">All changes</option>
          <option value="only in A">Only in A</option>
          <option value="only in B">Only in B</option>
          <option value="changed">Changed in both</option>
        </select>
        <select className="select" aria-label="Field that differs" value={f.field} onChange={(e) => setF({ field: e.target.value, ...(e.target.value ? { change: 'changed' as const } : {}) })}>
          <option value="">Any field</option>
          {fieldLabels.map((l) => (
            <option key={l} value={l}>
              {l} ({fmtInt(r.summary.differing[l] ?? 0)})
            </option>
          ))}
        </select>
        <select className="select" aria-label={teamLabel} value={f.team} onChange={(e) => setF({ team: e.target.value })}>
          <option value="">All {teamLabel.toLowerCase()}s</option>
          {teams.map((t) => (
            <option key={t} value={t}>
              {t || '–'}
            </option>
          ))}
        </select>
        <select className="select" aria-label={projectLabel} value={f.project} onChange={(e) => setF({ project: e.target.value })}>
          <option value="">All {projectLabel.toLowerCase()}s</option>
          {projects.map((p) => (
            <option key={p} value={p}>
              {p || '–'}
            </option>
          ))}
        </select>
        <input className="input" type="search" aria-label="Search differences" placeholder="Search differences" value={f.query} onChange={(e) => setF({ query: e.target.value })} style={{ minWidth: 160 }} />
        {active ? (
          <button type="button" className="btn sm ghost" onClick={() => ui.set({ filters: NO_FILTERS, page: 0 })}>
            Clear filters
          </button>
        ) : null}
      </div>
      {order.length === 0 ? (
        <p className="small muted" data-testid="rc-no-rows">
          {r.rows.length ? 'No differences match the filters.' : 'The two datasets agree on every row of this table.'}
        </p>
      ) : (
        <div className="table-wrap" tabIndex={0} role="region" aria-label="Differences between A and B" style={{ maxHeight: 560 }}>
          <table className="table" data-testid="rc-diff-table">
            <caption className="sr-only">Differences between A and B. {status}.</caption>
            <thead>
              <tr>
                {r.columns.map((c, j) => (
                  <th key={c.name} scope="col" className={c.type === 'number' ? 'num' : undefined} aria-sort={ui.sort?.col === j ? (ui.sort.dir === 'asc' ? 'ascending' : 'descending') : 'none'}>
                    <button type="button" className="th-sort" onClick={() => toggleSort(j)} title={`Sort by ${c.label}`}>
                      {c.label}
                      <span aria-hidden="true">{ui.sort?.col === j ? (ui.sort.dir === 'asc' ? ' ▲' : ' ▼') : ''}</span>
                    </button>
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {shown.map((i) => {
                const row = filtered[i]!;
                return (
                  <tr key={String(row.key)} data-change={String(row.change)}>
                    {r.columns.map((c) => {
                      const v: Scalar = row[c.name] ?? null;
                      return (
                        <td key={c.name} className={c.type === 'number' ? 'num' : undefined}>
                          {c.name.endsWith('Delta') && typeof v === 'number' ? signed(v) : fmtValue(v)}
                        </td>
                      );
                    })}
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
      <div className="row" role="navigation" aria-label="Difference pages" style={{ flexWrap: 'wrap' }}>
        <span className="small" role="status" data-testid="rc-status">
          {status}
        </span>
        <span className="header-spacer" />
        <button type="button" className="btn sm" onClick={() => ui.set({ page: 0 })} disabled={pg === 0}>
          First
        </button>
        <button type="button" className="btn sm" onClick={() => ui.set({ page: pg - 1 })} disabled={pg === 0}>
          Previous
        </button>
        <span className="xs muted">
          Page {fmtInt(pg + 1)} of {fmtInt(pages)}
        </span>
        <button type="button" className="btn sm" onClick={() => ui.set({ page: pg + 1 })} disabled={pg >= pages - 1}>
          Next
        </button>
        <button type="button" className="btn sm" onClick={() => ui.set({ page: pages - 1 })} disabled={pg >= pages - 1}>
          Last
        </button>
      </div>
    </section>
  );
}

/** The page. */
export default function ReconcilePage(): ReactElement {
  const datasets = useSession((s) => s.datasets);
  const navigate = useRouter((s) => s.navigate);
  const ui = useReconcileUi();
  const tables = useMemo(() => comparableTables(datasets), [datasets]);
  const usable = tables.filter((t) => t.comparable);
  const current = usable.find((t) => t.table === ui.table) ?? usable[0];
  const ids = current?.datasets.map((d) => d.id) ?? [];
  const pair = current ? defaultPair(current) : null;
  const aId = ui.a && ids.includes(ui.a) ? ui.a : (pair?.[0] ?? null);
  const bId = ui.b && ids.includes(ui.b) && ui.b !== aId ? ui.b : (ids.find((x) => x !== aId && x === pair?.[1]) ?? ids.find((x) => x !== aId) ?? null);
  const a = datasets.find((d) => d.id === aId);
  const b = datasets.find((d) => d.id === bId);
  const key = JSON.stringify([current?.table, aId, bId, ui.tolerance]);
  const [state, setState] = useState<{ key: string; view: ReconciliationView | null; error?: string } | null>(null);

  useEffect(() => {
    if (!current || !aId || !bId) return;
    let cancel = false;
    getEngine()
      .reconcileDatasets(aId, bId, current.table, ui.tolerance)
      .then((view) => !cancel && setState({ key, view }))
      .catch((e: unknown) => !cancel && setState({ key, view: null, error: e instanceof Error ? e.message : String(e) }));
    return () => {
      cancel = true;
    };
    // `key` captures the inputs.
  }, [key]);

  const header = (
    <div className="page-header">
      <div className="grow">
        <h1>Reconcile datasets</h1>
        <p>Compare two uploads of the same data row by row: what is only in one of them, which values differ, and where. The comparison runs in this browser tab; nothing is sent anywhere.</p>
      </div>
    </div>
  );
  const notComparable = tables.filter((t) => !t.comparable);

  if (!current) {
    return (
      <div className="stack rc-page">
        {header}
        <EmptyState
          icon="table"
          title="Load two uploads of the same kind to compare them"
          action={
            <button type="button" className="btn primary" onClick={() => navigate('/')}>
              Go to Home to upload
            </button>
          }
        >
          <p data-testid="rc-empty">
            {datasets.length === 0 ? 'No data is loaded. ' : `${plural(datasets.length, 'dataset')} loaded, but no table is in two of them. `}
            You can compare P6 assignments (e.g. the Rebalancing workbook’s P6_Data with the Queries export’s Query2), P6 weekly history, Planned vs Actual weekly hours or the PSR long table – each needs two uploads that carry it.
          </p>
          <ul className="small" style={{ textAlign: 'left' }}>
            {tables.map((t) => (
              <li key={t.table}>
                {t.label}: {t.datasets.length ? `${plural(t.datasets.length, 'upload')} (${t.datasets.map((d) => shortName(d)).join(', ')})` : 'not loaded'} – rows are matched on {RECONCILE_KEYS[t.table].key}
              </li>
            ))}
          </ul>
        </EmptyState>
      </div>
    );
  }

  const view = state && state.key === key ? state.view : null;
  const r = view?.result;
  const nums = r ? numericFields(r) : [];
  const swap = (): void => ui.set({ a: bId, b: aId, page: 0 });
  return (
    <div className="stack rc-page" style={{ gap: 16 }}>
      {header}
      <section className="card stack" aria-labelledby="rc-pick-h" style={{ gap: 8 }}>
        <h2 id="rc-pick-h" style={{ margin: 0 }}>
          What to compare
        </h2>
        <div className="row" style={{ flexWrap: 'wrap', gap: 12, alignItems: 'flex-end' }}>
          <div className="stack" style={{ gap: 4 }}>
            <label htmlFor="rc-table" className="small muted">
              Table
            </label>
            <select id="rc-table" className="select" value={current.table} onChange={(e) => ui.set({ table: e.target.value as ReconcileTable, a: null, b: null, filters: NO_FILTERS, sort: null, page: 0 })}>
              {usable.map((t) => (
                <option key={t.table} value={t.table}>
                  {t.label} ({plural(t.datasets.length, 'upload')})
                </option>
              ))}
            </select>
          </div>
          <DatasetSelect id="rc-a" label="A (from)" value={aId ?? ''} options={current.datasets} all={datasets} onChange={(v) => ui.set({ a: v, ...(v === bId ? { b: aId } : {}), page: 0 })} />
          <button type="button" className="btn sm" onClick={swap} aria-label="Swap A and B" title="Swap A and B">
            ⇄ Swap
          </button>
          <DatasetSelect id="rc-b" label="B (to)" value={bId ?? ''} options={current.datasets} all={datasets} onChange={(v) => ui.set({ b: v, ...(v === aId ? { a: bId } : {}), page: 0 })} />
          <div className="stack" style={{ gap: 4 }}>
            <label htmlFor="rc-tol" className="small muted">
              Tolerance (h)
            </label>
            <input
              id="rc-tol"
              className="input"
              type="number"
              min={0}
              max={1000}
              step={0.01}
              value={ui.tolerance}
              onChange={(e) => {
                const v = Number(e.target.value);
                if (e.target.value !== '' && Number.isFinite(v) && v >= 0 && v <= 1000) ui.set({ tolerance: v, page: 0 });
              }}
              style={{ width: 90 }}
            />
          </div>
        </div>
        <p className="xs muted" style={{ margin: 0 }} data-testid="rc-key">
          Rows are matched on <strong>{RECONCILE_KEYS[current.table].key}</strong>; compared: {RECONCILE_KEYS[current.table].fields}. Numbers within the tolerance count as equal; a blank against a number differs.
        </p>
        {notComparable.length ? (
          <p className="xs muted" style={{ margin: 0 }} data-testid="rc-not-comparable">
            Not comparable now: {notComparable.map((t) => `${t.label} (${t.datasets.length ? 'only one upload carries it' : 'not loaded'})`).join('; ')}.
          </p>
        ) : null}
      </section>

      {!a || !b ? null : !state || state.key !== key ? (
        <Skeleton count={6} />
      ) : !view || !r ? (
        <p className="callout danger">{state.error ?? 'One of the two datasets is no longer loaded.'}</p>
      ) : (
        <>
          <section className="card stack" aria-labelledby="rc-sum-h" data-testid="rc-summary" style={{ gap: 10 }}>
            <h2 id="rc-sum-h" style={{ margin: 0 }}>
              Summary
            </h2>
            <p className="small" style={{ margin: 0 }}>
              <strong>A</strong> = <span title={datasetTitle(a, KIND_LABELS)}>{datasetLabel(a, datasets)}</span>
              {a.dataDate ? ` (data date ${a.dataDate})` : ''} · <strong>B</strong> = <span title={datasetTitle(b, KIND_LABELS)}>{datasetLabel(b, datasets)}</span>
              {b.dataDate ? ` (data date ${b.dataDate})` : ''}
            </p>
            <div className="kpis">
              <Stat label="Only in A" value={fmtInt(r.summary.onlyInA)} testId="rc-only-a" />
              <Stat label="Only in B" value={fmtInt(r.summary.onlyInB)} testId="rc-only-b" />
              <Stat label="In both, changed" value={`${fmtInt(r.summary.changedKeys)} of ${fmtInt(r.summary.common)}`} testId="rc-changed" />
            </div>
            <div className="table-wrap" tabIndex={0} role="region" aria-label="Differences per field and totals">
              <table className="table" data-testid="rc-fields">
                <caption className="sr-only">Rows that differ per field, and the totals of A and B</caption>
                <thead>
                  <tr>
                    <th scope="col">Field</th>
                    <th scope="col" className="num">
                      Rows that differ
                    </th>
                    <th scope="col" className="num">
                      Total A
                    </th>
                    <th scope="col" className="num">
                      Total B
                    </th>
                    <th scope="col" className="num">
                      Δ (B − A)
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {Object.entries(r.summary.differing).map(([label, n]) => {
                    const t = r.summary.totals[label];
                    return (
                      <tr key={label} data-field={label}>
                        <th scope="row">
                          <button type="button" className="link-button" onClick={() => ui.set({ filters: { ...NO_FILTERS, field: label, change: 'changed' }, page: 0 })} title={`Show the rows where ${label} differs`}>
                            {label}
                          </button>
                        </th>
                        <td className="num">{fmtInt(n)}</td>
                        <td className="num">{t ? hours(t.a) : '–'}</td>
                        <td className="num">{t ? hours(t.b) : '–'}</td>
                        <td className="num" data-testid={t ? `rc-delta-${label}` : undefined}>
                          {t ? fmtDelta(t.b - t.a) : '–'}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
            {r.summary.duplicateKeysA || r.summary.duplicateKeysB ? (
              <p className="callout warning small" style={{ margin: 0 }}>
                {fmtInt(r.summary.duplicateKeysA)} row(s) of A and {fmtInt(r.summary.duplicateKeysB)} of B repeat a key; only the first row of each key is compared.
              </p>
            ) : null}
          </section>

          <section className="card stack" aria-labelledby="rc-br-h" style={{ gap: 8 }}>
            <h2 id="rc-br-h" style={{ margin: 0 }}>
              Where the differences are
            </h2>
            <Tabs
              label="Breakdown"
              tabs={[
                {
                  value: 'team',
                  label: `By ${(r.columns.find((c) => c.name === 'team')?.label ?? 'Team').toLowerCase()}`,
                  content: <Breakdown groups={view.breakdown.byTeam} title="Differences by team" keyLabel={r.columns.find((c) => c.name === 'team')?.label ?? 'Team'} fields={nums} onPick={(k) => ui.set({ filters: { ...NO_FILTERS, team: k }, page: 0 })} />,
                },
                {
                  value: 'project',
                  label: `By ${(r.columns.find((c) => c.name === 'project')?.label ?? 'Project').toLowerCase()}`,
                  content: <Breakdown groups={view.breakdown.byProject} title="Differences by project" keyLabel={r.columns.find((c) => c.name === 'project')?.label ?? 'Project'} fields={nums} onPick={(k) => ui.set({ filters: { ...NO_FILTERS, project: k }, page: 0 })} />,
                },
              ]}
            />
          </section>

          <DiffTable view={view} a={a} b={b} />
        </>
      )}
    </div>
  );
}
