/**
 * Ratio-based PvA checks on the weekly facts: PVA-01 (bands), PVA-02 (gap and sign), PVA-05 (ex-spike timing
 * sensitivity), PVA-22 (robust outlier weeks), PVA-23 (deteriorating trend).
 *
 * @packageDocumentation
 */
import type { DatasetBundle, FactWeekly, Finding, FilterClause } from '@chartmaker/contracts';
import { defineCheck, SHARED, sev, th } from '../define';
import type { CheckContext } from '../types';
import { ids, ratioRows, titleName, weeklyBundles } from '../util/bundles';
import { fmtHours, fmtPct, fmtRatio } from '../util/format';
import {
  makeFinding,
  makeResult,
  notEnoughData,
  numT,
  valuesClause,
  weekListT,
} from '../util/result';
import { modifiedZ } from '../util/stats';
import { hullFilter, noPva, sheetFilter } from './common';
import { isFixedPriceCode } from './model';
import { pvaReviews } from './review';

/** A team series key and label. */
interface Entity {
  key: string;
  label: string;
  kind: 'workstream' | 'sheet' | 'hull' | 'team';
  filter: FilterClause[];
}

function entityOfRow(r: FactWeekly): Entity {
  if (r.source === 'pva-team-sheet' && r.teamSheet !== undefined)
    return {
      key: `${r.teamSheet}:${r.team}`,
      label: `${r.team} ${titleName(r.workstream, r.team)}`,
      kind: 'workstream',
      filter: [valuesClause('teamSheet', [r.teamSheet]), valuesClause('team', [r.team])],
    };
  return {
    key: `team:${r.team}`,
    label: `${r.team} ${titleName(r.workstream, r.team)}`,
    kind: 'team',
    filter: [valuesClause('team', [r.team])],
  };
}

/** Rows used for ratio checks: team-sheet (or PSR-derived) rows without fixed-price contracts. */
function comparableRows(b: DatasetBundle): FactWeekly[] {
  return ratioRows(b).filter((r) => !isFixedPriceCode(r.team));
}

interface Acc {
  e: Entity;
  planned: number;
  worked: number;
  weeks: Map<number, { planned: number; worked: number; present: boolean }>;
}

function accumulate(
  rows: readonly FactWeekly[],
  keyOf: (r: FactWeekly) => Entity | null,
): Map<string, Acc> {
  const out = new Map<string, Acc>();
  for (const r of rows) {
    const e = keyOf(r);
    if (!e) continue;
    let a = out.get(e.key);
    if (!a) {
      a = { e, planned: 0, worked: 0, weeks: new Map() };
      out.set(e.key, a);
    }
    const p = r.planned ?? 0;
    const w = r.actual ?? 0;
    a.planned += p;
    a.worked += w;
    const wk = a.weeks.get(r.reportIndex) ?? { planned: 0, worked: 0, present: false };
    wk.planned += p;
    wk.worked += w;
    wk.present ||= !r.isBlankPlanned || !r.isBlankActual;
    a.weeks.set(r.reportIndex, wk);
  }
  return out;
}

function presentWeeks(a: Acc): [number, { planned: number; worked: number }][] {
  return [...a.weeks.entries()].filter(([, v]) => v.present).sort((x, y) => x[0] - y[0]);
}

function noWeekly(
  ctx: CheckContext,
  def: Parameters<typeof notEnoughData>[0],
): ReturnType<typeof notEnoughData> {
  return notEnoughData(def, ctx.thresholds, 'no Planned/Worked weekly rows in the current scope');
}

