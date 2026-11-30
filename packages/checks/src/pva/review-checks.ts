/**
 * PvA checks computed on the Review slot model: PVA-03, 04, 06, 07, 08, 09, 10, 11, 12, 13.
 *
 * @packageDocumentation
 */
import type { Finding, SourceRef } from '@chartmaker/contracts';
import { defineCheck, SHARED, sev, th } from '../define';
import type { CheckImplementation } from '../types';
import { ids, pvaBundles } from '../util/bundles';
import { fmtHours, fmtPct, fmtRatio, weekListText } from '../util/format';
import { makeFinding, makeResult, numT, textT, weekListT } from '../util/result';
import { hullFilter, noPva, noWorkstreams, sheetFilter, wsFilter, wsLabel } from './common';
import { auditRow, PVA_SLOTS, type ScodeRow, windowSums } from './model';
import { pvaModels, pvaReviews, slotModeOf, workstreamKey } from './review';

const SLOT_NOTE = 'Slot = column position (workbook mode) or report index (report-index mode).';

/** PVA-03 Worked hours at zero Planned. */
export const PVA03 = defineCheck(
  {
    id: 'PVA-03',
    name: 'Worked hours at zero Planned',
    datasets: ['pva-workbook'],
    description: 'Share of worked hours booked in weeks where Planned is a numeric zero.',
    logic:
      'share = Σ Actual in slots where Planned is numeric 0 (not blank) and Actual > 0, ÷ total Worked (incl. ' +
      'negatives); 0 when Worked ≤ 0. Per workstream, sheet (pooled) and S-code.',
    thresholds: [
      th('review', 'Review above', 0.05, 'fraction', { min: 0, max: 1 }),
      th('high', 'High above', 0.2, 'fraction', { min: 0, max: 1 }),
      SHARED.slotMode(),
    ],
    severityRules: [sev('high', 'share > {high}'), sev('review', 'share > {review}')],
    entity: 'workstream',
    showMeChartPresetId: 'pva.zeroPlanned',
  },
  (ctx, def) => {
    const t = ctx.thresholds;
    const reviews = pvaReviews(ctx, t);
    if (reviews.length === 0) return noPva(def, ctx);
    const high = numT(t, 'high', 0.2);
    const review = numT(t, 'review', 0.05);
    const findings: Finding[] = [];
    let nReview = 0;
    let nHigh = 0;
    const grade = (share: number): 'high' | 'review' | null =>
      share > high ? 'high' : share > review ? 'review' : null;
    for (const r of reviews) {
      for (const w of r.workstreams) {
        const g = grade(w.metrics.zeroPlannedShare);
        if (!g) continue;
        if (g === 'high') nHigh++;
        nReview++;
        findings.push(
          makeFinding(def, t, {
            key: workstreamKey(w.ws),
            label: wsLabel(w.ws),
            datasetId: r.model.datasetId,
            severity: g,
            message:
              `${wsLabel(w.ws)}: ${fmtPct(w.metrics.zeroPlannedShare, 2)} of its worked hours ` +
              `(${fmtHours(w.metrics.zeroPlannedWorked)} of ${fmtHours(w.metrics.worked)} h) were booked in slots with ` +
              `Planned = 0 (PVA-03: ${g === 'high' ? `High > ${fmtPct(high, 0)}` : `Review > ${fmtPct(review, 0)}`}).`,
            values: {
              share: w.metrics.zeroPlannedShare,
              zeroPlannedWorked: w.metrics.zeroPlannedWorked,
              worked: w.metrics.worked,
            },
            hours: w.metrics.zeroPlannedWorked,
            filter: wsFilter(w.ws),
          }),
        );
      }
      for (const s of r.sheets) {
        const g = grade(s.metrics.zeroPlannedShare);
        if (!g) continue;
        findings.push(
          makeFinding(def, t, {
            key: `sheet:${s.key}`,
            kind: 'sheet',
            label: `Sheet ${s.key}`,
            datasetId: r.model.datasetId,
            severity: g,
            message:
              `Sheet ${s.key}: ${fmtPct(s.metrics.zeroPlannedShare, 2)} of worked hours were booked at zero Planned ` +
              `(pooled over ${s.workstreams} workstreams; threshold ${fmtPct(g === 'high' ? high : review, 0)}).`,
            values: {
              share: s.metrics.zeroPlannedShare,
              zeroPlannedWorked: s.metrics.zeroPlannedWorked,
            },
            hours: s.metrics.zeroPlannedWorked,
            filter: sheetFilter(s.key),
          }),
        );
      }
      for (const h of r.hulls) {
        const g = grade(h.metrics.zeroPlannedShare);
        if (!g) continue;
        findings.push(
          makeFinding(def, t, {
            key: `hull:${h.key}`,
            kind: 'hull',
            label: h.key,
            datasetId: r.model.datasetId,
            severity: g,
            message:
              `${h.key}: ${fmtPct(h.metrics.zeroPlannedShare, 2)} of worked hours were booked at zero Planned ` +
              `(threshold ${fmtPct(g === 'high' ? high : review, 0)}).`,
            values: {
              share: h.metrics.zeroPlannedShare,
              zeroPlannedWorked: h.metrics.zeroPlannedWorked,
            },
            hours: h.metrics.zeroPlannedWorked,
            filter: hullFilter(h.key),
          }),
        );
      }
    }
    const overall = reviews[0]!.overall.metrics;
    return makeResult(def, t, findings, {
      datasetIds: ids(pvaBundles(ctx)),
      counts: { workstreamsAboveReview: nReview, workstreamsAboveHigh: nHigh },
      value: overall.zeroPlannedShare,
    });
  },
);

