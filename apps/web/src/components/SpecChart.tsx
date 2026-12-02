/**
 * Renders a template chart (a `ChartDefinitionBody` whose spec names a data source): engine charts through
 * `SceneView`, and the `table` / `kpi` types as accessible HTML (rating, severity and status columns coloured), with an
 * engine scene of the same table compiled in the background for PDF/PowerPoint exports.
 */
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactElement } from 'react';
import type { ChartDefinitionBody, ChartSpec, DataField, DataTable, FilterClause, Scalar, TableColumnSpec, TableSortSpec } from '@chartmaker/contracts';
import { DATA_CONFIDENCE_COLOURS, type DataConfidenceRating } from '@chartmaker/contracts';
import { compileChart, createFormatter, nextTableSort, sortRowIndices, tableRows } from '@chartmaker/chart-engine';
import { shownTables } from '../exports/tableRegistry';
import { withTableSort } from './InteractiveChart';
import { dataSourceOf, describeSource } from '../templates/dataSource';
import { useTemplateData } from '../templates/useTemplateData';
import { SceneView } from './SceneView';
import { kpiRegistry, sceneRegistry } from '../integration/charts';
import { useChartScheme } from '../theme/chartScheme';
import { appChartTheme } from '../theme/chartTheme';
import { fmtValue } from '../lib/format';
import { PAGE_SIZE, Pager } from './ui';
import { useFilterStore } from '../filters/filterStore';
import { applyMeasureSelectionToSpec, measureSelectionFor } from '../filters/measures';
import { KpiValue } from './KpiValue';
import { compactNumber } from '../lib/kpiFit';
import { scopeCaption, type ScopeCaption } from '../lib/scope';
import { REBALANCE_SCOPE_CAPTION } from '../rebalancing/scope';
import { useSession } from '../state/sessionStore';

export interface SpecChartProps {
  body: ChartDefinitionBody;
  filters: FilterClause[];
  height: number;
  instanceId: string;
  /** Keep the chart's own title (tiles and report items show their own title above). */
  showTitle?: boolean;
  /** Dense text for printed report pages. */
  dense?: boolean;
  /** A KPI omits its label when it repeats the title the tile header already shows (CM-20). */
  hideKpiLabel?: boolean;
  headingLevel?: number;
  onCrossFilter?(field: string, value: Scalar): void;
  /** Values clauses applied to model tables in the app (Show me: the finding's entity and check). */
  rowClauses?: readonly FilterClause[];
}

const formatters = new Map<string, (v: number) => string>();
function format(v: unknown, fmt: string | undefined): string {
  if (typeof v !== 'number' || !Number.isFinite(v)) return v === null || v === undefined ? '–' : String(v);
  const key = fmt ?? 'General';
  let f = formatters.get(key);
  if (!f) {
    const fn = createFormatter(key);
    f = (x: number) => fn(x);
    formatters.set(key, f);
  }
  return f(v);
}

function fieldOf(data: DataTable, name: string): DataField | undefined {
  return data.fields.find((f) => f.name === name || f.semantic === name);
}

const RATINGS = new Set(Object.keys(DATA_CONFIDENCE_COLOURS));

/** A coloured cell for ratings, severities and statuses; plain text otherwise. */
function Cell({ field, value }: { field: string; value: unknown }): ReactElement {
  const s = typeof value === 'string' ? value : '';
  if (field === 'rating' && RATINGS.has(s)) {
    const cls = s === 'Good' ? 'ok' : s === 'Review' ? 'review' : s === 'High review' ? 'high' : s === 'Not comparable' ? 'info' : 'neutral';
    return <span className={`badge rating ${cls}`} style={{ ['--rating' as string]: DATA_CONFIDENCE_COLOURS[s as DataConfidenceRating].light }}>{s}</span>;
  }
  if (field === 'severity' && s) {
    const lc = s.toLowerCase();
    const cls = lc === 'high' ? 'high' : lc === 'medium' || lc === 'review' ? 'review' : lc === 'low' || lc === 'info' ? 'info' : 'ok';
    return <span className={`badge ${cls}`}>{s}</span>;
  }
  if (field === 'status' && s) {
    const cls = /^ok/i.test(s) || s === 'ok' ? 'ok' : /^info/i.test(s) || s === 'finding' ? 'review' : s === 'not-enough-data' || /^not run/i.test(s) ? 'neutral' : 'high';
    return <span className={`badge ${cls}`}>{s}</span>;
  }
  return <>{s}</>;
}

