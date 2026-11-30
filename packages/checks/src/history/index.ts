/**
 * P6 history checks on `fact_history` (Query3 / P6_History): H-01 … H-14.
 *
 * @packageDocumentation
 */
import type {
  CheckDefinition,
  CheckResult,
  DatasetBundle,
  FactHistory,
  Finding,
} from '@chartmaker/contracts';
import { defineCheck, sev, th } from '../define';
import type { CheckContext } from '../types';
import { asgBundles, asgRows, chronological, histBundles, histRows, ids } from '../util/bundles';
import { serialToIso, weekdayMon0 } from '../util/dates';
import { fmtHours, fmtPct } from '../util/format';
import { makeFinding, makeResult, notEnoughData, numT, valuesClause } from '../util/result';
import { compareCodes, median } from '../util/stats';

const HIST = ['p6-history' as const];

function noHist(def: CheckDefinition, ctx: CheckContext): CheckResult {
  return notEnoughData(def, ctx.thresholds, 'no P6 history rows in the current scope');
}

function projectFilter(project: string): Finding['showMe']['filter'] {
  return [valuesClause('project', [project])];
}

function sumHours(rows: readonly FactHistory[]): number {
  return rows.reduce((s, r) => s + r.actualHrs, 0);
}

function groupBy<T>(rows: readonly T[], key: (r: T) => string): Map<string, T[]> {
  const m = new Map<string, T[]>();
  for (const r of rows) {
    const k = key(r);
    const l = m.get(k);
    if (l) l.push(r);
    else m.set(k, [r]);
  }
  return m;
}

/** Latest Period Start of a history dataset (HistEnd). */
export function histEndOf(rows: readonly FactHistory[]): number {
  let m = -Infinity;
  for (const r of rows) m = Math.max(m, r.periodStart);
  return m;
}

/** H-01 Negative weekly hours. */
export const H01 = defineCheck(
  {
    id: 'H-01',
    name: 'Negative weekly hours',
    datasets: HIST,
    description:
      'History rows with negative actual hours (P6 corrections), netted into the weekly totals.',
    logic:
      'Rows with Actual Hrs < 0, counted with their hours per project; a single row below −{largeNegative} h is Review.',
    thresholds: [th('largeNegative', 'Large negative row', 5000, 'hours', { min: 0, max: 1e7 })],
    severityRules: [sev('review', 'a row < −{largeNegative}'), sev('info', 'any negative row')],
    entity: 'project',
    showMeChartPresetId: 'hist.weekly.line',
  },
  (ctx, def) => {
    const t = ctx.thresholds;
    const bundles = histBundles(ctx);
    if (bundles.length === 0) return noHist(def, ctx);
    const large = numT(t, 'largeNegative', 5000);
    const findings: Finding[] = [];
    const counts: Record<string, number> = {
      rows: 0,
      hours: 0,
      min: 0,
      rows6: 0,
      hours6: 0,
      countedRows: 0,
      countedHours: 0,
    };
    for (const b of bundles) {
      const neg = histRows(b).filter((r) => r.actualHrs < 0);
      counts.rows! += neg.length;
      counts.hours! += sumHours(neg);
      counts.min = Math.min(counts.min!, ...neg.map((r) => r.actualHrs));
      const six = neg.filter((r) => r.isSixHundreds);
      counts.rows6! += six.length;
      counts.hours6! += sumHours(six);
      const counted = neg.filter((r) => r.isCountedHull);
      counts.countedRows! += counted.length;
      counts.countedHours! += sumHours(counted);
      for (const [p, rows] of [...groupBy(neg, (r) => r.project).entries()].sort((a, c) =>
        a[0] < c[0] ? -1 : 1,
      )) {
        const min = Math.min(...rows.map((r) => r.actualHrs));
        findings.push(
          makeFinding(def, t, {
            key: p,
            label: p,
            datasetId: b.meta.id,
            severity: min < -large ? 'review' : 'info',
            message:
              `${p}: ${rows.length} negative history row(s), ${fmtHours(sumHours(rows))} h (largest ${fmtHours(min)} h) – P6 corrections, ` +
              `netted into the weekly totals${min < -large ? `; a single row is below −${fmtHours(large)} h` : ''}.`,
            values: { rows: rows.length, hours: sumHours(rows), min },
            hours: -sumHours(rows),
            sourceRefs: rows.map((r) => r.sourceRef),
            filter: projectFilter(p),
          }),
        );
      }
    }
    return makeResult(def, t, findings, {
      datasetIds: ids(bundles),
      counts,
      value: counts.rows ?? 0,
    });
  },
);

/** Data date for a history dataset: the paired assignment upload, else the history's own flag. */
function dataDateFor(ctx: CheckContext, b: DatasetBundle): number | null {
  const asg = asgBundles(ctx);
  const same =
    asg.find((a) => a.meta.fileName === b.meta.fileName) ?? chronological(asg)[asg.length - 1];
  if (same) return Math.max(...asgRows(same).map((r) => r.dataDate));
  return null;
}