/** PVA-04 Spike concentration. */
export const PVA04 = defineCheck(
  {
    id: 'PVA-04',
    name: 'Spike concentration',
    datasets: ['pva-workbook'],
    description:
      'Share of Planned hours posted in the configured spike weeks, plus automatic spike detection.',
    logic:
      '(a) spike share = Σ Planned in the spike weeks ÷ Σ Planned (0 when Planned ≤ 0); (b) a week of the scope ' +
      "total is a spike when > {medianMultiple} × the median nonzero week or > {weekShare} of the scope's Planned. " +
      SLOT_NOTE,
    thresholds: [
      SHARED.spikeWeeks(),
      th('high', 'High above', 0.5, 'fraction', { min: 0, max: 1 }),
      th('good', 'Good requires at most', 0.25, 'fraction', { min: 0, max: 1 }),
      th('medianMultiple', 'Spike: multiple of median week', 5, 'multiple', { min: 1, max: 100 }),
      th('weekShare', 'Spike: share of total', 0.2, 'fraction', { min: 0, max: 1 }),
      SHARED.slotMode(),
    ],
    severityRules: [
      sev('high', 'spike share > {high}'),
      sev('review', 'spike share > {good}'),
      sev('info', 'auto-detected spike week'),
    ],
    entity: 'workstream',
    showMeChartPresetId: 'pva.spikeWeeks',
  },
  (ctx, def) => {
    const t = ctx.thresholds;
    const reviews = pvaReviews(ctx, t);
    if (reviews.length === 0) return noPva(def, ctx);
    const high = numT(t, 'high', 0.5);
    const good = numT(t, 'good', 0.25);
    const mult = numT(t, 'medianMultiple', 5);
    const share = numT(t, 'weekShare', 0.2);
    const weeks = weekListT(t, 'spikeWeeks');
    const wText = weekListText(weeks);
    const findings: Finding[] = [];
    let nHigh = 0;
    let nGood = 0;
    const autoSpikes: number[] = [];
    for (const r of reviews) {
      for (const w of r.workstreams) {
        const s = w.metrics.spikeShare;
        if (s > good) nGood++;
        if (s > high) nHigh++;
        if (s <= good) continue;
        const g = s > high ? 'high' : 'review';
        findings.push(
          makeFinding(def, t, {
            key: workstreamKey(w.ws),
            label: wsLabel(w.ws),
            datasetId: r.model.datasetId,
            severity: g,
            message:
              `${wsLabel(w.ws)}: ${fmtPct(s, 2)} of its Planned hours (${fmtHours(w.metrics.spikePlanned)} of ` +
              `${fmtHours(w.metrics.planned)} h) were posted in ${wText} (PVA-04: ${g === 'high' ? `High > ${fmtPct(high, 0)}` : `Good requires ≤ ${fmtPct(good, 0)}`}).`,
            values: {
              spikeShare: s,
              spikePlanned: w.metrics.spikePlanned,
              planned: w.metrics.planned,
            },
            hours: w.metrics.spikePlanned,
            filter: wsFilter(w.ws),
          }),
        );
      }
      // (b) automatic detection on the weekly Planned totals of the scope.
      const totals = new Array<number>(PVA_SLOTS).fill(0);
      for (const w of r.workstreams)
        for (const row of w.ws.rows)
          for (let i = 0; i < PVA_SLOTS; i++) totals[i]! += row.cells[i]?.planned ?? 0;
      const total = totals.reduce((a, b) => a + b, 0);
      const nonzero = totals.filter((v) => v !== 0).sort((a, b) => a - b);
      const mid = nonzero.length >> 1;
      const med =
        nonzero.length === 0
          ? 0
          : nonzero.length % 2
            ? nonzero[mid]!
            : (nonzero[mid - 1]! + nonzero[mid]!) / 2;
      totals.forEach((v, i) => {
        const byMedian = med > 0 && v > mult * med;
        const byShare = total > 0 && v / total > share;
        if (!byMedian && !byShare) return;
        autoSpikes.push(i + 1);
        findings.push(
          makeFinding(def, t, {
            key: `week:${i + 1}`,
            kind: 'week',
            label: `W${i + 1}`,
            datasetId: r.model.datasetId,
            severity: 'info',
            message:
              `W${i + 1} holds ${fmtHours(v)} Planned hours = ${fmtPct(total > 0 ? v / total : 0, 1)} of the scope total` +
              ` and ${fmtRatio(med > 0 ? v / med : 0)}× the median nonzero week (spike when > ${mult}× median or > ` +
              `${fmtPct(share, 0)} of the total).`,
            values: {
              week: i + 1,
              planned: v,
              shareOfTotal: total > 0 ? v / total : 0,
              multipleOfMedian: med > 0 ? v / med : 0,
            },
            hours: v,
            filter: [],
          }),
        );
      });
    }
    const o = reviews[0]!.overall.metrics;
    return makeResult(def, t, findings, {
      datasetIds: ids(pvaBundles(ctx)),
      counts: {
        workstreamsAboveHigh: nHigh,
        workstreamsAboveGood: nGood,
        autoSpikeWeeks: autoSpikes.length,
      },
      value: o.spikeShare,
      summary: `${wText} account for ${fmtPct(o.spikeShare, 1)} of Planned hours (${fmtHours(o.spikePlanned)} of ${fmtHours(o.planned)} h).`,
    });
  },
);

