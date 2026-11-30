/**
 * Builder spec ⇄ chart-engine `ChartSpec`, and query result → `DataTable`.
 *
 * The saved `ChartDefinitionBody.spec` is a real `ChartSpec` bound to semantic field names, so templates re-bind to
 * a new upload. `fromChartSpec` recovers the builder state from it (chart type, wells, aggregation, window, time
 * grain, title and style).
 */
import type {
  CanonicalTableName,
  ChartSpec,
  ChartStyleSpec,
  DataField,
  DataTable,
  QueryResult,
  TransformSpec,
} from '@chartmaker/contracts';
import { plannedVsActualShadedGap } from '@chartmaker/chart-engine';
import { emptySpec, ratioName, type BuilderAggregation, type BuilderSpec, type ChartTypeId } from './model';

/** Chart types the merged chart-engine core renders (others fall back to the app's simple preview). */
export const ENGINE_TYPES: ReadonlySet<string> = new Set(['column', 'bar', 'line', 'area', 'scatter', 'shadedGap']);

const AGG_TO_ENGINE: Record<BuilderAggregation, 'sum' | 'mean' | 'min' | 'max' | 'count'> = {
  sum: 'sum',
  avg: 'mean',
  min: 'min',
  max: 'max',
  count: 'count',
};

/** Measures plotted on Y (the ratio window plots its own output). */
function yFields(b: BuilderSpec): string[] {
  return b.window.kind === 'ratio' ? [ratioName(b.window)] : b.wells.y;
}

function windowTransforms(b: BuilderSpec): TransformSpec[] {
  const x = b.wells.x[0];
  const groupBy = [...b.wells.series, ...b.wells.facet];
  const g = groupBy.length ? { groupBy } : {};
  const o = x ? { orderBy: x } : {};
  switch (b.window.kind) {
    case 'cumulative':
      return b.wells.y.map((f) => ({ type: 'cumulative', field: f, ...g, ...o }));
    case 'rolling': {
      const n = b.window.n;
      return b.wells.y.map((f) => ({ type: 'rolling', field: f, window: n, op: 'mean', partial: true, ...g, ...o }));
    }
    case 'shareOfTotal':
      return b.wells.y.map((f) => ({ type: 'shareOfTotal', field: f, ...(x ? { groupBy: [x] } : {}) }));
    case 'ratio':
      return [{ type: 'ratio', numerator: b.window.numerator, denominator: b.window.denominator, as: ratioName(b.window) }];
    default:
      return [];
  }
}

/** Builds the chart-engine spec for a builder spec. */
export function toChartSpec(b: BuilderSpec, id = 'explore'): ChartSpec {
  const x = b.wells.x[0];
  const y = yFields(b);
  const transforms = windowTransforms(b);
  let spec: ChartSpec;
  if (b.chartType === 'shadedGap' && y.length >= 2) {
    spec = plannedVsActualShadedGap({ planned: y[0]!, actual: y[1]!, ...(x ? { x } : {}), id, title: b.title });
    // The worker already aggregated per x; keep the preset's sort, add the window transforms.
    spec.transforms = [...(spec.transforms ?? []).filter((t) => t.type === 'sort'), ...transforms];
    if (spec.series) spec.series = spec.series.map((s, i) => ({ ...s, label: i === 0 ? 'Planned' : 'Actual' }));
  } else {
    const type: ChartSpec['type'] =
      b.chartType === 'stackedColumn' || b.chartType === 'combo' ? 'column' : b.chartType === 'bubble' ? 'bubble' : b.chartType;
    spec = {
      specVersion: 1,
      id,
      title: b.title,
      type,
      encodings: {
        ...(x ? { x } : {}),
        y: y.length === 1 ? y[0]! : y,
        ...(b.wells.series[0] ? { series: b.wells.series[0] } : {}),
        ...(b.wells.size[0] ? { size: b.wells.size[0] } : {}),
        ...(b.wells.color[0] ? { color: b.wells.color[0] } : {}),
        ...(b.wells.facet[0] ? { facet: b.wells.facet[0] } : {}),
        aggregate: AGG_TO_ENGINE[b.aggregation],
      },
      legend: { position: 'top' },
      axes: { y: { numberFormat: b.window.kind === 'shareOfTotal' ? '0%' : '#,##0' } },
      interaction: { tooltip: { shared: true, showSource: true }, crosshair: 'x', legendToggle: true, keyboard: true, crossFilter: { enabled: true } },
    };
    if (transforms.length) spec.transforms = transforms;
    if (b.chartType === 'stackedColumn') spec.variant = 'stacked';
    if (b.chartType === 'combo' && y.length > 1) spec.series = [{ key: y[y.length - 1]!, type: 'line' }];
  }
  if (b.timeBin && b.timeBin !== 'week') spec.axes = { ...(spec.axes ?? {}), x: { ...(spec.axes?.x ?? {}), type: 'category', baseUnit: b.timeBin } };
  if (Object.keys(b.style).length) spec.style = b.style;
  // App-level metadata the engine ignores: the builder's chart type and source table (for reloading).
  spec.name = `${b.chartType}|${b.table}`;
  return spec;
}

