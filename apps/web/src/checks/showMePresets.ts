/**
 * "Show me" chart presets (SPEC §8.1, R-8.1.6): one entry for every `showMeChartPresetId` a check (or an insight)
 * names, each a chart-engine `ChartSpec` bound to the table that demonstrates the finding:
 *
 * - a **canonical table** of the uploads (`fact_weekly`, `fact_psr`, `fact_assignment`, `fact_history`), queried in
 *   the worker with the finding's filter clauses (clauses on fields the table lacks are ignored and reported);
 * - a **model table** (`review.*` from the live Review, `rebalance.*` from the rebalancing result, `quality.findings`
 *   from the check run), with the finding's value clauses applied to the columns the table has;
 * - a **comparison** of two canonical tables by team (the X checks: PSR/PvA worked vs P6 history, Query2 actuals vs
 *   P6 history);
 * - a **reconciliation** of two P6 datasets row by row (X-07: A value, B value and delta per differing assignment or
 *   history row), computed in the worker for the two datasets named by the finding's `dataset` clause.
 *
 * The registry is pure data (no React), so a unit test can prove that every id resolves and that every field a preset
 * reads exists on its table (`showMePresets.test.ts`).
 */
import type { CanonicalTableName, ChartSpec, FilterClause } from '@chartmaker/contracts';
import { bottlenecks, capacityHistory, plannedVsActualShadedGap, rebalancingResults, teamWeekHeatmap } from '@chartmaker/chart-engine';
import type { ModelTableId } from '../templates/dataSource';

/** Where a preset's rows come from. */
export type ShowMeSource =
  | { kind: 'table'; table: CanonicalTableName }
  | { kind: 'model'; model: ModelTableId }
  | { kind: 'compare'; by: string; sides: (checkId: string | undefined) => [CompareSide, CompareSide] }
  | { kind: 'reconcile' };

/** One side of a comparison: a measure of a canonical table, summed by the comparison field. */
export interface CompareSide {
  table: CanonicalTableName;
  field: string;
  /** Output column name in the merged table. */
  as: string;
  label: string;
}

/** A "Show me" preset. */
export interface ShowMePreset {
  id: string;
  name: string;
  /** What the chart demonstrates (shown above it). */
  description: string;
  source: ShowMeSource;
  /** The chart, bound to semantic field names of the source. */
  spec(checkId?: string): ChartSpec;
  /** Clauses the preset always applies (e.g. PSR yard-total rows). */
  pinned?: FilterClause[];
  /** Model tables: restrict rows to the finding's check (`quality.findings`). */
  scopeToCheck?: boolean;
  /** Builder preset (`CHART_PRESETS`) that opens the same view in the chart builder, if any. */
  builderPresetId?: string;
}

const values = (field: string, vals: (string | number | boolean)[]): FilterClause => ({ id: `showme:${field}`, kind: 'values', field, mode: 'include', values: vals });

const base = (id: string, title: string, type: string, encodings: ChartSpec['encodings'], extra: Partial<ChartSpec> = {}): ChartSpec => ({
  specVersion: 1,
  id: `showme-${id.replace(/\./g, '-')}`,
  title,
  type,
  encodings,
  interaction: { tooltip: { shared: false, showSource: true }, keyboard: true },
  ...extra,
});

/** A table chart over the given columns (labels come from the table's fields). */
const table = (id: string, title: string, columns: string[], extra: Partial<ChartSpec> = {}): ChartSpec =>
  base(id, title, 'table', { tooltip: columns }, { ...extra, options: { table: { columns: columns.map((field) => ({ field })), zebra: true } } });

const T = (t: CanonicalTableName): ShowMeSource => ({ kind: 'table', table: t });
const M = (m: ModelTableId): ShowMeSource => ({ kind: 'model', model: m });

const FINDING_COLUMNS = ['entity', 'severity', 'message', 'details', 'hours'];