/** PVA-01 Planned/Worked ratio bands. */
export const PVA01 = defineCheck(
  {
    id: 'PVA-01',
    name: 'Planned/Worked ratio bands',
    datasets: ['pva-workbook', 'psr-raw'],
    description:
      'Planned ÷ Worked by workstream, team sheet, hull, week and rolling window, banded.',
    logic:
      'ratio = Σ Planned ÷ Σ Worked (numeric cells, negatives kept); n/a when Σ Worked = 0. Under < {under}, On ' +
      'plan {under}…{over}, Over > {over}. Ratio > 1 = more hours credited than worked. Rolling ratio over the last ' +
      '{rollingWeeks} report weeks with data. Fixed-price 7xx contracts are excluded.',
    thresholds: [
      th('under', 'Under below', 0.85, 'ratio', { min: 0, max: 5 }),
      th('over', 'Over above', 1.15, 'ratio', { min: 0, max: 5 }),
      th('rollingWeeks', 'Rolling window', 4, 'weeks', { min: 1, max: 26 }),
    ],
    severityRules: [sev('info', 'Under or Over band')],
    entity: 'workstream',
    showMeChartPresetId: 'pva.ratio.byWorkstream',
  },
  (ctx, def) => {
    const t = ctx.thresholds;
    const bundles = weeklyBundles(ctx);
    if (bundles.length === 0) return noWeekly(ctx, def);
    const under = numT(t, 'under', 0.85);
    const over = numT(t, 'over', 1.15);
    const rollN = Math.max(1, Math.round(numT(t, 'rollingWeeks', 4)));
    const band = (r: number | null): 'n/a' | 'Under' | 'On plan' | 'Over' =>
      r === null ? 'n/a' : r < under ? 'Under' : r > over ? 'Over' : 'On plan';
    const findings: Finding[] = [];
    const counts: Record<string, number> = {
      Under: 0,
      'On plan': 0,
      Over: 0,
      'n/a': 0,
      weeksUnder: 0,
      weeksOver: 0,
    };
    let P = 0;
    let W = 0;
    for (const b of bundles) {
      const rows = comparableRows(b);
      for (const r of rows) {
        P += r.planned ?? 0;
        W += r.actual ?? 0;
      }
      const groups: [Map<string, Acc>, boolean][] = [
        [accumulate(rows, entityOfRow), true],
        [
          accumulate(rows, (r) =>
            r.teamSheet !== undefined
              ? {
                  key: `sheet:${r.teamSheet}`,
                  label: `Sheet ${r.teamSheet}`,
                  kind: 'sheet',
                  filter: sheetFilter(r.teamSheet),
                }
              : null,
          ),
          false,
        ],
        [
          accumulate(rows, (r) => ({
            key: `hull:${r.hull}`,
            label: r.hull,
            kind: 'hull',
            filter: hullFilter(r.hull),
          })),
          false,
        ],
      ];
      for (const [acc, primary] of groups)
        for (const a of acc.values()) {
          const ratio = a.worked === 0 ? null : a.planned / a.worked;
          const bnd = band(ratio);
          if (primary) counts[bnd] = (counts[bnd] ?? 0) + 1;
          const weeks = presentWeeks(a);
          const last = weeks.slice(-rollN);
          const rp = last.reduce((s, [, v]) => s + v.planned, 0);
          const rw = last.reduce((s, [, v]) => s + v.worked, 0);
          const rolling = rw === 0 ? null : rp / rw;
          if (bnd !== 'Under' && bnd !== 'Over') continue;
          findings.push(
            makeFinding(def, t, {
              key: a.e.key,
              kind: a.e.kind,
              label: a.e.label,
              datasetId: b.meta.id,
              severity: 'info',
              message:
                `${a.e.label}: Planned/Worked ${fmtRatio(ratio!)} (${fmtHours(a.planned)} / ${fmtHours(a.worked)} h) is ` +
                `${bnd === 'Under' ? `under ${under}` : `over ${over}`} (${bnd}); rolling ${rollN}-week ratio ` +
                `${rolling === null ? 'n/a' : fmtRatio(rolling)}.`,
              values: {
                ratio,
                band: bnd,
                planned: a.planned,
                worked: a.worked,
                rollingRatio: rolling,
              },
              hours: Math.abs(a.worked - a.planned),
              filter: a.e.filter,
            }),
          );
        }
      const weekly = accumulate(rows, (r) => ({
        key: `week:${r.reportIndex}`,
        label: `W${r.reportIndex}`,
        kind: 'workstream',
        filter: [],
      }));
      for (const a of weekly.values()) {
        const bnd = band(a.worked === 0 ? null : a.planned / a.worked);
        if (bnd === 'Under') counts.weeksUnder!++;
        if (bnd === 'Over') counts.weeksOver!++;
      }
    }
    if (P === 0 && W === 0 && findings.length === 0) return noWeekly(ctx, def);
    const overall = W === 0 ? null : P / W;
    return makeResult(def, t, findings, {
      datasetIds: ids(bundles),
      counts,
      value: overall,
      summary: `Overall Planned/Worked ${overall === null ? 'n/a' : fmtRatio(overall)} (${fmtHours(P)} / ${fmtHours(W)} h).`,
    });
  },
);