/** H-02 Periods after the data date. */
export const H02 = defineCheck(
  {
    id: 'H-02',
    name: 'Periods after the data date',
    datasets: ['p6-history', 'p6-assignments'],
    description: 'History periods starting after the P6 data date.',
    logic:
      'Period Start > data date (from the assignment upload; else the rows’ isAfterDataDate flag).',
    thresholds: [],
    severityRules: [sev('info', 'each period after the data date')],
    entity: 'period',
    showMeChartPresetId: 'hist.weekly.line',
  },
  (ctx, def) => {
    const t = ctx.thresholds;
    const bundles = histBundles(ctx);
    if (bundles.length === 0) return noHist(def, ctx);
    const findings: Finding[] = [];
    const counts: Record<string, number> = { periods: 0, rows: 0, hours: 0, rows6: 0, hours6: 0 };
    for (const b of bundles) {
      const dd = dataDateFor(ctx, b);
      const after = histRows(b).filter((r) =>
        dd !== null ? r.periodStart > dd : r.isAfterDataDate,
      );
      counts.rows! += after.length;
      counts.hours! += sumHours(after);
      counts.rows6! += after.filter((r) => r.isSixHundreds).length;
      counts.hours6! += sumHours(after.filter((r) => r.isSixHundreds));
      for (const [ps, rows] of [...groupBy(after, (r) => String(r.periodStart)).entries()].sort(
        (a, c) => Number(a[0]) - Number(c[0]),
      )) {
        counts.periods!++;
        findings.push(
          makeFinding(def, t, {
            key: serialToIso(Number(ps)),
            label: serialToIso(Number(ps)),
            datasetId: b.meta.id,
            severity: 'info',
            message:
              `Period ${serialToIso(Number(ps))} starts after the data date${dd !== null ? ` ${serialToIso(dd)}` : ''}: ` +
              `${rows.length} row(s), ${fmtHours(sumHours(rows))} h booked in a future period.`,
            values: { rows: rows.length, hours: sumHours(rows) },
            hours: sumHours(rows),
            filter: [],
          }),
        );
      }
    }
    return makeResult(def, t, findings, {
      datasetIds: ids(bundles),
      counts,
      value: counts.periods ?? 0,
    });
  },
);

/** H-03 Calendar integrity. */
export const H03 = defineCheck(
  {
    id: 'H-03',
    name: 'Calendar integrity',
    datasets: HIST,
    description: 'Missing weeks and malformed periods in the history calendar.',
    logic:
      'Missing Mondays between the first and last Period Start (Review); Period Start not a Monday, Period End ≠ ' +
      'Start + 6, Period Name ≠ Start, or a time of day ≠ midnight (High).',
    thresholds: [],
    severityRules: [sev('high', 'malformed period'), sev('review', 'missing week')],
    entity: 'period',
    showMeChartPresetId: 'hist.weekly.line',
  },
  (ctx, def) => {
    const t = ctx.thresholds;
    const bundles = histBundles(ctx);
    if (bundles.length === 0) return noHist(def, ctx);
    const findings: Finding[] = [];
    const counts: Record<string, number> = {
      expectedWeeks: 0,
      presentWeeks: 0,
      missingWeeks: 0,
      malformedRows: 0,
    };
    for (const b of bundles) {
      const rows = histRows(b);
      const have = new Set(rows.map((r) => r.periodStart));
      const first = Math.min(...have);
      const last = Math.max(...have);
      let expected = 0;
      for (let s = first; s <= last; s += 7) {
        expected++;
        if (have.has(s)) continue;
        counts.missingWeeks!++;
        findings.push(
          makeFinding(def, t, {
            key: `missing:${serialToIso(s)}`,
            label: serialToIso(s),
            datasetId: b.meta.id,
            severity: 'review',
            message: `No history rows for the week starting ${serialToIso(s)} (between ${serialToIso(first)} and ${serialToIso(last)}).`,
            values: { week: serialToIso(s) },
            filter: [],
          }),
        );
      }
      counts.expectedWeeks! += expected;
      counts.presentWeeks! += have.size;
      const bad = rows.filter(
        (r) =>
          weekdayMon0(r.periodStart) !== 0 ||
          r.periodEnd - r.periodStart !== 6 ||
          r.periodName !== serialToIso(r.periodStart) ||
          r.periodStart % 1 !== 0 ||
          r.periodEnd % 1 !== 0,
      );
      counts.malformedRows! += bad.length;
      for (const [ps, list] of groupBy(bad, (r) => serialToIso(r.periodStart)))
        findings.push(
          makeFinding(def, t, {
            key: `malformed:${ps}`,
            label: ps,
            datasetId: b.meta.id,
            severity: 'high',
            message: `Period ${ps}: ${list.length} row(s) with a malformed period (start not a Monday, end ≠ start + 6, name ≠ start or a time of day).`,
            values: { rows: list.length },
            sourceRefs: list.map((r) => r.sourceRef),
            filter: [],
          }),
        );
    }
    return makeResult(def, t, findings, { datasetIds: ids(bundles), counts });
  },
);

/** Exact-row duplicate statistics between projects (key = Period Start, Team, Actual Hrs, Activities Worked). */
export interface ProjectDuplicate {
  project: string;
  rows: number;
  bestMatch: string;
  matched: number;
  share: number;
}

function rowKey(r: FactHistory): string {
  return `${r.periodStart}|${r.team}|${r.actualHrs}|${r.activitiesWorked}`;
}

/** For every project, the other project holding most of its (distinct) rows identically. */
export function exactDuplicates(rows: readonly FactHistory[]): ProjectDuplicate[] {
  const keys = new Map<string, Set<string>>();
  for (const r of rows) {
    const s = keys.get(r.project) ?? new Set<string>();
    s.add(rowKey(r));
    keys.set(r.project, s);
  }
  const owners = new Map<string, string[]>();
  for (const [p, s] of keys) for (const k of s) owners.set(k, [...(owners.get(k) ?? []), p]);
  const out: ProjectDuplicate[] = [];
  for (const [p, s] of keys) {
    const hits = new Map<string, number>();
    for (const k of s)
      for (const q of owners.get(k)!) if (q !== p) hits.set(q, (hits.get(q) ?? 0) + 1);
    let best = '';
    let n = 0;
    for (const [q, c] of [...hits.entries()].sort((a, c2) => (a[0] < c2[0] ? -1 : 1)))
      if (c > n) [best, n] = [q, c];
    out.push({
      project: p,
      rows: s.size,
      bestMatch: best,
      matched: n,
      share: s.size ? n / s.size : 0,
    });
  }
  return out.sort((a, c) => c.share - a.share || (a.project < c.project ? -1 : 1));
}

