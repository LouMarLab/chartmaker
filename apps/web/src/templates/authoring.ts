/**
 * Authoring of the built-in templates (dev-time). `buildBuiltinTemplates()` returns the definition envelopes that
 * `scripts/build-templates.ts` writes to `src/templates/builtin/*.json` – the shipped artefacts the app loads. A unit
 * test fails when the committed JSON drifts from this source.
 *
 * Every chart is a chart-engine preset (research A §8 K1–K4, research C §8 chart1–5: colours, gaps, titles, axis
 * formats) bound to semantic field names, with `options.dataSource` naming the table that feeds it. Templates carry
 * no data. The few constants used here come from the files: hulls S036–S042 and team sheets 610–700 (research A §1),
 * spike weeks 14 and 36 and the 0.85 / 1.15 ratio bands (PVA-01/04 defaults, docs/CHECKS.md), the PSR group and team
 * names (spec §4.1), the rating colours (PVA-11, `DATA_CONFIDENCE_COLOURS`) and the workbook texts quoted in
 * research A §2.3/§3/§5 and research C §4/§9.
 */
import type {
  CanonicalTableName,
  ChartDefinitionBody,
  ChartSpec,
  DashboardBody,
  DashboardItem,
  DatasetKind,
  DefinitionEnvelope,
  FilterClause,
  KpiSpec,
  ReportItem,
  ReportLayoutBody,
  RequiredField,
  TableColumnSpec,
  TemplateBody,
  TemplateParameter,
  TransformSpec,
} from '@chartmaker/contracts';
import { DATA_CONFIDENCE_COLOURS } from '@chartmaker/contracts';
import { bottlenecks, capacityHistory, capacityScenarios, PVA_COLORS, plannedVsActualShadedGap, pvaBlockWeekly, rebalancingBacklog, rebalancingResults, rebalancingResultsByHull, sCodeCumulativeGap, tradeInDetail } from '@chartmaker/chart-engine';
import { MODEL_SCHEMAS } from './modelTables';
import type { DataSourceSpec, ModelTableId } from './dataSource';

/** PvA S-codes in workbook order (research A §1; the TEMP Dashboard has no S036 column). */
const HULLS = ['S036', 'S037', 'S040', 'S041', 'S042'];
/** Team sheets in the Review (sheet 700 is fixed price, not reviewed). */
const REVIEW_SHEETS = ['610', '620', '630', '640', '650', '660', '670', '680', '690'];
/** Spike weeks (PVA-04 default) and ratio bands (PVA-01 defaults). */
const SPIKE_WEEKS = [14, 36];
const BAND_UNDER = 0.85;
const BAND_OVER = 1.15;
/** Display cap of the weekly productivity axis (a presentation choice, not data: 2 × the PVA-01 On-plan centre + headroom). */
const RATIO_AXIS_MAX = 3;

const PVA_KINDS: DatasetKind[] = ['pva-workbook'];
const P6_KINDS: DatasetKind[] = ['rebalancing-workbook', 'p6-assignments'];
const ALL_KINDS: DatasetKind[] = ['pva-workbook', 'psr-raw', 'p6-assignments', 'p6-history', 'rebalancing-workbook'];

// ── Helpers ──────────────────────────────────────────────────────────────────────────────────

const values = (id: string, field: string, vals: (string | number)[], mode: 'include' | 'exclude' = 'include'): FilterClause => ({ id, kind: 'values', field, mode, values: vals });

function bind(spec: ChartSpec, ds: DataSourceSpec): ChartSpec {
  return { ...spec, options: { ...(spec.options ?? {}), dataSource: ds } };
}

function chart(spec: ChartSpec, ds: DataSourceSpec, kinds: DatasetKind[], extra: Partial<ChartDefinitionBody> = {}): ChartDefinitionBody {
  return { spec: bind(spec, ds), datasetKinds: kinds, ...extra };
}

/**
 * Repeats a preset per value of `field` (engine small multiples) – aggregate and cumulative transforms gain the facet.
 * Scales are independent by default, like the workbook's separate charts (a small block stays readable next to a
 * large one); fonts and tick density are reduced for the smaller panels.
 */
function facetBy(spec: ChartSpec, field: string, columns: number, scales: 'shared' | 'independent' = 'independent'): ChartSpec {
  const transforms: TransformSpec[] = (spec.transforms ?? []).map((t) => {
    if (t.type === 'aggregate') return { ...t, groupBy: [field, ...t.groupBy] };
    if (t.type === 'cumulative' || t.type === 'rolling') return { ...t, groupBy: [field, ...(t.groupBy ?? [])] };
    if (t.type === 'sort') return { ...t, by: [field, ...(Array.isArray(t.by) ? t.by : [t.by])] };
    return t;
  });
  const small = { font: { size: 9 } };
  const axes: ChartSpec['axes'] = {
    ...spec.axes,
    x: { ...(spec.axes?.x ?? {}), labels: { ...(spec.axes?.x?.labels ?? {}), rotation: -45, interval: 'auto', overlap: 'hide', style: small } },
    y: { ...(spec.axes?.y ?? {}), labels: { ...(spec.axes?.y?.labels ?? {}), style: small }, ...(spec.axes?.y?.title ? { title: { text: typeof spec.axes.y.title === 'string' ? spec.axes.y.title : spec.axes.y.title.text, style: small } } : {}) },
  };
  const options = { ...(spec.options ?? {}), facet: { columns, scales } } as NonNullable<ChartSpec['options']>;
  if (options.gapColumns) options.gapColumns = { ...options.gapColumns, markers: false };
  return { ...spec, encodings: { ...spec.encodings, facet: field }, transforms, axes, legend: { ...(spec.legend ?? {}), style: small }, options };
}

/** Compact variant for small tiles (TEMP grid): smaller fonts, sparser labels, no legend. */
function compact(spec: ChartSpec): ChartSpec {
  const options = { ...(spec.options ?? {}) } as NonNullable<ChartSpec['options']>;
  if (options.gapColumns) options.gapColumns = { ...options.gapColumns, markers: false };
  return {
    ...spec,
    options,
    series: spec.series?.map((s) => ({ ...s, markers: false, style: { ...(s.style ?? {}), marker: { shape: 'none' } } })),
    legend: { visible: false },
    axes: {
      ...spec.axes,
      x: { ...(spec.axes?.x ?? {}), labels: { ...(spec.axes?.x?.labels ?? {}), rotation: 0, interval: 'auto', overlap: 'hide', style: { font: { size: 9 } } } },
      y: { ...(spec.axes?.y ?? {}), title: { text: '', visible: false }, displayUnits: 'thousands', showDisplayUnitsLabel: false, numberFormat: '#,##0"k"', labels: { style: { font: { size: 9 } } } },
    },
  };
}

function kpiChart(id: string, model: ModelTableId, field: string, label: string, numberFormat?: string): ChartDefinitionBody {
  const spec: ChartSpec = { specVersion: 1, id, title: label, type: 'kpi', encodings: { y: field }, options: { kpi: { label, value: 'last', sparkline: false, ...(numberFormat ? { numberFormat } : {}) } } };
  return { spec: bind(spec, { model }) };
}

