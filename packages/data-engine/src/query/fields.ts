/**
 * Semantic field → column resolution per canonical table (FIELD_CATALOGUE). Handles synonyms, dimension
 * lookups (`dim_team.family` through the team code, `dim_week.quarterKey` through the ISO week), ISO date
 * strings (→ Excel serials), the virtual measures `gap` / `ratio` / `growthHrs` / `hoursPerActivity` / `rowCount`, and
 * the check-computed fields `rating` / `severity` / `flagged` (from the query context).
 *
 * @packageDocumentation
 */
import {
  FIELD_CATALOGUE,
  type CanonicalTableName,
  type CheckSeverity,
  type DataConfidenceRating,
  type DatasetMeta,
  type DimTeam,
  type DimWeek,
  type FieldDef,
  type Scalar,
  type SemanticFieldType,
} from '@chartmaker/contracts';
import { isoDateToSerial } from '../calendar/excel-serial';
import {
  constCat,
  encodeCat,
  mapCat,
  mapCatToNum,
  type CatColumn,
  type Column,
  type NumColumn,
} from '../store/column';
import type { TableStore } from '../store/table-store';

/** Check results the query layer can filter on (set by the worker after each check run). */
export interface QueryContext {
  /** Highest severity per entity key `<field>:<value>` (e.g. `team:618`) – `CheckRunSummary.badges`. */
  badges?: Record<string, CheckSeverity>;
  /** Per check id: entity key → severity (for "only flagged by these checks"). */
  findingsByCheck?: Record<string, Record<string, CheckSeverity>>;
  /** PVA-11 rating per workstream, keyed `sheet:workstream` (also `sheet:team` or `team`). */
  ratings?: Record<string, DataConfidenceRating>;
}

/** Everything field resolution needs besides the table itself. */
export interface QueryEnv {
  /** Team master (union of datasets, overrides applied). */
  teams: ReadonlyMap<string, DimTeam>;
  /** ISO week dimension lookup. */
  week: (key: string) => DimWeek | undefined;
  /** Check-derived context. */
  context: QueryContext;
  /** Bumped whenever teams/overrides/context change (derived-column cache key). */
  version: number;
}

/** One dataset's table taking part in a query. */
export interface QuerySource {
  store: TableStore;
  meta?: DatasetMeta;
}

/** A resolved field on one table. */
export interface ResolvedField {
  /** Canonical semantic name (or the raw property name). */
  name: string;
  /** Catalogue entry (absent for raw properties). */
  def?: FieldDef;
  /** Value type. */
  type: SemanticFieldType;
  /** Column. */
  column: Column;
}

const normKey = (s: string): string => s.toLowerCase().replace(/[^a-z0-9%]/g, '');

let fieldIndex: Map<string, FieldDef> | null = null;

/** Finds a catalogue field by exact name, then by name/synonym ignoring case and punctuation. */
export function findFieldDef(name: string): FieldDef | undefined {
  if (!fieldIndex) {
    fieldIndex = new Map();
    for (const f of FIELD_CATALOGUE) fieldIndex.set(f.name, f);
    for (const f of FIELD_CATALOGUE) {
      const k = normKey(f.name);
      if (!fieldIndex.has(`~${k}`)) fieldIndex.set(`~${k}`, f);
    }
    for (const f of FIELD_CATALOGUE) {
      for (const s of f.synonyms) {
        const k = `~${normKey(s)}`;
        if (!fieldIndex.has(k)) fieldIndex.set(k, f);
      }
    }
  }
  return fieldIndex.get(name) ?? fieldIndex.get(`~${normKey(name)}`);
}

/** Team-code property of a table. */
function teamProp(table: CanonicalTableName): string | null {
  switch (table) {
    case 'fact_psr':
      return 'code';
    case 'dim_team':
      return 'code';
    case 'fact_weekly':
    case 'fact_assignment':
    case 'fact_history':
      return 'team';
    default:
      return null;
  }
}

const SEVERITY_RANK: Record<CheckSeverity, number> = { info: 1, review: 2, high: 3 };
const RANK_SEVERITY: (CheckSeverity | null)[] = [null, 'info', 'review', 'high'];

function isNumericType(t: SemanticFieldType): boolean {
  return t === 'number' || t === 'date';
}

