/**
 * The compiler: `ChartSpec + DataTable → Scene`.
 *
 * Pipeline: resolve fields → transforms → bind (series, categories, stacking) → theme/palette → layout (title,
 * legend, data table, axes – iterated until the plot box is stable) → scales → marks (plugins + shared features)
 * → data-label placement → accessible description → scene metadata (renderer choice).
 *
 * @packageDocumentation
 */
import type {
  AxisId,
  AxisSpec,
  CellValue,
  ChartDiagnostic,
  ChartSpec,
  ChartTheme,
  DataTable,
  DatumRef,
  ElementStyle,
  GroupMark,
  Scene,
  SceneNode,
  ScenePaint,
  TitleSpec,
} from '@chartmaker/contracts';
import { describeChart } from '../a11y/describe.js';
import type { BoundCategory, BoundData, BoundPoint, BoundSeries } from '../data/bind.js';
import { bindData } from '../data/bind.js';
import type { FieldResolution } from '../data/resolve.js';
import { resolveFields } from '../data/resolve.js';
import { WorkTable, cellKey, mergeSourceRefs } from '../data/table.js';
import { annotationMarks } from '../features/annotations.js';
import { dataTableMarks, measureDataTable } from '../features/data-table.js';
import type { DataTableLayout } from '../features/data-table.js';
import { distinctOn, distinctStyle } from '../features/distinct.js';
import { errorBarMarks, errorExtent } from '../features/error-bars.js';
import { dropLines, upDownAndHighLow } from '../features/lines.js';
import { referenceExtent, referenceMarks } from '../features/reference.js';
import { trendExtent, trendLegendItems, trendlineMarks } from '../features/trendlines.js';
import { isIsoWeekKey } from '../format/dates.js';
import { createFormatter } from '../format/number-format.js';
import { applyTransforms } from '../transforms/apply.js';
import type { Box } from '../layout/label-placement.js';
import type { ChartContext, ChartTypePlugin, DataLabelRequest, Extents, LegendItem } from '../plugins/types.js';
import { PluginRegistry } from '../plugins/types.js';
import type { AxisScale } from '../scales/axis-scale.js';
import { buildCategoryScale, buildDateScale, buildLinearScale, buildLogScale, inferBaseUnit } from '../scales/axis-scale.js';
import { IdFactory } from '../scene/ids.js';
import { countMarks, round, textMark } from '../scene/marks.js';
import { PaintRegistry, insets, mergeStyles, resolveFont } from '../scene/style.js';
import { measureBlock, verticalMetrics } from '../text/measure.js';
import { getTheme, resolvePalette } from '../theme/themes.js';
import type { AxisMeasure, Side } from './axes.js';
import { axisMarks, gridlineMarks, measureAxis, titleText } from './axes.js';
import { dataLabelMarks } from './data-labels.js';
import { titleBoxMark, titlePadding } from './title-box.js';
import { isManualPosition, needsStyledTitle, styledTitleMarks } from './titles.js';
import { resolveSpecTokens, specHasTokens, weekRangeLabel } from '../text/tokens.js';
import type { TextTokens } from '../text/tokens.js';
import { isoWeekKey } from '../format/dates.js';
import { arrangeLegendItems, layoutLegend, legendMarks, placeInsideLegend } from './legend.js';

/** Compile options. */
export interface CompileOptions {
  width: number;
  height: number;
  /** Theme object, or `light` / `dark` (used when the spec's theme is `auto` or unset). */
  theme?: ChartTheme | 'light' | 'dark';
  /** Renderer override; default from the spec, else `auto`. */
  renderer?: 'auto' | 'svg' | 'canvas';
  /** Mark count above which `auto` chooses Canvas (default 5,000). */
  canvasThreshold?: number;
  /** Zoom/pan viewport from the interaction layer (overrides axis bounds). Category axes use index ranges. */
  viewport?: { x?: [number, number]; y?: [number, number] };
  /** Series hidden by legend clicks (in addition to `spec.filters.hiddenSeries`). */
  hiddenSeries?: string[];
  /** Scopes mark/def ids (default: the spec id). Set it when one spec is rendered several times in a page. */
  instanceId?: string;
  /** Plugin registry (default: the core registry with all built-in chart types). */
  registry?: PluginRegistry;
  /**
   * Small-multiple panel compile (set by the facet wrapper): ignores `encodings.facet` and applies the given
   * axis domains so panels share scales.
   */
  facetPanel?: { axes?: ChartSpec['axes'] };
  /**
   * Heading level of the chart title (`aria-level`, default 3: page `h1`, section `h2`, chart `h3`). Lower it when
   * the chart sits under deeper headings.
   */
  headingLevel?: number;
  /**
   * Values of title tokens (EL-03): `dataset`, `team`, `hull`, `dataDate`, `filter:<field>` … They override the
   * engine's own `measure` and `weekRange`. See `text/tokens.ts`.
   */
  textTokens?: TextTokens;
  /**
   * App-wide "Don't rely on colour alone" setting (IA-15): used when the spec leaves
   * `accessibility.distinctPatterns` unset. Default off.
   */
  distinctPatterns?: boolean;
}

/** Compile result. */
export interface CompileResult {
  scene: Scene;
  diagnostics: ChartDiagnostic[];
  resolution: FieldResolution;
  bound: BoundData;
}

let defaultRegistry: PluginRegistry | undefined;

/** Signature of the small-multiples wrapper (see `families/facet.ts`). */
export type FacetCompiler = (spec: ChartSpec, data: DataTable, options: CompileOptions, compile: typeof compileChart) => CompileResult;
let facetCompiler: FacetCompiler | undefined;

/** Installs the small-multiples wrapper used when `encodings.facet` is bound (done by the package entry point). */
export function setFacetCompiler(fn: FacetCompiler | undefined): void {
  facetCompiler = fn;
}

/** Sets the registry used when `CompileOptions.registry` is omitted (done by the package entry point). */
export function setDefaultRegistry(registry: PluginRegistry): void {
  defaultRegistry = registry;
}

