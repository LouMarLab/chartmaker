/**
 * A small in-memory query engine over flattened rows (semantic field name → value) implementing enough of
 * `QuerySpec` / `FacetRequest` for the stand-in engine: filters, group-by (with time bins), simple/ratio/share
 * measures, cumulative/rolling/diff/rank windows, top-N, sort and limit, and faceted counts.
 *
 * TODO(integration): replaced by `@chartmaker/data-engine`'s columnar query layer (pivot, source refs and
 * performance budgets live there). Kept small on purpose.
 */
import type {
  FacetCounts,
  FacetRequest,
  FacetValue,
  FilterClause,
  GroupBySpec,
  MeasureSpec,
  QueryResult,
  QuerySpec,
  ResultField,
  Scalar,
  SimpleMeasure,
} from '@chartmaker/contracts';
import { FIELD_CATALOGUE } from '@chartmaker/contracts';
import { quarterOfWeek, mondayOf } from '../../lib/isoWeek';
import { clauseId, resolveWeekRange, weekInRange } from '../../filters/model';
import type { DemoRow } from './demoData';

/** Context a filter needs beyond the row itself. */
export interface FilterContext {
  /** Latest week with data (anchor of relative week presets). */
  latestWeek?: string;
  /** Finding badges keyed `<field>:<value>` (for "only flagged"). */
  badges?: Record<string, 'info' | 'review' | 'high'>;
  /** Rating per workstream (for the rating filter). */
  ratingOf?: (row: DemoRow) => string | undefined;
}

const ORG_PATH = ['department', 'family', 'team', 'subTeam'];
const WBS_PATH = ['wbsL1', 'wbsL2', 'wbsL3', 'wbsL4', 'wbsL5', 'wbsL6'];
const SEV_RANK = { info: 1, review: 2, high: 3 } as const;

function pathMatches(row: DemoRow, fields: string[], path: string[]): boolean {
  return path.every((p, i) => {
    const f = fields[i];
    return f !== undefined && String(row[f] ?? '') === p;
  });
}

/** Whether a row satisfies one clause. */
export function matchesClause(row: DemoRow, c: FilterClause, ctx: FilterContext): boolean {
  if (c.enabled === false) return true;
  switch (c.kind) {
    case 'values': {
      if (!(c.field in row)) return true; // unknown field on this table: ignored (reported as unresolved)
      const v = row[c.field] ?? null;
      const hit = c.values.some((x) => x === v || (x !== null && v !== null && String(x) === String(v)));
      return c.mode === 'exclude' ? !hit : hit;
    }
    case 'range': {
      if (!(c.field in row)) return true;
      const v = row[c.field];
      if (v === null || v === undefined || typeof v !== 'number') return !!c.includeNull;
      if (c.min !== undefined && (c.includeMin === false ? v <= c.min : v < c.min)) return false;
      if (c.max !== undefined && (c.includeMax === false ? v >= c.max : v > c.max)) return false;
      return true;
    }
    case 'dateRange': {
      const v = row[c.field];
      if (v === null || v === undefined) return !!c.includeNull;
      const s = String(v);
      return (!c.from || s >= c.from) && (!c.to || s <= c.to);
    }
    case 'weekRange': {
      const f = c.field ?? 'isoWeek';
      if (!(f in row)) return true;
      return weekInRange(String(row[f]), resolveWeekRange(c, ctx.latestWeek));
    }
    case 'reportWeekRange': {
      const v = row.reportWeek;
      if (typeof v !== 'number') return true;
      return v >= c.from && v <= c.to;
    }
    case 'tree': {
      const fields = c.tree === 'org' ? ORG_PATH : WBS_PATH;
      if (!(fields[0]! in row) && !(fields[2] && fields[2] in row)) return true;
      const inc = c.selections.filter((s) => s.mode !== 'exclude');
      const exc = c.selections.filter((s) => s.mode === 'exclude');
      if (exc.some((s) => pathMatches(row, fields, s.path))) return false;
      return inc.length === 0 || inc.some((s) => pathMatches(row, fields, s.path));
    }
    case 'flagged': {
      const min = SEV_RANK[c.minSeverity ?? 'info'];
      const b = ctx.badges ?? {};
      for (const f of ['team', 'hull', 'workstream', 'family']) {
        const sev = b[`${f}:${String(row[f] ?? '')}`];
        if (sev && SEV_RANK[sev] >= min) return true;
      }
      return false;
    }
    case 'rating': {
      const r = ctx.ratingOf?.(row);
      return r !== undefined && (c.ratings as string[]).includes(r);
    }
    case 'text': {
      const v = row[c.field];
      if (v === null || v === undefined) return false;
      const s = String(v).toLowerCase();
      const t = c.text.toLowerCase();
      return c.match === 'equals' ? s === t : c.match === 'startsWith' ? s.startsWith(t) : s.includes(t);
    }
  }
}

