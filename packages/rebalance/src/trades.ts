/**
 * Trade check (Trades sheet, research C §3): each family at its own measured capacity, all P6 rows pooled
 * (no project filter), no milestone cap, always P6 dates, factor applied but no reservation.
 */
import type {
  BottleneckChartRow,
  BottleneckRow,
  CapacityBasis,
  MeasuredCapacity,
  PrimaryCause,
  Severity,
  TradeDetail,
  TradeFamily,
  TradeRow,
} from '@chartmaker/contracts';
import { MAX_DATE_SERIAL } from './excel';
import type { HistoryIndex } from './capacity';
import { addSpread } from './demand';
import { marginFactor } from './margin';
import { lagRow, rateNeededRow } from './plan';
import {
  type Assignment,
  STATUS_COMPLETED,
  STATUS_IN_PROGRESS,
  cumsum,
  lc,
  maxOr0,
  sum,
} from './prepare';
import { NQ, type QuarterDef, finishLabel } from './quarters';
import { actionText, evidenceText, tradeResultText } from './texts';

/** Context for the trade check. */
export interface TradeContext {
  p6: readonly Assignment[];
  quarters: readonly QuarterDef[];
  margin: number;
  applyAll: boolean;
  planStart: number;
  basis: CapacityBasis;
  factor: number;
  stdHours: number;
  history: HistoryIndex;
  /** Lower-cased modelled projects. */
  projects: ReadonlySet<string>;
}