/** PVA-06 Negative pairs register. */
export const PVA06 = defineCheck(
  {
    id: 'PVA-06',
    name: 'Negative pairs register',
    datasets: ['pva-workbook'],
    description:
      'Every slot with a negative Planned or Actual, classified as reversal or adjustment.',
    logic:
      'Every slot with Planned < 0 or Actual < 0; two-sided reversal when both are negative, one-sided adjustment ' +
      'when one is. "Validate reversal / correction; not automatically an error." ' +
      SLOT_NOTE,
    thresholds: [SHARED.slotMode()],
    severityRules: [sev('review', 'each negative pair')],
    entity: 'pair',
    showMeChartPresetId: 'pva.pairs.register',
  },
  (ctx, def) => {
    const t = ctx.thresholds;
    const reviews = pvaReviews(ctx, t);
    if (reviews.length === 0) return noPva(def, ctx);
    const findings: Finding[] = [];
    const counts: Record<string, number> = {
      twoSided: 0,
      oneSided: 0,
      plannedOnly: 0,
      actualOnly: 0,
    };
    for (const r of reviews)
      for (const p of r.register) {
        if (p.side === 'both') counts.twoSided!++;
        else {
          counts.oneSided!++;
          if (p.side === 'planned') counts.plannedOnly!++;
          else counts.actualOnly!++;
        }
        counts[`sheet:${p.sheet}`] = (counts[`sheet:${p.sheet}`] ?? 0) + 1;
        const fmt = (v: number | null): string => (v === null ? 'blank' : fmtHours(v));
        findings.push(
          makeFinding(def, t, {
            key: p.cells,
            label: `${p.cells} (${p.code} ${p.hull} slot ${p.slot})`,
            datasetId: r.model.datasetId,
            severity: 'review',
            message:
              `${p.cells}: ${p.code} ${p.hull} slot ${p.slot} has Planned ${fmt(p.planned)} and Actual ${fmt(p.actual)} – ` +
              `${p.classification}. Validate reversal / correction; not automatically an error.`,
            values: {
              sheet: p.sheet,
              workstream: p.workstream,
              code: p.code,
              hull: p.hull,
              slot: p.slot,
              planned: p.planned,
              actual: p.actual,
              cells: p.cells,
              classification: p.classification,
            },
            hours: Math.abs(Math.min(p.planned ?? 0, 0)) + Math.abs(Math.min(p.actual ?? 0, 0)),
            ...(p.ref ? { sourceRefs: [p.ref] } : {}),
            filter: [...wsFilter({ sheet: p.sheet, code: p.code }), ...hullFilter(p.hull)],
          }),
        );
      }
    return makeResult(def, t, findings, {
      datasetIds: ids(pvaBundles(ctx)),
      counts,
      value: findings.length,
    });
  },
);

