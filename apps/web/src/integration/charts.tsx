/**
 * Chart integration adapter: the only place the app renders with the chart engine.
 *
 * `ChartView` compiles the builder spec to a chart-engine `ChartSpec` (explore/chartSpec.ts), binds the worker's
 * aggregated query result as a `DataTable`, compiles the Scene and mounts it with the engine's interaction controller
 * (tooltips, crosshair, legend toggle, keyboard navigation of marks; mark clicks → `onCrossFilter` and, for the
 * element inspector, `onMarkClick(markId)` → `selectionFromMark`). Every chart type in the engine's plugin registry
 * renders through it; the small preview renderer below is only a fallback for ids no plugin handles.
 */
import { useCallback, useEffect, useId, useMemo, type ReactElement, type ReactNode } from 'react';
import type { FieldDef, QueryResult, Scalar, Scene, TableSortSpec } from '@chartmaker/contracts';
import { effectiveTopN, emptySpec, rowLimitNotice, shapeInfo, type BuilderSpec, type ChartTypeId } from '../explore/model';
import { engineDraws, hasLinkedAxis, toChartSpec, toDataTable } from '../explore/chartSpec';
import { InteractiveChart } from '../components/InteractiveChart';
import { useChartScheme } from '../theme/chartScheme';
import { appChartTheme } from '../theme/chartTheme';
import { effectivePalette, readPalette } from '../theme/palette';
import { fmtInt, fmtValue } from '../lib/format';

// ── Presets ──────────────────────────────────────────────────────────────────────────────────

/** A built-in chart preset ("Show me" targets and the gallery's first choices). */
export interface ChartPreset {
  id: string;
  name: string;
  description: string;
  build(): BuilderSpec;
}

function preset(id: string, name: string, description: string, patch: Partial<Omit<BuilderSpec, 'wells'>> & { wells?: Partial<BuilderSpec['wells']> }): ChartPreset {
  return {
    id,
    name,
    description,
    build: () => {
      const base = emptySpec(patch.table ?? 'fact_weekly');
      // A preset's name is its automatic title: it is re-derived once the type or fields change (CM-13).
      return { ...base, ...patch, wells: { ...base.wells, ...(patch.wells ?? {}) }, presetId: id, title: patch.title ?? name, titleAuto: true };
    },
  };
}

