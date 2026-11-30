/**
 * P6 assignment checks on `fact_assignment` (Query2 / P6_Data): P6-01 … P6-25, P6-29 … P6-31.
 *
 * @packageDocumentation
 */
import type { FactAssignment, Finding } from '@chartmaker/contracts';
import { defineCheck, sev, th } from '../define';
import { asgBundles, asgRows, histBundles, histRows, ids, pairedHistory } from '../util/bundles';
import { day, endOfMonth, isoToSerial, serialToIso, timeOfDay } from '../util/dates';
import { fmtHours, fmtPct, fmtRatio, formatNumber } from '../util/format';
import {
  listT,
  makeFinding,
  makeResult,
  notEnoughData,
  numT,
  textT,
  valuesClause,
} from '../util/result';
import { compareCodes, median, percentile } from '../util/stats';
import {
  groupedRowCheck,
  historicalOverrun,
  HOURS_EPS,
  modelledProjects,
  noAsg,
  planStartOf,
  rowsText,
  scenarioProjects,
  teamFilter,
  totals,
  totalsText,
} from './common';

const P6 = ['p6-assignments' as const];

/** Pooled growth of a group. */
function pooled(rows: readonly FactAssignment[]): {
  budget: number;
  eac: number;
  growth: number | null;
} {
  let budget = 0;
  let eac = 0;
  for (const r of rows) {
    budget += r.budgetHrs;
    eac += r.actualHrs + r.remainingHrs;
  }
  return { budget, eac, growth: budget > 0 ? eac / budget - 1 : null };
}

/** P6-01 Growth vs budget. */
export const P601 = defineCheck(
  {
    id: 'P6-01',
    name: 'Growth vs budget',
    datasets: P6,
    description:
      'Estimate at completion (Actual + Remaining) against Budget by assignment, team, family and hull.',
    logic:
      'EAC = Actual + Remaining; growth = EAC ÷ Budget − 1 (Budget > {minBudget}); VAC = Budget − EAC. Rows with ' +
      'A + R ≠ B (±0.005 h) are counted. A team or family whose pooled growth is ≥ {growthHigh} is flagged: High ' +
      'with ≥ 5,000 budget hours, Review otherwise (Bottlenecks "≥ 15 % over budget" rule).',
    thresholds: [
      th('growthHigh', 'Growth at least', 0.15, 'fraction', { min: 0, max: 5 }),
      th('minBudget', 'Minimum budget', 0, 'hours', { min: 0, max: 100000 }),
    ],
    severityRules: [
      sev('high', 'team/family pooled growth ≥ {growthHigh} and budget ≥ 5,000 h'),
      sev('review', 'pooled growth ≥ {growthHigh}'),
    ],
    entity: 'family',
    showMeChartPresetId: 'p6.growth.bar',
  },
  (ctx, def) => {
    const t = ctx.thresholds;
    const bundles = asgBundles(ctx);
    if (bundles.length === 0) return noAsg(def, ctx);
    const gh = numT(t, 'growthHigh', 0.15);
    const minB = numT(t, 'minBudget', 0);
    const excluded = listT(ctx.allThresholds?.['P6-17'] ?? {}, 'backChargeTeams', ['607', '655']);
    const findings: Finding[] = [];
    const counts: Record<string, number> = {
      rows: 0,
      aPlusRNeB: 0,
      overRows: 0,
      overHours: 0,
      underRows: 0,
      underHours: 0,
      growthHighRows: 0,
      growthHighBudget: 0,
      growthHighEac: 0,
      growthHighVac: 0,
    };
    let overrun: number | null = null;
    for (const b of bundles) {
      const rows = asgRows(b);
      counts.rows! += rows.length;
      for (const r of rows) {
        const d = r.actualHrs + r.remainingHrs - r.budgetHrs;
        if (Math.abs(d) > HOURS_EPS) {
          counts.aPlusRNeB!++;
          if (d > 0) {
            counts.overRows!++;
            counts.overHours! += d;
          } else {
            counts.underRows!++;
            counts.underHours! += d;
          }
        }
        if (r.budgetHrs > minB && (r.actualHrs + r.remainingHrs) / r.budgetHrs - 1 >= gh - 1e-12) {
          counts.growthHighRows!++;
          counts.growthHighBudget! += r.budgetHrs;
          counts.growthHighEac! += r.actualHrs + r.remainingHrs;
          counts.growthHighVac! += r.budgetHrs - r.actualHrs - r.remainingHrs;
        }
      }
      overrun ??= historicalOverrun(rows, excluded);
      for (const [kind, keyOf, label] of [
        ['family', (r: FactAssignment) => r.family, 'Family'],
        ['team', (r: FactAssignment) => r.team, 'Team'],
        ['hull', (r: FactAssignment) => r.project, 'Hull'],
      ] as const) {
        const groups = new Map<string, FactAssignment[]>();
        for (const r of rows) groups.set(keyOf(r), [...(groups.get(keyOf(r)) ?? []), r]);
        for (const [k, list] of [...groups.entries()].sort((a, c) => compareCodes(a[0], c[0]))) {
          const p = pooled(list);
          if (p.growth === null || p.growth < gh - 1e-12 || kind === 'hull') continue;
          findings.push(
            makeFinding(def, t, {
              key: `${kind}:${k}`,
              kind,
              label: `${label} ${k}`,
              datasetId: b.meta.id,
              severity: p.budget >= 5000 ? 'high' : 'review',
              message:
                `${label} ${k}: completed and in-progress work is ${fmtPct(p.growth, 1)} over budget ` +
                `(${fmtHours(p.eac)} h EAC vs ${fmtHours(p.budget)} h budget, VAC ${fmtHours(p.budget - p.eac)} h; ` +
                `flagged at ≥ ${fmtPct(gh, 0)}${p.budget >= 5000 ? ' with ≥ 5,000 budget hours' : ''}).`,
              values: { growth: p.growth, eac: p.eac, budget: p.budget, vac: p.budget - p.eac },
              hours: p.eac - p.budget,
              filter: kind === 'family' ? [valuesClause('family', [k])] : teamFilter(k),
            }),
          );
        }
      }
    }
    if (overrun !== null) counts.historicalOverrun = overrun;
    return makeResult(def, t, findings, { datasetIds: ids(bundles), counts });
  },
);

/** P6-02 Completed with Remaining > 0. */
export const P602 = defineCheck(
  {
    id: 'P6-02',
    name: 'Completed with Remaining > 0',
    datasets: P6,
    description: 'Completed assignments that still carry remaining hours.',
    logic: 'Status = Completed and Remaining > 0.005 h.',
    thresholds: [],
    severityRules: [sev('high', 'any row')],
    entity: 'team',
    showMeChartPresetId: 'p6.table',
  },
  (ctx, def) =>
    groupedRowCheck(def, ctx, {
      flag: (r) => r.status === 'Completed' && r.remainingHrs > 0,
      severity: () => 'high',
      describe: (rows) => `${rowsText(rows.length)} are Completed but still carry Remaining hours`,
    }),
);

/** P6-03 Not Started with actuals. */
export const P603 = defineCheck(
  {
    id: 'P6-03',
    name: 'Not Started with actuals',
    datasets: P6,
    description: 'Not Started assignments with actual hours or an actual start.',
    logic: 'Status = Not Started and (Actual > 0.005 h or Actual Start set).',
    thresholds: [],
    severityRules: [sev('high', 'any row')],
    entity: 'team',
    showMeChartPresetId: 'p6.table',
  },
  (ctx, def) =>
    groupedRowCheck(def, ctx, {
      flag: (r) => r.status === 'Not Started' && (r.actualHrs > 0 || r.actualStart !== null),
      severity: () => 'high',
      describe: (rows) =>
        `${rowsText(rows.length)} are Not Started but have actual hours or an Actual Start`,
    }),
);

