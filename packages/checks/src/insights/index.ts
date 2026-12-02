/**
 * The rule-based insight engine (no AI): deterministic sentence templates (docs/CHECKS.md §7) turning check
 * results and metrics into ranked findings – severity first, then impact hours.
 *
 * @packageDocumentation
 */
import type {
  CheckResult,
  CheckSeverity,
  Finding,
  Insight,
  InsightTemplate,
  ShowMe,
  ThresholdValue,
} from '@chartmaker/contracts';
import { SEVERITY_ORDER } from '@chartmaker/contracts';
import { capacityBasis, histEndOf } from '../history';
import { wsFilter, wsLabel } from '../pva/common';
import { pvaReviews, ratingOptionsOf } from '../pva/review';
import { recentWindowOf } from '../pva/review-checks';
import { windowSums } from '../pva/model';
import { rebalanceRunOf } from '../rebalance';
import type { CheckContext, ThresholdMap } from '../types';
import { histBundles, histRows, titleName } from '../util/bundles';
import { renderTemplate, weekListText, type TemplateValue } from '../util/format';
import { numT, valuesClause } from '../util/result';
import { BOTTLENECK_CAUSES, causeNextStep } from './bottlenecks';

/** The insight templates (CHECKS.md §7). */
export const INSIGHT_TEMPLATES: readonly InsightTemplate[] = [
  {
    ruleId: 'INS-SPIKE-MASK',
    sourceCheckIds: ['PVA-04', 'PVA-12'],
    when: 'spike share > {spikeHigh}, or spike share > {spikeGood} and recent ratio < 0.9 × YTD ratio',
    title: '{team} {name} – batch postings',
    template:
      '{team} {name}: {spikeShare:0%} of its Planned hours were posted in {spikeWeeks}, so its YTD ratio of {ytdRatio:0.00} overstates recent performance ({recentLabel} ratio {recentRatio:0.00}).',
    nextStep:
      'Ask the PSR owner whether the {spikeShare:0%} of {team}’s Planned hours posted in {spikeWeeks} are batch credits, and judge {team} on its {recentLabel} ratio ({recentRatio:0.00}), not the YTD {ytdRatio:0.00}.',
    severity: 'review',
  },
  {
    ruleId: 'INS-ZERO-PLANNED',
    sourceCheckIds: ['PVA-03'],
    when: 'zero-Planned worked share > {high}',
    title: '{team} {name} – work without Planned hours',
    template:
      '{team} {name}: {share:0%} of its worked hours ({hours:#,##0} h) were booked in weeks with no Planned hours, so its Planned/Worked ratio is not a productivity measure.',
    nextStep:
      'Find where the progress for the {hours:#,##0} h {team} worked without Planned hours is credited (another code or week) before using its ratio.',
    severity: 'high',
  },
  {
    ruleId: 'INS-RATING',
    sourceCheckIds: ['PVA-11'],
    when: 'rating is High review or Insufficient',
    title: '{team} {name} – {rating}',
    template: '{team} {name} is rated {rating} because {reason}.',
    nextStep: 'Leave {team} out of productivity comparisons until this is cleared: {reason}.',
    severity: 'review',
  },
  {
    ruleId: 'INS-RECENT-DROP',
    sourceCheckIds: ['PVA-12'],
    when: 'YTD ≥ {ytdMin} and recent < {recentLow}',
    title: '{team} {name} – recent shortfall',
    template:
      '{team} {name}: YTD Planned/Worked is {ytdRatio:0.00} but only {recentRatio:0.00} in {recentLabel}; batch postings may mask a recent shortfall of {gap:#,##0} h.',
    nextStep:
      'Go through {team}’s {recentLabel} reports with its team lead: the YTD ratio {ytdRatio:0.00} hides a recent shortfall of {gap:#,##0} h.',
    severity: 'review',
  },
  {
    ruleId: 'INS-STREAK',
    sourceCheckIds: ['PVA-13'],
    when: 'current streak ≥ {minStreak}',
    title: '{sheet} – Actual above Planned',
    template:
      '{sheet}: Actual has exceeded Planned for {streak} weeks in a row ({hours:#,##0} h over).',
    nextStep:
      'Ask the owner of sheet {sheet} whether earned hours are credited late: {hours:#,##0} h over Planned in {streak} weeks.',
    severity: 'review',
  },
  {
    ruleId: 'INS-NEGATIVE',
    sourceCheckIds: ['PVA-06'],
    when: '≥ 3 negative pairs in a workstream',
    title: '{team} {name} – negative entries',
    template:
      '{team} {name} has {count} negative Planned/Actual entries ({hours:#,##0} h); validate the reversals/corrections – not automatically an error.',
    nextStep: 'Validate the {count} negative entries of {team} ({hours:#,##0} h) in the PVA-06 register.',
    severity: 'info',
  },
  {
    ruleId: 'INS-HEADER-TRAP',
    sourceCheckIds: ['PVA-14', 'PVA-27'],
    when: 'any report week missing from a sheet',
    title: 'Sheet {sheet} – missing report weeks',
    template:
      'Sheet {sheet}: week headers skip {missing}; values were mapped by label, so report weeks {missing} are missing from this sheet.',
    nextStep: 'Re-export sheet {sheet} with report weeks {missing} in its headers.',
    severity: 'high',
  },
  {
    ruleId: 'INS-GROWTH',
    sourceCheckIds: ['P6-01'],
    when: 'family/team pooled growth ≥ {growthHigh}',
    title: '{entity} – hours growing beyond budget',
    template:
      '{entity}: completed and in-progress work is {growth:0%} over budget ({eac:#,##0} h EAC vs {budget:#,##0} h budget), so remaining hours are probably understated.',
    nextStep:
      'Re-estimate the remaining work of {entity} – its EAC {eac:#,##0} h is {growth:0%} above the {budget:#,##0} h budget – or raise its margin on Inputs.',
    cause: 'Hours growing beyond budget',
    severity: 'review',
  },
  {
    ruleId: 'INS-OVERDUE',
    sourceCheckIds: ['P6-07'],
    when: 'team share > {review}',
    title: '{team} – overdue work on the data date',
    template:
      '{team}: {share:0%} of its remaining hours ({hours:#,##0} h) are dated in the first week after the data date – overdue work stacked on the data date.',
    nextStep:
      'Have the scheduler re-status and re-date the {hours:#,##0} h of {team} that P6 stacks on the first week after the data date.',
    cause: 'Overdue work dated on the data date',
    severity: 'review',
  },
  {
    ruleId: 'INS-NO-FLOAT',
    sourceCheckIds: ['P6-09'],
    when: 'team share ≥ {teamShare}',
    title: '{team} – no float',
    template: '{team}: {share:0%} of its remaining hours have no float.',
    nextStep: 'Protect {team}’s zero-float work ({share:0%} of its remaining hours) first when capacity is short.',
    cause: 'No float',
    severity: 'review',
  },
  {
    ruleId: 'INS-RATE-NEEDED',
    sourceCheckIds: ['P6-21'],
    when: 'need > {multiple} × recent',
    title: '{team} – rate needed',
    template:
      '{team} needs {need:#,##0} hrs/week to finish by {finish} but has booked {recent:#,##0} hrs/week over the last 26 weeks ({ratio:0.0}×).',
    nextStep:
      '{team}: find about {gap:#,##0} more hrs/week ({need:#,##0} needed, {recent:#,##0} booked) to finish by {finish}, or plan a later finish and re-date its successors.',
    cause: 'Not enough capacity',
    severity: 'high',
  },
  {
    ruleId: 'INS-COUNTED-DUP',
    sourceCheckIds: ['H-08', 'H-14'],
    when: 'both projects counted in capacity',
    title: '{a} duplicates {b}',
    template:
      "{a} duplicates {share:0%} of {b}'s history and both are counted in capacity, inflating the Best 13-week capacity from {without:#,##0} to {with:#,##0} hrs/week.",
    nextStep:
      'Remove {a} or {b} from "Hulls counted in capacity history" (capacity {with:#,##0} → {without:#,##0} hrs/week) or confirm the double count is intended.',
    severity: 'high',
  },
  {
    ruleId: 'INS-COPY-HOURS',
    sourceCheckIds: ['H-04'],
    when: 'recent 600s hours on projects not counted > 0',
    title: 'History on copies / snapshots',
    template:
      '{hours:#,##0} h of 600s history in the last 26 weeks sit on copies/snapshots ({projects}); they are not counted in capacity.',
    nextStep: 'Confirm that {projects} are copies or snapshots ({hours:#,##0} h); add any real hull on Inputs.',
    severity: 'info',
  },
  {
    ruleId: 'INS-BOTTLENECK',
    // Reads the rebalancing model's Bottlenecks table, not a check (RB-08 is "hours not scheduled"; QA CM-24).
    sourceCheckIds: [],
    derivedFrom: 'the rebalancing model’s Bottlenecks table (Rebalancing page)',
    when: 'trade family severity High or Medium',
    title: '{family} – {cause}',
    template: '{family}: {evidence}',
    nextStep: '{action}',
    severity: 'high',
  },
  {
    ruleId: 'INS-WATCH',
    sourceCheckIds: [],
    derivedFrom: 'the rebalancing model’s Teams to watch table (Rebalancing page)',
    when: 'teams-to-watch reading ≠ "Keeping pace at its current rate."',
    title: 'Team {team} – watch',
    template: 'Team {team}: {reading}',
    nextStep:
      'Team {team}: {remaining:#,##0} h left (incl. margin) needs {rateNeeded:#,##0} hrs/week; it booked {recent26:#,##0} hrs/week over the last 26 weeks (best 13-week {best13:#,##0}).',
    severity: 'review',
  },
];