function columnsOf(spec: ChartSpec, data: DataTable): TableColumnSpec[] {
  const cols = spec.options?.table?.columns;
  if (cols?.length) return cols.filter((c) => fieldOf(data, c.field));
  return data.fields.map((f) => ({ field: f.name, label: f.label ?? f.name, ...(f.format ? { numberFormat: f.format } : {}) }));
}

/**
 * HTML table for `type: 'table'` specs. On screen it shows {@link PAGE_SIZE} rows per page with a page control and the
 * row count (never thousands of rows at once, CM-14); dense report tables keep every row (they fit their print box).
 */
export function SpecTable({ spec, data, dense, caption, instanceId }: { spec: ChartSpec; data: DataTable; dense?: boolean; caption?: string; instanceId?: string }): ReactElement {
  const cols = columnsOf(spec, data);
  const n = data.fields[0] ? (data.columns[data.fields[0].name]?.length ?? 0) : 0;
  const [page, setPage] = useState(0);
  // In-visual sort (BX-55): a header click cycles ascending, descending, data order. Kept for the view.
  const [sort, setSort] = useState<TableSortSpec | undefined>(spec.options?.table?.sort);
  useEffect(() => setPage(0), [data, sort]);
  const order = useMemo(() => {
    const all = Array.from({ length: n }, (_, i) => i);
    const f = sort ? fieldOf(data, sort.field) : undefined;
    return sort && f ? sortRowIndices(all, data.columns[f.name], sort.direction) : all;
  }, [data, n, sort]);
  // Rows as shown for "Export table".
  useEffect(() => {
    if (!instanceId) return;
    shownTables.set(instanceId, () => tableRows(withTableSort(spec, sort), data));
    return () => void shownTables.delete(instanceId);
  }, [instanceId, spec, data, sort]);
  const paged = !dense && n > PAGE_SIZE;
  const first = paged ? Math.min(page, Math.ceil(n / PAGE_SIZE) - 1) * PAGE_SIZE : 0;
  const shown = paged ? Math.min(PAGE_SIZE, n - first) : n;
  const totals = spec.options?.table?.totals;
  // Dense (report) tables shrink to fit their fixed item box instead of being cut off.
  const ref = useRef<HTMLDivElement>(null);
  const [fit, setFit] = useState(1);
  useLayoutEffect(() => {
    const el = ref.current;
    const box = el?.parentElement;
    if (!dense || !el || !box) return;
    el.style.zoom = '1';
    const available = box.getBoundingClientRect().bottom - el.getBoundingClientRect().top - 6;
    const needed = el.scrollHeight;
    const s = needed > 0 && available > 0 ? Math.min(1, available / needed) : 1;
    el.style.zoom = String(s);
    setFit(s);
  }, [dense, data, spec]);
  const box = (
    <div ref={ref} className={`table-wrap spec-table${dense ? ' dense' : ''}`} tabIndex={0} data-fit={fit < 1 ? fit.toFixed(2) : undefined} style={dense && fit < 1 ? { zoom: fit } : undefined}>
      <table className="table">
        {caption ? <caption className="sr-only">{caption}</caption> : null}
        <thead>
          <tr>
            {cols.map((c) => {
              const fd = fieldOf(data, c.field);
              const label = c.label ?? fd?.label ?? c.field;
              const dir = sort?.field === c.field ? sort.direction : undefined;
              return (
                <th key={c.field} scope="col" className={fd?.type === 'number' ? 'num' : undefined} aria-sort={dense ? undefined : dir === 'asc' ? 'ascending' : dir === 'desc' ? 'descending' : 'none'}>
                  {dense ? (
                    label
                  ) : (
                    <button type="button" className="th-sort" onClick={() => setSort(nextTableSort(sort, c.field))} title={`Sort by ${label}`}>
                      {label}
                      <span aria-hidden="true">{dir === 'asc' ? ' ▲' : dir === 'desc' ? ' ▼' : ''}</span>
                    </button>
                  )}
                </th>
              );
            })}
          </tr>
        </thead>
        <tbody>
          {Array.from({ length: shown }, (_, k) => order[first + k]!).map((i) => (
            <tr key={i}>
              {cols.map((c, ci) => {
                const fd = fieldOf(data, c.field);
                const v = fd ? data.columns[fd.name]?.[i] : null;
                const num = fd?.type === 'number';
                const content = num ? format(v, c.numberFormat ?? fd?.format) : <Cell field={fd?.semantic ?? c.field} value={v} />;
                return ci === 0 ? (
                  <th key={c.field} scope="row" className={num ? 'num' : undefined}>
                    {content}
                  </th>
                ) : (
                  <td key={c.field} className={num ? 'num' : (fd?.semantic ?? '') === 'evidence' || (fd?.semantic ?? '') === 'action' || (fd?.semantic ?? '') === 'reading' || (fd?.semantic ?? '') === 'reason' ? 'wrap' : undefined}>
                    {content}
                  </td>
                );
              })}
            </tr>
          ))}
        </tbody>
        {totals && n > 0 ? (
          <tfoot>
            <tr>
              {cols.map((c, ci) => {
                const fd = fieldOf(data, c.field);
                if (ci === 0) return <th key={c.field} scope="row">Total</th>;
                if (fd?.type !== 'number' || c.total === 'none') return <td key={c.field} />;
                let s = 0;
                for (let i = 0; i < n; i++) s += Number(data.columns[fd.name]?.[i] ?? 0) || 0;
                return (
                  <td key={c.field} className="num">
                    {format(s, c.numberFormat ?? fd.format)}
                  </td>
                );
              })}
            </tr>
          </tfoot>
        ) : null}
      </table>
    </div>
  );
  // The page control sits under the scroll box, so it stays visible while the rows scroll.
  return paged ? (
    <>
      {box}
      <Pager page={page} total={n} onPage={setPage} />
    </>
  ) : (
    box
  );
}