function titleSpec(t: TitleSpec | string | undefined): TitleSpec | undefined {
  if (t === undefined) return undefined;
  return typeof t === 'string' ? { text: t } : t;
}

function mergeAxis(base: AxisSpec | undefined, over: AxisSpec | undefined): AxisSpec {
  return {
    ...base,
    ...over,
    labels: { ...base?.labels, ...over?.labels },
    gridlines: { ...base?.gridlines, ...over?.gridlines },
  };
}

const VALUE_FALLBACK_FORMAT = '#,##0.##';

/** Default extents: series values on their value axis (y and stack bases) and x on their x axis. */
export function defaultExtent(series: BoundSeries[]): Extents {
  const out: Extents = {};
  for (const s of series) {
    const key = s.yAxis;
    let [lo, hi] = out[key] ?? [Infinity, -Infinity];
    for (const p of s.points) {
      if (p.y !== null) {
        lo = Math.min(lo, p.y);
        hi = Math.max(hi, p.y);
      }
      if (p.y0 !== undefined) {
        lo = Math.min(lo, p.y0);
        hi = Math.max(hi, p.y0);
      }
    }
    if (Number.isFinite(lo)) out[key] = [lo, hi];
    // Continuous x (scatter): x extent per x axis. Discrete x axes ignore it.
    let [xl, xh] = out[s.xAxis] ?? [Infinity, -Infinity];
    for (const p of s.points) {
      if (p.y === null) continue;
      xl = Math.min(xl, p.x);
      xh = Math.max(xh, p.x);
    }
    if (Number.isFinite(xl)) out[s.xAxis] = [xl, xh];
  }
  return out;
}

function union(a: [number, number] | undefined, b: [number, number] | undefined): [number, number] | undefined {
  if (!a) return b;
  if (!b) return a;
  return [Math.min(a[0], b[0]), Math.max(a[1], b[1])];
}