/** One trade row per non-blank family (in list order). `capacity` holds the families' measured capacity. */
export function tradeRows(
  families: readonly TradeFamily[],
  capacity: readonly MeasuredCapacity[],
  ctx: TradeContext,
): TradeRow[] {
  const weeks = ctx.quarters.map((q) => q.workingWeeks);
  const firstWeekEnd = ctx.planStart + 7;
  const rows: TradeRow[] = [];
  let listRow = 0;
  for (const fam of families) {
    listRow++;
    if (fam.code === '') continue;
    const code = lc(fam.code);
    const cap = capacity.find((c) => c.code === fam.code) ?? { recent26: 0, best13: 0 };
    const mine = ctx.p6.filter((r) => r.teamL.slice(0, 2) === code);

    const planned = new Array<number>(NQ).fill(0);
    for (const r of mine) {
      const w = r.rem * marginFactor(r, ctx.margin, ctx.applyAll);
      if (w !== 0) addSpread(planned, w, r.start, r.fin, MAX_DATE_SERIAL, ctx.quarters);
    }
    const D = sum(planned);
    const E = cap.recent26;
    const F = cap.best13;
    const G = (ctx.basis === 'recent26' ? E : F) * ctx.factor;
    // (B) worked = MIN(G × weeks, backlog + planned); (C) backlog carried forward. (No MAX(0, …) on G × weeks.)
    const worked: number[] = [];
    const backlog: number[] = [];
    let prev = 0;
    planned.forEach((a, q) => {
      const w = Math.min(G * weeks[q]!, prev + a);
      worked.push(w);
      prev = prev + a - w;
      backlog.push(prev);
    });
    const cumPlanned = cumsum(planned);
    const cumWorked = cumsum(worked);
    const lag = lagRow(planned, cumPlanned, cumWorked);
    let lastP6 = 0;
    if (D >= 0.5)
      for (let q = NQ - 1; q >= 0; q--)
        if (planned[q]! > 0.5) {
          lastP6 = q + 1;
          break;
        }
    const rateRow = rateNeededRow(planned, weeks, lastP6);

    const P = sum(mine.filter((r) => r.fin < firstWeekEnd).map((r) => r.rem)) * (1 + ctx.margin);
    const cb = sum(mine.filter((r) => r.status === STATUS_COMPLETED).map((r) => r.budget));
    const ca = sum(mine.filter((r) => r.status === STATUS_COMPLETED).map((r) => r.actual));
    const Q = cb < 5000 ? null : ca / cb - 1;
    const ib = sum(mine.filter((r) => r.status === STATUS_IN_PROGRESS).map((r) => r.budget));
    const ia = sum(
      mine.filter((r) => r.status === STATUS_IN_PROGRESS).map((r) => r.actual + r.rem),
    );
    const R = ib < 5000 ? null : ia / ib - 1;
    let T: number | null = null;
    if (E > 0) {
      const own = ctx.history.sumProjects(
        (t) => t.startsWith(code),
        ctx.history.histEnd - 182,
        ctx.projects,
      );
      T = Math.max(0, 1 - own / 26 / E);
    }

    const row: TradeRow = {
      code: fam.code,
      name: fam.name,
      pool: '600s',
      remainingInclMargin: D,
      recent26: E,
      best13: F,
      capacityUsed: G,
      p6Finish: '',
      finishAtCapacity: '',
      longestLag: null,
      peakBacklog: null,
      result: '',
      rateNeeded: null,
      neededOverCapacity: null,
      peakQuarterOverCapacity: null,
      firstWeekHours: P,
      completedVsBudget: Q,
      inProgressVsBudget: R,
      crewVsProven: null,
      shareRecentOnOtherHulls: T,
      averageFloatWeeks: null,
      shareNoFloat: null,
      rankScore: 0,
      severity: '',
      primaryCause: '',
      finishQuarterIndex: 0,
      workings: {
        planned,
        worked,
        backlog,
        cumPlanned,
        cumWorked,
        lag,
        rateNeeded: rateRow,
        lastP6Quarter: lastP6,
      },
    };

    if (D >= 0.5) {
      const unfinished = backlog[NQ - 1]! > 0.5;
      let Z = 0;
      if (unfinished) Z = NQ + 1;
      else
        for (let q = NQ - 1; q >= 0; q--)
          if (worked[q]! > 0.5) {
            Z = q + 1;
            break;
          }
      const J = maxOr0(lag);
      const K = maxOr0(backlog);
      const M = maxOr0(rateRow);
      // App guard: the workbook shows #VALUE! for H when no single quarter has > 0.5 h.
      row.p6Finish = lastP6 > 0 ? ctx.quarters[lastP6 - 1]!.label : '';
      row.finishQuarterIndex = Z;
      row.finishAtCapacity = finishLabel(Z, ctx.quarters);
      row.longestLag = J;
      row.peakBacklog = K;
      row.result = tradeResultText(G, unfinished, J);
      row.rateNeeded = M;
      if (G > 0) {
        row.neededOverCapacity = M / G;
        // App guard: quarters with no working weeks are skipped (the workbook would divide by 0).
        let o = 0;
        planned.forEach((a, q) => {
          const c = G * weeks[q]!;
          if (c > 0) o = Math.max(o, a / c);
        });
        row.peakQuarterOverCapacity = o;
      }
      row.crewVsProven = F > 0 ? E / F : null;
      const srem = sum(mine.map((r) => r.rem));
      if (srem !== 0) {
        row.averageFloatWeeks = sum(mine.map((r) => r.rem * r.flt)) / srem / ctx.stdHours;
        row.shareNoFloat = sum(mine.filter((r) => r.flt <= 0).map((r) => r.rem)) / srem;
      }
      const O = row.peakQuarterOverCapacity ?? 0;
      let W: number;
      if (G <= 0) W = 1e9;
      else if (J === 0 && O <= 1) W = 0;
      else W = J * 1e7 + K + (unfinished ? 5e8 : 0) + (5 + listRow) / 1000;
      row.rankScore = W;
      row.severity = severityOf(W, G, unfinished, J);
      row.primaryCause = primaryCauseOf(G, W, row.neededOverCapacity, P, K);
    }
    rows.push(row);
  }
  return rows;
}

/** Trades column X. */
export function severityOf(W: number, G: number, unfinished: boolean, J: number): Severity {
  if (W <= 0) return 'None';
  if (G <= 0 || unfinished || J >= 2) return 'High';
  return J >= 1 ? 'Medium' : 'Low';
}

/** Trades column Y (D ≥ 0.5 assumed). */
export function primaryCauseOf(
  G: number,
  W: number,
  N: number | null,
  P: number,
  K: number,
): PrimaryCause {
  if (G <= 0) return 'No capacity history';
  if (W <= 0) return 'No bottleneck';
  if ((N ?? 0) > 1) return 'Not enough capacity';
  if (P >= 0.5 * K) return 'Overdue work dated on the data date';
  return 'Peak overload (timing)';
}