/** Built-in presets. Ids match the "Show me" ids in docs/CHECKS.md. */
export const CHART_PRESETS: readonly ChartPreset[] = [
  preset('pva.shadedGap.weekly', 'Planned vs Actual – weekly shaded gap', 'Weekly Planned and Actual hours; gap shaded green where Planned leads and red where Actual leads.', {
    chartType: 'shadedGap',
    wells: { x: ['isoWeek'], y: ['planned', 'actual'] },
  }),
  preset('pva.shadedGap.cumulative', 'Planned vs Actual – cumulative S-curves', 'Cumulative Planned and Actual hours with the gap shaded.', {
    chartType: 'shadedGap',
    wells: { x: ['isoWeek'], y: ['planned', 'actual'] },
    window: { kind: 'cumulative' },
  }),
  preset('pva.ratio.byWorkstream', 'Planned ÷ Worked by workstream', 'Bars with the Under / On plan / Over bands.', {
    chartType: 'bar',
    wells: { x: ['workstream'], y: ['ratio'] },
  }),
  preset('pva.zeroPlanned', 'Worked hours at zero Planned', 'Weekly Actual columns.', { chartType: 'column', wells: { x: ['isoWeek'], y: ['actual'] } }),
  preset('pva.spikeWeeks', 'Spike weeks', 'Weekly Planned columns.', { chartType: 'column', wells: { x: ['isoWeek'], y: ['planned'] } }),
  preset('pva.trend.rolling', 'Rolling Planned ÷ Worked', 'Four-week rolling ratio.', {
    chartType: 'line',
    wells: { x: ['isoWeek'], y: ['ratio'] },
    window: { kind: 'rolling', n: 4 },
  }),
  preset('pva.ratio.heatmap', 'Ratio heatmap (team × week)', 'Planned ÷ Worked by team and week.', {
    chartType: 'heatmap',
    wells: { x: ['isoWeek'], series: ['team'], y: ['ratio'] },
  }),
  preset('pva.streak', 'Actual − Planned by week', 'Gap bars.', { chartType: 'column', wells: { x: ['isoWeek'], y: ['gap'] } }),
  preset('p6.table', 'P6 assignments – table', 'Remaining hours by activity.', {
    table: 'fact_assignment',
    chartType: 'table',
    wells: { x: ['team'], y: ['remaining', 'budget'] },
  }),
  // Hours-weighted growth (Σ EAC ÷ Σ budget − 1) as %, never an average of per-assignment ratios (CM-01).
  preset('p6.growth.bar', 'Growth vs budget by team', 'Hours-weighted growth of the estimate at completion over the budget (Σ EAC ÷ Σ budget − 1), by team.', {
    table: 'fact_assignment',
    chartType: 'bar',
    wells: { x: ['team'], y: ['growthPct'] },
  }),
  preset('p6.growth.hours', 'Growth vs budget by team (hours)', 'EAC − budget in hours by team (positive = overrun).', {
    table: 'fact_assignment',
    chartType: 'bar',
    wells: { x: ['team'], y: ['growthHrs'] },
  }),
  // A ranked bar of the teams with remaining work (zero teams hidden; the bar grows with the team count, CM-16).
  preset('p6.float.histogram', 'Remaining hours by team (float review)', 'Remaining hours on the filtered assignments, largest first.', {
    table: 'fact_assignment',
    chartType: 'bar',
    hideEmpty: true,
    wells: { x: ['team'], y: ['remaining'] },
  }),
  // P6 history (Query3 / P6_History): weekly actual hours on a gap-filled ISO-week axis (missing weeks break the line).
  preset('p6.history.weekly', 'Actual hours by week (P6 history)', 'Weekly actual hours from the P6 history; weeks without data are gaps.', {
    table: 'fact_history',
    chartType: 'line',
    wells: { x: ['isoWeek'], y: ['actual'] },
  }),
  preset('quality.register', 'Finding register', 'Generic table.', { chartType: 'table', wells: { x: ['team'], y: ['planned', 'actual'] } }),
];

/** Fields a preset needs that the active dataset lacks (empty = the preset can be applied, CM-13). */
export function presetMissingFields(p: ChartPreset, fields: readonly FieldDef[]): string[] {
  const spec = p.build();
  const onTable = fields.filter((f) => f.tables.includes(spec.table));
  const needed = [...new Set(Object.values(spec.wells).flat())];
  if (onTable.length === 0) return needed;
  return needed.filter((n) => !onTable.some((f) => f.name === n));
}

/**
 * Builds a builder preset's spec. Unknown ids throw: "Show me" ids resolve through `checks/showMePresets.ts`, which
 * shows an explicit notice for an unknown id instead of silently drawing another chart (R-8.1.6).
 */
export function presetSpec(id: string): BuilderSpec {
  const p = CHART_PRESETS.find((x) => x.id === id);
  if (!p) throw new Error(`Unknown chart preset "${id}"`);
  return p.build();
}

export { toChartSpec, fromChartSpec } from '../explore/chartSpec';

// ── Result → series ──────────────────────────────────────────────────────────────────────────

/** Plot-ready data. */
export interface SeriesData {
  xField: string | null;
  categories: string[];
  rawCategories: Scalar[];
  series: { name: string; values: (number | null)[] }[];
}

function colValues(result: QueryResult, name: string): Scalar[] {
  const i = result.fields.findIndex((f) => f.name === name);
  if (i < 0) return [];
  const col = result.columns[i] as ArrayLike<Scalar> | undefined;
  return col ? Array.from({ length: result.rowCount }, (_, k) => (col[k] ?? null) as Scalar) : [];
}

