/**
 * Cross-dataset checks X-01 … X-06.
 *
 * @packageDocumentation
 */
import type { DatasetBundle, Finding } from '@chartmaker/contracts';
import { defineCheck, sev, th } from '../define';
import { duplicatePairs, histEndOf } from '../history';
import type { CheckContext } from '../types';
import {
  asgBundles,
  asgRows,
  chronological,
  histBundles,
  histRows,
  ids,
  pairedHistory,
  psrBundles,
  psrRows,
  pvaBundles,
  ratioRows,
  teamSheetRows,
  weeklyBundles,
} from '../util/bundles';
import { isoToSerial, mondayOfIsoWeek, serialToIso } from '../util/dates';
import { fmtHours, fmtPct } from '../util/format';
import { makeFinding, makeResult, notEnoughData, numT, valuesClause } from '../util/result';
import { compareCodes } from '../util/stats';

/** X-01 PSR worked hours vs P6 history actuals. */
export const X01 = defineCheck(
  {
    id: 'X-01',
    name: 'PSR worked hours vs P6 history actuals',
    datasets: ['pva-workbook', 'psr-raw', 'p6-history'],
    description:
      'Worked hours reported by the PSR against the P6 weekly actuals, by team, hull and ISO week.',
    logic:
      'By hull, team and report period: PSR/PvA Worked vs P6 history Actual Hrs (non-copy projects, the ISO weeks ' +
      'of the period summed – report 1 = W52 + W01); relative difference |PSR − P6| ÷ |P6| > {tolerance} with both ' +
      'sides ≥ {minHours} h is flagged (P6_Queries: TRSRCFIN reconciles to P6 actuals within 3 %).',
    thresholds: [
      th('tolerance', 'Relative tolerance', 0.03, 'fraction', { min: 0, max: 1 }),
      th('minHours', 'Minimum hours on both sides', 40, 'hours', { min: 0, max: 100000 }),
    ],
    severityRules: [sev('review', 'relative difference > {tolerance} and both ≥ {minHours}')],
    entity: 'team',
    showMeChartPresetId: 'x.compare.dumbbell',
  },
  (ctx, def) => {
    const t = ctx.thresholds;
    const weekly = weeklyBundles(ctx);
    const hist = histBundles(ctx);
    if (weekly.length === 0 || hist.length === 0)
      return notEnoughData(
        def,
        t,
        'needs PSR / Planned vs Actual weekly rows and P6 history in the current scope',
      );
    const tol = numT(t, 'tolerance', 0.03);
    const minH = numT(t, 'minHours', 40);
    const h = histRows(chronological(hist)[hist.length - 1]!).filter((r) => !r.isCopy);
    const p6 = new Map<string, number>();
    for (const r of h) {
      const k = `${r.hull}|${r.team}|${r.isoWeek}`;
      p6.set(k, (p6.get(k) ?? 0) + r.actualHrs);
    }
    const findings: Finding[] = [];
    const counts = { compared: 0, off: 0 };
    for (const b of weekly) {
      const sums = new Map<
        string,
        { hull: string; team: string; weeks: string[]; worked: number; report: number }
      >();
      for (const r of ratioRows(b)) {
        if (r.actual === null) continue;
        const weeks = r.isoWeeksCovered.length > 0 ? r.isoWeeksCovered : [r.isoWeek];
        const k = `${r.hull}|${r.team}|${weeks.join('+')}`;
        const s = sums.get(k) ?? {
          hull: r.hull,
          team: r.team,
          weeks,
          worked: 0,
          report: r.reportIndex,
        };
        s.worked += r.actual;
        sums.set(k, s);
      }
      const off = new Map<string, string[]>();
      for (const s of sums.values()) {
        const ref = s.weeks.reduce((a, w) => a + (p6.get(`${s.hull}|${s.team}|${w}`) ?? 0), 0);
        if (Math.abs(s.worked) < minH || Math.abs(ref) < minH) continue;
        counts.compared++;
        const rel = Math.abs(s.worked - ref) / Math.abs(ref);
        if (rel <= tol) continue;
        counts.off++;
        const k = `${s.hull}|${s.team}`;
        off.set(k, [
          ...(off.get(k) ?? []),
          `${s.weeks.join('+')}: PSR ${fmtHours(s.worked)} vs P6 ${fmtHours(ref)} h (${fmtPct(rel, 1)})`,
        ]);
      }
      for (const [k, list] of [...off.entries()].sort()) {
        const [hull, team] = k.split('|') as [string, string];
        findings.push(
          makeFinding(def, t, {
            key: k,
            label: `${hull} team ${team}`,
            datasetId: b.meta.id,
            severity: 'review',
            message: `${hull} team ${team}: PSR worked hours differ from P6 history actuals by more than ${fmtPct(tol, 0)} in ${list.length} week(s) – ${list.slice(0, 4).join('; ')}${list.length > 4 ? '; …' : ''}.`,
            values: { weeks: list.length },
            filter: [valuesClause('hull', [hull]), valuesClause('team', [team])],
          }),
        );
      }
    }
    return makeResult(def, t, findings, { datasetIds: [...ids(weekly), ...ids(hist)], counts });
  },
);