const TEMPLATE_BY_ID = new Map(INSIGHT_TEMPLATES.map((t) => [t.ruleId, t]));

/** Inputs of {@link buildInsights}. */
export interface InsightInput {
  /** The run context (bundles in scope, shared memo). */
  ctx: CheckContext;
  /** Resolved thresholds per check. */
  thresholds: Readonly<Record<string, ThresholdMap>>;
  /** Check results of the run. */
  results: readonly CheckResult[];
}

function numbersOf(v: Record<string, TemplateValue>): Record<string, number> {
  const out: Record<string, number> = {};
  for (const [k, x] of Object.entries(v))
    if (typeof x === 'number' && Number.isFinite(x)) out[k] = x;
  return out;
}

function make(
  ruleId: string,
  key: string,
  values: Record<string, TemplateValue>,
  opts: {
    severity?: CheckSeverity;
    impactHours: number;
    thresholds: Record<string, ThresholdValue>;
    entityLabel?: string;
    showMe?: ShowMe;
    nextStep?: string;
    /** Cause for the shared guidance (default: the template's). */
    cause?: string;
  },
): Insight {
  const t = TEMPLATE_BY_ID.get(ruleId)!;
  const vals = { ...values };
  const ins: Insight = {
    id: `${ruleId}:${key}`,
    ruleId,
    severity: opts.severity ?? t.severity,
    impactHours: Math.abs(opts.impactHours),
    title: renderTemplate(t.title, vals),
    text: renderTemplate(t.template, vals),
    numbers: numbersOf(values),
    thresholds: opts.thresholds,
    nextStep: opts.nextStep ?? renderTemplate(t.nextStep, vals),
    sourceCheckIds: [...t.sourceCheckIds],
  };
  const cause = opts.cause ?? t.cause;
  if (cause && BOTTLENECK_CAUSES[cause]) ins.cause = cause;
  if (t.derivedFrom) ins.derivedFrom = t.derivedFrom;
  if (opts.entityLabel) ins.entityLabel = opts.entityLabel;
  if (opts.showMe) ins.showMe = opts.showMe;
  return ins;
}

