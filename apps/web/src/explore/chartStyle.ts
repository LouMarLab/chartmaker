/**
 * Named chart styles (CU-35): the inspector formatting of a chart without its data bindings, saved as a `style`
 * definition and applied to another chart.
 *
 * What a style keeps: the chart style (palette, chart / plot area, font), title and subtitle formatting (not their
 * text), axis formatting (not axis titles' text or fixed bounds), legend, data labels, data table, lines, empty-cell
 * mode, family options (minus the data source and table columns / sort), and the series formatting **in order**
 * (first series, second series …) without the field each was bound to. What it never keeps: fields and encodings,
 * transforms, filters, sorts, per-point overrides (they name categories), annotations and reference lines (they name
 * values), tooltip fields, accessibility text. So a style holds configuration only, never data.
 */
import type { ChartSpec, ChartStyleSpec, StyleDefinitionBody } from '@chartmaker/contracts';
import { deepMerge, overridesFor, toChartSpec } from './chartSpec';
import type { BuilderSpec } from './model';

type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj => typeof v === 'object' && v !== null && !Array.isArray(v);

/** Top-level spec keys a style may carry. */
const FORMAT_KEYS = ['title', 'subtitle', 'axes', 'legend', 'dataLabels', 'dataTable', 'lines', 'emptyCells', 'options', 'series'] as const;

/** Removes the named keys from an object (shallow). */
function without(o: Obj, keys: readonly string[]): Obj {
  const out = { ...o };
  for (const k of keys) delete out[k];
  return out;
}

/** A title (string or TitleSpec) without its text; null when nothing is left. */
function titleFormat(t: unknown): Obj | null {
  if (!isObj(t)) return null;
  const rest = without(t, ['text']);
  return Object.keys(rest).length ? rest : null;
}

/** Axis formatting without the axis title's text and fixed bounds (which depend on the data). */
function axisFormat(a: unknown): Obj | null {
  if (!isObj(a)) return null;
  const out = without(a, ['min', 'max', 'categories']);
  if ('title' in out) {
    const t = titleFormat(out.title);
    if (t) out.title = t;
    else delete out.title;
  }
  return Object.keys(out).length ? out : null;
}

/** Series formatting without the field binding (key), axis / type assignment and per-point overrides. */
function seriesFormat(s: unknown): Obj | null {
  if (!isObj(s)) return null;
  const out = without(s, ['key', 'points', 'yAxis', 'type', 'label']);
  return Object.keys(out).length ? out : null;
}

/** The formatting of a chart spec patch with every data binding removed (see the module comment). */
export function formattingOf(patch: Obj | undefined): Obj {
  if (!patch) return {};
  const out: Obj = {};
  for (const k of FORMAT_KEYS) {
    const v = patch[k];
    if (v === undefined) continue;
    if (k === 'title' || k === 'subtitle') {
      const t = titleFormat(v);
      if (t) out[k] = t;
    } else if (k === 'axes' && isObj(v)) {
      const axes: Obj = {};
      for (const [ax, a] of Object.entries(v)) {
        const f = axisFormat(a);
        if (f) axes[ax] = f;
      }
      if (Object.keys(axes).length) out.axes = axes;
    } else if (k === 'series' && Array.isArray(v)) {
      const list = v.map(seriesFormat);
      if (list.some(Boolean)) out.series = list.map((x) => x ?? {});
    } else if (k === 'options' && isObj(v)) {
      const o = without(v, ['dataSource', 'pivot']);
      if (isObj(o.table)) {
        const t = without(o.table, ['columns', 'sort', 'subtotalsBy', 'scrollRow']);
        if (Object.keys(t).length) o.table = t;
        else delete o.table;
      }
      if (Object.keys(o).length) out.options = o;
    } else out[k] = structuredClone(v);
  }
  return out;
}

/** The body of a `style` definition for a builder chart: its chart style plus its formatting, no data bindings. */
export function styleBodyOf(b: BuilderSpec): StyleDefinitionBody {
  const formatting = formattingOf(b.overrides);
  return { style: structuredClone(b.style), ...(Object.keys(formatting).length ? { formatting } : {}) };
}

/** The series keys of a chart spec, in drawing order (its series entries, else its Y encodings). */
function seriesKeys(spec: ChartSpec): string[] {
  const ys = spec.encodings.y === undefined ? [] : Array.isArray(spec.encodings.y) ? spec.encodings.y : [spec.encodings.y];
  return [...new Set([...ys, ...(spec.series ?? []).map((s) => s.key)])];
}

/** Titles given as plain text become `{ text }`, so a style's title formatting merges onto them and keeps the text. */
function asTitleObjects(spec: ChartSpec): ChartSpec {
  const t = (v: unknown): unknown => (typeof v === 'string' ? { text: v } : v);
  const out = { ...spec } as ChartSpec & Obj;
  if (typeof spec.title === 'string') out.title = t(spec.title) as ChartSpec['title'];
  if (typeof spec.subtitle === 'string') out.subtitle = t(spec.subtitle) as ChartSpec['subtitle'];
  if (spec.axes) {
    const axes: Obj = {};
    for (const [k, a] of Object.entries(spec.axes)) axes[k] = isObj(a) && typeof a.title === 'string' ? { ...a, title: t(a.title) } : a;
    out.axes = axes as ChartSpec['axes'];
  }
  return out;
}

/**
 * Applies a saved style to a builder chart: the chart style replaces the chart's, the formatting is laid over the
 * chart's own (its titles' text, fields and data stay), and the style's series formats go to the chart's series in
 * order. Returns the new builder spec (the caller records it as one undoable step).
 */
export function applyChartStyle(b: BuilderSpec, body: StyleDefinitionBody): BuilderSpec {
  const withStyle: BuilderSpec = { ...b, style: structuredClone((body.style ?? {}) as ChartStyleSpec) };
  const current = asTitleObjects(toChartSpec(withStyle));
  const f = (body.formatting ?? {}) as Obj;
  const { series: seriesFmt, ...rest } = f;
  let next = deepMerge(current, rest);
  if (Array.isArray(seriesFmt) && seriesFmt.length) {
    const keys = seriesKeys(current);
    const existing = new Map((current.series ?? []).map((s) => [s.key, s]));
    const merged = keys.map((key, i) => {
      const base = existing.get(key) ?? { key };
      const fmt = seriesFmt[i];
      return isObj(fmt) ? { ...deepMerge(base, fmt), key } : base;
    });
    next = { ...next, series: merged };
  }
  const out: BuilderSpec = { ...withStyle };
  const overrides = overridesFor(withStyle, next);
  if (overrides) out.overrides = overrides;
  else delete out.overrides;
  return out;
}