/** Weeks the current sign of a cumulative series has held (0 when it never left zero). */
export function weeksSameSign(cumulative: readonly number[]): { weeks: number; sign: number } {
  let sign = 0;
  let since = -1;
  cumulative.forEach((v, i) => {
    const s = Math.sign(v);
    if (s !== 0 && s !== sign) {
      sign = s;
      since = i;
    }
  });
  return sign === 0 ? { weeks: 0, sign: 0 } : { weeks: cumulative.length - since, sign };
}

/** PVA-02 Worked − Planned gap and sign changes. */
export const PVA02 = defineCheck(
  {
    id: 'PVA-02',
    name: 'Worked − Planned gap and sign changes',
    datasets: ['pva-workbook', 'psr-raw'],
    description:
      'Weekly and cumulative Worked − Planned, and how long the cumulative gap has kept its sign.',
    logic:
      'gap = Worked − Planned per report week and cumulative (report order); for each entity the weeks since the ' +
      'cumulative gap last changed sign and the current cumulative gap. Reported when the sign has held at least ' +
      '{minWeeksSameSign} weeks.',
    thresholds: [th('minWeeksSameSign', 'Sign held at least', 8, 'weeks', { min: 1, max: 52 })],
    severityRules: [sev('info', 'sign held ≥ {minWeeksSameSign} weeks')],
    entity: 'workstream',
    showMeChartPresetId: 'pva.shadedGap.cumulative',
  },
  (ctx, def) => {
    const t = ctx.thresholds;
    const bundles = weeklyBundles(ctx);
    if (bundles.length === 0) return noWeekly(ctx, def);
    const minWeeks = numT(t, 'minWeeksSameSign', 8);
    const findings: Finding[] = [];
    let total = 0;
    for (const b of bundles) {
      const rows = comparableRows(b);
      const groups = [
        accumulate(rows, () => ({
          key: 'all',
          label: 'All workstreams',
          kind: 'sheet',
          filter: [],
        })),
        accumulate(rows, (r) =>
          r.teamSheet !== undefined
            ? {
                key: `sheet:${r.teamSheet}`,
                label: `Sheet ${r.teamSheet}`,
                kind: 'sheet',
                filter: sheetFilter(r.teamSheet),
              }
            : null,
        ),
        accumulate(rows, entityOfRow),
      ];
      for (const g of groups)
        for (const a of g.values()) {
          if (a.e.key === 'all') total += a.worked - a.planned;
          let cum = 0;
          const series = presentWeeks(a).map(([, v]) => (cum += v.worked - v.planned));
          const s = weeksSameSign(series);
          if (s.sign === 0 || s.weeks < minWeeks) continue;
          const gap = a.worked - a.planned;
          findings.push(
            makeFinding(def, t, {
              key: a.e.key,
              kind: a.e.kind,
              label: a.e.label,
              datasetId: b.meta.id,
              severity: 'info',
              message:
                `${a.e.label}: Worked − Planned is ${fmtHours(gap)} h; the cumulative gap has been ` +
                `${s.sign > 0 ? 'positive (worked more than credited)' : 'negative (credited more than worked)'} for ` +
                `${s.weeks} report week(s) (reported from ${minWeeks}).`,
              values: {
                gap,
                weeksSameSign: s.weeks,
                sign: s.sign,
                planned: a.planned,
                worked: a.worked,
              },
              hours: Math.abs(gap),
              filter: a.e.filter,
            }),
          );
        }
    }
    return makeResult(def, t, findings, { datasetIds: ids(bundles), value: total });
  },
);

