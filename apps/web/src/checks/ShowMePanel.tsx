/**
 * The "Show me" view on Explore: the finding's preset chart (`showMePresets.ts`) on the table that demonstrates it,
 * with the finding's filter applied, a sentence saying what it shows, and an explicit notice when the preset id is
 * unknown or the data it needs is not loaded (no silent fallback, R-8.1.6).
 */
import { useEffect, useMemo, useState, type ReactElement } from 'react';
import type { ChartDefinitionBody, DataField, DataTable, FilterClause } from '@chartmaker/contracts';
import type { ReconcileResult } from '@chartmaker/checks';
import { SpecChart, SpecTable } from '../components/SpecChart';
import { SpecChartScope } from '../components/ChartScope';
import { SceneView } from '../components/SceneView';
import { getEngine } from '../integration/engineClient';
import { useSession } from '../state/sessionStore';
import { datasetFor } from '../templates/useTemplateData';
import { withDataSource, type DataSourceSpec } from '../templates/dataSource';
import { filterModelRows, tableOf } from '../templates/modelTables';
import { CHART_PRESETS } from '../integration/charts';
import { showMePreset, type CompareSide, type ShowMePreset } from './showMePresets';
import { useShowMeContext } from './showMe';
import { NO_FILTERS, useReconcileUi } from '../reconcile/store';
import { useRouter } from '../router/router';

export interface ShowMePanelProps {
  presetId: string;
  checkId?: string;
  /** Global + pinned clauses of the Explore chart (the finding's filter). */
  filters: FilterClause[];
  onClose(): void;
  /** Opens the same view in the builder (shown when the preset has a builder form). */
  onEditInBuilder?(builderPresetId: string): void;
}

function describeClause(c: FilterClause): string | null {
  if (c.kind === 'values') return `${c.field} ${c.mode === 'exclude' ? 'is not' : '='} ${c.values.map(String).join(', ')}`;
  if (c.kind === 'reportWeekRange') return `report weeks ${c.from}–${c.to}`;
  if (c.kind === 'weekRange') return c.from && c.to ? `weeks ${c.from}–${c.to}` : null;
  return null;
}

/** Merged by-team table of the two sides of a comparison (X checks). */
function useCompare(preset: ShowMePreset, checkId: string | undefined, filters: FilterClause[]): { data: DataTable | null; missing: string[]; loading: boolean } {
  const datasets = useSession((s) => s.datasets);
  const activeId = useSession((s) => s.activeDatasetId);
  const [state, setState] = useState<{ data: DataTable | null; missing: string[]; loading: boolean }>({ data: null, missing: [], loading: true });
  const src = preset.source;
  const sides = src.kind === 'compare' ? src.sides(checkId) : null;
  const by = src.kind === 'compare' ? src.by : '';
  const key = JSON.stringify([preset.id, checkId, filters, datasets.map((d) => d.id), activeId]);
  useEffect(() => {
    if (!sides) return;
    let cancel = false;
    const run = async (side: CompareSide): Promise<Map<string, number> | null> => {
      const ds = datasetFor(side.table, datasets, activeId);
      if (!ds) return null;
      const r = await getEngine().query({ datasetIds: [ds.id], table: side.table, filters, groupBy: [{ field: by }], measures: [{ as: side.as, agg: 'sum', field: side.field }], sort: [{ field: by, direction: 'asc' }] });
      const keys = r.columns[0] as ArrayLike<unknown>;
      const vals = r.columns[1] as ArrayLike<unknown>;
      const m = new Map<string, number>();
      for (let i = 0; i < r.rowCount; i++) if (keys[i] !== null && typeof vals[i] === 'number') m.set(String(keys[i]), vals[i] as number);
      return m;
    };
    setState((s) => ({ ...s, loading: true }));
    void Promise.all(sides.map(run))
      .then(([a, b]) => {
        if (cancel) return;
        const missing = sides.filter((_, i) => ![a, b][i]).map((s) => s.label);
        if (!a || !b) return setState({ data: null, missing, loading: false });
        const teams = [...new Set([...a.keys(), ...b.keys()])].sort();
        const rows = teams.map((t) => ({ [by]: t, a: a.get(t) ?? null, b: b.get(t) ?? null }));
        const [sa, sb] = sides;
        setState({
          data: tableOf(
            [
              { name: by, type: 'string', semantic: by, label: by === 'team' ? 'Team' : by },
              { name: 'a', type: 'number', semantic: 'a', label: sa.label, format: '#,##0' },
              { name: 'b', type: 'number', semantic: 'b', label: sb.label, format: '#,##0' },
            ],
            rows,
          ),
          missing: [],
          loading: false,
        });
      })
      .catch(() => !cancel && setState({ data: null, missing: [], loading: false }));
    return () => {
      cancel = true;
    };
    // `key` captures every input.
  }, [key]);
  return state;
}