type AuditKind = 'oneSidedBlanks' | 'internalGaps' | 'nonNumeric';

function auditCheck(
  id: 'PVA-07' | 'PVA-08',
  name: string,
  kind: AuditKind,
  logic: string,
  preset: string,
): CheckImplementation {
  return defineCheck(
    {
      id,
      name,
      datasets: ['pva-workbook'],
      description: logic,
      logic: `${logic} ${SLOT_NOTE}`,
      thresholds: [SHARED.slotMode()],
      severityRules: [sev('high', 'any slot')],
      entity: 'workstream',
      showMeChartPresetId: preset,
    },
    (ctx, def) => {
      const t = ctx.thresholds;
      const models = pvaModels(ctx, slotModeOf(t));
      if (models.length === 0) return noPva(def, ctx);
      const findings: Finding[] = [];
      let slots = 0;
      let audited = 0;
      let nonblank = 0;
      for (const m of models)
        for (const ws of m.workstreams) {
          const hits: { row: ScodeRow; slots: number[] }[] = [];
          for (const row of ws.rows) {
            audited += PVA_SLOTS;
            for (const c of row.cells) if (c && (c.plannedPresent || c.actualPresent)) nonblank++;
            const a = auditRow(row);
            if (a[kind].length > 0) hits.push({ row, slots: a[kind] });
          }
          const n = hits.reduce((s, h) => s + h.slots.length, 0);
          if (n === 0) continue;
          slots += n;
          const refs: SourceRef[] = [];
          for (const h of hits)
            for (const s of h.slots) {
              const c = h.row.cells[s - 1];
              if (c?.ref) refs.push(c.ref);
            }
          findings.push(
            makeFinding(def, t, {
              key: workstreamKey(ws),
              label: wsLabel(ws),
              datasetId: m.datasetId,
              severity: 'high',
              message:
                `${wsLabel(ws)} (sheet ${ws.sheet}): ${n} ${name.toLowerCase()} slot(s) – ` +
                hits.map((h) => `${h.row.hull} slot ${h.slots.join(', ')}`).join('; ') +
                ` (${m.mode} slot mode).`,
              values: { slots: n, mode: m.mode },
              sourceRefs: refs,
              filter: wsFilter(ws),
            }),
          );
        }
      return makeResult(def, t, findings, {
        datasetIds: models.map((m) => m.datasetId),
        counts: { slots, pairSlots: audited, nonblankSlots: nonblank },
        value: slots,
      });
    },
  );
}

/** PVA-07 One-sided blanks. */
export const PVA07 = auditCheck(
  'PVA-07',
  'One-sided blanks',
  'oneSidedBlanks',
  'Slot where exactly one of Planned/Actual is blank, between the first and last slot where either is ' +
    'non-blank (leading/trailing both-blank slots excluded). Fixed-price sheet 700 is excluded (PVA-17).',
  'pva.pairs.register',
);

/** PVA-08 Internal gaps. */
export const PVA08 = auditCheck(
  'PVA-08',
  'Internal gaps',
  'internalGaps',
  'Slot where both Planned and Actual are blank between the first and last non-blank slot of the S-code row.',
  'pva.coverage.heatmap',
);

