/**
 * Rebalancing status banner, inline data warnings and scope note (QA CM-02, CM-11, CM-21). The banner never says
 * "OK" while lever values are out of range, and never says "Data checks OK" while the check register holds High or
 * Review findings that bear on the capacity basis.
 */
import type { ReactElement } from 'react';
import type { ScenarioResult } from '@chartmaker/contracts';
import type { LeverIssue } from '@chartmaker/rebalance';
import { SeverityBadge } from '../components/ui';
import { fmt1, fmtInt, fmtPct, plural } from '../lib/format';
import { warningCount, type CapacityWarningGroup } from './capacityFindings';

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

/** Scope badge and caption shown on the Rebalancing figures. */
export function ScopeNote({ r }: { r: ScenarioResult }): ReactElement {
  const s = r.summary.scope;
  return (
    <p className="xs muted rb-scope" data-testid="rb-scope" style={{ margin: 0 }}>
      <span className="badge info">Scope</span> {scopeText(r)}. All teams, all projects: {fmtInt(s.remainingAllRows)} h remaining in P6; this model covers {fmtInt(r.summary.remainingP6)} h on {r.demand.byProject.map((p) => p.project).join(', ') || 'no hulls'}.
    </p>
  );
}

/** Number of High findings (the ones counted as "data warnings that affect capacity"). */
export function highCount(groups: readonly CapacityWarningGroup[]): number {
  return groups.reduce((n, g) => n + g.findings.filter((f) => f.severity === 'high').length, 0);
}

/** Banner props. */
export interface StatusBannerProps {
  /** The last result, or null while none is available. */
  result: ScenarioResult | null;
  /** Lever issues of the current inputs (errors block the run). */
  issues: readonly LeverIssue[];
  /** Capacity-relevant check-register findings of the current run. */
  warnings: readonly CapacityWarningGroup[];
  /** Focuses a lever's input. */
  onFocusLever(issue: LeverIssue): void;
  /** Focuses the first clashing Priority select. */
  onFixPriorities(): void;
}

