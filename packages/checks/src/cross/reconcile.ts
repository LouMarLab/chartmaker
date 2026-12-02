/**
 * X-07 "Same data date, different content": two P6 sources that claim the same data date (e.g. the Rebalancing
 * workbook's `P6_Data` / `P6_History` and the Queries export's `Query2` / `Query3`) compared row by row, plus the
 * diff table behind its "Show me" (`reconcileTable`, also served by the worker).
 *
 * @packageDocumentation
 */
import type {
  DatasetBundle,
  FactAssignment,
  FactHistory,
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
export type ReconcileTable = 'fact_assignment' | 'fact_history';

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
  /** Numeric fields compared (display name → accessor). */
  numbers: [string, string, (r: R) => number][];
  /** Text fields compared. */
  texts: [string, string, (r: R) => string][];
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
  const main = spec.numbers[0]![2];
  let totalA = 0;
  let totalB = 0;
  for (const r of a) totalA += main(r);
  for (const r of b) totalB += main(r);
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
      if (Math.abs(get(x) - get(y)) > tolerance) {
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
  const columns: ReconcileColumn[] = [
    { name: 'key', label: table === 'fact_assignment' ? 'taskrsrc_id' : 'Project · period start · team', type: 'string' },
    { name: 'team', label: 'Team', type: 'string' },
    { name: 'project', label: 'Project', type: 'string' },
    { name: 'label', label: table === 'fact_assignment' ? 'Activity' : 'Period start', type: 'string' },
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
    },
    columns,
    rows: out.map((o) => o.r),
    sourceRefs: out.map((o) => o.ref),
  };
}

/**
 * Row-by-row comparison of one P6 table between two datasets: assignments by `taskrsrc_id` (Remaining, Budget,
 * Actual, Status), history by project + period start + team (Actual Hrs, Activities Worked). Numbers differing by
 * more than `tolerance` hours count as different.
 */
export function reconcileTable(
  a: DatasetBundle,
  b: DatasetBundle,
  table: ReconcileTable,
  tolerance = 0.01,
): ReconcileResult {
  return table === 'fact_assignment'
    ? reconcileRows(table, a.tables.fact_assignment ?? [], b.tables.fact_assignment ?? [], ASG, tolerance)
    : reconcileRows(table, a.tables.fact_history ?? [], b.tables.fact_history ?? [], HIST, tolerance);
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