/** H-04 Hours on hulls not counted / copies duplicating a real hull. */
export const H04 = defineCheck(
  {
    id: 'H-04',
    name: 'Hours on hulls not counted / copies duplicating a real hull',
    datasets: HIST,
    description:
      '600s hours on projects outside the counted list, and projects whose rows copy another project.',
    logic:
      '(a) 600s hours on projects not in the counted list with Period Start > HistEnd − 7 × {recentWeeks} days ' +
      '(workbook RB-12 definition) – Info; (b) share of a project’s distinct rows (Period Start, Team, Actual Hrs, ' +
      'Activities Worked) found identically in another project ≥ {duplicateShare} – Review.',
    thresholds: [
      th('recentWeeks', 'Recent window', 26, 'weeks', { min: 1, max: 156 }),
      th('duplicateShare', 'Duplicate share at least', 0.99, 'fraction', { min: 0.5, max: 1 }),
    ],
    severityRules: [
      sev('review', 'copy of another project'),
      sev('info', 'hours on a project not counted'),
    ],
    entity: 'project',
    showMeChartPresetId: 'hist.duplicates.table',
  },
  (ctx, def) => {
    const t = ctx.thresholds;
    const bundles = histBundles(ctx);
    if (bundles.length === 0) return noHist(def, ctx);
    const weeks = numT(t, 'recentWeeks', 26);
    const dupShare = numT(t, 'duplicateShare', 0.99);
    const findings: Finding[] = [];
    const counts: Record<string, number> = {
      recentHoursNotCounted: 0,
      allTimeHoursNotCounted: 0,
      copies: 0,
    };
    for (const b of bundles) {
      const rows = histRows(b);
      const end = histEndOf(rows);
      const notCounted = rows.filter((r) => r.isSixHundreds && !r.isCountedHull);
      counts.allTimeHoursNotCounted! += sumHours(notCounted);
      const recent = notCounted.filter((r) => r.periodStart > end - 7 * weeks);
      counts.recentHoursNotCounted! += sumHours(recent);
      for (const [p, list] of [...groupBy(recent, (r) => r.project).entries()].sort((a, c) =>
        a[0] < c[0] ? -1 : 1,
      )) {
        const h = sumHours(list);
        if (Math.abs(h) < 1e-9) continue;
        findings.push(
          makeFinding(def, t, {
            key: `notCounted:${p}`,
            label: p,
            datasetId: b.meta.id,
            severity: 'info',
            message: `${p}: ${fmtHours(h)} h of 600s history in the last ${weeks} weeks (after ${serialToIso(end - 7 * weeks)}) are on a project not counted in capacity.`,
            values: { hours: h, rows: list.length },
            hours: h,
            filter: projectFilter(p),
          }),
        );
      }
      for (const d of exactDuplicates(rows)) {
        if (d.share < dupShare - 1e-12 || d.rows === 0) continue;
        counts.copies!++;
        findings.push(
          makeFinding(def, t, {
            key: `copy:${d.project}`,
            label: d.project,
            datasetId: b.meta.id,
            severity: 'review',
            message: `${d.project}: ${fmtPct(d.share, 2)} of its ${d.rows} rows are identical rows of ${d.bestMatch} – a copy or snapshot of that project.`,
            values: { share: d.share, rows: d.rows, bestMatch: d.bestMatch, matched: d.matched },
            filter: projectFilter(d.project),
          }),
        );
      }
    }
    return makeResult(def, t, findings, {
      datasetIds: ids(bundles),
      counts,
      value: counts.recentHoursNotCounted ?? 0,
    });
  },
);

/** Spike-and-reversal events of one weekly series (missing weeks = 0). */
export function spikeReversals(
  values: readonly number[],
  multiple: number,
  within: number,
  medianWeeks: number,
): {
  spikes: number;
  events: { index: number; spike: number; median: number; reversal: number }[];
} {
  let spikes = 0;
  const events: { index: number; spike: number; median: number; reversal: number }[] = [];
  for (let i = medianWeeks; i < values.length; i++) {
    const med = median(values.slice(i - medianWeeks, i)) ?? 0;
    const v = values[i]!;
    if (!(med > 0 && v > multiple * med)) continue;
    spikes++;
    const rev = values.slice(i + 1, i + 1 + within).filter((x) => x <= -0.5 * (v - med));
    if (rev.length)
      events.push({ index: i, spike: v, median: med, reversal: rev.reduce((s, x) => s + x, 0) });
  }
  return { spikes, events };
}