function tableChart(id: string, title: string, model: ModelTableId, columns: (string | TableColumnSpec)[], opts: { totals?: boolean } = {}): ChartDefinitionBody {
  const schema = MODEL_SCHEMAS[model];
  const cols: TableColumnSpec[] = columns.map((c) => {
    const col = typeof c === 'string' ? { field: c } : c;
    const fd = schema.find((f) => f.name === col.field);
    return { label: fd?.label ?? col.field, ...(fd?.format ? { numberFormat: fd.format } : {}), ...col };
  });
  const spec: ChartSpec = {
    specVersion: 1,
    id,
    title,
    type: 'table',
    encodings: { tooltip: cols.map((c) => c.field) },
    options: { table: { columns: cols, zebra: true, ...(opts.totals ? { totals: true } : {}) } },
  };
  return { spec: bind(spec, { model }) };
}

function kpiTile(id: string, x: number, y: number, label: string, table: CanonicalTableName, measure: KpiSpec['measure'], format: string): DashboardItem {
  return { id, kind: 'kpi', x, y, w: 2, h: 2, title: label, kpi: { table, label, measure, format } };
}

function tile(id: string, x: number, y: number, w: number, h: number, title: string, c: ChartDefinitionBody): DashboardItem {
  return { id, kind: 'chart', x, y, w, h, title, chart: c };
}

function text(id: string, x: number, y: number, w: number, h: number, title: string, body: string): DashboardItem {
  return { id, kind: 'text', x, y, w, h, title, text: { text: body } };
}

function envelope(id: string, name: string, description: string, tags: string[], body: TemplateBody): DefinitionEnvelope<TemplateBody> {
  return { format: 'chartmaker.definition', formatVersion: 1, id: `builtin:${id}`, type: 'template', name, description, tags, schemaVersion: 1, visibility: 'team', body };
}

const req = (names: string[], tables?: CanonicalTableName[]): RequiredField[] => names.map((name) => ({ name, ...(tables ? { tables } : {}) }));

const W = { table: 'fact_weekly' } as const satisfies DataSourceSpec;

// ── 1. Per-team PvA dashboard ────────────────────────────────────────────────────────────────

const TEAM_PARAM: TemplateParameter = { name: 'teamSheet', label: 'Team sheet', field: 'teamSheet', default: '610' };
const TEAM_FILTER = values('tpl:teamSheet', 'teamSheet', ['{{teamSheet}}']);

function teamDashboard(): DefinitionEnvelope<TemplateBody> {
  const k2 = pvaBlockWeekly({ id: 'team-k2', block: '{{teamSheet}}', title: '{{teamSheet}} – all tables, weekly Planned vs Actual  (shaded gap: orange = actual > plan, green = actual < plan)', labelInterval: 2 });
  const k3 = pvaBlockWeekly({ id: 'team-k3', block: '{{teamSheet}}', mode: 'cumulative', title: '{{teamSheet}} – all tables, cumulative  (shaded gap: orange = actual > plan, green = actual < plan)', labelInterval: 2 });
  const k1 = facetBy(pvaBlockWeekly({ id: 'team-k1', title: 'Sub-team blocks – Planned vs Actual  (shaded gap: orange = actual > plan, green = actual < plan)', labelInterval: 6 }), 'workstream', 3);
  const k4 = facetBy(sCodeCumulativeGap({ id: 'team-k4', title: 'S-code cumulative Planned vs Actual' }), 'hull', 3);
  const main: DashboardBody = {
    layout: { columns: 12, rowHeight: 80, gap: 12, breakpoints: { '860': 1 } },
    sharedFilters: [TEAM_FILTER],
    filterScope: 'global',
    crossFilter: true,
    items: [
      kpiTile('kpi-planned', 0, 0, 'Total planned (hrs)', 'fact_weekly', { as: 'v', agg: 'sum', field: 'planned' }, '#,##0'),
      kpiTile('kpi-actual', 2, 0, 'Total actual (hrs)', 'fact_weekly', { as: 'v', agg: 'sum', field: 'actual' }, '#,##0'),
      kpiTile('kpi-variance', 4, 0, 'Variance: actual – planned', 'fact_weekly', { as: 'v', agg: 'sum', field: 'gap' }, '#,##0'),
      kpiTile('kpi-ratio', 6, 0, 'Planned ÷ Actual', 'fact_weekly', { as: 'v', agg: 'ratio', numerator: { agg: 'sum', field: 'planned' }, denominator: { agg: 'sum', field: 'actual' } }, '0.0000'),
      tile('kpi-weeks-over', 8, 0, 2, 2, 'Weeks actual > planned', kpiChart('kpi-weeks-over', 'review.sheets', 'weeksOver', 'Weeks actual > planned', '0')),
      tile('kpi-streak', 10, 0, 2, 2, 'Current streak (weeks)', kpiChart('kpi-streak', 'review.sheets', 'currentStreak', 'Current streak (weeks)', '0')),
      tile('k2', 0, 2, 6, 5, 'All tables – weekly', chart(k2, W, PVA_KINDS)),
      tile('k3', 6, 2, 6, 5, 'All tables – cumulative', chart(k3, W, PVA_KINDS)),
      tile('k1', 0, 7, 12, 9, 'Sub-team blocks (one panel per block)', chart(k1, W, PVA_KINDS)),
      tile('k4', 0, 16, 12, 7, 'S-code cumulative (workbook stacked-column gap)', chart(k4, W, PVA_KINDS)),
    ],
  };
  const p700 = (s: ChartSpec): ChartSpec => s;
  const fixed: DashboardBody = {
    ...main,
    items: [
      kpiTile('kpi-planned', 0, 0, 'Total planned (hrs)', 'fact_weekly', { as: 'v', agg: 'sum', field: 'planned' }, '#,##0'),
      text('note-700', 2, 0, 10, 2, 'Fixed-price contracts', 'Sheet 700 holds the fixed-price (7xx turnkey) contracts. Actual hours are currently missing from all 24 tables, so these charts show Planned (earned) hours only.'),
      tile('k2', 0, 2, 6, 5, 'All tables – weekly (planned only)', chart(p700(pvaBlockWeekly({ id: 'team700-k2', plannedOnly: true, title: '700 – all tables, weekly Planned', labelInterval: 2 })), W, PVA_KINDS)),
      tile('k3', 6, 2, 6, 5, 'All tables – cumulative (planned only)', chart(pvaBlockWeekly({ id: 'team700-k3', plannedOnly: true, mode: 'cumulative', title: '700 – all tables, cumulative Planned', labelInterval: 2 }), W, PVA_KINDS)),
      tile('k1', 0, 7, 12, 14, 'Contract blocks (planned only)', chart(facetBy(pvaBlockWeekly({ id: 'team700-k1', plannedOnly: true, title: 'Contract blocks – weekly Planned', labelInterval: 8 }), 'workstream', 4), W, PVA_KINDS)),
    ],
  };
  return envelope(
    'pva.teamDashboard',
    'Per-team Planned vs Actual dashboard',
    'Mirrors one team sheet (610 … 700): the dashboard metrics, the ALL TABLES weekly and cumulative charts with orange/green up-down bars, one panel per sub-team block and the S-code cumulative gap charts. Sheet 700 shows Planned only.',
    ['pva', 'team sheet', 'K1', 'K2', 'K3', 'K4'],
    {
      templateKind: 'builtin',
      category: 'Planned vs Actual',
      datasetKinds: PVA_KINDS,
      requiredFields: req(['teamSheet', 'workstream', 'hull', 'isoWeek', 'planned', 'actual', 'gap'], ['fact_weekly']),
      parameters: [TEAM_PARAM],
      dashboards: [
        { key: 'default', name: 'Team sheet {{teamSheet}}', body: main },
        { key: 'teamSheet=700', name: 'Sheet 700 – fixed-price contracts', body: fixed },
      ],
    },
  );
}

