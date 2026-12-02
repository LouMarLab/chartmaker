/**
 * Immutable path updates on a `ChartSpec` and the base path of every element selection.
 *
 * @packageDocumentation
 */
import type { ChartSpec } from '@chartmaker/contracts';
import type { ElementSelection } from './selection.js';

/** A path into the spec: object keys and array indices. */
export type Path = readonly (string | number)[];

type Json = unknown;

function isObject(v: Json): v is Record<string, Json> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

/** Reads the value at `path` (undefined when absent). */
export function getIn(root: Json, path: Path): Json {
  let cur: Json = root;
  for (const k of path) {
    if (Array.isArray(cur) && typeof k === 'number') cur = cur[k];
    else if (isObject(cur) && typeof k === 'string') cur = cur[k];
    else return undefined;
  }
  return cur;
}

/**
 * Returns a copy of `root` with `value` at `path` (structural sharing; intermediate objects/arrays are created).
 * `undefined` removes the key (and prunes objects left empty, except the root).
 */
export function setIn<T>(root: T, path: Path, value: Json): T {
  const rec = (node: Json, i: number): Json => {
    if (i === path.length) return value;
    const k = path[i] as string | number;
    if (typeof k === 'number') {
      const arr = Array.isArray(node) ? [...node] : [];
      const next = rec(arr[k], i + 1);
      if (next === undefined) arr.splice(k, 1);
      else arr[k] = next;
      return arr;
    }
    // Shorthand strings (titles: `"Hours"`) become objects when a nested property is set.
    const obj: Record<string, Json> = isObject(node) ? { ...node } : typeof node === 'string' && i + 1 <= path.length ? { text: node } : {};
    const next = rec(obj[k], i + 1);
    if (next === undefined) delete obj[k];
    else obj[k] = next;
    if (i > 0 && Object.keys(obj).length === 0) return undefined;
    return obj;
  };
  const out = rec(root, 0);
  return (out === undefined ? {} : out) as T;
}

/** Index of the series spec for `key` (‑1 if absent). */
export function seriesIndex(spec: ChartSpec, key: string): number {
  return (spec.series ?? []).findIndex((s) => s.key === key);
}

/**
 * Base path of a selection (note: indices are resolved before the returned spec is read), creating the entries it needs (a `series[]` item for the key, a `points[]` override
 * matched by x or index, an object form for titles). Returns the possibly-updated spec and the path.
 */
export function ensureElement(spec: ChartSpec, sel: ElementSelection): { spec: ChartSpec; base: Path } {
  let s = spec;
  const series = (): number => {
    const key = sel.seriesKey ?? '';
    let i = seriesIndex(s, key);
    if (i < 0) {
      i = s.series?.length ?? 0;
      s = setIn(s, ['series', i], { key });
    }
    return i;
  };
  const point = (si: number): number => {
    const pts = s.series?.[si]?.points ?? [];
    const m = sel.point ?? {};
    let j = pts.findIndex((p) => (m.x !== undefined ? String(p.match.x) === String(m.x) : p.match.index === m.index && p.match.x === undefined));
    if (j < 0) {
      j = pts.length;
      s = setIn(s, ['series', si, 'points', j], { match: m.x !== undefined ? { x: m.x } : { index: m.index ?? 0 } });
    }
    return j;
  };
  switch (sel.element) {
    case 'chart':
      return { spec: s, base: [] };
    case 'chartArea':
      return { spec: s, base: ['style', 'chartArea'] };
    case 'plotArea':
      return { spec: s, base: ['style', 'plotArea'] };
    case 'theme':
      return { spec: s, base: ['style'] };
    case 'title':
    case 'subtitle':
      if (typeof s[sel.element] === 'string') s = setIn(s, [sel.element], { text: s[sel.element] as string });
      return { spec: s, base: [sel.element] };
    case 'legend':
      return { spec: s, base: ['legend'] };
    case 'axis':
      return { spec: s, base: ['axes', sel.axis ?? 'x'] };
    case 'axisTitle': {
      const t = getIn(s, ['axes', sel.axis ?? 'x', 'title']);
      if (typeof t === 'string') s = setIn(s, ['axes', sel.axis ?? 'x', 'title'], { text: t });
      return { spec: s, base: ['axes', sel.axis ?? 'x', 'title'] };
    }
    case 'gridlines': {
      const p = ['axes', sel.axis ?? 'y', 'gridlines', sel.which ?? 'major'];
      const g = getIn(s, p);
      if (typeof g === 'boolean') s = setIn(s, p, { visible: g });
      return { spec: s, base: p };
    }
    case 'series': {
      const si = series();
      return { spec: s, base: ['series', si] };
    }
    case 'point': {
      const si = series();
      const pj = point(si);
      return { spec: s, base: ['series', si, 'points', pj] };
    }
    case 'dataLabels': {
      if (!sel.seriesKey) return { spec: s, base: ['dataLabels'] };
      const si = series();
      if (!sel.point) return { spec: s, base: ['series', si, 'dataLabels'] };
      const pj = point(si);
      return { spec: s, base: ['series', si, 'points', pj, 'dataLabel'] };
    }
    case 'dataTable':
      return { spec: s, base: ['dataTable'] };
    case 'trendline': {
      const si = series();
      const ti = sel.index ?? 0;
      if (!s.series?.[si]?.trendlines?.[ti]) s = setIn(s, ['series', si, 'trendlines', ti], { type: 'linear' });
      return { spec: s, base: ['series', si, 'trendlines', ti] };
    }
    case 'errorBars': {
      const si = series();
      const d = sel.direction ?? 'y';
      if (!s.series?.[si]?.errorBars?.[d]) s = setIn(s, ['series', si, 'errorBars', d], { type: 'fixed', value: 1 });
      return { spec: s, base: ['series', si, 'errorBars', d] };
    }
    case 'upDownBars':
    case 'highLowLines':
    case 'dropLines':
    case 'seriesLines':
      return { spec: s, base: ['lines', sel.element] };
    case 'referenceLine':
    case 'referenceBand': {
      const key = sel.element === 'referenceLine' ? 'referenceLines' : 'referenceBands';
      const list = (s[key] ?? []) as { id?: string }[];
      const i = sel.id !== undefined ? Math.max(0, list.findIndex((r) => r.id === sel.id)) : (sel.index ?? 0);
      return { spec: s, base: [key, i] };
    }
    case 'annotation': {
      const i = (s.annotations ?? []).findIndex((a) => a.id === sel.id);
      return { spec: s, base: ['annotations', Math.max(0, i)] };
    }
    case 'legendEntry':
      return { spec: s, base: ['legend', 'entryStyles', sel.seriesKey ?? ''] };
  }
}