/** Compiles a chart spec and data to a scene. */
export function compileChart(specIn: ChartSpec, data: DataTable, options: CompileOptions): CompileResult {
  if (specIn.encodings.facet && !options.facetPanel && facetCompiler) return facetCompiler(specIn, data, options, compileChart);
  const diagnostics: ChartDiagnostic[] = [];
  const registry = options.registry ?? defaultRegistry ?? new PluginRegistry();
  let spec: ChartSpec = options.hiddenSeries?.length
    ? { ...specIn, filters: { ...specIn.filters, hiddenSeries: [...(specIn.filters?.hiddenSeries ?? []), ...options.hiddenSeries] } }
    : specIn;
  // The app-wide "don't rely on colour alone" setting applies when the chart has no setting of its own (IA-15).
  if (options.distinctPatterns && spec.accessibility?.distinctPatterns === undefined) spec = { ...spec, accessibility: { ...spec.accessibility, distinctPatterns: true } };
  const W = Math.max(1, options.width);
  const H = Math.max(1, options.height);
  const mode = options.theme === 'dark' || (typeof options.theme === 'object' && options.theme.mode === 'dark') ? 'dark' : 'light';
  const theme =
    typeof options.theme === 'object' && (!spec.style?.theme || spec.style.theme === 'auto')
      ? options.theme
      : getTheme(spec.style?.theme && spec.style.theme !== 'auto' ? spec.style.theme : mode, mode);
  const palette = spec.style?.palette ? resolvePalette(spec.style.palette, theme.mode) : theme.palettes.categorical;
  const family = spec.style?.font?.family ?? theme.fonts.family;
  const ids = new IdFactory(options.instanceId ?? spec.id);
  const paints = new PaintRegistry(options.instanceId ?? spec.id);

  // 1. Fields and transforms.
  const resolution = resolveFields(spec, data.fields);
  for (const m of resolution.missing) {
    const hint = m.suggestions[0] ? ` (did you mean "${m.suggestions[0].field}"?)` : '';
    diagnostics.push({ level: 'error', code: 'field-missing', message: `Field "${m.ref}" not found${hint}` });
  }
  let table = WorkTable.from(data);
  const transformDiagnostics: ChartDiagnostic[] = [];
  table = applyTransforms(table, spec.transforms, transformDiagnostics);
  diagnostics.push(...transformDiagnostics);

  // 2. Plugin and binding.
  const plugin = registry.get(spec.type);
  if (plugin?.prepare) ({ spec, table } = plugin.prepare({ spec, table, diagnostics }));
  if (options.facetPanel?.axes) spec = { ...spec, axes: { ...spec.axes, ...options.facetPanel.axes } };
  const stackableTypes = new Set(registry.list().filter((p) => p.stackable).map((p) => p.id));
  const bound = bindData(
    spec,
    table,
    { continuousX: plugin?.continuousX ?? false, defaultType: spec.type, stackableTypes, measuresOptional: plugin?.measuresOptional ?? false },
    diagnostics,
  );
  if (!plugin) diagnostics.push({ level: 'error', code: 'unknown-chart-type', message: `Unknown chart type "${spec.type}"` });
  for (const s of bound.series) {
    if (!registry.has(s.type)) {
      diagnostics.push({ level: 'warning', code: 'unknown-series-type', message: `Series "${s.key}": unknown type "${s.type}", drawn as ${spec.type}` });
      s.type = spec.type;
    }
  }
  // Title tokens (EL-03): resolved once, before anything reads the titles.
  if (specHasTokens(spec)) spec = resolveSpecTokens(spec, { ...builtinTokens(spec, bound), ...options.textTokens });
  if (bound.series.length > palette.length) {
    diagnostics.push({ level: 'info', code: 'palette-cycled', message: `${bound.series.length} series exceed the ${palette.length}-colour palette; colours repeat` });
  }
  const pluginOf = (s: BoundSeries): ChartTypePlugin => registry.get(s.type) ?? (plugin as ChartTypePlugin);
  const visible = bound.series.filter((s) => !s.hidden);
  const cartesian = (plugin?.coordinates ?? 'cartesian') === 'cartesian';
  const categoryDirection = plugin?.categoryDirection?.(spec) ?? 'horizontal';
  const spark = spec.sparkline ?? (W < 120 || H < 60);

  // 3. Context (scales and plot are filled in after layout).
  const labelRequests: DataLabelRequest[] = [];
  const overlayNodes: SceneNode[] = [];
  const pointOverride = (s: BoundSeries, p: BoundPoint): ElementStyle | undefined =>
    s.spec?.points?.find((o) =>
      o.match.x !== undefined
        ? String(o.match.x) === p.xKey || String(o.match.x) === bound.categories[p.index]?.label || String(o.match.x) === cellKey(p.xRaw)
        : o.match.index === p.index,
    )?.style;
  const seriesColor = (s: BoundSeries): string => {
    const st = mergeStyles(spec.style?.series, s.spec?.style);
    const f = st.fill;
    if (typeof f === 'string' && f !== 'none') return f;
    if (f && typeof f === 'object' && f.type === 'solid') return f.color;
    if (st.stroke?.color) return st.stroke.color;
    return palette[s.index % palette.length] as string;
  };
  // Default legend keys are the series colour; they show the full fill only for the fills added with IA-15 / FO-08
  // (distinct patterns, textures, pictures, rectangular / path gradients), so existing keys stay unchanged.
  const legendFill = (s: BoundSeries): ScenePaint | undefined => {
    const f = ctx.seriesStyle(s).fill;
    const special = typeof f === 'object' && ['texture', 'picture', 'rectangular', 'path'].includes(f.type);
    return special || (distinctOn(spec) && f !== undefined) ? (paints.paint(f) ?? seriesColor(s)) : seriesColor(s);
  };
  const axisSpecs: Record<AxisId, AxisSpec> = {
    x: mergeAxis(plugin?.defaultAxes?.(spec).x, spec.axes?.x),
    y: mergeAxis(plugin?.defaultAxes?.(spec).y, spec.axes?.y),
    x2: mergeAxis(plugin?.defaultAxes?.(spec).x2, spec.axes?.x2),
    y2: mergeAxis(plugin?.defaultAxes?.(spec).y2, spec.axes?.y2),
  };
  // "Linked to source" (EL-40): the axis takes the format hint of the field plotted on it (automatic without one).
  for (const a of ['x', 'y', 'x2', 'y2'] as const) {
    if (!axisSpecs[a].numberFormatLinked) continue;
    const { numberFormat: _own, ...rest } = axisSpecs[a];
    const src = linkedSourceFormat(a, bound, visible);
    axisSpecs[a] = src ? { ...rest, numberFormat: src } : rest;
  }
  const valueFormatters = new Map<string, (v: number) => string>();
  const placeholder = buildLinearScale({ axis: 'y', spec: {}, orientation: 'vertical', start: 1, end: 0 }, 0, 1);
  const ctx: ChartContext = {
    spec,
    theme,
    bound,
    allSeries: bound.series,
    plot: { x: 0, y: 0, width: W, height: H },
    scales: { x: placeholder, y: placeholder },
    categoryDirection,
    compact: spark,
    ids,
    paints,
    diagnostics,
    seriesColor,
    seriesStyle: (s, p) =>
      mergeStyles(distinctOn(spec) ? distinctStyle(s.type, s.index, seriesColor(s), theme.colors.background) : undefined, spec.style?.series, s.spec?.style, p ? pointOverride(s, p) : undefined),
    formatValue: (s, v) => {
      const key = s.yAxis;
      let f = valueFormatters.get(key);
      if (!f) {
        const as = axisSpecs[key];
        const base = createFormatter(as.numberFormat ?? VALUE_FALLBACK_FORMAT);
        f = base;
        valueFormatters.set(key, f);
      }
      return f(v);
    },
    datum: (s, p, extra) => ({
      ...datumOf(s, p, bound, extra),
      display: { x: xLabel(s, p.index), series: s.label, value: p.raw === null ? '' : ctx.formatValue(s, p.raw) },
    }),
    pointLabel: (s, p) => `${s.label}, ${xLabel(s, p.index)}: ${p.raw === null ? 'no value' : ctx.formatValue(s, p.raw)}`,
    position: (s, x, v) => {
      const xs = s.xAxis === 'x2' && ctx.scales.x2 ? ctx.scales.x2 : ctx.scales.x;
      const vs = s.yAxis === 'y2' && ctx.scales.y2 ? ctx.scales.y2 : ctx.scales.y;
      const a = xs.map(x);
      const b = vs.map(v);
      return categoryDirection === 'horizontal' ? [a, b] : [b, a];
    },
    valueScale: (s) => (s.yAxis === 'y2' && ctx.scales.y2 ? ctx.scales.y2 : ctx.scales.y),
    xScale: (s) => (s.xAxis === 'x2' && ctx.scales.x2 ? ctx.scales.x2 : ctx.scales.x),
    addLabel: (r) => labelRequests.push(r),
    addOverlay: (n) => overlayNodes.push(n),
    font: (role) =>
      resolveFont(spec.style?.font, {
        family,
        size: role === 'tick' ? theme.fonts.tick : role === 'legend' ? theme.fonts.legend : role === 'annotation' ? theme.fonts.annotation : theme.fonts.label,
        weight: theme.fonts.weight,
        color: theme.colors.text,
      }).font,
  };
  function xLabel(s: BoundSeries, index: number): string {
    if (bound.xKind !== 'linear') return bound.categories[index]?.label ?? String(index);
    const p = s.points[index];
    return p ? ctx.xScale(s).format(p.x) : String(index);
  }

  // 4. Layout: chart area, title, legend, data table, axes.
  const chartStyle = spec.style?.chartArea;
  const pad = insets(chartStyle?.padding, spark ? 2 : (theme.spacing[4] ?? 16));
  const chartBox: Box = { x: 0, y: 0, width: W, height: H };
  let inner: Box = { x: pad.left, y: pad.top, width: Math.max(1, W - pad.left - pad.right), height: Math.max(1, H - pad.top - pad.bottom) };
  const fixedMarks: SceneNode[] = [];
  const gap = theme.spacing[3] ?? 12;
  let flowTitles = 0;
  for (const [which, tSpec] of [['title', titleSpec(spec.title)], ['subtitle', titleSpec(spec.subtitle)]] as const) {
    const text = titleText(tSpec);
    if (!text || spark || !tSpec) continue;
    if (needsStyledTitle(tSpec, spec.style?.font)) {
      // Rich text, manual layout, font effects or text options (EL-03, EL-05, FO-63…69).
      const r = styledTitleMarks({ which, spec: tSpec, text, ...(spec.style?.font ? { chartFont: spec.style.font } : {}), inner, chart: chartBox, theme, family, paints, ids, headingLevel: options.headingLevel ?? 3 });
      fixedMarks.push(...r.marks);
      if (!isManualPosition(tSpec.layout)) flowTitles++;
      if (r.used > 0) inner = { ...inner, y: inner.y + r.used, height: Math.max(1, inner.height - r.used) };
      continue;
    }
    flowTitles++;
    const { font, color } = resolveFont(tSpec.style?.font ?? spec.style?.font, {
      family,
      size: which === 'title' ? theme.fonts.title : theme.fonts.subtitle,
      weight: which === 'title' ? theme.fonts.titleWeight : theme.fonts.weight,
      color: which === 'title' ? theme.colors.text : theme.colors.textMuted,
    });
    // Boxed titles (fill or border, R-7.5.3): padding is reserved around the text and a rect drawn behind it.
    const tPad = titlePadding(tSpec.style);
    const block = measureBlock(text, font, Math.max(1, inner.width - tPad.left - tPad.right), 2);
    const align = tSpec.align ?? 'start';
    const boxW = block.width + tPad.left + tPad.right;
    const boxX = align === 'start' ? inner.x : align === 'end' ? inner.x + inner.width - boxW : inner.x + (inner.width - boxW) / 2;
    const x = align === 'start' ? boxX + tPad.left : align === 'end' ? boxX + boxW - tPad.right : boxX + tPad.left + block.width / 2;
    const bg = titleBoxMark(ids.id(which, 'box'), which, { x: boxX, y: inner.y, width: boxW, height: block.height + tPad.top + tPad.bottom }, tSpec.style, paints, theme.colors.border);
    if (bg) fixedMarks.push(bg);
    fixedMarks.push(
      textMark(ids.id(which), which, block.lines, x, inner.y + tPad.top + block.baseline, font, color, align === 'start' ? 'start' : align === 'end' ? 'end' : 'middle', {
        aria: which === 'title' ? { role: 'heading', level: options.headingLevel ?? 3, label: text } : { label: text },
      }),
    );
    if (!tSpec.overlay) {
      const used = block.height + tPad.top + tPad.bottom + (which === 'title' ? 4 : 0);
      inner = { ...inner, y: inner.y + used, height: Math.max(1, inner.height - used) };
    }
  }
  if (flowTitles) inner = { ...inner, y: inner.y + gap / 2, height: Math.max(1, inner.height - gap / 2) };

  // Legend.
  let legendItems: LegendItem[] = [];
  if (!spark && plugin) {
    const groups = new Map<ChartTypePlugin, BoundSeries[]>();
    for (const s of bound.series) {
      const p = pluginOf(s);
      groups.set(p, [...(groups.get(p) ?? []), s]);
    }
    for (const [p, ss] of groups) {
      legendItems.push(
        ...(p.legendItems
          ? p.legendItems(ctx, ss)
          : ss.map((s) => ({
              key: s.key,
              label: s.label,
              swatch: p.legendSwatch ? p.legendSwatch(ctx, s) : { kind: 'rect' as const, fill: legendFill(s) },
              seriesKey: s.key,
              ...(s.hidden ? { inactive: true } : {}),
            }))),
      );
    }
    legendItems.push(...trendLegendItems(ctx, visible));
    const stackedVertical = visible.some((s) => s.stacked) && ['left', 'right'].includes(spec.legend?.position ?? 'bottom');
    legendItems = arrangeLegendItems(legendItems, spec.legend, stackedVertical);
  }
  const showLegend = spec.legend?.visible ?? legendItems.length >= 2;
  const legend = showLegend && !spark ? layoutLegend(legendItems, spec.legend, inner, theme, family, { paints, chart: chartBox }) : undefined;
  let area: Box = inner;
  if (legend) {
    const r = legend.reserve;
    area = { x: inner.x + r.left, y: inner.y + r.top, width: Math.max(1, inner.width - r.left - r.right), height: Math.max(1, inner.height - r.top - r.bottom) };
  }

  // Data table.
  let dataTable: DataTableLayout | undefined;
  if (spec.dataTable?.visible && cartesian && bound.xKind !== 'linear' && categoryDirection === 'horizontal' && !spark) {
    dataTable = measureDataTable(spec.dataTable, bound.series, theme);
  }

  // Axes.
  const baseSide = (a: AxisId): Side =>
    categoryDirection === 'horizontal'
      ? ({ x: 'bottom', y: 'left', x2: 'top', y2: 'right' } as const)[a]
      : ({ x: 'left', y: 'bottom', x2: 'right', y2: 'top' } as const)[a];
  const opposite: Record<Side, Side> = { top: 'bottom', bottom: 'top', left: 'right', right: 'left' };
  // A category axis crossed at a category (Excel "at category number n" / "at maximum category") moves the value axis.
  const categoryCrossing = (a: AxisId): AxisSpec['crossesAt'] | undefined => {
    if (a !== 'y' || bound.xKind !== 'category') return undefined;
    const c = axisSpecs.x.crossesAt;
    return c === 'max' || typeof c === 'number' ? c : undefined;
  };
  // Label position High/Low (EL-39): `high` puts the labels (with the title) at the far side of the plot, `low` at
  // the near side; a value axis crossed at the maximum category sits on the far side unless its labels are `low`.
  const sideOf = (a: AxisId): Side => {
    const s = baseSide(a);
    const lp = axisSpecs[a].labels?.position;
    if (lp === 'high') return opposite[s];
    if (lp === 'low') return s;
    return categoryCrossing(a) === 'max' ? opposite[s] : s;
  };
  const extraAxes = plugin?.extraAxes?.(spec) ?? [];
  const hasX2 = visible.some((s) => s.xAxis === 'x2') || extraAxes.includes('x2');
  const hasY2 = visible.some((s) => s.yAxis === 'y2') || extraAxes.includes('y2');
  const axesOn: AxisId[] = cartesian ? (['x', 'y', ...(hasX2 ? ['x2'] : []), ...(hasY2 ? ['y2'] : [])] as AxisId[]) : [];

  // Value extents.
  const ext: Partial<Record<AxisId, [number, number]>> = {};
  const byPlugin = new Map<ChartTypePlugin, BoundSeries[]>();
  for (const s of visible) byPlugin.set(pluginOf(s), [...(byPlugin.get(pluginOf(s)) ?? []), s]);
  // Plugins that bind without measures (tables) still draw when no series exist.
  if (plugin?.measuresOptional && !byPlugin.has(plugin)) byPlugin.set(plugin, []);
  for (const [p, ss] of byPlugin) {
    const e = p.extent ? p.extent({ spec, bound }, ss) : defaultExtent(ss);
    for (const a of ['x', 'y', 'x2', 'y2'] as const) ext[a] = union(ext[a], e[a]);
  }
  for (const s of visible) {
    const ee = errorExtent(s);
    if (ee) ext[s.yAxis] = union(ext[s.yAxis], ee);
    const te = trendExtent(s, bound.xKind);
    if (te) ext[s.xAxis] = union(ext[s.xAxis], te);
  }
  for (const a of ['y', 'y2'] as const) {
    const refs = referenceExtent(spec.referenceLines ?? [], spec.referenceBands ?? [], a, bound);
    if (refs.length && ext[a]) ext[a] = union(ext[a], [Math.min(...refs), Math.max(...refs)]);
  }
  const percentAxis = (a: 'y' | 'y2'): boolean => {
    const ss = visible.filter((s) => s.yAxis === a);
    return ss.length > 0 && ss.every((s) => s.percent);
  };
  const usesBands = visible.some((s) => pluginOf(s).id === 'column' || pluginOf(s).id === 'bar' || pluginOf(s).bands === true) || (spec.type === 'shadedGap' && !!spec.options?.shadedGap?.gapBars);

  const catLabels = categoryAxisLabels(bound);
  const buildScales = (plot: Box): ChartContext['scales'] => {
    const horizontalCat = categoryDirection === 'horizontal';
    const build = (a: AxisId): AxisScale => {
      const isX = a === 'x' || a === 'x2';
      const orientation = isX === horizontalCat ? 'horizontal' : 'vertical';
      const start = orientation === 'horizontal' ? plot.x : plot.y + plot.height;
      const end = orientation === 'horizontal' ? plot.x + plot.width : plot.y;
      let aSpec = axisSpecs[a];
      const custom = plugin?.buildScale?.(a, { axis: a, spec: aSpec, orientation, start, end }, { spec, bound, ...(ext[a] ? { extent: ext[a] } : {}) });
      if (custom) return custom;
      const vp = isX ? options.viewport?.x : options.viewport?.y;
      if (isX) {
        if (bound.xKind === 'category') {
          if (vp && a === 'x') {
            const n = bound.categories.length;
            const [v0, v1] = [Math.max(0, vp[0]), Math.min(n - 1, vp[1])];
            const span = Math.max(1, v1 - v0 + 1);
            const len = end - start;
            const s0 = start - (v0 / span) * len;
            const sc = buildCategoryScale({ axis: a, spec: aSpec, orientation, start: s0, end: s0 + (n / span) * len }, bound.categories.map((c) => c.key), { labels: catLabels });
            // Only the categories inside the plot get ticks/labels (the rest are scrolled out of view).
            const lo = Math.min(start, end) - 0.5;
            const hi = Math.max(start, end) + 0.5;
            const inside = (p: number): boolean => p >= lo && p <= hi;
            return { ...sc, ticks: sc.ticks.filter((t) => inside(t.pos)), majorPositions: sc.majorPositions.filter(inside) };
          }
          return buildCategoryScale({ axis: a, spec: aSpec, orientation, start, end }, bound.categories.map((c) => c.key), {
            labels: catLabels,
          });
        }
        if (vp) aSpec = { ...aSpec, min: vp[0], max: vp[1] };
        const e = ext[a] ?? (bound.categories.length ? [bound.categories[0]?.value ?? 0, bound.categories[bound.categories.length - 1]?.value ?? 1] : [0, 1]);
        if (bound.xKind === 'date') {
          const values = bound.categories.map((c) => c.value);
          const unit = aSpec.baseUnit ?? inferBaseUnit(values.length ? values : e);
          return buildDateScale({ axis: a, spec: aSpec, orientation, start, end }, e[0], e[1], unit, { padHalfUnit: usesBands || aSpec.categoryPosition === 'between' });
        }
        return aSpec.type === 'log'
          ? buildLogScale({ axis: a, spec: aSpec, orientation, start, end }, e[0], e[1])
          : buildLinearScale({ axis: a, spec: aSpec, orientation, start, end }, e[0], e[1]);
      }
      if (vp && a === 'y') aSpec = { ...aSpec, min: vp[0], max: vp[1] };
      const e = ext[a] ?? ext.y ?? [0, 1];
      const pct = percentAxis(a as 'y' | 'y2');
      if (pct) aSpec = { min: e[0] < 0 ? -1 : 0, max: e[1] > 0 ? 1 : 0, numberFormat: '0%', ...aSpec };
      return aSpec.type === 'log'
        ? buildLogScale({ axis: a, spec: aSpec, orientation, start, end }, e[0], e[1])
        : buildLinearScale({ axis: a, spec: aSpec, orientation, start, end }, e[0], e[1], pct);
    };
    return {
      x: build('x'),
      y: build('y'),
      ...(hasX2 ? { x2: build('x2') } : {}),
      ...(hasY2 ? { y2: build('y2') } : {}),
    };
  };

  // Multi-level category labels (EL-28): one extra label row with group dividers under the x axis.
  const multiLevel = cartesian && !spark && categoryDirection === 'horizontal' && axisSpecs.x.visible !== false && bound.categories.some((c) => c.group !== undefined);
  const groupFont = resolveFont(spec.style?.font, { family, size: theme.fonts.tick, weight: 600, color: theme.colors.textMuted });
  const groupRowHeight = multiLevel ? groupFont.font.size * 1.25 + 8 : 0;
  let plot: Box = { ...area };
  if (dataTable) plot = { ...plot, height: Math.max(1, plot.height - dataTable.height - 4) };
  let scales = buildScales(plot);
  const measures = new Map<AxisId, AxisMeasure>();
  const axisText = { paints, chart: chartBox };
  if (cartesian && !spark) {
    const base = { ...plot };
    for (let iter = 0; iter < 3; iter++) {
      measures.clear();
      const reserve = { top: 0, right: 0, bottom: 0, left: 0 };
      for (const a of axesOn) {
        const aSpec = axisSpecs[a];
        if (aSpec.visible === false) continue;
        const sc = scales[a];
        if (!sc) continue;
        const m = measureAxis(sc, aSpec, sideOf(a), theme, family, a === 'x' && dataTable !== undefined, axisText);
        measures.set(a, m);
        reserve[m.side] += m.size;
        // Rotated/wide labels may overhang the plot ends.
        if (m.side === 'bottom' || m.side === 'top') {
          const first = sc.ticks[0];
          const last = sc.ticks[sc.ticks.length - 1];
          if (first) reserve.left = Math.max(reserve.left, m.labels.overhangStart - (first.pos - plot.x));
          if (last) reserve.right = Math.max(reserve.right, m.labels.overhangEnd - (plot.x + plot.width - last.pos));
        } else if (m.showLabels) {
          reserve.top = Math.max(reserve.top, verticalMetrics(m.labelFont).capHeight / 2 + 2);
          reserve.bottom = Math.max(reserve.bottom, verticalMetrics(m.labelFont).capHeight / 2 + 2);
        }
      }
      if (dataTable) reserve.left = Math.max(reserve.left, dataTable.headerWidth);
      if (multiLevel) reserve.bottom += groupRowHeight;
      const next: Box = {
        x: base.x + reserve.left,
        y: base.y + reserve.top,
        width: Math.max(1, base.width - reserve.left - reserve.right),
        height: Math.max(1, base.height - reserve.top - reserve.bottom),
      };
      const stable = Math.abs(next.x - plot.x) < 0.5 && Math.abs(next.width - plot.width) < 0.5 && Math.abs(next.height - plot.height) < 0.5 && Math.abs(next.y - plot.y) < 0.5;
      plot = next;
      scales = buildScales(plot);
      if (stable) break;
    }
  }
  // Manual inner plot-area layout (EL-106): the plot rectangle is fixed (fractions of the chart area); axes, tick
  // labels and titles are drawn around it, and tick labels are laid out again for its size.
  const pl = spec.style?.plotAreaLayout;
  if (pl && !spark && (pl.x !== undefined || pl.y !== undefined || pl.w !== undefined || pl.h !== undefined)) {
    plot = {
      x: pl.x !== undefined ? pl.x * W : plot.x,
      y: pl.y !== undefined ? pl.y * H : plot.y,
      width: Math.max(1, pl.w !== undefined ? pl.w * W : plot.width),
      height: Math.max(1, pl.h !== undefined ? pl.h * H : plot.height),
    };
    scales = buildScales(plot);
    for (const [a, m] of measures) {
      const sc = scales[a];
      if (sc) measures.set(a, measureAxis(sc, axisSpecs[a], m.side, theme, family, a === 'x' && dataTable !== undefined, axisText));
    }
  }
  ctx.plot = plot;
  ctx.scales = scales;

  // 5. Marks.
  const root: SceneNode[] = [];
  const chartFill = paints.paint(chartStyle?.fill ?? theme.colors.background);
  const chartStroke = paints.stroke(chartStyle?.stroke, { color: theme.colors.border, width: 0 });
  const chartShadow = paints.effect(chartStyle);
  root.push({
    kind: 'rect',
    id: ids.id('chart-area'),
    role: 'chart-area',
    x: 0,
    y: 0,
    width: W,
    height: H,
    ...(chartStyle?.cornerRadius ? { rx: chartStyle.cornerRadius } : {}),
    ...(chartFill !== undefined ? { fill: chartFill } : {}),
    ...(chartStroke ? { stroke: chartStroke } : {}),
    ...(chartShadow ? { shadow: chartShadow } : {}),
    aria: { hidden: true },
  });
  root.push(...fixedMarks);
  const plotStyle = spec.style?.plotArea;
  const plotFill = paints.paint(plotStyle?.fill);
  const plotStroke = paints.stroke(plotStyle?.stroke, { color: theme.colors.border, width: 0 });
  if (plotFill !== undefined || plotStroke) {
    root.push({
      kind: 'rect',
      id: ids.id('plot-area'),
      role: 'plot-area',
      x: round(plot.x),
      y: round(plot.y),
      width: round(plot.width),
      height: round(plot.height),
      ...(plotStyle?.cornerRadius ? { rx: plotStyle.cornerRadius } : {}),
      ...(plotFill !== undefined ? { fill: plotFill } : {}),
      ...(plotStroke ? { stroke: plotStroke } : {}),
      aria: { hidden: true },
    });
  }
  if (cartesian && !spark) {
    const grid: SceneNode[] = [];
    for (const a of axesOn) {
      const sc = scales[a];
      if (!sc) continue;
      grid.push(...gridlineMarks(sc, axisSpecs[a], plot, a === 'y', theme, paints, ids));
    }
    if (grid.length) root.push({ kind: 'group', id: ids.id('gridlines'), role: 'gridline', children: grid, aria: { hidden: true } });
  }
  if (cartesian) {
    const below = referenceMarks(ctx, 'below');
    if (below.length) root.push({ kind: 'group', id: ids.id('references', 'below'), role: 'reference-band', children: below });
  }

  // Series marks by plugin z-order.
  const clipId = paints.clip('plot', round(plot.x - 6), round(plot.y - 6), round(plot.width + 12), round(plot.height + 12));
  const pluginGroups = [...byPlugin.entries()].sort((a, b) => (a[0].zOrder ?? 50) - (b[0].zOrder ?? 50));
  const seriesNodes: SceneNode[] = [];
  for (const [p, ss] of pluginGroups) {
    const nodes = p.buildMarks(ctx, ss);
    if (nodes.length) seriesNodes.push({ kind: 'group', id: ids.id('plugin', p.id), role: 'series', children: nodes });
  }
  if (cartesian) {
    const lineSeries = visible.filter((s) => s.type === 'line');
    seriesNodes.push(...upDownAndHighLow(ctx, lineSeries));
    seriesNodes.push(...dropLines(ctx, visible.filter((s) => s.type === 'line' || s.type === 'area')));
    seriesNodes.push(...trendlineMarks(ctx, visible));
    seriesNodes.push(...errorBarMarks(ctx, visible));
  }
  if (seriesNodes.length) {
    root.push({ kind: 'group', id: ids.id('series'), role: 'series', ...(cartesian ? { clipPath: clipId } : {}), children: seriesNodes, aria: { label: 'Data' } });
  }

  if (cartesian && !spark) {
    for (const a of axesOn) {
      const m = measures.get(a);
      const sc = scales[a];
      if (!m || !sc) continue;
      const other = a === 'x' ? scales.y : a === 'y' ? scales.x : a === 'x2' ? (scales.y2 ?? scales.y) : scales.x;
      const sideEdge = m.side === 'bottom' ? plot.y + plot.height : m.side === 'top' ? plot.y : m.side === 'left' ? plot.x : plot.x + plot.width;
      // Category axis line sits at the value-axis crossing (Excel); value axes at the plot edge, or at the category
      // they cross at (EL-22).
      const crossing = categoryCrossing(a);
      const linePos =
        (a === 'x' || a === 'x2') && (a === 'x' ? other.kind === 'linear' || other.kind === 'log' : false)
          ? other.baseline
          : crossing !== undefined && crossing !== 'max'
            ? other.baseline
            : sideEdge;
      // Ticks and labels follow a moved line when the labels are "next to axis" (explicitly, or by default for a
      // value axis moved by a category crossing).
      const lp = axisSpecs[a].labels?.position;
      const followLine = linePos !== sideEdge && (lp === 'nextTo' || (lp === undefined && crossing !== undefined));
      root.push(
        axisMarks({
          scale: sc,
          spec: axisSpecs[a],
          measure: m,
          plot,
          linePosition: linePos,
          ...(followLine ? { followLine: true } : {}),
          defaultLine: a === 'x' || a === 'x2' || crossing !== undefined,
          theme,
          paints,
          ids,
        }),
      );
    }
  }
  if (multiLevel) root.push(groupLabelMarks());
  function groupLabelMarks(): SceneNode {
    const sc = scales.x;
    const m = measures.get('x');
    const top = plot.y + plot.height + (m?.size ?? 0);
    const children: SceneNode[] = [];
    const vm = verticalMetrics(groupFont.font);
    let start = 0;
    const cats = bound.categories;
    const edge = (i: number): number => sc.range[0] + ((sc.range[1] - sc.range[0]) * i) / Math.max(1, cats.length);
    const stroke = { paint: theme.colors.axis, width: theme.marks.axisWidth };
    for (let i = 1; i <= cats.length; i++) {
      if (i < cats.length && cats[i]?.group === cats[start]?.group) continue;
      const a = edge(start);
      const b = edge(i);
      children.push(textMark(ids.id('axis', 'x', 'group', start), 'axis-label', cats[start]?.group ?? '', (a + b) / 2, top + 4 + vm.ascent, groupFont.font, groupFont.color, 'middle'));
      if (i < cats.length) children.push({ kind: 'line', id: ids.id('axis', 'x', 'divider', i), role: 'axis-tick', x1: round(b), y1: round(plot.y + plot.height), x2: round(b), y2: round(top + groupRowHeight), stroke });
      start = i;
    }
    return { kind: 'group', id: ids.id('axis', 'x', 'groups'), role: 'axis', children, aria: { hidden: true } };
  }
  if (cartesian) {
    const above = referenceMarks(ctx, 'above');
    if (above.length) root.push({ kind: 'group', id: ids.id('references', 'above'), role: 'reference-line', children: above });
    const notes = annotationMarks(ctx);
    if (notes.length) root.push({ kind: 'group', id: ids.id('annotations'), role: 'annotation', children: notes });
  }
  if (overlayNodes.length) root.push({ kind: 'group', id: ids.id('overlay'), role: 'data-label', children: overlayNodes });
  const labelBounds: Box = { x: inner.x, y: inner.y, width: inner.width, height: inner.height };
  const labels = dataLabelMarks(ctx, labelRequests, cartesian ? { x: plot.x - 4, y: Math.max(inner.y, plot.y - 16), width: plot.width + 8, height: plot.height + 20 } : labelBounds, chartBox);
  if (labels.length) root.push({ kind: 'group', id: ids.id('data-labels'), role: 'data-label', children: labels });

  if (dataTable && spec.dataTable) {
    root.push(
      dataTableMarks(dataTable, spec.dataTable, bound, scales.x, plot, plot.y + plot.height + 4, seriesColor, (s) => (v) => ctx.formatValue(s, v), theme, paints, ids),
    );
  }
  if (legend) {
    const box = legend.inside ? placeInsideLegend(legend, plot, chartBox, spec.legend) : legend.box;
    root.push(legendMarks(legend, box, spec.legend, theme, paints, ids));
  }

  // 6. Description and metadata.
  const title = titleText(titleSpec(spec.title)) ?? spec.accessibility?.title ?? spec.name ?? '';
  const description = describeChart({
    title: spec.accessibility?.title ?? title,
    typeLabel: plugin?.label ?? spec.type,
    bound,
    formatX: (s, i) => xLabel(s, i),
    formatValue: (s, v) => ctx.formatValue(s, v),
    ...(spec.accessibility?.description ? { override: spec.accessibility.description } : {}),
  });
  const rootGroup: GroupMark = {
    kind: 'group',
    id: ids.id('root'),
    role: 'root',
    // Per-mark fills, perspective shadows and compound lines (no-op for charts that use none of them).
    children: paints.finish(root),
    aria: { role: 'img', label: description.title || description.summary },
  };
  const markCount = countMarks(rootGroup.children);
  const pref = options.renderer ?? spec.renderer ?? 'auto';
  const renderer = pref === 'auto' ? (markCount > (options.canvasThreshold ?? 5000) ? 'canvas' : 'svg') : pref;
  const scene: Scene = {
    width: W,
    height: H,
    // A picture / rectangular / path chart-area fill is drawn by the chart-area rect only (it needs the mark's box).
    ...(chartFill !== undefined && !paints.isDeferred(chartFill) ? { background: chartFill } : {}),
    defs: paints.defs,
    root: rootGroup,
    meta: {
      specId: spec.id,
      chartType: spec.type,
      title,
      markCount,
      renderer,
      plotArea: { x: round(plot.x), y: round(plot.y), width: round(plot.width), height: round(plot.height) },
      scales: cartesian
        ? (Object.entries(scales) as [AxisId, AxisScale][]).map(([a, sc]) => sc.info(a === 'x' || a === 'x2' ? bound.xField : undefined))
        : [],
      fonts: [family],
      description,
      diagnostics,
    },
  };
  return { scene, diagnostics, resolution, bound };
}