function CompareChart({ preset, checkId, filters }: { preset: ShowMePreset; checkId: string | undefined; filters: FilterClause[] }): ReactElement {
  const { data, missing, loading } = useCompare(preset, checkId, filters);
  const spec = useMemo(() => preset.spec(checkId), [preset, checkId]);
  if (missing.length) return <p className="callout warning small">Load the data for {missing.join(' and ')} to compare the two sources.</p>;
  if (!data) return loading ? <div className="skeleton" role="status" aria-label="Loading chart" style={{ height: 160 }} /> : <p className="small muted">Nothing to compare for the current filters.</p>;
  if ((data.columns[data.fields[0]!.name]?.length ?? 0) === 0) return <p className="small muted">Neither source has rows for the current filters.</p>;
  return <SceneView spec={spec} data={data} height={340} instanceId="show-me" />;
}

/** The two datasets an X-07 finding compares (its `dataset` clause: A then B). */
export function reconcilePair(filters: readonly FilterClause[]): [string, string] | null {
  const c = filters.find((x) => x.kind === 'values' && x.field === 'dataset');
  if (!c || c.kind !== 'values' || c.values.length < 2) return null;
  return [String(c.values[0]), String(c.values[1])];
}

/** The reconciliation as a table (worker diff → `DataTable`), narrowed to the finding's team when it names one. */
export function reconcileData(r: ReconcileResult, filters: readonly FilterClause[]): DataTable {
  const fields: DataField[] = r.columns.map((c) => ({ name: c.name, type: c.type, semantic: c.name, label: c.label, ...(c.type === 'number' ? { format: '#,##0.##' } : {}) }));
  const team = filters.filter((c) => c.kind === 'values' && c.field === 'team');
  const table = tableOf(fields, r.rows);
  return team.length ? filterModelRows(table, team).table : table;
}

/** X-07: the differing rows of two P6 sources (A value, B value, delta), paged. */
function ReconcileView({ checkId, filters }: { checkId: string | undefined; filters: FilterClause[] }): ReactElement {
  const datasets = useSession((s) => s.datasets);
  const checks = useSession((s) => s.checks);
  const fromFinding = useShowMeContext((s) => s.pair);
  const pair = reconcilePair(filters) ?? fromFinding;
  const tolerance = checks?.results.find((r) => r.checkId === (checkId ?? 'X-07'))?.thresholdsUsed['tolerance'];
  const [state, setState] = useState<{ key: string; result: ReconcileResult | null; error?: string } | null>(null);
  const key = JSON.stringify([pair, tolerance]);
  useEffect(() => {
    if (!pair) return;
    let cancel = false;
    getEngine()
      .reconcile(pair[0], pair[1], typeof tolerance === 'number' ? tolerance : undefined)
      .then((result) => !cancel && setState({ key, result }))
      .catch((e: unknown) => !cancel && setState({ key, result: null, error: e instanceof Error ? e.message : String(e) }));
    return () => {
      cancel = true;
    };
    // `key` captures the inputs.
  }, [key]);
  const name = (id: string): string => datasets.find((d) => d.id === id)?.name ?? id;
  if (!pair) return <p className="callout warning small">This finding does not name the two datasets to compare.</p>;
  if (!datasets.some((d) => d.id === pair[0]) || !datasets.some((d) => d.id === pair[1])) return <p className="callout warning small">One of the two datasets is no longer loaded.</p>;
  if (!state || state.key !== key) return <div className="skeleton" role="status" aria-label="Loading differences" style={{ height: 160 }} />;
  if (!state.result) return <p className="callout danger small">{state.error ?? 'Could not compare the two datasets.'}</p>;
  const data = reconcileData(state.result, filters);
  const n = data.columns['key']?.length ?? 0;
  const s = state.result.summary;
  return (
    <div className="stack" style={{ gap: 6 }} data-testid="reconcile">
      <p className="small" style={{ margin: 0 }}>
        <strong>A</strong> = {name(pair[0])} · <strong>B</strong> = {name(pair[1])}. {s.onlyInA.toLocaleString('en-US')} only in A, {s.onlyInB.toLocaleString('en-US')} only in B, {s.changedKeys.toLocaleString('en-US')} of {s.common.toLocaleString('en-US')} in both differ
        {n !== s.onlyInA + s.onlyInB + s.changedKeys ? ` (${n.toLocaleString('en-US')} for the finding’s team)` : ''}.
      </p>
      {n ? <SpecTable spec={{ specVersion: 1, id: 'showme-reconcile', type: 'table', encodings: {} }} data={data} caption="Differences between the two sources" /> : <p className="small muted">No differing rows for this filter.</p>}
      <p className="small" style={{ margin: 0 }}>
        <button
          type="button"
          className="btn sm"
          onClick={() => {
            useReconcileUi.getState().set({ table: state.result!.table, a: pair[0], b: pair[1], filters: NO_FILTERS, sort: null, page: 0 });
            useRouter.getState().navigate('/reconcile', { preset: undefined, check: undefined });
          }}
        >
          Open in Reconcile datasets
        </button>{' '}
        <span className="xs muted">summary per field, breakdown by team and project, filters and CSV / Excel export</span>
      </p>
    </div>
  );
}

