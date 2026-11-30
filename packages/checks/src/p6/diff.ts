/**
 * Checks comparing two uploads of P6 assignments (previous → current, by upload time): P6-26, P6-27, P6-28.
 *
 * @packageDocumentation
 */
import type {
  CheckDefinition,
  CheckResult,
  DatasetBundle,
  FactAssignment,
  Finding,
} from '@chartmaker/contracts';
import { defineCheck, sev, th } from '../define';
import type { CheckContext } from '../types';
import { asgBundles, asgRows, chronological } from '../util/bundles';
import { day, serialToIso } from '../util/dates';
import { fmtHours } from '../util/format';
import { makeFinding, makeResult, notEnoughData, numT } from '../util/result';
import { compareCodes, median } from '../util/stats';
import { HOURS_EPS, planStartOf, rowsText, teamFilter } from './common';

/** Consecutive pairs of assignment uploads, oldest first. */
export function assignmentPairs(ctx: CheckContext): [DatasetBundle, DatasetBundle][] {
  const list = chronological(asgBundles(ctx));
  const out: [DatasetBundle, DatasetBundle][] = [];
  for (let i = 1; i < list.length; i++) out.push([list[i - 1]!, list[i]!]);
  return out;
}

function noPair(def: CheckDefinition, ctx: CheckContext): CheckResult {
  return notEnoughData(def, ctx.thresholds, 'needs two uploads of P6 assignments to compare');
}

function joined(a: DatasetBundle, b: DatasetBundle): [FactAssignment, FactAssignment][] {
  const prev = new Map<number, FactAssignment>();
  for (const r of asgRows(a)) prev.set(r.taskrsrcId, r);
  const out: [FactAssignment, FactAssignment][] = [];
  for (const r of asgRows(b)) {
    const p = prev.get(r.taskrsrcId);
    if (p) out.push([p, r]);
  }
  return out;
}

function sameDataDate(a: DatasetBundle, b: DatasetBundle): boolean {
  return planStartOf(asgRows(a)) === planStartOf(asgRows(b));
}

/** P6-26 Late Finish / float shift between uploads. */
export const P626 = defineCheck(
  {
    id: 'P6-26',
    name: 'Late Finish / float shift between uploads',
    datasets: ['p6-assignments'],
    description:
      'Late Finish and Total Float changes between two pulls with the same data date (constraint changes).',
    logic:
      'Per taskrsrc_id present in both pulls with equal data dates: Late Finish shift (days) and Total Float change ' +
      '(hours); hulls with rows whose Late Finish moved by at least {minDays} days are reported.',
    thresholds: [th('minDays', 'Late Finish shift at least', 7, 'days', { min: 0, max: 3650 })],
    severityRules: [sev('info', 'hull with Late Finish shifts ≥ {minDays} days')],
    entity: 'hull',
    showMeChartPresetId: 'x.diff.table',
  },
  (ctx, def) => {
    const t = ctx.thresholds;
    const pairs = assignmentPairs(ctx).filter(([a, b]) => sameDataDate(a, b));
    if (pairs.length === 0) return noPair(def, ctx);
    const minDays = numT(t, 'minDays', 7);
    const findings: Finding[] = [];
    const counts: Record<string, number> = {
      lateFinishChanged: 0,
      floatChanged: 0,
      medianLateFinishShiftDays: 0,
      medianFloatChangeHrs: 0,
    };
    for (const [a, b] of pairs) {
      const lf: number[] = [];
      const fl: number[] = [];
      const byHull = new Map<string, { n: number; max: number; rows: FactAssignment[] }>();
      for (const [p, c] of joined(a, b)) {
        if (p.lateFinish !== null && c.lateFinish !== null && p.lateFinish !== c.lateFinish) {
          const d = c.lateFinish - p.lateFinish;
          lf.push(d);
          if (Math.abs(d) >= minDays) {
            const h = byHull.get(c.project) ?? { n: 0, max: 0, rows: [] };
            h.n++;
            h.max = Math.max(h.max, c.lateFinish);
            h.rows.push(c);
            byHull.set(c.project, h);
          }
        }
        if (
          p.totalFloatHrs !== null &&
          c.totalFloatHrs !== null &&
          p.totalFloatHrs !== c.totalFloatHrs
        )
          fl.push(c.totalFloatHrs - p.totalFloatHrs);
      }
      counts.lateFinishChanged! += lf.length;
      counts.floatChanged! += fl.length;
      counts.medianLateFinishShiftDays = median(lf) ?? 0;
      counts.medianFloatChangeHrs = median(fl) ?? 0;
      for (const [hull, h] of [...byHull.entries()].sort((x, y) => compareCodes(x[0], y[0])))
        findings.push(
          makeFinding(def, t, {
            key: `${hull}`,
            label: hull,
            datasetId: b.meta.id,
            severity: 'info',
            message: `${hull}: ${rowsText(h.n)} moved their Late Finish by ${minDays}+ days between ${a.meta.name} and ${b.meta.name} with the same data date (latest Late Finish now ${serialToIso(h.max)}) – constraint changes.`,
            values: { rows: h.n },
            sourceRefs: h.rows.map((r) => r.sourceRef),
            filter: [],
          }),
        );
    }
    return makeResult(def, t, findings, {
      datasetIds: pairs.flatMap(([a, b]) => [a.meta.id, b.meta.id]),
      counts,
    });
  },
);