function codeSet(rows: readonly { team: string }[]): Set<string> {
  return new Set(rows.map((r) => r.team).filter((c) => /^6\d\d\d?$|^7\d\d$/.test(c)));
}

/** X-02 Teams or hulls in one dataset only. */
export const X02 = defineCheck(
  {
    id: 'X-02',
    name: 'Teams or hulls in one dataset only',
    datasets: ['p6-assignments', 'p6-history', 'pva-workbook', 'psr-raw'],
    description:
      'Production team codes and canonical hulls present in one dataset but not its counterpart.',
    logic:
      'Compares production team codes (6xx, 6x00, 7xx) and non-copy canonical hulls between P6 assignments ↔ P6 ' +
      'history and team sheets ↔ PSR Code rows; codes or hulls on one side only are listed.',
    thresholds: [],
    severityRules: [sev('info', 'each code or hull on one side only')],
    entity: 'team',
    showMeChartPresetId: 'x.diff.table',
  },
  (ctx, def) => {
    const t = ctx.thresholds;
    const asg = asgBundles(ctx).flatMap((b) => asgRows(b));
    const hist = histBundles(ctx).flatMap((b) => histRows(b));
    const sheet = pvaBundles(ctx).flatMap((b) => teamSheetRows(b));
    const psr = psrBundles(ctx)
      .flatMap((b) => psrRows(b))
      .filter((r) => r.level === 'Code' && r.code !== null);
    const pairs: [string, string, Set<string>, Set<string>, Set<string>, Set<string>][] = [];
    if (asg.length && hist.length)
      pairs.push([
        'P6 assignments',
        'P6 history',
        codeSet(asg),
        codeSet(hist),
        new Set(asg.filter((r) => !r.isCopy).map((r) => r.hull)),
        new Set(hist.filter((r) => !r.isCopy).map((r) => r.hull)),
      ]);
    if (sheet.length && psr.length)
      pairs.push([
        'team sheets',
        'PSR',
        codeSet(sheet),
        codeSet(psr.map((r) => ({ team: r.code! }))),
        new Set(sheet.map((r) => r.hull)),
        new Set(psr.filter((r) => r.hull !== null).map((r) => r.hull!)),
      ]);
    if (pairs.length === 0)
      return notEnoughData(
        def,
        t,
        'needs two comparable datasets (P6 assignments + history, or team sheets + PSR)',
      );
    const findings: Finding[] = [];
    const counts: Record<string, number> = {};
    for (const [na, nb, ca, cb, ha, hb] of pairs) {
      for (const [kind, sa, sb] of [
        ['team', ca, cb],
        ['hull', ha, hb],
      ] as const)
        for (const [only, other, from, to] of [
          [[...sa].filter((x) => !sb.has(x)), sb, na, nb],
          [[...sb].filter((x) => !sa.has(x)), sa, nb, na],
        ] as const) {
          void other;
          if (only.length === 0) continue;
          const sorted = [...only].sort(compareCodes);
          counts[`${kind}:${from}-only`] = sorted.length;
          findings.push(
            makeFinding(def, t, {
              key: `${kind}:${from}-only`,
              kind,
              label: `${from} only`,
              severity: 'info',
              message: `${sorted.length} ${kind === 'team' ? 'team code(s)' : 'hull(s)'} appear in ${from} but not in ${to}: ${sorted.join(', ')}.`,
              values: { items: sorted.join(','), count: sorted.length },
              filter: [valuesClause(kind, sorted)],
            }),
          );
        }
    }
    return makeResult(def, t, findings, { datasetIds: ids(ctx.bundles), counts });
  },
);