/** The "Show me" panel. */
export function ShowMePanel({ presetId, checkId, filters, onClose, onEditInBuilder }: ShowMePanelProps): ReactElement {
  const preset = showMePreset(presetId);
  const datasets = useSession((s) => s.datasets);
  const activeId = useSession((s) => s.activeDatasetId);
  const body = useMemo((): ChartDefinitionBody | null => {
    if (!preset || preset.source.kind === 'compare' || preset.source.kind === 'reconcile') return null;
    const ds: DataSourceSpec = preset.source.kind === 'table' ? { table: preset.source.table } : { model: preset.source.model };
    return { spec: withDataSource(preset.spec(checkId), ds), ...(preset.pinned ? { pinnedFilters: preset.pinned } : {}) };
  }, [preset, checkId]);
  const rowClauses = useMemo(
    () => [...(preset?.scopeToCheck && checkId ? [{ id: 'showme:check', kind: 'values' as const, field: 'checkId', mode: 'include' as const, values: [checkId] }] : []), ...filters],
    [preset, checkId, filters],
  );
  const clauses = filters.map(describeClause).filter((x): x is string => !!x);
  const missingTable = preset?.source.kind === 'table' && !datasetFor(preset.source.table, datasets, activeId) ? preset.source.table : null;
  const builderId = preset?.builderPresetId && CHART_PRESETS.some((p) => p.id === preset.builderPresetId) ? preset.builderPresetId : null;

  return (
    <section className="card stack show-me" aria-labelledby="show-me-title" data-testid="show-me" data-preset={presetId} style={{ gap: 8 }}>
      <div className="row" style={{ justifyContent: 'space-between', alignItems: 'baseline', gap: 8, flexWrap: 'wrap' }}>
        <h2 id="show-me-title" style={{ fontSize: 'var(--font-lg)', margin: 0 }}>
          Show me{checkId ? ` · ${checkId}` : ''}: {preset?.name ?? presetId}
        </h2>
        <div className="row" style={{ gap: 6 }}>
          {builderId && onEditInBuilder ? (
            <button type="button" className="btn sm" onClick={() => onEditInBuilder(builderId)}>
              Edit in builder
            </button>
          ) : null}
          <button type="button" className="btn sm ghost" onClick={onClose}>
            Close
          </button>
        </div>
      </div>
      {!preset ? (
        <p className="callout warning small" role="status" data-testid="show-me-unknown">
          There is no chart preset named “{presetId}”. The finding’s filter is pinned to the chart below instead; pick a chart type there to look at it.
        </p>
      ) : (
        <>
          <p className="small muted" style={{ margin: 0 }}>
            {preset.description}
            {clauses.length ? ` Filtered to ${clauses.join('; ')}.` : ''}
          </p>
          {missingTable ? (
            <p className="callout warning small" role="status">
              This chart reads the {missingTable.replace('fact_', '').replace('_', ' ')} table, which no loaded upload carries. Upload the file the finding came from.
            </p>
          ) : preset.source.kind === 'compare' ? (
            <CompareChart preset={preset} checkId={checkId} filters={filters} />
          ) : preset.source.kind === 'reconcile' ? (
            <ReconcileView checkId={checkId} filters={filters} />
          ) : body ? (
            <>
              <SpecChart body={body} filters={filters} height={340} instanceId="show-me" showTitle rowClauses={rowClauses} />
              <SpecChartScope body={body} filters={filters} />
            </>
          ) : null}
        </>
      )}
    </section>
  );
}
