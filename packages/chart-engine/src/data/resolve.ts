/**
 * Field resolver: maps the semantic field names used by a spec to the fields of a concrete table, reports
 * anything missing and ranks remap suggestions by type compatibility and name similarity. `applyRemap` rewrites
 * a spec with the user's choices (for the remap dialog).
 *
 * @packageDocumentation
 */
import type { ChartSpec, DataField, FieldType, TransformSpec } from '@chartmaker/contracts';
import { findField, normaliseName } from './table.js';

/** A place in the spec that references a field. */
export interface FieldUse {
  ref: string;
  /** JSON-path-like location, e.g. `encodings.y[1]`. */
  path: string;
  /** Acceptable types (empty = any). */
  types: FieldType[];
}

/** A ranked remap suggestion. */
export interface FieldSuggestion {
  field: string;
  score: number;
  reason: string;
}

/** A reference that could not be resolved. */
export interface MissingField {
  ref: string;
  paths: string[];
  types: FieldType[];
  suggestions: FieldSuggestion[];
}

/** Resolution result. */
export interface FieldResolution {
  /** Reference → column name for every resolved reference. */
  mapping: Record<string, string>;
  missing: MissingField[];
  /** References that resolved to a field of an unexpected type. */
  typeMismatches: { ref: string; path: string; expected: FieldType[]; actual: FieldType }[];
  ok: boolean;
}

const NUM: FieldType[] = ['number'];
const ANY: FieldType[] = [];

function list(v: string | string[] | undefined): string[] {
  return v === undefined ? [] : Array.isArray(v) ? v : [v];
}

function transformInputs(t: TransformSpec, i: number): FieldUse[] {
  const p = `transforms[${i}]`;
  switch (t.type) {
    case 'filter':
      return [{ ref: t.field, path: `${p}.field`, types: ANY }];
    case 'sort':
      return list(t.by).map((ref, j) => ({ ref, path: `${p}.by[${j}]`, types: ANY }));
    case 'cumulative':
    case 'rolling':
      return [
        { ref: t.field, path: `${p}.field`, types: NUM },
        ...(t.groupBy ?? []).map((ref, j) => ({ ref, path: `${p}.groupBy[${j}]`, types: ANY })),
        ...(t.orderBy ? [{ ref: t.orderBy, path: `${p}.orderBy`, types: ANY }] : []),
      ];
    case 'shareOfTotal':
      return [
        { ref: t.field, path: `${p}.field`, types: NUM },
        ...(t.groupBy ?? []).map((ref, j) => ({ ref, path: `${p}.groupBy[${j}]`, types: ANY })),
      ];
    case 'ratio':
      return [
        { ref: t.numerator, path: `${p}.numerator`, types: NUM },
        { ref: t.denominator, path: `${p}.denominator`, types: NUM },
      ];
    case 'difference':
      return [
        { ref: t.a, path: `${p}.a`, types: NUM },
        { ref: t.b, path: `${p}.b`, types: NUM },
      ];
    case 'bin':
      return [{ ref: t.field, path: `${p}.field`, types: NUM }];
    case 'aggregate':
      return [
        ...t.groupBy.map((ref, j) => ({ ref, path: `${p}.groupBy[${j}]`, types: ANY })),
        ...t.measures.flatMap((m, j) => (m.field ? [{ ref: m.field, path: `${p}.measures[${j}].field`, types: ANY }] : [])),
      ];
    case 'stack':
      return [
        { ref: t.field, path: `${p}.field`, types: NUM },
        { ref: t.groupBy, path: `${p}.groupBy`, types: ANY },
        ...(t.stackBy ? [{ ref: t.stackBy, path: `${p}.stackBy`, types: ANY }] : []),
      ];
    default:
      return [
        { ref: t.x, path: `${p}.x`, types: ANY },
        { ref: t.y, path: `${p}.y`, types: NUM },
        ...(t.groupBy ? [{ ref: t.groupBy, path: `${p}.groupBy`, types: ANY }] : []),
      ];
  }
}

