/**
 * PSR long-table checks (`fact_psr`): PVA-18, 19, 20, 21, 25, 34, 35, 36.
 *
 * @packageDocumentation
 */
import type {
  CheckDefinition,
  CheckResult,
  DatasetBundle,
  DimTeam,
  FactPsr,
  Finding,
  ReportCalendarEntry,
} from '@chartmaker/contracts';
import { defineCheck, SHARED, sev, th } from '../define';
import type { CheckContext } from '../types';
import { ids, psrBundles, psrRows, teamSheetRows, titleName } from '../util/bundles';
import { isoToSerial, mondayOfIsoWeek, serialToIso, weekdayName } from '../util/dates';
import { fmtHours } from '../util/format';
import { listT, makeFinding, makeResult, notEnoughData, numT, valuesClause } from '../util/result';
import { compareCodes, roundHalfAway } from '../util/stats';

function noPsr(def: CheckDefinition, ctx: CheckContext): CheckResult {
  return notEnoughData(def, ctx.thresholds, 'no PSR rows in the current scope');
}

type Measure = 'overallActual' | 'overallProgress' | 'periodActual' | 'periodProgress';
const MEASURES: readonly Measure[] = [
  'overallActual',
  'overallProgress',
  'periodActual',
  'periodProgress',
];
const MEASURE_LABEL: Record<Measure, string> = {
  overallActual: 'Overall Actual',
  overallProgress: 'Overall Progress',
  periodActual: 'Period Actual',
  periodProgress: 'Period Progress',
};

function shipFilter(ship: string): ReturnType<typeof valuesClause>[] {
  return [valuesClause('project', [ship])];
}

/** Category excluded from the Yard Total identity (fixed-price contracts, indirect production total). */
export function excludedFromYardTotal(category: string | null): boolean {
  const c = (category ?? '').toUpperCase();
  return c.includes('FIXED PRICE') || c.includes('(INDIRECT)');
}