/** PVA-09 Non-numeric entries. */
export const PVA09 = defineCheck(
  {
    id: 'PVA-09',
    name: 'Non-numeric entries',
    datasets: ['pva-workbook'],
    description:
      'Errors or text inside S-code Planned/Actual slots; #N/A in total rows counted separately.',
    logic:
      'Non-blank, non-number values (#N/A, #VALUE!, other errors, text) inside S-code Planned/Actual slots → High. ' +
      'Separately counts #N/A in total rows, used to suppress future periods (not a defect) → Info per sheet.',
    thresholds: [SHARED.slotMode()],
    severityRules: [
      sev('high', 'non-numeric slot entry'),
      sev('info', '#N/A suppression count in totals'),
    ],
    entity: 'workstream',
    showMeChartPresetId: 'quality.register',
  },
  (ctx, def) => {
    const t = ctx.thresholds;
    const bundles = pvaBundles(ctx);
    if (bundles.length === 0) return noPva(def, ctx);
    const findings: Finding[] = [];
    let slotEntries = 0;
    let naTotal = 0;
    for (const b of bundles) {
      for (const r of b.tables.fact_weekly ?? []) {
        if (r.source !== 'pva-team-sheet') continue;
        const bad: string[] = [];
        if (!r.isBlankPlanned && r.planned === null)
          bad.push(`Planned ${r.rawPlannedText ?? r.rawPlanned}`);
        if (!r.isBlankActual && r.actual === null)
          bad.push(`Actual ${r.rawActualText ?? r.rawActual}`);
        if (bad.length === 0) continue;
        slotEntries += bad.length;
        findings.push(
          makeFinding(def, t, {
            key: `${r.sourceRef.sheet}!${r.sourceRef.range ?? r.sourceRef.cell ?? ''}`,
            kind: 'cell',
            label: `${r.team} ${r.hull} ${r.weekLabel}`,
            datasetId: b.meta.id,
            severity: 'high',
            message: `${r.sourceRef.sheet}!${r.sourceRef.range ?? ''}: ${bad.join(', ')} is not a number (${r.team} ${r.hull} ${r.weekLabel}).`,
            values: {
              team: r.team,
              hull: r.hull,
              reportIndex: r.reportIndex,
              entries: bad.join('; '),
            },
            sourceRefs: [r.sourceRef],
            filter: wsFilter({ sheet: r.teamSheet ?? r.team, code: r.team }),
          }),
        );
      }
      const bySheet = new Map<string, number>();
      for (const blk of b.structure.pva?.blocks ?? [])
        for (const row of blk.reportedRows)
          for (const k of Object.values(row.kindsByReport))
            if (k === 'na') bySheet.set(blk.sheet, (bySheet.get(blk.sheet) ?? 0) + 1);
      for (const [sheet, n] of bySheet) {
        naTotal += n;
        findings.push(
          makeFinding(def, t, {
            key: `sheet:${sheet}:na`,
            kind: 'sheet',
            label: `Sheet ${sheet}`,
            datasetId: b.meta.id,
            severity: 'info',
            message: `Sheet ${sheet}: ${fmtHours(n)} #N/A cells in total rows suppress future periods (expected, not a defect).`,
            values: { naCells: n },
            filter: sheetFilter(sheet),
          }),
        );
      }
    }
    return makeResult(def, t, findings, {
      datasetIds: ids(bundles),
      counts: { slotEntries, naInTotals: naTotal },
      value: slotEntries,
    });
  },
);

/** PVA-10 Active pairs. */
export const PVA10 = defineCheck(
  {
    id: 'PVA-10',
    name: 'Active pairs',
    datasets: ['pva-workbook'],
    description: 'Count of nonzero Planned/Actual pairs per workstream.',
    logic: 'Active (nonzero) pair = slot with Planned ≠ 0 or Actual ≠ 0 (numeric). ' + SLOT_NOTE,
    thresholds: [SHARED.minActivePairs(), SHARED.slotMode()],
    severityRules: [sev('review', '0 < active < {minActivePairs}')],
    entity: 'workstream',
    showMeChartPresetId: 'pva.pairs.register',
  },
  (ctx, def) => {
    const t = ctx.thresholds;
    const reviews = pvaReviews(ctx, t);
    if (reviews.length === 0) return noPva(def, ctx);
    const min = numT(t, 'minActivePairs', 10);
    const findings: Finding[] = [];
    let total = 0;
    for (const r of reviews)
      for (const w of r.workstreams) {
        const a = w.metrics.activePairs;
        total += a;
        if (a <= 0 || a >= min) continue;
        findings.push(
          makeFinding(def, t, {
            key: workstreamKey(w.ws),
            label: wsLabel(w.ws),
            datasetId: r.model.datasetId,
            severity: 'review',
            message: `${wsLabel(w.ws)} has only ${a} active (nonzero) pair(s); at least ${min} are needed to judge it (PVA-10).`,
            values: { activePairs: a },
            filter: wsFilter(w.ws),
          }),
        );
      }
    return makeResult(def, t, findings, {
      datasetIds: ids(pvaBundles(ctx)),
      counts: { activePairs: total },
      value: total,
    });
  },
);