/** P6-04 Unbudgeted work. */
export const P604 = defineCheck(
  {
    id: 'P6-04',
    name: 'Unbudgeted work',
    datasets: P6,
    description: 'Assignments without budget that carry actual or remaining hours.',
    logic: 'Budget = 0 and (Actual > 0 or Remaining > 0); all-zero placeholders are P6-31.',
    thresholds: [],
    severityRules: [sev('review', 'team hours ≥ 100'), sev('info', 'team hours < 100')],
    entity: 'team',
    showMeChartPresetId: 'p6.table',
  },
  (ctx, def) =>
    groupedRowCheck(def, ctx, {
      flag: (r) => r.budgetHrs === 0 && (r.actualHrs > 0 || r.remainingHrs > 0),
      severity: (_rows, t) => (t.actual + t.remaining >= 100 ? 'review' : 'info'),
      describe: (rows) =>
        `${rowsText(rows.length)} have no budget but carry hours (unbudgeted work)`,
      extraCounts: (flagged, all) => ({
        zeroBudgetRows: all.filter((r) => r.budgetHrs === 0).length,
        withActual: flagged.filter((r) => r.actualHrs > 0).length,
        withRemaining: flagged.filter((r) => r.remainingHrs > 0).length,
      }),
    }),
);

/** P6-05 In Progress with zero Remaining. */
export const P605 = defineCheck(
  {
    id: 'P6-05',
    name: 'In Progress with zero Remaining',
    datasets: P6,
    description: 'In-progress assignments without remaining hours.',
    logic: 'Status = In Progress and Remaining = 0 (±0.005 h).',
    thresholds: [],
    severityRules: [sev('review', 'any row')],
    entity: 'team',
    showMeChartPresetId: 'p6.table',
  },
  (ctx, def) =>
    groupedRowCheck(def, ctx, {
      flag: (r) => r.status === 'In Progress' && r.remainingHrs === 0,
      severity: () => 'review',
      describe: (rows) => `${rowsText(rows.length)} are In Progress with zero Remaining`,
      hours: (t) => t.budget,
    }),
);

/** P6-06 Remaining hours with zero remaining duration. */
export const P606 = defineCheck(
  {
    id: 'P6-06',
    name: 'Remaining hours with zero remaining duration',
    datasets: P6,
    description: 'Remaining hours on assignments whose remaining window has no duration.',
    logic:
      'Remaining > 0 and Remaining Start = Remaining Finish (exact serial); the same-calendar-day variant is counted.',
    thresholds: [],
    severityRules: [sev('review', 'any row')],
    entity: 'team',
    showMeChartPresetId: 'p6.gantt',
  },
  (ctx, def) =>
    groupedRowCheck(def, ctx, {
      flag: (r) =>
        r.remainingHrs > 0 && r.remainingStart !== null && r.remainingStart === r.remainingFinish,
      severity: () => 'review',
      describe: (rows) =>
        `${rowsText(rows.length)} carry Remaining hours with Remaining Start = Remaining Finish`,
      hours: (t) => t.remaining,
      extraCounts: (_f, all) => {
        const same = all.filter(
          (r) =>
            r.remainingHrs > 0 &&
            r.remainingStart !== null &&
            r.remainingFinish !== null &&
            day(r.remainingStart) === day(r.remainingFinish),
        );
        return {
          sameDayRows: same.length,
          sameDayRemaining: same.reduce((s, r) => s + r.remainingHrs, 0),
        };
      },
    }),
);

/** P6-07 Overdue work stacked on the data date. */
export const P607 = defineCheck(
  {
    id: 'P6-07',
    name: 'Overdue work stacked on the data date',
    datasets: P6,
    description:
      'Share of 600s remaining hours whose whole remaining window lies in the first plan week.',
    logic:
      'Workbook definition: Σ Remaining [600s, modelled hulls, Remaining Finish < plan start + 7] ÷ Σ Remaining ' +
      '[600s, modelled hulls], overall and per team. P6-07b: assignments starting on the first day after the data ' +
      'date (isOverdue, calendar days) by status are counted.',
    thresholds: [
      th('info', 'Info above', 0.05, 'fraction', { min: 0, max: 1 }),
      th('review', 'Review above', 0.15, 'fraction', { min: 0, max: 1 }),
    ],
    severityRules: [sev('review', 'share > {review}'), sev('info', 'share > {info}')],
    entity: 'team',
    showMeChartPresetId: 'p6.firstWeek.histogram',
  },
  (ctx, def) => {
    const t = ctx.thresholds;
    const bundles = asgBundles(ctx);
    if (bundles.length === 0) return noAsg(def, ctx);
    const infoT = numT(t, 'info', 0.05);
    const reviewT = numT(t, 'review', 0.15);
    const projects = modelledProjects(ctx);
    const findings: Finding[] = [];
    const counts: Record<string, number> = { teamsWithRemaining: 0, overdueRows: 0 };
    let value: number | null = null;
    for (const b of bundles) {
      const all = asgRows(b);
      const planStart = planStartOf(all);
      const rows = all.filter(
        (r) => r.isSixHundreds && projects.has(r.project.trim().toLowerCase()),
      );
      // Workbook: a blank Remaining Finish counts as 0, i.e. in the first week.
      const first = (r: FactAssignment): boolean => (r.remainingFinish ?? 0) < planStart + 7;
      const grade = (s: number): 'review' | 'info' | null =>
        s > reviewT ? 'review' : s > infoT ? 'info' : null;
      const total = rows.reduce((s, r) => s + r.remainingHrs, 0);
      const fw = rows.filter(first).reduce((s, r) => s + r.remainingHrs, 0);
      const share = total > 0 ? fw / total : 0;
      value ??= share;
      const g = grade(share);
      if (g)
        findings.push(
          makeFinding(def, t, {
            key: 'all',
            kind: 'dataset',
            label: 'All 600s teams',
            datasetId: b.meta.id,
            severity: g,
            message:
              `${fmtPct(share, 3)} of 600s remaining hours on the modelled hulls (${fmtHours(fw)} of ${fmtHours(total)} h) ` +
              `have their whole remaining window in the first week (Remaining Finish < ${serialToIso(planStart + 7)}) – ` +
              `overdue work stacked on the data date (${g === 'review' ? `> ${fmtPct(reviewT, 0)}` : `> ${fmtPct(infoT, 0)}`}).`,
            values: { share, firstWeekHours: fw, remaining: total },
            hours: fw,
            filter: [],
          }),
        );
      const teams = new Map<string, FactAssignment[]>();
      for (const r of rows) teams.set(r.team, [...(teams.get(r.team) ?? []), r]);
      for (const [team, list] of [...teams.entries()].sort((a, c) => compareCodes(a[0], c[0]))) {
        const rem = list.reduce((s, r) => s + r.remainingHrs, 0);
        if (rem <= 0) continue;
        counts.teamsWithRemaining!++;
        const f = list.filter(first).reduce((s, r) => s + r.remainingHrs, 0);
        const s = f / rem;
        const tg = grade(s);
        if (!tg) continue;
        counts[`teams:${tg}`] = (counts[`teams:${tg}`] ?? 0) + 1;
        findings.push(
          makeFinding(def, t, {
            key: team,
            label: `Team ${team}`,
            datasetId: b.meta.id,
            severity: tg,
            message:
              `Team ${team}: ${fmtPct(s, 1)} of its remaining hours (${fmtHours(f)} of ${fmtHours(rem)} h) are dated in ` +
              `the first week after the data date – overdue work stacked on the data date (${tg === 'review' ? `> ${fmtPct(reviewT, 0)}` : `> ${fmtPct(infoT, 0)}`}).`,
            values: { share: s, firstWeekHours: f, remaining: rem },
            hours: f,
            sourceRefs: list.filter(first).map((r) => r.sourceRef),
            filter: teamFilter(team),
          }),
        );
      }
      for (const r of all)
        if (r.isOverdue) {
          counts.overdueRows!++;
          counts[`overdue:${r.status}`] = (counts[`overdue:${r.status}`] ?? 0) + 1;
        }
    }
    return makeResult(def, t, findings, {
      datasetIds: ids(bundles),
      counts,
      ...(value !== null ? { value } : {}),
    });
  },
);

