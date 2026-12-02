/**
 * Renders a stored chart (inline `ChartDefinitionBody` or a `DefinitionRef` to a saved chart) with the given
 * filters, plus the KPI and insights tiles used by dashboards and reports.
 */
import { useEffect, useMemo, useState, type ReactElement } from 'react';
import type { ChartDefinitionBody, DefinitionRef, FilterClause, KpiSpec, Scalar } from '@chartmaker/contracts';
import { ChartView, fromChartSpec, kpiRegistry } from '../integration/charts';
import { dataSourceOf } from '../templates/dataSource';
import { datasetFor } from '../templates/useTemplateData';
import { createFormatter } from '@chartmaker/chart-engine';
import { SpecChart } from './SpecChart';
import { useChartQuery } from '../explore/useChartQuery';
import { DEPT_CODE_CLAUSE, emptySpec, excludesDeptCodes, type BuilderSpec } from '../explore/model';
import { definitions } from '../definitions/definitionsStore';
import { useActiveDataset, useSession } from '../state/sessionStore';
import { getEngine } from '../integration/engineClient';
import { fmtInt, fmt2 } from '../lib/format';
import { SeverityBadge } from './ui';
import { useFilterStore } from '../filters/filterStore';
import { applyMeasureSelection, measureSelectionFor } from '../filters/measures';
import { KpiValue } from './KpiValue';
import { compactNumber } from '../lib/kpiFit';
import { scopeCaption } from '../lib/scope';
import { ChartScope, SpecChartScope } from './ChartScope';

/** Resolves a chart reference to its body. */
export function useChartBody(chart: ChartDefinitionBody | DefinitionRef | undefined): ChartDefinitionBody | null {
  const [body, setBody] = useState<ChartDefinitionBody | null>(chart && 'spec' in chart ? chart : null);
  const ref = chart && 'ref' in chart ? chart.ref : null;
  useEffect(() => {
    if (chart && 'spec' in chart) {
      setBody(chart);
      return;
    }
    if (!ref) return;
    let cancel = false;
    void definitions()
      .get<ChartDefinitionBody>(ref)
      .then((r) => !cancel && setBody(r.body))
      .catch(() => !cancel && setBody(null));
    return () => {
      cancel = true;
    };
  }, [chart, ref]);
  return body;
}

/** A chart tile: template charts (with a data source) through `SpecChart`, Explore charts through the builder path. */
export function ChartTile(props: { chart: ChartDefinitionBody | DefinitionRef | undefined; filters: FilterClause[]; height?: number; onCrossFilter?: (field: string, value: Scalar) => void; instanceId?: string; dense?: boolean; hideTitle?: boolean }): ReactElement {
  const body = useChartBody(props.chart);
  // On screen every chart names its scope under the plot (QA improvement 5). Printed report items (dense) do not: the
  // preview must equal the PDF, whose page footer carries the filters.
  const scoped = !props.dense;
  const height = (props.height ?? 220) - (scoped ? SCOPE_LINE_PX : 0);
  if (body && dataSourceOf(body.spec)) {
    const all = [...props.filters, ...(body.pinnedFilters ?? [])];
    return (
      <>
        <SpecChart body={body} filters={props.filters} height={height} instanceId={props.instanceId ?? body.spec.id} {...(props.dense ? { dense: true } : {})} {...(props.hideTitle ? { hideKpiLabel: true } : {})} {...(props.onCrossFilter ? { onCrossFilter: props.onCrossFilter } : {})} />
        {scoped ? <SpecChartScope body={body} filters={all} /> : null}
      </>
    );
  }
  return <BuilderTile {...props} height={height} body={body} scoped={scoped} />;
}

/** Height of the scope line under a tile chart (px). */
export const SCOPE_LINE_PX = 18;