/** Rows matching every clause. */
export function filterRows(rows: readonly DemoRow[], clauses: readonly FilterClause[], ctx: FilterContext): DemoRow[] {
  const active = clauses.filter((c) => c.enabled !== false);
  if (active.length === 0) return [...rows];
  return rows.filter((r) => active.every((c) => matchesClause(r, c, ctx)));
}

function binValue(v: Scalar | undefined, g: GroupBySpec): Scalar {
  if (v === undefined) return null;
  if (g.timeBin && typeof v === 'string' && /^\d{4}-W\d{2}$/.test(v)) {
    if (g.timeBin === 'week') return v;
    if (g.timeBin === 'quarter') return quarterOfWeek(v);
    const thu = new Date(mondayOf(v).getTime() + 3 * 86_400_000);
    if (g.timeBin === 'month') return `${thu.getUTCFullYear()}-${String(thu.getUTCMonth() + 1).padStart(2, '0')}`;
    return String(thu.getUTCFullYear());
  }
  if (g.binWidth && typeof v === 'number') return Math.floor(v / g.binWidth) * g.binWidth;
  return v;
}

function aggregate(rows: readonly DemoRow[], m: SimpleMeasure, ctx: FilterContext): number | null {
  const scoped = m.where?.length ? filterRows(rows, m.where, ctx) : rows;
  if (m.agg === 'count') return m.field ? scoped.filter((r) => r[m.field!] !== null && r[m.field!] !== undefined).length : scoped.length;
  if (m.agg === 'distinct') return new Set(scoped.map((r) => r[m.field ?? ''])).size;
  const nums = scoped.map((r) => r[m.field ?? '']).filter((v): v is number => typeof v === 'number' && Number.isFinite(v));
  if (nums.length === 0) return m.agg === 'sum' ? 0 : null;
  switch (m.agg) {
    case 'sum':
      return nums.reduce((a, b) => a + b, 0);
    case 'avg':
      return nums.reduce((a, b) => a + b, 0) / nums.length;
    case 'min':
      return Math.min(...nums);
    case 'max':
      return Math.max(...nums);
    case 'median': {
      const s = [...nums].sort((a, b) => a - b);
      const mid = Math.floor(s.length / 2);
      return s.length % 2 ? s[mid]! : (s[mid - 1]! + s[mid]!) / 2;
    }
  }
}

function labelOf(field: string): string {
  return FIELD_CATALOGUE.find((f) => f.name === field)?.label ?? field;
}

