/**
 * Filter evaluation: every {@link FilterClause} kind compiled against one source into a row predicate and
 * applied as successive narrowing passes over an index array (typed-array loops, no per-row objects).
 *
 * @packageDocumentation
 */
import type { FilterClause, IsoWeekKey, Scalar, WeekRangeClause } from '@chartmaker/contracts';
import { isoDateToSerial } from '../calendar/excel-serial';
import { addWeeks, parseIsoWeekKey, weekKeyOfSerial, weekQuarter } from '../calendar/iso-week';
import type { CatColumn, Column } from '../store/column';
import { flagSet, resolveField, severityRanks, type QueryEnv, type QuerySource } from './fields';

/** Severity rank of a minimum severity. */
const MIN_RANK = { info: 1, review: 2, high: 3 } as const;

/** Compiled clause: keep row `i`? */
type RowTest = (i: number) => boolean;

/** Result of applying filters to one source. */
export interface Selection {
  /** Selected row indices, ascending. */
  rows: Int32Array;
  /** Fields that could not be resolved (their clauses were ignored). */
  unresolved: string[];
  /** Notes (e.g. presets without an anchor). */
  warnings: string[];
}

/** `true` when a scalar from a clause equals a dictionary value (numbers/strings compared as text). */
export function scalarEquals(a: Scalar, b: Scalar): boolean {
  if (a === b) return true;
  if (a === null || b === null) return false;
  return String(a) === String(b);
}

function catMask(col: CatColumn, pred: (v: Scalar) => boolean): Uint8Array {
  const m = new Uint8Array(col.dict.length);
  for (let c = 0; c < col.dict.length; c++) m[c] = pred(col.dict[c]!) ? 1 : 0;
  return m;
}

/** Week key of a value in a week column (cat week keys or numeric date serials). */
function weekGetter(col: Column): (i: number) => IsoWeekKey | null {
  if (col.kind === 'cat') {
    return (i) => {
      const c = col.codes[i]!;
      if (c < 0) return null;
      const v = col.dict[c];
      return typeof v === 'string' ? v : null;
    };
  }
  const cache = new Map<number, IsoWeekKey>();
  return (i) => {
    const v = col.values[i]!;
    if (Number.isNaN(v)) return null;
    const d = Math.floor(v);
    let k = cache.get(d);
    if (k === undefined) {
      k = weekKeyOfSerial(d);
      cache.set(d, k);
    }
    return k;
  };
}

/** Latest week with data in a source's week field (for `latestWeek` presets). */
export function latestWeek(source: QuerySource, field: string, env: QueryEnv): IsoWeekKey | null {
  const rf = resolveField(source, field, env);
  if (!rf) return null;
  const get = weekGetter(rf.column);
  const { store } = source;
  // fact_weekly: ignore pairs where both cells are blank (future slots in dense output)
  let skip: ((i: number) => boolean) | null = null;
  if (store.table === 'fact_weekly' && store.hasProperty('isBlankPlanned')) {
    const bp = store.column('isBlankPlanned', 'cat') as CatColumn;
    const ba = store.column('isBlankActual', 'cat') as CatColumn;
    skip = (i) => bp.dict[bp.codes[i]!] === true && ba.dict[ba.codes[i]!] === true;
  }
  let max: IsoWeekKey | null = null;
  for (let i = 0; i < store.length; i++) {
    if (skip && skip(i)) continue;
    const k = get(i);
    if (k !== null && (max === null || k > max)) max = k;
  }
  return max;
}

/** Resolves a week-range preset to an inclusive `[from, to]` (either may be null = open). */
export function resolveWeekRange(
  clause: WeekRangeClause,
  anchorOf: (anchor: WeekRangeClause['anchor']) => IsoWeekKey | null,
): { from: IsoWeekKey | null; to: IsoWeekKey | null; quarter?: string } | null {
  switch (clause.preset) {
    case 'all':
      return null;
    case 'custom':
      return { from: clause.from ?? null, to: clause.to ?? null };
    case 'quarter': {
      const anchor = anchorOf(clause.anchor ?? 'latestWeek');
      const q = clause.quarter ?? (anchor ? weekQuarter(anchor).quarterKey : null);
      return q ? { from: null, to: null, quarter: q } : null;
    }
    case 'ytd': {
      const a = anchorOf(clause.anchor ?? 'latestWeek');
      if (!a) return null;
      return { from: `${a.slice(0, 4)}-W01`, to: a };
    }
    case 'lastNWeeks': {
      const a = anchorOf(clause.anchor ?? 'latestWeek');
      if (!a) return null;
      const n = Math.max(1, Math.floor(clause.n ?? 13));
      return { from: addWeeks(a, -(n - 1)), to: a };
    }
    default:
      return null;
  }
}