/** PVA-05 Timing sensitivity excluding spike weeks. */
export const PVA05 = defineCheck(
  {
    id: 'PVA-05',
    name: 'Timing sensitivity excluding spike weeks',
    datasets: ['pva-workbook'],
    description:
      'Planned/Worked with the spike weeks left out – timing sensitivity, not adjusted performance.',
    logic: 'ratio excluding spike weeks = (Σ P − Σ P[spike]) ÷ (Σ W − Σ W[spike]).',
    thresholds: [SHARED.spikeWeeks(), SHARED.slotMode()],
    severityRules: [sev('info', 'always (informational)')],
    entity: 'sheet',
    showMeChartPresetId: 'pva.spikeWeeks',
  },
  (ctx, def) => {
    const t = ctx.thresholds;
    const reviews = pvaReviews(ctx, t);
    if (reviews.length === 0) return noPva(def, ctx);
    const weeks = weekListT(t, 'spikeWeeks');
    const spikeName = weeks.map((w) => `W${w}`).join('+');
    const findings: Finding[] = [];
    const text = (m: {
      planned: number;
      worked: number;
      spikePlanned: number;
      spikeWorked: number;
    }): {
      share: number;
      ex: number | null;
    } => {
      const den = m.worked - m.spikeWorked;
      return {
        share: m.planned > 0 ? m.spikePlanned / m.planned : 0,
        ex: den === 0 ? null : (m.planned - m.spikePlanned) / den,
      };
    };
    for (const r of reviews)
      for (const s of [r.overall, ...r.sheets]) {
        const { share, ex } = text(s.metrics);
        const label = s.key === 'all' ? 'All sheets' : `Sheet ${s.key}`;
        findings.push(
          makeFinding(def, t, {
            key: s.key === 'all' ? 'all' : `sheet:${s.key}`,
            label,
            datasetId: r.model.datasetId,
            severity: 'info',
            message:
              `${label}: ${spikeName} account for ${fmtPct(share, 1)} of Planned hours. Excluding those weeks, ` +
              `Planned/worked is ${ex === null ? 'n/a' : fmtPct(ex, 1)} (timing sensitivity only, not adjusted performance).`,
            values: {
              spikeShare: share,
              exSpikeRatio: ex,
              planned: s.metrics.planned,
              worked: s.metrics.worked,
            },
            filter: s.key === 'all' ? [] : sheetFilter(s.key),
          }),
        );
      }
    const o = text(reviews[0]!.overall.metrics);
    return makeResult(def, t, findings, {
      datasetIds: reviews.map((r) => r.model.datasetId),
      value: o.ex,
      summary:
        `${spikeName} account for ${fmtPct(o.share, 1)} of Planned hours. Excluding those weeks, Planned/worked is ` +
        `${o.ex === null ? 'n/a' : fmtPct(o.ex, 1)} (timing sensitivity only, not adjusted performance).`,
    });
  },
);

/** PVA-22 Robust outlier weeks. */
export const PVA22 = defineCheck(
  {
    id: 'PVA-22',
    name: 'Robust outlier weeks',
    datasets: ['pva-workbook', 'psr-raw'],
    description:
      'Weeks whose Planned, Actual or ratio is far from the team median (modified z-score).',
    logic:
      'Per team, modified z = 0.6745 × (x − median) / MAD on weekly Planned, Actual and ratio (MAD = 0 → skipped; ' +
      'teams with fewer than {minWeeks} reported weeks skipped); flag |z| > {z}.',
    thresholds: [
      th('z', 'Modified z above', 3.5, 'z-score', { min: 0, max: 20 }),
      th('minWeeks', 'Minimum weeks', 8, 'weeks', { min: 2, max: 52 }),
    ],
    severityRules: [
      sev('review', 'an outlier week holds > 20 % of the team’s Planned'),
      sev('info', '|z| > {z}'),
    ],
    entity: 'workstream',
    showMeChartPresetId: 'pva.control',
  },
  (ctx, def) => {
    const t = ctx.thresholds;
    const bundles = weeklyBundles(ctx);
    if (bundles.length === 0) return noWeekly(ctx, def);
    const zLim = numT(t, 'z', 3.5);
    const minWeeks = numT(t, 'minWeeks', 8);
    const findings: Finding[] = [];
    let teams = 0;
    for (const b of bundles)
      for (const a of accumulate(comparableRows(b), entityOfRow).values()) {
        const weeks = presentWeeks(a);
        if (weeks.length < minWeeks) continue;
        teams++;
        const flagged: { week: number; measure: string; value: number; z: number }[] = [];
        const scan = (measure: string, pts: [number, number][]): void => {
          const z = modifiedZ(pts.map((p) => p[1]));
          if (!z) return;
          z.forEach((zz, i) => {
            if (Math.abs(zz) > zLim)
              flagged.push({ week: pts[i]![0], measure, value: pts[i]![1], z: zz });
          });
        };
        scan(
          'Planned',
          weeks.map(([w, v]) => [w, v.planned]),
        );
        scan(
          'Actual',
          weeks.map(([w, v]) => [w, v.worked]),
        );
        scan(
          'ratio',
          weeks.filter(([, v]) => v.worked !== 0).map(([w, v]) => [w, v.planned / v.worked]),
        );
        if (flagged.length === 0) continue;
        const heavy = flagged.filter(
          (f) => f.measure === 'Planned' && a.planned > 0 && f.value / a.planned > 0.2,
        );
        findings.push(
          makeFinding(def, t, {
            key: a.e.key,
            kind: a.e.kind,
            label: a.e.label,
            datasetId: b.meta.id,
            severity: heavy.length > 0 ? 'review' : 'info',
            message:
              `${a.e.label}: ${flagged.length} outlier week value(s) with |modified z| > ${zLim}: ` +
              flagged
                .map(
                  (f) =>
                    `W${f.week} ${f.measure} ${f.measure === 'ratio' ? fmtRatio(f.value) : fmtHours(f.value)} (z ${fmtRatio(f.z)})`,
                )
                .join('; ') +
              (heavy.length > 0
                ? `; W${heavy.map((h) => h.week).join(', W')} hold${heavy.length === 1 ? 's' : ''} > 20 % of its Planned.`
                : '.'),
            values: { outliers: flagged.length, weeks: flagged.map((f) => f.week).join(',') },
            hours: flagged
              .filter((f) => f.measure === 'Planned')
              .reduce((s, f) => s + Math.abs(f.value), 0),
            filter: a.e.filter,
          }),
        );
      }
    return makeResult(def, t, findings, {
      datasetIds: ids(bundles),
      counts: { teamsTested: teams },
    });
  },
);