/** PVA-18 PSR roll-up. */
export const PVA18 = defineCheck(
  {
    id: 'PVA-18',
    name: 'PSR roll-up',
    datasets: ['psr-raw', 'pva-workbook'],
    description:
      'Code rows sum to their Group, Groups (and Codes without group) to their Category, Categories to the Yard Total.',
    logic:
      'Per ship × report and measure (Overall Actual/Progress, Period Actual/Progress): children sum to their parent ' +
      'node; Yard Total = Σ categories except FIXED PRICE LABOR CONTRACTS and PRODUCTION TOTAL (INDIRECT). ' +
      '|difference| > {tolerance} h → Review; 1 h < |difference| ≤ {tolerance} h → Info (PDF rounding).',
    thresholds: [SHARED.tolerance(3)],
    severityRules: [sev('review', '|diff| > {tolerance}'), sev('info', '1 < |diff| ≤ {tolerance}')],
    entity: 'psrLine',
    showMeChartPresetId: 'psr.rollup.table',
  },
  (ctx, def) => {
    const t = ctx.thresholds;
    const bundles = psrBundles(ctx);
    if (bundles.length === 0) return noPsr(def, ctx);
    const tol = numT(t, 'tolerance', 3);
    const counts: Record<string, number> = { ok: 0, withinTolerance: 0, overTolerance: 0 };
    const groups = new Map<
      string,
      {
        b: DatasetBundle;
        ship: string;
        node: FactPsr;
        measure: Measure;
        reports: number[];
        max: number;
        sev: 'info' | 'review';
      }
    >();
    for (const b of bundles) {
      const rows = psrRows(b);
      const byPage = new Map<string, FactPsr[]>();
      for (const r of rows) {
        const k = `${r.reportIndex}|${r.ship}`;
        byPage.set(k, [...(byPage.get(k) ?? []), r]);
      }
      for (const page of byPage.values()) {
        const children = new Map<string, FactPsr[]>();
        for (const r of page)
          if (r.parentKey !== null)
            children.set(r.parentKey, [...(children.get(r.parentKey) ?? []), r]);
        for (const parent of page) {
          let kids = children.get(parent.nodeKey) ?? [];
          if (parent.level === 'Yard Total')
            kids = kids.filter((k) => k.level === 'Category' && !excludedFromYardTotal(k.category));
          if (kids.length === 0 || parent.level === 'Code') continue;
          for (const m of MEASURES) {
            const pv = parent[m];
            const vals = kids.map((k) => k[m]).filter((v): v is number => v !== null);
            if (pv === null || vals.length === 0) continue;
            const diff = Math.abs(pv - vals.reduce((s, v) => s + v, 0));
            if (diff <= 1) {
              counts.ok!++;
              continue;
            }
            const s = diff > tol ? 'review' : 'info';
            if (s === 'review') counts.overTolerance!++;
            else counts.withinTolerance!++;
            const k = `${b.meta.id}|${parent.ship}|${parent.nodeKey}|${m}`;
            const g = groups.get(k) ?? {
              b,
              ship: parent.ship,
              node: parent,
              measure: m,
              reports: [],
              max: 0,
              sev: 'info',
            };
            g.reports.push(parent.reportIndex);
            g.max = Math.max(g.max, diff);
            if (s === 'review') g.sev = 'review';
            groups.set(k, g);
          }
        }
      }
    }
    const findings: Finding[] = [...groups.values()].map((g) =>
      makeFinding(def, t, {
        key: `${g.ship}:${g.node.nodeKey}:${g.measure}`,
        label: `${g.ship} ${g.node.level} ${g.node.code ?? g.node.groupNo ?? g.node.categoryNo ?? 'Yard Total'}`,
        datasetId: g.b.meta.id,
        severity: g.sev,
        message:
          `${g.ship} ${g.node.level} ${g.node.nodeKey}: ${MEASURE_LABEL[g.measure]} differs from the sum of its children in ` +
          `${g.reports.length} report(s) (max ${fmtHours(g.max)} h; reports ${g.reports.slice(0, 8).join(', ')}${g.reports.length > 8 ? ', …' : ''}; tolerance ${tol} h).`,
        values: { reports: g.reports.length, maxDifference: g.max, measure: g.measure },
        hours: g.max,
        sourceRefs: [g.node.sourceRef],
        filter: shipFilter(g.ship),
      }),
    );
    return makeResult(def, t, findings, { datasetIds: ids(bundles), counts });
  },
);

/** PVA-19 PSR period vs cumulative. */
export const PVA19 = defineCheck(
  {
    id: 'PVA-19',
    name: 'PSR period vs cumulative',
    datasets: ['psr-raw', 'pva-workbook'],
    description:
      'Period values equal the change of the cumulative values from the previous report.',
    logic:
      'Per ship × Code line (category, code): Period Actual(w) ≈ Overall Actual(w) − Overall Actual(w − 1), same for ' +
      'Progress, where report w − 1 exists; |difference| > {tolerance} h is off.',
    thresholds: [SHARED.tolerance(1)],
    severityRules: [sev('review', '|diff| > {tolerance}')],
    entity: 'psrLine',
    showMeChartPresetId: 'psr.periodVsCumulative',
  },
  (ctx, def) => {
    const t = ctx.thresholds;
    const bundles = psrBundles(ctx);
    if (bundles.length === 0) return noPsr(def, ctx);
    const tol = numT(t, 'tolerance', 1);
    const counts = { progressOk: 0, progressOff: 0, actualOk: 0, actualOff: 0, actualOffBy3: 0 };
    const findings: Finding[] = [];
    for (const b of bundles) {
      const byLine = new Map<string, Map<number, FactPsr>>();
      for (const r of psrRows(b)) {
        if (r.level !== 'Code') continue;
        const k = `${r.ship}|${r.category ?? ''}|${r.nodeKey}`;
        const m = byLine.get(k) ?? new Map<number, FactPsr>();
        if (!m.has(r.reportIndex)) m.set(r.reportIndex, r);
        byLine.set(k, m);
      }
      for (const m of byLine.values()) {
        const off: string[] = [];
        let max = 0;
        let ref: FactPsr | undefined;
        for (const [rep, cur] of m) {
          const prev = m.get(rep - 1);
          if (!prev) continue;
          for (const [kind, per, all, pall] of [
            ['Actual', cur.periodActual, cur.overallActual, prev.overallActual],
            ['Progress', cur.periodProgress, cur.overallProgress, prev.overallProgress],
          ] as const) {
            if (per === null || all === null || pall === null) continue;
            const d = Math.abs(per - (all - pall));
            const ok = d <= tol;
            if (kind === 'Actual') {
              if (ok) counts.actualOk++;
              else {
                counts.actualOff++;
                if (d > 3) counts.actualOffBy3++;
              }
            } else if (ok) counts.progressOk++;
            else counts.progressOff++;
            if (!ok) {
              off.push(`report ${rep} ${kind} ${fmtHours(per)} vs Δ ${fmtHours(all - pall)}`);
              max = Math.max(max, d);
              ref ??= cur;
            }
          }
        }
        if (off.length === 0 || !ref) continue;
        findings.push(
          makeFinding(def, t, {
            key: `${ref.ship}:${ref.nodeKey}`,
            label: `${ref.ship} ${ref.nodeKey}`,
            datasetId: b.meta.id,
            severity: 'review',
            message: `${ref.ship} ${ref.level} ${ref.nodeKey}: period values disagree with the change of the cumulative values in ${off.length} case(s) (max ${fmtHours(max)} h; tolerance ${tol} h) – ${off.slice(0, 4).join('; ')}${off.length > 4 ? '; …' : ''}.`,
            values: { cases: off.length, maxDifference: max },
            hours: max,
            sourceRefs: [ref.sourceRef],
            filter: shipFilter(ref.ship),
          }),
        );
      }
    }
    return makeResult(def, t, findings, { datasetIds: ids(bundles), counts });
  },
);