/** H-05 Spike-and-reversal weeks. */
export const H05 = defineCheck(
  {
    id: 'H-05',
    name: 'Spike-and-reversal weeks',
    datasets: HIST,
    description:
      'Weeks far above the recent median that are reversed by a large negative soon after.',
    logic:
      'Weekly series of 600s counted-hull history per project × team and per team (missing weeks = 0); spike: v > ' +
      '{multiple} × median of the previous {medianWeeks} weeks (median > 0); reversal: a value ≤ −0.5 × (v − median) ' +
      'within the next {withinWeeks} weeks.',
    thresholds: [
      th('multiple', 'Spike multiple', 2, 'multiple', { min: 1, max: 50 }),
      th('withinWeeks', 'Reversal within', 2, 'weeks', { min: 1, max: 26 }),
      th('medianWeeks', 'Median window', 13, 'weeks', { min: 2, max: 52 }),
    ],
    severityRules: [sev('review', 'each spike followed by a reversal')],
    entity: 'team',
    showMeChartPresetId: 'hist.weekly.line',
  },
  (ctx, def) => {
    const t = ctx.thresholds;
    const bundles = histBundles(ctx);
    if (bundles.length === 0) return noHist(def, ctx);
    const mult = numT(t, 'multiple', 2);
    const within = Math.round(numT(t, 'withinWeeks', 2));
    const medWeeks = Math.round(numT(t, 'medianWeeks', 13));
    const findings: Finding[] = [];
    const counts: Record<string, number> = {
      seriesSpikes: 0,
      seriesEvents: 0,
      teamSpikes: 0,
      teamEvents: 0,
    };
    for (const b of bundles) {
      const all = histRows(b);
      const starts = all.map((r) => r.periodStart);
      const first = Math.min(...starts);
      const last = Math.max(...starts);
      const n = Math.round((last - first) / 7) + 1;
      const rows = all.filter((r) => r.isCountedHull && r.isSixHundreds);
      const scan = (key: string, list: FactHistory[], kind: 'series' | 'team'): void => {
        const v = new Array<number>(n).fill(0);
        for (const r of list) {
          const i = Math.round((r.periodStart - first) / 7);
          if (i >= 0 && i < n) v[i]! += r.actualHrs;
        }
        const res = spikeReversals(v, mult, within, medWeeks);
        counts[`${kind}Spikes`]! += res.spikes;
        counts[`${kind}Events`]! += res.events.length;
        for (const e of res.events) {
          const wk = serialToIso(first + 7 * e.index);
          const team = list[0]!.team;
          findings.push(
            makeFinding(def, t, {
              key: `${kind}:${key}:${wk}`,
              kind: 'team',
              label: kind === 'team' ? `Team ${team}` : `${list[0]!.project} team ${team}`,
              datasetId: b.meta.id,
              severity: 'review',
              message:
                `${kind === 'team' ? `Team ${team} (counted hulls)` : `${list[0]!.project} team ${team}`}: week ${wk} booked ` +
                `${fmtHours(e.spike)} h, over ${mult}× the ${medWeeks}-week median ${fmtHours(e.median)} h, and ${fmtHours(e.reversal)} h ` +
                `were reversed within ${within} week(s).`,
              values: { week: wk, spike: e.spike, median: e.median, reversal: e.reversal },
              hours: e.spike,
              filter: [valuesClause('team', [team])],
            }),
          );
        }
      };
      for (const [k, list] of groupBy(rows, (r) => `${r.project}|${r.team}`))
        scan(k, list, 'series');
      for (const [k, list] of groupBy(rows, (r) => r.team)) scan(k, list, 'team');
    }
    return makeResult(def, t, findings, { datasetIds: ids(bundles), counts });
  },
);

/** H-06 Department-level codes. */
export const H06 = defineCheck(
  {
    id: 'H-06',
    name: 'Department-level codes',
    datasets: HIST,
    description:
      '4-digit 6x00 team codes – department-level bookings added to their family, never to a team.',
    logic:
      '4-digit 6x00 team codes with rows and hours per code; a row whose hours equal the sum of its family’s 3-digit ' +
      'rows in the same project-week would be a roll-up (double counting → High).',
    thresholds: [],
    severityRules: [
      sev('high', 'a row equals the family sum'),
      sev('info', 'each department-level code'),
    ],
    entity: 'department',
    showMeChartPresetId: 'hist.byProject.stacked',
  },
  (ctx, def) => {
    const t = ctx.thresholds;
    const bundles = histBundles(ctx);
    if (bundles.length === 0) return noHist(def, ctx);
    const findings: Finding[] = [];
    const counts: Record<string, number> = {
      rows: 0,
      hours: 0,
      codes: 0,
      countedRows: 0,
      countedHours: 0,
      rollupMatches: 0,
    };
    for (const b of bundles) {
      const rows = histRows(b);
      const dept = rows.filter((r) => /^6\d00$/.test(r.team));
      const famSum = new Map<string, number>();
      for (const r of rows)
        if (/^6\d\d$/.test(r.team)) {
          const k = `${r.project}|${r.periodStart}|${r.family}`;
          famSum.set(k, (famSum.get(k) ?? 0) + r.actualHrs);
        }
      for (const [code, list] of [...groupBy(dept, (r) => r.team).entries()].sort((a, c) =>
        compareCodes(a[0], c[0]),
      )) {
        counts.codes!++;
        counts.rows! += list.length;
        counts.hours! += sumHours(list);
        const counted = list.filter((r) => r.isCountedHull);
        counts.countedRows! += counted.length;
        counts.countedHours! += sumHours(counted);
        const roll = list.filter((r) => {
          const s = famSum.get(`${r.project}|${r.periodStart}|${r.family}`);
          return s !== undefined && Math.abs(s - r.actualHrs) < 0.005 && r.actualHrs !== 0;
        });
        counts.rollupMatches! += roll.length;
        findings.push(
          makeFinding(def, t, {
            key: code,
            label: code,
            datasetId: b.meta.id,
            severity: roll.length > 0 ? 'high' : 'info',
            message:
              `${code}: ${list.length} department-level row(s), ${fmtHours(sumHours(list))} h – added to family ${list[0]!.family}, ` +
              `not to a team` +
              (roll.length > 0
                ? `; ${roll.length} row(s) equal the family's 3-digit sum (possible double counting).`
                : '; no row equals its family sum (not a roll-up).'),
            values: { rows: list.length, hours: sumHours(list), rollupMatches: roll.length },
            hours: sumHours(list),
            sourceRefs: roll.map((r) => r.sourceRef),
            filter: [valuesClause('team', [code])],
          }),
        );
      }
    }
    return makeResult(def, t, findings, { datasetIds: ids(bundles), counts });
  },
);

