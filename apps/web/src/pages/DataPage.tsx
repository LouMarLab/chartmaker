/**
 * Data: dataset tables (preview of the canonical rows, in the worker), the team master editor, and project mappings
 * (aliases and copy flags). Mapping and team edits re-run the checks and can be saved as a `teamMaster` definition.
 */
import { useEffect, useMemo, useState, type ReactElement } from 'react';
import type { DimTeam, QueryResult, TeamClass, TeamMasterBody, TeamMasterEdit } from '@chartmaker/contracts';
import { KIND_LABELS, tableForKind, useSession } from '../state/sessionStore';
import { getEngine } from '../integration/engineClient';
import { useRouter } from '../router/router';
import { EmptyState, Skeleton, Tabs } from '../components/ui';
import { definitions, listDefinitions, useDefinitions } from '../definitions/definitionsStore';
import { DefinitionsError, type DefinitionRecord } from '../definitions/types';
import { toast } from '../state/toastStore';
import { useUnsaved } from '../state/unsavedWork';
import { fmtValue, fmtInt } from '../lib/format';
import { datasetLabel, datasetTitle, shortName } from '../lib/datasetLabel';
import { tableRowOrder, type TableSort } from '../lib/tableRows';
import { DATA_LOCATION_NOTE } from '../shell/ParseReportDialog';

/** Rows per page of the dataset table. */
const TABLE_PAGE_SIZE = 100;

/** Fields the table never shows as columns (the dataset is named once above the table). */
const HIDDEN_FIELDS = new Set(['dataset', 'datasetId']);