/** Runs a query over rows. */
export function runQuery(rows: readonly DemoRow[], spec: QuerySpec, ctx: FilterContext): QueryResult {
  const filtered = filterRows(rows, spec.filters, ctx);
  const known = new Set(rows.length ? Object.keys(rows[0]!) : []);
  const unresolved = [
    ...spec.groupBy.map((g) => g.field),
    ...spec.measures.flatMap((m) =>
      m.agg === 'ratio' ? [m.numerator.field, m.denominator.field] : m.agg === 'share-of-total' ? [m.of.field] : [m.field],
    ),
  ].filter((f): f is string => !!f && !known.has(f));

  // Raw-row mode.
  if (spec.measures.length === 0 && spec.groupBy.length === 0) {
    const select = spec.select?.length ? spec.select : [...known];
    const limited = spec.limit ? filtered.slice(0, spec.limit) : filtered;
    return {
      fields: select.map((f) => ({ name: f, sourceField: f, type: 'string', role: 'dimension', label: labelOf(f) })),
      columns: select.map((f) => limited.map((r) => (r[f] ?? null) as string | null)),
      rowCount: limited.length,
      matchedRows: filtered.length,
      truncated: limited.length < filtered.length,
    };
  }

  // Group.
  const groups = new Map<string, { key: Scalar[]; rows: DemoRow[] }>();
  for (const r of filtered) {
    const key = spec.groupBy.map((g) => binValue(r[g.field], g));
    const k = JSON.stringify(key);
    let g = groups.get(k);
    if (!g) {
      g = { key, rows: [] };
      groups.set(k, g);
    }
    g.rows.push(r);
  }
  const out = [...groups.values()].sort((a, b) => {
    for (let i = 0; i < a.key.length; i++) {
      const x = a.key[i];
      const y = b.key[i];
      if (x === y) continue;
      if (x === null || x === undefined) return 1;
      if (y === null || y === undefined) return -1;
      return typeof x === 'number' && typeof y === 'number' ? x - y : String(x).localeCompare(String(y), 'en', { numeric: true });
    }
    return 0;
  });

  const records: Record<string, Scalar>[] = out.map((g) => {
    const rec: Record<string, Scalar> = {};
    spec.groupBy.forEach((gb, i) => {
      rec[gb.as ?? gb.field] = g.key[i] ?? null;
    });
    for (const m of spec.measures) {
      if (m.agg === 'ratio') {
        const n = aggregate(g.rows, m.numerator, ctx);
        const d = aggregate(g.rows, m.denominator, ctx);
        rec[m.as] = n === null || d === null || d === 0 ? null : n / d;
      } else if (m.agg === 'share-of-total') {
        rec[m.as] = aggregate(g.rows, m.of, ctx);
      } else {
        rec[m.as] = aggregate(g.rows, m, ctx);
      }
    }
    return rec;
  });

  // Share of total (within partitions).
  for (const m of spec.measures) {
    if (m.agg !== 'share-of-total') continue;
    const totals = new Map<string, number>();
    const pk = (r: Record<string, Scalar>): string => JSON.stringify((m.within ?? []).map((f) => r[f]));
    for (const r of records) totals.set(pk(r), (totals.get(pk(r)) ?? 0) + (Number(r[m.as]) || 0));
    for (const r of records) {
      const t = totals.get(pk(r)) ?? 0;
      r[m.as] = t === 0 ? null : (Number(r[m.as]) || 0) / t;
    }
  }

  // Windows.
  for (const w of spec.windows ?? []) {
    const parts = new Map<string, Record<string, Scalar>[]>();
    for (const r of records) {
      const k = JSON.stringify((w.partitionBy ?? []).map((f) => r[f]));
      const list = parts.get(k) ?? [];
      list.push(r);
      parts.set(k, list);
    }
    for (const list of parts.values()) {
      if (w.kind === 'rank') {
        const sorted = [...list].sort((a, b) => (Number(b[w.measure]) || 0) - (Number(a[w.measure]) || 0));
        if (w.direction === 'asc') sorted.reverse();
        sorted.forEach((r, i) => (r[w.as] = i + 1));
        continue;
      }
      let run = 0;
      list.forEach((r, i) => {
        const v = Number(r[w.measure]) || 0;
        if (w.kind === 'cumulative') {
          run += v;
          r[w.as] = run;
        } else if (w.kind === 'diff') {
          const prev = list[i - (w.n ?? 1)];
          r[w.as] = prev ? v - (Number(prev[w.measure]) || 0) : null;
        } else {
          const n = Math.max(1, w.n ?? 4);
          const win = list.slice(Math.max(0, i - n + 1), i + 1).map((x) => Number(x[w.measure]) || 0);
          const agg = w.rollingAgg ?? 'avg';
          r[w.as] =
            agg === 'sum'
              ? win.reduce((a, b) => a + b, 0)
              : agg === 'min'
                ? Math.min(...win)
                : agg === 'max'
                  ? Math.max(...win)
                  : win.reduce((a, b) => a + b, 0) / win.length;
        }
      });
    }
  }

  let rowsOut = records;
  let truncated = false;
  if (spec.topN) {
    const t = spec.topN;
    const sorted = [...rowsOut].sort((a, b) => (Number(b[t.by]) || 0) - (Number(a[t.by]) || 0));
    if (t.direction === 'asc') sorted.reverse();
    truncated = sorted.length > t.n;
    rowsOut = sorted.slice(0, t.n);
  }
  for (const s of [...(spec.sort ?? [])].reverse()) {
    rowsOut = [...rowsOut].sort((a, b) => {
      const x = a[s.field];
      const y = b[s.field];
      const c = typeof x === 'number' && typeof y === 'number' ? x - y : String(x ?? '').localeCompare(String(y ?? ''), 'en', { numeric: true });
      return s.direction === 'desc' ? -c : c;
    });
  }
  if (spec.limit && rowsOut.length > spec.limit) {
    rowsOut = rowsOut.slice(0, spec.limit);
    truncated = true;
  }

  const fieldDefs: ResultField[] = [
    ...spec.groupBy.map((g): ResultField => {
      const def = FIELD_CATALOGUE.find((f) => f.name === g.field);
      return { name: g.as ?? g.field, sourceField: g.field, type: def?.type ?? 'string', role: 'dimension', label: def?.label ?? g.field };
    }),
    ...spec.measures.map((m: MeasureSpec): ResultField => {
      const src = m.agg === 'ratio' ? undefined : m.agg === 'share-of-total' ? m.of.field : m.field;
      const def = src ? FIELD_CATALOGUE.find((f) => f.name === src) : undefined;
      const unit = m.agg === 'ratio' ? 'ratio' : m.agg === 'share-of-total' ? 'fraction' : def?.unit;
      const f: ResultField = { name: m.as, type: 'number', role: 'measure', label: def?.label ?? m.as };
      if (src) f.sourceField = src;
      if (unit) f.unit = unit;
      return f;
    }),
    ...(spec.windows ?? []).map((w): ResultField => ({ name: w.as, type: 'number', role: 'measure', label: w.as })),
  ];
  return {
    fields: fieldDefs,
    columns: fieldDefs.map((f) => rowsOut.map((r) => (r[f.name] ?? null) as string | number | null) as ReadonlyArray<string | null>),
    rowCount: rowsOut.length,
    matchedRows: filtered.length,
    truncated,
    ...(unresolved.length ? { unresolvedFields: [...new Set(unresolved)] } : {}),
  };
}