/** Extracts categories and series from a query result for a builder spec. */
export function extractSeries(spec: BuilderSpec, result: QueryResult): SeriesData {
  const dims = result.fields.filter((f) => f.role === 'dimension');
  const xField = spec.wells.x.find((x) => dims.some((d) => d.name === x)) ?? dims[0]?.name ?? null;
  const seriesField = spec.wells.series.find((s) => dims.some((d) => d.name === s) && s !== xField) ?? null;
  const windowed = result.fields.filter((f) => /\((cumulative|rolling \d+)\)$/.test(f.name));
  const measures = windowed.length ? windowed : result.fields.filter((f) => f.role === 'measure');
  const xs = xField ? colValues(result, xField) : Array.from({ length: result.rowCount }, () => 'Total' as Scalar);
  const rawCategories: Scalar[] = [];
  const index = new Map<string, number>();
  for (const x of xs) {
    const k = String(x);
    if (!index.has(k)) {
      index.set(k, rawCategories.length);
      rawCategories.push(x);
    }
  }
  const categories = rawCategories.map((c) => fmtValue(c));
  const series: SeriesData['series'] = [];
  if (seriesField) {
    const sv = colValues(result, seriesField);
    const m = measures[0];
    if (m) {
      const vals = colValues(result, m.name);
      const groups = new Map<string, (number | null)[]>();
      xs.forEach((x, i) => {
        const key = String(sv[i]);
        let arr = groups.get(key);
        if (!arr) {
          arr = categories.map(() => null);
          groups.set(key, arr);
        }
        const v = vals[i];
        arr[index.get(String(x)) ?? 0] = typeof v === 'number' ? v : null;
      });
      for (const [name, values] of groups) series.push({ name, values });
    }
  } else {
    for (const m of measures) {
      const vals = colValues(result, m.name);
      const values: (number | null)[] = categories.map(() => null);
      xs.forEach((x, i) => {
        const v = vals[i];
        values[index.get(String(x)) ?? 0] = typeof v === 'number' ? v : null;
      });
      series.push({ name: m.label && m.label !== m.name ? m.label : m.name, values });
    }
  }
  return { xField, categories, rawCategories, series };
}

/** Polygons between two lines, split at crossings; `ahead` = first series ≥ second. */
export function gapPolygons(xs: number[], a: (number | null)[], b: (number | null)[]): { ahead: boolean; points: [number, number][] }[] {
  const out: { ahead: boolean; points: [number, number][] }[] = [];
  for (let i = 0; i < xs.length - 1; i++) {
    const a0 = a[i];
    const a1 = a[i + 1];
    const b0 = b[i];
    const b1 = b[i + 1];
    const x0 = xs[i]!;
    const x1 = xs[i + 1]!;
    if (a0 == null || a1 == null || b0 == null || b1 == null) continue;
    const d0 = a0 - b0;
    const d1 = a1 - b1;
    if (d0 * d1 < 0) {
      const t = d0 / (d0 - d1);
      const xc = x0 + t * (x1 - x0);
      const yc = a0 + t * (a1 - a0);
      out.push({ ahead: d0 >= 0, points: [[x0, a0], [xc, yc], [x0, b0]] });
      out.push({ ahead: d1 >= 0, points: [[xc, yc], [x1, a1], [x1, b1]] });
    } else {
      out.push({ ahead: d0 + d1 >= 0, points: [[x0, a0], [x1, a1], [x1, b1], [x0, b0]] });
    }
  }
  return out;
}

function niceTicks(min: number, max: number, count = 5): number[] {
  if (!Number.isFinite(min) || !Number.isFinite(max)) return [0];
  if (min === max) max = min + 1;
  const span = max - min;
  const step0 = span / count;
  const mag = 10 ** Math.floor(Math.log10(step0));
  const err = step0 / mag;
  const step = (err >= 7.5 ? 10 : err >= 3.5 ? 5 : err >= 1.5 ? 2 : 1) * mag;
  const out: number[] = [];
  for (let v = Math.floor(min / step) * step; v <= max + step * 0.001; v += step) out.push(Math.round(v / step) * step);
  return out;
}

function shortNum(v: number): string {
  const a = Math.abs(v);
  if (a >= 1e6) return `${(v / 1e6).toFixed(1)}M`;
  if (a >= 1e4) return `${(v / 1e3).toFixed(0)}k`;
  if (a >= 1e3) return `${(v / 1e3).toFixed(1)}k`;
  if (a < 10 && a % 1 !== 0) return v.toFixed(2);
  return fmtInt(v);
}