// ── 2. ALL TABLES totals ─────────────────────────────────────────────────────────────────────

function allTables(): DefinitionEnvelope<TemplateBody> {
  const totals: ChartSpec = {
    specVersion: 1,
    id: 'all-tables-totals',
    title: 'ALL TABLES totals by team sheet',
    type: 'table',
    encodings: { tooltip: ['teamSheet', 'planned', 'actual', 'gap', 'ratio'] },
    options: {
      table: {
        columns: [
          { field: 'teamSheet', label: 'Team sheet' },
          { field: 'planned', label: 'Total planned (hrs)', numberFormat: '#,##0' },
          { field: 'actual', label: 'Total actual (hrs)', numberFormat: '#,##0' },
          { field: 'gap', label: 'Variance: actual – planned', numberFormat: '#,##0' },
          { field: 'ratio', label: 'Planned ÷ Actual', numberFormat: '0.0000', total: 'none' },
        ],
        totals: true,
        zebra: true,
      },
    },
  };
  const k2 = facetBy(pvaBlockWeekly({ id: 'all-k2', title: 'ALL TABLES – weekly Planned vs Actual  (shaded gap: orange = actual > plan, green = actual < plan)', labelInterval: 8 }), 'teamSheet', 4);
  const k3 = facetBy(pvaBlockWeekly({ id: 'all-k3', mode: 'cumulative', title: 'ALL TABLES – cumulative  (shaded gap: orange = actual > plan, green = actual < plan)', labelInterval: 8 }), 'teamSheet', 4);
  const body: DashboardBody = {
    layout: { columns: 12, rowHeight: 80, gap: 12, breakpoints: { '860': 1 } },
    sharedFilters: [],
    filterScope: 'global',
    crossFilter: true,
    items: [tile('totals', 0, 0, 12, 5, 'Totals by team sheet', chart(totals, W, PVA_KINDS)), tile('k2', 0, 5, 12, 9, 'Weekly totals (K2)', chart(k2, W, PVA_KINDS)), tile('k3', 0, 14, 12, 9, 'Cumulative totals (K3)', chart(k3, W, PVA_KINDS))],
  };
  return envelope('pva.allTables', 'ALL TABLES totals', 'The “<team> – ALL TABLES” block of every team sheet: total and cumulative Planned and Actual by week (recomputed from the sub-team blocks, as the workbook’s own formulas do), one panel per sheet, plus the totals table.', ['pva', 'ALL TABLES', 'K2', 'K3'], {
    templateKind: 'builtin',
    category: 'Planned vs Actual',
    datasetKinds: PVA_KINDS,
    requiredFields: req(['teamSheet', 'isoWeek', 'planned', 'actual', 'gap', 'ratio'], ['fact_weekly']),
    dashboards: [{ key: 'default', name: 'ALL TABLES totals', body }],
  });
}

// ── 3. Project Cumulative S-curves ───────────────────────────────────────────────────────────

function projectCumulative(): DefinitionEnvelope<TemplateBody> {
  const native = facetBy(plannedVsActualShadedGap({ id: 'pc-native', cumulative: true, title: 'Cumulative Planned vs Actual by S-code (shaded gap)' }), 'hull', 3);
  if (native.options?.shadedGap) native.options.shadedGap = { ...native.options.shadedGap, aboveColor: '#70AD47', belowColor: '#E53935', aboveLabel: 'Planned > Actual', belowLabel: 'Actual > Planned', lastPointLabel: false };
  native.series = [
    { key: 'planned', label: 'Planned (earned hrs)', style: { stroke: { color: '#4472C4', width: 3 } } },
    { key: 'actual', label: 'Actual (hrs worked)', style: { stroke: { color: '#ED7D31', width: 3 } } },
  ];
  const k4 = facetBy(sCodeCumulativeGap({ id: 'pc-k4', title: 'Cumulative Planned vs Actual by S-code (workbook stacked-column gap)' }), 'hull', 3);
  const table: ChartSpec = {
    specVersion: 1,
    id: 'pc-table',
    title: 'Cumulative hours by S-code',
    type: 'table',
    encodings: { tooltip: ['hull', 'planned', 'actual', 'gap', 'ratio'] },
    options: { table: { columns: [{ field: 'hull', label: 'S-code' }, { field: 'planned', label: 'Cumulative planned', numberFormat: '#,##0' }, { field: 'actual', label: 'Cumulative actual', numberFormat: '#,##0' }, { field: 'gap', label: 'Actual − Planned', numberFormat: '#,##0' }, { field: 'ratio', label: 'Planned ÷ Actual', numberFormat: '0.0000', total: 'none' }], totals: true } },
  };
  const body: DashboardBody = {
    layout: { columns: 12, rowHeight: 80, gap: 12, breakpoints: { '860': 1 } },
    sharedFilters: [TEAM_FILTER],
    filterScope: 'global',
    crossFilter: true,
    items: [tile('native', 0, 0, 12, 8, 'Shaded-gap S-curves (native)', chart(native, W, PVA_KINDS)), tile('k4', 0, 8, 12, 8, 'Stacked-column gap (as in the workbook)', chart(k4, W, PVA_KINDS)), tile('table', 0, 16, 12, 4, 'Cumulative hours by S-code', chart(table, W, PVA_KINDS))],
  };
  return envelope('pva.projectCumulative', 'Project Cumulative S-curves (shaded gap)', 'The “6x0 Project Cumulative Data” sheets: cumulative Planned vs Actual per S-code with the gap shaded green where Planned leads and red where Actual leads – natively, with exact crossovers and no helper rows – plus the workbook’s stacked-column gap version.', ['pva', 'cumulative', 'shaded gap', 'K4'], {
    templateKind: 'builtin',
    category: 'Planned vs Actual',
    datasetKinds: PVA_KINDS,
    requiredFields: req(['teamSheet', 'hull', 'isoWeek', 'planned', 'actual', 'gap', 'ratio'], ['fact_weekly']),
    parameters: [TEAM_PARAM],
    dashboards: [{ key: 'default', name: 'Project cumulative – {{teamSheet}}', body }],
  });
}

// ── 4. 610–690 Review report ─────────────────────────────────────────────────────────────────

