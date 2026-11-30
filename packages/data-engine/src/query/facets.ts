/**
 * Facet counts (classic faceted search): the count of every value of a field under all **other** active
 * clauses, so a selected value never hides its siblings.
 *
 * @packageDocumentation
 */
import type {
  FacetCounts,
  FacetRequest,
  FacetValue,
  FilterClause,
  Scalar,
} from '@chartmaker/contracts';
import { applyFilters, clauseFields, scalarEquals } from './filter';
import { compareScalars } from './execute';
import { findFieldDef, resolveField, type QueryEnv, type QuerySource } from './fields';

function canonical(name: string): string {
  return findFieldDef(name)?.name ?? name;
}

/** `true` when a clause constrains `field` (and must be left out of that field's facet counts). */
export function clauseTouches(c: FilterClause, field: string): boolean {
  const f = canonical(field);
  return clauseFields(c).some((x) => canonical(x) === f);
}

/** Facet counts for one field. */
export function facetField(
  field: string,
  req: FacetRequest,
  sources: QuerySource[],
  env: QueryEnv,
): FacetCounts {
  const clauses = req.filters.filter((c) => !clauseTouches(c, field));
  const counts = new Map<string, { value: Scalar; count: number }>();
  let total = 0;
  let missing = 0;
  const key = (v: Scalar): string =>
    typeof v === 'number' ? `n${v}` : typeof v === 'boolean' ? `b${v}` : `s${v}`;
  for (const s of sources) {
    const rf = resolveField(s, field, env);
    const sel = applyFilters(s, clauses, env);
    total += sel.rows.length;
    if (!rf) {
      missing += sel.rows.length;
      continue;
    }
    const col = rf.column;
    if (col.kind === 'cat') {
      const per = new Float64Array(col.dict.length);
      for (const r of sel.rows) {
        const c = col.codes[r]!;
        if (c < 0) missing++;
        else per[c]!++;
      }
      col.dict.forEach((v, c) => {
        if (v === null) {
          missing += per[c]!;
          return;
        }
        const k = key(v);
        const e = counts.get(k);
        if (e) e.count += per[c]!;
        else counts.set(k, { value: v, count: per[c]! });
      });
    } else {
      // all values of the column (zero counts included), then the selection
      for (let i = 0; i < col.values.length; i++) {
        const v = col.values[i]!;
        if (!Number.isNaN(v) && !counts.has(key(v))) counts.set(key(v), { value: v, count: 0 });
      }
      for (const r of sel.rows) {
        const v = col.values[r]!;
        if (Number.isNaN(v)) missing++;
        else counts.get(key(v))!.count++;
      }
    }
  }
  const own = req.filters.filter(
    (c): c is Extract<FilterClause, { kind: 'values' }> =>
      c.kind === 'values' && c.enabled !== false && clauseTouches(c, field),
  );
  const canonicalName = canonical(field);
  let values: FacetValue[] = [...counts.values()].map(({ value, count }) => {
    const fv: FacetValue = { value, count };
    if (canonicalName === 'team') {
      const t = env.teams.get(String(value));
      if (t && t.name && t.name !== t.code) fv.label = `${t.code} – ${t.name}`;
    }
    if (own.some((c) => c.mode !== 'exclude' && c.values.some((x) => scalarEquals(x, value))))
      fv.selected = true;
    const badge = env.context.badges?.[`${canonicalName}:${String(value)}`];
    if (badge) fv.flagged = badge;
    if (canonicalName === 'workstream' || canonicalName === 'team') {
      const ratings = env.context.ratings ?? {};
      const hit = Object.entries(ratings).find(
        ([k]) => k === String(value) || k.endsWith(`:${String(value)}`),
      );
      if (hit) fv.rating = hit[1];
    }
    return fv;
  });
  if (req.search && req.search.trim() !== '') {
    const q = req.search.trim().toLowerCase();
    values = values.filter(
      (v) => String(v.value).toLowerCase().includes(q) || (v.label ?? '').toLowerCase().includes(q),
    );
  }
  if (req.orderBy === 'count')
    values.sort((a, b) => b.count - a.count || compareScalars(a.value, b.value));
  else values.sort((a, b) => compareScalars(a.value, b.value));
  const max = req.maxValues ?? 200;
  const truncated = values.length > max;
  if (truncated) values = values.slice(0, max);
  const out: FacetCounts = { field, values, total, truncated };
  if (missing > 0) out.missing = missing;
  return out;
}

/** Facet counts for every requested field. */
export function facetAll(req: FacetRequest, sources: QuerySource[], env: QueryEnv): FacetCounts[] {
  return req.fields.map((f) => facetField(f, req, sources, env));
}