/** Every preset, keyed by id. */
export const SHOW_ME_PRESETS: Readonly<Record<string, ShowMePreset>> = Object.fromEntries(
  (
    [
      // ── Planned vs Actual (fact_weekly) ────────────────────────────────────────────────────────
      {
        id: 'pva.shadedGap.weekly',
        name: 'Planned vs Actual – weekly shaded gap',
        description: 'Weekly Planned and Actual hours; the gap is shaded green where Planned leads and red where Actual leads.',
        source: T('fact_weekly'),
        spec: () => ({ ...plannedVsActualShadedGap({ id: 'showme-pva-gap', x: 'isoWeek' }), title: 'Planned vs Actual – weekly' }),
        builderPresetId: 'pva.shadedGap.weekly',
      },
      {
        id: 'pva.shadedGap.cumulative',
        name: 'Planned vs Actual – cumulative S-curves',
        description: 'Cumulative Planned and Actual hours with the gap shaded: where the curves part is where the totals drift.',
        source: T('fact_weekly'),
        spec: () => ({ ...plannedVsActualShadedGap({ id: 'showme-pva-cum', x: 'isoWeek', cumulative: true }), title: 'Planned vs Actual – cumulative' }),
        builderPresetId: 'pva.shadedGap.cumulative',
      },
      {
        id: 'pva.ratio.byWorkstream',
        name: 'Planned ÷ Worked by workstream',
        description: 'Ratio of the summed Planned to the summed Worked hours for each workstream (1.0 = on plan).',
        source: T('fact_weekly'),
        spec: () => base('pva.ratio.byWorkstream', 'Planned ÷ Worked by workstream', 'bar', { x: 'workstream', y: 'ratio' }, { axes: { y: { numberFormat: '0.00' } }, referenceLines: [{ axis: 'y', value: 1, label: 'On plan' }] }),
        builderPresetId: 'pva.ratio.byWorkstream',
      },
      {
        id: 'pva.zeroPlanned',
        name: 'Worked hours at zero Planned',
        description: 'Weekly Planned and Actual hours: weeks with Actual columns but no Planned are the zero-Planned weeks.',
        source: T('fact_weekly'),
        spec: () => base('pva.zeroPlanned', 'Weekly Planned and Actual hours', 'column', { x: 'isoWeek', y: ['planned', 'actual'] }),
        builderPresetId: 'pva.zeroPlanned',
      },
      {
        id: 'pva.spikeWeeks',
        name: 'Spike weeks',
        description: 'Weekly Planned hours: spike weeks stand far above the rest.',
        source: T('fact_weekly'),
        spec: () => base('pva.spikeWeeks', 'Weekly Planned hours', 'column', { x: 'isoWeek', y: 'planned' }),
        builderPresetId: 'pva.spikeWeeks',
      },
      {
        id: 'pva.trend.rolling',
        name: 'Rolling Planned ÷ Worked',
        description: 'Planned and Worked hours summed over a rolling four-week window and their ratio; a falling line is a deteriorating trend.',
        source: T('fact_weekly'),
        spec: () =>
          base('pva.trend.rolling', 'Four-week rolling Planned ÷ Worked', 'line', { x: 'isoWeek', y: 'rollingRatio' }, {
            transforms: [
              { type: 'sort', by: 'isoWeek', order: 'ascending' },
              { type: 'rolling', field: 'planned', window: 4, op: 'sum', as: 'planned4', orderBy: 'isoWeek' },
              { type: 'rolling', field: 'actual', window: 4, op: 'sum', as: 'actual4', orderBy: 'isoWeek' },
              { type: 'ratio', numerator: 'planned4', denominator: 'actual4', as: 'rollingRatio' },
            ],
            series: [{ key: 'rollingRatio', label: 'Planned ÷ Worked (4 weeks)' }],
            axes: { y: { numberFormat: '0.00' } },
            referenceLines: [{ axis: 'y', value: 1, label: 'On plan' }],
          }),
        builderPresetId: 'pva.trend.rolling',
      },
      {
        id: 'pva.ratio.heatmap',
        name: 'Ratio heatmap (team × week)',
        description: 'Planned ÷ Worked by team and week.',
        source: T('fact_weekly'),
        spec: () => ({ ...teamWeekHeatmap({ id: 'showme-pva-ratio-heatmap', measure: 'ratio', x: 'isoWeek', row: 'team' }) }),
        builderPresetId: 'pva.ratio.heatmap',
      },
      {
        id: 'pva.streak',
        name: 'Actual − Planned by week',
        description: 'Worked minus Planned hours per week: a run of positive bars is a streak of weeks where Actual exceeded Planned.',
        source: T('fact_weekly'),
        spec: () => base('pva.streak', 'Worked − Planned by week', 'column', { x: 'isoWeek', y: 'gap' }),
        builderPresetId: 'pva.streak',
      },
      {
        id: 'pva.control',
        name: 'Control chart of weekly Planned hours',
        description: 'Weekly Planned hours with the mean and the 1–3σ bands (XmR); points beyond 3σ or breaking a Western Electric rule are the outlier weeks.',
        source: T('fact_weekly'),
        spec: () => base('pva.control', 'Weekly Planned hours – control chart', 'controlChart', { x: 'isoWeek', y: 'planned' }, { options: { controlChart: { sigma: 'movingRange', bands: [1, 2, 3], rules: 'westernElectric' } } }),
      },
      {
        id: 'pva.coverage.heatmap',
        name: 'Coverage – S-code × report week',
        description: 'Worked hours of each S-code (hull) in each report week: empty cells inside a row are missing or blank weeks.',
        source: T('fact_weekly'),
        spec: () => ({ ...teamWeekHeatmap({ id: 'showme-pva-coverage', measure: 'actual', x: 'reportWeek', row: 'hull', title: 'Worked hours by S-code and report week' }), options: { heatmap: { colorScale: 'sequential', numberFormat: '#,##0' } } }),
      },
      {
        id: 'pva.pairs.register',
        name: 'Planned / Actual pair register',
        description: 'The Review register of the finding: sheet, workstream, S-code, week, Planned, Worked, the workbook cells and the class.',
        source: M('review.register'),
        spec: () => table('pva.pairs.register', 'Pair register', ['teamSheet', 'workstream', 'hull', 'weekLabel', 'planned', 'worked', 'cells', 'classification']),
      },
      // ── PSR (fact_psr) ─────────────────────────────────────────────────────────────────────────
      {
        id: 'psr.rollup.table',
        name: 'PSR roll-up table',
        description: 'Overall Actual and Progress of every PSR line by report, level, category and group: a parent that differs from the sum of its children is a roll-up break.',
        source: T('fact_psr'),
        spec: () => table('psr.rollup.table', 'PSR lines by report and level', ['reportWeek', 'level', 'category', 'group', 'team', 'overallActual', 'overallProgress']),
      },
      {
        id: 'psr.periodVsCumulative',
        name: 'PSR period vs cumulative',
        description: 'Yard-total Period Actual (columns) against the Overall (cumulative) Actual (line, right axis): each column should equal the step of the line.',
        source: T('fact_psr'),
        pinned: [values('level', ['Yard Total'])],
        spec: () =>
          base('psr.periodVsCumulative', 'Period Actual vs Overall Actual (yard total)', 'column', { x: 'reportWeek', y: 'actual', y2: 'overallActual' }, {
            series: [
              { key: 'actual', label: 'Period Actual' },
              { key: 'overallActual', label: 'Overall Actual (cumulative)', type: 'line' },
            ],
            axes: { y: { numberFormat: '#,##0', title: 'Period hours' }, y2: { numberFormat: '#,##0', title: 'Cumulative hours' } },
          }),
      },
      {
        id: 'psr.calendar.table',
        name: 'PSR report calendar',
        description: 'Every report: index, label, report date and the ISO week it covers – missing, repeated or combined weeks stand out.',
        source: T('fact_psr'),
        spec: () => table('psr.calendar.table', 'Report calendar', ['reportWeek', 'reportLabel', 'reportDate', 'isoWeek', 'rowCount']),
      },
      // ── Data quality ───────────────────────────────────────────────────────────────────────────
      {
        id: 'quality.register',
        name: 'Finding register',
        description: 'Every finding of this check with its entity, severity, message and values.',
        source: M('quality.findings'),
        scopeToCheck: true,
        spec: () => table('quality.register', 'Findings of the check', FINDING_COLUMNS),
      },
      // ── P6 assignments (fact_assignment) ───────────────────────────────────────────────────────
      {
        id: 'p6.table',
        name: 'P6 assignments – table',
        description: 'The filtered assignments: activity, team, remaining dates and hours.',
        source: T('fact_assignment'),
        spec: () => table('p6.table', 'P6 assignments', ['activityId', 'activityName', 'team', 'remainingStart', 'remainingFinish', 'budget', 'actualHrs', 'remaining']),
        builderPresetId: 'p6.table',
      },
      {
        id: 'p6.growth.bar',
        name: 'Growth vs budget by team',
        description: 'Hours-weighted growth of the estimate at completion over the budget (Σ EAC ÷ Σ budget − 1), by team.',
        source: T('fact_assignment'),
        spec: () => base('p6.growth.bar', 'Growth vs budget by team (hours-weighted)', 'bar', { x: 'team', y: 'growthPct' }, { axes: { y: { numberFormat: '#,##0.#%' } } }),
        builderPresetId: 'p6.growth.bar',
      },
      {
        id: 'p6.growth.hours',
        name: 'Growth vs budget by team (hours)',
        description: 'EAC − budget in hours by team (positive = overrun), largest first.',
        source: T('fact_assignment'),
        spec: () => base('p6.growth.hours', 'Growth vs budget by team (hours)', 'bar', { x: 'team', y: 'growthHrs' }, { axes: { y: { numberFormat: '#,##0' } } }),
        builderPresetId: 'p6.growth.hours',
      },
      {
        id: 'p6.history.weekly',
        name: 'Actual hours by week (P6 history)',
        description: 'Weekly actual hours from the P6 history; weeks without data are gaps in the line.',
        source: T('fact_history'),
        spec: () => base('p6.history.weekly', 'Actual hours by week (P6 history)', 'line', { x: 'isoWeek', y: 'actual' }, { emptyCells: 'gap', axes: { y: { numberFormat: '#,##0' } } }),
        builderPresetId: 'p6.history.weekly',
      },
      {
        id: 'p6.float.histogram',
        name: 'Total float histogram',
        description: 'How many assignments have each amount of total float (weeks): a heap at or below zero is the float problem.',
        source: T('fact_assignment'),
        spec: () => base('p6.float.histogram', 'Assignments by total float (weeks)', 'histogram', { y: 'floatWeeks', tooltip: ['taskrsrcId'] }),
      },
      {
        id: 'p6.slippage.histogram',
        name: 'Slippage histogram',
        description: 'How many assignments finish each number of days later than planned (remaining finish − planned finish).',
        source: T('fact_assignment'),
        spec: () => base('p6.slippage.histogram', 'Assignments by slippage (days)', 'histogram', { y: 'slippageDays', tooltip: ['taskrsrcId'] }),
      },
      {
        id: 'p6.firstWeek.histogram',
        name: 'Remaining hours in the first week',
        description: 'Remaining hours by team, split into work dated in the first week after the data date (overdue, re-dated) and later work.',
        source: T('fact_assignment'),
        spec: () =>
          base('p6.firstWeek.histogram', 'Remaining hours – first week vs later, by team', 'column', { x: 'team', y: 'remaining', series: 'isFirstWeek' }, { variant: 'stacked', axes: { y: { numberFormat: '#,##0' } } }),
      },
      {
        id: 'p6.gantt',
        name: 'Gantt of the assignments',
        description: 'Planned bars and remaining work of the filtered activities against the data date.',
        source: T('fact_assignment'),
        spec: () =>
          base('p6.gantt', 'Activities – planned and remaining dates', 'gantt', { x: 'activityName', start: 'plannedStart', end: 'plannedFinish', tooltip: ['activityId', 'remainingStart', 'remainingFinish'] }, {
            options: { gantt: { remainingStart: 'remainingStart', remainingEnd: 'remainingFinish' } },
          }),
      },
      {
        id: 'p6.rateNeeded.bars',
        name: 'Rate needed by team',
        description: 'Recent 26-week rate, best 13-week (proven) rate and the rate needed to hold the P6 dates, for the teams to watch.',
        source: M('rebalance.teamsToWatch'),
        spec: () => bottlenecks({ id: 'showme-p6-rate-needed', x: 'team', recent: 'recent26', proven: 'best13', needed: 'rateNeeded', title: 'Recent rate, proven capacity and rate needed by team' }),
      },
      // ── P6 history (fact_history) ──────────────────────────────────────────────────────────────
      {
        id: 'hist.weekly.line',
        name: 'P6 history – weekly actual hours',
        description: 'Actual hours booked per history week: gaps, negative corrections and spikes show here.',
        source: T('fact_history'),
        spec: () =>
          base('hist.weekly.line', 'P6 history – actual hours per week', 'line', { x: 'weekStart', y: 'actual' }, {
            transforms: [{ type: 'sort', by: 'weekStart', order: 'ascending' }],
            series: [{ key: 'actual', label: 'Actual hours' }],
            axes: { y: { numberFormat: '#,##0' } },
          }),
      },
      {
        id: 'hist.byProject.stacked',
        name: 'P6 history by project',
        description: 'Actual hours per month stacked by project: copies, snapshots and hulls not counted stand out as their own layers.',
        source: T('fact_history'),
        spec: () => base('hist.byProject.stacked', 'P6 history – actual hours by project and month', 'column', { x: 'month', y: 'actual', series: 'project' }, { variant: 'stacked', axes: { y: { numberFormat: '#,##0' } } }),
      },
      {
        id: 'hist.duplicates.table',
        name: 'P6 history – week, team and project table',
        description: 'Rows, activities and hours of each week, team and project, sorted by week, then team, then project: a duplicated project’s rows sit directly under the rows they copy.',
        source: T('fact_history'),
        // The natural key of H-08: week → team → project, so the twins of a duplicated project are adjacent (CM-14).
        spec: () =>
          table('hist.duplicates.table', 'History rows by week, team and project', ['isoWeek', 'team', 'project', 'periodName', 'rowCount', 'activitiesWorked', 'actual'], {
            transforms: [{ type: 'sort', by: ['isoWeek', 'team', 'project'], order: 'ascending' }],
          }),
      },
      // ── Rebalancing result ─────────────────────────────────────────────────────────────────────
      {
        id: 'rb.results.columns',
        name: 'Rebalancing results by quarter',
        description: 'Planned demand and rebalanced hours by quarter (columns) with the available capacity (line).',
        source: M('rebalance.quarters'),
        spec: () => rebalancingResults({ id: 'showme-rb-results' }),
      },
      {
        id: 'rb.capacity.history',
        name: 'Capacity history',
        description: 'Weekly hours delivered, the rolling 13-week average and the capacity in use.',
        source: M('rebalance.capacityWeekly'),
        spec: () => capacityHistory({ id: 'showme-rb-capacity', x: 'weekStart', actual: 'actual', capacity: 'capacityInUse' }),
      },
      // ── Cross-dataset ──────────────────────────────────────────────────────────────────────────
      {
        id: 'x.compare.dumbbell',
        name: 'Two sources compared by team',
        description: 'The same hours from the two sources the check compares, one dot each per team: long bars are the differences.',
        source: {
          kind: 'compare',
          by: 'team',
          sides: (checkId) =>
            checkId === 'X-06'
              ? [
                  { table: 'fact_assignment', field: 'actualHrs', as: 'a', label: 'P6 assignments – Actual Hrs' },
                  { table: 'fact_history', field: 'actual', as: 'b', label: 'P6 history – Actual Hrs' },
                ]
              : [
                  { table: 'fact_weekly', field: 'actual', as: 'a', label: 'PSR / PvA – worked hours' },
                  { table: 'fact_history', field: 'actual', as: 'b', label: 'P6 history – actual hours' },
                ],
        },
        spec: () =>
          base('x.compare.dumbbell', 'Hours by team – the two sources compared', 'dumbbell', { x: 'team', y: ['a', 'b'] }, { options: { dumbbell: { a: 'a', b: 'b', colorByDirection: true } }, axes: { y: { numberFormat: '#,##0' } } }),
      },
      {
        id: 'x.diff.table',
        name: 'Differences between the two uploads',
        description: 'What changed between the two uploads the check compares: one row per difference with its values.',
        source: M('quality.findings'),
        scopeToCheck: true,
        spec: () => table('x.diff.table', 'Differences found', FINDING_COLUMNS),
      },
      {
        id: 'x.reconcile.table',
        name: 'Two P6 sources compared row by row',
        description:
          'Every assignment (or history row) that differs between the two sources with the same data date: on one side only, or with a different Remaining, Budget, Actual or Status – A value, B value and the delta (B − A), sorted by team, project and key.',
        source: { kind: 'reconcile' },
        spec: () => table('x.reconcile.table', 'Differences between the two sources', []),
      },
    ] satisfies ShowMePreset[]
  ).map((p) => [p.id, p]),
);