/** Column of a date property that may hold serials or ISO date strings. */
function dateColumn(store: TableStore, prop: string): NumColumn {
  const first = store.rows.find((r) => {
    const v = (r as Record<string, unknown>)[prop];
    return v !== null && v !== undefined;
  }) as Record<string, unknown> | undefined;
  if (!first || typeof first[prop] === 'number') return store.column(prop, 'num') as NumColumn;
  return store.derivedColumn(`date:${prop}`, () => {
    const base = store.column(prop, 'cat') as CatColumn;
    return mapCatToNum(base, (v) => (typeof v === 'string' ? safeSerial(v) : null));
  }) as NumColumn;
}

function safeSerial(iso: string): number | null {
  try {
    return isoDateToSerial(iso.slice(0, 10));
  } catch {
    return null;
  }
}

/**
 * Resolves `name` on a source. Returns `null` when the field does not exist on that table.
 */
export function resolveField(
  source: QuerySource,
  name: string,
  env: QueryEnv,
): ResolvedField | null {
  const { store } = source;
  const table = store.table;
  const def = findFieldDef(name);
  if (!def) {
    if (store.hasProperty(name)) {
      const column = store.column(name);
      return { name, type: column.kind === 'num' ? 'number' : 'string', column };
    }
    return null;
  }
  if (!def.tables.includes(table)) {
    // raw-property fallback (e.g. a dim field queried on a fact that carries it)
    if (store.hasProperty(def.name)) {
      const column = store.column(def.name, isNumericType(def.type) ? 'num' : 'cat');
      return { name: def.name, def, type: def.type, column };
    }
    return null;
  }
  const key = `${def.name}@${env.version}`;
  const column = store.derivedColumn(key, () => buildColumn(source, def, env));
  return { name: def.name, def, type: def.type, column };
}

function buildColumn(source: QuerySource, def: FieldDef, env: QueryEnv): Column {
  const { store } = source;
  const table = store.table;
  const n = store.length;
  switch (def.name) {
    case 'dataset':
      return constCat(n, store.datasetId);
    case 'rowCount':
      return { kind: 'num', values: new Float64Array(n).fill(1) };
    case 'gap':
    case 'ratio': {
      const p = resolveField(source, 'planned', env)!.column as NumColumn;
      const a = resolveField(source, 'actual', env)!.column as NumColumn;
      const out = new Float64Array(n);
      for (let i = 0; i < n; i++) {
        const pv = p.values[i]!;
        const av = a.values[i]!;
        out[i] = def.name === 'gap' ? av - pv : av === 0 ? NaN : pv / av;
      }
      return { kind: 'num', values: out };
    }
    case 'growthHrs': {
      const e = store.column('eac', 'num') as NumColumn;
      const b = store.column('budgetHrs', 'num') as NumColumn;
      const out = new Float64Array(n);
      for (let i = 0; i < n; i++) out[i] = e.values[i]! - b.values[i]!;
      return { kind: 'num', values: out };
    }
    case 'hoursPerActivity': {
      const a = store.column('actualHrs', 'num') as NumColumn;
      const k = store.column('activitiesWorked', 'num') as NumColumn;
      const out = new Float64Array(n);
      for (let i = 0; i < n; i++) out[i] = k.values[i] === 0 ? NaN : a.values[i]! / k.values[i]!;
      return { kind: 'num', values: out };
    }
    case 'severity':
    case 'flagged':
      return severityColumn(source, env, def.name === 'flagged');
    case 'rating':
      return ratingColumn(source, env);
    default:
      break;
  }
  const path = def.columns?.[table] ?? def.name;
  if (path.startsWith('dim_team.')) {
    const prop = path.slice('dim_team.'.length) as keyof DimTeam;
    const tp = teamProp(table);
    if (!tp) return constCat(n, null);
    const base = store.column(tp, 'cat') as CatColumn;
    const look = (v: Scalar): Scalar => {
      const t = env.teams.get(String(v));
      const x = t ? t[prop] : undefined;
      return x === undefined ? null : (x as Scalar);
    };
    if (isNumericType(def.type)) return mapCatToNum(base, (v) => look(v) as number | null);
    return mapCat(base, look);
  }
  if (path.startsWith('dim_week.')) {
    const prop = path.slice('dim_week.'.length) as keyof DimWeek;
    const base = store.column('isoWeek', 'cat') as CatColumn;
    const look = (v: Scalar): Scalar => {
      const w = env.week(String(v));
      const x = w ? w[prop] : undefined;
      return x === undefined ? null : (x as Scalar);
    };
    if (def.type === 'date')
      return mapCatToNum(base, (v) => {
        const x = look(v);
        return typeof x === 'string' ? safeSerial(x) : null;
      });
    if (isNumericType(def.type)) return mapCatToNum(base, (v) => look(v) as number | null);
    return mapCat(base, look);
  }
  if (def.type === 'date') return dateColumn(store, path);
  if (isNumericType(def.type)) return store.column(path, 'num');
  return store.column(path, 'cat');
}