/** KPI tile for `type: 'kpi'` specs (the first row of the first y field). */
export function SpecKpi({ spec, data, instanceId, hideLabel, scope }: { spec: ChartSpec; data: DataTable; instanceId: string; hideLabel?: boolean; scope?: ScopeCaption | null }): ReactElement {
  const y = Array.isArray(spec.encodings.y) ? spec.encodings.y[0] : spec.encodings.y;
  const fd = y ? fieldOf(data, y) : undefined;
  const v = fd ? data.columns[fd.name]?.[0] : null;
  const o = spec.options?.kpi;
  const text = typeof v === 'number' ? format(v, o?.numberFormat ?? fd?.format) : v === null || v === undefined ? '–' : String(v);
  useEffect(() => {
    kpiRegistry.set(instanceId, text);
  }, [instanceId, text]);
  const label = o?.label ?? (typeof spec.title === 'string' ? spec.title : spec.title?.text) ?? fd?.label ?? y ?? '';
  return (
    <div className="kpi-tile kpi-spec">
      {hideLabel ? null : (
        <span className="small muted kpi-label" title={label}>
          {label}
        </span>
      )}
      <KpiValue full={text} compact={typeof v === 'number' && !text.includes('%') ? compactNumber(v) : null} label={label} />
      {spec.subtitle ? <span className="xs muted">{typeof spec.subtitle === 'string' ? spec.subtitle : spec.subtitle.text}</span> : null}
      {scope ? (
        <span className="xs muted kpi-scope" title={scope.detail} data-testid="kpi-scope">
          {scope.caption}
        </span>
      ) : null}
    </div>
  );
}

function emptyMessage(body: ChartDefinitionBody): string {
  const ds = dataSourceOf(body.spec);
  if (!ds) return 'Load data to see this chart.';
  if ('model' in ds && ds.model.startsWith('review')) return 'Load the Planned vs Actual workbook to see the live Review.';
  if ('table' in ds) {
    const kinds = body.datasetKinds?.length ? body.datasetKinds : [];
    return `No rows in ${describeSource(ds)} for the current filters${kinds.length ? ` – this needs a ${kinds.join(' or ')} upload` : ''}.`;
  }
  return 'Nothing to show for the current data.';
}