const A3_LANDSCAPE: ReportLayoutBody['page'] = { size: 'A3', orientation: 'landscape', marginsMm: { top: 12, right: 12, bottom: 12, left: 12 } };

function ri(id: string, kind: ReportItem['kind'], x: number, y: number, w: number, h: number, extra: Partial<ReportItem> = {}): ReportItem {
  return { id, kind, x, y, w, h, ...extra };
}

function review(): DefinitionEnvelope<TemplateBody> {
  const hk = (id: string, x: number, field: string, label: string, fmt: string): ReportItem => ri(id, 'chart', x, 1, 2, 2, { title: label, chart: kpiChart(id, 'review.headline', field, label, fmt) });
  const metricCols = ['planned', 'worked', 'ratio', 'gap', 'recentRatio', 'zeroPlannedShare', 'spikeShare', 'negativePairs'];
  const sheets = tableChart('rv-sheets', '01 Sheet comparison', 'review.sheets', ['teamSheet', 'workstreams', ...metricCols, 'activeTeams', 'recentPlanned', 'recentWorked'], { totals: false });
  const hulls = tableChart('rv-hulls', '02 S-code comparison', 'review.hulls', ['hull', ...metricCols, 'activePairs', 'recentPlanned', 'recentWorked', 'slotRange']);
  // The rating reason (workbook column N) is long; it is the PVA-11 finding text on the Checks page.
  const wsCols = ['teamSheet', 'workstream', 'planned', 'worked', 'ratio', 'gap', 'zeroPlannedShare', 'spikeShare', 'negativePairs', 'activePairs', 'recentPlanned', 'recentWorked', 'rating'];
  const ws = (id: string, sheets: string[]): ChartDefinitionBody => ({ ...tableChart(id, '04 All workstreams', 'review.workstreams', wsCols), pinnedFilters: [values(`${id}:sheets`, 'teamSheet', sheets)] });
  const reg = (id: string, sheets: string[]): ChartDefinitionBody => ({ ...tableChart(id, 'Negative-pair register', 'review.register', ['teamSheet', 'workstream', 'hull', 'weekLabel', 'planned', 'worked', 'cells', 'classification']), pinnedFilters: [values(`${id}:sheets`, 'teamSheet', sheets)] });
  const ratings: ChartSpec = {
    specVersion: 1,
    id: 'rv-ratings',
    title: 'Data-confidence ratings',
    type: 'bar',
    encodings: { x: 'rating', y: 'workstreams' },
    series: [{ key: 'workstreams', label: 'Workstreams', points: (Object.keys(DATA_CONFIDENCE_COLOURS) as (keyof typeof DATA_CONFIDENCE_COLOURS)[]).map((r) => ({ match: { x: r }, style: { fill: DATA_CONFIDENCE_COLOURS[r].light } })) }],
    dataLabels: { visible: true, position: 'outsideEnd', numberFormat: '0' },
    legend: { visible: false },
    axes: { y: { numberFormat: '0', gridlines: { major: false } } },
  };
  const weeklyChart: ChartSpec = {
    specVersion: 1,
    id: 'rv-weekly',
    title: 'Weekly totals – Planned and Worked by slot (W14 and W36 are the spike weeks)',
    type: 'column',
    encodings: { x: 'weekLabel', y: ['planned', 'worked'] },
    series: [
      { key: 'planned', label: 'Planned', style: { fill: PVA_COLORS.planned } },
      { key: 'worked', label: 'Worked', style: { fill: PVA_COLORS.actual } },
    ],
    referenceLines: SPIKE_WEEKS.map((w) => ({ id: `spike-${w}`, axis: 'x' as const, value: `Week ${w}`, label: { text: `W${w} spike`, position: 'end' as const }, style: { stroke: { color: '#7F7F7F', width: 1, dash: 'dash' } }, layer: 'below' as const })),
    options: { bar: { gapWidth: 40 } },
    axes: { x: { labels: { interval: 2, rotation: -45 } }, y: { numberFormat: '#,##0', title: 'Hours' } },
    legend: { position: 'top' },
  };
  const how =
    '**How to read this report**\n' +
    'Planned = PSR Period Progress (hours credited); Worked = Period Actual (hours worked). Planned ÷ Worked above 1 means more hours were credited than worked.\n' +
    '**Ratings** (first rule that holds, default thresholds – edit them in Settings → Checks):\n' +
    '• No evidence – every slot blank or all recorded hours zero.\n' +
    '• Not comparable – indirect codes reported as booked (693, 697).\n' +
    '• Insufficient – fewer than 10 nonzero pairs, or no worked hours.\n' +
    '• High review – more than 20% of worked hours at zero Planned, more than 50% of Planned in W14+W36, or any one-sided blank, internal gap or non-numeric slot.\n' +
    '• Good – no negative pairs, at most 5% worked at zero Planned and at most 25% of Planned in W14+W36.\n' +
    '• Review – everything else.\n' +
    'Every value on these pages is recomputed live from the uploaded team sheets by the checks library and follows the filter panel.';
  const audit =
    '**05 Weekly evidence and source audit**\n' +
    'Each workstream has five S-code rows of 52 week slots (Planned above Actual). The audit counts slots where exactly one of the pair is blank between the first and last reported week (one-sided blank), slots where both are blank inside that range (internal gap) and slots holding text or an error value (non-numeric). Slots are column positions, as in the workbook (Settings → Checks → slot mode switches to report weeks).';
  const report: ReportLayoutBody = {
    page: A3_LANDSCAPE,
    grid: { columns: 12, rows: 20, gutterMm: 4, snap: true },
    layoutMode: 'fixed',
    header: { left: '610–690 | Trends & data confidence', center: '{datasetName}', right: 'Report week {reportWeek}', heightMm: 8 },
    footer: { left: 'Data date {dataDate} · Filters: {filters}', right: 'Page {page} of {pages} · Chartmaker {appVersion}', heightMm: 8 },
    pages: [
      {
        id: 'summary',
        name: 'Summary',
        items: [
          ri('title', 'sectionTitle', 0, 0, 12, 1, { text: { text: '610–690 | TRENDS & DATA CONFIDENCE', variant: 'heading' } }),
          hk('h-planned', 0, 'planned', 'Planned (hrs)', '#,##0'),
          hk('h-worked', 2, 'worked', 'Worked (hrs)', '#,##0'),
          hk('h-ratio', 4, 'ratio', 'Planned ÷ Worked', '0.0000'),
          hk('h-recent', 6, 'recentRatio', 'Recent (W40–43) Planned ÷ Worked', '0.0000'),
          hk('h-spike', 8, 'spikeShare', 'W14+W36 share of Planned', '0.0%'),
          hk('h-exspike', 10, 'exSpikeRatio', 'Planned ÷ Worked excluding W14+W36 (timing sensitivity only)', '0.0%'),
          ri('sheets', 'chart', 0, 3, 8, 9, { title: '01 Sheet comparison', chart: sheets }),
          ri('how', 'text', 8, 3, 4, 9, { text: { text: how } }),
          ri('ratings', 'chart', 8, 12, 4, 7, { title: 'Data-confidence ratings', chart: { spec: bind(ratings, { model: 'review.ratings' }) } }),
          ri('hulls', 'chart', 0, 12, 8, 7, { title: '02 S-code comparison', chart: hulls }),
        ],
      },
      { id: 'ws-1', name: 'Workstreams 610–640', items: [ri('ws1-title', 'sectionTitle', 0, 0, 12, 1, { text: { text: '04 All workstreams – sheets 610 to 640', variant: 'heading' } }), ri('ws1', 'chart', 0, 1, 12, 19, { title: 'Workstreams 610–640', chart: ws('rv-ws1', REVIEW_SHEETS.slice(0, 4)) })] },
      { id: 'ws-2', name: 'Workstreams 650–690', items: [ri('ws2-title', 'sectionTitle', 0, 0, 12, 1, { text: { text: '04 All workstreams – sheets 650 to 690', variant: 'heading' } }), ri('ws2', 'chart', 0, 1, 12, 19, { title: 'Workstreams 650–690', chart: ws('rv-ws2', REVIEW_SHEETS.slice(4)) })] },
      {
        id: 'weekly',
        name: 'Weekly totals and audit',
        items: [
          ri('wk-title', 'sectionTitle', 4, 0, 8, 1, { text: { text: 'Weekly totals and numeric-slot audit', variant: 'heading' } }),
          ri('wk-table', 'chart', 0, 0, 4, 20, { title: 'Weekly totals by slot', chart: tableChart('rv-weekly-table', 'Weekly totals', 'review.weekly', ['weekLabel', 'planned', 'worked', 'ratio', 'gap'], { totals: true }) }),
          ri('wk-chart', 'chart', 4, 1, 8, 9, { title: 'Weekly totals', chart: { spec: bind(weeklyChart, { model: 'review.weekly' }) } }),
          ri('au-slots', 'chart', 4, 10, 2, 2, { title: 'Pair slots audited', chart: kpiChart('au-slots', 'review.headline', 'pairSlots', 'Pair slots audited', '#,##0') }),
          ri('au-one', 'chart', 6, 10, 2, 2, { title: 'One-sided blanks', chart: kpiChart('au-one', 'review.headline', 'oneSidedBlanks', 'One-sided blanks', '0') }),
          ri('au-gaps', 'chart', 8, 10, 2, 2, { title: 'Internal gaps', chart: kpiChart('au-gaps', 'review.headline', 'internalGaps', 'Internal gaps', '0') }),
          ri('au-nn', 'chart', 10, 10, 2, 2, { title: 'Non-numeric entries', chart: kpiChart('au-nn', 'review.headline', 'nonNumeric', 'Non-numeric entries', '0') }),
          ri('au-text', 'text', 4, 12, 8, 8, { text: { text: audit } }),
        ],
      },
      { id: 'reg-1', name: 'Negative pairs 610–640', items: [ri('reg1-title', 'sectionTitle', 0, 0, 12, 1, { text: { text: 'Negative-pair register – sheets 610 to 640 (validate reversal / correction; not automatically an error)', variant: 'heading' } }), ri('reg1', 'chart', 0, 1, 12, 19, { title: 'Negative pairs 610–640', chart: reg('rv-reg1', REVIEW_SHEETS.slice(0, 4)) })] },
      { id: 'reg-2', name: 'Negative pairs 650–690', items: [ri('reg2-title', 'sectionTitle', 0, 0, 12, 1, { text: { text: 'Negative-pair register – sheets 650 to 690', variant: 'heading' } }), ri('reg2', 'chart', 0, 1, 12, 19, { title: 'Negative pairs 650–690', chart: reg('rv-reg2', REVIEW_SHEETS.slice(4)) })] },
    ],
  };
  return envelope('pva.review', '610–690 Review report', 'The workbook’s 610–690 Review rebuilt live: headline metrics, the sheet and S-code comparisons, all 62 workstreams with their data-confidence ratings, weekly totals, the numeric-slot audit and the negative-pair register with cell references – every value computed by the checks library from the uploaded team sheets.', ['pva', 'review', 'data confidence', 'PVA-11'], {
    templateKind: 'builtin',
    category: 'Planned vs Actual',
    datasetKinds: PVA_KINDS,
    requiredFields: [...new Set(['teamSheet', 'workstream', 'hull', 'planned', 'worked', 'ratio', 'rating', 'cells'])].map((name) => ({ name })),
    report: { key: 'report', name: '610–690 Review', body: report },
  });
}