/** The preset of an id, or `null` (callers show an explicit notice, never a silent fallback). */
export function showMePreset(id: string | undefined): ShowMePreset | null {
  return (id && SHOW_ME_PRESETS[id]) || null;
}

/** Semantic fields a preset reads from its source (encodings, tooltip, transform inputs, pinned clauses; derived fields excluded). */
export function presetFields(p: ShowMePreset, checkId?: string): string[] {
  // The reconciliation table's columns come from the worker's diff (no canonical or model fields).
  if (p.source.kind === 'reconcile') return [];
  if (p.source.kind === 'compare') {
    const [a, b] = p.source.sides(checkId);
    return [p.source.by, a.field, b.field];
  }
  const s = p.spec(checkId);
  const e = s.encodings;
  const list = (v: string | string[] | undefined): string[] => (v === undefined ? [] : Array.isArray(v) ? v : [v]);
  const used = new Set<string>([...list(e.x), ...list(e.y), ...list(e.y2), ...list(e.series), ...list(e.start), ...list(e.end), ...list(e.tooltip), ...list(e.size)]);
  const derived = new Set<string>();
  for (const t of s.transforms ?? []) {
    switch (t.type) {
      case 'aggregate':
        t.groupBy.forEach((g) => used.add(g));
        for (const m of t.measures) {
          if (m.field) used.add(m.field);
          if (m.as !== m.field) derived.add(m.as);
        }
        break;
      case 'rolling':
      case 'cumulative':
        used.add(t.field);
        if (t.as && t.as !== t.field) derived.add(t.as);
        break;
      case 'ratio':
        used.add(t.numerator).add(t.denominator);
        derived.add(t.as);
        break;
      case 'sort':
        list(t.by).forEach((b) => used.add(b));
        break;
      default:
    }
  }
  for (const k of ['remainingStart', 'remainingEnd'] as const) {
    const v = s.options?.gantt?.[k];
    if (typeof v === 'string') used.add(v);
  }
  for (const c of p.pinned ?? []) if ('field' in c && typeof c.field === 'string') used.add(c.field);
  return [...used].filter((f) => !derived.has(f));
}