/** PVA-11 Data-confidence rating. */
export const PVA11 = defineCheck(
  {
    id: 'PVA-11',
    name: 'Data-confidence rating',
    datasets: ['pva-workbook'],
    description:
      "Rates each workstream's data for productivity comparison, in the workbook's order (first match wins).",
    logic:
      '1 No evidence – every slot blank or no nonzero value; 2 Not comparable – code in {notComparableTeams}; ' +
      '3 Insufficient – active pairs < {minActivePairs} or Worked ≤ 0; 4 High review – zero-Planned worked share > ' +
      '{zeroPlannedHigh} or spike share > {spikeHigh} or any one-sided blank, internal gap or non-numeric slot; ' +
      '5 Good – negative pairs = 0 and zero-Planned share ≤ {zeroPlannedGood} and spike share ≤ {spikeGood}; ' +
      '6 Review – everything else. ' +
      SLOT_NOTE,
    thresholds: [
      SHARED.notComparableTeams(),
      SHARED.minActivePairs(),
      th('zeroPlannedHigh', 'High review: zero-Planned share above', 0.2, 'fraction', {
        min: 0,
        max: 1,
      }),
      th('spikeHigh', 'High review: spike share above', 0.5, 'fraction', { min: 0, max: 1 }),
      th('zeroPlannedGood', 'Good: zero-Planned share at most', 0.05, 'fraction', {
        min: 0,
        max: 1,
      }),
      th('spikeGood', 'Good: spike share at most', 0.25, 'fraction', { min: 0, max: 1 }),
      SHARED.spikeWeeks(),
      SHARED.slotMode(),
    ],
    severityRules: [
      sev('high', 'rating = High review'),
      sev('review', 'rating = Review or Insufficient'),
      sev('info', 'rating = No evidence or Not comparable'),
    ],
    entity: 'workstream',
    showMeChartPresetId: 'pva.ratio.byWorkstream',
  },
  (ctx, def) => {
    const t = ctx.thresholds;
    const reviews = pvaReviews(ctx, t);
    if (reviews.length === 0) return noPva(def, ctx);
    const findings: Finding[] = [];
    const counts: Record<string, number> = {
      Good: 0,
      Review: 0,
      'High review': 0,
      Insufficient: 0,
      'No evidence': 0,
      'Not comparable': 0,
    };
    let rated = 0;
    for (const r of reviews)
      for (const w of r.workstreams) {
        rated++;
        const { rating, reason, rule } = w.outcome;
        counts[rating] = (counts[rating] ?? 0) + 1;
        if (rating === 'Good') continue;
        const severity =
          rating === 'High review'
            ? 'high'
            : rating === 'Review' || rating === 'Insufficient'
              ? 'review'
              : 'info';
        findings.push(
          makeFinding(def, t, {
            key: workstreamKey(w.ws),
            label: wsLabel(w.ws),
            datasetId: r.model.datasetId,
            severity,
            message: `${wsLabel(w.ws)} (sheet ${w.ws.sheet}) is rated ${rating} because ${reason}.`,
            values: {
              rating,
              rule,
              planned: w.metrics.planned,
              worked: w.metrics.worked,
              zeroPlannedShare: w.metrics.zeroPlannedShare,
              spikeShare: w.metrics.spikeShare,
              negativePairs: w.metrics.negativePairs,
              activePairs: w.metrics.activePairs,
            },
            hours: w.metrics.worked,
            filter: wsFilter(w.ws),
          }),
        );
      }
    if (rated === 0) return noWorkstreams(def, ctx, ids(pvaBundles(ctx)));
    return makeResult(def, t, findings, {
      datasetIds: ids(pvaBundles(ctx)),
      counts: { ...counts, workstreams: rated },
    });
  },
);