/** The status banner above the results. */
export function StatusBanner({ result: r, issues, warnings, onFocusLever, onFixPriorities }: StatusBannerProps): ReactElement | null {
  const errors = issues.filter((i) => i.level === 'error');
  if (errors.length > 0) {
    return (
      <div className="stack" style={{ gap: 4 }} data-testid="rb-status">
        <p className="status-line" role="status" aria-live="polite" style={{ margin: 0 }}>
          <SeverityBadge severity="high" /> Out of range – {plural(errors.length, 'lever value')} outside the allowed range; the model was not recalculated.
        </p>
        <ul className="rb-issues small">
          {errors.map((e) => (
            <li key={e.lever}>
              {e.message}{' '}
              <button type="button" className="btn sm ghost" onClick={() => onFocusLever(e)}>
                Go to the lever
              </button>
            </li>
          ))}
        </ul>
      </div>
    );
  }
  if (!r) return null;
  const highs = highCount(warnings);
  const review = warningCount(warnings) - highs;
  const code = r.planStatus.code;
  let sev: 'ok' | 'review' | 'high' = code === 'optimal' ? 'ok' : code === 'unscheduled' ? 'review' : 'high';
  let text = r.planStatus.text;
  if (code === 'optimal' && highs > 0) {
    sev = 'review';
    text = `Plan OK on the current assumptions – ${plural(highs, 'data warning')} affect${highs === 1 ? 's' : ''} capacity`;
  } else if (code === 'unscheduled' && highs > 0) {
    text = `${text} ${plural(highs, 'data warning')} also affect${highs === 1 ? 's' : ''} capacity.`;
  }
  const checksText =
    highs + review > 0
      ? `Data checks: ${highs > 0 ? `${plural(highs, 'High finding')} affect${highs === 1 ? 's' : ''} capacity` : 'no High findings'}${review > 0 ? `, ${plural(review, 'item')} to review` : ''} (see below); the model’s own 12 checks: ${r.dataChecksStatus}`
      : `Data checks: ${r.dataChecksStatus}`;
  return (
    <div className="stack" style={{ gap: 4 }} data-testid="rb-status">
      <p className="status-line" role="status" aria-live="polite" style={{ margin: 0 }}>
        <SeverityBadge severity={sev} /> {text}
        {code === 'blocked' ? (
          <button type="button" className="btn sm" onClick={onFixPriorities}>
            Fix the priorities
          </button>
        ) : null}
      </p>
      <p className="xs muted" style={{ margin: 0 }}>
        {r.header} · {checksText}
      </p>
      {issues.length > 0 ? (
        <ul className="rb-issues small">
          {issues.map((e) => (
            <li key={`${e.lever}-${e.level}`}>{e.message}</li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}

const MAX_LISTED = 5;

/** Check-register findings that bear on capacity, shown inline under the banner (High first, Review folded). */
export function CapacityWarnings({ groups, result, onShowSensitivity }: { groups: readonly CapacityWarningGroup[]; result?: ScenarioResult | null; onShowSensitivity?: (() => void) | undefined }): ReactElement | null {
  if (groups.length === 0) return null;
  const excl = result?.scenarios.find((s) => s.key === 'excludingDuplicates');
  const inUse = result?.scenarios.find((s) => s.key === 'inUse');
  const high = groups.map((g) => ({ ...g, findings: g.findings.filter((f) => f.severity === 'high') })).filter((g) => g.findings.length > 0);
  const review = groups.map((g) => ({ ...g, findings: g.findings.filter((f) => f.severity === 'review') })).filter((g) => g.findings.length > 0);
  const nReview = warningCount(review);
  return (
    <section className={`callout ${high.length ? 'warning' : 'info'} small rb-warnings`} aria-labelledby="rb-warn-h" data-testid="rb-warnings">
      <h3 id="rb-warn-h" className="section-label" style={{ margin: 0 }}>
        {high.length ? 'Data warnings that affect capacity' : 'Data checks to review'}
      </h3>
      {high.length ? (
        <ul className="rb-findings">
          {high.flatMap((g) =>
            g.findings.map((f) => (
              <li key={f.id}>
                <SeverityBadge severity="high" /> <a href={`#/checks?q=${encodeURIComponent(g.checkId)}`}>{g.checkId}</a> {f.message}
              </li>
            )),
          )}
        </ul>
      ) : null}
      {high.some((g) => g.checkId === 'H-08') && onShowSensitivity ? (
        <p style={{ margin: 0 }} data-testid="rb-excl-summary">
          {excl ? (
            <>
              The plan counts every hull in “Hulls counted in capacity history”. Without the duplicates ({excl.excludedHulls?.join(', ')}) capacity is <strong>{fmtInt(excl.capacity)} hrs/week</strong>
              {inUse && inUse.capacity > 0 ? ` (${fmtPct(excl.capacity / inUse.capacity - 1)})` : ''}, about {fmt1(excl.people)} people; rebalanced finish {excl.rebalancedFinish || '–'}, peak backlog {fmtInt(excl.peakBacklog)} h.{' '}
            </>
          ) : (
            <>{result?.capacity.basisUsed === 'manual' ? 'A manual capacity is used as typed, so the duplicated history does not change it. ' : 'The scenario’s counted-hulls list no longer counts both hulls of a pair. '}</>
          )}
          <button type="button" className="btn sm" onClick={onShowSensitivity}>
            See capacity scenarios
          </button>
        </p>
      ) : null}
      {nReview > 0 ? (
        <details>
          <summary>
            {plural(nReview, 'more finding')} to review ({review.map((g) => `${g.checkId} × ${g.findings.length}`).join(', ')})
          </summary>
          <ul className="rb-findings">
            {review.map((g) => (
              <li key={g.checkId}>
                <a href={`#/checks?q=${encodeURIComponent(g.checkId)}`}>{g.checkId}</a>
                <ul>
                  {g.findings.slice(0, MAX_LISTED).map((f) => (
                    <li key={f.id}>{f.message}</li>
                  ))}
                  {g.findings.length > MAX_LISTED ? <li className="muted">… and {g.findings.length - MAX_LISTED} more on the Checks page</li> : null}
                </ul>
              </li>
            ))}
          </ul>
        </details>
      ) : null}
    </section>
  );
}