/** PVA-20 PSR Prod % and % Comp. */
export const PVA20 = defineCheck(
  {
    id: 'PVA-20',
    name: 'PSR Prod % and % Comp',
    datasets: ['psr-raw', 'pva-workbook'],
    description: 'Prod % recomputed from Progress ÷ Actual; % Comp decreasing or above 100.',
    logic:
      'Prod % = Progress ÷ Actual × 100 rounded to 1 dp, for Overall and Period, vs the reported value (|diff| > ' +
      '{tolerance} points is a mismatch; Actual = 0 skipped). % Comp of a Code line decreasing from one report to the ' +
      'next (blank reports skipped) or > 100.',
    thresholds: [SHARED.tolerance(0.1, 'count', 100)],
    severityRules: [sev('review', '% Comp decreasing or > 100'), sev('info', 'Prod % mismatch')],
    entity: 'psrLine',
    showMeChartPresetId: 'psr.periodVsCumulative',
  },
  (ctx, def) => {
    const t = ctx.thresholds;
    const bundles = psrBundles(ctx);
    if (bundles.length === 0) return noPsr(def, ctx);
    const tol = numT(t, 'tolerance', 0.1);
    const counts = {
      overallProdOk: 0,
      overallProdOff: 0,
      periodProdOk: 0,
      periodProdOff: 0,
      pctCompDecreases: 0,
      pctCompOver100: 0,
    };
    const findings: Finding[] = [];
    for (const b of bundles) {
      const lines = new Map<
        string,
        {
          first: FactPsr;
          prodOff: number;
          dec: number[];
          over: number[];
          byRep: Map<number, FactPsr>;
        }
      >();
      for (const r of psrRows(b)) {
        const k = `${r.ship}|${r.level}|${r.category ?? ''}|${r.nodeKey}`;
        const l = lines.get(k) ?? {
          first: r,
          prodOff: 0,
          dec: [] as number[],
          over: [] as number[],
          byRep: new Map<number, FactPsr>(),
        };
        if (!l.byRep.has(r.reportIndex)) l.byRep.set(r.reportIndex, r);
        lines.set(k, l);
        for (const [scope, prog, act, rep] of [
          ['overall', r.overallProgress, r.overallActual, r.overallProdPct],
          ['period', r.periodProgress, r.periodActual, r.periodProdPct],
        ] as const) {
          if (prog === null || act === null || act === 0 || rep === null) continue;
          const ok = Math.abs(roundHalfAway((prog / act) * 100, 1) - rep) <= tol + 1e-9;
          const key = `${scope}Prod${ok ? 'Ok' : 'Off'}` as
            'overallProdOk' | 'overallProdOff' | 'periodProdOk' | 'periodProdOff';
          counts[key]++;
          if (!ok) l.prodOff++;
        }
        if (r.pctComplete !== null && r.pctComplete > 100) {
          counts.pctCompOver100++;
          l.over.push(r.reportIndex);
        }
      }
      for (const l of lines.values()) {
        const reps = [...l.byRep.keys()].sort((a, c) => a - c);
        let prev: number | null = null;
        for (const rep of l.first.level === 'Code' ? reps : []) {
          const c = l.byRep.get(rep)!.pctComplete;
          if (c !== null && prev !== null && c < prev - 1e-9) {
            counts.pctCompDecreases++;
            l.dec.push(rep);
          }
          if (c !== null) prev = c;
        }
        if (l.prodOff === 0 && l.dec.length === 0 && l.over.length === 0) continue;
        const parts: string[] = [];
        if (l.dec.length)
          parts.push(
            `% Comp decreases in report(s) ${l.dec.slice(0, 6).join(', ')}${l.dec.length > 6 ? ', …' : ''}`,
          );
        if (l.over.length) parts.push(`% Comp above 100 in report(s) ${l.over.join(', ')}`);
        if (l.prodOff)
          parts.push(
            `${l.prodOff} Prod % value(s) differ from Progress ÷ Actual × 100 by more than ${tol} points`,
          );
        findings.push(
          makeFinding(def, t, {
            key: `${l.first.ship}:${l.first.nodeKey}`,
            label: `${l.first.ship} ${l.first.nodeKey}`,
            datasetId: b.meta.id,
            severity: l.dec.length || l.over.length ? 'review' : 'info',
            message: `${l.first.ship} ${l.first.level} ${l.first.nodeKey}: ${parts.join('; ')}.`,
            values: {
              pctCompDecreases: l.dec.length,
              pctCompOver100: l.over.length,
              prodPctOff: l.prodOff,
            },
            sourceRefs: [l.first.sourceRef],
            filter: shipFilter(l.first.ship),
          }),
        );
      }
    }
    return makeResult(def, t, findings, { datasetIds: ids(bundles), counts });
  },
);