/** P6-08 Remaining Finish after the milestone month. */
export const P608 = defineCheck(
  {
    id: 'P6-08',
    name: 'Remaining Finish after the milestone month',
    datasets: P6,
    description: "600s work finishing after the end of its hull's milestone month.",
    logic:
      "600s rows with Remaining > 0 whose Remaining Finish is after the end of the hull's milestone month " +
      '(milestones from the active scenario: S.040 Mar-2027, S.041 Sep-2027, S.042 Feb-2028 by default).',
    thresholds: [],
    severityRules: [sev('review', 'any row')],
    entity: 'hull',
    showMeChartPresetId: 'p6.gantt',
  },
  (ctx, def) => {
    const ms = new Map<string, number>();
    for (const p of scenarioProjects(ctx)) {
      const s = p.milestone ? isoToSerial(p.milestone) : null;
      if (s !== null) ms.set(p.code.trim().toLowerCase(), endOfMonth(s));
    }
    return groupedRowCheck(def, ctx, {
      flag: (r) => {
        const end = ms.get(r.project.trim().toLowerCase());
        return (
          end !== undefined &&
          r.isSixHundreds &&
          r.remainingHrs > 0 &&
          r.remainingFinish !== null &&
          day(r.remainingFinish) > end
        );
      },
      severity: () => 'review',
      groupBy: (r) => r.project,
      groupLabel: 'Hull',
      describe: (rows) => {
        const end = ms.get(rows[0]!.project.trim().toLowerCase())!;
        const latest = Math.max(...rows.map((r) => r.remainingFinish ?? 0));
        return `${rowsText(rows.length)} of 600s work finish after the milestone month (ends ${serialToIso(end)}); latest Remaining Finish ${serialToIso(latest)}`;
      },
      hours: (t) => t.remaining,
    });
  },
);

/** P6-09 Hours on zero or negative float. */
export const P609 = defineCheck(
  {
    id: 'P6-09',
    name: 'Hours on zero or negative float',
    datasets: P6,
    description: 'Remaining hours on activities with zero or negative total float.',
    logic:
      'Remaining hours on rows with Total Float ≤ 0; share per team; hours-weighted average float in weeks ' +
      '(Total Float Hrs ÷ 40). Teams with share ≥ {teamShare} are flagged.',
    thresholds: [th('teamShare', 'Team share at least', 0.3, 'fraction', { min: 0, max: 1 })],
    severityRules: [sev('review', 'team share ≥ {teamShare}')],
    entity: 'team',
    showMeChartPresetId: 'p6.float.histogram',
  },
  (ctx, def) => {
    const t = ctx.thresholds;
    const bundles = asgBundles(ctx);
    if (bundles.length === 0) return noAsg(def, ctx);
    const share = numT(t, 'teamShare', 0.3);
    const findings: Finding[] = [];
    const counts: Record<string, number> = {
      rows: 0,
      remaining: 0,
      negativeRows: 0,
      negativeRemaining: 0,
      blankFloatRows: 0,
    };
    let value: number | null = null;
    for (const b of bundles) {
      const rows = asgRows(b).filter((r) => r.remainingHrs > 0);
      let wSum = 0;
      let wHours = 0;
      const total = rows.reduce((s, r) => s + r.remainingHrs, 0);
      const teams = new Map<string, { rem: number; noFloat: number; rows: FactAssignment[] }>();
      for (const r of rows) {
        const tm = teams.get(r.team) ?? { rem: 0, noFloat: 0, rows: [] };
        tm.rem += r.remainingHrs;
        wHours += r.remainingHrs;
        if (r.totalFloatHrs === null) counts.blankFloatRows!++;
        else {
          wSum += r.remainingHrs * (r.totalFloatHrs / 40);
          if (r.totalFloatHrs <= 0) {
            counts.rows!++;
            counts.remaining! += r.remainingHrs;
            tm.noFloat += r.remainingHrs;
            tm.rows.push(r);
            if (r.totalFloatHrs < 0) {
              counts.negativeRows!++;
              counts.negativeRemaining! += r.remainingHrs;
            }
          }
        }
        teams.set(r.team, tm);
      }
      counts.shareOfRemaining = total > 0 ? counts.remaining! / total : 0;
      value ??= wHours > 0 ? wSum / wHours : null;
      for (const [team, tm] of [...teams.entries()].sort((a, c) => compareCodes(a[0], c[0]))) {
        const s = tm.rem > 0 ? tm.noFloat / tm.rem : 0;
        if (s < share - 1e-12 || tm.noFloat <= 0) continue;
        findings.push(
          makeFinding(def, t, {
            key: team,
            label: `Team ${team}`,
            datasetId: b.meta.id,
            severity: 'review',
            message: `Team ${team}: ${fmtPct(s, 1)} of its remaining hours (${fmtHours(tm.noFloat)} of ${fmtHours(tm.rem)} h) have no float (≥ ${fmtPct(share, 0)}).`,
            values: { share: s, noFloatHours: tm.noFloat, remaining: tm.rem },
            hours: tm.noFloat,
            sourceRefs: tm.rows.map((r) => r.sourceRef),
            filter: teamFilter(team),
          }),
        );
      }
    }
    return makeResult(def, t, findings, {
      datasetIds: ids(bundles),
      counts,
      ...(value !== null ? { value } : {}),
    });
  },
);

/** P6-10 Actual dates vs the data date. */
export const P610 = defineCheck(
  {
    id: 'P6-10',
    name: 'Actual dates vs the data date',
    datasets: P6,
    description: 'Actual dates after the data date or out of order.',
    logic:
      'Actual Start or Actual Finish after the data date (calendar days); Actual Finish without Actual Start; Actual Start after Actual Finish.',
    thresholds: [],
    severityRules: [sev('high', 'any row')],
    entity: 'team',
    showMeChartPresetId: 'p6.table',
  },
  (ctx, def) => {
    const reasons = (r: FactAssignment): string[] => {
      const out: string[] = [];
      const dd = day(r.dataDate);
      if (r.actualStart !== null && day(r.actualStart) > dd)
        out.push(`Actual Start ${serialToIso(r.actualStart)} after the data date`);
      if (r.actualFinish !== null && day(r.actualFinish) > dd)
        out.push(`Actual Finish ${serialToIso(r.actualFinish)} after the data date`);
      if (r.actualFinish !== null && r.actualStart === null)
        out.push('Actual Finish without Actual Start');
      if (
        r.actualStart !== null &&
        r.actualFinish !== null &&
        day(r.actualStart) > day(r.actualFinish)
      )
        out.push('Actual Start after Actual Finish');
      return out;
    };
    return groupedRowCheck(def, ctx, {
      flag: (r) => reasons(r).length > 0,
      severity: () => 'high',
      describe: (rows) =>
        `${rowsText(rows.length)} with impossible actual dates – ${[...new Set(rows.flatMap(reasons))].slice(0, 4).join('; ')}`,
      extraCounts: (f, all) => ({
        actualFinishAfterDataDate: f.filter(
          (r) => r.actualFinish !== null && day(r.actualFinish) > day(r.dataDate),
        ).length,
        actualStartAfterDataDate: f.filter(
          (r) => r.actualStart !== null && day(r.actualStart) > day(r.dataDate),
        ).length,
        finishWithoutStart: all.filter((r) => r.actualFinish !== null && r.actualStart === null)
          .length,
      }),
    });
  },
);

