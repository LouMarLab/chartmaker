/**
 * Templates: the built-in template list (their definitions are authored from the real workbooks in Phase 3) and the
 * user's saved templates. Applying a template re-binds its charts to the active dataset by semantic field name and
 * reports any missing fields.
 */
import { useEffect, useState, type ReactElement } from 'react';
import type { DatasetKind, TemplateBody } from '@chartmaker/contracts';
import { listDefinitions, useDefinitions, definitions } from '../definitions/definitionsStore';
import type { DefinitionRecord } from '../definitions/types';
import { useRouter } from '../router/router';
import { useBuilder, EXPLORE_CHART_ID } from '../explore/builderStore';
import { fromChartSpec } from '../integration/charts';
import { useFilterStore } from '../filters/filterStore';
import { KIND_LABELS, useActiveDataset, useSession } from '../state/sessionStore';
import { EmptyState, Skeleton } from '../components/ui';
import { toast } from '../state/toastStore';

/** Built-in templates (spec §10). */
export const BUILTIN_TEMPLATES: { id: string; name: string; category: string; kinds: DatasetKind[]; description: string; open?: { path: string; params?: Record<string, string> } }[] = [
  { id: 'builtin:pva.teamDashboard', name: 'Per-team Planned vs Actual dashboard', category: 'Planned vs Actual', kinds: ['pva-workbook'], description: 'One dashboard per team sheet (610 … 700) with the weekly shaded gap and totals.', open: { path: '/explore', params: { preset: 'pva.shadedGap.weekly' } } },
  { id: 'builtin:pva.allTables', name: 'ALL TABLES totals', category: 'Planned vs Actual', kinds: ['pva-workbook'], description: 'Team-sheet totals of Planned and Actual by week.' },
  { id: 'builtin:pva.projectCumulative', name: 'Project cumulative S-curves (shaded gap)', category: 'Planned vs Actual', kinds: ['pva-workbook', 'psr-raw'], description: 'Cumulative Planned vs Actual per hull with the gap shaded.', open: { path: '/explore', params: { preset: 'pva.shadedGap.cumulative' } } },
  { id: 'builtin:pva.review', name: '610–690 Review report', category: 'Planned vs Actual', kinds: ['pva-workbook'], description: 'Data-confidence review of every workstream with ratings.' },
  { id: 'builtin:pva.productivity', name: 'Productivity Report', category: 'Planned vs Actual', kinds: ['pva-workbook', 'psr-raw'], description: 'Multi-chart report pages like the workbook’s Productivity Report.' },
  { id: 'builtin:pva.tempDashboard', name: 'TEMP Dashboard grid', category: 'Planned vs Actual', kinds: ['pva-workbook'], description: 'Small multiples by team in a grid.' },
  { id: 'builtin:rb.results', name: 'Rebalancing Results', category: 'Rebalancing', kinds: ['rebalancing-workbook', 'p6-assignments'], description: 'Planned vs rebalanced hours with capacity, backlog and finishes.', open: { path: '/rebalancing' } },
  { id: 'builtin:rb.scenarios', name: 'Capacity scenarios', category: 'Rebalancing', kinds: ['rebalancing-workbook', 'p6-assignments'], description: 'In use, Recent and Best 13-week capacity side by side.', open: { path: '/rebalancing' } },
  { id: 'builtin:rb.bottlenecks', name: 'Bottlenecks', category: 'Rebalancing', kinds: ['rebalancing-workbook', 'p6-assignments'], description: 'Top bottleneck trades with cause, evidence and what to do.', open: { path: '/rebalancing' } },
  { id: 'builtin:rb.tradeDetail', name: 'Trade in detail', category: 'Rebalancing', kinds: ['rebalancing-workbook', 'p6-assignments'], description: 'One trade family quarter by quarter.', open: { path: '/rebalancing' } },
  { id: 'builtin:rb.capacityHistory', name: 'Capacity history', category: 'Rebalancing', kinds: ['rebalancing-workbook', 'p6-history'], description: 'Weekly hours, rolling 13-week average and capacity in use.', open: { path: '/rebalancing' } },
  { id: 'builtin:rb.teamsToWatch', name: 'Teams to watch', category: 'Rebalancing', kinds: ['rebalancing-workbook', 'p6-assignments'], description: 'The same reading for individual teams.', open: { path: '/rebalancing' } },
  { id: 'builtin:quality.dashboard', name: 'Data quality dashboard', category: 'Data quality', kinds: ['pva-workbook', 'p6-assignments', 'p6-history', 'rebalancing-workbook', 'psr-raw'], description: 'Check findings, ratings and parse warnings at a glance.', open: { path: '/checks' } },
];