/** Report calendar of a bundle: the PvA side table when present, else rebuilt from the PSR rows. */
export function calendarOf(b: DatasetBundle): ReportCalendarEntry[] {
  const cal = b.structure.pva?.reportCalendar ?? [];
  if (cal.length > 0) return cal;
  const by = new Map<number, ReportCalendarEntry>();
  for (const r of psrRows(b))
    if (!by.has(r.reportIndex))
      by.set(r.reportIndex, {
        reportIndex: r.reportIndex,
        reportWeekLabel: r.reportWeekLabel,
        isoWeeks: r.isoWeeksCovered.length > 0 ? r.isoWeeksCovered : [r.isoWeek],
        reportDate: r.reportDate,
        sourceRef: r.sourceRef,
      });
    else if (by.get(r.reportIndex)!.reportDate === null && r.reportDate !== null)
      by.get(r.reportIndex)!.reportDate = r.reportDate;
  return [...by.values()].sort((a, c) => a.reportIndex - c.reportIndex);
}

/** PVA-21 Report-week calendar. */
export const PVA21 = defineCheck(
  {
    id: 'PVA-21',
    name: 'Report-week calendar',
    datasets: ['psr-raw', 'pva-workbook'],
    description:
      'Missing reports, repeated ISO weeks, combined weeks and late or unusual report dates.',
    logic:
      'Missing report indices and ISO weeks covered by more than one report (High); combined weeks (Info); report ' +
      'dates more than {maxDaysAfterSunday} days after the period’s Sunday or not on {expectedWeekdays} (Info); ' +
      'rows whose report date disagrees with the calendar (Review).',
    thresholds: [
      th('maxDaysAfterSunday', 'Max days after the Sunday', 5, 'days', { min: 0, max: 60 }),
      th('expectedWeekdays', 'Expected weekdays', ['Tue', 'Wed', 'Thu', 'Fri'], 'text'),
    ],
    severityRules: [
      sev('high', 'missing report or repeated ISO week'),
      sev('review', 'row date ≠ calendar date'),
      sev('info', 'combined week, late or unusual weekday'),
    ],
    entity: 'reportWeek',
    showMeChartPresetId: 'psr.calendar.table',
  },
  (ctx, def) => {
    const t = ctx.thresholds;
    const bundles = ctx.bundles.filter(
      (b) => psrRows(b).length > 0 || (b.structure.pva?.reportCalendar.length ?? 0) > 0,
    );
    if (bundles.length === 0) return noPsr(def, ctx);
    const maxDays = numT(t, 'maxDaysAfterSunday', 5);
    const weekdays = listT(t, 'expectedWeekdays', ['Tue', 'Wed', 'Thu', 'Fri']);
    const findings: Finding[] = [];
    const counts: Record<string, number> = {
      reports: 0,
      missing: 0,
      repeatedWeeks: 0,
      combined: 0,
      late: 0,
      weekday: 0,
      conflicts: 0,
    };
    const weekdayCount: Record<string, number> = {};
    for (const b of bundles) {
      const cal = calendarOf(b);
      counts.reports! += cal.length;
      const f = (
        key: string,
        severity: 'high' | 'review' | 'info',
        message: string,
        values: Finding['values'],
        e?: ReportCalendarEntry,
      ): void => {
        findings.push(
          makeFinding(def, t, {
            key,
            label: key,
            datasetId: b.meta.id,
            severity,
            message,
            values,
            ...(e ? { sourceRefs: [e.sourceRef] } : {}),
            filter: e
              ? [
                  {
                    id: `reportWeek=${e.reportIndex}`,
                    kind: 'reportWeekRange',
                    from: e.reportIndex,
                    to: e.reportIndex,
                  },
                ]
              : [],
          }),
        );
      };
      const idx = cal.map((c) => c.reportIndex);
      const max = Math.max(0, ...idx);
      for (let r = 1; r <= max; r++)
        if (!idx.includes(r)) {
          counts.missing!++;
          f(
            `report:${r}:missing`,
            'high',
            `Report ${r} is missing from the calendar (reports 1–${max}).`,
            { report: r },
          );
        }
      const weekOwner = new Map<string, number>();
      for (const c of cal) {
        for (const w of c.isoWeeks) {
          const prev = weekOwner.get(w);
          if (prev !== undefined && prev !== c.reportIndex) {
            counts.repeatedWeeks!++;
            f(
              `week:${w}`,
              'high',
              `ISO week ${w} is covered by reports ${prev} and ${c.reportIndex}.`,
              { isoWeek: w },
              c,
            );
          } else weekOwner.set(w, c.reportIndex);
        }
        if (c.isoWeeks.length > 1) {
          counts.combined!++;
          f(
            `report:${c.reportIndex}:combined`,
            'info',
            `Report ${c.reportIndex} (${c.reportWeekLabel}) combines ISO weeks ${c.isoWeeks.join(' + ')}.`,
            { report: c.reportIndex },
            c,
          );
        }
        if (!c.reportDate) continue;
        const lastWeek = c.isoWeeks[c.isoWeeks.length - 1];
        const monday = lastWeek ? mondayOfIsoWeek(lastWeek) : null;
        const date = isoToSerial(c.reportDate);
        const wd = weekdayName(c.reportDate);
        weekdayCount[wd] = (weekdayCount[wd] ?? 0) + 1;
        if (monday !== null && date !== null) {
          const days = date - (monday + 6);
          if (days > maxDays || days < 0) {
            counts.late!++;
            f(
              `report:${c.reportIndex}:late`,
              'info',
              `Report ${c.reportIndex} is dated ${c.reportDate}, ${days} day(s) after the period's Sunday ${serialToIso(monday + 6)} (expected 0–${maxDays}).`,
              { report: c.reportIndex, days },
              c,
            );
          }
        }
        if (!weekdays.includes(wd)) {
          counts.weekday!++;
          f(
            `report:${c.reportIndex}:weekday`,
            'info',
            `Report ${c.reportIndex} is dated on a ${wd} (${c.reportDate}); expected ${weekdays.join('/')}.`,
            { report: c.reportIndex, weekday: wd },
            c,
          );
        }
      }
      const calDate = new Map(cal.map((c) => [c.reportIndex, c.reportDate]));
      const conflicts = new Map<number, number>();
      for (const r of psrRows(b)) {
        const cd = calDate.get(r.reportIndex);
        if (r.reportDate && cd && r.reportDate !== cd)
          conflicts.set(r.reportIndex, (conflicts.get(r.reportIndex) ?? 0) + 1);
      }
      for (const [rep, n] of conflicts) {
        counts.conflicts!++;
        f(
          `report:${rep}:conflict`,
          'review',
          `Report ${rep}: ${n} row(s) carry a report date different from the calendar's ${calDate.get(rep)}.`,
          { report: rep, rows: n },
        );
      }
    }
    for (const [wd, n] of Object.entries(weekdayCount)) counts[`weekday:${wd}`] = n;
    return makeResult(def, t, findings, { datasetIds: ids(bundles), counts });
  },
);

