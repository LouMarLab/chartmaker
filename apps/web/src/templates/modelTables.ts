/**
 * Model output tables for templates: the live Review (checks library), the rebalancing scenario result and the
 * check run / parse reports, each turned into a chart-engine `DataTable` with stable semantic field names. The
 * schemas are static so the field resolver can check a template before any model runs.
 */
import type { CheckRunSummary, DataField, DataTable, DatasetMeta, FieldType, FilterClause, LoadResult, ScenarioResult } from '@chartmaker/contracts';
import type { ReviewData, ReviewMetrics } from '../worker/reviewData';
import type { ModelTableId } from './dataSource';
import { scopeText } from '../rebalancing/scope';

type Row = Record<string, string | number | boolean | null>;

function f(name: string, type: FieldType, label: string, format?: string): DataField {
  return { name, type, semantic: name, label, ...(format ? { format } : {}) };
}

const H = '#,##0';
const R = '0.0000';
const P = '0.0%';

const METRICS: DataField[] = [
  f('planned', 'number', 'Planned', H),
  f('worked', 'number', 'Worked', H),
  f('ratio', 'number', 'Planned ÷ Worked', R),
  f('gap', 'number', 'Worked − Planned', H),
  f('zeroPlannedShare', 'number', '0-Planned worked %', '0.00%'),
  f('spikeShare', 'number', 'Spike-week Planned %', '0.00%'),
  f('negativePairs', 'number', 'Negative pairs', '0'),
  f('activePairs', 'number', 'Active pairs', '0'),
  f('recentPlanned', 'number', 'Recent Planned', H),
  f('recentWorked', 'number', 'Recent Worked', H),
  f('recentRatio', 'number', 'Recent ratio', R),
];