/** A template chart. */
export function SpecChart({ body, filters, height, instanceId, showTitle = false, dense, hideKpiLabel, headingLevel, onCrossFilter, rowClauses }: SpecChartProps): ReactElement {
  const ds = dataSourceOf(body.spec);
  const all = useMemo(() => [...filters, ...(body.pinnedFilters ?? [])], [filters, body.pinnedFilters]);
  // The filter panel's Measure selection drives weekly Planned vs Actual charts (M3).
  const measureSel = useFilterStore((s) => measureSelectionFor(s.state, instanceId));
  const baseSpec = useMemo(() => applyMeasureSelectionToSpec(body.spec, measureSel), [body.spec, measureSel]);
  const { data, error, loading, notice } = useTemplateData(baseSpec, ds, all, rowClauses);
  const scheme = useChartScheme();
  const spec = useMemo(() => {
    if (showTitle || !baseSpec.title) return baseSpec;
    const { title, ...rest } = baseSpec;
    const text = typeof title === 'string' ? title : title.text;
    return { ...rest, accessibility: { ...(rest.accessibility ?? {}), title: text } } as ChartSpec;
  }, [baseSpec, showTitle]);
  const isHtml = spec.type === 'table' || spec.type === 'kpi';
  // KPI scope caption (CM-21): canonical tables follow the filters in effect, like the dashboard KPI tiles;
  // rebalancing figures are the model's 600-series teams (A-113). The Review models keep their own 610–690 scope.
  const teams = useSession((s) => s.teams);
  const kpiScope = useMemo((): ScopeCaption | null => {
    if (spec.type !== 'kpi' || !ds) return null;
    if ('table' in ds) return scopeCaption(all, teams);
    if (ds.model.startsWith('rebalance.')) {
      const note = data?.columns['scope']?.[0];
      return { caption: REBALANCE_SCOPE_CAPTION, detail: typeof note === 'string' && note ? note : '600-series teams only' };
    }
    return null;
  }, [spec.type, ds, all, teams, data]);
  const tableBox = useRef<HTMLDivElement>(null);
  // Export scene of HTML-rendered tables (PDF / PowerPoint read the scene registry), compiled at the size the table
  // occupies on screen so the export matches the preview (m7).
  useEffect(() => {
    if (!isHtml || !data || spec.type !== 'table') return;
    try {
      const w = Math.round(tableBox.current?.getBoundingClientRect().width ?? 0) || 900;
      const res = compileChart(baseSpec, data, { width: w, height: Math.max(height, 60), theme: appChartTheme('light'), instanceId });
      sceneRegistry.set(instanceId, res.scene);
    } catch {
      // export falls back to a caption
    }
    return () => void sceneRegistry.delete(instanceId);
  }, [isHtml, data, baseSpec, height, instanceId, spec.type, scheme]);
  if (error) return <p className="callout danger small">{error}</p>;
  const rows = data ? (data.fields[0] ? (data.columns[data.fields[0].name]?.length ?? 0) : 0) : 0;
  if (!data || rows === 0) {
    if (loading) return <div className="skeleton" role="status" aria-label="Loading chart" style={{ height: Math.min(height, 160) }} />;
    return (
      <div className="empty compact" style={{ minHeight: Math.min(height, 120) }}>
        <p className="small muted">{emptyMessage(body)}</p>
      </div>
    );
  }
  if (spec.type === 'table')
    return (
      <>
        {/* Zero-height probe: the table keeps its own parent (dense tables fit to it). */}
        <div ref={tableBox} aria-hidden="true" style={{ height: 0 }} />
        <SpecTable spec={spec} data={data} instanceId={instanceId} {...(dense ? { dense } : {})} caption={typeof body.spec.title === 'string' ? body.spec.title : body.spec.title?.text ?? 'Table'} />
      </>
    );
  if (spec.type === 'kpi') return <SpecKpi spec={body.spec} data={data} instanceId={instanceId} scope={kpiScope} {...(hideKpiLabel ? { hideLabel: true } : {})} />;
  const view = <SceneView spec={spec} data={data} height={height} instanceId={instanceId} {...(headingLevel ? { headingLevel } : {})} {...(onCrossFilter ? { onCrossFilter } : {})} />;
  return notice ? (
    <>
      <p className="badge review small" role="status" data-testid="row-limit" style={{ display: 'inline-block', whiteSpace: 'normal', marginBottom: 4 }}>
        {notice}
      </p>
      {view}
    </>
  ) : (
    view
  );
}

/** Plain value for exports/tests. */
export function firstValue(data: DataTable, field: string): string {
  const fd = fieldOf(data, field);
  return fmtValue(fd ? data.columns[fd.name]?.[0] : null);
}