/** PVA-25 Name drift. */
export const PVA25 = defineCheck(
  {
    id: 'PVA-25',
    name: 'Name drift',
    datasets: ['psr-raw', 'pva-workbook'],
    description:
      'The same code carries more than one description across ships, report weeks or sources.',
    logic:
      'Per code: distinct non-blank PSR descriptions over ships and reports; and team-sheet block titles that differ ' +
      'from the latest PSR description (whitespace-normalised). Falls back to the team master name history.',
    thresholds: [],
    severityRules: [sev('info', 'each drifting code')],
    entity: 'team',
    showMeChartPresetId: 'quality.register',
  },
  (ctx, def) => {
    const t = ctx.thresholds;
    // The team master is not a fact table, so the filter scope does not reach it: under a scope, only the teams
    // that still have rows in a scoped fact table count (m5).
    const masterDrift = (b: DatasetBundle): DimTeam[] => {
      const drift = (b.tables.dim_team ?? []).filter((d) => d.hasNameDrift);
      if (!ctx.scope?.length) return drift;
      const live = new Set<string>();
      for (const r of b.tables.fact_weekly ?? []) live.add(String(r.team));
      for (const r of b.tables.fact_psr ?? []) if (r.code) live.add(String(r.code));
      for (const r of b.tables.fact_assignment ?? []) live.add(String(r.team));
      for (const r of b.tables.fact_history ?? []) live.add(String(r.team));
      return drift.filter((d) => live.has(d.code));
    };
    const bundles = ctx.bundles.filter((b) => psrRows(b).length > 0 || teamSheetRows(b).length > 0 || masterDrift(b).length > 0);
    if (bundles.length === 0) return notEnoughData(def, t, 'no team names in the current scope');
    const norm = (s: string): string => s.replace(/\s+/g, ' ').trim();
    const findings: Finding[] = [];
    let psrDrift = 0;
    let titleDiff = 0;
    for (const b of bundles) {
      const names = new Map<string, Map<string, { ships: Set<string>; reports: number[] }>>();
      const latest = new Map<string, { rep: number; name: string }>();
      for (const r of psrRows(b)) {
        if (r.level !== 'Code' || !r.code || !r.description) continue;
        const d = norm(r.description);
        const m = names.get(r.code) ?? new Map();
        const e = m.get(d) ?? { ships: new Set<string>(), reports: [] };
        e.ships.add(r.ship);
        e.reports.push(r.reportIndex);
        m.set(d, e);
        names.set(r.code, m);
        const l = latest.get(r.code);
        if (!l || r.reportIndex > l.rep) latest.set(r.code, { rep: r.reportIndex, name: d });
      }
      for (const [code, m] of [...names.entries()].sort((a, c) => compareCodes(a[0], c[0]))) {
        if (m.size < 2) continue;
        psrDrift++;
        const desc = [...m.entries()].map(
          ([n, e]) =>
            `${n} (${[...e.ships].sort().join(', ')}; reports ${Math.min(...e.reports)}–${Math.max(...e.reports)})`,
        );
        findings.push(
          makeFinding(def, t, {
            key: `psr:${code}`,
            label: code,
            datasetId: b.meta.id,
            severity: 'info',
            message: `${code} carries ${m.size} descriptions in the PSR: ${desc.join('; ')}.`,
            values: { code, descriptions: m.size },
            filter: [valuesClause('team', [code])],
          }),
        );
      }
      const titles = new Map<string, string>();
      for (const r of teamSheetRows(b))
        if (!titles.has(r.team)) titles.set(r.team, norm(titleName(r.workstream, r.team)));
      for (const [code, title] of [...titles.entries()].sort((a, c) => compareCodes(a[0], c[0]))) {
        const l = latest.get(code);
        if (!l || l.name === title) continue;
        titleDiff++;
        findings.push(
          makeFinding(def, t, {
            key: `title:${code}`,
            label: code,
            datasetId: b.meta.id,
            severity: 'info',
            message: `${code}: team-sheet title "${title}" differs from the latest PSR description "${l.name}".`,
            values: { code, title, psr: l.name },
            filter: [valuesClause('team', [code])],
          }),
        );
      }
      if (psrRows(b).length === 0)
        for (const d of masterDrift(b)) {
          psrDrift++;
          findings.push(
            makeFinding(def, t, {
              key: `master:${d.code}`,
              label: d.code,
              datasetId: b.meta.id,
              severity: 'info',
              message: `${d.code} carries ${new Set(d.nameHistory.map((n) => n.name)).size} names: ${[...new Set(d.nameHistory.map((n) => n.name))].join('; ')}.`,
              values: { code: d.code },
              filter: [valuesClause('team', [d.code])],
            }),
          );
        }
    }
    return makeResult(def, t, findings, {
      datasetIds: ids(bundles),
      counts: { psrCodes: psrDrift, titlesDiffering: titleDiff },
    });
  },
);

