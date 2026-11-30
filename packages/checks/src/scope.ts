/**
 * Scope filtering for "Top findings for the current filters": applies filter clauses (semantic field names) to the
 * fact tables of each bundle before the checks run. Clauses on fields a table does not carry do not restrict that
 * table. `flagged` and `rating` clauses depend on check results and are not applied here.
 *
 * @packageDocumentation
 */
import type {
  CanonicalTables,
  DatasetBundle,
  DimTeam,
  FilterClause,
  FilterState,
  Scalar,
} from '@chartmaker/contracts';
import { isoWeekKeyOfSerial, mondayOfIsoWeek, serialToIso } from './util/dates';

type Row = Record<string, unknown>;
type Accessor = (row: Row) => unknown;
type TableName = 'fact_weekly' | 'fact_psr' | 'fact_assignment' | 'fact_history';

const DATE_FIELDS = new Set([
  'plannedStart',
  'plannedFinish',
  'actualStart',
  'actualFinish',
  'remainingStart',
  'remainingFinish',
  'earlyStart',
  'earlyFinish',
  'lateFinish',
  'dataDate',
  'periodStart',
  'periodEnd',
]);

const COLUMN: Record<TableName, Record<string, string>> = {
  fact_weekly: { dataset: 'datasetId', project: 'sourceProject', reportWeek: 'reportIndex' },
  fact_psr: {
    dataset: 'datasetId',
    project: 'ship',
    team: 'code',
    reportWeek: 'reportIndex',
    reportLabel: 'reportWeekLabel',
    planned: 'periodProgress',
    actual: 'periodActual',
    budget: 'budget',
  },
  fact_assignment: {
    dataset: 'datasetId',
    resource: 'resourceId',
    budget: 'budgetHrs',
    remaining: 'remainingHrs',
    totalFloat: 'totalFloatHrs',
  },
  fact_history: {
    dataset: 'datasetId',
    actual: 'actualHrs',
    weekStart: 'periodStart',
    weekEnd: 'periodEnd',
  },
};

/** Normalises a scope argument (clauses or a full filter state) to the enabled clauses. */
export function scopeClauses(scope?: readonly FilterClause[] | FilterState | null): FilterClause[] {
  if (!scope) return [];
  const list = Array.isArray(scope)
    ? [...(scope as readonly FilterClause[])]
    : [
        ...((scope as FilterState).global?.clauses ?? []),
        ...((scope as FilterState).crossFilter ?? []),
      ];
  return list.filter((c) => c.enabled !== false && c.kind !== 'flagged' && c.kind !== 'rating');
}

/** Department of a team code by rule (60x → P600; 6[1-9]x → 6[1-9]00; 6x00 → itself; 7xx → 7100). */
export function departmentOf(team: string): string | null {
  if (/^60\d$/.test(team)) return 'P600';
  if (/^6[1-9]\d$/.test(team)) return `${team.slice(0, 2)}00`;
  if (/^6[1-9]00$/.test(team)) return team;
  if (/^7\d\d$/.test(team)) return '7100';
  return null;
}

function accessor(table: TableName, field: string, teams: Map<string, DimTeam>): Accessor | null {
  const col = COLUMN[table][field];
  if (col) return (r) => r[col];
  if (field === 'family')
    return (r) =>
      typeof r.family === 'string'
        ? r.family
        : (teams.get(String(r.team ?? r.code ?? ''))?.family ??
          String(r.team ?? r.code ?? '').slice(0, 2));
  if (field === 'department')
    return (r) => {
      if (r.department !== undefined) return r.department;
      const code = String(r.team ?? r.code ?? '');
      return teams.get(code)?.department ?? departmentOf(code);
    };
  if (field === 'teamName')
    return (r) => teams.get(String(r.team ?? r.code ?? ''))?.name ?? r.description ?? null;
  const wbs = /^wbsL([1-6])$/.exec(field);
  if (wbs && table === 'fact_assignment')
    return (r) => (r.wbsLevels as string[] | undefined)?.[Number(wbs[1]) - 1] ?? null;
  if (field === 'isoWeek' && table === 'fact_assignment') return null;
  return (r) => (field in r ? r[field] : undefined);
}

function asIso(field: string, v: unknown): string | null {
  if (v === null || v === undefined) return null;
  if (typeof v === 'number' && DATE_FIELDS.has(field)) return serialToIso(v);
  return String(v);
}

function eq(a: unknown, b: Scalar): boolean {
  if (b === null) return a === null || a === undefined || a === '';
  if (typeof b === 'number') return Number(a) === b;
  return String(a).toLowerCase() === String(b).toLowerCase();
}

function quarterOf(isoWeek: string): string | null {
  const mon = mondayOfIsoWeek(isoWeek);
  if (mon === null) return null;
  const thu = serialToIso(mon + 3);
  return `${thu.slice(0, 4)}-Q${Math.floor((Number(thu.slice(5, 7)) - 1) / 3) + 1}`;
}