/** Rolling ratios over consecutive reported weeks (window sums); `null` where the window's Worked is 0. */
export function rollingRatios(
  weeks: readonly { planned: number; worked: number }[],
  window: number,
): (number | null)[] {
  const out: (number | null)[] = [];
  for (let i = window - 1; i < weeks.length; i++) {
    let p = 0;
    let w = 0;
    for (let k = i - window + 1; k <= i; k++) {
      p += weeks[k]!.planned;
      w += weeks[k]!.worked;
    }
    out.push(w === 0 ? null : p / w);
  }
  return out;
}

/** PVA-23 Deteriorating trend. */
export const PVA23 = defineCheck(
  {
    id: 'PVA-23',
    name: 'Deteriorating trend',
    datasets: ['pva-workbook', 'psr-raw'],
    description: 'Teams whose rolling Planned/Worked ratio keeps falling.',
    logic:
      'Rolling {window}-week ratio per team over its reported weeks; flag teams whose rolling ratio falls for ' +
      '{consecutive} or more consecutive windows (the most recent such run is reported).',
    thresholds: [
      th('window', 'Rolling window', 4, 'weeks', { min: 2, max: 26 }),
      th('consecutive', 'Consecutive falling windows', 3, 'count', { min: 1, max: 52 }),
    ],
    severityRules: [sev('review', 'falling for ≥ {consecutive} windows')],
    entity: 'workstream',
    showMeChartPresetId: 'pva.trend.rolling',
  },
  (ctx, def) => {
    const t = ctx.thresholds;
    const bundles = weeklyBundles(ctx);
    if (bundles.length === 0) return noWeekly(ctx, def);
    const window = Math.max(2, Math.round(numT(t, 'window', 4)));
    const need = Math.max(1, Math.round(numT(t, 'consecutive', 3)));
    const findings: Finding[] = [];
    for (const b of bundles)
      for (const a of accumulate(comparableRows(b), entityOfRow).values()) {
        const weeks = presentWeeks(a);
        const ratios = rollingRatios(
          weeks.map(([, v]) => v),
          window,
        );
        let run = 0;
        let best: { end: number; len: number } | null = null;
        for (let i = 1; i < ratios.length; i++) {
          const prev = ratios[i - 1];
          const cur = ratios[i];
          if (
            prev !== null &&
            prev !== undefined &&
            cur !== null &&
            cur !== undefined &&
            cur < prev
          )
            run++;
          else run = 0;
          if (run >= need) best = { end: i, len: run };
        }
        if (!best) continue;
        const endWeek = weeks[best.end + window - 1]![0];
        const from = ratios[best.end - best.len]!;
        const to = ratios[best.end]!;
        findings.push(
          makeFinding(def, t, {
            key: a.e.key,
            kind: a.e.kind,
            label: a.e.label,
            datasetId: b.meta.id,
            severity: 'review',
            message:
              `${a.e.label}: the rolling ${window}-week Planned/Worked ratio fell for ${best.len} consecutive windows ` +
              `to W${endWeek} (${fmtRatio(from)} → ${fmtRatio(to)}; flagged from ${need}).`,
            values: { windows: best.len, endWeek, from, to },
            filter: a.e.filter,
          }),
        );
      }
    return makeResult(def, t, findings, { datasetIds: ids(bundles) });
  },
);