/** Entity keys `<field>:<value>` → highest severity (badges, optionally restricted to some checks). */
export function flagSet(ctx: QueryContext, checkIds?: string[]): Map<string, Map<string, number>> {
  const byField = new Map<string, Map<string, number>>();
  const add = (k: string, s: CheckSeverity): void => {
    const i = k.indexOf(':');
    if (i <= 0) return;
    const field = k.slice(0, i);
    const value = k.slice(i + 1);
    let m = byField.get(field);
    if (!m) byField.set(field, (m = new Map()));
    m.set(value, Math.max(m.get(value) ?? 0, SEVERITY_RANK[s] ?? 0));
  };
  if (checkIds && checkIds.length > 0) {
    for (const id of checkIds)
      for (const [k, s] of Object.entries(ctx.findingsByCheck?.[id] ?? {})) add(k, s);
  } else {
    for (const [k, s] of Object.entries(ctx.badges ?? {})) add(k, s);
  }
  return byField;
}

/** Per-row highest severity rank (0 = none) for a flag set. */
export function severityRanks(
  source: QuerySource,
  env: QueryEnv,
  flags: Map<string, Map<string, number>>,
): Uint8Array {
  const n = source.store.length;
  const out = new Uint8Array(n);
  for (const [field, values] of flags) {
    const rf = resolveField(source, field, env);
    if (!rf) continue;
    const col = rf.column;
    if (col.kind === 'cat') {
      const per = col.dict.map((v) => (v === null ? 0 : (values.get(String(v)) ?? 0)));
      for (let i = 0; i < n; i++) {
        const c = col.codes[i]!;
        if (c >= 0 && per[c]! > out[i]!) out[i] = per[c]!;
      }
    } else {
      for (let i = 0; i < n; i++) {
        const v = col.values[i]!;
        if (Number.isNaN(v)) continue;
        const s = values.get(String(v)) ?? 0;
        if (s > out[i]!) out[i] = s;
      }
    }
  }
  return out;
}

function severityColumn(source: QuerySource, env: QueryEnv, asFlag: boolean): Column {
  const ranks = severityRanks(source, env, flagSet(env.context));
  return encodeCat(ranks.length, (i) => {
    const r = ranks[i]!;
    if (asFlag) return r > 0;
    return RANK_SEVERITY[r] ?? null;
  });
}

function ratingColumn(source: QuerySource, env: QueryEnv): Column {
  const ratings = env.context.ratings ?? {};
  const { store } = source;
  const n = store.length;
  if (Object.keys(ratings).length === 0) return constCat(n, null);
  const sheet = store.hasProperty('teamSheet')
    ? (store.column('teamSheet', 'cat') as CatColumn)
    : null;
  const ws = store.hasProperty('workstream')
    ? (store.column('workstream', 'cat') as CatColumn)
    : null;
  const tp = teamProp(store.table);
  const team = tp ? (store.column(tp, 'cat') as CatColumn) : null;
  const cache = new Map<string, Scalar>();
  return encodeCat(n, (i) => {
    const s = sheet ? sheet.dict[sheet.codes[i]!] : undefined;
    const w = ws ? ws.dict[ws.codes[i]!] : undefined;
    const t = team ? team.dict[team.codes[i]!] : undefined;
    const k = `${s}|${w}|${t}`;
    let r = cache.get(k);
    if (r === undefined) {
      r =
        (s !== undefined && w !== undefined ? ratings[`${s}:${w}`] : undefined) ??
        (s !== undefined && t !== undefined ? ratings[`${s}:${t}`] : undefined) ??
        (t !== undefined ? ratings[String(t)] : undefined) ??
        null;
      cache.set(k, r);
    }
    return r;
  });
}

/** Catalogue fields available on a table (excluding check-computed ones unless asked). */
export function fieldsForTable(table: CanonicalTableName, includeComputed = true): FieldDef[] {
  return FIELD_CATALOGUE.filter(
    (f) => f.tables.includes(table) && (includeComputed || !f.computedBy),
  );
}
