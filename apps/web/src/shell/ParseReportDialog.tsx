/** Parse report shown after every upload: what was read, what was skipped and why, counts, weeks, data date. */
import type { ReactElement } from 'react';
import type { ParseReport } from '@chartmaker/contracts';
import { Dialog } from '../components/ui';
import { KIND_LABELS, summariseChecks, useSession } from '../state/sessionStore';
import { useRouter } from '../router/router';
import { fmtInt, fmtPct, plural } from '../lib/format';
import type { LoadResult } from '@chartmaker/contracts';
import { describeWeek } from '../lib/weeks';

function ReportBlock({ fileName, report }: { fileName: string; report: ParseReport }): ReactElement {
  const statusClass = report.status === 'ok' ? 'ok' : report.status === 'failed' ? 'high' : 'review';
  const read = report.items.filter((i) => i.action === 'read');
  const skipped = report.items.filter((i) => i.action === 'skipped');
  return (
    <section className="card" aria-label={`Parse report for ${fileName}`}>
      <div className="card-title">
        <h3>{fileName}</h3>
        <span className={`badge ${statusClass}`}>{report.status === 'ok' ? 'Read' : report.status === 'failed' ? 'Not read' : 'Read with warnings'}</span>
      </div>
      {report.error ? <p className="callout danger">{report.error}</p> : null}
      {report.kind ? (
        <dl className="grid grid-3 small" style={{ margin: 0 }}>
          <div>
            <dt className="muted">Detected as</dt>
            <dd style={{ margin: 0 }}>
              {KIND_LABELS[report.kind]}
              {report.detection ? (
                <span className="xs muted">
                  {' '}
                  ({report.detection.rule}, confidence {fmtPct(report.detection.confidence, 0)})
                </span>
              ) : null}
            </dd>
          </div>
          <div>
            <dt className="muted">Data date</dt>
            <dd style={{ margin: 0 }}>{report.dataDate ?? '–'}</dd>
          </div>
          <div>
            <dt className="muted">ISO weeks</dt>
            <dd style={{ margin: 0 }}>{report.isoWeekRange ? `${describeWeek(report.isoWeekRange.first)} – ${describeWeek(report.isoWeekRange.last)}` : '–'}</dd>
          </div>
          <div>
            <dt className="muted">Report weeks</dt>
            <dd style={{ margin: 0 }}>{report.reportWeekRange ? `${report.reportWeekRange.first}–${report.reportWeekRange.last}` : '–'}</dd>
          </div>
          <div>
            <dt className="muted">Rows</dt>
            <dd style={{ margin: 0 }}>
              {Object.entries(report.rowCounts)
                .map(([t, n]) => `${t} ${fmtInt(n)}`)
                .join(' · ') || '–'}
            </dd>
          </div>
          {report.detection?.matchedSheets.length ? (
            <div>
              <dt className="muted">Matched sheets</dt>
              <dd style={{ margin: 0 }}>{report.detection.matchedSheets.join(', ')}</dd>
            </div>
          ) : null}
        </dl>
      ) : null}
      {report.sheets.length ? (
        <div className="table-wrap" tabIndex={0} style={{ marginTop: 12 }}>
          <table className="table">
            <caption className="sr-only">Sheets in {fileName}</caption>
            <thead>
              <tr>
                <th scope="col">Sheet</th>
                <th scope="col">Role</th>
                <th scope="col">Status</th>
                <th scope="col" className="num">Rows read</th>
                <th scope="col" className="num">Skipped</th>
                <th scope="col">Why</th>
              </tr>
            </thead>
            <tbody>
              {report.sheets.map((s) => (
                <tr key={s.sheet}>
                  <td>{s.sheet}</td>
                  <td>{s.role}</td>
                  <td>{s.status}</td>
                  <td className="num">{fmtInt(s.rowsRead)}</td>
                  <td className="num">{fmtInt(s.rowsSkipped)}</td>
                  <td>{s.reason ?? ''}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : null}
      {read.length || skipped.length ? (
        <div className="grid grid-2" style={{ marginTop: 12 }}>
          <div>
            <h4 className="section-label">Read</h4>
            <ul className="small" style={{ margin: 0, paddingLeft: 18 }}>
              {read.map((i, k) => (
                <li key={k}>{i.description}</li>
              ))}
            </ul>
          </div>
          <div>
            <h4 className="section-label">Skipped</h4>
            <ul className="small" style={{ margin: 0, paddingLeft: 18 }}>
              {skipped.length === 0 ? <li>Nothing skipped.</li> : null}
              {skipped.map((i, k) => (
                <li key={k}>
                  {i.description}
                  {i.reason ? <span className="muted"> – {i.reason}</span> : null}
                </li>
              ))}
            </ul>
          </div>
        </div>
      ) : null}
      {report.warnings.length ? (
        <div style={{ marginTop: 12 }}>
          <h4 className="section-label">Warnings</h4>
          <ul className="small" style={{ margin: 0, paddingLeft: 18 }}>
            {report.warnings.map((w, k) => (
              <li key={k}>
                <span className={`badge ${w.level === 'error' ? 'high' : w.level === 'warning' ? 'review' : 'info'}`}>{w.level}</span> {w.message}
                {w.count ? <span className="muted"> ({fmtInt(w.count)}×)</span> : null}
              </li>
            ))}
          </ul>
        </div>
      ) : null}
    </section>
  );
}

/**
 * Where uploaded data lives (CM-23; product owner 2026-12-02: no keeping of uploaded data): one wording shared by the
 * upload report, Home, Data, Settings and Help.
 */
export const DATA_LOCATION_NOTE =
  'Data stays in this tab only: it is never sent to a server or saved – not on the server, not in this browser – and it is cleared when you close or reload the tab (or use Remove on Home).';

/**
 * Upload summary (CM-08): datasets and files counted separately – a Queries export yields two datasets from one
 * file. `files` is the number of files in the upload (falls back to the distinct file names in the result).
 */
export function uploadSummary(last: LoadResult, files?: number): string {
  const fileCount = files || new Set([...last.reports.map((r) => r.fileName), ...last.rejected.map((r) => r.fileName)]).size;
  const rejected = last.rejected.length ? `; ${plural(last.rejected.length, 'file')} not recognised` : '';
  return `${plural(last.datasets.length, 'dataset')} loaded from ${plural(fileCount, 'file')}${rejected}.`;
}

/** The dialog. */
export function ParseReportDialog(): ReactElement {
  const open = useSession((s) => s.reportOpen);
  const setOpen = useSession((s) => s.setReportOpen);
  const last = useSession((s) => s.lastLoad);
  const fileCount = useSession((s) => s.lastFileCount);
  const checking = useSession((s) => s.checking);
  const checks = useSession((s) => s.checks);
  const navigate = useRouter((s) => s.navigate);
  const summary = checks ? summariseChecks(checks) : null;
  return (
    <Dialog
      open={open && !!last}
      onOpenChange={setOpen}
      size="wide"
      title="Upload report"
      description={last ? `${uploadSummary(last, fileCount)} ${DATA_LOCATION_NOTE}` : ''}
      footer={
        <>
          <button
            type="button"
            className="btn"
            onClick={() => {
              setOpen(false);
              navigate('/data', { tab: 'mappings' });
            }}
          >
            Fix mappings
          </button>
          <button
            type="button"
            className="btn"
            onClick={() => {
              setOpen(false);
              navigate('/checks');
            }}
          >
            Open check register
          </button>
          <button type="button" className="btn primary" onClick={() => setOpen(false)}>
            Done
          </button>
        </>
      }
    >
      <p className="status-line" role="status">
        {checking ? (
          <>
            <span className="spinner" aria-hidden="true" /> Running checks…
          </>
        ) : summary ? (
          <>
            {summary.title} – {summary.body}
          </>
        ) : last?.datasets.length ? (
          'Checks will run automatically.'
        ) : null}
      </p>
      <div className="stack" style={{ marginTop: 12 }}>
        {last?.reports.map((r, i) => <ReportBlock key={`${r.fileName}-${i}`} fileName={r.fileName} report={r.report} />)}
        {last?.rejected
          .filter((r) => !last.reports.some((x) => x.fileName === r.fileName))
          .map((r) => (
            <p key={r.fileName} className="callout warning">
              <strong>{r.fileName}</strong>: {r.reason}
            </p>
          ))}
      </div>
    </Dialog>
  );
}
