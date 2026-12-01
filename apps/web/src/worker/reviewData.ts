/**
 * The live `610–690 Review` (research A §3): every table of the workbook's Review sheet, rebuilt from the checks
 * library's own review model (`pvaReviews` – the same workstream metrics, ratings, register and audit the PVA checks
 * use) with the active threshold profile and the current filter scope. Nothing is typed in: change a threshold or a
 * filter and every value follows.
 *
 * Runs in the worker (it needs the bundles); the UI receives only these aggregates.
 */
import type { DataConfidenceRating, DatasetBundle, FilterClause, FilterState, ThresholdProfileBody } from '@chartmaker/contracts';
import { auditRow, createContext, PVA_SLOTS, pvaReviews, recentWindowOf, sheetStreak, windowSums, type PvaMetrics, type ScodeRow } from '@chartmaker/checks';

/** Pooled metrics of one Review row (sheet, S-code, workstream or overall). */
export interface ReviewMetrics {
  planned: number;
  worked: number;
  /** Planned ÷ Worked (`null` = n/a when Worked = 0). */
  ratio: number | null;
  /** Worked − Planned. */
  gap: number;
  zeroPlannedShare: number;
  spikeShare: number;
  spikePlanned: number;
  spikeWorked: number;
  negativePairs: number;
  activePairs: number;
  recentPlanned: number;
  recentWorked: number;
  recentRatio: number | null;
}

/** One sheet row (Review 01). */
export interface ReviewSheetRow extends ReviewMetrics {
  sheet: string;
  workstreams: number;
  activeTeams: number;
  /** PVA-13 rebuilt KPI: weeks Actual > Planned, longest and current streak. */
  weeksOver: number;
  weeksWithActual: number;
  longestStreak: number;
  currentStreak: number;
}

/** One S-code row (Review 02). */
export interface ReviewHullRow extends ReviewMetrics {
  hull: string;
  firstSlot: number | null;
  lastSlot: number | null;
}

/** One workstream row (Review 04). */
export interface ReviewWorkstreamRow extends ReviewMetrics {
  sheet: string;
  team: string;
  workstream: string;
  rating: DataConfidenceRating;
  rule: string;
  reason: string;
}

/** One weekly-totals row (Review A108:E151), by slot. */
export interface ReviewWeekRow {
  slot: number;
  planned: number;
  worked: number;
  ratio: number | null;
  gap: number;
}

/** One negative pair (Review H108:P162). */
export interface ReviewPairRow {
  sheet: string;
  team: string;
  workstream: string;
  hull: string;
  slot: number;
  label: string;
  planned: number | null;
  actual: number | null;
  cells: string;
  classification: string;
}

/** The whole live Review. */
export interface ReviewData {
  datasetIds: string[];
  /** Spike slots (PVA-04/05/11 `spikeWeeks`). */
  spikeWeeks: number[];
  /** Recent window label (PVA-12), e.g. `W40–43`. */
  recentLabel: string;
  headline: ReviewMetrics & {
    workstreams: number;
    /** (Planned − spike Planned) ÷ (Worked − spike Worked) – PVA-05 timing sensitivity. */
    exSpikeRatio: number | null;
  };
  sheets: ReviewSheetRow[];
  hulls: ReviewHullRow[];
  workstreams: ReviewWorkstreamRow[];
  weekly: ReviewWeekRow[];
  register: ReviewPairRow[];
  audit: { pairSlots: number; nonblankSlots: number; oneSidedBlanks: number; internalGaps: number; nonNumeric: number };
  ratingCounts: Record<string, number>;
}

function metricsWithRecent(m: PvaMetrics, rows: readonly ScodeRow[], inWindow: Parameters<typeof windowSums>[1]): ReviewMetrics {
  const r = windowSums(rows, inWindow);
  return {
    planned: m.planned,
    worked: m.worked,
    ratio: m.ratio,
    gap: m.gap,
    zeroPlannedShare: m.zeroPlannedShare,
    spikeShare: m.spikeShare,
    spikePlanned: m.spikePlanned,
    spikeWorked: m.spikeWorked,
    negativePairs: m.negativePairs,
    activePairs: m.activePairs,
    recentPlanned: r.planned,
    recentWorked: r.worked,
    recentRatio: r.worked === 0 ? null : r.planned / r.worked,
  };
}

/**
 * Builds the live Review of the PvA bundles for a threshold profile and filter scope. Returns `null` when no PvA
 * workbook is in scope.
 */
