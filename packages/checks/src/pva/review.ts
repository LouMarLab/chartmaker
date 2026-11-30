/**
 * The `610-690 Review` rebuilt live: per-workstream metrics, the PVA-11 data-confidence rating (workbook order of
 * evaluation, research A §3.4), sheet / S-code / overall roll-ups and the negative-pair register.
 *
 * @packageDocumentation
 */
import type { DataConfidenceRating } from '@chartmaker/contracts';
import type { CheckContext, ThresholdMap } from '../types';
import { pvaBundles } from '../util/bundles';
import { fmtPct, weekListText } from '../util/format';
import { listT, numT, textT, weekListT } from '../util/result';
import {
  buildPvaModel,
  metricsOf,
  negativePairs,
  type NegativePair,
  type PvaMetrics,
  type PvaModel,
  type SlotMode,
  type Workstream,
} from './model';

/** Rating thresholds (PVA-11). */
export interface RatingOptions {
  notComparableTeams: readonly string[];
  minActivePairs: number;
  zeroPlannedHigh: number;
  spikeHigh: number;
  zeroPlannedGood: number;
  spikeGood: number;
  spikeWeeks: readonly number[];
}

/** Default rating thresholds (workbook J9:J11). */
export const DEFAULT_RATING_OPTIONS: RatingOptions = {
  notComparableTeams: ['693', '697'],
  minActivePairs: 10,
  zeroPlannedHigh: 0.2,
  spikeHigh: 0.5,
  zeroPlannedGood: 0.05,
  spikeGood: 0.25,
  spikeWeeks: [14, 36],
};

/** Rating with the rule that fired, in words. */
export interface RatingOutcome {
  rating: DataConfidenceRating;
  /** Why, in plain words (first failing rule with its numbers and thresholds). */
  reason: string;
  /** Short rule id (`no-evidence-blank`, `not-comparable`, `insufficient-active`, …). */
  rule: string;
}

/**
 * PVA-11 rating, first match wins: No evidence → Not comparable → Insufficient → High review → Good → Review.
 * Strict `>` for High review, `≤` for Good (workbook J9/J10).
 */
export function rateWorkstream(code: string, m: PvaMetrics, o: RatingOptions): RatingOutcome {
  const pct = (v: number): string => fmtPct(v, 1);
  const spikeText = weekListText(o.spikeWeeks);
  if (m.nonblankSlots === 0)
    return {
      rating: 'No evidence',
      rule: 'no-evidence-blank',
      reason: 'every Planned/Actual slot is blank',
    };
  if (m.activePairs === 0)
    return {
      rating: 'No evidence',
      rule: 'no-evidence-zero',
      reason: 'all recorded hours are zero',
    };
  if (o.notComparableTeams.includes(code))
    return {
      rating: 'Not comparable',
      rule: 'not-comparable',
      reason: `code ${code} is in the not-comparable list (${o.notComparableTeams.join(', ')}; indirect, as reported)`,
    };
  if (m.activePairs < o.minActivePairs)
    return {
      rating: 'Insufficient',
      rule: 'insufficient-active',
      reason: `it has only ${m.activePairs} active (nonzero) pairs, fewer than ${o.minActivePairs}`,
    };
  if (m.worked <= 0)
    return {
      rating: 'Insufficient',
      rule: 'insufficient-worked',
      reason: 'it has no worked hours (Worked ≤ 0)',
    };
  const high: string[] = [];
  if (m.zeroPlannedShare > o.zeroPlannedHigh)
    high.push(
      `${pct(m.zeroPlannedShare)} of its worked hours were booked at zero Planned (> ${pct(o.zeroPlannedHigh)})`,
    );
  if (m.spikeShare > o.spikeHigh)
    high.push(
      `${pct(m.spikeShare)} of its Planned hours are in ${spikeText} (> ${pct(o.spikeHigh)})`,
    );
  if (m.oneSidedBlanks > 0) high.push(`${m.oneSidedBlanks} one-sided blank slot(s)`);
  if (m.internalGaps > 0) high.push(`${m.internalGaps} internal gap slot(s)`);
  if (m.nonNumeric > 0) high.push(`${m.nonNumeric} non-numeric slot entr(ies)`);
  if (high.length > 0)
    return { rating: 'High review', rule: 'high-review', reason: high.join('; ') };
  const fails: string[] = [];
  if (m.negativePairs > 0) fails.push(`${m.negativePairs} negative pair(s)`);
  if (m.zeroPlannedShare > o.zeroPlannedGood)
    fails.push(
      `${pct(m.zeroPlannedShare)} worked at zero Planned (Good needs ≤ ${pct(o.zeroPlannedGood)})`,
    );
  if (m.spikeShare > o.spikeGood)
    fails.push(
      `${pct(m.spikeShare)} of Planned in ${spikeText} (Good needs ≤ ${pct(o.spikeGood)})`,
    );
  if (fails.length === 0)
    return { rating: 'Good', rule: 'good', reason: 'all Good conditions hold' };
  return { rating: 'Review', rule: 'review', reason: fails.join('; ') };
}