/** Output field names of a transform (fields it creates). */
export function transformOutputs(t: TransformSpec): string[] {
  switch (t.type) {
    case 'cumulative':
    case 'rolling':
    case 'shareOfTotal':
      return t.as ? [t.as] : [];
    case 'ratio':
    case 'difference':
      return [t.as];
    case 'bin':
      return t.as ?? [`${t.field}_start`, `${t.field}_end`];
    case 'aggregate':
      return t.measures.map((m) => m.as);
    case 'stack':
      return t.as ?? [`${t.field}_start`, `${t.field}_end`];
    default:
      return [];
  }
}

/** Lists every field reference in a spec (encodings, transforms, labels, error bars, tooltips …). */
export function collectFieldUses(spec: ChartSpec): FieldUse[] {
  const uses: FieldUse[] = [];
  const e = spec.encodings;
  const add = (ref: string | undefined, path: string, types: FieldType[]): void => {
    if (ref) uses.push({ ref, path, types });
  };
  add(e.x, 'encodings.x', ANY);
  list(e.y).forEach((r, i) => add(r, `encodings.y[${i}]`, NUM));
  list(e.y2).forEach((r, i) => add(r, `encodings.y2[${i}]`, NUM));
  add(e.series, 'encodings.series', ['string', 'number', 'boolean', 'date']);
  for (const k of ['size', 'open', 'high', 'low', 'close', 'volume'] as const) add(e[k], `encodings.${k}`, NUM);
  for (const k of ['color', 'facet', 'label', 'start', 'end'] as const) add(e[k], `encodings.${k}`, ANY);
  (e.tooltip ?? []).forEach((r, i) => add(r, `encodings.tooltip[${i}]`, ANY));
  add(spec.dataLabels?.field, 'dataLabels.field', ANY);
  spec.series?.forEach((s, i) => {
    add(s.dataLabels?.field, `series[${i}].dataLabels.field`, ANY);
    for (const axis of ['x', 'y'] as const) {
      add(s.errorBars?.[axis]?.plusField, `series[${i}].errorBars.${axis}.plusField`, NUM);
      add(s.errorBars?.[axis]?.minusField, `series[${i}].errorBars.${axis}.minusField`, NUM);
    }
  });
  (spec.interaction?.tooltip?.fields ?? []).forEach((r, i) => add(r, `interaction.tooltip.fields[${i}]`, ANY));
  (spec.interaction?.crossFilter?.fields ?? []).forEach((r, i) => add(r, `interaction.crossFilter.fields[${i}]`, ANY));
  spec.annotations?.forEach((a, i) => {
    if ('match' in a.target && a.target.match) {
      for (const k of Object.keys(a.target.match)) add(k, `annotations[${i}].target.match.${k}`, ANY);
    }
  });
  return uses;
}

/** Similarity 0..1 between two names (normalised edit distance blended with token overlap). */
export function nameSimilarity(a: string, b: string): number {
  const na = normaliseName(a);
  const nb = normaliseName(b);
  if (!na || !nb) return 0;
  if (na === nb) return 1;
  if (na.includes(nb) || nb.includes(na)) return 0.8;
  const d = levenshtein(na, nb);
  return Math.max(0, 1 - d / Math.max(na.length, nb.length));
}

function levenshtein(a: string, b: string): number {
  let prev = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    const cur = [i];
    for (let j = 1; j <= b.length; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      cur[j] = Math.min((prev[j] as number) + 1, (cur[j - 1] as number) + 1, (prev[j - 1] as number) + cost);
    }
    prev = cur;
  }
  return prev[b.length] as number;
}