/** X-03 Project-code normalisation collisions. */
export const X03 = defineCheck(
  {
    id: 'X-03',
    name: 'Project-code normalisation collisions',
    datasets: ['p6-assignments', 'p6-history'],
    description:
      'Raw project codes that collide after normalisation, unrecognised codes and content duplicates.',
    logic:
      'Two different non-copy raw codes of one dataset mapping to the same canonical hull; parser warnings ' +
      '`unrecognised-project`; non-copy projects of different canonical hulls whose history rows are identical ' +
      '(≥ {share} of the overlap, as H-08).',
    thresholds: [
      th('share', 'Content duplicate share at least', 0.9, 'fraction', { min: 0.5, max: 1 }),
    ],
    severityRules: [sev('review', 'each collision, unrecognised code or content duplicate')],
    entity: 'project',
    showMeChartPresetId: 'hist.duplicates.table',
  },
  (ctx, def) => {
    const t = ctx.thresholds;
    const bundles = ctx.bundles.filter((b) => asgRows(b).length > 0 || histRows(b).length > 0);
    if (bundles.length === 0)
      return notEnoughData(def, t, 'no P6 project codes in the current scope');
    const share = numT(t, 'share', 0.9);
    const findings: Finding[] = [];
    const counts = { nameCollisions: 0, unrecognised: 0, contentDuplicates: 0 };
    for (const b of bundles) {
      const raw = new Map<string, Set<string>>();
      for (const r of [...asgRows(b), ...histRows(b)])
        if (!r.isCopy) raw.set(r.hull, (raw.get(r.hull) ?? new Set()).add(r.project));
      for (const [hull, codes] of raw) {
        if (codes.size < 2) continue;
        counts.nameCollisions++;
        findings.push(
          makeFinding(def, t, {
            key: `collision:${hull}`,
            label: hull,
            datasetId: b.meta.id,
            severity: 'review',
            message: `Raw project codes ${[...codes].sort().join(', ')} all normalise to ${hull} and none is marked as a copy.`,
            values: { hull, codes: [...codes].sort().join(',') },
            filter: [valuesClause('hull', [hull])],
          }),
        );
      }
      for (const w of b.report.warnings.filter((x) => x.code === 'unrecognised-project')) {
        counts.unrecognised++;
        findings.push(
          makeFinding(def, t, {
            key: `unrecognised:${w.message}`,
            label: 'unrecognised project',
            datasetId: b.meta.id,
            severity: 'review',
            message: w.message,
            values: { count: w.count ?? 1 },
            sourceRefs: w.sourceRefs ?? [],
            filter: [],
          }),
        );
      }
      const hullOf = new Map(histRows(b).map((r) => [r.project, { hull: r.hull, copy: r.isCopy }]));
      for (const d of duplicatePairs(
        histRows(b).filter((r) => !r.isCopy),
        share,
        false,
      )) {
        const ha = hullOf.get(d.a)!;
        const hb = hullOf.get(d.b)!;
        if (ha.hull === hb.hull) continue;
        counts.contentDuplicates++;
        findings.push(
          makeFinding(def, t, {
            key: `content:${d.a}~${d.b}`,
            label: `${d.a} ≈ ${d.b}`,
            datasetId: b.meta.id,
            severity: 'review',
            message: `${d.a} (${ha.hull}) and ${d.b} (${hb.hull}) are different hulls but ${fmtPct(d.share, 2)} of ${d.a}'s history rows in their shared weeks are identical to ${d.b}'s (${fmtHours(d.hours)} h).`,
            values: { share: d.share, hours: d.hours },
            filter: [valuesClause('project', [d.a, d.b])],
          }),
        );
      }
    }
    return makeResult(def, t, findings, { datasetIds: ids(bundles), counts });
  },
);

/** Last report-week Sunday of a PvA / PSR dataset (serial), from its data date or report calendar. */
function psrSunday(b: DatasetBundle): number | null {
  if (b.meta.dataDate) return isoToSerial(b.meta.dataDate);
  let best: string | null = null;
  for (const r of psrRows(b)) if (best === null || r.isoWeek > best) best = r.isoWeek;
  for (const r of b.tables.fact_weekly ?? [])
    if (best === null || r.isoWeek > best) best = r.isoWeek;
  const m = best ? mondayOfIsoWeek(best) : null;
  return m === null ? null : m + 6;
}

