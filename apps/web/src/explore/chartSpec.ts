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
  DatumSourceRef,
  QueryResult,
  SourceRef,
  TransformSpec,
} from '@chartmaker/contracts';
import { coreRegistry, plannedVsActualShadedGap } from '@chartmaker/chart-engine';
import {
  BUILDER_TO_ENGINE,
  OTHER_LABEL,
  PIE_LIKE,
  SECONDARY_AXIS_TYPES,
  effectiveTopN,
  emptySpec,
  mixedUnits,
  primaryNumberFormat,
  ratioName,
  unitGroup,
  unitNumberFormat,
  type BuilderAggregation,
  type BuilderSpec,
  type ChartTypeId,
} from './model';

/** True when the chart engine has a plugin for a builder chart type (else the app's simple preview draws it). */
export function engineDraws(chartType: string): boolean {
  return coreRegistry.has(BUILDER_TO_ENGINE[chartType] ?? chartType);
}

/** Deep merge of a patch into a value (arrays and scalars replace). */
export function deepMerge<T>(base: T, patch: unknown): T {
  if (!isObj(patch) || !isObj(base)) return (patch === undefined ? base : (structuredClone(patch) as T));
  const out: Record<string, unknown> = { ...(base as Record<string, unknown>) };
  for (const [k, v] of Object.entries(patch)) out[k] = k in out ? deepMerge(out[k], v) : structuredClone(v);
  return out as T;
}

/** The minimal patch that turns `base` into `next` (`undefined` when equal; removed keys are not tracked). */
export function deepDiff(base: unknown, next: unknown): unknown {
  if (isObj(base) && isObj(next)) {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(next)) {
      const d = deepDiff(base[k], v);
      if (d !== undefined) out[k] = d;
    }
    return Object.keys(out).length ? out : undefined;
  }
  return JSON.stringify(base) === JSON.stringify(next) ? undefined : structuredClone(next);
}

function isObj(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

/** Overrides that make the generated spec of `b` equal `next` (inspector edits, pasted styles). */
export function overridesFor(b: BuilderSpec, next: ChartSpec): Record<string, unknown> | undefined {
  const { overrides: _o, ...plain } = b;
  const d = deepDiff(toChartSpec(plain), next) as Record<string, unknown> | undefined;
  if (d) {
    delete d.name;
    delete d.id;
    delete d.app;
  }
  return d && Object.keys(d).length ? d : undefined;
}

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

/** Fill of the Top-N "Other" slice (a neutral grey readable in both themes). */
const OTHER_FILL = '#9c9c9c';

/** True when a spec's mixed units go to the secondary axis automatically (not on a combo the user put on one axis). */
export function autoSecondaryAxis(b: BuilderSpec): boolean {
  return SECONDARY_AXIS_TYPES.has(b.chartType) && !(b.chartType === 'combo' && b.comboSameAxis);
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
    const type: ChartSpec['type'] = BUILDER_TO_ENGINE[b.chartType] ?? b.chartType;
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
      // Number format from the measure's unit: hours #,##0, fractions as % (0.254 → 25.4 %), ratios 0.00 (CM-01).
      axes: { y: { numberFormat: primaryNumberFormat(b) } },
      interaction: { tooltip: { shared: true, showSource: true, ...(b.tooltipFields?.length ? { fields: [...b.tooltipFields] } : {}) }, crosshair: 'x', legendToggle: true, keyboard: true, crossFilter: { enabled: true } },
    };
    if (transforms.length) spec.transforms = transforms;
    if (b.chartType === 'stackedColumn') spec.variant = 'stacked';
    // The Top-N "Other" bucket of a part-of-whole chart is grey, not one more palette colour (CM-16).
    if (PIE_LIKE.has(b.chartType) && effectiveTopN(b).n > 0 && y[0]) spec.series = [{ key: y[0], points: [{ match: { x: OTHER_LABEL }, style: { fill: OTHER_FILL } }] }];
    // Horizontal bars are ranked largest first: the first category reads at the top, not the bottom (CM-16).
    if (b.chartType === 'bar') spec.axes = { ...spec.axes, x: { ...(spec.axes?.x ?? {}), reverse: true } };
    // Column + line: the line (a rate, capacity …) gets its own secondary axis so it is not flattened (m15).
    if (b.chartType === 'combo' && y.length > 1) spec.series = [{ key: y[y.length - 1]!, type: 'line', ...(b.comboSameAxis ? {} : { yAxis: 'secondary' as const }) }];
    // Mixed units (hours and %): the other unit goes to the secondary axis, as a line on column charts (CM-22).
    const mixed = mixedUnits(b);
    if (mixed && autoSecondaryAxis(b)) {
      const asLine = b.chartType !== 'line' && b.chartType !== 'area';
      const keys = new Set(mixed.secondary.map((m) => m.field));
      spec.series = [
        ...(spec.series ?? []).filter((s) => !keys.has(s.key)),
        ...mixed.secondary.map((m) => ({ key: m.field, yAxis: 'secondary' as const, ...(asLine ? { type: 'line' as const } : {}) })),
      ];
      spec.axes = { ...(spec.axes ?? {}), y2: { numberFormat: unitNumberFormat(mixed.secondary[0]!.group) } };
    } else if (b.chartType === 'combo' && y.length > 1 && !b.comboSameAxis) {
      spec.axes = { ...(spec.axes ?? {}), y2: { numberFormat: primaryNumberFormat({ ...b, wells: { ...b.wells, y: [y[y.length - 1]!] } }) } };
    }
  }
  // Table visual: the in-visual sort chosen by a header click (BX-55).
  if (b.chartType === 'table' && b.tableSort) spec.options = { ...(spec.options ?? {}), table: { ...(spec.options?.table ?? {}), sort: { ...b.tableSort } } };
  if (b.timeBin && b.timeBin !== 'week') spec.axes = { ...(spec.axes ?? {}), x: { ...(spec.axes?.x ?? {}), type: 'category', baseUnit: b.timeBin } };
  if (Object.keys(b.style).length) spec.style = b.style;
  if (b.chartType === 'shadedGap' && b.tooltipFields?.length) spec.interaction = { ...(spec.interaction ?? {}), tooltip: { ...(spec.interaction?.tooltip ?? {}), fields: [...b.tooltipFields] } };
  // App-level metadata the engine ignores: the builder's chart type and source table (for reloading, n3).
  spec.app = {
    builderType: b.chartType,
    table: b.table,
    ...(b.titleAuto ? { titleAuto: true } : {}),
    ...(b.excludeDeptCodes ? { excludeDeptCodes: true } : {}),
    ...(b.topN !== undefined ? { topN: b.topN } : {}),
    ...(b.hideEmpty !== undefined ? { hideEmpty: b.hideEmpty } : {}),
  };
  return b.overrides ? deepMerge(spec, b.overrides) : spec;
}

