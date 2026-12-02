/**
 * X-07 "Same data date, different content": two P6 sources that claim the same data date (e.g. the Rebalancing
 * workbook's `P6_Data` / `P6_History` and the Queries export's `Query2` / `Query3`) compared row by row, plus the
 * diff table behind its "Show me" (`reconcileTable`, also served by the worker).
 *
 * The same row-by-row comparison backs the "Reconcile datasets" page for every table with a stable key
 * ({@link RECONCILE_KEYS}): P6 assignments, P6 history, the PvA weekly facts and the PSR long table, with a breakdown
 * by team and by project ({@link reconcileBreakdown}).
 *
 * @packageDocumentation
 */
import type {
  DatasetBundle,
  FactAssignment,
  FactHistory,
  FactPsr,
  FactWeekly,
  Finding,
  Scalar,
  SourceRef,
} from '@chartmaker/contracts';
import { defineCheck, sev, th } from '../define';
import type { CheckContext } from '../types';
import {
  asgBundles,
  comparable,
  consecutivePairs,
  dataDateOf,
  histBundles,
  ids,
} from '../util/bundles';
import { serialToIso } from '../util/dates';
import { fmtHours } from '../util/format';
import { makeFinding, makeResult, notEnoughData, numT, valuesClause } from '../util/result';
import { compareCodes } from '../util/stats';

/** Which canonical table a reconciliation compares. */
export type ReconcileTable = 'fact_assignment' | 'fact_history' | 'fact_weekly' | 'fact_psr';

/** The key that joins two datasets' rows, per table (shown on the Reconcile page). */
export const RECONCILE_KEYS: Record<ReconcileTable, { table: string; key: string; fields: string }> = {
  fact_assignment: { table: 'P6 assignments', key: 'taskrsrc_id (one row per resource assignment)', fields: 'Remaining, Budget and Actual Hrs; Status' },
  fact_history: { table: 'P6 weekly history', key: 'project + period start + team', fields: 'Actual Hrs, Activities Worked' },
  fact_weekly: { table: 'Planned vs Actual weekly hours', key: 'source + hull as found + team + report index', fields: 'Planned and Actual Hrs' },
  fact_psr: { table: 'PSR long table', key: 'report index + ship + node (category / group / code) + class', fields: 'Budget, Period Actual, Period Progress, Overall Actual, Overall Progress' },
};

/** One column of a reconciliation table. */
export interface ReconcileColumn {
  /** Column name in {@link ReconcileResult.rows}. */
  name: string;
  /** Header label. */
  label: string;
  /** Value type. */
  type: 'string' | 'number';
}

/** Totals of a reconciliation (the numbers behind the X-07 finding). */
export interface ReconcileSummary {
  /** Keys only in A. */
  onlyInA: number;
  /** Keys only in B. */
  onlyInB: number;
  /** Keys in both. */
  common: number;
  /** Common keys whose value differs, per compared field (`Remaining Hrs` → 498). */
  differing: Record<string, number>;
  /** Common keys with at least one difference. */
  changedKeys: number;
  /** Total of the main hours field in A and B (remaining for assignments, actual for history). */
  totalA: number;
  /** Total in B. */
  totalB: number;
  /** Rows of A whose key repeats (the later row is ignored). */
  duplicateKeysA: number;
  /** Rows of B whose key repeats. */
  duplicateKeysB: number;
  /** Σ of every compared numeric field over all rows of A and of B (display label → totals). */
  totals: Record<string, { a: number; b: number }>;
}

/** A reconciliation of one table between two datasets: summary, columns and one row per differing key. */
export interface ReconcileResult {
  table: ReconcileTable;
  summary: ReconcileSummary;
  columns: ReconcileColumn[];
  /** Differing keys, sorted by team, project, key. */
  rows: Record<string, Scalar>[];
  /** Source rows of B (or A for keys only in A) for the differing keys, in row order. */
  sourceRefs: SourceRef[];
}

interface Spec<R> {
  key(r: R): string;
  team(r: R): string;
  project(r: R): string;
  label(r: R): string;
  /** Numeric fields compared (display name → accessor; `null` = blank). The first is the main hours field. */
  numbers: [string, string, (r: R) => number | null][];
  /** Text fields compared. */
  texts: [string, string, (r: R) => string | null][];
  /** The hours field totalled in the summary (first numeric field). */
  ref(r: R): SourceRef;
}