/** X-04 Data dates and report weeks out of step. */
export const X04 = defineCheck(
  {
    id: 'X-04',
    name: 'Data dates and report weeks out of step',
    datasets: ['p6-assignments', 'psr-raw', 'pva-workbook'],
    description:
      'P6 data date against the PSR’s last report week; P6 pulls with one data date but different content.',
    logic:
      'Weeks between the P6 data date and the Sunday of the last PSR report week (> {maxWeeksApart} → Review); two P6 ' +
      'uploads of one kind with the same data date but a different content hash, row count or hours total → Review.',
    thresholds: [th('maxWeeksApart', 'Weeks apart at most', 2, 'weeks', { min: 0, max: 52 })],
    severityRules: [sev('review', 'out of step, or same data date with different content')],
    entity: 'dataset',
    showMeChartPresetId: 'x.diff.table',
  },
  (ctx, def) => {
    const t = ctx.thresholds;
    const asg = asgBundles(ctx);
    const reports = [...new Set([...pvaBundles(ctx), ...psrBundles(ctx)])];
    if (asg.length === 0 || (reports.length === 0 && asg.length < 2))
      return notEnoughData(
        def,
        t,
        'needs a P6 upload together with a PSR / PvA upload or a second P6 upload',
      );
    const maxWeeks = numT(t, 'maxWeeksApart', 2);
    const findings: Finding[] = [];
    const counts: Record<string, number> = {};
    for (const a of asg) {
      const dd = Math.floor(Math.max(...asgRows(a).map((r) => r.dataDate)));
      for (const p of reports) {
        const sun = psrSunday(p);
        if (sun === null) continue;
        const weeks = Math.round(((dd - sun) / 7) * 10) / 10;
        counts.weeksApart = weeks;
        if (Math.abs(weeks) <= maxWeeks) continue;
        findings.push(
          makeFinding(def, t, {
            key: `${a.meta.id}~${p.meta.id}`,
            label: `${a.meta.name} vs ${p.meta.name}`,
            datasetId: a.meta.id,
            severity: 'review',
            message: `P6 data date ${serialToIso(dd)} (${a.meta.name}) is ${Math.abs(weeks)} weeks ${weeks > 0 ? 'after' : 'before'} the last PSR report week ending ${serialToIso(sun)} (${p.meta.name}); allowed ${maxWeeks}.`,
            values: { weeksApart: weeks },
            filter: [],
          }),
        );
      }
    }
    for (const [kind, list] of [
      ['assignments', chronological(asg)],
      ['history', chronological(histBundles(ctx))],
    ] as const)
      for (let i = 1; i < list.length; i++) {
        const a = list[i - 1]!;
        const b = list[i]!;
        const ddA =
          kind === 'assignments'
            ? Math.floor(Math.max(...asgRows(a).map((r) => r.dataDate)))
            : histEndOf(histRows(a));
        const ddB =
          kind === 'assignments'
            ? Math.floor(Math.max(...asgRows(b).map((r) => r.dataDate)))
            : histEndOf(histRows(b));
        if (kind === 'history') {
          const pa = asg.find((x) => x.meta.fileName === a.meta.fileName);
          const pb = asg.find((x) => x.meta.fileName === b.meta.fileName);
          if (
            !pa ||
            !pb ||
            Math.max(...asgRows(pa).map((r) => r.dataDate)) !==
              Math.max(...asgRows(pb).map((r) => r.dataDate))
          )
            continue;
        } else if (ddA !== ddB) continue;
        const rowsA = kind === 'assignments' ? asgRows(a).length : histRows(a).length;
        const rowsB = kind === 'assignments' ? asgRows(b).length : histRows(b).length;
        const sumA =
          kind === 'assignments'
            ? asgRows(a).reduce((s, r) => s + r.remainingHrs, 0)
            : histRows(a).reduce((s, r) => s + r.actualHrs, 0);
        const sumB =
          kind === 'assignments'
            ? asgRows(b).reduce((s, r) => s + r.remainingHrs, 0)
            : histRows(b).reduce((s, r) => s + r.actualHrs, 0);
        const differs =
          (a.meta.contentHash !== undefined &&
            b.meta.contentHash !== undefined &&
            a.meta.contentHash !== b.meta.contentHash) ||
          rowsA !== rowsB ||
          Math.abs(sumA - sumB) > 0.005;
        if (!differs) continue;
        findings.push(
          makeFinding(def, t, {
            key: `same-date:${a.meta.id}~${b.meta.id}`,
            label: `${a.meta.name} vs ${b.meta.name}`,
            datasetId: b.meta.id,
            severity: 'review',
            message: `${a.meta.name} and ${b.meta.name} share the P6 data date but differ in content (${rowsA} vs ${rowsB} rows; ${kind === 'assignments' ? 'remaining' : 'actual'} ${fmtHours(sumA)} vs ${fmtHours(sumB)} h) – compare them with X-05 before using either.`,
            values: { rowsA, rowsB, hoursA: sumA, hoursB: sumB },
            filter: [],
          }),
        );
      }
    return makeResult(def, t, findings, { datasetIds: ids([...asg, ...reports]), counts });
  },
);