/** Field schema of every model table. */
export const MODEL_SCHEMAS: Record<ModelTableId, DataField[]> = {
  'review.headline': [
    ...METRICS,
    f('exSpikeRatio', 'number', 'Planned ÷ Worked excluding spike weeks', P),
    f('workstreams', 'number', 'Workstreams', '0'),
    f('pairSlots', 'number', 'Pair slots audited', H),
    f('nonblankSlots', 'number', 'Non-blank slots', H),
    f('oneSidedBlanks', 'number', 'One-sided blanks', '0'),
    f('internalGaps', 'number', 'Internal gaps', '0'),
    f('nonNumeric', 'number', 'Non-numeric entries', '0'),
    f('spikeWeeks', 'string', 'Spike weeks'),
    f('recentWindow', 'string', 'Recent window'),
  ],
  'review.sheets': [
    f('teamSheet', 'string', 'Sheet'),
    f('workstreams', 'number', 'Workstreams', '0'),
    ...METRICS,
    f('activeTeams', 'number', 'Active teams', '0'),
    f('weeksOver', 'number', 'Weeks Actual > Planned', '0'),
    f('longestStreak', 'number', 'Longest streak', '0'),
    f('currentStreak', 'number', 'Current streak', '0'),
  ],
  'review.hulls': [f('hull', 'string', 'S-code'), ...METRICS, f('slotRange', 'string', 'First–last slot')],
  'review.workstreams': [
    f('teamSheet', 'string', 'Sheet'),
    f('team', 'string', 'Team'),
    f('workstream', 'string', 'Workstream'),
    ...METRICS,
    f('rating', 'string', 'Data confidence'),
    f('reason', 'string', 'Why'),
  ],
  'review.weekly': [f('slot', 'number', 'Slot', '0'), f('weekLabel', 'string', 'Week'), f('planned', 'number', 'Planned', H), f('worked', 'number', 'Worked', H), f('ratio', 'number', 'Planned ÷ Worked', R), f('gap', 'number', 'Worked − Planned', H)],
  'review.register': [
    f('teamSheet', 'string', 'Sheet'),
    f('workstream', 'string', 'Workstream'),
    f('hull', 'string', 'S-code'),
    f('weekLabel', 'string', 'Week'),
    f('planned', 'number', 'Planned', H),
    f('worked', 'number', 'Worked', H),
    f('cells', 'string', 'Cells'),
    f('classification', 'string', 'Class'),
  ],
  'review.ratings': [f('rating', 'string', 'Data confidence'), f('workstreams', 'number', 'Workstreams', '0')],
  'rebalance.summary': [
    f('remainingP6', 'number', 'Remaining in P6', H),
    f('marginApplied', 'number', 'Margin applied', P),
    f('remainingInclMargin', 'number', 'Remaining incl. margin', H),
    f('capacityInUse', 'number', 'Capacity in use (hrs/week)', H),
    f('p6Finish', 'string', 'P6 finish'),
    f('rebalancedFinish', 'string', 'Rebalanced finish'),
    f('peakBacklog', 'number', 'Peak backlog', H),
    f('longestLag', 'number', 'Longest lag (quarters)', '0'),
    f('capacityNeededForTarget', 'number', 'Capacity needed for target', H),
    f('gapToTargetPeople', 'number', 'People gap to target', '0.0'),
    f('p6HoursAfterTarget', 'number', 'P6 hours after target', H),
    f('planStatus', 'string', 'Plan status'),
    f('header', 'string', 'Basis'),
    // The teams the figures cover (CM-21; KPI tile caption tooltip): "600-series teams only · excludes … h in 7xx teams".
    f('scope', 'string', 'Scope'),
  ],
  'rebalance.quarters': [
    f('quarter', 'string', 'Quarter'),
    f('workingWeeks', 'number', 'Working weeks', '0.0'),
    f('capacity', 'number', 'Available capacity', H),
    f('demand', 'number', 'Planned demand', H),
    f('rebalanced', 'number', 'Rebalanced hours', H),
    f('variance', 'number', 'Capacity − demand', H),
    f('backlog', 'number', 'Backlog', H),
    f('lag', 'number', 'Lag (quarters)', '0'),
    f('backlogRecent', 'number', 'Backlog at Recent 26-week capacity', H),
    f('backlogBest', 'number', 'Backlog at Best 13-week capacity', H),
  ],
  'rebalance.projects': [
    f('hull', 'string', 'Hull'),
    f('priority', 'number', 'Priority', '0'),
    f('requiredInclMargin', 'number', 'Required incl. margin', H),
    f('p6Finish', 'string', 'P6 finish'),
    f('rebalancedFinish', 'string', 'Rebalanced finish'),
    f('changeQuarters', 'number', 'Change (quarters)', '0'),
    f('notScheduled', 'number', 'Not scheduled', H),
  ],
  'rebalance.scenarios': [
    f('scenario', 'string', 'Scenario'),
    f('capacity', 'number', 'Capacity (hrs/week)', H),
    f('finishes', 'string', 'Finish by hull'),
    f('longestLag', 'number', 'Longest lag (quarters)', '0'),
    f('peakBacklog', 'number', 'Peak backlog', H),
    f('notScheduled', 'number', 'Not scheduled', H),
  ],
  'rebalance.projectQuarters': [
    f('hull', 'string', 'Hull'),
    f('priority', 'number', 'Priority', '0'),
    f('quarter', 'string', 'Quarter'),
    f('demand', 'number', 'Planned demand (P6 dates)', H),
    f('rebalanced', 'number', 'Rebalanced hours', H),
    f('capacity', 'number', 'Available capacity (all hulls)', H),
    f('backlog', 'number', 'Backlog behind P6', H),
  ],
  'rebalance.bottlenecks': [
    f('rank', 'number', 'Rank', '0'),
    f('familyName', 'string', 'Trade family'),
    f('severity', 'string', 'Severity'),
    f('lag', 'number', 'Lag (quarters)', '0'),
    f('cause', 'string', 'Primary cause'),
    f('evidence', 'string', 'Evidence'),
    f('action', 'string', 'What to do'),
  ],
  'rebalance.bottleneckChart': [f('familyName', 'string', 'Trade family'), f('recentRate', 'number', 'Recent 26-week average (hrs/week)', H), f('provenCapacity', 'number', 'Proven capacity (hrs/week)', H), f('rateNeeded', 'number', 'Rate needed to hold P6 (hrs/week)', H)],
  'rebalance.tradeDetail': [f('quarter', 'string', 'Quarter'), f('plannedWithMargin', 'number', 'P6 planned hours incl. margin', H), f('workedAtCapacity', 'number', 'Hours worked at capacity', H), f('capacity', 'number', 'Capacity', H), f('backlog', 'number', 'Backlog', H), f('trade', 'string', 'Trade')],
  'rebalance.capacityWeekly': [f('weekStart', 'string', 'Week starting'), f('actual', 'number', 'Weekly actual hours', H), f('rolling13', 'number', 'Rolling 13-week average', H), f('capacityInUse', 'number', 'Capacity in use', H)],
  'rebalance.families': [f('family', 'string', 'Family'), f('familyName', 'string', 'Trade family'), f('recent26', 'number', 'Recent 26-week average', H), f('best13', 'number', 'Best 13-week average', H)],
  'rebalance.teamsToWatch': [
    f('team', 'string', 'Team'),
    f('familyName', 'string', 'Family'),
    f('recent26', 'number', 'Recent 26 wk', H),
    f('best13', 'number', 'Best 13 wk', H),
    f('remainingInclMargin', 'number', 'Remaining incl. margin', H),
    f('firstWeekHours', 'number', 'First-week hours', H),
    f('rateNeeded', 'number', 'Rate needed', H),
    f('reading', 'string', 'Reading'),
    f('measured', 'string', 'Measured'),
  ],
  'rebalance.dataChecks': [f('id', 'number', '#', '0'), f('check', 'string', 'Check'), f('value', 'string', 'Value'), f('status', 'string', 'Status')],
  'quality.checks': [
    f('checkId', 'string', 'Check'),
    f('group', 'string', 'Group'),
    f('status', 'string', 'Status'),
    f('severity', 'string', 'Highest severity'),
    f('findings', 'number', 'Findings', '0'),
    f('high', 'number', 'High', '0'),
    f('review', 'number', 'Review', '0'),
    f('info', 'number', 'Info', '0'),
    f('hours', 'number', 'Hours involved', H),
    f('summary', 'string', 'Summary'),
  ],
  'quality.severity': [f('checkId', 'string', 'Check'), f('teamSheet', 'string', 'Team sheet / family'), f('level', 'number', 'Severity level', '0'), f('findings', 'number', 'Findings', '0')],
  'quality.ratings': [f('rating', 'string', 'Data confidence'), f('workstreams', 'number', 'Workstreams', '0')],
  'quality.datasets': [
    f('dataset', 'string', 'Dataset'),
    f('kind', 'string', 'Kind'),
    f('fileName', 'string', 'File'),
    f('sheets', 'number', 'Sheets', '0'),
    f('rows', 'number', 'Rows', H),
    f('weeks', 'string', 'Week range'),
    f('dataDate', 'string', 'Data date'),
    f('warnings', 'number', 'Parse warnings', '0'),
    f('status', 'string', 'Parse status'),
  ],
  'quality.findings': [
    f('checkId', 'string', 'Check'),
    f('entity', 'string', 'Entity'),
    f('severity', 'string', 'Severity'),
    f('message', 'string', 'Finding'),
    f('details', 'string', 'Values'),
    f('hours', 'number', 'Hours involved', H),
    f('team', 'string', 'Team'),
    f('teamSheet', 'string', 'Team sheet'),
    f('hull', 'string', 'Hull'),
    f('project', 'string', 'Project'),
    f('family', 'string', 'Family'),
  ],
};