/** Clause ids that restrict a field (excluded when counting that field's own facet). */
function ownClauseIds(field: string): string[] {
  const ids = [clauseId.values(field), clauseId.range(field), clauseId.text(field)];
  if (ORG_PATH.includes(field)) ids.push(clauseId.orgTree);
  if (WBS_PATH.includes(field)) ids.push(clauseId.wbsTree);
  if (field === 'isoWeek') ids.push(clauseId.week);
  if (field === 'reportWeek') ids.push(clauseId.reportWeek);
  return ids;
}

/** Faceted counts (each field counted under every other clause). */
export function runFacets(rows: readonly DemoRow[], req: FacetRequest, ctx: FilterContext): FacetCounts[] {
  const known = new Set(rows.length ? Object.keys(rows[0]!) : []);
  return req.fields
    .filter((f) => known.has(f))
    .map((field) => {
      const own = new Set(ownClauseIds(field));
      const others = req.filters.filter((c) => !own.has(c.id));
      const scoped = filterRows(rows, others, ctx);
      const counts = new Map<Scalar, number>();
      let missing = 0;
      for (const r of scoped) {
        const v = r[field] ?? null;
        if (v === null || v === '') missing++;
        counts.set(v, (counts.get(v) ?? 0) + 1);
      }
      // Values with zero count under the other filters still appear (count 0) so the list stays stable.
      for (const r of rows) {
        const v = r[field] ?? null;
        if (!counts.has(v)) counts.set(v, 0);
      }
      const selectedClause = req.filters.find((c) => c.id === clauseId.values(field));
      const selected = new Set(selectedClause?.kind === 'values' ? selectedClause.values.map(String) : []);
      const search = req.search?.toLowerCase();
      let values: FacetValue[] = [...counts.entries()]
        .filter(([v]) => !search || String(v ?? '').toLowerCase().includes(search))
        .map(([value, count]) => {
          const fv: FacetValue = { value, count };
          if (selected.has(String(value))) fv.selected = true;
          const flag = ctx.badges?.[`${field}:${String(value)}`];
          if (flag) fv.flagged = flag;
          return fv;
        });
      values.sort((a, b) =>
        req.orderBy === 'count'
          ? b.count - a.count
          : String(a.value ?? '').localeCompare(String(b.value ?? ''), 'en', { numeric: true }),
      );
      const max = req.maxValues ?? 200;
      const truncated = values.length > max;
      values = values.slice(0, max);
      return { field, values, total: scoped.length, truncated, missing };
    });
}