/** X-05 Week-over-week changes between uploads of the same source. */
export const X05 = defineCheck(
  {
    id: 'X-05',
    name: 'Week-over-week changes between uploads of the same source',
    datasets: ['p6-assignments', 'p6-history', 'psr-raw', 'pva-workbook'],
    description: 'Hours that changed between two uploads of one source, by natural key.',
    logic:
      'Diff by key – assignments: taskrsrc_id (Budget, Actual, Remaining); history: Project + Period Start + Team; ' +
      'PSR: report × ship × line; team sheets: cell. Changes > {tolerance} h on keys present in both (closed weeks) ' +
      'are Review; added / removed keys are Info.',
    thresholds: [th('tolerance', 'Tolerance', 0.5, 'hours', { min: 0, max: 1000 })],
    severityRules: [
      sev('review', 'hours changed on a key in both uploads'),
      sev('info', 'keys added or removed'),
    ],
    entity: 'dataset',
    showMeChartPresetId: 'x.diff.table',
  },
  (ctx, def) => {
    const t = ctx.thresholds;
    const tol = numT(t, 'tolerance', 0.5);
    type Keyed = Map<string, { group: string; values: Record<string, number | null> }>;
    const sources: [string, (b: DatasetBundle) => Keyed][] = [
      [
        'assignments',
        (b) =>
          new Map(
            asgRows(b).map((r) => [
              String(r.taskrsrcId),
              {
                group: `team ${r.team}`,
                values: { Budget: r.budgetHrs, Actual: r.actualHrs, Remaining: r.remainingHrs },
              },
            ]),
          ),
      ],
      [
        'history',
        (b) =>
          new Map(
            histRows(b).map((r) => [
              `${r.project}|${r.periodStart}|${r.team}`,
              {
                group: `${r.project} ${serialToIso(r.periodStart)}`,
                values: { 'Actual Hrs': r.actualHrs },
              },
            ]),
          ),
      ],
      [
        'PSR',
        (b) =>
          new Map(
            psrRows(b).map((r) => [
              `${r.reportIndex}|${r.ship}|${r.nodeKey}|${r.level}`,
              {
                group: `${r.ship} report ${r.reportIndex}`,
                values: { 'Period Actual': r.periodActual, 'Period Progress': r.periodProgress },
              },
            ]),
          ),
      ],
      [
        'team sheets',
        (b) =>
          new Map(
            teamSheetRows(b).map((r) => [
              `${r.sourceRef.sheet}!${r.sourceRef.range ?? ''}`,
              {
                group: `${r.teamSheet} ${r.team}`,
                values: { Planned: r.planned, Actual: r.actual },
              },
            ]),
          ),
      ],
    ];
    const select: Record<string, (c: CheckContext) => DatasetBundle[]> = {
      assignments: asgBundles,
      history: histBundles,
      PSR: psrBundles,
      'team sheets': pvaBundles,
    };
    const findings: Finding[] = [];
    const counts: Record<string, number> = {};
    let pairs = 0;
    const used: DatasetBundle[] = [];
    for (const [name, keyed] of sources) {
      const list = chronological(select[name]!(ctx));
      for (let i = 1; i < list.length; i++) {
        pairs++;
        const a = list[i - 1]!;
        const b = list[i]!;
        used.push(a, b);
        const ka = keyed(a);
        const kb = keyed(b);
        const changed = new Map<string, { n: number; net: number; fields: Set<string> }>();
        for (const [k, vb] of kb) {
          const va = ka.get(k);
          if (!va) continue;
          for (const [f, x] of Object.entries(vb.values)) {
            const y = va.values[f] ?? null;
            const d = (x ?? 0) - (y ?? 0);
            if (Math.abs(d) <= tol && (x === null) === (y === null)) continue;
            counts[`${name}:${f}`] = (counts[`${name}:${f}`] ?? 0) + 1;
            const g = changed.get(vb.group) ?? { n: 0, net: 0, fields: new Set<string>() };
            g.n++;
            g.net += d;
            g.fields.add(f);
            changed.set(vb.group, g);
          }
        }
        for (const [g, c] of [...changed.entries()].sort())
          findings.push(
            makeFinding(def, t, {
              key: `${name}:${g}`,
              label: g,
              datasetId: b.meta.id,
              severity: 'review',
              message: `${name} ${g}: ${c.n} value(s) of ${[...c.fields].join(', ')} changed between ${a.meta.name} and ${b.meta.name} (net ${fmtHours(c.net)} h; tolerance ${tol} h).`,
              values: { changes: c.n, net: c.net },
              hours: Math.abs(c.net),
              filter: [],
            }),
          );
        const added = [...kb.keys()].filter((k) => !ka.has(k)).length;
        const removed = [...ka.keys()].filter((k) => !kb.has(k)).length;
        counts[`${name}:added`] = (counts[`${name}:added`] ?? 0) + added;
        counts[`${name}:removed`] = (counts[`${name}:removed`] ?? 0) + removed;
        if (added + removed > 0)
          findings.push(
            makeFinding(def, t, {
              key: `${name}:keys:${a.meta.id}~${b.meta.id}`,
              label: `${name} keys`,
              datasetId: b.meta.id,
              severity: 'info',
              message: `${name}: ${added} key(s) added and ${removed} removed between ${a.meta.name} and ${b.meta.name}.`,
              values: { added, removed },
              filter: [],
            }),
          );
      }
    }
    if (pairs === 0)
      return notEnoughData(def, t, 'needs two uploads of the same source to compare');
    return makeResult(def, t, findings, { datasetIds: ids([...new Set(used)]), counts });
  },
);