/** PVA-34 Recovered (derived) PSR rows. */
export const PVA34 = defineCheck(
  {
    id: 'PVA-34',
    name: 'Recovered (derived) PSR rows',
    datasets: ['psr-raw', 'pva-workbook'],
    description: 'PSR rows recovered as "All Ships minus other ships" (Derived = Yes).',
    logic: 'Rows with Derived = Yes, with their note.',
    thresholds: [],
    severityRules: [sev('info', 'each derived row')],
    entity: 'psrLine',
    showMeChartPresetId: 'quality.register',
  },
  (ctx, def) => {
    const t = ctx.thresholds;
    const bundles = psrBundles(ctx);
    if (bundles.length === 0) return noPsr(def, ctx);
    const findings: Finding[] = [];
    for (const b of bundles)
      for (const r of psrRows(b)) {
        if (!r.derived) continue;
        findings.push(
          makeFinding(def, t, {
            key: `${r.sourceRef.sheet}!${r.sourceRef.row ?? ''}`,
            label: `${r.ship} report ${r.reportIndex} ${r.code ?? r.nodeKey}`,
            datasetId: b.meta.id,
            severity: 'info',
            message: `Row ${r.sourceRef.row ?? '?'} (${r.ship}, report ${r.reportIndex}, ${r.level} ${r.code ?? r.nodeKey}) was recovered rather than read${r.note ? `: ${r.note}` : ''}.`,
            values: { report: r.reportIndex, ship: r.ship, code: r.code, note: r.note },
            sourceRefs: [r.sourceRef],
            filter: shipFilter(r.ship),
          }),
        );
      }
    return makeResult(def, t, findings, { datasetIds: ids(bundles), value: findings.length });
  },
);