/** Ranks the table's fields as replacements for `ref` (type match 0.5 + name similarity 0.5). */
export function suggestFields(ref: string, types: FieldType[], fields: readonly DataField[], limit = 5): FieldSuggestion[] {
  return fields
    .map((f) => {
      const typeOk = types.length === 0 || types.includes(f.type);
      const sim = Math.max(
        nameSimilarity(ref, f.name),
        f.semantic ? nameSimilarity(ref, f.semantic) : 0,
        f.label ? nameSimilarity(ref, f.label) : 0,
      );
      const score = (typeOk ? 0.5 : 0) + 0.5 * sim;
      const reason = `${typeOk ? 'type matches' : `type ${f.type} differs`}, name similarity ${Math.round(sim * 100)}%`;
      return { field: f.semantic ?? f.name, score: Math.round(score * 1000) / 1000, reason };
    })
    .filter((s) => s.score > 0.25)
    .sort((a, b) => b.score - a.score || (a.field < b.field ? -1 : 1))
    .slice(0, limit);
}

/** Resolves every field reference of `spec` against `fields`. Transform outputs count as available fields. */
export function resolveFields(spec: ChartSpec, fields: readonly DataField[]): FieldResolution {
  const mapping: Record<string, string> = {};
  const missing = new Map<string, MissingField>();
  const typeMismatches: FieldResolution['typeMismatches'] = [];
  const available: DataField[] = [...fields];
  const check = (u: FieldUse): void => {
    const f = findField(available, u.ref);
    if (f) {
      mapping[u.ref] = f.name;
      if (u.types.length && !u.types.includes(f.type)) {
        typeMismatches.push({ ref: u.ref, path: u.path, expected: u.types, actual: f.type });
      }
      return;
    }
    const m = missing.get(u.ref);
    if (m) m.paths.push(u.path);
    else missing.set(u.ref, { ref: u.ref, paths: [u.path], types: u.types, suggestions: suggestFields(u.ref, u.types, fields) });
  };
  (spec.transforms ?? []).forEach((t, i) => {
    transformInputs(t, i).forEach(check);
    for (const out of transformOutputs(t)) {
      if (!findField(available, out)) available.push({ name: out, type: 'number' });
    }
  });
  collectFieldUses(spec).forEach(check);
  return { mapping, missing: [...missing.values()], typeMismatches, ok: missing.size === 0 };
}

/**
 * Returns a copy of `spec` with field references renamed per `remap` (old ref → new ref), including measure
 * series keys, shaded-gap A/B keys, hidden-series filters and annotation matches.
 */
export function applyRemap(spec: ChartSpec, remap: Record<string, string>): ChartSpec {
  const r = (v: string): string => remap[v] ?? v;
  const walk = (value: unknown, key?: string): unknown => {
    if (Array.isArray(value)) return value.map((v) => walk(v, key));
    if (value && typeof value === 'object') {
      const out: Record<string, unknown> = {};
      for (const [k, v] of Object.entries(value)) {
        const nk = key === 'match' ? r(k) : k;
        out[nk] = walk(v, k);
      }
      return out;
    }
    if (typeof value === 'string' && key !== undefined && REMAPPABLE_KEYS.has(key)) return r(value);
    return value;
  };
  return walk(spec) as ChartSpec;
}

/** Object keys whose string values are field refs (or measure series keys). */
const REMAPPABLE_KEYS = new Set([
  'x', 'y', 'y2', 'series', 'size', 'color', 'facet', 'label', 'tooltip', 'open', 'high', 'low', 'close', 'volume',
  'start', 'end', 'field', 'fields', 'groupBy', 'orderBy', 'numerator', 'denominator', 'a', 'b', 'by', 'stackBy',
  'plusField', 'minusField', 'key', 'hiddenSeries', 'order', 'hidden',
  // Transform outputs named after their input (aggregate `as: 'actual'`) and family options naming measures
  // (gapColumns planned/actual, variance plan/actual, capacityDemand capacity/backlog).
  'as', 'planned', 'actual', 'plan', 'capacity', 'backlog',
]);