const ASG: Spec<FactAssignment> = {
  key: (r) => String(r.taskrsrcId),
  team: (r) => r.team,
  project: (r) => r.project,
  label: (r) => r.activityName,
  numbers: [
    ['Remaining Hrs', 'remaining', (r) => r.remainingHrs],
    ['Budget Hrs', 'budget', (r) => r.budgetHrs],
    ['Actual Hrs', 'actual', (r) => r.actualHrs],
  ],
  texts: [['Status', 'status', (r) => r.status]],
  ref: (r) => r.sourceRef,
};

const HIST: Spec<FactHistory> = {
  key: (r) => `${r.project} · ${serialToIso(r.periodStart)} · ${r.team}`,
  team: (r) => r.team,
  project: (r) => r.project,
  label: (r) => serialToIso(r.periodStart),
  numbers: [
    ['Actual Hrs', 'actual', (r) => r.actualHrs],
    ['Activities Worked', 'activities', (r) => r.activitiesWorked],
  ],
  texts: [],
  ref: (r) => r.sourceRef,
};

const WEEKLY: Spec<FactWeekly> = {
  key: (r) => `${r.source} · ${r.sourceProject} · ${r.team} · R${r.reportIndex}`,
  team: (r) => r.team,
  project: (r) => r.hull,
  label: (r) => `${r.isoWeek} (report ${r.reportIndex})`,
  numbers: [
    ['Planned Hrs', 'planned', (r) => r.planned],
    ['Actual Hrs', 'actual', (r) => r.actual],
  ],
  texts: [],
  ref: (r) => r.sourceRef,
};

const PSR: Spec<FactPsr> = {
  key: (r) => `R${r.reportIndex} · ${r.ship} · ${r.nodeKey} · ${r.class ?? ''}`,
  team: (r) => r.code ?? '',
  project: (r) => r.hull ?? r.ship,
  label: (r) => `Report ${r.reportIndex} · ${r.description ?? r.category ?? r.level}`,
  numbers: [
    ['Budget', 'budget', (r) => r.budget],
    ['Period Actual', 'periodActual', (r) => r.periodActual],
    ['Period Progress', 'periodProgress', (r) => r.periodProgress],
    ['Overall Actual', 'overallActual', (r) => r.overallActual],
    ['Overall Progress', 'overallProgress', (r) => r.overallProgress],
  ],
  texts: [],
  ref: (r) => r.sourceRef,
};

/** Two numbers differ: one blank and the other not, or more than `tolerance` apart. */
function numDiffers(x: number | null, y: number | null, tolerance: number): boolean {
  if (x === null || y === null) return x !== y;
  return Math.abs(x - y) > tolerance;
}

function keyed<R>(rows: readonly R[], spec: Spec<R>): { map: Map<string, R>; dups: number } {
  const map = new Map<string, R>();
  let dups = 0;
  for (const r of rows) {
    const k = spec.key(r);
    if (map.has(k)) dups++;
    else map.set(k, r);
  }
  return { map, dups };
}