/** H-07 Hours per activity outliers. */
export const H07 = defineCheck(
  {
    id: 'H-07',
    name: 'Hours per activity outliers',
    datasets: HIST,
    description: 'Rows whose hours per activity worked are extreme for their team.',
    logic:
      'Rows with hours > 0: modified z on log(hours ÷ Activities Worked) within each team with ≥ {minRows} rows ' +
      '(MAD = 0 skipped); |z| > {z} is an outlier.',
    thresholds: [
      th('z', 'Modified z above', 3.5, 'z-score', { min: 0, max: 20 }),
      th('minRows', 'Minimum rows per team', 10, 'count', { min: 2, max: 10000 }),
    ],
    severityRules: [sev('info', 'each team with outliers')],
    entity: 'team',
    showMeChartPresetId: 'hist.weekly.line',
  },
  (ctx, def) => {
    const t = ctx.thresholds;
    const bundles = histBundles(ctx);
    if (bundles.length === 0) return noHist(def, ctx);
    const zLim = numT(t, 'z', 3.5);
    const minRows = numT(t, 'minRows', 10);
    const findings: Finding[] = [];
    const counts: Record<string, number> = { rowsPositive: 0, outliers: 0 };
    for (const b of bundles) {
      const pos = histRows(b).filter((r) => r.actualHrs > 0 && r.activitiesWorked > 0);
      counts.rowsPositive! += pos.length;
      const hpa = pos.map((r) => r.actualHrs / r.activitiesWorked);
      counts.medianHoursPerActivity = median(hpa) ?? 0;
      for (const [team, list] of [...groupBy(pos, (r) => r.team).entries()].sort((a, c) =>
        compareCodes(a[0], c[0]),
      )) {
        if (list.length < minRows) continue;
        const lg = list.map((r) => Math.log(r.actualHrs / r.activitiesWorked));
        const med = median(lg)!;
        const mad = median(lg.map((x) => Math.abs(x - med)))!;
        if (mad === 0) continue;
        const out = list.filter((_r, i) => Math.abs((0.6745 * (lg[i]! - med)) / mad) > zLim);
        if (out.length === 0) continue;
        counts.outliers! += out.length;
        findings.push(
          makeFinding(def, t, {
            key: team,
            label: `Team ${team}`,
            datasetId: b.meta.id,
            severity: 'info',
            message: `Team ${team}: ${out.length} history row(s) have extreme hours per activity worked (|modified z| > ${zLim} on the log scale; team median ${fmtHours(Math.exp(med))} h/activity).`,
            values: { outliers: out.length, medianHoursPerActivity: Math.exp(med) },
            hours: sumHours(out),
            sourceRefs: out.map((r) => r.sourceRef),
            filter: [valuesClause('team', [team])],
          }),
        );
      }
    }
    return makeResult(def, t, findings, {
      datasetIds: ids(bundles),
      counts,
      value: counts.outliers ?? 0,
    });
  },
);

/** A pair of projects whose history rows are (nearly) identical in their overlap period. */
export interface DuplicatePair {
  /** Project whose rows are duplicated (the direction with the higher share). */
  a: string;
  /** Project holding the identical rows. */
  b: string;
  /** Share of all of `a`'s distinct rows found identically in `b` (the larger of the two directions). */
  share: number;
  /** Largest share of either project's rows inside the overlap period found in the other. */
  overlapShare: number;
  /** Hours of the matched rows. */
  hours: number;
  /** Weeks both projects have rows in. */
  overlapWeeks: number;
  /** `a` is counted in capacity. */
  aCounted: boolean;
  /** `b` is counted in capacity. */
  bCounted: boolean;
  /** Both are counted. */
  bothCounted: boolean;
}

/**
 * Project pairs sharing identical rows (Period Start, Team, Actual Hrs, Activities Worked) whose identical-row share
 * reaches `minShare` in either direction, over all rows or inside the overlap period (the reported share is the
 * all-rows share of the direction with the larger share: T.120 → S.040 94.68 %). With `countedOnly`, pairs where neither project
 * is counted in capacity are skipped.
 */
export function duplicatePairs(
  rows: readonly FactHistory[],
  minShare: number,
  countedOnly: boolean,
): DuplicatePair[] {
  const byProject = groupBy(rows, (r) => r.project);
  const counted = new Map<string, boolean>();
  const copy = new Map<string, boolean>();
  const keyRows = new Map<string, Map<string, FactHistory>>();
  const periods = new Map<string, Set<number>>();
  for (const [p, list] of byProject) {
    counted.set(
      p,
      list.some((r) => r.isCountedHull),
    );
    copy.set(
      p,
      list.some((r) => r.isCopy),
    );
    const m = new Map<string, FactHistory>();
    for (const r of list) m.set(rowKey(r), r);
    keyRows.set(p, m);
    periods.set(p, new Set(list.map((r) => r.periodStart)));
  }
  const owners = new Map<string, string[]>();
  for (const [p, m] of keyRows)
    for (const k of m.keys()) owners.set(k, [...(owners.get(k) ?? []), p]);
  const candidates = new Set<string>();
  for (const ps of owners.values())
    for (let i = 0; i < ps.length; i++)
      for (let j = i + 1; j < ps.length; j++) candidates.add([ps[i]!, ps[j]!].sort().join('|'));
  const out: DuplicatePair[] = [];
  for (const c of [...candidates].sort()) {
    const [p, q] = c.split('|') as [string, string];
    if (countedOnly && !counted.get(p) && !counted.get(q)) continue;
    const ov = new Set([...periods.get(p)!].filter((x) => periods.get(q)!.has(x)));
    const dir = (a: string, z: string): { share: number; overlapShare: number; hours: number } => {
      const all = [...keyRows.get(a)!.entries()];
      const hit = all.filter(([k]) => keyRows.get(z)!.has(k));
      const inOverlap = all.filter(([, r]) => ov.has(r.periodStart)).length;
      return {
        share: all.length ? hit.length / all.length : 0,
        overlapShare: inOverlap ? hit.length / inOverlap : 0,
        hours: hit.reduce((s, [, r]) => s + r.actualHrs, 0),
      };
    };
    const ab = dir(p, q);
    const ba = dir(q, p);
    // On a tie the copy (or else the later code, e.g. S.041-1 over S.041, T.120 over S.040) is the duplicate.
    const pFirst =
      ab.share !== ba.share
        ? ab.share > ba.share
        : copy.get(p) !== copy.get(q)
          ? !!copy.get(p)
          : p > q;
    const [a, z, best] = pFirst ? ([p, q, ab] as const) : ([q, p, ba] as const);
    const overlapShare = Math.max(ab.overlapShare, ba.overlapShare);
    if (Math.max(best.share, overlapShare) < minShare - 1e-12) continue;
    const ac = !!counted.get(a);
    const zc = !!counted.get(z);
    out.push({
      a,
      b: z,
      share: best.share,
      overlapShare,
      hours: best.hours,
      overlapWeeks: ov.size,
      aCounted: ac,
      bCounted: zc,
      bothCounted: ac && zc,
    });
  }
  return out;
}