// ── 5. Productivity Report ───────────────────────────────────────────────────────────────────

/** Section I panels: PSR groups / team codes and names from spec §4.1 (output proxy = earned hours). */
const OUTPUT_SECTIONS: { title: string; teams: string[] }[] = [
  { title: '•Section Block Assembly', teams: ['641', '643'] },
  { title: '•Shop Outfitting', teams: ['661', '662', '663', '664', '665', '667', '668', '669'] },
  { title: '•Grand Block Assembly', teams: ['642', '644', '645', '646', '647', '648'] },
  { title: '•Shop Painting', teams: ['671'] },
];

function productivity(): DefinitionEnvelope<TemplateBody> {
  const output = (i: number, s: { title: string; teams: string[] }): ReportItem => {
    const spec: ChartSpec = {
      specVersion: 1,
      id: `prod-out-${i}`,
      title: `${s.title.replace('•', '')} – earned vs worked hours`,
      type: 'column',
      encodings: { x: 'isoWeek', y: ['planned', 'actual'] },
      series: [
        { key: 'planned', label: 'Earned (Planned) hrs', style: { fill: PVA_COLORS.planned } },
        { key: 'actual', label: 'Worked (Actual) hrs', type: 'line', style: { stroke: { color: PVA_COLORS.actual, width: 2 } } },
      ],
      options: { bar: { gapWidth: 50 } },
      axes: { x: { labels: { interval: 'auto', overlap: 'hide', rotation: 0, style: { font: { size: 9 } } } }, y: { numberFormat: '#,##0', title: 'Hours per week', labels: { style: { font: { size: 9 } } } } },
      legend: { position: 'top', style: { font: { size: 9 } } },
      emptyCells: 'gap',
    };
    return ri(`out-${i}`, 'chart', 0, 1 + i * 5, 6, 5, { title: `${s.title} (teams ${s.teams.join(', ')})`, chart: chart(spec, W, PVA_KINDS, { pinnedFilters: [values(`out-${i}:team`, 'team', s.teams)] }) });
  };
  const prodSpec = (id: string, title: string): ChartSpec => ({
    specVersion: 1,
    id,
    title,
    type: 'line',
    encodings: { x: 'isoWeek', y: 'ratio' },
    series: [{ key: 'ratio', label: 'Planned ÷ Worked', style: { stroke: { color: PVA_COLORS.planned, width: 2 } }, markers: true }],
    referenceBands: [{ id: 'on-plan', axis: 'y', from: BAND_UNDER, to: BAND_OVER, label: { text: 'On plan (0.85–1.15)', position: 'start' }, style: { fill: '#A9D18E', opacity: 0.25 }, layer: 'below' }],
    referenceLines: [{ id: 'one', axis: 'y', value: 1, style: { stroke: { color: '#7F7F7F', width: 1, dash: 'dash' } }, layer: 'below' }],
    subtitle: { text: `Axis capped at ${RATIO_AXIS_MAX}: spike-week postings (W${SPIKE_WEEKS.join(', W')}) run off the top`, style: { font: { size: 9 } } },
    axes: { x: { labels: { interval: 'auto', overlap: 'hide', rotation: 0, style: { font: { size: 9 } } } }, y: { numberFormat: '0.0', title: 'Planned ÷ Worked', min: 0, max: RATIO_AXIS_MAX, labels: { style: { font: { size: 9 } } } } },
    legend: { visible: false },
    emptyCells: 'gap',
  });
  const right = (i: number, sheet: string | null, y: number, h: number): ReportItem =>
    ri(`prod-${sheet ?? 'total'}`, 'chart', 6, y, 6, h, {
      title: sheet ? `${sheet}` : 'Total (610–690)',
      chart: chart(prodSpec(`prod-${sheet ?? 'total'}`, `${sheet ?? 'Total'} – weekly productivity (Planned ÷ Worked)`), W, PVA_KINDS, { pinnedFilters: [values(`prod-${i}:sheet`, 'teamSheet', sheet ? [sheet] : REVIEW_SHEETS)] }),
    });
  const report: ReportLayoutBody = {
    page: { size: 'A3', orientation: 'portrait', marginsMm: { top: 12, right: 12, bottom: 12, left: 12 } },
    grid: { columns: 12, rows: 21, gutterMm: 4, snap: true },
    layoutMode: 'fixed',
    header: { left: 'Productivity Report', center: '{datasetName}', right: 'Report week {reportWeek}', heightMm: 8 },
    footer: { left: 'Data date {dataDate} · Filters: {filters}', right: 'Page {page} of {pages} · Chartmaker {appVersion}', heightMm: 8 },
    pages: [
      {
        id: 'p1',
        name: 'Production output and productivity',
        items: [
          ri('s1', 'sectionTitle', 0, 0, 6, 1, { text: { text: 'Ⅰ. Weekly Production Output Status', variant: 'heading' } }),
          ri('s2', 'sectionTitle', 6, 0, 6, 1, { text: { text: 'Ⅱ. Weekly Productivity Status', variant: 'heading' } }),
          ...OUTPUT_SECTIONS.map((s, i) => output(i, s)),
          right(0, null, 1, 4),
          ...['610', '620', '630', '640'].map((s, i) => right(i + 1, s, 5 + i * 4, 4)),
        ],
      },
      {
        id: 'p2',
        name: 'Productivity (continued)',
        items: [
          ri('s2b', 'sectionTitle', 0, 0, 12, 1, { text: { text: 'Ⅱ. Weekly Productivity Status (continued: 650 – 690)', variant: 'heading' } }),
          ...['650', '660', '670', '680', '690'].map((s, i) => ({ ...right(i + 5, s, 1 + Math.floor(i / 2) * 6, 6), x: (i % 2) * 6 })),
          ri('note', 'text', 6, 13, 6, 6, { text: { text: '**About this report**\nThe workbook’s Productivity Report is a laid-out page without data (two section headings and panel labels). Section I shows earned (Planned = PSR Period Progress) against worked hours for the teams of each production area, the only output measure in the uploads; physical output (blocks, tonnes, m²) is not in any uploaded file. Section II shows Planned ÷ Worked per week with the On-plan band 0.85–1.15.' } }),
        ],
      },
    ],
  };
  return envelope('pva.productivity', 'Productivity Report', 'The workbook’s Productivity Report page: Section I “Weekly Production Output Status” (Section Block Assembly, Shop Outfitting, Grand Block Assembly, Shop Painting) and Section II “Weekly Productivity Status” (Total, 610, 620, 630, 640 … 690).', ['pva', 'productivity', 'report'], {
    templateKind: 'builtin',
    category: 'Planned vs Actual',
    datasetKinds: PVA_KINDS,
    requiredFields: req(['team', 'teamSheet', 'isoWeek', 'planned', 'actual', 'ratio'], ['fact_weekly']),
    report: { key: 'report', name: 'Productivity Report', body: report },
  });
}

