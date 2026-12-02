/** Home: drag-and-drop upload, loaded datasets, recent definitions. */
import { useEffect, useMemo, useState, type DragEvent, type ReactElement } from 'react';
import { KIND_LABELS, useSession } from '../state/sessionStore';
import { useDefinitions, listDefinitions } from '../definitions/definitionsStore';
import type { DefinitionRecord } from '../definitions/types';
import { UploadButton } from '../shell/Header';
import { Icon } from '../components/Icon';
import { EmptyState, Skeleton } from '../components/ui';
import { fmtBytes, fmtInt } from '../lib/format';
import { useRouter } from '../router/router';
import { datasetRows, shortName, uploadDateTime } from '../lib/datasetLabel';
import { datasetScope } from '../lib/scope';
import { useFilterStore } from '../filters/filterStore';
import { mergedClauses } from '../filters/model';

const TYPE_ROUTE: Record<string, string> = {
  chart: '/explore',
  dashboard: '/dashboards',
  report: '/reports',
  scenario: '/rebalancing',
  template: '/templates',
  filterSet: '/explore',
  checkProfile: '/settings',
  teamMaster: '/data',
};

function Dropzone(): ReactElement {
  const [over, setOver] = useState(false);
  const upload = useSession((s) => s.uploadFiles);
  const loading = useSession((s) => s.loading);
  const engineInfo = useSession((s) => s.engineInfo);
  const loadDemo = useSession((s) => s.loadDemo);
  const onDrop = (e: DragEvent<HTMLDivElement>): void => {
    e.preventDefault();
    setOver(false);
    const files = [...e.dataTransfer.files];
    if (files.length) void upload(files);
  };
  return (
    <div
      className="dropzone"
      data-over={over}
      onDragOver={(e) => {
        e.preventDefault();
        setOver(true);
      }}
      onDragLeave={() => setOver(false)}
      onDrop={onDrop}
      data-testid="dropzone"
    >
      <Icon name="upload" />
      <h2 style={{ margin: '8px 0 4px' }}>Drop workbooks here</h2>
      <p className="muted">
        Planned vs Actual PSR workbook, Manhour Rebalancing workbook, or the raw P6 query exports (Query2 / Query3). Several files at once are fine. Files
        are read in your browser and never uploaded to a server; the data stays in this tab until you reload or close it.
      </p>
      <div className="row" style={{ justifyContent: 'center' }}>
        <UploadButton label="Choose files" />
        <button type="button" className="btn" onClick={() => void loadDemo()} disabled={loading}>
          <Icon name="database" size="sm" /> Load synthetic demo data
        </button>
      </div>
      <p className="xs muted" style={{ marginTop: 12 }}>
        The demo loads small synthetic workbooks (no company data) through the same reader as your files.
        {engineInfo?.standIn ? ' Checks are interim until the full check library is integrated.' : ''}
      </p>
    </div>
  );
}