export function buildReviewData(bundles: readonly DatasetBundle[], profile?: ThresholdProfileBody | null, scope?: readonly FilterClause[] | FilterState | null): ReviewData | null {
  const { ctx, thresholds } = createContext(bundles, profile, scope);
  const t11 = thresholds['PVA-11'] ?? {};
  const reviews = pvaReviews({ ...ctx, thresholds: t11 }, t11);
  if (reviews.length === 0) return null;
  const allRows = reviews.flatMap((r) => r.workstreams.flatMap((w) => w.ws.rows));
  const recent = recentWindowOf(thresholds['PVA-12'] ?? {}, allRows);
  const workstreams: ReviewWorkstreamRow[] = [];
  const sheets: ReviewSheetRow[] = [];
  const hulls: ReviewHullRow[] = [];
  const register: ReviewPairRow[] = [];
  const ratingCounts: Record<string, number> = {};
  for (const r of reviews) {
    for (const w of r.workstreams) {
      ratingCounts[w.outcome.rating] = (ratingCounts[w.outcome.rating] ?? 0) + 1;
      workstreams.push({
        sheet: w.ws.sheet,
        team: w.ws.code,
        workstream: w.ws.title,
        ...metricsWithRecent(w.metrics, w.ws.rows, recent.inWindow),
        rating: w.outcome.rating,
        rule: w.outcome.rule,
        reason: w.outcome.reason,
      });
    }
    for (const s of r.sheets) {
      const rows = r.workstreams.filter((w) => w.ws.sheet === s.key).flatMap((w) => w.ws.rows);
      const streak = sheetStreak(rows);
      sheets.push({
        sheet: s.key,
        workstreams: s.workstreams,
        activeTeams: s.activeTeams,
        ...metricsWithRecent(s.metrics, rows, recent.inWindow),
        weeksOver: streak.count,
        weeksWithActual: streak.weeks,
        longestStreak: streak.longest,
        currentStreak: streak.current,
      });
    }
    for (const h of r.hulls) {
      const rows = r.workstreams.flatMap((w) => w.ws.rows.filter((x) => x.hull === h.key));
      let first: number | null = null;
      let last: number | null = null;
      for (const row of rows) {
        const a = auditRow(row);
        if (a.first !== null) first = first === null ? a.first : Math.min(first, a.first);
        if (a.last !== null) last = last === null ? a.last : Math.max(last, a.last);
      }
      hulls.push({ hull: h.key, firstSlot: first, lastSlot: last, ...metricsWithRecent(h.metrics, rows, recent.inWindow) });
    }
    for (const p of r.register) {
      const ws = r.workstreams.find((w) => w.ws.title === p.workstream && w.ws.sheet === p.sheet);
      register.push({
        sheet: p.sheet,
        team: ws?.ws.code ?? p.code,
        workstream: p.workstream,
        hull: p.hull,
        slot: p.slot,
        label: p.label ?? `Week ${p.slot}`,
        planned: p.planned,
        actual: p.actual,
        cells: p.cells,
        classification: p.classification,
      });
    }
  }
  // Weekly totals by slot (positional, as the workbook's Review); slots with no value at all are omitted.
  const weekly: ReviewWeekRow[] = [];
  for (let i = 0; i < PVA_SLOTS; i++) {
    let planned = 0;
    let worked = 0;
    let any = false;
    for (const row of allRows) {
      const c = row.cells[i];
      if (!c) continue;
      if (c.planned !== null || c.actual !== null) any = true;
      planned += c.planned ?? 0;
      worked += c.actual ?? 0;
    }
    if (any) weekly.push({ slot: i + 1, planned, worked, ratio: worked === 0 ? null : planned / worked, gap: worked - planned });
  }
  const overall = reviews.length === 1 ? reviews[0]!.overall.metrics : null;
  const sum = (k: keyof PvaMetrics): number => reviews.reduce((a, r) => a + (r.overall.metrics[k] as number), 0);
  const om: PvaMetrics = overall ?? {
    ...reviews[0]!.overall.metrics,
    planned: sum('planned'),
    worked: sum('worked'),
    zeroPlannedWorked: sum('zeroPlannedWorked'),
    spikePlanned: sum('spikePlanned'),
    spikeWorked: sum('spikeWorked'),
    negativePairs: sum('negativePairs'),
    activePairs: sum('activePairs'),
    nonblankSlots: sum('nonblankSlots'),
    slots: sum('slots'),
    oneSidedBlanks: sum('oneSidedBlanks'),
    internalGaps: sum('internalGaps'),
    nonNumeric: sum('nonNumeric'),
  };
  if (!overall) {
    om.ratio = om.worked === 0 ? null : om.planned / om.worked;
    om.gap = om.worked - om.planned;
    om.zeroPlannedShare = om.worked > 0 ? om.zeroPlannedWorked / om.worked : 0;
    om.spikeShare = om.planned > 0 ? om.spikePlanned / om.planned : 0;
  }
  const exDen = om.worked - om.spikeWorked;
  return {
    datasetIds: reviews.map((r) => r.model.datasetId),
    spikeWeeks: [...reviews[0]!.options.spikeWeeks],
    recentLabel: recent.label,
    headline: {
      ...metricsWithRecent(om, allRows, recent.inWindow),
      workstreams: workstreams.length,
      exSpikeRatio: exDen === 0 ? null : (om.planned - om.spikePlanned) / exDen,
    },
    sheets,
    hulls,
    workstreams,
    weekly,
    register,
    audit: { pairSlots: om.slots, nonblankSlots: om.nonblankSlots, oneSidedBlanks: om.oneSidedBlanks, internalGaps: om.internalGaps, nonNumeric: om.nonNumeric },
    ratingCounts,
  };
}