/** Required fields of a template missing from a field list. */
export function missingFields(t: TemplateBody, available: string[]): string[] {
  return t.requiredFields.filter((f) => !f.optional && !available.includes(f.name)).map((f) => f.name);
}

/** The Templates page. */
export default function TemplatesPage(): ReactElement {
  const navigate = useRouter((s) => s.navigate);
  const client = useDefinitions((s) => s.client);
  const revision = useDefinitions((s) => s.revision);
  const dataset = useActiveDataset();
  const fieldsMap = useSession((s) => s.fields);
  const fields = (dataset ? fieldsMap[dataset.id] : undefined) ?? [];
  const [mine, setMine] = useState<DefinitionRecord<TemplateBody>[] | null>(null);
  useEffect(() => {
    if (!client) return;
    void listDefinitions('template')
      .then((d) => setMine(d as DefinitionRecord<TemplateBody>[]))
      .catch(() => setMine([]));
  }, [client, revision]);

  const apply = (t: DefinitionRecord<TemplateBody>): void => {
    const missing = missingFields(t.body, fields.map((f) => f.name));
    const chart = t.body.charts?.[0];
    const spec = chart ? fromChartSpec(chart.body.spec) : null;
    if (!spec) {
      toast('warning', 'This template has no chart to open');
      return;
    }
    useBuilder.getState().load(spec);
    if (chart?.body.pinnedFilters?.length) useFilterStore.getState().pinToChart(EXPLORE_CHART_ID, chart.body.pinnedFilters, chart.body.pinnedMode ?? 'merge');
    if (missing.length) toast('warning', 'Some fields are not in this dataset', `${missing.join(', ')} – remap them in the builder.`);
    navigate('/explore');
  };

  const categories = [...new Set(BUILTIN_TEMPLATES.map((t) => t.category))];
  return (
    <div className="stack" style={{ gap: 16 }}>
      <div className="page-header">
        <div className="grow">
          <h1>Templates</h1>
          <p>Reusable charts, dashboards and reports. Reloading a template against a new upload redraws it from the semantic fields.</p>
        </div>
      </div>
      {categories.map((c) => (
        <section key={c} aria-labelledby={`cat-${c}`}>
          <h2 id={`cat-${c}`} className="section-label">
            Built-in · {c}
          </h2>
          <div className="grid grid-3">
            {BUILTIN_TEMPLATES.filter((t) => t.category === c).map((t) => {
              const fits = !dataset || t.kinds.includes(dataset.kind);
              return (
                <article key={t.id} className="card" style={{ marginTop: 0 }}>
                  <h3>{t.name}</h3>
                  <p className="small muted">{t.description}</p>
                  <p className="xs muted">For: {t.kinds.map((k) => KIND_LABELS[k]).join(', ')}</p>
                  <div className="row">
                    {t.open ? (
                      <button type="button" className="btn sm" onClick={() => navigate(t.open!.path, t.open!.params ?? {})}>
                        Open preview
                      </button>
                    ) : null}
                    <span className="badge">{fits ? 'Definition ships with the built-in set' : 'Different data kind'}</span>
                  </div>
                </article>
              );
            })}
          </div>
        </section>
      ))}
      <section aria-labelledby="mine-h">
        <h2 id="mine-h" className="section-label">
          My templates
        </h2>
        {mine === null ? (
          <Skeleton count={2} />
        ) : mine.length === 0 ? (
          <EmptyState icon="layers" title="No saved templates">
            Use “Save as template” on the Explore page.
          </EmptyState>
        ) : (
          <div className="grid grid-3">
            {mine.map((t) => {
              const missing = missingFields(t.body, fields.map((f) => f.name));
              return (
                <article key={t.id} className="card" style={{ marginTop: 0 }}>
                  <h3>{t.name}</h3>
                  <p className="xs muted">
                    v{t.version} · {t.body.charts?.length ?? 0} chart(s) · {t.visibility}
                  </p>
                  {dataset && missing.length ? <p className="xs" style={{ color: 'var(--c-warning)' }}>Missing in this dataset: {missing.join(', ')}</p> : null}
                  <div className="row">
                    <button type="button" className="btn sm primary" onClick={() => apply(t)}>
                      Apply
                    </button>
                    <button
                      type="button"
                      className="btn sm"
                      onClick={() =>
                        void definitions()
                          .duplicate(t.id)
                          .then(() => useDefinitions.getState().touch())
                      }
                    >
                      Duplicate
                    </button>
                  </div>
                </article>
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
}