/** Recovers the builder spec from a stored chart spec. */
export function fromChartSpec(spec: ChartSpec, table?: CanonicalTableName): BuilderSpec | null {
  if (!spec || typeof spec !== 'object' || !spec.encodings) return null;
  const [typeTag, tableTag] = (spec.name ?? '').split('|');
  const base = emptySpec((tableTag as CanonicalTableName | undefined) ?? table ?? 'fact_weekly');
  const e = spec.encodings;
  const ys = e.y === undefined ? [] : Array.isArray(e.y) ? e.y : [e.y];
  const t = spec.transforms ?? [];
  const ratio = t.find((x) => x.type === 'ratio');
  const rolling = t.find((x) => x.type === 'rolling');
  const window: BuilderSpec['window'] = ratio
    ? { kind: 'ratio', numerator: ratio.numerator, denominator: ratio.denominator }
    : t.some((x) => x.type === 'cumulative')
      ? { kind: 'cumulative' }
      : rolling
        ? { kind: 'rolling', n: rolling.window }
        : t.some((x) => x.type === 'shareOfTotal')
          ? { kind: 'shareOfTotal' }
          : { kind: 'none' };
  const knownTypes: ChartTypeId[] = ['shadedGap', 'line', 'area', 'column', 'stackedColumn', 'bar', 'combo', 'scatter', 'bubble', 'heatmap', 'pie', 'table', 'kpi'];
  const chartType: ChartTypeId = knownTypes.includes(typeTag as ChartTypeId)
    ? (typeTag as ChartTypeId)
    : spec.type === 'column' && spec.variant === 'stacked'
      ? 'stackedColumn'
      : knownTypes.includes(spec.type as ChartTypeId)
        ? (spec.type as ChartTypeId)
        : 'column';
  const agg = e.aggregate === 'mean' ? 'avg' : e.aggregate === 'min' || e.aggregate === 'max' || e.aggregate === 'count' ? e.aggregate : 'sum';
  const title = typeof spec.title === 'string' ? spec.title : (spec.title?.text ?? base.title);
  const out: BuilderSpec = {
    ...base,
    chartType,
    title,
    wells: {
      x: e.x ? [e.x] : [],
      y: ratio ? [] : ys,
      series: e.series ? [e.series] : [],
      size: e.size ? [e.size] : [],
      color: e.color ? [e.color] : [],
      facet: e.facet ? [e.facet] : [],
    },
    aggregation: agg,
    window,
    style: (spec.style ?? {}) as ChartStyleSpec,
  };
  const bu = spec.axes?.x?.baseUnit;
  if (spec.axes?.x?.type === 'category' && (bu === 'month' || bu === 'quarter' || bu === 'year')) out.timeBin = bu;
  return out;
}

/** Converts a worker query result into the chart engine's columnar `DataTable`. */
export function toDataTable(r: QueryResult): DataTable {
  const fields: DataField[] = r.fields.map((f) => {
    const type: DataField['type'] = f.type === 'number' ? 'number' : f.type === 'boolean' ? 'boolean' : 'string';
    const d: DataField = { name: f.name, type };
    if (f.sourceField) d.semantic = f.sourceField;
    else d.semantic = f.name;
    if (f.label) d.label = f.label;
    if (f.unit === 'hours' || f.unit === 'hours/week') d.unit = 'h';
    return d;
  });
  const columns: DataTable['columns'] = {};
  r.fields.forEach((f, i) => {
    const col = r.columns[i] as ArrayLike<string | number | boolean | null> | undefined;
    const out: (string | number | boolean | null)[] = new Array(r.rowCount);
    for (let k = 0; k < r.rowCount; k++) {
      const v = col?.[k] ?? null;
      out[k] = typeof v === 'number' && (Number.isNaN(v) || f.nullMask?.[k]) ? null : v;
    }
    columns[f.name] = out;
  });
  return { fields, columns };
}