/** P6-11 Finish before start. */
export const P611 = defineCheck(
  {
    id: 'P6-11',
    name: 'Finish before start',
    datasets: P6,
    description: 'Planned, remaining or early finish dates before their start.',
    logic:
      'Planned, Remaining or Early Finish < its Start (serials incl. time of day). Remaining Finish before the plan start is counted.',
    thresholds: [],
    severityRules: [sev('high', 'any row')],
    entity: 'team',
    showMeChartPresetId: 'p6.gantt',
  },
  (ctx, def) => {
    const pairs: [keyof FactAssignment, keyof FactAssignment, string][] = [
      ['plannedStart', 'plannedFinish', 'Planned'],
      ['remainingStart', 'remainingFinish', 'Remaining'],
      ['earlyStart', 'earlyFinish', 'Early'],
    ];
    const bad = (r: FactAssignment): string[] =>
      pairs
        .filter(([s, f]) => {
          const a = r[s] as number | null;
          const z = r[f] as number | null;
          return a !== null && z !== null && z < a;
        })
        .map(([, , n]) => n);
    return groupedRowCheck(def, ctx, {
      flag: (r) => bad(r).length > 0,
      severity: () => 'high',
      describe: (rows) =>
        `${rowsText(rows.length)} finish before they start (${[...new Set(rows.flatMap(bad))].join(', ')})`,
      extraCounts: (f, all) => {
        const ps = planStartOf(all);
        return {
          planned: f.filter((r) => bad(r).includes('Planned')).length,
          remaining: f.filter((r) => bad(r).includes('Remaining')).length,
          early: f.filter((r) => bad(r).includes('Early')).length,
          remainingFinishBeforePlanStart: all.filter(
            (r) => r.remainingFinish !== null && r.remainingFinish < ps,
          ).length,
        };
      },
    });
  },
);

/** P6-12 Missing or non-600s team. */
export const P612 = defineCheck(
  {
    id: 'P6-12',
    name: 'Missing or non-600s team',
    datasets: P6,
    description: 'Assignments without a team, and teams outside the 600s model (hours excluded).',
    logic:
      'Team blank → High; Team not starting with 6 → Info (excluded from the 600s model, hours shown).',
    thresholds: [],
    severityRules: [sev('high', 'team blank'), sev('info', 'team not starting with 6')],
    entity: 'team',
    showMeChartPresetId: 'p6.table',
  },
  (ctx, def) =>
    groupedRowCheck(def, ctx, {
      flag: (r) => r.team.trim() === '' || !r.team.startsWith('6'),
      severity: (rows) => (rows[0]!.team.trim() === '' ? 'high' : 'info'),
      describe: (rows) =>
        rows[0]!.team.trim() === ''
          ? `${rowsText(rows.length)} have no Team code`
          : `${rowsText(rows.length)} are outside the 600s model and excluded from rebalancing`,
      extraCounts: (f, all) => ({
        missing: f.filter((r) => r.team.trim() === '').length,
        fourDigitTeams: all.filter((r) => /^\d{4}$/.test(r.team)).length,
      }),
    }),
);

/** Supervisor resource `6x0`. */
function isSupervisor(code: string | null): boolean {
  return code !== null && /^6\d0$/.test(code);
}

/** P6-13 Team vs Resource / Department mismatch. */
export const P613 = defineCheck(
  {
    id: 'P6-13',
    name: 'Team vs Resource / Department mismatch',
    datasets: P6,
    description:
      'Team code different from the Resource ID (info) or from the expected department (review).',
    logic:
      '(a) Team ≠ Resource ID (Info; supervisor resource / same family / other family counted); (b) Department ≠ the ' +
      'expected department (60x → P600; 6[1-9]x → 6[1-9]00; 6x00 → itself; 7xx → 7100) or blank (Review).',
    thresholds: [],
    severityRules: [sev('review', 'department mismatch'), sev('info', 'team ≠ resource')],
    entity: 'team',
    showMeChartPresetId: 'p6.table',
  },
  (ctx, def) => {
    const t = ctx.thresholds;
    const bundles = asgBundles(ctx);
    if (bundles.length === 0) return noAsg(def, ctx);
    const findings: Finding[] = [];
    const counts: Record<string, number> = {
      teamVsResource: 0,
      supervisorResource: 0,
      sameFamily: 0,
      otherFamily: 0,
      departmentMismatch: 0,
    };
    for (const b of bundles) {
      const rows = asgRows(b);
      const res = rows.filter((r) => r.resourceId !== null && r.resourceId !== r.team);
      const dep = rows.filter(
        (r) =>
          r.department === null ||
          r.department.trim() === '' ||
          r.department !== r.expectedDepartment,
      );
      counts.teamVsResource! += res.length;
      counts.departmentMismatch! += dep.length;
      for (const r of res) {
        if (isSupervisor(r.resourceId)) counts.supervisorResource!++;
        else if (r.resourceId!.slice(0, 2) === r.family) counts.sameFamily!++;
        else counts.otherFamily!++;
      }
      const byTeam = (list: FactAssignment[]): Map<string, FactAssignment[]> => {
        const m = new Map<string, FactAssignment[]>();
        for (const r of list) m.set(r.team, [...(m.get(r.team) ?? []), r]);
        return m;
      };
      for (const [team, list] of [...byTeam(dep).entries()].sort((a, c) =>
        compareCodes(a[0], c[0]),
      )) {
        const pairs = [...new Set(list.map((r) => `${team}→${r.department ?? 'blank'}`))];
        const tt = totals(list);
        findings.push(
          makeFinding(def, t, {
            key: `dept:${team}`,
            label: `Team ${team}`,
            datasetId: b.meta.id,
            severity: 'review',
            message: `Team ${team}: ${rowsText(list.length)} sit under an unexpected department (${pairs.join(', ')}; expected ${list[0]!.expectedDepartment ?? 'n/a'}) (${totalsText(tt)}).`,
            values: { rows: list.length, departments: pairs.join(',') },
            hours: tt.actual + tt.remaining,
            sourceRefs: list.map((r) => r.sourceRef),
            filter: teamFilter(team),
          }),
        );
      }
      for (const [team, list] of [...byTeam(res).entries()].sort((a, c) =>
        compareCodes(a[0], c[0]),
      )) {
        const resources = [...new Set(list.map((r) => r.resourceId))].sort();
        const tt = totals(list);
        findings.push(
          makeFinding(def, t, {
            key: `rsrc:${team}`,
            label: `Team ${team}`,
            datasetId: b.meta.id,
            severity: 'info',
            message: `Team ${team}: ${rowsText(list.length)} are assigned to other resource(s) ${resources.join(', ')} (${totalsText(tt)}).`,
            values: { rows: list.length, resources: resources.join(',') },
            hours: tt.actual + tt.remaining,
            sourceRefs: list.map((r) => r.sourceRef),
            filter: teamFilter(team),
          }),
        );
      }
    }
    return makeResult(def, t, findings, { datasetIds: ids(bundles), counts });
  },
);