function result(results: readonly CheckResult[], id: string): CheckResult | undefined {
  return results.find((r) => r.checkId === id && r.status === 'finding');
}

function num(f: Finding, k: string): number {
  const v = f.values[k];
  return typeof v === 'number' ? v : 0;
}

function teamParts(label: string): { team: string; name: string } {
  const m = /^(\S+)\s+(.*)$/.exec(label);
  return m ? { team: m[1]!, name: m[2]! } : { team: label, name: '' };
}

/** Ranks insights: severity (high → info), then impact hours (descending), then id. */
export function rankInsights(list: readonly Insight[]): Insight[] {
  return [...list].sort(
    (a, b) =>
      SEVERITY_ORDER.indexOf(b.severity) - SEVERITY_ORDER.indexOf(a.severity) ||
      b.impactHours - a.impactHours ||
      (a.id < b.id ? -1 : a.id > b.id ? 1 : 0),
  );
}

/** The first `n` ranked insights ("Top findings" for the current scope). */
export function topFindings(insights: readonly Insight[], n = 5): Insight[] {
  return rankInsights(insights).slice(0, Math.max(0, n));
}

function pvaInsights(input: InsightInput): Insight[] {
  const { ctx, thresholds, results } = input;
  const out: Insight[] = [];
  const t11 = thresholds['PVA-11'] ?? {};
  const t12 = thresholds['PVA-12'] ?? {};
  const o = ratingOptionsOf(t11);
  const reviews = pvaReviews(ctx, t11);
  const spikeText = weekListText(o.spikeWeeks);
  for (const r of reviews) {
    const win = recentWindowOf(
      t12,
      r.workstreams.flatMap((w) => w.ws.rows),
    );
    for (const w of r.workstreams) {
      const { team, name } = { team: w.ws.code, name: titleName(w.ws.title, w.ws.code) };
      const showMe = {
        chartPresetId: 'pva.spikeWeeks',
        filter: wsFilter(w.ws),
        datasetId: r.model.datasetId,
      };
      // INS-SPIKE-MASK
      const rec = windowSums(w.ws.rows, win.inWindow);
      const recent = rec.worked === 0 ? null : rec.planned / rec.worked;
      const ytd = w.metrics.ratio;
      const s = w.metrics.spikeShare;
      if (
        ytd !== null &&
        recent !== null &&
        (s > o.spikeHigh || (s > o.spikeGood && recent < 0.9 * ytd))
      )
        out.push(
          make(
            'INS-SPIKE-MASK',
            `${w.ws.sheet}:${team}`,
            {
              team,
              name,
              spikeShare: s,
              spikeWeeks: spikeText,
              ytdRatio: ytd,
              recentRatio: recent,
              recentLabel: win.label,
            },
            {
              impactHours: w.metrics.spikePlanned,
              thresholds: {
                spikeHigh: o.spikeHigh,
                spikeGood: o.spikeGood,
                spikeWeeks: o.spikeWeeks.map(String),
              },
              entityLabel: wsLabel(w.ws),
              showMe,
            },
          ),
        );
      // INS-RATING
      if (w.outcome.rating === 'High review' || w.outcome.rating === 'Insufficient')
        out.push(
          make(
            'INS-RATING',
            `${w.ws.sheet}:${team}`,
            { team, name, rating: w.outcome.rating, reason: w.outcome.reason },
            {
              severity: w.outcome.rating === 'High review' ? 'high' : 'review',
              impactHours: w.metrics.worked,
              thresholds: { ...t11 },
              entityLabel: wsLabel(w.ws),
              showMe: { ...showMe, chartPresetId: 'pva.ratio.byWorkstream' },
            },
          ),
        );
    }
    // INS-NEGATIVE
    const byWs = new Map<string, typeof r.register>();
    for (const p of r.register)
      byWs.set(`${p.sheet}:${p.code}`, [...(byWs.get(`${p.sheet}:${p.code}`) ?? []), p]);
    for (const [k, list] of byWs) {
      if (list.length < 3) continue;
      const hours = list.reduce(
        (s0, p) =>
          s0 + Math.abs(Math.min(p.planned ?? 0, 0)) + Math.abs(Math.min(p.actual ?? 0, 0)),
        0,
      );
      const p0 = list[0]!;
      out.push(
        make(
          'INS-NEGATIVE',
          k,
          { team: p0.code, name: titleName(p0.workstream, p0.code), count: list.length, hours },
          {
            impactHours: hours,
            thresholds: { minCount: 3 },
            entityLabel: `${p0.code} ${titleName(p0.workstream, p0.code)}`,
            showMe: {
              chartPresetId: 'pva.pairs.register',
              filter: wsFilter({ sheet: p0.sheet, code: p0.code }),
              datasetId: r.model.datasetId,
            },
          },
        ),
      );
    }
  }
  // INS-ZERO-PLANNED
  const z = result(results, 'PVA-03');
  const high = numT(thresholds['PVA-03'] ?? {}, 'high', 0.2);
  for (const f of z?.findings ?? [])
    if (f.entity.kind === 'workstream' && num(f, 'share') > high) {
      const { team, name } = teamParts(f.entity.label ?? f.entity.key);
      out.push(
        make(
          'INS-ZERO-PLANNED',
          f.entity.key,
          { team, name, share: num(f, 'share'), hours: num(f, 'zeroPlannedWorked') },
          {
            impactHours: num(f, 'zeroPlannedWorked'),
            thresholds: { high },
            entityLabel: f.entity.label ?? f.entity.key,
            showMe: f.showMe,
          },
        ),
      );
    }
  // INS-RECENT-DROP
  for (const f of result(results, 'PVA-12')?.findings ?? [])
    if (f.entity.kind === 'workstream') {
      const { team, name } = teamParts(f.entity.label ?? f.entity.key);
      const gap = num(f, 'recentWorked') - num(f, 'recentPlanned');
      out.push(
        make(
          'INS-RECENT-DROP',
          f.entity.key,
          {
            team,
            name,
            ytdRatio: num(f, 'ytdRatio'),
            recentRatio: num(f, 'recentRatio'),
            recentLabel: String(f.values.window ?? ''),
            gap,
          },
          {
            impactHours: gap,
            thresholds: { ...f.thresholdsUsed },
            entityLabel: f.entity.label ?? f.entity.key,
            showMe: f.showMe,
          },
        ),
      );
    }
  // INS-STREAK
  for (const f of result(results, 'PVA-13')?.findings ?? [])
    if (f.severity === 'review')
      out.push(
        make(
          'INS-STREAK',
          f.entity.key,
          {
            sheet: f.entity.label ?? f.entity.key,
            streak: num(f, 'current'),
            hours: num(f, 'currentHours'),
          },
          {
            impactHours: num(f, 'currentHours'),
            thresholds: { ...f.thresholdsUsed },
            entityLabel: f.entity.label ?? f.entity.key,
            showMe: f.showMe,
          },
        ),
      );
  // INS-HEADER-TRAP
  for (const f of result(results, 'PVA-27')?.findings ?? []) {
    const missing = String(f.values.missing ?? '')
      .split(',')
      .filter(Boolean);
    const text =
      missing.length <= 1
        ? missing.join('')
        : `${missing.slice(0, -1).join(', ')} and ${missing[missing.length - 1]}`;
    out.push(
      make(
        'INS-HEADER-TRAP',
        f.entity.key,
        { sheet: f.entity.key.replace(/^sheet:/, ''), missing: text },
        {
          impactHours: 0,
          thresholds: {},
          entityLabel: f.entity.label ?? f.entity.key,
          showMe: f.showMe,
        },
      ),
    );
  }
  return out;
}

