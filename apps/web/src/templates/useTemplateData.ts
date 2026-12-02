/**
 * Data for template charts: the worker query for canonical-table sources and the model tables (live Review,
 * rebalancing result, check run) for model sources. Model results are shared between every chart of a page through
 * small promise caches keyed by their inputs.
 */
import { useEffect, useMemo, useState } from 'react';
import type { CanonicalTableName, ChartSpec, DataTable, DatasetMeta, FieldDef, FilterClause, MeasureSpec, QuerySpec, ScenarioResult } from '@chartmaker/contracts';
import { collectFieldUses } from '@chartmaker/chart-engine';
import { getEngine } from '../integration/engineClient';
import { runOn, type RebalanceSource } from '../integration/rebalance';
import { toDataTable } from '../explore/chartSpec';
import { QUERY_ROW_LIMIT, rowLimitNotice } from '../explore/model';
import { useSession } from '../state/sessionStore';
import { useScenario } from '../rebalancing/scenarioStore';
import { unitOf } from '../worker/sources';
import type { ReviewData } from '../worker/reviewData';
import { KINDS_BY_TABLE, modelFamily, type DataSourceSpec, type ModelTableId } from './dataSource';
import { filterModelRows, qualityTable, rebalanceTable, reviewTable } from './modelTables';

/** Async state. */
export interface Loaded<T> {
  data: T | null;
  error: string | null;
  loading: boolean;
  /** "Showing first N of M rows" when the query limit cut rows (M10). */
  notice?: string | null;
}

/** Picks the dataset a canonical-table source reads: the active dataset when it carries the table, else the newest that does. */
export function datasetFor(table: CanonicalTableName, datasets: readonly DatasetMeta[], activeId: string | null): DatasetMeta | undefined {
  const kinds = KINDS_BY_TABLE[table] ?? [];
  const active = datasets.find((d) => d.id === activeId);
  if (active && kinds.includes(active.kind) && (active.rowCounts[table] ?? 1) > 0) return active;
  return [...datasets].reverse().find((d) => kinds.includes(d.kind) && (d.rowCounts[table] ?? 1) > 0);
}

/**
 * The worker query feeding a spec on a canonical table: every referenced dimension becomes a group-by, every
 * referenced measure an aggregate (ratio fields aggregate as ratio of sums); the spec's own transforms then shape
 * the aggregated rows exactly as on any other table.
 */
export function querySpecFor(spec: ChartSpec, table: CanonicalTableName, fields: readonly FieldDef[], datasetId: string, filters: FilterClause[]): QuerySpec {
  const byName = new Map(fields.map((f) => [f.name, f]));
  const refs = [...new Set(collectFieldUses(spec).map((u) => u.ref).concat((spec.transforms ?? []).flatMap((t) => (t.type === 'aggregate' ? [...t.groupBy, ...t.measures.flatMap((m) => (m.field ? [m.field] : []))] : t.type === 'cumulative' || t.type === 'rolling' ? [t.field, ...(t.groupBy ?? []), ...(t.orderBy ? [t.orderBy] : [])] : []))))];
  const dims: string[] = [];
  const measures: MeasureSpec[] = [];
  for (const r of refs) {
    const def = byName.get(r);
    if (!def || !def.tables.includes(table)) continue;
    if (def.role === 'dimension') dims.push(r);
    else if (def.defaultAgg === 'ratio' && def.ratioOf) measures.push({ as: r, agg: 'ratio', numerator: { agg: 'sum', field: def.ratioOf[0] }, denominator: { agg: 'sum', field: def.ratioOf[1] } });
    else measures.push({ as: r, agg: def.defaultAgg === 'avg' ? 'avg' : def.defaultAgg === 'max' ? 'max' : def.defaultAgg === 'min' ? 'min' : 'sum', field: r });
  }
  // Row order: the spec's own sort transform first (a preset names its natural key, e.g. week → team → project for
  // H-08, CM-14), then the remaining dimensions in reference order.
  const sortT = spec.transforms?.find((t) => t.type === 'sort');
  const sortBy = sortT && sortT.type === 'sort' ? (Array.isArray(sortT.by) ? sortT.by : [sortT.by]).filter((f) => dims.includes(f)) : [];
  const direction = sortT && sortT.type === 'sort' && sortT.order === 'descending' ? ('desc' as const) : ('asc' as const);
  const order = [...sortBy.map((field) => ({ field, direction })), ...dims.filter((d) => !sortBy.includes(d)).map((field) => ({ field, direction: 'asc' as const }))];
  return { datasetIds: [datasetId], table, filters, groupBy: dims.map((field) => ({ field })), measures, ...(order[0] ? { sort: order } : {}), limit: QUERY_ROW_LIMIT, ...(spec.interaction?.tooltip?.showSource !== false ? { includeSourceRefs: true } : {}) };
}

// ── Shared model caches ─────────────────────────────────────────────────────────────────────

const reviewCache = new Map<string, Promise<ReviewData | null>>();
const scenarioCache = new Map<string, Promise<ScenarioResult>>();

/** The live Review for the active PvA upload, profile and filter scope (cached per key). */
export function loadReview(key: string, filters: FilterClause[]): Promise<ReviewData | null> {
  let p = reviewCache.get(key);
  if (!p) {
    p = getEngine().review(useSession.getState().profile?.body, filters);
    reviewCache.set(key, p);
    if (reviewCache.size > 20) reviewCache.delete(reviewCache.keys().next().value!);
  }
  return p;
}