function reconcileRows<R>(
  table: ReconcileTable,
  a: readonly R[],
  b: readonly R[],
  spec: Spec<R>,
  tolerance: number,
): ReconcileResult {
  const A = keyed(a, spec);
  const B = keyed(b, spec);
  const differing: Record<string, number> = {};
  for (const [label] of [...spec.numbers, ...spec.texts]) differing[label] = 0;
  const totals: Record<string, { a: number; b: number }> = {};
  for (const [label, , get] of spec.numbers) {
    let ta = 0;
    let tb = 0;
    for (const r of a) ta += get(r) ?? 0;
    for (const r of b) tb += get(r) ?? 0;
    totals[label] = { a: ta, b: tb };
  }
  const { a: totalA, b: totalB } = totals[spec.numbers[0]![0]]!;
  const out: { r: Record<string, Scalar>; team: string; project: string; key: string; ref: SourceRef }[] = [];
  let onlyInA = 0;
  let onlyInB = 0;
  let common = 0;
  let changedKeys = 0;
  const row = (k: string, x: R | undefined, y: R | undefined, change: string, fields: string[]): void => {
    const r0 = (y ?? x)!;
    const r: Record<string, Scalar> = {
      key: k,
      team: spec.team(r0),
      project: spec.project(r0),
      label: spec.label(r0),
      change,
      fields: fields.join(', '),
    };
    for (const [, name, get] of spec.texts) {
      r[`${name}A`] = x ? get(x) : null;
      r[`${name}B`] = y ? get(y) : null;
    }
    for (const [, name, get] of spec.numbers) {
      const va = x ? get(x) : null;
      const vb = y ? get(y) : null;
      r[`${name}A`] = va;
      r[`${name}B`] = vb;
      r[`${name}Delta`] = (vb ?? 0) - (va ?? 0);
    }
    out.push({ r, team: String(r.team), project: String(r.project), key: k, ref: spec.ref(r0) });
  };
  for (const [k, x] of A.map) {
    const y = B.map.get(k);
    if (!y) {
      onlyInA++;
      row(k, x, undefined, 'only in A', []);
      continue;
    }
    common++;
    const fields: string[] = [];
    for (const [label, , get] of spec.numbers)
      if (numDiffers(get(x), get(y), tolerance)) {
        differing[label]!++;
        fields.push(label);
      }
    for (const [label, , get] of spec.texts)
      if (get(x) !== get(y)) {
        differing[label]!++;
        fields.push(label);
      }
    if (fields.length) {
      changedKeys++;
      row(k, x, y, 'changed', fields);
    }
  }
  for (const [k, y] of B.map)
    if (!A.map.has(k)) {
      onlyInB++;
      row(k, undefined, y, 'only in B', []);
    }
  out.sort(
    (p, q) =>
      compareCodes(p.team, q.team) ||
      (p.project < q.project ? -1 : p.project > q.project ? 1 : 0) ||
      compareCodes(p.key, q.key),
  );
  const keyLabel: Record<ReconcileTable, [string, string]> = {
    fact_assignment: ['taskrsrc_id', 'Activity'],
    fact_history: ['Project · period start · team', 'Period start'],
    fact_weekly: ['Source · hull · team · report', 'Week'],
    fact_psr: ['Report · ship · node · class', 'Item'],
  };
  const columns: ReconcileColumn[] = [
    { name: 'key', label: keyLabel[table][0], type: 'string' },
    { name: 'team', label: table === 'fact_psr' ? 'Code' : 'Team', type: 'string' },
    { name: 'project', label: table === 'fact_psr' ? 'Ship' : table === 'fact_weekly' ? 'Hull' : 'Project', type: 'string' },
    { name: 'label', label: keyLabel[table][1], type: 'string' },
    { name: 'change', label: 'Change', type: 'string' },
    { name: 'fields', label: 'Fields that differ', type: 'string' },
  ];
  for (const [label, name] of spec.texts)
    columns.push(
      { name: `${name}A`, label: `${label} (A)`, type: 'string' },
      { name: `${name}B`, label: `${label} (B)`, type: 'string' },
    );
  for (const [label, name] of spec.numbers)
    columns.push(
      { name: `${name}A`, label: `${label} (A)`, type: 'number' },
      { name: `${name}B`, label: `${label} (B)`, type: 'number' },
      { name: `${name}Delta`, label: `Δ ${label} (B − A)`, type: 'number' },
    );
  return {
    table,
    summary: {
      onlyInA,
      onlyInB,
      common,
      differing,
      changedKeys,
      totalA,
      totalB,
      duplicateKeysA: A.dups,
      duplicateKeysB: B.dups,
      totals,
    },
    columns,
    rows: out.map((o) => o.r),
    sourceRefs: out.map((o) => o.ref),
  };
}

/**
 * Row-by-row comparison of one table between two datasets ({@link RECONCILE_KEYS}): assignments by `taskrsrc_id`
 * (Remaining, Budget, Actual, Status), history by project + period start + team (Actual Hrs, Activities Worked), PvA
 * weekly facts by source + hull + team + report (Planned, Actual) and the PSR table by report + ship + node + class.
 * Numbers differing by more than `tolerance` hours count as different; a blank against a number differs.
 */
export function reconcileTable(
  a: DatasetBundle,
  b: DatasetBundle,
  table: ReconcileTable,
  tolerance = 0.01,
): ReconcileResult {
  switch (table) {
    case 'fact_assignment':
      return reconcileRows(table, a.tables.fact_assignment ?? [], b.tables.fact_assignment ?? [], ASG, tolerance);
    case 'fact_history':
      return reconcileRows(table, a.tables.fact_history ?? [], b.tables.fact_history ?? [], HIST, tolerance);
    case 'fact_weekly':
      return reconcileRows(table, a.tables.fact_weekly ?? [], b.tables.fact_weekly ?? [], WEEKLY, tolerance);
    case 'fact_psr':
      return reconcileRows(table, a.tables.fact_psr ?? [], b.tables.fact_psr ?? [], PSR, tolerance);
  }
}