/**
 * Category axis labels: ISO week keys are shortened to `W14` with the ISO year on the first label and at year
 * changes (like date axes); other categories use their labels.
 */
export function categoryAxisLabels(bound: BoundData): string[] {
  const cats = bound.categories;
  if (!cats.length || !cats.every((c) => typeof c.raw === 'string' && isIsoWeekKey(c.raw))) return cats.map((c) => c.label);
  let prevYear = '';
  return cats.map((c) => {
    const [year, week] = (c.raw as string).toUpperCase().split('-W');
    const label = `W${(week ?? '').padStart(2, '0')}`;
    const out = year !== prevYear ? `${label} ${year ?? ''}` : label;
    prevYear = year ?? '';
    return out;
  });
}

/** Builds the datum of a point. */
export function datumOf(s: BoundSeries, p: BoundPoint, bound: BoundData, extra?: Record<string, CellValue>): DatumRef {
  const values: Record<string, CellValue> = {
    [bound.xField ?? 'x']: p.xRaw,
    series: s.label,
    [s.measure]: p.raw,
    ...p.extra,
    ...extra,
  };
  if (bound.seriesField && s.seriesValue !== undefined) values[bound.seriesField] = s.seriesValue;
  const refs = bound.table.sourceRefs;
  const sourceRef = !refs ? undefined : p.rows ? mergeSourceRefs(p.rows.map((r) => refs[r])) : p.rowIndex !== null ? (refs[p.rowIndex] ?? undefined) : undefined;
  return {
    seriesKey: s.key,
    index: p.index,
    values,
    ...(sourceRef ? { sourceRef } : {}),
    ...(p.rowIndex !== null ? { rowIndex: p.rowIndex } : {}),
  };
}