/** Predicate of one clause for one table; `null` when the clause does not apply to the table. */
function predicate(
  c: FilterClause,
  table: TableName,
  rows: readonly Row[],
  teams: Map<string, DimTeam>,
): ((r: Row) => boolean) | null {
  switch (c.kind) {
    case 'values': {
      const a = accessor(table, c.field, teams);
      if (!a || !rows.some((r) => a(r) !== undefined)) return null;
      return (r) => {
        const hit = c.values.some((v) => eq(a(r), v));
        return c.mode === 'include' ? hit : !hit;
      };
    }
    case 'range': {
      const a = accessor(table, c.field, teams);
      if (!a || !rows.some((r) => a(r) !== undefined)) return null;
      return (r) => {
        const v = a(r);
        if (v === null || v === undefined || v === '') return c.includeNull === true;
        const n = Number(v);
        if (c.min !== undefined && (c.includeMin === false ? n <= c.min : n < c.min)) return false;
        if (c.max !== undefined && (c.includeMax === false ? n >= c.max : n > c.max)) return false;
        return true;
      };
    }
    case 'dateRange': {
      const a = accessor(table, c.field, teams);
      if (!a || !rows.some((r) => a(r) !== undefined)) return null;
      return (r) => {
        const v = asIso(c.field, a(r));
        if (v === null) return c.includeNull === true;
        return (c.from === undefined || v >= c.from) && (c.to === undefined || v <= c.to);
      };
    }
    case 'weekRange': {
      if (c.preset === 'all') return null;
      const field = c.field ?? 'isoWeek';
      const base = accessor(table, field, teams);
      const a: Accessor | null =
        table === 'fact_assignment' || !base
          ? null
          : table === 'fact_history' && field === 'isoWeek'
            ? (r) => r.isoWeek ?? isoWeekKeyOfSerial(Number(r.periodStart))
            : base;
      if (!a || !rows.some((r) => a(r) !== undefined)) return null;
      const weeks = rows.map((r) => String(a(r))).filter((w) => /^\d{4}-W\d{2}$/.test(w));
      const latest = weeks.reduce((m, w) => (w > m ? w : m), '');
      const anchor =
        c.anchor && c.anchor !== 'latestWeek' && c.anchor !== 'dataDate' ? c.anchor : latest;
      const anchorMon = mondayOfIsoWeek(anchor);
      return (r) => {
        const w = String(a(r));
        if (c.preset === 'custom')
          return (c.from === undefined || w >= c.from) && (c.to === undefined || w <= c.to);
        if (c.preset === 'quarter') return quarterOf(w) === c.quarter;
        if (anchorMon === null) return true;
        const mon = mondayOfIsoWeek(w);
        if (mon === null) return false;
        if (c.preset === 'ytd') return w.slice(0, 4) === anchor.slice(0, 4) && w <= anchor;
        const n = Math.max(1, c.n ?? 4);
        return mon <= anchorMon && mon > anchorMon - 7 * n;
      };
    }
    case 'reportWeekRange': {
      if (table !== 'fact_weekly' && table !== 'fact_psr') return null;
      return (r) => Number(r.reportIndex) >= c.from && Number(r.reportIndex) <= c.to;
    }
    case 'text': {
      const a = accessor(table, c.field, teams);
      if (!a || !rows.some((r) => a(r) !== undefined)) return null;
      const needle = c.text.toLowerCase();
      return (r) => {
        const v = String(a(r) ?? '').toLowerCase();
        return c.match === 'equals'
          ? v === needle
          : c.match === 'startsWith'
            ? v.startsWith(needle)
            : v.includes(needle);
      };
    }
    case 'tree': {
      const pathOf: (r: Row) => string[] =
        c.tree === 'wbs'
          ? (r) => (r.wbsLevels as string[] | undefined) ?? []
          : (r) => {
              const team = String(r.team ?? r.code ?? '');
              const d = teams.get(team);
              const dept =
                (r.department as string | null | undefined) ??
                d?.department ??
                departmentOf(team) ??
                '';
              const fam = (r.family as string | undefined) ?? d?.family ?? team.slice(0, 2);
              return [dept ?? '', fam, team, String(r.subTeam ?? '')];
            };
      if (c.tree === 'wbs' && table !== 'fact_assignment') return null;
      const inc = c.selections.filter((s) => (s.mode ?? 'include') === 'include');
      const exc = c.selections.filter((s) => s.mode === 'exclude');
      const under = (p: string[], sel: string[]): boolean => sel.every((x, i) => p[i] === x);
      return (r) => {
        const p = pathOf(r);
        return (
          (inc.length === 0 || inc.some((s) => under(p, s.path))) &&
          !exc.some((s) => under(p, s.path))
        );
      };
    }
    default:
      return null;
  }
}

/**
 * Returns bundles whose fact tables keep only the rows matching every clause (dimension tables and structure facts
 * are kept). Without clauses the input is returned unchanged.
 */
export function applyScope(
  bundles: readonly DatasetBundle[],
  clauses: readonly FilterClause[],
): DatasetBundle[] {
  if (clauses.length === 0) return [...bundles];
  const teams = new Map<string, DimTeam>();
  for (const b of bundles)
    for (const t of b.tables.dim_team ?? []) if (!teams.has(t.code)) teams.set(t.code, t);
  return bundles.map((b) => {
    const tables: CanonicalTables = { ...b.tables };
    for (const name of ['fact_weekly', 'fact_psr', 'fact_assignment', 'fact_history'] as const) {
      const rows = b.tables[name] as Row[] | undefined;
      if (!rows || rows.length === 0) continue;
      const preds = clauses
        .map((c) => predicate(c, name, rows, teams))
        .filter((p): p is (r: Row) => boolean => p !== null);
      if (preds.length === 0) continue;
      (tables as unknown as Record<string, unknown>)[name] = rows.filter((r) =>
        preds.every((p) => p(r)),
      );
    }
    return { ...b, tables };
  });
}