/** H-08 Counted hull duplicates another hull. */
export const H08 = defineCheck(
  {
    id: 'H-08',
    name: 'Counted hull duplicates another hull',
    datasets: HIST,
    description:
      'Two projects with (nearly) identical history where at least one is counted in capacity.',
    logic:
      'For project pairs sharing identical rows (Period Start, Team, Actual Hrs, Activities Worked): share of a ' +
      'project’s rows found in the other – over all its rows or inside the overlap period, either direction; ≥ ' +
      '{share} with at least one project counted is flagged – High when both are counted (double counting in ' +
      'capacity), Review otherwise. The reported share is the all-rows share (T.120 in S.040: 94.68 %).',
    thresholds: [
      th('share', 'Identical-row share at least', 0.9, 'fraction', { min: 0.5, max: 1 }),
    ],
    severityRules: [sev('high', 'both counted'), sev('review', 'one counted')],
    entity: 'project',
    showMeChartPresetId: 'hist.duplicates.table',
  },
  (ctx, def) => {
    const t = ctx.thresholds;
    const bundles = histBundles(ctx);
    if (bundles.length === 0) return noHist(def, ctx);
    const share = numT(t, 'share', 0.9);
    const findings: Finding[] = [];
    let pairs = 0;
    for (const b of bundles)
      for (const d of duplicatePairs(histRows(b), share, true)) {
        pairs++;
        findings.push(
          makeFinding(def, t, {
            key: `${d.a}~${d.b}`,
            label: `${d.a} vs ${d.b}`,
            datasetId: b.meta.id,
            severity: d.bothCounted ? 'high' : 'review',
            message:
              `${d.a} duplicates ${fmtPct(d.share, 2)} of its rows in ${d.b}'s history (${fmtPct(d.overlapShare, 2)} over their ${d.overlapWeeks} shared week(s); ` +
              `${fmtHours(d.hours)} h)` +
              (d.bothCounted
                ? ' and both are counted in capacity – double counting.'
                : `; ${d.aCounted ? d.a : d.b} is counted in capacity.`),
            values: {
              share: d.share,
              overlapShare: d.overlapShare,
              hours: d.hours,
              a: d.a,
              b: d.b,
              bothCounted: d.bothCounted,
            },
            hours: d.hours,
            filter: [valuesClause('project', [d.a, d.b])],
          }),
        );
      }
    return makeResult(def, t, findings, { datasetIds: ids(bundles), counts: { pairs } });
  },
);

/** History upload pairs (previous → current). */
function historyPairs(ctx: CheckContext): [DatasetBundle, DatasetBundle][] {
  const list = chronological(histBundles(ctx));
  const out: [DatasetBundle, DatasetBundle][] = [];
  for (let i = 1; i < list.length; i++) out.push([list[i - 1]!, list[i]!]);
  return out;
}

/** H-09 New or removed projects between history uploads. */
export const H09 = defineCheck(
  {
    id: 'H-09',
    name: 'New or removed projects between history uploads',
    datasets: HIST,
    description: 'Projects present in one history pull only.',
    logic:
      'Projects of the previous pull missing from the current one (removed) and vice versa (new), with row counts.',
    thresholds: [],
    severityRules: [sev('info', 'each new or removed project')],
    entity: 'project',
    showMeChartPresetId: 'x.diff.table',
  },
  (ctx, def) => {
    const t = ctx.thresholds;
    const pairs = historyPairs(ctx);
    if (pairs.length === 0)
      return notEnoughData(def, t, 'needs two uploads of P6 history to compare');
    const findings: Finding[] = [];
    for (const [a, b] of pairs) {
      const pa = groupBy(histRows(a), (r) => r.project);
      const pb = groupBy(histRows(b), (r) => r.project);
      for (const [p, list, kind] of [
        ...[...pb.entries()].filter(([p]) => !pa.has(p)).map(([p, l]) => [p, l, 'new'] as const),
        ...[...pa.entries()]
          .filter(([p]) => !pb.has(p))
          .map(([p, l]) => [p, l, 'removed'] as const),
      ])
        findings.push(
          makeFinding(def, t, {
            key: `${kind}:${p}`,
            label: p,
            datasetId: b.meta.id,
            severity: 'info',
            message: `${p} is ${kind === 'new' ? `new in ${b.meta.name}` : `no longer in ${b.meta.name}`} (${list.length} rows, ${fmtHours(sumHours(list))} h).`,
            values: { change: kind, rows: list.length, hours: sumHours(list) },
            hours: sumHours(list),
            filter: projectFilter(p),
          }),
        );
    }
    return makeResult(def, t, findings, {
      datasetIds: pairs.flatMap(([a, b]) => [a.meta.id, b.meta.id]),
    });
  },
);