/**
 * The engine's own title tokens (EL-03): `{measure}` = the labels of the plotted measures ("Planned hours and
 * Actual hours"), `{weekRange}` = the first and last ISO week of the x axis ("W14–W20 2026").
 */
export function builtinTokens(spec: ChartSpec, bound: BoundData): Record<string, string> {
  const out: Record<string, string> = {};
  const ys = spec.encodings.y === undefined ? [] : Array.isArray(spec.encodings.y) ? spec.encodings.y : [spec.encodings.y];
  const labels = ys.map((y) => bound.table.field(y)?.label ?? y);
  if (labels.length) out['measure'] = labels.length <= 2 ? labels.join(' and ') : `${labels.slice(0, -1).join(', ')} and ${labels[labels.length - 1] ?? ''}`;
  const cats = bound.categories;
  const first = cats[0];
  const last = cats[cats.length - 1];
  if (first && last) {
    const key = (c: BoundCategory): string => (bound.xKind === 'date' ? isoWeekKey(c.value) : String(c.raw));
    const range = weekRangeLabel(key(first), key(last));
    if (range) out['weekRange'] = range;
  }
  return out;
}

/**
 * Source format of an axis for "Linked to source" (EL-40): the `format` hint of the x field (`x`, `x2`) or of the
 * first visible measure plotted on the value axis (`y`, `y2`).
 */
export function linkedSourceFormat(axis: AxisId, bound: BoundData, visible: readonly BoundSeries[]): string | undefined {
  if (axis === 'x' || axis === 'x2') return bound.xField ? bound.table.field(bound.xField)?.format : undefined;
  const s = visible.find((v) => v.yAxis === axis);
  return s ? bound.table.field(s.measure)?.format : undefined;
}