/** Results trade-check summary (B31:B33). */
export function tradeSummary(rows: readonly TradeRow[], quarters: readonly QuarterDef[]) {
  const familiesBehind = rows.filter(
    (t) =>
      t.result.startsWith('Runs') || t.result.startsWith('Cannot') || t.result.startsWith('No cap'),
  ).length;
  const lags = rows.map((t) => t.longestLag ?? 0);
  const mx = maxOr0(lags);
  let furthestBehind = 'None';
  if (mx > 0) {
    const t0 = rows[lags.indexOf(mx)]!;
    furthestBehind = `${t0.name} – ${mx} quarter${mx > 1 ? 's' : ''}`;
  }
  const latestTradeFinish = finishLabel(maxOr0(rows.map((t) => t.finishQuarterIndex)), quarters);
  return { familiesBehind, furthestBehind, latestTradeFinish };
}

/** Top-8 bottleneck table, ranked by rank score (on an exact tie the later family ranks first). */
export function bottleneckTop(rows: readonly TradeRow[], stdHours: number): BottleneckRow[] {
  const ranked = rows
    .map((t, i) => ({ t, i }))
    .filter((x) => x.t.rankScore > 0)
    .sort((a, b) => b.t.rankScore - a.t.rankScore || a.i - b.i)
    .slice(0, 8);
  return ranked.map(({ t, i }, k) => {
    const inputs = {
      cause: t.primaryCause,
      rateNeeded: t.rateNeeded ?? 0,
      capacityUsed: t.capacityUsed,
      neededOverCapacity: t.neededOverCapacity,
      peakQuarterOverCapacity: t.peakQuarterOverCapacity,
      firstWeekHours: t.firstWeekHours,
      lag: t.longestLag ?? 0,
      peakBacklog: t.peakBacklog ?? 0,
      completedVsBudget: t.completedVsBudget,
      inProgressVsBudget: t.inProgressVsBudget,
      crewVsProven: t.crewVsProven,
      shareOtherHulls: t.shareRecentOnOtherHulls,
      shareNoFloat: t.shareNoFloat,
      averageFloatWeeks: t.averageFloatWeeks,
      recent: t.recent26,
      p6Finish: t.p6Finish,
      finishAtCapacity: t.finishAtCapacity,
    };
    return {
      rank: k + 1,
      tradeIndex: i + 1,
      family: `${t.code} – ${t.name}`,
      code: t.code,
      name: t.name,
      severity: t.severity,
      lag: t.longestLag ?? 0,
      cause: t.primaryCause,
      evidence: evidenceText(inputs),
      action: actionText(inputs, stdHours),
    };
  });
}

/** Bottlenecks chart data (rank order). */
export function bottleneckChart(
  top: readonly BottleneckRow[],
  rows: readonly TradeRow[],
): BottleneckChartRow[] {
  return top.map((b) => {
    const t = rows[b.tradeIndex - 1]!;
    return {
      name: t.name,
      recent26: t.recent26,
      proven: t.capacityUsed,
      rateNeeded: t.rateNeeded ?? 0,
    };
  });
}

/** "Trade in detail" chart data for the chosen family. */
export function tradeDetail(
  chartFamily: string,
  rows: readonly TradeRow[],
  families: readonly TradeFamily[],
  quarters: readonly QuarterDef[],
): TradeDetail {
  const idx = rows.findIndex((t) => lc(t.code) === lc(chartFamily));
  const fam = families.find((f) => f.code !== '' && lc(f.code) === lc(chartFamily));
  const title = `Trade in detail: ${chartFamily} – ${fam ? fam.name : 'not found – check the code on Inputs'}`;
  if (idx < 0) return { familyCode: chartFamily, title, familyIndex: 0, rows: [] };
  const t = rows[idx]!;
  return {
    familyCode: chartFamily,
    title,
    familyIndex: idx + 1,
    rows: quarters.map((q, i) => ({
      quarter: q.index,
      label: q.label,
      planned: t.workings.planned[i]!,
      worked: t.workings.worked[i]!,
      capacity: t.capacityUsed * q.workingWeeks,
      backlog: t.workings.backlog[i]!,
    })),
  };
}
