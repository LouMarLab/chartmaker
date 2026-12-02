/**
 * Scope caption under a chart (QA improvement 5, CM-21 extended from KPI tiles to every chart): which upload the
 * chart reads, which teams it covers ("All teams" / "600-series teams" / "Team 612") and the hull / week filters in a
 * few words. The full list of filters is in the tooltip. Model charts say what the model covers instead (the
 * rebalancing model is 600-series teams on the modelled hulls; the check register covers the checked uploads).
 */
import { useMemo, type ReactElement } from 'react';
import type { CanonicalTableName, ChartDefinitionBody, DatasetMeta, FilterClause } from '@chartmaker/contracts';
import { chartScope, type ScopeCaption } from '../lib/scope';
import { datasetLabel } from '../lib/datasetLabel';
import { useCheckScope, useSession } from '../state/sessionStore';
import { dataSourceOf, modelFamily } from '../templates/dataSource';
import { datasetFor, useRebalanceSource } from '../templates/useTemplateData';

/** The caption line. */
export function ScopeLine({ scope, className }: { scope: ScopeCaption; className?: string }): ReactElement {
  return (
    <p className={`xs muted chart-scope${className ? ` ${className}` : ''}`} title={scope.detail} data-testid="chart-scope" style={{ margin: '4px 0 0' }}>
      <span className="sr-only">Scope: </span>
      {scope.caption}
    </p>
  );
}

/** Scope of a chart on a canonical table read from `datasets` under `filters`. */
export function useChartScope(datasets: readonly DatasetMeta[], filters: readonly FilterClause[]): ScopeCaption {
  const teams = useSession((s) => s.teams);
  const all = useSession((s) => s.datasets);
  return useMemo(() => chartScope(datasets, filters, teams, all), [datasets, filters, teams, all]);
}

/** Scope caption of a chart that reads one canonical-table dataset (Explore, builder tiles). */
export function ChartScope({ dataset, filters, className }: { dataset: DatasetMeta | undefined; filters: readonly FilterClause[]; className?: string }): ReactElement {
  const list = useMemo(() => (dataset ? [dataset] : []), [dataset]);
  const scope = useChartScope(list, filters);
  return <ScopeLine scope={scope} {...(className ? { className } : {})} />;
}

/** Scope caption of a template chart: its canonical table's dataset, or what its model covers. */
export function SpecChartScope({ body, filters }: { body: ChartDefinitionBody; filters: readonly FilterClause[] }): ReactElement | null {
  const ds = dataSourceOf(body.spec);
  const datasets = useSession((s) => s.datasets);
  const activeId = useSession((s) => s.activeDatasetId);
  const { source, label } = useRebalanceSource();
  const checkScope = useCheckScope();
  const table = ds && 'table' in ds ? (ds.table as CanonicalTableName) : null;
  const dataset = table ? datasetFor(table, datasets, activeId) : undefined;
  const list = useMemo(() => (dataset ? [dataset] : []), [dataset]);
  const scope = useChartScope(list, filters);
  if (!ds) return null;
  if (table) return <ScopeLine scope={scope} />;
  const family = 'model' in ds ? modelFamily(ds.model) : null;
  if (family === 'rebalance') {
    const from = source.kind === 'engine' ? datasetLabel(datasets.find((d) => d.id === source.datasetId) ?? { name: label, fileName: '', uploadedAt: '' }, datasets) : label;
    return <ScopeLine scope={{ caption: `${from} · 600-series teams on the modelled hulls (rebalancing model)`, detail: `The rebalancing model reads ${label}; it counts the 600-series teams on the hulls in its project list.` }} />;
  }
  if (family === 'quality') {
    const names = checkScope.current.map((d) => datasetLabel(d, datasets));
    return <ScopeLine scope={{ caption: `Check register · ${names.length <= 2 ? names.join(' + ') || 'no upload' : `${names.length} uploads`}`, detail: `Checks read: ${names.join('; ') || 'none'}.` }} />;
  }
  const pva = datasets.find((d) => d.kind === 'pva-workbook');
  return <ScopeLine scope={{ caption: `${pva ? datasetLabel(pva, datasets) : 'No Planned vs Actual workbook'} · teams 610–690 (live Review)`, detail: 'The live Review covers the 610–690 team sheets of the Planned vs Actual workbook.' }} />;
}