/** One rated workstream. */
export interface RatedWorkstream {
  ws: Workstream;
  metrics: PvaMetrics;
  outcome: RatingOutcome;
}

/** Roll-up of a group of workstreams (sheet, hull, overall). */
export interface PvaRollup {
  key: string;
  workstreams: number;
  metrics: PvaMetrics;
  /** Workstreams whose rating is not No evidence. */
  activeTeams: number;
}

/** The rebuilt Review of one dataset. */
export interface PvaReview {
  model: PvaModel;
  options: RatingOptions;
  workstreams: RatedWorkstream[];
  sheets: PvaRollup[];
  hulls: PvaRollup[];
  overall: PvaRollup;
  register: NegativePair[];
}

/** Slot mode from thresholds (`workbook` unless `report-index`). */
export function slotModeOf(t: ThresholdMap): SlotMode {
  return textT(t, 'slotMode', 'workbook') === 'report-index' ? 'report-index' : 'workbook';
}

/** Rating options from a threshold map (missing keys fall back to the workbook defaults). */
export function ratingOptionsOf(t: ThresholdMap): RatingOptions {
  const weeks = weekListT(t, 'spikeWeeks');
  return {
    notComparableTeams: listT(t, 'notComparableTeams', [
      ...DEFAULT_RATING_OPTIONS.notComparableTeams,
    ]),
    minActivePairs: numT(t, 'minActivePairs', DEFAULT_RATING_OPTIONS.minActivePairs),
    zeroPlannedHigh: numT(t, 'zeroPlannedHigh', DEFAULT_RATING_OPTIONS.zeroPlannedHigh),
    spikeHigh: numT(t, 'spikeHigh', DEFAULT_RATING_OPTIONS.spikeHigh),
    zeroPlannedGood: numT(t, 'zeroPlannedGood', DEFAULT_RATING_OPTIONS.zeroPlannedGood),
    spikeGood: numT(t, 'spikeGood', DEFAULT_RATING_OPTIONS.spikeGood),
    spikeWeeks:
      weeks.length > 0 || 'spikeWeeks' in t ? weeks : [...DEFAULT_RATING_OPTIONS.spikeWeeks],
  };
}

/** Slot models of every PvA dataset in the context (memoised per slot mode). */
export function pvaModels(ctx: CheckContext, mode: SlotMode): PvaModel[] {
  const key = `pva-models:${mode}`;
  const hit = ctx.cache.get(key) as PvaModel[] | undefined;
  if (hit) return hit;
  const models = pvaBundles(ctx).map((b) => buildPvaModel(b, mode));
  ctx.cache.set(key, models);
  return models;
}

function rollup(key: string, items: readonly RatedWorkstream[], o: RatingOptions): PvaRollup {
  return {
    key,
    workstreams: items.length,
    metrics: metricsOf(
      items.flatMap((w) => w.ws.rows),
      { spikeSlots: o.spikeWeeks },
    ),
    activeTeams: items.filter((w) => w.outcome.rating !== 'No evidence').length,
  };
}

/** Builds the Review of one model with the given options. */
export function buildReview(model: PvaModel, o: RatingOptions): PvaReview {
  const rated: RatedWorkstream[] = model.workstreams.map((ws) => {
    const metrics = metricsOf(ws.rows, { spikeSlots: o.spikeWeeks });
    return { ws, metrics, outcome: rateWorkstream(ws.code, metrics, o) };
  });
  const sheetKeys = [...new Set(rated.map((r) => r.ws.sheet))];
  const hullKeys = [...new Set(rated.flatMap((r) => r.ws.rows.map((x) => x.hull)))].sort();
  const hulls: PvaRollup[] = hullKeys.map((h) => {
    const rows = rated.flatMap((r) => r.ws.rows.filter((x) => x.hull === h));
    return {
      key: h,
      workstreams: rated.length,
      metrics: metricsOf(rows, { spikeSlots: o.spikeWeeks }),
      activeTeams: 0,
    };
  });
  return {
    model,
    options: o,
    workstreams: rated,
    sheets: sheetKeys.map((s) =>
      rollup(
        s,
        rated.filter((r) => r.ws.sheet === s),
        o,
      ),
    ),
    hulls,
    overall: rollup('all', rated, o),
    register: rated.flatMap((r) => negativePairs(r.ws)),
  };
}

/** Reviews of every PvA dataset for a threshold map (memoised by mode and rating options). */
export function pvaReviews(ctx: CheckContext, t: ThresholdMap): PvaReview[] {
  const mode = slotModeOf(t);
  const o = ratingOptionsOf(t);
  const key = `pva-review:${mode}:${JSON.stringify(o)}`;
  const hit = ctx.cache.get(key) as PvaReview[] | undefined;
  if (hit) return hit;
  const reviews = pvaModels(ctx, mode).map((m) => buildReview(m, o));
  ctx.cache.set(key, reviews);
  return reviews;
}

/** Key of a workstream in the ratings map: `sheet:code` (e.g. `610:612`). */
export function workstreamKey(ws: Pick<Workstream, 'sheet' | 'code'>): string {
  return `${ws.sheet}:${ws.code}`;
}