/**
 * Keeps the rows of a model table that match every `values` clause on one of its columns (matched by field name or
 * semantic). Clauses on columns the table lacks, and other clause kinds, are ignored (returned in `ignored`).
 */
export function filterModelRows(table: DataTable, clauses: readonly FilterClause[]): { table: DataTable; applied: string[]; ignored: string[] } {
  const applied: string[] = [];
  const ignored: string[] = [];
  const tests: ((i: number) => boolean)[] = [];
  for (const c of clauses) {
    if (c.kind !== 'values') {
      ignored.push(c.kind);
      continue;
    }
    const fd = table.fields.find((f) => f.name === c.field || f.semantic === c.field);
    const col = fd ? table.columns[fd.name] : undefined;
    if (!fd || !col) {
      ignored.push(c.field);
      continue;
    }
    applied.push(c.field);
    const set = new Set(c.values.map((v) => String(v)));
    const include = c.mode !== 'exclude';
    // Finding tables hold comma-joined lists (`S.040, S.041`): a row matches when any listed value does.
    tests.push((i) => {
      const v = col[i];
      const hit = v !== null && v !== undefined && String(v).split(', ').some((x) => set.has(x));
      return include ? hit : !hit;
    });
  }
  if (!tests.length) return { table, applied, ignored };
  const n = table.fields[0] ? (table.columns[table.fields[0].name]?.length ?? 0) : 0;
  const keep: number[] = [];
  for (let i = 0; i < n; i++) if (tests.every((t) => t(i))) keep.push(i);
  const columns: DataTable['columns'] = {};
  for (const [k, col] of Object.entries(table.columns)) columns[k] = keep.map((i) => col[i] ?? null);
  return { table: { ...table, columns }, applied, ignored };
}