/** Fields a clause constrains (used for facet exclusion). */
export function clauseFields(c: FilterClause): string[] {
  switch (c.kind) {
    case 'values':
    case 'range':
    case 'dateRange':
    case 'text':
      return [c.field];
    case 'weekRange':
      return [c.field ?? 'isoWeek'];
    case 'reportWeekRange':
      return ['reportWeek'];
    case 'tree':
      return c.tree === 'org'
        ? ['department', 'family', 'team', 'subTeam']
        : ['wbsL1', 'wbsL2', 'wbsL3', 'wbsL4', 'wbsL5', 'wbsL6'];
    case 'flagged':
      return ['flagged'];
    case 'rating':
      return ['rating'];
    default:
      return [];
  }
}

/** Compiles one clause against a source; `null` = clause ignored (unresolved / no-op). */
function compileClause(
  c: FilterClause,
  source: QuerySource,
  env: QueryEnv,
  out: { unresolved: string[]; warnings: string[] },
): RowTest | null {
  const res = (field: string) => {
    const rf = resolveField(source, field, env);
    if (!rf) out.unresolved.push(field);
    return rf;
  };
  switch (c.kind) {
    case 'values': {
      const rf = res(c.field);
      if (!rf) return null;
      const include = c.mode !== 'exclude';
      const wantNull = c.values.some((v) => v === null);
      const vals = c.values.filter((v) => v !== null);
      const col = rf.column;
      if (col.kind === 'cat') {
        const m = catMask(col, (d) => vals.some((v) => scalarEquals(v, d)));
        return (i) => {
          const code = col.codes[i]!;
          const hit = code < 0 ? wantNull : m[code] === 1;
          return include ? hit : !hit;
        };
      }
      const set = new Set(vals.map((v) => Number(v)));
      return (i) => {
        const v = col.values[i]!;
        const hit = Number.isNaN(v) ? wantNull : set.has(v);
        return include ? hit : !hit;
      };
    }
    case 'range': {
      const rf = res(c.field);
      if (!rf) return null;
      if (rf.column.kind !== 'num') {
        out.warnings.push(`range filter on non-numeric field ${c.field} ignored`);
        return null;
      }
      const vals = rf.column.values;
      const lo = c.min ?? -Infinity;
      const hi = c.max ?? Infinity;
      const inMin = c.includeMin ?? true;
      const inMax = c.includeMax ?? true;
      const nul = c.includeNull ?? false;
      return (i) => {
        const v = vals[i]!;
        if (Number.isNaN(v)) return nul;
        return (inMin ? v >= lo : v > lo) && (inMax ? v <= hi : v < hi);
      };
    }
    case 'dateRange': {
      const rf = res(c.field);
      if (!rf) return null;
      if (rf.column.kind !== 'num') {
        out.warnings.push(`date range on non-date field ${c.field} ignored`);
        return null;
      }
      const vals = rf.column.values;
      const lo = c.from ? isoDateToSerial(c.from) : -Infinity;
      const hi = c.to ? isoDateToSerial(c.to) : Infinity;
      const nul = c.includeNull ?? false;
      return (i) => {
        const v = vals[i]!;
        if (Number.isNaN(v)) return nul;
        const d = Math.floor(v);
        return d >= lo && d <= hi;
      };
    }
    case 'weekRange': {
      const field = c.field ?? 'isoWeek';
      const rf = res(field);
      if (!rf) return null;
      const range = resolveWeekRange(c, (anchor) => {
        if (anchor === undefined || anchor === 'latestWeek') return latestWeek(source, field, env);
        if (anchor === 'dataDate') {
          const dd = source.meta?.dataDate;
          return dd ? weekKeyOfSerial(isoDateToSerial(dd)) : latestWeek(source, field, env);
        }
        return parseIsoWeekKey(anchor) ? anchor : null;
      });
      if (!range) {
        if (c.preset !== 'all')
          out.warnings.push(
            `week preset ${c.preset} has no anchor week on ${source.store.datasetId}`,
          );
        return null;
      }
      const get = weekGetter(rf.column);
      if (range.quarter) {
        const q = range.quarter;
        const cache = new Map<string, boolean>();
        return (i) => {
          const k = get(i);
          if (k === null) return false;
          let r = cache.get(k);
          if (r === undefined) {
            r = parseIsoWeekKey(k) !== null && weekQuarter(k).quarterKey === q;
            cache.set(k, r);
          }
          return r;
        };
      }
      const { from, to } = range;
      return (i) => {
        const k = get(i);
        if (k === null) return false;
        return (from === null || k >= from) && (to === null || k <= to);
      };
    }
    case 'reportWeekRange': {
      const rf = res('reportWeek');
      if (!rf || rf.column.kind !== 'num') return null;
      const vals = rf.column.values;
      return (i) => {
        const v = vals[i]!;
        return v >= c.from && v <= c.to;
      };
    }
    case 'tree': {
      const levels = clauseFields(c);
      const cols = levels.map((f) => resolveField(source, f, env));
      const inc = c.selections.filter((s) => s.mode !== 'exclude');
      const exc = c.selections.filter((s) => s.mode === 'exclude');
      const compileSel = (path: string[]): RowTest => {
        const tests: RowTest[] = [];
        for (let li = 0; li < path.length && li < levels.length; li++) {
          const rf = cols[li];
          const want = path[li]!;
          if (!rf) return () => false;
          const col = rf.column;
          if (col.kind === 'cat') {
            const m = catMask(col, (d) => scalarEquals(want, d));
            tests.push((i) => {
              const code = col.codes[i]!;
              return code >= 0 && m[code] === 1;
            });
          } else {
            const num = Number(want);
            tests.push((i) => col.values[i] === num);
          }
        }
        return (i) => tests.every((t) => t(i));
      };
      const incT = inc.map((s) => compileSel(s.path));
      const excT = exc.map((s) => compileSel(s.path));
      if (incT.length === 0 && excT.length === 0) return null;
      return (i) => (incT.length === 0 || incT.some((t) => t(i))) && !excT.some((t) => t(i));
    }
    case 'flagged': {
      const ranks = severityRanks(source, env, flagSet(env.context, c.checkIds));
      const min = MIN_RANK[c.minSeverity ?? 'info'];
      return (i) => ranks[i]! >= min;
    }
    case 'rating': {
      const rf = resolveField(source, 'rating', env);
      if (!rf || rf.column.kind !== 'cat') return null;
      const col = rf.column;
      const want = new Set<Scalar>(c.ratings);
      const m = catMask(col, (d) => want.has(d));
      return (i) => {
        const code = col.codes[i]!;
        return code >= 0 && m[code] === 1;
      };
    }
    case 'text': {
      const rf = res(c.field);
      if (!rf) return null;
      const needle = c.text.toLowerCase();
      if (needle === '') return null;
      const mode = c.match ?? 'contains';
      const test = (v: Scalar): boolean => {
        if (v === null) return false;
        const s = String(v).toLowerCase();
        return mode === 'equals'
          ? s === needle
          : mode === 'startsWith'
            ? s.startsWith(needle)
            : s.includes(needle);
      };
      const col = rf.column;
      if (col.kind === 'cat') {
        const m = catMask(col, test);
        return (i) => {
          const code = col.codes[i]!;
          return code >= 0 && m[code] === 1;
        };
      }
      return (i) => test(Number.isNaN(col.values[i]!) ? null : col.values[i]!);
    }
    default:
      return null;
  }
}

/**
 * Applies `clauses` (ANDed; disabled clauses skipped) to a source, optionally starting from `base` rows.
 */
export function applyFilters(
  source: QuerySource,
  clauses: readonly FilterClause[],
  env: QueryEnv,
  base?: Int32Array,
): Selection {
  const out = { unresolved: [] as string[], warnings: [] as string[] };
  let rows: Int32Array;
  if (base) rows = base;
  else {
    rows = new Int32Array(source.store.length);
    for (let i = 0; i < rows.length; i++) rows[i] = i;
  }
  for (const c of clauses) {
    if (c.enabled === false) continue;
    const test = compileClause(c, source, env, out);
    if (!test) continue;
    const next = new Int32Array(rows.length);
    let k = 0;
    for (let j = 0; j < rows.length; j++) {
      const i = rows[j]!;
      if (test(i)) next[k++] = i;
    }
    rows = next.subarray(0, k);
  }
  return { rows, unresolved: [...new Set(out.unresolved)], warnings: out.warnings };
}