/** PVA-35 Hull coverage in the PSR. */
export const PVA35 = defineCheck(
  {
    id: 'PVA-35',
    name: 'Hull coverage in the PSR',
    datasets: ['psr-raw', 'pva-workbook'],
    description: 'Report weeks with a page per ship: sporadic coverage, late start, early stop.',
    logic:
      'Per ship (incl. ALL), the report weeks with rows; gaps between first and last, start after the first report, stop before the last.',
    thresholds: [],
    severityRules: [sev('info', 'gap, late start or early stop')],
    entity: 'hull',
    showMeChartPresetId: 'pva.coverage.heatmap',
  },
  (ctx, def) => {
    const t = ctx.thresholds;
    const bundles = psrBundles(ctx);
    if (bundles.length === 0) return noPsr(def, ctx);
    const findings: Finding[] = [];
    for (const b of bundles) {
      const rows = psrRows(b);
      const first = Math.min(...rows.map((r) => r.reportIndex));
      const last = Math.max(...rows.map((r) => r.reportIndex));
      const by = new Map<string, Set<number>>();
      for (const r of rows) by.set(r.ship, (by.get(r.ship) ?? new Set()).add(r.reportIndex));
      for (const [ship, set] of [...by.entries()].sort((a, c) => (a[0] < c[0] ? -1 : 1))) {
        const reps = [...set].sort((a, c) => a - c);
        const f = reps[0]!;
        const l = reps[reps.length - 1]!;
        const gaps = l - f + 1 - reps.length;
        const parts: string[] = [];
        if (gaps > 0)
          parts.push(`sporadic: ${reps.length} of ${l - f + 1} reports between ${f} and ${l}`);
        if (f > first) parts.push(`starts at report ${f}`);
        if (l < last) parts.push(`stops at report ${l} (data runs to ${last})`);
        if (parts.length === 0) continue;
        findings.push(
          makeFinding(def, t, {
            key: ship,
            label: ship,
            datasetId: b.meta.id,
            severity: 'info',
            message: `${ship}: reports ${reps.length <= 6 ? reps.join(', ') : `${f}–${l}`} – ${parts.join('; ')}.`,
            values: { first: f, last: l, reports: reps.length, gaps },
            filter: shipFilter(ship),
          }),
        );
      }
    }
    return makeResult(def, t, findings, { datasetIds: ids(bundles) });
  },
);