// ── 6. TEMP Dashboard grid ───────────────────────────────────────────────────────────────────

function tempDashboardGrid(): DefinitionEnvelope<TemplateBody> {
  const repeat = values('tpl:repeat', 'teamSheet', ['{{repeat}}']);
  const overall = compact(pvaBlockWeekly({ id: 'temp-overall', mode: 'cumulative', title: '{{repeat}} – all tables, cumulative' }));
  const cells: DashboardItem[] = [tile('overall', 0, 0, 2, 3, '{{repeat}} · Overall', chart(overall, W, PVA_KINDS, { pinnedFilters: [repeat] }))];
  HULLS.slice(1).forEach((h, i) => {
    const spec = compact(sCodeCumulativeGap({ id: `temp-${h}`, hull: h, title: `{{repeat}} – ${h} cumulative` }));
    cells.push(tile(`hull-${h}`, 2 + i * 2, 0, 2, 3, `{{repeat}} · ${h}`, chart(spec, W, PVA_KINDS, { pinnedFilters: [repeat, values(`temp:${h}`, 'hull', [h])] })));
  });
  const body: DashboardBody = {
    layout: { columns: 10, rowHeight: 64, gap: 8, breakpoints: { '860': 2 } },
    sharedFilters: [values('tpl:sheets', 'teamSheet', REVIEW_SHEETS)],
    filterScope: 'global',
    crossFilter: false,
    repeatBy: { field: 'teamSheet', values: ['*', ...REVIEW_SHEETS], direction: 'rows' },
    items: cells,
  };
  return envelope('pva.tempDashboard', 'TEMP Dashboard grid', 'The TEMP Dashboard as small multiples: columns Overall / S037 / S040 / S041 / S042, rows Cumulative (all sheets) and 610 … 690. Every cell is filled from the data (the workbook only filled the 610 and 620 S-code cells and showed the 640 charts in the 630 band).', ['pva', 'small multiples', 'TEMP Dashboard'], {
    templateKind: 'builtin',
    category: 'Planned vs Actual',
    datasetKinds: PVA_KINDS,
    requiredFields: req(['teamSheet', 'hull', 'isoWeek', 'planned', 'actual'], ['fact_weekly']),
    dashboards: [{ key: 'default', name: 'TEMP Dashboard', body }],
  });
}

// ── 7–12. Rebalancing ────────────────────────────────────────────────────────────────────────

const RB_GRID: DashboardBody['layout'] = { columns: 12, rowHeight: 80, gap: 12, breakpoints: { '860': 1 } };
const rbChart = (spec: ChartSpec, model: ModelTableId): ChartDefinitionBody => chart(spec, { model }, P6_KINDS);
const rbKpi = (id: string, x: number, y: number, field: string, label: string, fmt: string): DashboardItem => tile(id, x, y, 3, 2, label, kpiChart(id, 'rebalance.summary', field, label, fmt));
const NOT_A_SCHEDULE = 'A capacity check, not a schedule: the model never starts work before its P6 date and does not re-run P6 logic. Finish quarters are the earliest possible at the measured capacity; use the lag as the warning sign. Levers are on the Rebalancing page.';