function p6Insights(input: InsightInput): Insight[] {
  const { results, thresholds } = input;
  const out: Insight[] = [];
  for (const f of result(results, 'P6-01')?.findings ?? []) {
    if (f.entity.kind !== 'family' && f.entity.kind !== 'team') continue;
    out.push(
      make(
        'INS-GROWTH',
        f.entity.key,
        {
          entity: f.entity.label ?? f.entity.key,
          growth: num(f, 'growth'),
          eac: num(f, 'eac'),
          budget: num(f, 'budget'),
        },
        {
          impactHours: num(f, 'eac') - num(f, 'budget'),
          thresholds: { growthHigh: numT(thresholds['P6-01'] ?? {}, 'growthHigh', 0.15) },
          entityLabel: f.entity.label ?? f.entity.key,
          showMe: f.showMe,
        },
      ),
    );
  }
  for (const f of result(results, 'P6-07')?.findings ?? [])
    if (f.severity === 'review' && f.entity.kind === 'team')
      out.push(
        make(
          'INS-OVERDUE',
          f.entity.key,
          {
            team: f.entity.label ?? f.entity.key,
            share: num(f, 'share'),
            hours: num(f, 'firstWeekHours'),
          },
          {
            impactHours: num(f, 'firstWeekHours'),
            thresholds: { review: numT(thresholds['P6-07'] ?? {}, 'review', 0.15) },
            entityLabel: f.entity.label ?? f.entity.key,
            showMe: f.showMe,
          },
        ),
      );
  for (const f of result(results, 'P6-09')?.findings ?? [])
    out.push(
      make(
        'INS-NO-FLOAT',
        f.entity.key,
        {
          team: f.entity.label ?? f.entity.key,
          share: num(f, 'share'),
        },
        {
          impactHours: num(f, 'noFloatHours'),
          thresholds: { teamShare: numT(thresholds['P6-09'] ?? {}, 'teamShare', 0.3) },
          entityLabel: f.entity.label ?? f.entity.key,
          showMe: f.showMe,
        },
      ),
    );
  const mult = numT(thresholds['P6-21'] ?? {}, 'multiple', 1.5);
  for (const f of result(results, 'P6-21')?.findings ?? []) {
    const recent = num(f, 'recent');
    const need = num(f, 'need');
    if (recent <= 0 || need <= mult * recent) continue;
    out.push(
      make(
        'INS-RATE-NEEDED',
        f.entity.key,
        {
          team: f.entity.label ?? f.entity.key,
          need,
          finish: String(f.values.finish ?? ''),
          recent,
          ratio: need / recent,
          gap: need - recent,
        },
        {
          impactHours: num(f, 'remaining'),
          thresholds: { multiple: mult },
          entityLabel: f.entity.label ?? f.entity.key,
          showMe: f.showMe,
        },
      ),
    );
  }
  return out;
}