/** P6-14 Duplicates. */
export const P614 = defineCheck(
  {
    id: 'P6-14',
    name: 'Duplicates',
    datasets: P6,
    description: 'Duplicate assignment ids, or the same task with the same resource twice.',
    logic: 'Duplicate taskrsrc_id; the same task_id with the same Resource ID more than once.',
    thresholds: [],
    severityRules: [sev('high', 'any duplicate')],
    entity: 'assignment',
    showMeChartPresetId: 'p6.table',
  },
  (ctx, def) => {
    const t = ctx.thresholds;
    const bundles = asgBundles(ctx);
    if (bundles.length === 0) return noAsg(def, ctx);
    const findings: Finding[] = [];
    const counts = {
      duplicateTaskrsrcId: 0,
      sameTaskSameResource: 0,
      tasksWithMultipleAssignments: 0,
    };
    for (const b of bundles) {
      const byId = new Map<number, FactAssignment[]>();
      const byTaskRes = new Map<string, FactAssignment[]>();
      const byTask = new Map<number, number>();
      for (const r of asgRows(b)) {
        byId.set(r.taskrsrcId, [...(byId.get(r.taskrsrcId) ?? []), r]);
        const k = `${r.taskId}|${r.resourceId ?? ''}`;
        byTaskRes.set(k, [...(byTaskRes.get(k) ?? []), r]);
        byTask.set(r.taskId, (byTask.get(r.taskId) ?? 0) + 1);
      }
      counts.tasksWithMultipleAssignments += [...byTask.values()].filter((n) => n > 1).length;
      for (const [id, list] of byId) {
        if (list.length < 2) continue;
        counts.duplicateTaskrsrcId += list.length - 1;
        findings.push(
          makeFinding(def, t, {
            key: `taskrsrc:${id}`,
            label: `taskrsrc_id ${id}`,
            datasetId: b.meta.id,
            severity: 'high',
            message: `taskrsrc_id ${id} occurs ${list.length} times.`,
            values: { rows: list.length },
            sourceRefs: list.map((r) => r.sourceRef),
            filter: [],
          }),
        );
      }
      for (const [k, list] of byTaskRes) {
        if (list.length < 2) continue;
        counts.sameTaskSameResource += list.length - 1;
        const r = list[0]!;
        findings.push(
          makeFinding(def, t, {
            key: `task:${k}`,
            kind: 'task',
            label: `${r.activityId} / ${r.resourceId ?? 'no resource'}`,
            datasetId: b.meta.id,
            severity: 'high',
            message: `Activity ${r.activityId} (task ${r.taskId}) has ${list.length} assignments of resource ${r.resourceId ?? '(blank)'}.`,
            values: { rows: list.length },
            sourceRefs: list.map((x) => x.sourceRef),
            filter: teamFilter(r.team),
          }),
        );
      }
    }
    return makeResult(def, t, findings, { datasetIds: ids(bundles), counts });
  },
);

/** P6-15 Data date differs between projects. */
export const P615 = defineCheck(
  {
    id: 'P6-15',
    name: 'Data date differs between projects',
    datasets: P6,
    description: 'More than one data date in one upload.',
    logic: 'Distinct Data Date values (calendar days) per upload; more than one is flagged.',
    thresholds: [],
    severityRules: [sev('review', 'more than one data date')],
    entity: 'project',
    showMeChartPresetId: 'p6.table',
  },
  (ctx, def) => {
    const t = ctx.thresholds;
    const bundles = asgBundles(ctx);
    if (bundles.length === 0) return noAsg(def, ctx);
    const findings: Finding[] = [];
    for (const b of bundles) {
      const byDate = new Map<number, Set<string>>();
      for (const r of asgRows(b))
        byDate.set(day(r.dataDate), (byDate.get(day(r.dataDate)) ?? new Set()).add(r.project));
      if (byDate.size < 2) continue;
      findings.push(
        makeFinding(def, t, {
          key: b.meta.id,
          kind: 'dataset',
          label: b.meta.name,
          datasetId: b.meta.id,
          severity: 'review',
          message: `${b.meta.fileName}: ${byDate.size} different data dates – ${[...byDate.entries()].map(([d, p]) => `${serialToIso(d)} (${[...p].sort().join(', ')})`).join('; ')}.`,
          values: { dataDates: byDate.size },
          filter: [],
        }),
      );
    }
    return makeResult(def, t, findings, { datasetIds: ids(bundles) });
  },
);

/** P6-16 Calendar hours/week ≠ standard. */
export const P616 = defineCheck(
  {
    id: 'P6-16',
    name: 'Calendar hours/week ≠ standard',
    datasets: P6,
    description: 'Assignments on a calendar other than the standard week.',
    logic: 'Calendar Hrs/Week ≠ {standard}.',
    thresholds: [th('standard', 'Standard hours/week', 40, 'hours/week', { min: 1, max: 168 })],
    severityRules: [sev('info', 'any row')],
    entity: 'team',
    showMeChartPresetId: 'p6.table',
  },
  (ctx, def) => {
    const std = numT(ctx.thresholds, 'standard', 40);
    return groupedRowCheck(def, ctx, {
      flag: (r) => r.calendarHrsPerWeek !== null && Math.abs(r.calendarHrsPerWeek - std) > 1e-9,
      severity: () => 'info',
      describe: (rows) =>
        `${rowsText(rows.length)} use a ${[...new Set(rows.map((r) => r.calendarHrsPerWeek))].join('/')} h/week calendar (standard ${std})`,
    });
  },
);

/** P6-17 Back-charge codes. */
export const P617 = defineCheck(
  {
    id: 'P6-17',
    name: 'Back-charge codes',
    datasets: P6,
    description: 'Share of hours on back-charge codes and their effect on the historical overrun.',
    logic:
      'Budget / Actual / Remaining on {backChargeTeams} and their shares; historical overrun (completed 600s Σ actual ' +
      '÷ Σ budget − 1) with and without them.',
    thresholds: [th('backChargeTeams', 'Back-charge teams', ['607', '655'], 'code-list')],
    severityRules: [sev('info', 'any back-charge hours')],
    entity: 'team',
    showMeChartPresetId: 'p6.growth.bar',
  },
  (ctx, def) => {
    const t = ctx.thresholds;
    const bundles = asgBundles(ctx);
    if (bundles.length === 0) return noAsg(def, ctx);
    const teams = listT(t, 'backChargeTeams', ['607', '655']);
    const findings: Finding[] = [];
    const counts: Record<string, number> = {};
    for (const b of bundles) {
      const all = asgRows(b);
      const bc = all.filter((r) => teams.includes(r.team));
      const tt = totals(bc);
      const at = totals(all);
      const withBc = historicalOverrun(all, []);
      const without = historicalOverrun(all, teams);
      Object.assign(counts, {
        rows: (counts.rows ?? 0) + tt.rows,
        budget: (counts.budget ?? 0) + tt.budget,
        actual: (counts.actual ?? 0) + tt.actual,
        remaining: (counts.remaining ?? 0) + tt.remaining,
        shareBudget: at.budget ? tt.budget / at.budget : 0,
        shareActual: at.actual ? tt.actual / at.actual : 0,
        ...(withBc !== null ? { overrunWith: withBc } : {}),
        ...(without !== null ? { overrunWithout: without } : {}),
      });
      if (bc.length === 0) continue;
      for (const team of teams) {
        const list = bc.filter((r) => r.team === team);
        if (list.length === 0) continue;
        const lt = totals(list);
        findings.push(
          makeFinding(def, t, {
            key: team,
            label: `Team ${team}`,
            datasetId: b.meta.id,
            severity: 'info',
            message:
              `Back-charge code ${team}: ${rowsText(list.length)} (${totalsText(lt)}); all back-charge codes hold ` +
              `${fmtPct(at.budget ? tt.budget / at.budget : 0, 2)} of budget and ${fmtPct(at.actual ? tt.actual / at.actual : 0, 2)} of actual hours` +
              (withBc !== null && without !== null
                ? `; excluding them moves the historical overrun from ${fmtPct(withBc, 2)} to ${fmtPct(without, 2)}.`
                : '.'),
            values: {
              rows: list.length,
              budget: lt.budget,
              actual: lt.actual,
              remaining: lt.remaining,
            },
            hours: lt.actual,
            sourceRefs: list.map((r) => r.sourceRef),
            filter: teamFilter(team),
          }),
        );
      }
    }
    return makeResult(def, t, findings, { datasetIds: ids(bundles), counts });
  },
);