function rbDashboard(id: string, name: string, description: string, tags: string[], items: DashboardItem[], fields: string[]): DefinitionEnvelope<TemplateBody> {
  return envelope(id, name, description, ['rebalancing', ...tags], {
    templateKind: 'builtin',
    category: 'Rebalancing',
    datasetKinds: P6_KINDS,
    requiredFields: fields.map((n) => ({ name: n })),
    dashboards: [{ key: 'default', name, body: { layout: RB_GRID, sharedFilters: [], filterScope: 'global', crossFilter: false, items } }],
  });
}

function rbResults(): DefinitionEnvelope<TemplateBody> {
  return rbDashboard(
    'rb.results',
    'Rebalancing Results',
    'The Results sheet: summary, planned demand vs rebalanced hours with available capacity by quarter (chart1) in total and per hull, backlog behind the P6 plan (chart2), finishes by hull and the data checks.',
    ['Results', 'chart1', 'chart2'],
    [
      text('basis', 0, 0, 12, 1, 'Basis', NOT_A_SCHEDULE),
      rbKpi('k-rem', 0, 1, 'remainingP6', 'Remaining in P6 (hrs)', '#,##0'),
      rbKpi('k-margin', 3, 1, 'marginApplied', 'Margin applied', '0.0%'),
      rbKpi('k-incl', 6, 1, 'remainingInclMargin', 'Remaining incl. margin (hrs)', '#,##0'),
      rbKpi('k-cap', 9, 1, 'capacityInUse', 'Capacity in use (hrs/week)', '#,##0'),
      rbKpi('k-p6', 0, 3, 'p6Finish', 'P6 finish', ''),
      rbKpi('k-reb', 3, 3, 'rebalancedFinish', 'Rebalanced finish', ''),
      rbKpi('k-peak', 6, 3, 'peakBacklog', 'Peak backlog (hrs)', '#,##0'),
      rbKpi('k-lag', 9, 3, 'longestLag', 'Longest lag (quarters)', '0'),
      tile('chart1', 0, 5, 12, 5, 'Planned demand, rebalanced plan and available capacity', rbChart(rebalancingResults({ id: 'rb-chart1' }), 'rebalance.quarters')),
      tile('chart1-hulls', 0, 10, 12, 6, 'By hull – planned demand, rebalanced plan and available capacity', rbChart(rebalancingResultsByHull({ id: 'rb-chart1-hulls' }), 'rebalance.projectQuarters')),
      tile('chart2', 0, 16, 12, 4, 'Backlog – hours behind the P6 plan', rbChart(rebalancingBacklog({ id: 'rb-chart2' }), 'rebalance.quarters')),
      tile('projects', 0, 20, 12, 3, 'By project', tableChart('rb-projects', 'By project', 'rebalance.projects', ['hull', 'priority', 'requiredInclMargin', 'p6Finish', 'rebalancedFinish', 'changeQuarters', 'notScheduled'])),
      tile('checks', 0, 23, 12, 6, 'Data checks', tableChart('rb-checks', 'Data checks', 'rebalance.dataChecks', ['id', 'check', 'value', 'status'])),
    ],
    ['quarter', 'demand', 'rebalanced', 'capacity', 'backlog', 'hull', 'p6Finish', 'rebalancedFinish'],
  );
}

function rbScenarios(): DefinitionEnvelope<TemplateBody> {
  return rbDashboard(
    'rb.scenarios',
    'Capacity scenarios',
    'Results rows 21–25: the same plan worked out at the capacity in use, the Recent 26-week and the Best 13-week capacity – finishes, longest lag and peak backlog – with the backlog of the two measured bases overlaid and the difference shaded.',
    ['scenarios', 'scenario overlay'],
    [
      text('basis', 0, 0, 12, 1, 'Basis', NOT_A_SCHEDULE),
      tile('table', 0, 1, 12, 3, 'Capacity scenarios', tableChart('rb-scen', 'Capacity scenarios', 'rebalance.scenarios', ['scenario', 'capacity', 'finishes', 'longestLag', 'peakBacklog', 'notScheduled'])),
      tile('overlay', 0, 4, 12, 5, 'Backlog by quarter – Recent vs Best capacity', rbChart(capacityScenarios({ id: 'rb-overlay', a: 'backlogRecent', b: 'backlogBest', aLabel: 'Recent 26-week capacity', bLabel: 'Best 13-week capacity' }), 'rebalance.quarters')),
      tile('quarters', 0, 9, 12, 6, 'Quarter by quarter', tableChart('rb-quarters', 'Quarter by quarter', 'rebalance.quarters', ['quarter', 'workingWeeks', 'capacity', 'demand', 'rebalanced', 'backlog', 'lag', 'backlogRecent', 'backlogBest'])),
    ],
    ['quarter', 'backlogRecent', 'backlogBest', 'scenario', 'finishes'],
  );
}

const CAUSES =
  '**Causes – how each is recognised** (Bottlenecks sheet, section 4)\n' +
  '• Not enough capacity – the weekly rate needed to hold the P6 finish is higher than the best rate the trade has sustained for 13 weeks.\n' +
  '• Overdue work dated on the data date – at least half of the trade’s peak backlog is hours that P6 dates in the first week.\n' +
  '• Peak overload (timing) – the total fits within capacity, but some quarters ask for more than the trade can deliver.\n' +
  '• Also contributing: hours growing 15% or more beyond budget; crew below 60% of its proven rate; 30% or more of recent hours on other hulls; 30% or more of hours with no float.';

function rbBottlenecks(): DefinitionEnvelope<TemplateBody> {
  return rbDashboard(
    'rb.bottlenecks',
    'Bottlenecks',
    'The Bottlenecks sheet: each trade family tested on its own measured capacity – rank, severity, lag, primary cause, evidence and what to do – and chart3 (recent rate, proven capacity and rate needed).',
    ['Bottlenecks', 'chart3'],
    [
      tile('top', 0, 0, 12, 8, 'Top bottlenecks – cause, evidence and fix', tableChart('rb-top', 'Top bottlenecks', 'rebalance.bottlenecks', ['rank', 'familyName', 'severity', 'lag', 'cause', 'evidence', 'action'])),
      tile('chart3', 0, 8, 8, 5, 'Recent rate, proven capacity and rate needed', rbChart(bottlenecks({ id: 'rb-chart3' }), 'rebalance.bottleneckChart')),
      text('causes', 8, 8, 4, 5, 'Causes', CAUSES),
    ],
    ['familyName', 'severity', 'cause', 'evidence', 'action', 'recentRate', 'provenCapacity', 'rateNeeded'],
  );
}