/**
 * The builder's chart type and table of a stored spec: `spec.app`, or the legacy `name = "<type>|<table>"` tag of
 * specs saved before the `app` field existed.
 */
export function builderTags(spec: ChartSpec): { type?: string; table?: string } {
  if (spec.app?.builderType || spec.app?.table) return { ...(spec.app.builderType ? { type: spec.app.builderType } : {}), ...(spec.app.table ? { table: spec.app.table } : {}) };
  const [type, table] = (spec.name ?? '').split('|');
  return { ...(type && table !== undefined ? { type } : {}), ...(table ? { table } : {}) };
}

/** Recovers the builder spec from a stored chart spec. */
export function fromChartSpec(spec: ChartSpec, table?: CanonicalTableName): BuilderSpec | null {
  if (!spec || typeof spec !== 'object' || !spec.encodings) return null;
  const { type: typeTag, table: tableTag } = builderTags(spec);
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
  // Charts saved before CM-06 tagged the donut as builder type `pie` (drawn by the doughnut plugin).
  const chartType: ChartTypeId = typeTag === 'pie' && spec.type === 'doughnut' ? 'donut' : typeTag ? typeTag : spec.type === 'column' && spec.variant === 'stacked' ? 'stackedColumn' : spec.type === 'doughnut' ? 'donut' : spec.type;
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
  const tf = spec.interaction?.tooltip?.fields;
  if (tf?.length) out.tooltipFields = [...tf];
  const app = spec.app;
  if (app?.titleAuto) out.titleAuto = true;
  else delete out.titleAuto;
  // `includeDeptCodes` (saved before 2026-12-02) needs nothing: department-level codes are included by default now.
  if (app?.excludeDeptCodes) out.excludeDeptCodes = true;
  if (typeof app?.topN === 'number') out.topN = app.topN;
  if (typeof app?.hideEmpty === 'boolean') out.hideEmpty = app.hideEmpty;
  // Combos saved before the secondary axis existed keep their single axis.
  if (chartType === 'combo' && spec.series?.some((s) => s.type === 'line') && !spec.series.some((s) => s.yAxis === 'secondary')) out.comboSameAxis = true;
  const sort = spec.options?.table?.sort;
  if (chartType === 'table' && sort) out.tableSort = { field: sort.field, direction: sort.direction };
  const bu = spec.axes?.x?.baseUnit;
  if (spec.axes?.x?.type === 'category' && (bu === 'month' || bu === 'quarter' || bu === 'year')) out.timeBin = bu;
  const overrides = overridesFor(out, spec);
  if (overrides) out.overrides = overrides;
  return out;
}