function historyInsights(input: InsightInput): Insight[] {
  const { ctx, results } = input;
  const out: Insight[] = [];
  for (const f of result(results, 'H-08')?.findings ?? []) {
    if (f.severity !== 'high') continue;
    const a = String(f.values.a ?? '');
    const b = String(f.values.b ?? '');
    const bundle =
      histBundles(ctx).find((x) => x.meta.id === f.showMe.datasetId) ?? histBundles(ctx)[0];
    if (!bundle) continue;
    const rows = histRows(bundle);
    const counted = new Set(rows.filter((r) => r.isCountedHull).map((r) => r.project));
    const end = histEndOf(rows);
    const withA = capacityBasis(rows, end, (p) => counted.has(p)).best13;
    const without = capacityBasis(rows, end, (p) => p !== a && counted.has(p)).best13;
    out.push(
      make(
        'INS-COUNTED-DUP',
        f.entity.key,
        { a, b, share: num(f, 'share'), with: withA, without },
        {
          impactHours: withA - without,
          thresholds: { ...f.thresholdsUsed },
          entityLabel: f.entity.label ?? f.entity.key,
          showMe: f.showMe,
        },
      ),
    );
  }
  const h4 = result(results, 'H-04');
  const notCounted = (h4?.findings ?? []).filter((f) => f.entity.key.startsWith('notCounted:'));
  const hours = notCounted.reduce((s, f) => s + num(f, 'hours'), 0);
  if (hours > 0)
    out.push(
      make(
        'INS-COPY-HOURS',
        'all',
        { hours, projects: notCounted.map((f) => f.entity.label ?? f.entity.key).join(', ') },
        {
          impactHours: hours,
          thresholds: { ...(notCounted[0]?.thresholdsUsed ?? {}) },
          showMe: {
            chartPresetId: 'hist.byProject.stacked',
            filter: [
              valuesClause(
                'project',
                notCounted.map((f) => f.entity.label ?? ''),
              ),
            ],
          },
        },
      ),
    );
  return out;
}