/** Builds a `DataTable` from row objects with a fixed schema. */
export function tableOf(schema: readonly DataField[], rows: readonly Row[]): DataTable {
  const columns: DataTable['columns'] = {};
  for (const fd of schema) columns[fd.name] = rows.map((r) => (r[fd.name] === undefined ? null : r[fd.name]!));
  return { fields: [...schema], columns };
}

const metricRow = (m: ReviewMetrics): Row => ({
  planned: m.planned,
  worked: m.worked,
  ratio: m.ratio,
  gap: m.gap,
  zeroPlannedShare: m.zeroPlannedShare,
  spikeShare: m.spikeShare,
  negativePairs: m.negativePairs,
  activePairs: m.activePairs,
  recentPlanned: m.recentPlanned,
  recentWorked: m.recentWorked,
  recentRatio: m.recentRatio,
});

/** Rating order (PVA-11 evaluation order, then the remaining ones). */
const RATING_ORDER = ['Good', 'Review', 'High review', 'Insufficient', 'No evidence', 'Not comparable'];

/** Review tables from the live Review. */
export function reviewTable(id: ModelTableId, r: ReviewData): DataTable {
  const schema = MODEL_SCHEMAS[id];
  switch (id) {
    case 'review.headline':
      return tableOf(schema, [
        {
          ...metricRow(r.headline),
          exSpikeRatio: r.headline.exSpikeRatio,
          workstreams: r.headline.workstreams,
          pairSlots: r.audit.pairSlots,
          nonblankSlots: r.audit.nonblankSlots,
          oneSidedBlanks: r.audit.oneSidedBlanks,
          internalGaps: r.audit.internalGaps,
          nonNumeric: r.audit.nonNumeric,
          spikeWeeks: r.spikeWeeks.map((w) => `W${w}`).join('+'),
          recentWindow: r.recentLabel,
        },
      ]);
    case 'review.sheets':
      return tableOf(schema, r.sheets.map((s) => ({ teamSheet: s.sheet, workstreams: s.workstreams, ...metricRow(s), activeTeams: s.activeTeams, weeksOver: s.weeksOver, longestStreak: s.longestStreak, currentStreak: s.currentStreak })));
    case 'review.hulls':
      return tableOf(schema, r.hulls.map((h) => ({ hull: h.hull, ...metricRow(h), slotRange: h.firstSlot === null ? '–' : `${h.firstSlot}–${h.lastSlot}` })));
    case 'review.workstreams':
      return tableOf(schema, r.workstreams.map((w) => ({ teamSheet: w.sheet, team: w.team, workstream: w.workstream, ...metricRow(w), rating: w.rating, reason: w.reason })));
    case 'review.weekly':
      return tableOf(schema, r.weekly.map((w) => ({ slot: w.slot, weekLabel: `Week ${w.slot}`, planned: w.planned, worked: w.worked, ratio: w.ratio, gap: w.gap })));
    case 'review.register':
      return tableOf(schema, r.register.map((p) => ({ teamSheet: p.sheet, workstream: p.workstream, hull: p.hull, weekLabel: p.label, planned: p.planned, worked: p.actual, cells: p.cells, classification: p.classification })));
    default:
      return tableOf(MODEL_SCHEMAS['review.ratings'], RATING_ORDER.filter((k) => r.ratingCounts[k]).map((k) => ({ rating: k, workstreams: r.ratingCounts[k] ?? 0 })));
  }
}