/** The rebalancing source for given session state: the active P6 upload, else the committed synthetic data. */
export function rebalanceSourceOf(engineInfo: { rebalance?: boolean } | null, datasets: readonly DatasetMeta[], activeP6: string | undefined): { source: RebalanceSource; label: string } {
  const unit = datasets.find((d) => d.id === activeP6);
  const p6 = datasets.find((d) => (d.kind === 'rebalancing-workbook' || d.kind === 'p6-assignments') && (!unit || unitOf(d) === unitOf(unit)));
  if (engineInfo?.rebalance !== false && p6) return { source: { kind: 'engine', datasetId: p6.id }, label: p6.name };
  return { source: { kind: 'synthetic' }, label: 'Synthetic P6 data (no upload)' };
}

/** The rebalancing source for the current session (hook). */
export function useRebalanceSource(): { source: RebalanceSource; label: string } {
  const engineInfo = useSession((s) => s.engineInfo);
  const datasets = useSession((s) => s.datasets);
  const activeP6 = useSession((s) => s.activeSources.p6);
  return useMemo(() => rebalanceSourceOf(engineInfo, datasets, activeP6), [engineInfo, datasets, activeP6]);
}

/** The scenario result for a source and the current levers (cached per key). */
export function loadScenario(source: RebalanceSource): Promise<ScenarioResult> {
  const inputs = useScenario.getState().doc.inputs;
  const key = JSON.stringify([source, inputs]);
  let p = scenarioCache.get(key);
  if (!p) {
    p = runOn(source, inputs);
    scenarioCache.set(key, p);
    if (scenarioCache.size > 10) scenarioCache.delete(scenarioCache.keys().next().value!);
  }
  return p;
}

/** Clears the model caches (new upload, new profile). */
export function clearModelCaches(): void {
  reviewCache.clear();
  scenarioCache.clear();
}

// ── Hook ───────────────────────────────────────────────────────────────────────────────────

/**
 * Loads the rows of a template chart. `filters` = global + shared + pinned clauses. `rowClauses` (Show me) are
 * applied to rebalancing and check-run model tables in the app (values clauses on the columns they have); canonical
 * tables and the Review apply `filters` in the worker.
 */
export function useTemplateData(spec: ChartSpec | null, ds: DataSourceSpec | null, filters: FilterClause[], rowClauses?: readonly FilterClause[]): Loaded<DataTable> & { datasetName?: string } {
  const datasets = useSession((s) => s.datasets);
  const activeId = useSession((s) => s.activeDatasetId);
  const fieldsMap = useSession((s) => s.fields);
  const checks = useSession((s) => s.checks);
  const lastLoad = useSession((s) => s.lastLoad);
  const profile = useSession((s) => s.profile);
  const inputs = useScenario((s) => s.doc.inputs);
  const { source } = useRebalanceSource();
  const [state, setState] = useState<Loaded<DataTable>>({ data: null, error: null, loading: false });
  const dataset = ds && 'table' in ds ? datasetFor(ds.table, datasets, activeId) : undefined;
  const fields = dataset ? fieldsMap[dataset.id] : undefined;
  const family = ds && 'model' in ds ? modelFamily(ds.model) : null;

  // Quality tables are synchronous.
  const quality = useMemo(() => (ds && 'model' in ds && family === 'quality' ? qualityTable(ds.model, checks, datasets, lastLoad) : null), [ds, family, checks, datasets, lastLoad]);

  const key = JSON.stringify([
    ds,
    family === 'quality' ? null : filters,
    dataset?.id,
    family === 'review' ? [datasets.map((d) => d.id), profile?.body ?? null, checks?.durationMs ?? null] : null,
    family === 'rebalance' ? [source, inputs] : null,
    ds && 'table' in ds ? spec : null,
    !!fields,
  ]);

  useEffect(() => {
    if (!ds || !spec || family === 'quality') return;
    let cancel = false;
    const done = (data: DataTable | null, error: string | null = null, notice: string | null = null): void => {
      if (!cancel) setState({ data, error, loading: false, notice });
    };
    setState((s) => ({ ...s, loading: true }));
    if ('table' in ds) {
      if (!dataset) return done(null, null);
      if (!fields) return;
      getEngine()
        .query(querySpecFor(spec, ds.table, fields, dataset.id, filters))
        .then((r) => done(toDataTable(r), null, rowLimitNotice(r)))
        .catch((e: unknown) => done(null, e instanceof Error ? e.message : String(e)));
    } else if (family === 'review') {
      if (!datasets.some((d) => d.kind === 'pva-workbook')) return done(null, null);
      loadReview(key, filters)
        .then((r) => done(r ? reviewTable(ds.model as ModelTableId, r) : null))
        .catch((e: unknown) => done(null, e instanceof Error ? e.message : String(e)));
    } else {
      loadScenario(source)
        .then((r) => done(rebalanceTable(ds.model as ModelTableId, r)))
        .catch((e: unknown) => done(null, e instanceof Error ? e.message : String(e)));
    }
    return () => {
      cancel = true;
    };
    // `key` captures every input.
  }, [key]);

  const scoped = useMemo(() => {
    const data = quality ?? state.data;
    return data && rowClauses?.length && family !== 'review' && ds && 'model' in ds ? filterModelRows(data, rowClauses).table : data;
  }, [quality, state.data, rowClauses, family, ds]);
  if (quality) return { data: scoped, error: null, loading: false };
  return { ...state, data: scoped, ...(dataset ? { datasetName: dataset.name } : {}) };
}