/** Text summary for screen readers. */
export function describeChart(spec: BuilderSpec, data: SeriesData): string {
  const typeName = spec.chartType === 'shadedGap' ? 'Planned vs Actual chart with shaded gap' : `${spec.chartType} chart`;
  const parts = data.series.map((s) => {
    const nums = s.values.filter((v): v is number => v !== null);
    const total = nums.reduce((x, y) => x + y, 0);
    return `${s.name}: ${nums.length} values, total ${fmtInt(total)}`;
  });
  return `${typeName} of ${data.series.map((s) => s.name).join(', ') || 'no measures'}${data.xField ? ` by ${data.xField}` : ''}, ${data.categories.length} categories. ${parts.join('; ')}.`;
}

// ── View ─────────────────────────────────────────────────────────────────────────────────────

export interface ChartViewProps {
  spec: BuilderSpec;
  /** Show the notes under the chart (missing weeks, hidden categories, Top-N). Default true. */
  showNotes?: boolean;
  result: QueryResult | null;
  fields?: readonly FieldDef[];
  height?: number;
  /** Clicking a mark: cross-filter on the X field. */
  onCrossFilter?(field: string, value: Scalar): void;
  /**
   * Show the data-table alternative of the simple preview renderer. Engine charts always carry the engine's
   * accessible data-table view ("View as table", `InteractiveChart`).
   */
  showTable?: boolean;
  /** Receives the compiled Scene (exports use the same scene as the screen). */
  onScene?(scene: Scene | null): void;
  /** Id scoping mark ids when one spec renders several times on a page. */
  instanceId?: string;
  /** Clicked scene mark id (opens the element inspector on it). */
  onMarkClick?(markId: string): void;
  /** Do not draw the chart title (a tile or report item shows it above); it stays the accessible title. */
  hideTitle?: boolean;
  /** Title token values (EL-03), see `explore/titleTokens.ts`. */
  textTokens?: Record<string, string>;
  /** Layer drawn over the engine chart in chart coordinates (Explore's layout handles). */
  overlay?(scene: Scene): ReactNode;
  /** Table visuals: keep the in-visual sort in the spec (Explore); without it the view keeps its own (BX-55). */
  onTableSort?(sort: TableSortSpec | undefined): void;
}

const W = 800;

/**
 * Renders a chart: the chart engine for its supported types, the simple preview otherwise.
 */
export function ChartView(props: ChartViewProps): ReactElement {
  if (engineDraws(props.spec.chartType)) {
    return <EngineChart {...props} />;
  }
  return <PreviewChart {...props} />;
}

/** Latest compiled scene per chart instance id (report/dashboard exports read the scenes shown on screen). */
export const sceneRegistry = new Map<string, Scene>();

/** Latest formatted KPI value per tile/item id (report exports). */
export const kpiRegistry = new Map<string, string>();

/** Smallest band per category of a horizontal bar chart before it grows taller (CM-16 e). */
export const BAR_MIN_BAND = 18;
/** Charts taller than this scroll inside their frame. */
export const MAX_CHART_FRAME = 560;

/**
 * Height for a chart: horizontal bars grow with their category count (a minimum band per category, all labels
 * shown) instead of squeezing 80 teams into the default height.
 */
export function chartHeight(spec: BuilderSpec, result: QueryResult | null, height: number): number {
  if (spec.chartType !== 'bar' || !result || spec.wells.facet.length) return height;
  const x = spec.wells.x[0];
  const xi = result.fields.findIndex((f) => f.name === x);
  if (xi < 0) return height;
  const col = result.columns[xi] as ArrayLike<Scalar>;
  const cats = new Set<string>();
  for (let k = 0; k < result.rowCount; k++) cats.add(String(col[k]));
  const si = spec.wells.series[0] ? result.fields.findIndex((f) => f.name === spec.wells.series[0]) : -1;
  let perCat = 1;
  if (si >= 0) {
    const sc = result.columns[si] as ArrayLike<Scalar>;
    const ss = new Set<string>();
    for (let k = 0; k < result.rowCount; k++) ss.add(String(sc[k]));
    perCat = Math.min(4, Math.max(1, ss.size));
  } else perCat = Math.max(1, Math.min(4, spec.wells.y.length));
  return Math.max(height, Math.ceil(cats.size * BAR_MIN_BAND * perCat * (perCat > 1 ? 0.75 : 1) + 110));
}