/** True when an axis of the chart is "Linked to source" (EL-40): the data table then carries format hints. */
export function hasLinkedAxis(spec: ChartSpec): boolean {
  return (['x', 'y', 'x2', 'y2'] as const).some((a) => spec.axes?.[a]?.numberFormatLinked === true);
}

/** The source format of a measure: the number format of its unit (hours `#,##0`, fractions `#,##0.#%` …). */
export function fieldFormatHint(f: Pick<QueryResult['fields'][number], 'type' | 'role' | 'unit'>): string | undefined {
  return f.type === 'number' && f.role === 'measure' ? unitNumberFormat(unitGroup(f.unit)) : undefined;
}

/**
 * Source format codes of a chart's axes (EL-40): the hint of the first measure on each value axis and of a numeric
 * x field. The inspector writes them as the axis's own format when an axis is unlinked from its source.
 */
export function axisSourceFormats(spec: ChartSpec, fields: readonly { name: string; type: string; role?: string; unit?: QueryResult['fields'][number]['unit'] }[]): Partial<Record<'x' | 'y' | 'x2' | 'y2', string>> {
  const hint = (name: string | undefined): string | undefined => {
    const f = name ? fields.find((x) => x.name === name) : undefined;
    return f && f.role === 'measure' ? unitNumberFormat(unitGroup(f.unit)) : undefined;
  };
  const ys = spec.encodings.y === undefined ? [] : Array.isArray(spec.encodings.y) ? spec.encodings.y : [spec.encodings.y];
  const secondary = new Set((spec.series ?? []).filter((s) => s.yAxis === 'secondary').map((s) => s.key));
  const out: Partial<Record<'x' | 'y' | 'x2' | 'y2', string>> = {};
  const y = hint(ys.find((k) => !secondary.has(k)));
  const y2 = hint(ys.find((k) => secondary.has(k)));
  const x = hint(spec.encodings.x);
  if (y) out.y = y;
  if (y2) out.y2 = y2;
  if (x) out.x = x;
  return out;
}

/**
 * Converts a worker query result into the chart engine's columnar `DataTable`. With `formatHints` (a chart with an
 * axis linked to source, EL-40) measure fields carry their unit's number format as `DataField.format`.
 */
export function toDataTable(r: QueryResult, options: { formatHints?: boolean } = {}): DataTable {
  const fields: DataField[] = r.fields.map((f) => {
    const type: DataField['type'] = f.type === 'number' ? 'number' : f.type === 'boolean' ? 'boolean' : 'string';
    const d: DataField = { name: f.name, type };
    if (f.sourceField) d.semantic = f.sourceField;
    else d.semantic = f.name;
    if (f.label) d.label = f.label;
    if (f.unit === 'hours' || f.unit === 'hours/week') d.unit = 'h';
    const hint = options.formatHints ? fieldFormatHint(f) : undefined;
    if (hint) d.format = hint;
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
  const table: DataTable = { fields, columns };
  const sr = r.sourceRefs;
  if (sr) {
    // Every source cell of a result row (aggregated rows keep all of them, B1).
    const refs: (DatumSourceRef | null)[] = new Array(r.rowCount);
    for (let k = 0; k < r.rowCount; k++) {
      const from = sr.rowOffsets[k] ?? 0;
      const to = sr.rowOffsets[k + 1] ?? from;
      const cells: DatumSourceRef[] = [];
      for (let j = from; j < to; j++) {
        const ref = sr.refs[sr.refIds[j] ?? -1];
        if (ref) cells.push(toDatumSourceRef(ref));
      }
      const first = cells[0];
      refs[k] = !first ? null : cells.length === 1 && !sr.truncated ? first : { ...first, refs: cells, ...(sr.truncated ? { truncated: true } : {}) };
    }
    table.sourceRefs = refs;
  }
  return table;
}

/** Converts a data-engine `SourceRef` to the chart datum shape (`file`, `sheet`, `cell` = cell or range). */
export function toDatumSourceRef(r: SourceRef): DatumSourceRef {
  const cell = r.cell ?? r.range;
  return { file: r.fileName, sheet: r.sheet, ...(cell ? { cell } : {}), ...(r.row !== undefined ? { row: r.row } : {}) };
}