/** Backlog by quarter of a capacity scenario: cumulative demand − cumulative scheduled (never below 0). */
export function scenarioBacklog(r: ScenarioResult, scheduled: readonly (readonly number[])[]): number[] {
  let demand = 0;
  let done = 0;
  return r.quarters.map((_, q) => {
    demand += r.demand.totalByQuarter[q] ?? 0;
    for (const p of scheduled) done += p[q] ?? 0;
    return Math.max(0, demand - done);
  });
}

/** Rebalancing tables from a scenario result. */
export function rebalanceTable(id: ModelTableId, r: ScenarioResult): DataTable {
  const schema = MODEL_SCHEMAS[id];
  switch (id) {
    case 'rebalance.summary': {
      const s = r.summary;
      return tableOf(schema, [
        {
          remainingP6: s.remainingP6,
          marginApplied: s.marginApplied,
          remainingInclMargin: s.remainingInclMargin,
          capacityInUse: s.capacityInUse,
          p6Finish: s.p6Finish || '–',
          rebalancedFinish: s.rebalancedFinish || '–',
          peakBacklog: s.peakBacklog,
          longestLag: s.longestLag,
          capacityNeededForTarget: s.capacityNeededForTarget,
          gapToTargetPeople: s.gapToTargetPeople,
          p6HoursAfterTarget: s.p6HoursAfterTarget,
          planStatus: r.planStatus.text,
          header: r.header,
          scope: r.summary.scope ? scopeText(r) : '600-series teams only',
        },
      ]);
    }
    case 'rebalance.quarters': {
      const recent = r.scenarios.find((s) => s.key === 'recent26');
      const best = r.scenarios.find((s) => s.key === 'best13');
      const bRecent = recent ? scenarioBacklog(r, recent.scheduled) : [];
      const bBest = best ? scenarioBacklog(r, best.scheduled) : [];
      return tableOf(
        schema,
        r.quarters.map((q, i) => ({
          quarter: q.label,
          workingWeeks: q.workingWeeks,
          capacity: q.capacityHours,
          demand: r.demand.totalByQuarter[i] ?? null,
          rebalanced: r.plan?.totalByQuarter[i] ?? null,
          variance: r.demand.varianceByQuarter[i] ?? null,
          backlog: r.plan?.backlog[i] ?? null,
          lag: r.plan?.lag[i] ?? null,
          backlogRecent: bRecent[i] ?? null,
          backlogBest: bBest[i] ?? null,
        })),
      );
    }
    case 'rebalance.projects':
      return tableOf(
        schema,
        r.demand.byProject.map((p, i) => {
          const pl = r.plan?.byProject[i];
          return { hull: p.project, priority: p.priority, requiredInclMargin: p.totalRequired, p6Finish: p.p6FinishLabel || '–', rebalancedFinish: pl?.finishLabel || '–', changeQuarters: pl?.changeQuarters ?? null, notScheduled: pl?.notScheduled ?? null };
        }),
      );
    case 'rebalance.projectQuarters':
      return tableOf(
        schema,
        r.demand.byProject.flatMap((p, i) => {
          const pl = r.plan?.byProject[i];
          return r.quarters.map((q, k) => ({
            hull: p.project,
            priority: p.priority,
            quarter: q.label,
            demand: p.byQuarter[k] ?? null,
            rebalanced: pl?.scheduled[k] ?? null,
            capacity: q.capacityHours,
            backlog: pl?.backlog[k] ?? null,
          }));
        }),
      );
    case 'rebalance.scenarios': {
      const projects = r.demand.byProject.map((p) => p.project);
      return tableOf(
        schema,
        r.scenarios.map((s) => ({ scenario: s.label, capacity: s.capacity, finishes: s.finish.map((x, i) => `${projects[i] ?? `#${i + 1}`} ${x || '–'}`).join(' · '), longestLag: s.longestLag, peakBacklog: s.peakBacklog, notScheduled: s.notScheduled })),
      );
    }
    case 'rebalance.bottlenecks':
      return tableOf(schema, r.bottlenecks.top.map((b) => ({ rank: b.rank, familyName: b.family, severity: b.severity, lag: b.lag, cause: b.cause, evidence: b.evidence, action: b.action })));
    case 'rebalance.bottleneckChart':
      return tableOf(schema, r.bottlenecks.chart.map((c) => ({ familyName: c.name, recentRate: c.recent26, provenCapacity: c.proven, rateNeeded: c.rateNeeded })));
    case 'rebalance.tradeDetail':
      return tableOf(schema, r.bottlenecks.detail.rows.map((d) => ({ quarter: d.label, plannedWithMargin: d.planned, workedAtCapacity: d.worked, capacity: d.capacity, backlog: d.backlog, trade: r.bottlenecks.detail.title })));
    case 'rebalance.capacityWeekly':
      return tableOf(schema, r.capacity.weekly.map((w) => ({ weekStart: w.startIso, actual: w.hours, rolling13: w.rolling13, capacityInUse: r.capacity.inUse })));
    case 'rebalance.families':
      return tableOf(schema, r.capacity.families.map((x) => ({ family: x.code, familyName: `${x.code} – ${x.name}`, recent26: x.recent26, best13: x.best13 })));
    case 'rebalance.teamsToWatch':
      return tableOf(schema, r.teamsToWatch.map((t) => ({ team: t.team, familyName: t.family, recent26: t.recent26, best13: t.best13, remainingInclMargin: t.remainingInclMargin, firstWeekHours: t.firstWeekHours, rateNeeded: t.rateNeeded, reading: t.reading, measured: t.measured })));
    default:
      return tableOf(MODEL_SCHEMAS['rebalance.dataChecks'], r.dataChecks.map((c) => ({ id: c.id, check: c.check, value: typeof c.value === 'number' ? (Math.abs(c.value) < 1 && c.value !== 0 ? `${(c.value * 100).toFixed(1)}%` : Math.round(c.value).toLocaleString('en-US')) : c.value, status: c.status })));
  }
}

const SEVERITY_LEVEL: Record<string, number> = { info: 1, review: 2, high: 3 };

/** Team-sheet bucket of a finding: the `teamSheet` it is filtered to, else the sheet of its team's family. */
export function sheetBucket(filters: readonly { field: string; values?: readonly unknown[] }[], entityKey: string): string {
  const pick = (field: string): string | null => {
    const c = filters.find((x) => x.field === field && x.values?.length);
    return c ? String(c.values![0]) : null;
  };
  const sheet = pick('teamSheet');
  if (sheet) return sheet;
  const team = pick('team') ?? (/^6\d\d$/.test(entityKey) ? entityKey : null);
  if (team && /^6\d/.test(team)) return `${team.slice(0, 2)}0`;
  const fam = pick('family');
  if (fam && /^6\d$/.test(fam)) return `${fam}0`;
  return 'Other';
}

/** One summary row for the checks that did not run (none when every check ran). */
function notRunRow(results: CheckRunSummary['results']): Row[] {
  const ids = results.filter((r) => r.status === 'not-enough-data').map((r) => r.checkId);
  if (!ids.length) return [];
  const list = ids.length > 12 ? `${ids.slice(0, 12).join(', ')} … (${ids.length - 12} more)` : ids.join(', ');
  return [{ checkId: `${ids.length} checks`, group: '', status: 'Not run', severity: '', findings: null, high: null, review: null, info: null, hours: null, summary: `Not run – the data they need is not loaded: ${list}.` }];
}

/** Check-run tables (data quality dashboard). */
export function qualityTable(id: ModelTableId, checks: CheckRunSummary | null, datasets: readonly DatasetMeta[], lastLoad: LoadResult | null): DataTable {
  const schema = MODEL_SCHEMAS[id];
  const results = checks?.results ?? [];
  switch (id) {
    case 'quality.checks':
      // Checks that ran, then the ones that did not ("Not run", no severity – never listed as OK; QA CM-03).
      return tableOf(schema, [
        ...results
          .filter((r) => r.status !== 'not-enough-data')
          .map((r) => {
            const count = (s: string): number => r.findings.filter((x) => x.severity === s).length;
            return { checkId: r.checkId, group: r.checkId.split('-')[0] ?? '', status: r.status, severity: r.severity, findings: r.findings.length, high: count('high'), review: count('review'), info: count('info'), hours: r.hoursInvolved, summary: r.summary ?? r.findings[0]?.message ?? '' };
          })
          .sort((a, b) => (SEVERITY_LEVEL[b.severity] ?? 0) - (SEVERITY_LEVEL[a.severity] ?? 0) || b.findings - a.findings || a.checkId.localeCompare(b.checkId)),
        ...notRunRow(results),
      ]);
    case 'quality.severity': {
      const cells = new Map<string, { checkId: string; teamSheet: string; level: number; findings: number }>();
      for (const r of results)
        for (const x of r.findings) {
          const bucket = sheetBucket(x.showMe.filter as { field: string; values?: unknown[] }[], x.entity.key);
          const k = `${r.checkId}|${bucket}`;
          const cur = cells.get(k) ?? { checkId: r.checkId, teamSheet: bucket, level: 0, findings: 0 };
          cur.level = Math.max(cur.level, SEVERITY_LEVEL[x.severity] ?? 0);
          cur.findings++;
          cells.set(k, cur);
        }
      return tableOf(schema, [...cells.values()].sort((a, b) => a.checkId.localeCompare(b.checkId, 'en', { numeric: true }) || a.teamSheet.localeCompare(b.teamSheet)));
    }
    case 'quality.ratings': {
      const counts: Record<string, number> = {};
      for (const v of Object.values(checks?.ratings ?? {})) counts[v] = (counts[v] ?? 0) + 1;
      return tableOf(schema, RATING_ORDER.filter((k) => counts[k]).map((k) => ({ rating: k, workstreams: counts[k] ?? 0 })));
    }
    case 'quality.findings':
      return tableOf(
        schema,
        results.flatMap((r) =>
          r.findings.map((x) => {
            const clause = (field: string): string | null => {
              const c = x.showMe.filter.find((c) => c.kind === 'values' && c.field === field) as { values?: unknown[] } | undefined;
              return c?.values?.length ? c.values.map(String).join(', ') : null;
            };
            return {
              checkId: r.checkId,
              entity: x.entity.label ?? x.entity.key,
              severity: x.severity,
              message: x.message,
              details: Object.entries(x.values)
                .map(([k, v]) => `${k}: ${typeof v === 'number' ? (Number.isInteger(v) ? v.toLocaleString('en-US') : v.toLocaleString('en-US', { maximumFractionDigits: 4 })) : String(v)}`)
                .join('; '),
              hours: x.hours ?? null,
              team: clause('team'),
              teamSheet: clause('teamSheet'),
              hull: clause('hull'),
              project: clause('project'),
              family: clause('family'),
            };
          }),
        ),
      );
    default:
      return tableOf(
        MODEL_SCHEMAS['quality.datasets'],
        datasets.map((d) => {
          const rep = lastLoad?.reports.find((x) => x.report.datasetId === d.id)?.report;
          return {
            dataset: d.name,
            kind: d.kind,
            fileName: d.fileName,
            sheets: d.sheets?.length ?? null,
            rows: Object.values(d.rowCounts).reduce<number>((a, b) => a + (b ?? 0), 0),
            weeks: d.isoWeekRange ? `${d.isoWeekRange.first} – ${d.isoWeekRange.last}` : '–',
            dataDate: d.dataDate ?? '–',
            warnings: rep ? rep.warnings.length : null,
            status: rep?.status ?? 'loaded',
          };
        }),
      );
  }
}