function rebalanceInsights(input: InsightInput): Insight[] {
  const run = rebalanceRunOf(input.ctx);
  if (!run) return [];
  const out: Insight[] = [];
  const trades = run.result.trades.rows;
  for (const b of run.result.bottlenecks.top) {
    if (b.severity !== 'High' && b.severity !== 'Medium') continue;
    const trade = trades[b.tradeIndex - 1];
    const cause = b.cause || 'Not enough capacity';
    out.push(
      make(
        'INS-BOTTLENECK',
        b.code,
        {
          family: b.family,
          cause,
          evidence: b.evidence.replace(/\n/g, ' ').trim(),
          action: b.action,
        },
        {
          cause,
          severity: b.severity === 'High' ? 'high' : 'review',
          impactHours: trade?.peakBacklog ?? trade?.remainingInclMargin ?? 0,
          thresholds: {},
          entityLabel: b.family,
          showMe: {
            chartPresetId: 'rb.results.columns',
            filter: [valuesClause('family', [b.code])],
          },
        },
      ),
    );
  }
  for (const w of run.result.teamsToWatch) {
    if (
      !w.reading ||
      w.reading === 'Keeping pace at its current rate.' ||
      w.reading === 'No remaining hours.'
    )
      continue;
    const cause = w.reading.startsWith('Overdue work')
      ? 'Overdue work dated on the data date'
      : w.reading.startsWith('Not enough capacity')
        ? 'Not enough capacity'
        : w.reading.startsWith('Crew must grow')
          ? 'Crew below its proven rate'
          : '';
    out.push(
      make(
        'INS-WATCH',
        w.team,
        {
          team: w.team,
          reading: w.reading,
          cause: cause || 'No capacity history',
          remaining: w.remainingInclMargin,
          rateNeeded: w.rateNeeded ?? 0,
          recent26: w.recent26,
          best13: w.best13,
        },
        {
          ...(cause ? { cause } : {}),
          impactHours: w.remainingInclMargin,
          thresholds: {},
          entityLabel: `Team ${w.team}`,
          showMe: { chartPresetId: 'p6.rateNeeded.bars', filter: [valuesClause('team', [w.team])] },
          ...(cause
            ? {}
            : {
                nextStep: `Team ${w.team} has no capacity history: enter a manual capacity for its trade, or confirm its hours are booked under another Team code.`,
              }),
        },
      ),
    );
  }
  return out;
}

/** Runs every insight rule and returns the insights ranked (severity, then impact hours). */
export function buildInsights(input: InsightInput): Insight[] {
  return rankInsights([
    ...pvaInsights(input),
    ...p6Insights(input),
    ...historyInsights(input),
    ...rebalanceInsights(input),
  ]);
}

export { BOTTLENECK_CAUSES, causeNextStep };