function rbTradeDetail(): DefinitionEnvelope<TemplateBody> {
  return rbDashboard(
    'rb.tradeDetail',
    'Trade in detail',
    'Bottlenecks chart4: one trade family quarter by quarter – P6 planned hours incl. margin, hours worked at its capacity, the capacity line and the backlog. The family is the “chart family” lever on the Rebalancing page.',
    ['chart4', 'trade'],
    [
      tile('chart4', 0, 0, 12, 5, 'Trade in detail', rbChart(tradeInDetail({ id: 'rb-chart4' }), 'rebalance.tradeDetail')),
      tile('rows', 0, 5, 12, 6, 'Quarter by quarter', tableChart('rb-trade', 'Trade in detail', 'rebalance.tradeDetail', ['quarter', 'plannedWithMargin', 'workedAtCapacity', 'capacity', 'backlog', 'trade'], { totals: false })),
    ],
    ['quarter', 'plannedWithMargin', 'workedAtCapacity', 'capacity'],
  );
}

function rbCapacityHistory(): DefinitionEnvelope<TemplateBody> {
  return rbDashboard(
    'rb.capacityHistory',
    'Capacity history',
    'The Capacity sheet: weekly hours delivered on the counted hulls, the rolling 13-week average and the capacity in use (chart5), and the measured capacity of each trade family.',
    ['Capacity', 'chart5'],
    [
      tile('chart5', 0, 0, 12, 5, 'Weekly hours delivered and capacity in use', rbChart(capacityHistory({ id: 'rb-chart5', x: 'weekStart', actual: 'actual', capacity: 'capacityInUse' }), 'rebalance.capacityWeekly')),
      tile('families', 0, 5, 12, 6, 'Trade families – measured capacity (13-week windows, checked every 4 weeks)', tableChart('rb-families', 'Trade families', 'rebalance.families', ['familyName', 'recent26', 'best13'])),
    ],
    ['weekStart', 'actual', 'capacityInUse', 'familyName', 'recent26', 'best13'],
  );
}

function rbTeamsToWatch(): DefinitionEnvelope<TemplateBody> {
  const bars = bottlenecks({ id: 'rb-ttw-chart', x: 'team', recent: 'recent26', proven: 'best13', needed: 'rateNeeded', title: 'Teams to watch – recent rate, proven capacity and rate needed' });
  bars.series = bars.series?.map((s, i) => ({ ...s, label: ['Recent 26-week average (hrs/week)', 'Best 13-week average (hrs/week)', 'Average rate needed (hrs/week)'][i] ?? s.label }));
  return rbDashboard(
    'rb.teamsToWatch',
    'Teams to watch',
    'Bottlenecks rows 39–50: the same reading for the teams listed on Inputs – a family can look fine while one team inside it is short.',
    ['teams to watch'],
    [
      tile('table', 0, 0, 12, 8, 'Teams to watch', tableChart('rb-ttw', 'Teams to watch', 'rebalance.teamsToWatch', ['team', 'familyName', 'recent26', 'best13', 'remainingInclMargin', 'firstWeekHours', 'rateNeeded', 'reading', 'measured'])),
      tile('chart', 0, 8, 12, 5, 'Recent rate, proven capacity and rate needed', rbChart(bars, 'rebalance.teamsToWatch')),
    ],
    ['team', 'recent26', 'best13', 'rateNeeded', 'reading'],
  );
}

// ── 13. Data quality ─────────────────────────────────────────────────────────────────────────

function quality(): DefinitionEnvelope<TemplateBody> {
  const heat: ChartSpec = {
    specVersion: 1,
    id: 'dq-heat',
    title: 'Check severity by team sheet / trade family',
    type: 'severityHeatmap',
    encodings: { x: 'teamSheet', series: 'checkId', y: 'level', tooltip: ['findings'] },
    options: {
      heatmap: {
        colorScale: 'ordinal',
        ordinal: [
          { value: 1, color: '#1f5fa8', label: 'Info' },
          { value: 2, color: '#b26a00', label: 'Review' },
          { value: 3, color: '#c62828', label: 'High' },
        ],
        cellLabels: false,
        cellGap: 1,
      },
    },
    axes: { x: { title: 'Team sheet (P6 teams by family)' } },
    legend: { position: 'top' },
  };
  const ratings: ChartSpec = {
    specVersion: 1,
    id: 'dq-ratings',
    title: 'Data-confidence ratings (PVA-11)',
    type: 'bar',
    encodings: { x: 'rating', y: 'workstreams' },
    series: [{ key: 'workstreams', label: 'Workstreams', points: (Object.keys(DATA_CONFIDENCE_COLOURS) as (keyof typeof DATA_CONFIDENCE_COLOURS)[]).map((r) => ({ match: { x: r }, style: { fill: DATA_CONFIDENCE_COLOURS[r].light } })) }],
    dataLabels: { visible: true, position: 'outsideEnd', numberFormat: '0' },
    legend: { visible: false },
    axes: { y: { numberFormat: '0', gridlines: { major: false } } },
  };
  const body: DashboardBody = {
    layout: { columns: 12, rowHeight: 80, gap: 12, breakpoints: { '860': 1 } },
    sharedFilters: [],
    filterScope: 'global',
    crossFilter: false,
    items: [
      tile('heat', 0, 0, 8, 10, 'Check severity heatmap', chart(heat, { model: 'quality.severity' }, ALL_KINDS)),
      tile('ratings', 8, 0, 4, 5, 'Confidence ratings', chart(ratings, { model: 'quality.ratings' }, ['pva-workbook'])),
      { id: 'insights', kind: 'insights', x: 8, y: 5, w: 4, h: 5, title: 'Top findings', insights: { max: 5 } },
      tile('register', 0, 10, 12, 7, 'Check register summary', tableChart('dq-register', 'Check register summary', 'quality.checks', ['checkId', 'status', 'severity', 'findings', 'high', 'review', 'info', 'hours', 'summary'])),
      tile('parse', 0, 17, 12, 5, 'Parse report facts', tableChart('dq-parse', 'Parse report facts', 'quality.datasets', ['dataset', 'kind', 'fileName', 'sheets', 'rows', 'weeks', 'dataDate', 'warnings', 'status'])),
    ],
  };
  return envelope('quality.dashboard', 'Data quality dashboard', 'Check findings at a glance: a check × team-sheet severity heatmap, the PVA-11 confidence ratings, the top findings, the check register summary and the parse report facts of every loaded dataset.', ['quality', 'checks', 'heatmap'], {
    templateKind: 'builtin',
    category: 'Data quality',
    datasetKinds: ALL_KINDS,
    requiredFields: [{ name: 'checkId' }, { name: 'level' }, { name: 'rating', optional: true }],
    dashboards: [{ key: 'default', name: 'Data quality', body }],
  });
}

/** Every built-in template, in gallery order. */
export function buildBuiltinTemplates(): DefinitionEnvelope<TemplateBody>[] {
  return [teamDashboard(), allTables(), projectCumulative(), review(), productivity(), tempDashboardGrid(), rbResults(), rbScenarios(), rbBottlenecks(), rbTradeDetail(), rbCapacityHistory(), rbTeamsToWatch(), quality()];
}

/** Hulls used by the templates (exported for tests). */
export const TEMPLATE_HULLS = HULLS;