/** PVA-36 Duplicate PSR keys. */
export const PVA36 = defineCheck(
  {
    id: 'PVA-36',
    name: 'Duplicate PSR keys',
    datasets: ['psr-raw', 'pva-workbook'],
    description: 'More than one row per (report, ship, level, code).',
    logic:
      'Groups Code rows by report × ship × code and other rows by report × ship × level × node key, and reports groups with more than one row.',
    thresholds: [],
    severityRules: [sev('review', 'each duplicated key')],
    entity: 'psrLine',
    showMeChartPresetId: 'quality.register',
  },
  (ctx, def) => {
    const t = ctx.thresholds;
    const bundles = psrBundles(ctx);
    if (bundles.length === 0) return noPsr(def, ctx);
    const findings: Finding[] = [];
    for (const b of bundles) {
      const by = new Map<string, FactPsr[]>();
      for (const r of psrRows(b)) {
        // Code rows by code (699 is listed twice, under the Direct and the Indirect category); other levels by node.
        const k = `${r.reportIndex}|${r.ship}|${r.level}|${r.level === 'Code' && r.code !== null ? r.code : r.nodeKey}`;
        by.set(k, [...(by.get(k) ?? []), r]);
      }
      for (const [k, list] of by) {
        if (list.length < 2) continue;
        const r = list[0]!;
        const descs = [
          ...new Set(
            list.map((x) => `${x.description ?? '(blank)'}${x.class ? ` [${x.class}]` : ''}`),
          ),
        ];
        findings.push(
          makeFinding(def, t, {
            key: k,
            label: `${r.ship} report ${r.reportIndex} ${r.code ?? r.nodeKey}`,
            datasetId: b.meta.id,
            severity: 'review',
            message: `${r.ship} report ${r.reportIndex}: ${r.level} ${r.code ?? r.nodeKey} appears ${list.length} times (${descs.join('; ')}).`,
            values: { rows: list.length, report: r.reportIndex, ship: r.ship, code: r.code },
            sourceRefs: list.map((x) => x.sourceRef),
            filter: shipFilter(r.ship),
          }),
        );
      }
    }
    return makeResult(def, t, findings, { datasetIds: ids(bundles) });
  },
);