/** One group (team or project) of a reconciliation breakdown. */
export interface ReconcileGroup {
  /** Team code or project (`''` when the rows have none, e.g. PSR category rows). */
  key: string;
  /** Keys only in A. */
  onlyInA: number;
  /** Keys only in B. */
  onlyInB: number;
  /** Keys in both with at least one difference. */
  changed: number;
  /** Σ (B − A) per numeric column name (`remaining`, `budget`, …) over the group's differing rows. */
  deltas: Record<string, number>;
}

/** Breakdown of a reconciliation by team and by project (computed from its differing rows). */
export interface ReconcileBreakdown {
  byTeam: ReconcileGroup[];
  byProject: ReconcileGroup[];
}

/**
 * Groups the differing rows of a reconciliation by team and by project: rows only in A / only in B / changed, and
 * the B − A delta of every numeric field. Groups are sorted by code (teams numerically, `755 < 6100`).
 */
export function reconcileBreakdown(r: ReconcileResult): ReconcileBreakdown {
  const deltaCols = r.columns.filter((c) => c.name.endsWith('Delta')).map((c) => c.name.slice(0, -'Delta'.length));
  const group = (field: 'team' | 'project'): ReconcileGroup[] => {
    const m = new Map<string, ReconcileGroup>();
    for (const row of r.rows) {
      const k = String(row[field] ?? '');
      let g = m.get(k);
      if (!g) {
        g = { key: k, onlyInA: 0, onlyInB: 0, changed: 0, deltas: Object.fromEntries(deltaCols.map((c) => [c, 0])) };
        m.set(k, g);
      }
      if (row.change === 'only in A') g.onlyInA++;
      else if (row.change === 'only in B') g.onlyInB++;
      else g.changed++;
      for (const c of deltaCols) g.deltas[c]! += Number(row[`${c}Delta`] ?? 0);
    }
    return [...m.values()].sort((x, y) => compareCodes(x.key, y.key));
  };
  return { byTeam: group('team'), byProject: group('project') };
}

/** Data date of a history bundle: its own, else that of an assignment upload from the same file. */
function histDate(h: DatasetBundle, asg: readonly DatasetBundle[]): string {
  return (
    dataDateOf(h) ||
    dataDateOf(asg.find((a) => a.meta.fileName === h.meta.fileName) ?? h)
  );
}