/** H-10 Rolling-window shift between uploads. */
export const H10 = defineCheck(
  {
    id: 'H-10',
    name: 'Rolling-window shift between uploads',
    datasets: HIST,
    description: 'Periods dropped from the start or added at the end between two history pulls.',
    logic:
      'Period Starts of the previous pull missing from the current one (dropped) and new ones (added), with rows and hours.',
    thresholds: [],
    severityRules: [sev('info', 'each dropped or added period')],
    entity: 'period',
    showMeChartPresetId: 'x.diff.table',
  },
  (ctx, def) => {
    const t = ctx.thresholds;
    const pairs = historyPairs(ctx);
    if (pairs.length === 0)
      return notEnoughData(def, t, 'needs two uploads of P6 history to compare');
    const findings: Finding[] = [];
    for (const [a, b] of pairs) {
      const pa = groupBy(histRows(a), (r) => String(r.periodStart));
      const pb = groupBy(histRows(b), (r) => String(r.periodStart));
      const diffs = [
        ...[...pa.entries()]
          .filter(([p]) => !pb.has(p))
          .map(([p, l]) => [p, l, 'dropped'] as const),
        ...[...pb.entries()].filter(([p]) => !pa.has(p)).map(([p, l]) => [p, l, 'added'] as const),
      ].sort((x, y) => Number(x[0]) - Number(y[0]));
      for (const [p, list, kind] of diffs)
        findings.push(
          makeFinding(def, t, {
            key: `${kind}:${serialToIso(Number(p))}`,
            label: serialToIso(Number(p)),
            datasetId: b.meta.id,
            severity: 'info',
            message: `Week ${serialToIso(Number(p))} was ${kind} between ${a.meta.name} and ${b.meta.name} (${list.length} rows, ${fmtHours(sumHours(list))} h).`,
            values: { change: kind, rows: list.length, hours: sumHours(list) },
            hours: sumHours(list),
            filter: [],
          }),
        );
    }
    return makeResult(def, t, findings, {
      datasetIds: pairs.flatMap(([a, b]) => [a.meta.id, b.meta.id]),
    });
  },
);

/** H-11 Zero-hour rows. */
export const H11 = defineCheck(
  {
    id: 'H-11',
    name: 'Zero-hour rows',
    datasets: HIST,
    description: 'History rows with zero hours but activities worked (net-zero corrections).',
    logic: 'Actual Hrs = 0 with Activities Worked ≥ 1, per project.',
    thresholds: [],
    severityRules: [sev('info', 'each project with zero-hour rows')],
    entity: 'project',
    showMeChartPresetId: 'hist.weekly.line',
  },
  (ctx, def) => {
    const t = ctx.thresholds;
    const bundles = histBundles(ctx);
    if (bundles.length === 0) return noHist(def, ctx);
    const findings: Finding[] = [];
    let n = 0;
    for (const b of bundles) {
      const zero = histRows(b).filter((r) => r.actualHrs === 0 && r.activitiesWorked >= 1);
      n += zero.length;
      for (const [p, list] of [...groupBy(zero, (r) => r.project).entries()].sort((a, c) =>
        a[0] < c[0] ? -1 : 1,
      ))
        findings.push(
          makeFinding(def, t, {
            key: p,
            label: p,
            datasetId: b.meta.id,
            severity: 'info',
            message: `${p}: ${list.length} history row(s) with 0 hours but activities worked (net-zero corrections).`,
            values: { rows: list.length },
            sourceRefs: list.map((r) => r.sourceRef),
            filter: projectFilter(p),
          }),
        );
    }
    return makeResult(def, t, findings, {
      datasetIds: ids(bundles),
      counts: { rows: n },
      value: n,
    });
  },
);

/** H-12 Hours in periods after the refresh date. */
export const H12 = defineCheck(
  {
    id: 'H-12',
    name: 'Hours in periods after the refresh date',
    datasets: HIST,
    description: 'Periods starting after the refresh window derived from the 156-week rule.',
    logic:
      'The query keeps {windowWeeks} weeks back from its refresh date, so the refresh date lies at the first period + ' +
      '{windowWeeks} weeks; periods starting on or after it carry hours booked into future financial periods.',
    thresholds: [th('windowWeeks', 'Query window', 156, 'weeks', { min: 1, max: 1000 })],
    severityRules: [sev('info', 'each period after the refresh window')],
    entity: 'period',
    showMeChartPresetId: 'hist.weekly.line',
  },
  (ctx, def) => {
    const t = ctx.thresholds;
    const bundles = histBundles(ctx);
    if (bundles.length === 0) return noHist(def, ctx);
    const w = numT(t, 'windowWeeks', 156);
    const findings: Finding[] = [];
    for (const b of bundles) {
      const rows = histRows(b);
      const first = Math.min(...rows.map((r) => r.periodStart));
      const refresh = first + 7 * w;
      for (const [p, list] of [
        ...groupBy(
          rows.filter((r) => r.periodStart >= refresh),
          (r) => String(r.periodStart),
        ).entries(),
      ].sort((x, y) => Number(x[0]) - Number(y[0])))
        findings.push(
          makeFinding(def, t, {
            key: serialToIso(Number(p)),
            label: serialToIso(Number(p)),
            datasetId: b.meta.id,
            severity: 'info',
            message: `Period ${serialToIso(Number(p))} starts after the refresh window (first period ${serialToIso(first)} + ${w} weeks = ${serialToIso(refresh)}): ${list.length} row(s), ${fmtHours(sumHours(list))} h in a future financial period.`,
            values: { rows: list.length, hours: sumHours(list) },
            hours: sumHours(list),
            filter: [],
          }),
        );
    }
    return makeResult(def, t, findings, { datasetIds: ids(bundles) });
  },
);