/** Plain-language notes on what the chart leaves out or fills in (CM-12, CM-16). */
export function chartNotes(spec: BuilderSpec, result: QueryResult | null, emptyCells: string | undefined): string[] {
  const info = shapeInfo(result);
  if (!info) return [];
  const notes: string[] = [];
  if (info.missingWeeks.length) {
    const list = info.missingWeeks.length > 6 ? `${info.missingWeeks.slice(0, 6).join(', ')} and ${info.missingWeeks.length - 6} more` : info.missingWeeks.join(', ');
    const how = emptyCells === 'zero' ? 'drawn as zero' : emptyCells === 'connect' ? 'the line connects across them' : 'shown as gaps';
    notes.push(`No data for ${list} – ${how} (Chart → Show empty cells as).`);
  }
  if (info.hiddenEmpty.length) {
    const n = info.hiddenEmpty.length;
    const names = info.hiddenEmpty.slice(0, 8).map((v) => fmtValue(v)).join(', ');
    notes.push(`${n} ${n === 1 ? 'category' : 'categories'} with no value hidden (${names}${n > 8 ? ', …' : ''}).`);
  }
  if (info.other) notes.push(`Top ${effectiveTopN(spec).n} shown; the rest are grouped as “Other”.`);
  return notes;
}

/** Chart-engine rendering (SVG or Canvas chosen by the engine) through the shared interactive chart. */
function EngineChart({ spec, result, height: baseHeight = 320, onCrossFilter, onScene, instanceId, onMarkClick, showNotes = true, hideTitle, textTokens, overlay, onTableSort }: ChartViewProps): ReactElement {
  const height = chartHeight(spec, result, baseHeight);
  const scheme = useChartScheme();
  const chartSpec = useMemo(() => {
    let cs = toChartSpec(spec, instanceId ?? 'chart');
    if (hideTitle && cs.title) {
      const { title, ...rest } = cs;
      cs = { ...rest, accessibility: { ...(rest.accessibility ?? {}), title: typeof title === 'string' ? title : title.text } } as typeof cs;
    }
    const overrides = readPalette();
    if (overrides[scheme].some(Boolean)) cs.style = { ...(cs.style ?? {}), palette: effectivePalette(scheme, overrides) };
    return cs;
  }, [spec, scheme, instanceId, hideTitle]);
  const linked = hasLinkedAxis(chartSpec);
  const table = useMemo(() => (result ? toDataTable(result, { formatHints: linked }) : null), [result, linked]);
  const theme = useMemo(() => appChartTheme(scheme), [scheme]);
  const register = useCallback(
    (scene: Scene | null) => {
      onScene?.(scene);
      if (instanceId && scene) sceneRegistry.set(instanceId, scene);
    },
    [onScene, instanceId],
  );
  useEffect(() => () => void (instanceId && sceneRegistry.delete(instanceId)), [instanceId]);
  if (!result || !table) return <div className="skeleton" role="status" style={{ height }} aria-label="Loading chart" />;
  if (result.rowCount === 0) {
    return (
      <div className="empty" style={{ minHeight: height }}>
        <h3>Nothing to draw yet</h3>
        <p className="small">Add a field to Y values, or relax the filters.</p>
      </div>
    );
  }
  const notice = rowLimitNotice(result);
  const notes = showNotes ? chartNotes(spec, result, chartSpec.emptyCells) : [];
  const chart = (
    <InteractiveChart
      spec={chartSpec}
      data={table}
      height={height}
      instanceId={instanceId ?? 'chart'}
      theme={theme}
      onScene={register}
      initialWidth={800}
      {...(spec.wells.x[0] ? { crossFilterField: spec.wells.x[0] } : {})}
      {...(onCrossFilter ? { onCrossFilter } : {})}
      {...(onMarkClick ? { onMarkClick } : {})}
      {...(textTokens ? { textTokens } : {})}
      {...(overlay ? { overlay } : {})}
      {...(onTableSort ? { onTableSort } : {})}
    />
  );
  return (
    <div style={{ margin: 0 }}>
      {notice ? (
        <p className="badge review small" role="status" data-testid="row-limit" style={{ display: 'inline-block', whiteSpace: 'normal', marginBottom: 4 }}>
          {notice}
        </p>
      ) : null}
      {height > MAX_CHART_FRAME && height > baseHeight ? (
        <div className="chart-scroll" data-testid="chart-scroll" tabIndex={0} role="region" aria-label="Chart (scrolls)" style={{ maxHeight: MAX_CHART_FRAME, overflowY: 'auto' }}>
          {chart}
        </div>
      ) : (
        chart
      )}
      {notes.length ? (
        <ul className="xs muted chart-notes" data-testid="chart-notes" style={{ margin: '4px 0 0', paddingLeft: 16 }}>
          {notes.map((n) => (
            <li key={n}>{n}</li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}

/** Simple preview renderer for chart types the engine core does not draw yet. */
function PreviewChart({ spec, result, height = 320, onCrossFilter, showTable = true }: ChartViewProps): ReactElement {
  const titleId = useId();
  const descId = useId();
  const data = useMemo(() => (result ? extractSeries(spec, result) : null), [spec, result]);
  if (!result || !data) return <div className="skeleton" role="status" style={{ height }} aria-label="Loading chart" />;
  if (data.series.length === 0 || data.categories.length === 0) {
    return (
      <div className="empty" style={{ minHeight: height }}>
        <h3>Nothing to draw yet</h3>
        <p className="small">Add a field to Y values, or relax the filters.</p>
      </div>
    );
  }
  if (spec.chartType === 'table' || spec.chartType === 'kpi') {
    return spec.chartType === 'kpi' ? <KpiView data={data} title={spec.title} /> : <DataTable data={data} onCrossFilter={onCrossFilter} />;
  }

  const H = height;
  const m = { l: 56, r: 16, t: 16, b: 44 };
  const pw = W - m.l - m.r;
  const ph = H - m.t - m.b;
  const stacked = spec.chartType === 'stackedColumn';
  const allVals = stacked
    ? data.categories.map((_, i) => data.series.reduce((a, s) => a + Math.max(0, s.values[i] ?? 0), 0))
    : data.series.flatMap((s) => s.values.filter((v): v is number => v !== null));
  const lo = Math.min(0, ...allVals);
  const hi = Math.max(0, ...allVals);
  const ticks = niceTicks(lo, hi);
  const yMin = Math.min(lo, ticks[0] ?? 0);
  const yMax = Math.max(hi, ticks[ticks.length - 1] ?? 1);
  const y = (v: number): number => m.t + ph - ((v - yMin) / (yMax - yMin || 1)) * ph;
  const n = data.categories.length;
  const band = pw / n;
  const xc = (i: number): number => m.l + band * (i + 0.5);
  const color = (i: number): string => `var(--c-cat-${(i % 8) + 1})`;
  const labelEvery = Math.max(1, Math.ceil(n / 12));
  const clickable = !!onCrossFilter && !!data.xField;
  const onClick = (i: number): void => {
    if (clickable) onCrossFilter!(data.xField!, data.rawCategories[i] ?? null);
  };

  const lineTypes: ChartTypeId[] = ['line', 'area', 'shadedGap', 'scatter', 'bubble'];
  const asLines = lineTypes.includes(spec.chartType);
  const xs = data.categories.map((_, i) => xc(i));

  return (
    <figure style={{ margin: 0 }}>
      <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-labelledby={`${titleId} ${descId}`} preserveAspectRatio="xMidYMid meet" style={{ fontFamily: 'var(--font-family)' }}>
        <title id={titleId}>{spec.title}</title>
        <desc id={descId}>{describeChart(spec, data)}</desc>
        <rect x={0} y={0} width={W} height={H} fill="var(--c-chart-bg)" />
        {ticks.map((t) => (
          <g key={t}>
            <line x1={m.l} x2={W - m.r} y1={y(t)} y2={y(t)} stroke="var(--c-chart-grid)" strokeWidth={1} />
            <text x={m.l - 8} y={y(t) + 4} textAnchor="end" fontSize={11} fill="var(--c-chart-axis)">
              {shortNum(t)}
            </text>
          </g>
        ))}
        {data.categories.map((c, i) =>
          i % labelEvery === 0 ? (
            <text key={i} x={xc(i)} y={H - m.b + 16} textAnchor="middle" fontSize={11} fill="var(--c-chart-axis)">
              {c.length > 12 ? `${c.slice(0, 11)}…` : c}
            </text>
          ) : null,
        )}
        {spec.chartType === 'shadedGap' && data.series.length >= 2
          ? gapPolygons(xs, data.series[0]!.values, data.series[1]!.values).map((p, i) => (
              <polygon
                key={i}
                points={p.points.map(([px, py]) => `${px},${y(py)}`).join(' ')}
                fill={p.ahead ? 'var(--c-gap-ahead)' : 'var(--c-gap-behind)'}
                data-gap={p.ahead ? 'ahead' : 'behind'}
              />
            ))
          : null}
        {asLines
          ? data.series.map((s, si) => {
              const pts = s.values.map((v, i) => (v === null ? null : `${xs[i]},${y(v)}`)).filter(Boolean);
              return (
                <g key={s.name}>
                  {spec.chartType === 'area' ? (
                    <polygon points={`${xs[0]},${y(0)} ${pts.join(' ')} ${xs[xs.length - 1]},${y(0)}`} fill={color(si)} opacity={0.18} />
                  ) : null}
                  {spec.chartType === 'scatter' || spec.chartType === 'bubble' ? null : (
                    <polyline points={pts.join(' ')} fill="none" stroke={color(si)} strokeWidth={2.25} strokeLinejoin="round" strokeLinecap="round" />
                  )}
                  {s.values.map((v, i) =>
                    v === null || (n > 60 && spec.chartType !== 'scatter') ? null : (
                      <circle key={i} cx={xs[i]} cy={y(v)} r={spec.chartType === 'scatter' || spec.chartType === 'bubble' ? 4 : 2.5} fill={color(si)} onClick={() => onClick(i)} style={clickable ? { cursor: 'pointer' } : undefined}>
                        <title>{`${data.categories[i]} · ${s.name}: ${fmtValue(v)}`}</title>
                      </circle>
                    ),
                  )}
                </g>
              );
            })
          : data.categories.map((_, i) => {
              const k = data.series.length;
              const bw = stacked ? band * 0.7 : (band * 0.8) / k;
              let acc = 0;
              return (
                <g key={i} onClick={() => onClick(i)} style={clickable ? { cursor: 'pointer' } : undefined}>
                  {data.series.map((s, si) => {
                    const v = s.values[i] ?? 0;
                    const x0 = stacked ? xc(i) - bw / 2 : xc(i) - (band * 0.8) / 2 + si * bw;
                    const top = stacked ? y(acc + Math.max(0, v)) : y(Math.max(0, v));
                    const bottom = stacked ? y(acc) : y(Math.min(0, v));
                    if (stacked) acc += Math.max(0, v);
                    const isLine = spec.chartType === 'combo' && si === k - 1 && k > 1;
                    if (isLine) return null;
                    return (
                      <rect key={s.name} x={x0} y={top} width={Math.max(1, bw - 1)} height={Math.max(0, bottom - top)} fill={color(si)} rx={1.5}>
                        <title>{`${data.categories[i]} · ${s.name}: ${fmtValue(s.values[i])}`}</title>
                      </rect>
                    );
                  })}
                </g>
              );
            })}
        {spec.chartType === 'combo' && data.series.length > 1 ? (
          <polyline
            points={data.series[data.series.length - 1]!.values.map((v, i) => (v === null ? '' : `${xs[i]},${y(v)}`)).join(' ')}
            fill="none"
            stroke={color(data.series.length - 1)}
            strokeWidth={2.25}
          />
        ) : null}
        <line x1={m.l} x2={W - m.r} y1={y(0)} y2={y(0)} stroke="var(--c-chart-axis)" strokeWidth={1} />
      </svg>
      <figcaption className="row" style={{ justifyContent: 'center', gap: 16, marginTop: 4 }}>
        {data.series.slice(0, 10).map((s, si) => (
          <span key={s.name} className="row small" style={{ gap: 6 }}>
            <span className="dot" style={{ background: color(si) }} aria-hidden="true" />
            {s.name}
          </span>
        ))}
        {spec.chartType === 'shadedGap' ? (
          <span className="small muted">Shading: green = {data.series[0]?.name} ahead, red = {data.series[1]?.name} ahead</span>
        ) : null}
      </figcaption>
      {showTable ? (
        <details style={{ marginTop: 8 }}>
          <summary className="small muted">Data table</summary>
          <DataTable data={data} onCrossFilter={onCrossFilter} />
        </details>
      ) : null}
    </figure>
  );
}

function KpiView({ data, title }: { data: SeriesData; title: string }): ReactElement {
  const s = data.series[0];
  const total = s ? s.values.reduce<number>((a, v) => a + (v ?? 0), 0) : 0;
  return (
    <div className="stack" style={{ gap: 4 }}>
      <span className="small muted">{title}</span>
      <span className="kpi-value">{fmtInt(total)}</span>
      <span className="xs muted">{s?.name}</span>
    </div>
  );
}

/** Accessible table of the plotted data, with per-row cross-filter buttons. */
export function DataTable({ data, onCrossFilter }: { data: SeriesData; onCrossFilter?: ((field: string, value: Scalar) => void) | undefined }): ReactElement {
  return (
    <div className="table-wrap" tabIndex={0} style={{ maxHeight: 320 }}>
      <table className="table">
        <thead>
          <tr>
            <th scope="col">{data.xField ?? 'Category'}</th>
            {data.series.map((s) => (
              <th key={s.name} scope="col" className="num">
                {s.name}
              </th>
            ))}
            {onCrossFilter && data.xField ? <th scope="col"><span className="sr-only">Actions</span></th> : null}
          </tr>
        </thead>
        <tbody>
          {data.categories.map((c, i) => (
            <tr key={i}>
              <th scope="row" style={{ fontWeight: 500 }}>{c}</th>
              {data.series.map((s) => (
                <td key={s.name} className="num">
                  {fmtValue(s.values[i])}
                </td>
              ))}
              {onCrossFilter && data.xField ? (
                <td>
                  <button type="button" className="btn sm ghost" onClick={() => onCrossFilter(data.xField!, data.rawCategories[i] ?? null)}>
                    Filter to {c}
                  </button>
                </td>
              ) : null}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

// ── Ad-hoc series (rebalancing results, comparisons) ────────────────────────────────────────

/** Builds a query-result-shaped table from plain series (for model outputs that do not come from a query). */
export function seriesToResult(xLabel: string, categories: string[], series: { name: string; values: (number | null)[] }[]): QueryResult {
  return {
    fields: [
      { name: xLabel, type: 'string', role: 'dimension', label: xLabel },
      ...series.map((s, i) => ({ name: `m${i}`, type: 'number' as const, role: 'measure' as const, label: s.name })),
    ],
    columns: [categories, ...series.map((s) => s.values)],
    rowCount: categories.length,
    matchedRows: categories.length,
  };
}

/** A builder spec for ad-hoc series. */
export function seriesSpec(chartType: ChartTypeId, title: string, xLabel: string, count: number): BuilderSpec {
  const base = emptySpec();
  // Ad-hoc series share one unit (hours): a combo's line stays on the columns' axis.
  return { ...base, chartType, title, wells: { ...base.wells, x: [xLabel], y: Array.from({ length: count }, (_, i) => `m${i}`) }, ...(chartType === 'combo' ? { comboSameAxis: true } : {}) };
}

/** Convenience: a chart of ad-hoc series. */
export function SeriesChart({ chartType, title, xLabel, categories, series, height = 280 }: { chartType: ChartTypeId; title: string; xLabel: string; categories: string[]; series: { name: string; values: (number | null)[] }[]; height?: number }): ReactElement {
  const spec = useMemo(() => seriesSpec(chartType, title, xLabel, series.length), [chartType, title, xLabel, series.length]);
  const result = useMemo(() => seriesToResult(xLabel, categories, series), [xLabel, categories, series]);
  return (
    <figure className="chart-frame" style={{ margin: 0, minHeight: 0 }}>
      <figcaption style={{ fontWeight: 600, marginBottom: 4 }}>{title}</figcaption>
      <ChartView spec={spec} result={result} height={height} />
    </figure>
  );
}