/** X-07 Same data date, different content. */
export const X07 = defineCheck(
  {
    id: 'X-07',
    name: 'Same data date, different content',
    datasets: ['p6-assignments', 'p6-history', 'rebalancing-workbook'],
    description:
      'Two P6 sources with the same data date (e.g. the Rebalancing workbook’s P6_Data and the Queries export’s ' +
      'Query2) compared row by row: assignments or history rows only in one of them, and values that differ.',
    logic:
      'Consecutive P6 sources (by data date; at an equal date a raw pull before the Rebalancing workbook built on it, ' +
      'then upload time) with equal data dates: assignments joined on taskrsrc_id (Remaining, Budget, Actual Hrs ' +
      'differing by more than {tolerance} h; Status), history on project + period start + team (Actual Hrs, ' +
      'Activities Worked). Any key on one side only or any differing value → Review for the pair; each team with ' +
      'differences → Info.',
    thresholds: [
      th('tolerance', 'Tolerance', 0.01, 'hours', {
        min: 0,
        max: 1000,
        description: 'Hours differences up to this are equal (P6 exports carry two decimals).',
      }),
    ],
    severityRules: [
      sev('review', 'two sources with one data date differ in any row'),
      sev('info', 'a team with differing rows'),
    ],
    entity: 'dataset',
    showMeChartPresetId: 'x.reconcile.table',
  },
  (ctx: CheckContext, def) => {
    const t = ctx.thresholds;
    const tol = numT(t, 'tolerance', 0.01);
    const asg = comparable(ctx, asgBundles);
    const hist = comparable(ctx, histBundles);
    if (asg.length < 2 && hist.length < 2)
      return notEnoughData(
        def,
        t,
        'needs two P6 sources (e.g. the Rebalancing workbook and the Queries export) to compare',
      );
    const findings: Finding[] = [];
    const counts: Record<string, number> = { pairsCompared: 0 };
    const used = new Set<DatasetBundle>();
    for (const table of ['fact_assignment', 'fact_history'] as const) {
      const list = table === 'fact_assignment' ? asg : hist;
      const date = (b: DatasetBundle): string =>
        table === 'fact_assignment' ? dataDateOf(b) : histDate(b, asg);
      for (const [a, b] of consecutivePairs(list)) {
        const d = date(a);
        if (!d || d !== date(b)) continue;
        counts.pairsCompared!++;
        used.add(a).add(b);
        if (
          a.meta.contentHash !== undefined &&
          a.meta.contentHash === b.meta.contentHash
        )
          continue;
        const rec = reconcileTable(a, b, table, tol);
        const s = rec.summary;
        if (s.onlyInA + s.onlyInB + s.changedKeys === 0) continue;
        const what = table === 'fact_assignment' ? 'assignment' : 'history row';
        const total = table === 'fact_assignment' ? 'remaining' : 'actual';
        const pre = table === 'fact_assignment' ? 'asg' : 'hist';
        for (const [k, v] of Object.entries(s.differing)) counts[`${pre}:${k}`] = v;
        counts[`${pre}:onlyInA`] = s.onlyInA;
        counts[`${pre}:onlyInB`] = s.onlyInB;
        counts[`${pre}:common`] = s.common;
        const delta = s.totalB - s.totalA;
        const diffText = Object.entries(s.differing)
          .map(([k, v]) => `${v.toLocaleString('en-US')} in ${k}`)
          .join(', ');
        const datasetClause = valuesClause('dataset', [a.meta.id, b.meta.id]);
        const values: Record<string, Scalar> = {
          dataDate: d,
          datasetA: a.meta.name,
          datasetB: b.meta.name,
          datasetAId: a.meta.id,
          datasetBId: b.meta.id,
          table,
          onlyInA: s.onlyInA,
          onlyInB: s.onlyInB,
          common: s.common,
          changedKeys: s.changedKeys,
        };
        for (const [k, v] of Object.entries(s.differing)) values[`differing: ${k}`] = v;
        values[`${total}A`] = s.totalA;
        values[`${total}B`] = s.totalB;
        values[`${total}Delta`] = delta;
        findings.push(
          makeFinding(def, t, {
            key: `${pre}:${a.meta.id}~${b.meta.id}`,
            label: `${a.meta.name} vs ${b.meta.name}`,
            severity: 'review',
            message:
              `${a.meta.name} (A) and ${b.meta.name} (B) share the data date ${d} but differ: ` +
              `${s.onlyInA.toLocaleString('en-US')} ${what}(s) only in A, ${s.onlyInB.toLocaleString('en-US')} only in B; ` +
              `of ${s.common.toLocaleString('en-US')} in both, ${diffText}. Total ${total} ${fmtHours(s.totalA)} h vs ` +
              `${fmtHours(s.totalB)} h (B − A ${delta >= 0 ? '+' : ''}${fmtHours(delta)} h). Decide which source is current before using either.`,
            values,
            hours: Math.abs(delta),
            sourceRefs: rec.sourceRefs,
            filter: [datasetClause],
          }),
        );
        // Per team: where the differences sit.
        const byTeam = new Map<string, { rows: number; delta: number; refs: SourceRef[] }>();
        rec.rows.forEach((r, i) => {
          const team = String(r.team);
          const g = byTeam.get(team) ?? { rows: 0, delta: 0, refs: [] };
          g.rows++;
          g.delta += Number(r[`${table === 'fact_assignment' ? 'remaining' : 'actual'}Delta`] ?? 0);
          g.refs.push(rec.sourceRefs[i]!);
          byTeam.set(team, g);
        });
        for (const [team, g] of [...byTeam.entries()].sort((x, y) => compareCodes(x[0], y[0])))
          findings.push(
            makeFinding(def, t, {
              key: `${pre}:${a.meta.id}~${b.meta.id}:${team}`,
              kind: 'team',
              label: `Team ${team}`,
              severity: 'info',
              message: `Team ${team}: ${g.rows.toLocaleString('en-US')} ${what}(s) differ between ${a.meta.name} and ${b.meta.name} (same data date ${d}); ${total} B − A ${g.delta >= 0 ? '+' : ''}${fmtHours(g.delta)} h.`,
              values: { rows: g.rows, [`${total}Delta`]: g.delta, datasetA: a.meta.name, datasetB: b.meta.name },
              hours: Math.abs(g.delta),
              sourceRefs: g.refs,
              filter: [datasetClause, valuesClause('team', [team])],
            }),
          );
      }
    }
    if (counts.pairsCompared === 0)
      return notEnoughData(def, t, 'no two P6 sources share a data date');
    return makeResult(def, t, findings, { datasetIds: ids([...used]), counts });
  },
);