/** P6-18 Slippage. */
export const P618 = defineCheck(
  {
    id: 'P6-18',
    name: 'Slippage',
    datasets: P6,
    description: 'Remaining Finish against Planned Finish in days, by team and WBS.',
    logic:
      'floor(Remaining Finish) − floor(Planned Finish) in days for rows with Remaining > 0; later when > {lateDays}, ' +
      'earlier when < −{lateDays}; hours-weighted mean per team (Review when > {reviewDays}) and WBS level 4.',
    thresholds: [
      th('lateDays', 'Late beyond', 0.5, 'days', { min: 0, max: 365 }),
      th('reviewDays', 'Team mean above', 30, 'days', { min: 0, max: 730 }),
    ],
    severityRules: [
      sev('review', "team's weighted mean > {reviewDays}"),
      sev('info', 'overall distribution'),
    ],
    entity: 'team',
    showMeChartPresetId: 'p6.slippage.histogram',
  },
  (ctx, def) => {
    const t = ctx.thresholds;
    const bundles = asgBundles(ctx);
    if (bundles.length === 0) return noAsg(def, ctx);
    const late = numT(t, 'lateDays', 0.5);
    const reviewDays = numT(t, 'reviewDays', 30);
    const findings: Finding[] = [];
    const counts: Record<string, number> = {};
    for (const b of bundles) {
      const rows = asgRows(b).filter(
        (r) => r.remainingHrs > 0 && r.remainingFinish !== null && r.plannedFinish !== null,
      );
      if (rows.length === 0) continue;
      // Raw serial difference (research B): keeps the time of day, so a 14:30 vs 06:00 finish is −0.35 d.
      const slip = (r: FactAssignment): number => r.remainingFinish! - r.plannedFinish!;
      const s = rows.map(slip);
      const wMean =
        rows.reduce((a, r) => a + slip(r) * r.remainingHrs, 0) /
        Math.max(
          1e-9,
          rows.reduce((a, r) => a + r.remainingHrs, 0),
        );
      Object.assign(counts, {
        rows: rows.length,
        later: s.filter((x) => x > late).length,
        earlier: s.filter((x) => x < -late).length,
        medianDays: median(s) ?? 0,
        weightedMeanDays: wMean,
        maxDays: Math.max(...s),
        minDays: Math.min(...s),
      });
      findings.push(
        makeFinding(def, t, {
          key: 'all',
          kind: 'dataset',
          label: 'All assignments',
          datasetId: b.meta.id,
          severity: 'info',
          message:
            `${rows.length} assignments with remaining hours: ${counts.later} finish later than planned and ${counts.earlier} earlier ` +
            `(median ${fmtHours(counts.medianDays!)} d, hours-weighted mean ${fmtRatio(wMean)} d, max ${fmtHours(counts.maxDays!)} d, min ${fmtHours(counts.minDays!)} d).`,
          values: { ...counts },
          filter: [],
        }),
      );
      for (const [kind, keyOf] of [
        ['team', (r: FactAssignment) => r.team],
        ['wbs', (r: FactAssignment) => r.wbsLevels.slice(0, 4).join('.')],
      ] as const) {
        const groups = new Map<string, FactAssignment[]>();
        for (const r of rows) groups.set(keyOf(r), [...(groups.get(keyOf(r)) ?? []), r]);
        for (const [k, list] of [...groups.entries()].sort((a, c) => compareCodes(a[0], c[0]))) {
          const h = list.reduce((a, r) => a + r.remainingHrs, 0);
          const m = list.reduce((a, r) => a + slip(r) * r.remainingHrs, 0) / Math.max(1e-9, h);
          if (m <= reviewDays) continue;
          findings.push(
            makeFinding(def, t, {
              key: `${kind}:${k}`,
              kind,
              label: kind === 'team' ? `Team ${k}` : `WBS ${k}`,
              datasetId: b.meta.id,
              severity: 'review',
              message: `${kind === 'team' ? `Team ${k}` : `WBS ${k}`}: its remaining work finishes on average ${fmtRatio(m)} days after the planned finish (hours-weighted over ${rowsText(list.length)}; flagged above ${reviewDays} d).`,
              values: { weightedMeanDays: m, rows: list.length, remaining: h },
              hours: h,
              sourceRefs: list.map((r) => r.sourceRef),
              filter: kind === 'team' ? teamFilter(k) : [valuesClause('wbs', [k])],
            }),
          );
        }
      }
    }
    if (Object.keys(counts).length === 0)
      return notEnoughData(
        def,
        t,
        'no assignment with remaining hours and finish dates',
        ids(bundles),
      );
    return makeResult(def, t, findings, { datasetIds: ids(bundles), counts });
  },
);

/** P6-19 Largest assignments and longest durations. */
export const P619 = defineCheck(
  {
    id: 'P6-19',
    name: 'Largest assignments and longest durations',
    datasets: P6,
    description:
      'The biggest remaining-hours assignments and the longest remaining durations, for review.',
    logic:
      'Rows with Remaining > 0 at or above the (1 − {topShare}) percentile of remaining hours, and remaining durations ' +
      '(Remaining Finish − Remaining Start, days) above their p99; reported per team.',
    thresholds: [th('topShare', 'Top share of rows', 0.01, 'fraction', { min: 0.0001, max: 0.5 })],
    severityRules: [sev('info', 'each team with top rows')],
    entity: 'team',
    showMeChartPresetId: 'p6.table',
  },
  (ctx, def) => {
    const t = ctx.thresholds;
    const top = numT(t, 'topShare', 0.01);
    const thresholdsByDataset = new Map<string, { hours: number; duration: number }>();
    for (const b of asgBundles(ctx)) {
      const rows = asgRows(b).filter((r) => r.remainingHrs > 0);
      const durs = rows
        .filter((r) => r.remainingStart !== null && r.remainingFinish !== null)
        .map((r) => r.remainingFinish! - r.remainingStart!);
      thresholdsByDataset.set(b.meta.id, {
        hours:
          percentile(
            rows.map((r) => r.remainingHrs),
            1 - top,
          ) ?? Infinity,
        duration: percentile(durs, 0.99) ?? Infinity,
      });
    }
    const dur = (r: FactAssignment): number | null =>
      r.remainingStart !== null && r.remainingFinish !== null
        ? r.remainingFinish - r.remainingStart
        : null;
    const res = groupedRowCheck(def, ctx, {
      flag: (r, b) => {
        const th0 = thresholdsByDataset.get(b.meta.id)!;
        const d = dur(r);
        return (
          r.remainingHrs > 0 && (r.remainingHrs >= th0.hours || (d !== null && d > th0.duration))
        );
      },
      severity: () => 'info',
      describe: (rows) =>
        `${rowsText(rows.length)} among the largest remaining-hours assignments or longest remaining durations`,
      hours: (tt) => tt.remaining,
      extraCounts: (f, all) => {
        const th0 = thresholdsByDataset.get(all[0]?.datasetId ?? '') ?? {
          hours: Infinity,
          duration: Infinity,
        };
        const big = f.filter((r) => r.remainingHrs >= th0.hours);
        const rem = all.reduce((s, r) => s + r.remainingHrs, 0);
        return {
          hoursThreshold: Number.isFinite(th0.hours) ? th0.hours : 0,
          durationThresholdDays: Number.isFinite(th0.duration) ? th0.duration : 0,
          largestRows: big.length,
          largestRemaining: big.reduce((s, r) => s + r.remainingHrs, 0),
          largestShare: rem > 0 ? big.reduce((s, r) => s + r.remainingHrs, 0) / rem : 0,
        };
      },
    });
    return res;
  },
);