/** PVA-12 Recent window vs YTD. */
export const PVA12 = defineCheck(
  {
    id: 'PVA-12',
    name: 'Recent window vs YTD',
    datasets: ['pva-workbook'],
    description:
      'Flags workstreams whose YTD ratio looks fine while the recent window falls short.',
    logic:
      'recent ratio = Σ Planned ÷ Σ Worked over the recent window; flag when YTD ratio ≥ {ytdMin} and recent < ' +
      '{recentLow} ("batch postings may mask recent shortfalls"). Window: fixed-slots = column positions ' +
      '{recentFrom}…{recentTo} (workbook AQ:AT); report-index = reports {recentFrom}…{recentTo}; last-n-reported = ' +
      'the last {recentN} report weeks with data.',
    thresholds: [
      th('recentMode', 'Recent window mode', 'fixed-slots', 'text', {
        options: ['fixed-slots', 'report-index', 'last-n-reported'],
      }),
      th('recentFrom', 'Recent window from', 40, 'weeks', { min: 1, max: 52 }),
      th('recentTo', 'Recent window to', 43, 'weeks', { min: 1, max: 52 }),
      th('recentN', 'Last N reported weeks', 4, 'weeks', { min: 1, max: 52 }),
      th('recentLow', 'Recent ratio below', 0.9, 'ratio', { min: 0, max: 5 }),
      th('ytdMin', 'YTD ratio at least', 1, 'ratio', { min: 0, max: 5 }),
      SHARED.slotMode(),
    ],
    severityRules: [sev('review', 'YTD ≥ {ytdMin} and recent < {recentLow}')],
    entity: 'workstream',
    showMeChartPresetId: 'pva.trend.rolling',
  },
  (ctx, def) => {
    const t = ctx.thresholds;
    const reviews = pvaReviews(ctx, t);
    if (reviews.length === 0) return noPva(def, ctx);
    const r0 = recentWindowOf(
      t,
      reviews.flatMap((r) => r.workstreams.flatMap((w) => w.ws.rows)),
    );
    const low = numT(t, 'recentLow', 0.9);
    const ytdMin = numT(t, 'ytdMin', 1);
    const findings: Finding[] = [];
    let ws = 0;
    let sheets = 0;
    const check = (
      key: string,
      label: string,
      kind: 'workstream' | 'sheet',
      rows: readonly ScodeRow[],
      ytd: number | null,
      datasetId: string,
      filter: ReturnType<typeof wsFilter>,
    ): void => {
      const rec = windowSums(rows, r0.inWindow);
      const recent = rec.worked === 0 ? null : rec.planned / rec.worked;
      if (ytd === null || recent === null || !(ytd >= ytdMin && recent < low)) return;
      if (kind === 'sheet') sheets++;
      else ws++;
      findings.push(
        makeFinding(def, t, {
          key,
          kind,
          label,
          datasetId,
          severity: 'review',
          message:
            `${label}: YTD Planned/Worked is ${fmtRatio(ytd)} but only ${fmtRatio(recent)} in ${r0.label} ` +
            `(${fmtHours(rec.planned)} / ${fmtHours(rec.worked)} h); batch postings may mask recent shortfalls ` +
            `(PVA-12: YTD ≥ ${ytdMin}, recent < ${low}).`,
          values: {
            ytdRatio: ytd,
            recentRatio: recent,
            recentPlanned: rec.planned,
            recentWorked: rec.worked,
            window: r0.label,
          },
          hours: Math.max(0, rec.worked - rec.planned),
          filter,
        }),
      );
    };
    for (const r of reviews) {
      for (const w of r.workstreams)
        check(
          workstreamKey(w.ws),
          wsLabel(w.ws),
          'workstream',
          w.ws.rows,
          w.metrics.ratio,
          r.model.datasetId,
          wsFilter(w.ws),
        );
      for (const s of r.sheets)
        check(
          `sheet:${s.key}`,
          `Sheet ${s.key}`,
          'sheet',
          r.workstreams.filter((w) => w.ws.sheet === s.key).flatMap((w) => w.ws.rows),
          s.metrics.ratio,
          r.model.datasetId,
          sheetFilter(s.key),
        );
    }
    const all = windowSums(
      reviews.flatMap((r) => r.workstreams.flatMap((w) => w.ws.rows)),
      r0.inWindow,
    );
    const overall = all.worked === 0 ? null : all.planned / all.worked;
    return makeResult(def, t, findings, {
      datasetIds: ids(pvaBundles(ctx)),
      counts: { workstreams: ws, sheets, recentPlanned: all.planned, recentWorked: all.worked },
      value: overall,
      summary: `Recent ratio (${r0.label}) ${overall === null ? 'n/a' : fmtRatio(overall)} = ${fmtHours(all.planned)} / ${fmtHours(all.worked)} h.`,
    });
  },
);

/** The recent window of PVA-12 for a threshold map: label and slot predicate. */
export function recentWindowOf(
  t: Readonly<Record<string, unknown>>,
  rows: readonly ScodeRow[],
): {
  label: string;
  inWindow: (slot: number, cell: NonNullable<ScodeRow['cells'][number]>) => boolean;
} {
  const tm = t as Parameters<typeof numT>[0];
  const mode = textT(tm, 'recentMode', 'fixed-slots');
  const from = numT(tm, 'recentFrom', 40);
  const to = numT(tm, 'recentTo', 43);
  if (mode === 'last-n-reported') {
    const n = Math.max(1, Math.round(numT(tm, 'recentN', 4)));
    const reported = new Set<number>();
    for (const row of rows)
      for (const c of row.cells)
        if (c && (c.plannedPresent || c.actualPresent)) reported.add(c.reportIndex);
    const last = [...reported].sort((a, b) => a - b).slice(-n);
    const set = new Set(last);
    const label =
      last.length > 0 ? `W${last[0]}–${last[last.length - 1]}` : 'the last reported weeks';
    return { label, inWindow: (_s, c) => set.has(c.reportIndex) };
  }
  const label = `W${from}–${to}`;
  if (mode === 'report-index')
    return { label, inWindow: (_s, c) => c.reportIndex >= from && c.reportIndex <= to };
  return {
    label,
    inWindow: (_s, c) => c.position !== undefined && c.position >= from && c.position <= to,
  };
}