function DatasetPreview(): ReactElement {
  const datasets = useSession((s) => s.datasets);
  const fieldsMap = useSession((s) => s.fields);
  const [id, setId] = useState(datasets[0]?.id ?? '');
  const ds = datasets.find((d) => d.id === id) ?? datasets[0];
  const [res, setRes] = useState<QueryResult | null>(null);
  const [query, setQuery] = useState('');
  const [sort, setSort] = useState<TableSort>(null);
  const [page, setPage] = useState(0);
  useEffect(() => {
    if (!ds) return;
    const fields = (fieldsMap[ds.id] ?? [])
      .filter((f) => !HIDDEN_FIELDS.has(f.name))
      .slice(0, 14)
      .map((f) => f.name);
    let cancel = false;
    setRes(null);
    setPage(0);
    setSort(null);
    // Every row comes to this tab's UI thread for paging, sorting and search (it never leaves the browser).
    void getEngine()
      .query({ datasetIds: [ds.id], table: tableForKind(ds.kind), filters: [], groupBy: [], measures: [], select: fields })
      .then((r) => !cancel && setRes(r));
    return () => {
      cancel = true;
    };
  }, [ds, fieldsMap]);
  const order = useMemo(() => (res ? tableRowOrder(res.columns as ArrayLike<unknown>[], res.rowCount, query, sort) : []), [res, query, sort]);
  if (!ds) return <EmptyState icon="table" title="No datasets loaded" />;
  const pages = Math.max(1, Math.ceil(order.length / TABLE_PAGE_SIZE));
  const pg = Math.min(page, pages - 1);
  const shown = order.slice(pg * TABLE_PAGE_SIZE, (pg + 1) * TABLE_PAGE_SIZE);
  const from = order.length ? pg * TABLE_PAGE_SIZE + 1 : 0;
  const to = pg * TABLE_PAGE_SIZE + shown.length;
  const status = res ? `Rows ${fmtInt(from)}–${fmtInt(to)} of ${fmtInt(order.length)}${query.trim() ? ` matching (${fmtInt(res.rowCount)} in total)` : ''}` : 'Loading rows…';
  const toggleSort = (col: number): void => {
    setSort((s) => (s?.col === col ? (s.dir === 'asc' ? { col, dir: 'desc' } : null) : { col, dir: 'asc' }));
    setPage(0);
  };
  return (
    <div className="stack">
      <div className="row" style={{ flexWrap: 'wrap' }}>
        <label htmlFor="dp-ds" className="small muted">
          Dataset
        </label>
        <select id="dp-ds" className="select" value={ds.id} onChange={(e) => setId(e.target.value)} title={datasetTitle(ds, KIND_LABELS)} style={{ maxWidth: 420 }}>
          {datasets.map((d) => (
            <option key={d.id} value={d.id} title={datasetTitle(d, KIND_LABELS)}>
              {datasetLabel(d, datasets)} ({KIND_LABELS[d.kind]})
            </option>
          ))}
        </select>
        <input
          className="input"
          type="search"
          aria-label="Search rows"
          placeholder="Search rows"
          value={query}
          onChange={(e) => {
            setQuery(e.target.value);
            setPage(0);
          }}
          style={{ minWidth: 180 }}
        />
      </div>
      <p className="xs muted" style={{ margin: 0 }}>
        Table <code>{tableForKind(ds.kind)}</code> of {shortName(ds)} · dataset id <code>{ds.id}</code>
      </p>
      {!res ? (
        <Skeleton count={8} />
      ) : (
        <>
          <div className="table-wrap" tabIndex={0} style={{ maxHeight: 520 }} role="region" aria-label={`Rows of ${shortName(ds)}`}>
            <table className="table">
              <caption className="sr-only">
                Rows of {ds.name}. {status}.
              </caption>
              <thead>
                <tr>
                  {res.fields.map((f, j) => (
                    <th key={f.name} scope="col" aria-sort={sort?.col === j ? (sort.dir === 'asc' ? 'ascending' : 'descending') : 'none'}>
                      <button type="button" className="th-sort" onClick={() => toggleSort(j)} title={`Sort by ${f.label ?? f.name}`}>
                        {f.label ?? f.name}
                        <span aria-hidden="true">{sort?.col === j ? (sort.dir === 'asc' ? ' ▲' : ' ▼') : ''}</span>
                      </button>
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {shown.map((i) => (
                  <tr key={i}>
                    {res.columns.map((c, j) => (
                      <td key={j}>{fmtValue((c as ArrayLike<unknown>)[i])}</td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="row" role="navigation" aria-label="Table pages" style={{ flexWrap: 'wrap' }}>
            <span className="small" role="status" data-testid="data-table-status">
              {status}
            </span>
            <span className="header-spacer" />
            <button type="button" className="btn sm" onClick={() => setPage(0)} disabled={pg === 0}>
              First
            </button>
            <button type="button" className="btn sm" onClick={() => setPage(pg - 1)} disabled={pg === 0}>
              Previous
            </button>
            <span className="xs muted">
              Page {fmtInt(pg + 1)} of {fmtInt(pages)}
            </span>
            <button type="button" className="btn sm" onClick={() => setPage(pg + 1)} disabled={pg >= pages - 1}>
              Next
            </button>
            <button type="button" className="btn sm" onClick={() => setPage(pages - 1)} disabled={pg >= pages - 1}>
              Last
            </button>
          </div>
        </>
      )}
    </div>
  );
}

/** Merges one field edit into the edit list (only changed fields are stored). */
export function upsertTeamEdit(edits: TeamMasterEdit[], code: string, patch: Partial<TeamMasterEdit>): TeamMasterEdit[] {
  const cur = edits.find((e) => e.code === code) ?? { code };
  const next = { ...cur, ...patch };
  return [...edits.filter((e) => e.code !== code), next];
}

function TeamMaster(): ReactElement {
  const teams = useSession((s) => s.teams);
  const overrides = useSession((s) => s.overrides);
  const setTeamEdits = useSession((s) => s.setTeamEdits);
  const [edits, setEdits] = useState<TeamMasterEdit[]>(() => (overrides.teams ?? []) as TeamMasterEdit[]);
  const [q, setQ] = useState('');
  const shown = useMemo(() => teams.filter((t) => !q || `${t.code} ${t.name} ${t.familyName ?? ''}`.toLowerCase().includes(q.toLowerCase())), [teams, q]);
  if (!teams.length) return <EmptyState icon="user" title="No teams yet">The team master is built from the loaded data.</EmptyState>;
  const val = <K extends keyof TeamMasterEdit>(t: DimTeam, k: K, fallback: TeamMasterEdit[K]): TeamMasterEdit[K] => edits.find((e) => e.code === t.code)?.[k] ?? fallback;
  return (
    <div className="stack">
      <div className="row">
        <input className="input" type="search" aria-label="Search teams" placeholder="Search teams" value={q} onChange={(e) => setQ(e.target.value)} />
        <button
          type="button"
          className="btn primary"
          onClick={() => {
            void setTeamEdits(edits);
            toast('success', 'Team master applied', 'Checks re-ran with the edits.');
          }}
        >
          Apply and re-run checks
        </button>
        <span className="xs muted">{edits.length} edited</span>
      </div>
      <div className="table-wrap" tabIndex={0} style={{ maxHeight: 520 }}>
        <table className="table">
          <caption className="sr-only">Team master</caption>
          <thead>
            <tr>
              <th scope="col">Code</th>
              <th scope="col">Name</th>
              <th scope="col">Family</th>
              <th scope="col">Department</th>
              <th scope="col">Class</th>
              <th scope="col">Comparable</th>
            </tr>
          </thead>
          <tbody>
            {shown.map((t) => (
              <tr key={t.code}>
                <td>{t.code}</td>
                <td>
                  <input className="input sm" aria-label={`Name of team ${t.code}`} value={val(t, 'name', t.name)} onChange={(e) => setEdits(upsertTeamEdit(edits, t.code, { name: e.target.value }))} />
                </td>
                <td>
                  <input className="input sm" style={{ width: 64 }} aria-label={`Family of team ${t.code}`} value={val(t, 'family', t.family ?? '') ?? ''} onChange={(e) => setEdits(upsertTeamEdit(edits, t.code, { family: e.target.value }))} />
                </td>
                <td>
                  <input className="input sm" style={{ width: 80 }} aria-label={`Department of team ${t.code}`} value={val(t, 'department', t.department ?? '') ?? ''} onChange={(e) => setEdits(upsertTeamEdit(edits, t.code, { department: e.target.value }))} />
                </td>
                <td>
                  <select className="select sm" aria-label={`Class of team ${t.code}`} value={val(t, 'class', t.class ?? 'Direct') ?? 'Direct'} onChange={(e) => setEdits(upsertTeamEdit(edits, t.code, { class: e.target.value as TeamClass }))}>
                    <option>Direct</option>
                    <option>Indirect</option>
                    <option>Fixed price</option>
                  </select>
                </td>
                <td>
                  <input type="checkbox" aria-label={`Team ${t.code} comparable for productivity`} checked={!!val(t, 'comparableForProductivity', t.comparableForProductivity)} onChange={(e) => setEdits(upsertTeamEdit(edits, t.code, { comparableForProductivity: e.target.checked }))} />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

function Mappings(): ReactElement {
  const projects = useSession((s) => s.projects);
  const overrides = useSession((s) => s.overrides);
  const setProjectCopy = useSession((s) => s.setProjectCopy);
  const checking = useSession((s) => s.checking);
  if (!projects.length) return <EmptyState icon="link" title="No projects yet">Project codes and their aliases appear after an upload.</EmptyState>;
  return (
    <div className="stack">
      <p className="small muted">
        Each raw project code maps to a canonical hull. Copies (snapshots, what-ifs) are flagged so they do not double-count; change a flag and the checks re-run
        {checking ? ' (running…)' : ''}.
      </p>
      <div className="table-wrap" tabIndex={0}>
        <table className="table">
          <caption className="sr-only">Project mappings</caption>
          <thead>
            <tr>
              <th scope="col">Project key</th>
              <th scope="col">Hull</th>
              <th scope="col">Aliases</th>
              <th scope="col">Copy</th>
              <th scope="col">Decided by</th>
              <th scope="col">
                <span className="sr-only">Reset</span>
              </th>
            </tr>
          </thead>
          <tbody>
            {projects.map((p) => (
              <tr key={p.key}>
                <td>{p.key}</td>
                <td>{p.canonical}</td>
                <td>{p.aliases.join(', ')}</td>
                <td>
                  <label className="check">
                    <input type="checkbox" checked={p.isCopy} onChange={(e) => void setProjectCopy(p.key, e.target.checked)} aria-label={`${p.key} is a copy`} />
                    {p.isCopy ? (p.copyKind ?? 'copy') : 'primary'}
                  </label>
                </td>
                <td>{p.classificationSource === 'user' ? 'You' : p.classificationSource === 'content' ? 'Content' : 'Naming rule'}</td>
                <td>
                  {overrides.projectCopy && p.key in overrides.projectCopy ? (
                    <button type="button" className="btn sm ghost" onClick={() => void setProjectCopy(p.key, null)}>
                      Reset
                    </button>
                  ) : null}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

function SaveMaster(): ReactElement {
  const overrides = useSession((s) => s.overrides);
  const projects = useSession((s) => s.projects);
  const client = useDefinitions((s) => s.client);
  const revision = useDefinitions((s) => s.revision);
  const touch = useDefinitions((s) => s.touch);
  const setTeamEdits = useSession((s) => s.setTeamEdits);
  const setProjectCopy = useSession((s) => s.setProjectCopy);
  const [saved, setSaved] = useState<DefinitionRecord<TeamMasterBody>[]>([]);
  useEffect(() => {
    void listDefinitions('teamMaster')
      .then((d) => setSaved(d as DefinitionRecord<TeamMasterBody>[]))
      .catch(() => undefined);
  }, [client, revision]);
  const save = async (): Promise<void> => {
    const body: TeamMasterBody = {
      edits: (overrides.teams ?? []) as TeamMasterEdit[],
      projectOverrides: Object.entries(overrides.projectCopy ?? {}).map(([sourceProject, isCopy]) => {
        const p = projects.find((x) => x.key === sourceProject);
        return { sourceProject, isCopy, ...(p ? { canonical: p.canonical } : {}) };
      }),
    };
    try {
      // Update the user's own record (or the team default they may edit), never a colleague's team-visible one (m8).
      const me = useDefinitions.getState().user?.id;
      const existing = saved.find((s) => s.owner === me && s.canEdit !== false) ?? saved.find((s) => s.isTeamDefault && s.canEdit === true);
      if (existing) await definitions().update(existing.id, { type: 'teamMaster', name: existing.name, body }, existing.version);
      else await definitions().create({ type: 'teamMaster', name: 'Team master and mappings', body });
      touch();
      useUnsaved.getState().setDirty('mappings', false);
      toast('success', 'Team master and mappings saved');
    } catch (e) {
      const conflict = e instanceof DefinitionsError && e.isConflict;
      toast('error', 'Could not save', conflict ? 'Someone saved a newer version of the team master. Apply it first, then save again.' : e instanceof Error ? e.message : String(e));
      if (conflict) touch();
    }
  };
  const load = async (rec: DefinitionRecord<TeamMasterBody>): Promise<void> => {
    await setTeamEdits(rec.body.edits);
    for (const o of rec.body.projectOverrides ?? []) if (o.isCopy !== undefined) await setProjectCopy(o.sourceProject, o.isCopy);
    useUnsaved.getState().setDirty('mappings', false);
    toast('info', `Applied “${rec.name}”`);
  };
  return (
    <div className="row">
      {saved[0] ? (
        <button type="button" className="btn" onClick={() => void load(saved[0]!)}>
          Apply saved “{saved[0].name}”
        </button>
      ) : null}
      <button type="button" className="btn primary" onClick={() => void save()}>
        Save edits and mappings
      </button>
    </div>
  );
}

/** The Data page. */
export default function DataPage(): ReactElement {
  const tab = useRouter((s) => s.params.tab) ?? 'datasets';
  const setParams = useRouter((s) => s.setParams);
  const datasets = useSession((s) => s.datasets);
  return (
    <div className="stack" style={{ gap: 16 }}>
      <div className="page-header">
        <div className="grow">
          <h1>Data</h1>
          <p>Inspect the canonical tables, edit the team master and fix project mappings.</p>
          <p className="xs muted">{DATA_LOCATION_NOTE}</p>
        </div>
        {datasets.length ? <SaveMaster /> : null}
      </div>
      {datasets.length === 0 ? (
        <EmptyState icon="database" title="No data loaded" action={<a href="#/">Upload on Home</a>} />
      ) : (
        <Tabs
          label="Data views"
          value={tab}
          onValueChange={(v) => setParams({ tab: v })}
          tabs={[
            { value: 'datasets', label: 'Tables', content: <DatasetPreview /> },
            { value: 'teams', label: 'Team master', content: <TeamMaster /> },
            { value: 'mappings', label: 'Project mappings', content: <Mappings /> },
          ]}
        />
      )}
    </div>
  );
}