/** X-06 Assignment actuals vs cumulative history. */
export const X06 = defineCheck(
  {
    id: 'X-06',
    name: 'Assignment actuals vs cumulative history',
    datasets: ['p6-assignments', 'p6-history'],
    description:
      'Per team, actual hours to date on the assignments against the summed weekly history.',
    logic:
      'Per team on the assignment upload’s projects: Σ assignment Actual Hrs vs Σ history Actual Hrs with Period ' +
      'Start ≤ the data date on the same projects; relative difference > {tolerance} (history covers only 156 ' +
      'weeks, so long-running hulls are expected to differ).',
    thresholds: [th('tolerance', 'Relative tolerance', 0.03, 'fraction', { min: 0, max: 1 })],
    severityRules: [sev('info', 'relative difference > {tolerance}')],
    entity: 'team',
    showMeChartPresetId: 'x.compare.dumbbell',
  },
  (ctx, def) => {
    const t = ctx.thresholds;
    const asg = asgBundles(ctx);
    const hist = histBundles(ctx);
    if (asg.length === 0 || hist.length === 0)
      return notEnoughData(def, t, 'needs both P6 assignments and P6 history in the current scope');
    const tol = numT(t, 'tolerance', 0.03);
    const findings: Finding[] = [];
    let compared = 0;
    for (const a of asg) {
      const h = pairedHistory(hist, a);
      const rows = asgRows(a);
      const dd = Math.max(...rows.map((r) => r.dataDate));
      const projects = new Set(rows.map((r) => r.project));
      const act = new Map<string, number>();
      for (const r of rows) act.set(r.team, (act.get(r.team) ?? 0) + r.actualHrs);
      const his = new Map<string, number>();
      for (const r of histRows(h))
        if (projects.has(r.project) && r.periodStart <= dd)
          his.set(r.team, (his.get(r.team) ?? 0) + r.actualHrs);
      for (const team of [...new Set([...act.keys(), ...his.keys()])].sort(compareCodes)) {
        const x = act.get(team) ?? 0;
        const y = his.get(team) ?? 0;
        if (x === 0 && y === 0) continue;
        compared++;
        const rel = Math.abs(x - y) / Math.max(Math.abs(x), Math.abs(y));
        if (rel <= tol) continue;
        findings.push(
          makeFinding(def, t, {
            key: `${a.meta.id}:${team}`,
            label: `Team ${team}`,
            datasetId: a.meta.id,
            severity: 'info',
            message: `Team ${team}: assignments carry ${fmtHours(x)} actual hours, the weekly history up to the data date ${fmtHours(y)} h (${fmtPct(rel, 1)} apart; history covers a limited window).`,
            values: { assignmentActual: x, historyActual: y, relativeDifference: rel },
            hours: Math.abs(x - y),
            filter: [valuesClause('team', [team])],
          }),
        );
      }
    }
    return makeResult(def, t, findings, {
      datasetIds: [...ids(asg), ...ids(hist)],
      counts: { teamsCompared: compared },
    });
  },
);