/** PVA-13 Streak of weeks with Actual > Planned. */
export const PVA13 = defineCheck(
  {
    id: 'PVA-13',
    name: 'Streak of weeks with Actual > Planned',
    datasets: ['pva-workbook'],
    description:
      'Rebuilds the broken "Weeks actual > planned" dashboard KPI (BH9/BJ9) per team sheet.',
    logic:
      'ALL TABLES totals recomputed from the S-code rows by column (#N/A when no S-code value in the column); weeks ' +
      'where Actual is numeric and Actual > Planned (#N/A Planned → 0): count, longest and current streak.',
    thresholds: [th('minStreak', 'Current streak at least', 6, 'weeks', { min: 1, max: 52 })],
    severityRules: [sev('review', 'current streak ≥ {minStreak}'), sev('info', 'otherwise')],
    entity: 'sheet',
    showMeChartPresetId: 'pva.streak',
  },
  (ctx, def) => {
    const t = ctx.thresholds;
    const models = pvaModels(ctx, 'workbook');
    if (models.length === 0) return noPva(def, ctx);
    const minStreak = numT(t, 'minStreak', 6);
    const findings: Finding[] = [];
    for (const m of models) {
      const sheets = [...new Set(m.workstreams.map((w) => w.sheet))];
      for (const sheet of sheets) {
        const s = sheetStreak(
          m.workstreams.filter((w) => w.sheet === sheet).flatMap((w) => w.rows),
        );
        if (s.weeks === 0) continue;
        const severity = s.current >= minStreak ? 'review' : 'info';
        findings.push(
          makeFinding(def, t, {
            key: `sheet:${sheet}`,
            label: `Sheet ${sheet}`,
            datasetId: m.datasetId,
            severity,
            message:
              `Sheet ${sheet}: Actual exceeded Planned in ${s.count} of ${s.weeks} weeks; longest streak ${s.longest}, ` +
              `current streak ${s.current} week(s) (${fmtHours(s.currentHours)} h over)` +
              (severity === 'review' ? ` – at least ${minStreak} weeks in a row.` : '.'),
            values: {
              count: s.count,
              weeks: s.weeks,
              longest: s.longest,
              current: s.current,
              currentHours: s.currentHours,
            },
            hours: s.currentHours,
            filter: sheetFilter(sheet),
          }),
        );
      }
    }
    return makeResult(def, t, findings, { datasetIds: models.map((m) => m.datasetId) });
  },
);

/** Streak statistics of the recomputed ALL TABLES rows of one sheet (by column position). */
export function sheetStreak(rows: readonly ScodeRow[]): {
  count: number;
  weeks: number;
  longest: number;
  current: number;
  currentHours: number;
} {
  let count = 0;
  let weeks = 0;
  let longest = 0;
  let run = 0;
  let runHours = 0;
  let lastNumeric = -1;
  const series: { over: boolean; diff: number }[] = [];
  for (let i = 0; i < PVA_SLOTS; i++) {
    let p: number | null = null;
    let a: number | null = null;
    for (const r of rows) {
      const c = r.cells[i];
      if (c?.planned !== null && c?.planned !== undefined) p = (p ?? 0) + c.planned;
      if (c?.actual !== null && c?.actual !== undefined) a = (a ?? 0) + c.actual;
    }
    if (a === null) {
      series.push({ over: false, diff: 0 });
      continue;
    }
    lastNumeric = i;
    weeks++;
    const over = a > (p ?? 0);
    if (over) count++;
    series.push({ over, diff: a - (p ?? 0) });
  }
  for (let i = 0; i <= lastNumeric; i++) {
    const s = series[i]!;
    if (s.over) {
      run++;
      runHours += s.diff;
      longest = Math.max(longest, run);
    } else {
      run = 0;
      runHours = 0;
    }
  }
  return { count, weeks, longest, current: run, currentHours: runHours };
}