function Datasets(): ReactElement | null {
  const datasets = useSession((s) => s.datasets);
  const remove = useSession((s) => s.removeDataset);
  const setReportOpen = useSession((s) => s.setReportOpen);
  const lastLoad = useSession((s) => s.lastLoad);
  const teams = useSession((s) => s.teams);
  const filterState = useFilterStore((s) => s.state);
  const scopes = useMemo(() => {
    const filters = mergedClauses(filterState);
    return datasets.map((d) => datasetScope(d, filters, teams));
  }, [datasets, filterState, teams]);
  if (!datasets.length) return null;
  return (
    <section className="card" aria-labelledby="ds-h">
      <div className="card-title">
        <h2 id="ds-h">Loaded datasets</h2>
        {lastLoad ? (
          <button type="button" className="btn sm" onClick={() => setReportOpen(true)}>
            Show upload report
          </button>
        ) : null}
      </div>
      <div className="table-wrap" tabIndex={0}>
        <table className="table">
          <thead>
            <tr>
              <th scope="col">Name</th>
              <th scope="col">Kind</th>
              <th scope="col">File</th>
              <th scope="col">Data date</th>
              <th scope="col" className="num" title="Fact rows read from the sheets; dimension rows (teams, projects, weeks, WBS) are in each row's tooltip">
                Rows
              </th>
              <th scope="col" title="What a chart on this dataset covers under the current filters (teams, hulls, weeks) – the same label charts show under the plot">
                Scope
              </th>
              <th scope="col"><span className="sr-only">Actions</span></th>
            </tr>
          </thead>
          <tbody>
            {datasets.map((d, i) => {
              const rows = datasetRows(d.rowCounts);
              return (
              <tr key={d.id}>
                <td>
                  {shortName(d)}
                  <div className="xs muted">uploaded {uploadDateTime(d.uploadedAt)}</div>
                </td>
                <td>{KIND_LABELS[d.kind]}</td>
                <td>
                  {d.fileName} <span className="xs muted">{fmtBytes(d.fileSize)}</span>
                </td>
                <td>{d.dataDate ?? '–'}</td>
                <td className="num" title={rows.detail}>
                  {fmtInt(rows.source)}
                  <div className="xs muted">+ {fmtInt(rows.dimensions)} dim.</div>
                </td>
                <td title={scopes[i]!.detail} data-testid="dataset-scope">
                  {scopes[i]!.caption}
                  {scopes[i]!.covers ? <div className="xs muted">{scopes[i]!.covers}</div> : null}
                </td>
                <td>
                  <button type="button" className="btn sm ghost" onClick={() => void remove(d.id)} aria-label={`Remove ${d.name}`} title="Remove (Undo is offered for 10 seconds)">
                    Remove
                  </button>
                </td>
              </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </section>
  );
}

function Recent(): ReactElement {
  const client = useDefinitions((s) => s.client);
  const revision = useDefinitions((s) => s.revision);
  const [items, setItems] = useState<DefinitionRecord[] | null>(null);
  const navigate = useRouter((s) => s.navigate);
  useEffect(() => {
    if (!client) return;
    let cancel = false;
    listDefinitions(['chart', 'dashboard', 'report', 'scenario', 'template', 'filterSet'])
      .then((d) => !cancel && setItems(d.slice(0, 10)))
      .catch(() => !cancel && setItems([]));
    return () => {
      cancel = true;
    };
  }, [client, revision]);
  return (
    <section className="card" aria-labelledby="recent-h">
      <div className="card-title">
        <h2 id="recent-h">Recent definitions</h2>
        <span className="xs muted">{client?.mode === 'local' ? 'Saved in this browser' : 'Saved on the server'}</span>
      </div>
      {items === null ? (
        <Skeleton count={3} />
      ) : items.length === 0 ? (
        <EmptyState icon="file" title="Nothing saved yet">
          Charts, dashboards, reports, filter sets and scenarios you save appear here.
        </EmptyState>
      ) : (
        <ul className="stack" style={{ listStyle: 'none', margin: 0, padding: 0, gap: 4 }}>
          {items.map((d) => (
            <li key={d.id} className="row between">
              <a
                href={`#${TYPE_ROUTE[d.type] ?? '/'}?open=${encodeURIComponent(d.id)}`}
                onClick={(e) => {
                  e.preventDefault();
                  navigate(TYPE_ROUTE[d.type] ?? '/', { open: d.id });
                }}
              >
                {d.name}
              </a>
              <span className="xs muted">
                {d.type} · v{d.version} · {d.updatedAt?.slice(0, 10)}
              </span>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

/** Home page. */
export function HomePage(): ReactElement {
  return (
    <div className="stack" style={{ gap: 16 }}>
      <div className="page-header">
        <div className="grow">
          <h1>Welcome to Chartmaker</h1>
          <p>Upload the weekly workbooks, check them automatically, build charts, dashboards and reports, and test manhour rebalancing scenarios.</p>
        </div>
      </div>
      <Dropzone />
      <Datasets />
      <div className="grid grid-2">
        <Recent />
        <section className="card" aria-labelledby="start-h">
          <div className="card-title">
            <h2 id="start-h">Start here</h2>
          </div>
          <ul className="stack" style={{ listStyle: 'none', margin: 0, padding: 0, gap: 8 }}>
            <li>
              <a href="#/explore">Build a Planned vs Actual chart with the shaded gap</a>
            </li>
            <li>
              <a href="#/checks">Read the check register</a>
            </li>
            <li>
              <a href="#/rebalancing">Run a rebalancing scenario</a>
            </li>
            <li>
              <a href="#/help">How weeks, checks and rebalancing work</a>
            </li>
          </ul>
        </section>
      </div>
    </div>
  );
}