/** P6-20 Status inconsistent within a task. */
export const P620 = defineCheck(
  {
    id: 'P6-20',
    name: 'Status inconsistent within a task',
    datasets: P6,
    description: 'Assignments of one task with different statuses.',
    logic: 'Groups assignments by task_id and flags tasks with more than one Status.',
    thresholds: [],
    severityRules: [sev('high', 'any task')],
    entity: 'task',
    showMeChartPresetId: 'p6.table',
  },
  (ctx, def) => {
    const statuses = new Map<string, Set<string>>();
    for (const b of asgBundles(ctx))
      for (const r of asgRows(b)) {
        const k = `${b.meta.id}|${r.taskId}`;
        statuses.set(k, (statuses.get(k) ?? new Set()).add(r.status));
      }
    return groupedRowCheck(def, ctx, {
      flag: (r, b) => (statuses.get(`${b.meta.id}|${r.taskId}`)?.size ?? 0) > 1,
      severity: () => 'high',
      groupBy: (r) => r.activityId,
      groupLabel: 'Activity',
      describe: (rows) =>
        `${rowsText(rows.length)} of one task carry different statuses (${[...new Set(rows.map((r) => r.status))].join(', ')})`,
    });
  },
);

/** P6-21 Rate needed vs recent rate. */
export const P621 = defineCheck(
  {
    id: 'P6-21',
    name: 'Rate needed vs recent rate',
    datasets: ['p6-assignments', 'p6-history'],
    description:
      'Weekly hours a team needs to finish by its last Remaining Finish against what it booked recently.',
    logic:
      'Per 600s team on the modelled hulls: need = remaining ÷ max(1, weeks from plan start to its latest Remaining ' +
      'Finish); recent = counted-hull history with Period Start > HistEnd − 7 × {recentWeeks} days ÷ {recentWeeks}. ' +
      'Review when need > recent; High when need > {multiple} × recent or the team has no recent history.',
    thresholds: [
      th('multiple', 'High when need exceeds recent ×', 1.5, 'multiple', { min: 1, max: 20 }),
      th('recentWeeks', 'Recent window', 26, 'weeks', { min: 1, max: 156 }),
    ],
    severityRules: [
      sev('high', 'need > {multiple} × recent or no recent history'),
      sev('review', 'need > recent'),
    ],
    entity: 'team',
    showMeChartPresetId: 'p6.rateNeeded.bars',
  },
  (ctx, def) => {
    const t = ctx.thresholds;
    const asg = asgBundles(ctx);
    const hist = histBundles(ctx);
    if (asg.length === 0 || hist.length === 0)
      return notEnoughData(def, t, 'needs both P6 assignments and P6 history in the current scope');
    const mult = numT(t, 'multiple', 1.5);
    const weeks = Math.max(1, numT(t, 'recentWeeks', 26));
    const projects = modelledProjects(ctx);
    const findings: Finding[] = [];
    const counts: Record<string, number> = {
      teams: 0,
      needAboveRecent: 0,
      needAboveMultiple: 0,
      noRecentHistory: 0,
    };
    for (const b of asg) {
      const h = histRows(pairedHistory(hist, b));
      const histEnd = Math.max(...h.map((r) => r.periodStart));
      const recentBy = new Map<string, number>();
      for (const r of h)
        if (r.isCountedHull && r.periodStart > histEnd - 7 * weeks)
          recentBy.set(r.team, (recentBy.get(r.team) ?? 0) + r.actualHrs);
      const all = asgRows(b);
      const ps = planStartOf(all);
      const teams = new Map<string, FactAssignment[]>();
      for (const r of all)
        if (r.isSixHundreds && projects.has(r.project.trim().toLowerCase()) && r.remainingHrs > 0)
          teams.set(r.team, [...(teams.get(r.team) ?? []), r]);
      for (const [team, list] of [...teams.entries()].sort((a, c) => compareCodes(a[0], c[0]))) {
        counts.teams!++;
        const rem = list.reduce((s, r) => s + r.remainingHrs, 0);
        const lastRf = Math.max(...list.map((r) => r.remainingFinish ?? 0));
        const need = rem / Math.max(1, (lastRf - ps) / 7);
        const recent = (recentBy.get(team) ?? 0) / weeks;
        let severity: 'high' | 'review' | null = null;
        let why = '';
        if (need > recent) counts.needAboveRecent!++;
        if (need > mult * recent) counts.needAboveMultiple!++;
        if (recent <= 0) {
          counts.noRecentHistory!++;
          severity = 'high';
          why = `has booked no hours on counted hulls in the last ${weeks} weeks`;
        } else if (need > recent) {
          severity = need > mult * recent ? 'high' : 'review';
          why = `has booked ${fmtHours(recent)} hrs/week over the last ${weeks} weeks (${formatNumber(need / recent, '0.0')}×${severity === 'high' ? `, above ${mult}×` : ''})`;
        }
        if (!severity) continue;
        findings.push(
          makeFinding(def, t, {
            key: team,
            label: `Team ${team}`,
            datasetId: b.meta.id,
            severity,
            message: `Team ${team} needs ${fmtHours(need)} hrs/week to finish by ${serialToIso(lastRf)} but ${why}.`,
            values: {
              need,
              recent,
              ratio: recent > 0 ? need / recent : null,
              finish: serialToIso(lastRf),
              remaining: rem,
            },
            hours: rem,
            filter: teamFilter(team),
          }),
        );
      }
    }
    return makeResult(def, t, findings, { datasetIds: [...ids(asg), ...ids(hist)], counts });
  },
);

/** P6-22 Completed without actual dates. */
export const P622 = defineCheck(
  {
    id: 'P6-22',
    name: 'Completed without actual dates',
    datasets: P6,
    description: 'Completed assignments missing an actual start or finish.',
    logic: 'Status = Completed with Actual Start or Actual Finish blank.',
    thresholds: [],
    severityRules: [sev('review', 'any row')],
    entity: 'team',
    showMeChartPresetId: 'p6.table',
  },
  (ctx, def) =>
    groupedRowCheck(def, ctx, {
      flag: (r) => r.status === 'Completed' && (r.actualStart === null || r.actualFinish === null),
      severity: () => 'review',
      describe: (rows) =>
        `${rowsText(rows.length)} are Completed without an Actual Start or Actual Finish`,
    }),
);