/** P6-27 Renamed activities between uploads. */
export const P627 = defineCheck(
  {
    id: 'P6-27',
    name: 'Renamed activities between uploads',
    datasets: ['p6-assignments'],
    description: 'Same taskrsrc_id with a different Activity Name in the next pull.',
    logic: 'Per taskrsrc_id present in both pulls: Activity Name differs; reported per team.',
    thresholds: [],
    severityRules: [sev('info', 'any renamed activity')],
    entity: 'team',
    showMeChartPresetId: 'x.diff.table',
  },
  (ctx, def) => {
    const t = ctx.thresholds;
    const pairs = assignmentPairs(ctx);
    if (pairs.length === 0) return noPair(def, ctx);
    const findings: Finding[] = [];
    let renamed = 0;
    for (const [a, b] of pairs) {
      const byTeam = new Map<string, FactAssignment[]>();
      for (const [p, c] of joined(a, b))
        if (p.activityName !== c.activityName)
          byTeam.set(c.team, [...(byTeam.get(c.team) ?? []), c]);
      for (const [team, rows] of [...byTeam.entries()].sort((x, y) => compareCodes(x[0], y[0]))) {
        renamed += rows.length;
        findings.push(
          makeFinding(def, t, {
            key: team,
            label: `Team ${team}`,
            datasetId: b.meta.id,
            severity: 'info',
            message: `Team ${team}: ${rowsText(rows.length)} were renamed between ${a.meta.name} and ${b.meta.name}.`,
            values: { rows: rows.length },
            sourceRefs: rows.map((r) => r.sourceRef),
            filter: teamFilter(team),
          }),
        );
      }
    }
    return makeResult(def, t, findings, {
      datasetIds: pairs.flatMap(([a, b]) => [a.meta.id, b.meta.id]),
      counts: { renamed },
      value: renamed,
    });
  },
);

const STATUS_RANK: Record<string, number> = { 'Not Started': 0, 'In Progress': 1, Completed: 2 };

/** P6-28 Progress without a data-date change. */
export const P628 = defineCheck(
  {
    id: 'P6-28',
    name: 'Progress without a data-date change',
    datasets: ['p6-assignments'],
    description:
      'Status or hours changed between two pulls whose data dates are equal; status regressions.',
    logic:
      'Per taskrsrc_id in two pulls with the same data date: status changes and actual/remaining changes (Review); ' +
      'status regressions (Completed → In Progress → Not Started) are High.',
    thresholds: [],
    severityRules: [
      sev('high', 'status regression'),
      sev('review', 'progress with the data date unchanged'),
    ],
    entity: 'assignment',
    showMeChartPresetId: 'x.diff.table',
  },
  (ctx, def) => {
    const t = ctx.thresholds;
    const pairs = assignmentPairs(ctx).filter(([a, b]) => sameDataDate(a, b));
    if (pairs.length === 0) return noPair(def, ctx);
    const findings: Finding[] = [];
    const counts: Record<string, number> = { statusChanges: 0, regressions: 0, hoursChanges: 0 };
    for (const [a, b] of pairs) {
      const groups = new Map<string, { rows: FactAssignment[]; regression: boolean }>();
      for (const [p, c] of joined(a, b)) {
        const hours =
          Math.abs(p.actualHrs - c.actualHrs) > HOURS_EPS ||
          Math.abs(p.remainingHrs - c.remainingHrs) > HOURS_EPS;
        if (p.status === c.status && !hours) continue;
        const regression = (STATUS_RANK[c.status] ?? 0) < (STATUS_RANK[p.status] ?? 0);
        const k =
          p.status !== c.status ? `${p.status} → ${c.status}` : 'hours changed, status unchanged';
        if (p.status !== c.status) counts.statusChanges!++;
        if (hours) counts.hoursChanges!++;
        if (regression) counts.regressions!++;
        const g = groups.get(k) ?? { rows: [], regression };
        g.rows.push(c);
        groups.set(k, g);
      }
      const dd = serialToIso(day(planStartOf(asgRows(b)) - 1));
      for (const [k, g] of groups)
        findings.push(
          makeFinding(def, t, {
            key: k,
            label: k,
            datasetId: b.meta.id,
            severity: g.regression ? 'high' : 'review',
            message: `${rowsText(g.rows.length)}: ${k} between ${a.meta.name} and ${b.meta.name} although both carry the data date ${dd}${g.regression ? ' – a status regression' : ''} (${fmtHours(g.rows.reduce((s, r) => s + r.remainingHrs, 0))} h remaining).`,
            values: { rows: g.rows.length },
            sourceRefs: g.rows.map((r) => r.sourceRef),
            filter: [],
          }),
        );
    }
    return makeResult(def, t, findings, {
      datasetIds: pairs.flatMap(([a, b]) => [a.meta.id, b.meta.id]),
      counts,
    });
  },
);