/** H-13 Project Group consistency. */
export const H13 = defineCheck(
  {
    id: 'H-13',
    name: 'Project Group consistency',
    datasets: ['p6-history', 'p6-assignments'],
    description: '`In Scope` history projects are exactly the projects of the assignment upload.',
    logic: 'Project Group = In Scope ⇔ the project is one of the assignment upload’s projects.',
    thresholds: [],
    severityRules: [sev('review', 'each inconsistent project')],
    entity: 'project',
    showMeChartPresetId: 'hist.byProject.stacked',
  },
  (ctx, def) => {
    const t = ctx.thresholds;
    const hist = histBundles(ctx);
    const asg = asgBundles(ctx);
    if (hist.length === 0 || asg.length === 0)
      return notEnoughData(def, t, 'needs both P6 history and P6 assignments in the current scope');
    const findings: Finding[] = [];
    for (const b of hist) {
      const a =
        asg.find((x) => x.meta.fileName === b.meta.fileName) ?? chronological(asg)[asg.length - 1]!;
      const projects = new Set(asgRows(a).map((r) => r.project));
      const groups = new Map<string, Set<string>>();
      for (const r of histRows(b))
        groups.set(r.project, (groups.get(r.project) ?? new Set()).add(r.projectGroup));
      for (const [p, g] of [...groups.entries()].sort((x, y) => (x[0] < y[0] ? -1 : 1))) {
        const inScope = g.has('In Scope');
        if (inScope === projects.has(p) && g.size === 1) continue;
        findings.push(
          makeFinding(def, t, {
            key: p,
            label: p,
            datasetId: b.meta.id,
            severity: 'review',
            message: `${p} has Project Group "${[...g].join('", "')}" but is ${projects.has(p) ? '' : 'not '}a project of the assignment upload.`,
            values: { groups: [...g].join(','), inAssignments: projects.has(p) },
            filter: projectFilter(p),
          }),
        );
      }
    }
    return makeResult(def, t, findings, { datasetIds: [...ids(hist), ...ids(asg)] });
  },
);

/** Recent 26-week and best 13-week (any window) capacity over the 104 weeks ending at HistEnd. */
export function capacityBasis(
  rows: readonly FactHistory[],
  end: number,
  include: (project: string) => boolean,
): { recent26: number; best13: number } {
  const v = new Array<number>(104).fill(0);
  for (const r of rows) {
    if (!r.isSixHundreds || !include(r.project)) continue;
    const i = 103 - Math.round((end - r.periodStart) / 7);
    if (i >= 0 && i < 104) v[i]! += r.actualHrs;
  }
  const recent26 = v.slice(-26).reduce((s, x) => s + x, 0) / 26;
  let best13 = -Infinity;
  for (let i = 12; i < 104; i++)
    best13 = Math.max(best13, v.slice(i - 12, i + 1).reduce((s, x) => s + x, 0) / 13);
  return { recent26, best13 };
}

/** H-14 Capacity-basis sensitivity. */
export const H14 = defineCheck(
  {
    id: 'H-14',
    name: 'Capacity-basis sensitivity',
    datasets: HIST,
    description: 'How much each counted hull moves the Recent 26-week and Best 13-week capacity.',
    logic:
      '600s weekly history of the counted hulls over the 104 weeks ending at HistEnd: Recent 26-week average and ' +
      'Best 13-week average (any window), recomputed with each counted hull left out; a swing above {swing} of the ' +
      'basis is flagged.',
    thresholds: [th('swing', 'Swing above', 0.1, 'fraction', { min: 0, max: 1 })],
    severityRules: [sev('review', 'a hull swings a basis by more than {swing}')],
    entity: 'hull',
    showMeChartPresetId: 'rb.capacity.history',
  },
  (ctx, def) => {
    const t = ctx.thresholds;
    const bundles = histBundles(ctx);
    if (bundles.length === 0) return noHist(def, ctx);
    const swing = numT(t, 'swing', 0.1);
    const findings: Finding[] = [];
    const counts: Record<string, number> = {};
    for (const b of bundles) {
      const rows = histRows(b);
      const end = histEndOf(rows);
      const counted = [
        ...new Set(rows.filter((r) => r.isCountedHull).map((r) => r.project)),
      ].sort();
      if (counted.length === 0) continue;
      const base = capacityBasis(rows, end, (p) => counted.includes(p));
      counts.recent26 = base.recent26;
      counts.best13 = base.best13;
      for (const hull of counted) {
        const w = capacityBasis(rows, end, (p) => p !== hull && counted.includes(p));
        for (const [name, a, z] of [
          ['Best 13-week', base.best13, w.best13],
          ['Recent 26-week', base.recent26, w.recent26],
        ] as const) {
          if (a <= 0) continue;
          const s = (a - z) / a;
          if (Math.abs(s) <= swing) continue;
          findings.push(
            makeFinding(def, t, {
              key: `${hull}:${name}`,
              label: hull,
              datasetId: b.meta.id,
              severity: 'review',
              message: `Leaving ${hull} out moves the ${name} capacity from ${fmtHours(a)} to ${fmtHours(z)} hrs/week (${fmtPct(-s, 1)}; flagged above ${fmtPct(swing, 0)}).`,
              values: { basis: name, with: a, without: z, swing: s },
              hours: a - z,
              filter: projectFilter(hull),
            }),
          );
        }
      }
    }
    if (Object.keys(counts).length === 0)
      return notEnoughData(def, t, 'no history rows on hulls counted in capacity', ids(bundles));
    return makeResult(def, t, findings, { datasetIds: ids(bundles), counts });
  },
);