/** P6-23 Open assignments without early/late dates or float. */
export const P623 = defineCheck(
  {
    id: 'P6-23',
    name: 'Open assignments without early/late dates or float',
    datasets: P6,
    description: 'Open assignments missing early/late dates or total float.',
    logic: 'Status ≠ Completed and Early Start, Early Finish, Late Finish or Total Float blank.',
    thresholds: [],
    severityRules: [sev('review', 'any row')],
    entity: 'team',
    showMeChartPresetId: 'p6.table',
  },
  (ctx, def) =>
    groupedRowCheck(def, ctx, {
      flag: (r) =>
        r.status !== 'Completed' &&
        (r.earlyStart === null ||
          r.earlyFinish === null ||
          r.lateFinish === null ||
          r.totalFloatHrs === null),
      severity: () => 'review',
      describe: (rows) => `${rowsText(rows.length)} are open but have no early/late dates or float`,
    }),
);

/** P6-24 Activity-name bracket code ≠ Department. */
export const P624 = defineCheck(
  {
    id: 'P6-24',
    name: 'Activity-name bracket code ≠ Department',
    datasets: P6,
    description: 'The `[code]` at the end of the activity name differs from the Department column.',
    logic:
      'Bracket code (trimmed) present and ≠ Department (supplementary consistency check, never a source).',
    thresholds: [],
    severityRules: [sev('info', 'any row')],
    entity: 'team',
    showMeChartPresetId: 'p6.table',
  },
  (ctx, def) =>
    groupedRowCheck(def, ctx, {
      flag: (r) =>
        r.nameBracketCode !== null && r.nameBracketCode.trim() !== (r.department ?? '').trim(),
      severity: () => 'info',
      describe: (rows) =>
        `${rowsText(rows.length)} name a bracket code different from their Department (${[...new Set(rows.map((r) => `[${r.nameBracketCode}] vs ${r.department ?? 'blank'}`))].slice(0, 4).join(', ')})`,
    }),
);

/** P6-25 Department blank. */
export const P625 = defineCheck(
  {
    id: 'P6-25',
    name: 'Department blank',
    datasets: P6,
    description: 'Assignments without a Department code.',
    logic: 'Department column blank.',
    thresholds: [],
    severityRules: [sev('review', 'any row')],
    entity: 'team',
    showMeChartPresetId: 'p6.table',
  },
  (ctx, def) =>
    groupedRowCheck(def, ctx, {
      flag: (r) => r.department === null || r.department.trim() === '',
      severity: () => 'review',
      describe: (rows) => `${rowsText(rows.length)} have no Department`,
    }),
);

/** P6-29 Non-standard times of day. */
export const P629 = defineCheck(
  {
    id: 'P6-29',
    name: 'Non-standard times of day',
    datasets: P6,
    description: 'Start and finish dates not at the standard shift times (non-default calendars).',
    logic:
      'Planned/Remaining/Early starts not at {startTime}; Planned/Remaining/Early/Late finishes not at {finishTime}; counted per time of day.',
    thresholds: [
      th('startTime', 'Standard start time', '06:00', 'text'),
      th('finishTime', 'Standard finish time', '14:30', 'text'),
    ],
    severityRules: [sev('info', 'each non-standard time')],
    entity: 'assignment',
    showMeChartPresetId: 'p6.table',
  },
  (ctx, def) => {
    const t = ctx.thresholds;
    const bundles = asgBundles(ctx);
    if (bundles.length === 0) return noAsg(def, ctx);
    const st = textT(t, 'startTime', '06:00');
    const ft = textT(t, 'finishTime', '14:30');
    const starts: (keyof FactAssignment)[] = ['plannedStart', 'remainingStart', 'earlyStart'];
    const fins: (keyof FactAssignment)[] = [
      'plannedFinish',
      'remainingFinish',
      'earlyFinish',
      'lateFinish',
    ];
    const findings: Finding[] = [];
    const counts: Record<string, number> = {};
    for (const b of bundles) {
      const by = new Map<string, FactAssignment[]>();
      for (const r of asgRows(b)) {
        const add = (k: string): void => {
          const list = by.get(k) ?? [];
          if (list[list.length - 1] !== r) list.push(r);
          by.set(k, list);
        };
        for (const f of starts) {
          const v = r[f] as number | null;
          if (v !== null && timeOfDay(v) !== st) add(`start ${timeOfDay(v)}`);
        }
        for (const f of fins) {
          const v = r[f] as number | null;
          if (v !== null && timeOfDay(v) !== ft) add(`finish ${timeOfDay(v)}`);
        }
      }
      for (const [k, list] of [...by.entries()].sort((a, c) => c[1].length - a[1].length)) {
        counts[k] = (counts[k] ?? 0) + list.length;
        findings.push(
          makeFinding(def, t, {
            key: k,
            kind: 'assignment',
            label: k,
            datasetId: b.meta.id,
            severity: 'info',
            message: `${rowsText(list.length)} have a ${k.split(' ')[0]} time of ${k.split(' ')[1]} (standard ${k.startsWith('start') ? st : ft}) – a non-default calendar.`,
            values: { rows: list.length, time: k },
            sourceRefs: list.map((r) => r.sourceRef),
            filter: [],
          }),
        );
      }
    }
    return makeResult(def, t, findings, { datasetIds: ids(bundles), counts });
  },
);

/** P6-30 Resource ID is not a team code. */
export const P630 = defineCheck(
  {
    id: 'P6-30',
    name: 'Resource ID is not a team code',
    datasets: P6,
    description: 'Assignments whose resource is a supervisor (6x0) or not a team code at all.',
    logic:
      'Resource ID is a supervisor 6x0 other than the row’s own team, or is not one of the Team codes of the upload (e.g. 300, 310, 720).',
    thresholds: [],
    severityRules: [sev('info', 'any row')],
    entity: 'resource',
    showMeChartPresetId: 'p6.table',
  },
  (ctx, def) => {
    const teamsBy = new Map<string, Set<string>>();
    for (const b of asgBundles(ctx)) teamsBy.set(b.meta.id, new Set(asgRows(b).map((r) => r.team)));
    const kind = (r: FactAssignment, b: { meta: { id: string } }): string | null => {
      if (r.resourceId === null) return null;
      if (isSupervisor(r.resourceId)) return r.resourceId === r.team ? null : 'supervisor';
      return teamsBy.get(b.meta.id)?.has(r.resourceId) ? null : 'non-team';
    };
    return groupedRowCheck(def, ctx, {
      flag: (r, b) => kind(r, b) !== null,
      severity: () => 'info',
      groupBy: (r) => r.resourceId ?? '',
      groupLabel: 'Resource',
      describe: (rows) =>
        `${rowsText(rows.length)} are assigned to ${isSupervisor(rows[0]!.resourceId) ? 'a supervisor (6x0)' : 'a resource that is not a team code'}`,
      extraCounts: (f) => ({
        supervisorRows: f.filter((r) => isSupervisor(r.resourceId)).length,
        nonTeamRows: f.filter((r) => !isSupervisor(r.resourceId)).length,
      }),
    });
  },
);

/** P6-31 Zero placeholder assignments. */
export const P631 = defineCheck(
  {
    id: 'P6-31',
    name: 'Zero placeholder assignments',
    datasets: P6,
    description: 'Assignments with no budget, actual or remaining hours.',
    logic: 'Budget = Actual = Remaining = 0 (±0.005 h).',
    thresholds: [],
    severityRules: [sev('info', 'any row')],
    entity: 'team',
    showMeChartPresetId: 'p6.table',
  },
  (ctx, def) =>
    groupedRowCheck(def, ctx, {
      flag: (r) =>
        Math.abs(r.budgetHrs) <= HOURS_EPS &&
        Math.abs(r.actualHrs) <= HOURS_EPS &&
        Math.abs(r.remainingHrs) <= HOURS_EPS,
      severity: () => 'info',
      describe: (rows) => `${rowsText(rows.length)} are all-zero placeholders`,
      hours: () => 0,
    }),
);
