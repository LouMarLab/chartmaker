/**
 * Insights: "Top findings" for the current filters – rule-based sentences (no AI) with the numbers and thresholds
 * behind each, a next step, and "Show me".
 */
import { useEffect, useState, type ReactElement } from 'react';
import type { CheckRunSummary } from '@chartmaker/contracts';
import { useSession } from '../state/sessionStore';
import { useFilterStore } from '../filters/filterStore';
import { activeCount } from '../filters/model';
import { getEngine } from '../integration/engineClient';
import { showMe } from '../checks/showMe';
import { topFindings } from '@chartmaker/checks';
import { EmptyState, SeverityBadge, Skeleton } from '../components/ui';
import { fmtInt, fmtValue } from '../lib/format';

/** Filtered check runs already computed in this session (m14), newest last; capped. */
const scopedCache = new Map<string, CheckRunSummary>();

/** The Insights page. */
export default function InsightsPage(): ReactElement {
  const datasets = useSession((s) => s.datasets);
  const profile = useSession((s) => s.profile);
  const baseChecks = useSession((s) => s.checks);
  const filterState = useFilterStore((s) => s.state);
  const filtered = activeCount(filterState) > 0;
  const [summary, setSummary] = useState<CheckRunSummary | null>(null);
  const [loading, setLoading] = useState(false);
  const key = JSON.stringify([filterState, profile?.id, profile?.body ?? null, datasets.map((d) => d.id), baseChecks?.durationMs ?? null]);
  useEffect(() => {
    if (!datasets.length) return;
    if (!filtered) {
      setSummary(baseChecks);
      return;
    }
    const hit = scopedCache.get(key);
    if (hit) {
      setSummary(hit);
      return;
    }
    let cancel = false;
    setLoading(true);
    const t = setTimeout(() => {
      void getEngine()
        .runChecks(profile?.body, filterState)
        .then((s) => {
          scopedCache.set(key, s);
          if (scopedCache.size > 12) scopedCache.delete(scopedCache.keys().next().value!);
          if (!cancel) {
            setSummary(s);
            setLoading(false);
          }
        })
        .catch(() => !cancel && setLoading(false));
    }, 150);
    return () => {
      cancel = true;
      clearTimeout(t);
    };
  }, [key]);
  const insights = topFindings(summary?.insights ?? [], 20);
  return (
    <div className="stack" style={{ gap: 16 }}>
      <div className="page-header">
        <div className="grow">
          <h1>Insights</h1>
          <p>
            Top findings {filtered ? 'for the current filters' : 'for all loaded data'}. Every sentence comes from a named rule and its thresholds – no AI.
          </p>
        </div>
      </div>
      {datasets.length === 0 ? (
        <EmptyState icon="lightbulb" title="No insights yet" action={<a href="#/">Upload on Home</a>}>
          Insights are written from the check results once data is loaded.
        </EmptyState>
      ) : loading && !summary ? (
        <Skeleton count={5} height={48} />
      ) : insights.length === 0 ? (
        <EmptyState icon="check" title="Nothing to report">
          No Review or High findings {filtered ? 'within these filters' : 'in the loaded data'}.
        </EmptyState>
      ) : (
        <ol className="stack" style={{ listStyle: 'none', margin: 0, padding: 0 }} aria-busy={loading}>
          {insights.map((i, n) => (
            <li key={i.id} className="card">
              <div className="card-title">
                <span className="badge accent">#{n + 1}</span>
                <h2 style={{ fontSize: 'var(--font-lg)' }}>{i.title}</h2>
                <SeverityBadge severity={i.severity} />
              </div>
              <p>{i.text}</p>
              <p className="small">
                <strong>Next step:</strong> {i.nextStep}
              </p>
              <p className="xs muted">
                Rule {i.ruleId} from {i.sourceCheckIds.join(', ')} · {fmtInt(i.impactHours)} hours involved
                {Object.keys(i.thresholds).length ? ` · thresholds ${Object.entries(i.thresholds).map(([k, v]) => `${k} = ${Array.isArray(v) ? v.join('/') : fmtValue(v)}`).join(', ')}` : ''}
              </p>
              {i.showMe ? (
                <button type="button" className="btn sm" onClick={() => showMe(i.showMe!, i.sourceCheckIds[0])}>
                  Show me
                </button>
              ) : null}
            </li>
          ))}
        </ol>
      )}
    </div>
  );
}