function BuilderTile({ body, filters, height = 220, onCrossFilter, instanceId, hideTitle, scoped }: { body: ChartDefinitionBody | null; filters: FilterClause[]; height?: number; onCrossFilter?: (field: string, value: Scalar) => void; instanceId?: string; hideTitle?: boolean; scoped?: boolean }): ReactElement {
  const dataset = useActiveDataset();
  const fieldsMap = useSession((s) => s.fields);
  const fields = useMemo(() => (dataset ? (fieldsMap[dataset.id] ?? []) : []), [dataset, fieldsMap]);
  const measureSel = useFilterStore((s) => measureSelectionFor(s.state, instanceId));
  const spec: BuilderSpec = useMemo(() => {
    const s = body ? fromChartSpec(body.spec) : null;
    return applyMeasureSelection(s ?? emptySpec(), measureSel);
  }, [body, measureSel]);
  const all = useMemo(() => [...filters, ...(body?.pinnedFilters ?? [])], [filters, body]);
  const ids = useMemo(() => (dataset ? [dataset.id] : []), [dataset]);
  const { result } = useChartQuery(spec, fields, ids, all);
  if (!dataset) return <p className="small muted">Load data to see this chart.</p>;
  if (!body) return <div className="skeleton" role="status" aria-label="Loading chart" style={{ height }} />;
  const view = <ChartView spec={spec} result={result} height={height} showTable={false} {...(hideTitle ? { hideTitle } : {})} {...(instanceId ? { instanceId } : {})} {...(onCrossFilter ? { onCrossFilter } : {})} />;
  if (!scoped) return view;
  return (
    <>
      {view}
      <ChartScope dataset={dataset} filters={excludesDeptCodes(spec) ? [...all, DEPT_CODE_CLAUSE] : all} />
    </>
  );
}

export { kpiRegistry };

/** A KPI tile: one aggregated number. */
export function KpiTile({ kpi, filters, instanceId }: { kpi: KpiSpec; filters: FilterClause[]; instanceId?: string }): ReactElement {
  // The dataset carrying the KPI's table (the active one when it does, else the newest that does).
  const datasets = useSession((s) => s.datasets);
  const activeId = useSession((s) => s.activeDatasetId);
  const dataset = datasetFor(kpi.table, datasets, activeId);
  const [value, setValue] = useState<number | null>(null);
  const key = JSON.stringify([kpi, filters, dataset?.id]);
  useEffect(() => {
    if (!dataset) return;
    let cancel = false;
    void getEngine()
      .query({ datasetIds: [dataset.id], table: kpi.table, filters: [...filters, ...(kpi.filters ?? [])], groupBy: [], measures: [kpi.measure] })
      .then((r) => {
        const col = r.columns[0] as ArrayLike<unknown> | undefined;
        const v = col?.[0];
        if (!cancel) setValue(typeof v === 'number' ? v : null);
      })
      .catch(() => !cancel && setValue(null));
    return () => {
      cancel = true;
    };
  }, [key]);
  const pct = kpi.format?.includes('%');
  const text = value === null ? '–' : kpi.format ? createFormatter(kpi.format)(value) : pct ? `${(value * 100).toFixed(1)}%` : Math.abs(value) < 10 ? fmt2(value) : fmtInt(value);
  if (instanceId) kpiRegistry.set(instanceId, text);
  const teams = useSession((s) => s.teams);
  // The scope the number covers (CM-21), from the filters in effect plus the KPI's own.
  const scope = useMemo(() => scopeCaption([...filters, ...(kpi.filters ?? [])], teams), [filters, kpi.filters, teams]);
  return (
    <div className="kpi-tile">
      <span className="small muted kpi-label" title={kpi.label}>
        {kpi.label}
      </span>
      <KpiValue full={text} compact={value === null || pct ? null : compactNumber(value)} label={kpi.label} />
      <span className="xs muted kpi-scope" title={scope.detail} data-testid="kpi-scope">
        {scope.caption}
      </span>
    </div>
  );
}

/** Top findings tile. */
export function InsightsTile({ max = 5 }: { max?: number }): ReactElement {
  const checks = useSession((s) => s.checks);
  const insights = checks?.insights ?? [];
  if (!insights.length) return <p className="small muted">No findings for the loaded data.</p>;
  return (
    <ol className="stack" style={{ margin: 0, paddingLeft: 18, gap: 6 }}>
      {insights.slice(0, max).map((i) => (
        <li key={i.id} className="small">
          <SeverityBadge severity={i.severity} /> {i.text}
        </li>
      ))}
    </ol>
  );
}
