/**
 * Test-only adapter: builds canonical `DatasetBundle`s from compact fixture rows (fixtures/checks/*.json and inline
 * test data), deriving the fields the data engine derives (DATA_DICTIONARY §3). It lets the checks be tested before
 * `@chartmaker/data-engine` exists; it is not a parser.
 */
import type {
  CellKind,
  DatasetBundle,
  DatasetKind,
  DimTeam,
  FactAssignment,
  FactHistory,
  FactPsr,
  FactWeekly,
  P6Status,
  PsrLevel,
  PvaBlock,
  RebalancingWorkbookInputs,
} from '@chartmaker/contracts';
import { isoWeekKeyOfSerial, serialToIso } from '../src/util/dates';

/** Default counted hulls (workbook Inputs H44:H57). */
export const COUNTED_HULLS = [
  'S.033',
  'S.034',
  'S.035',
  'S.036',
  'S.037',
  'S.038',
  'S.040',
  'S.041',
  'S.042',
  'ST02',
  'T.120',
  'T.121',
];

/** Project normalisation (DATA_DICTIONARY §1.7): canonical hull and copy flag. */
export function canonicalProject(raw: string): { hull: string; isCopy: boolean } {
  const s = raw.replace(/\s+/g, ' ').trim();
  const m = /^(?:(ST|S|T)\s*\.?\s*)?(\d{2,3})(.*)$/i.exec(s);
  if (!m) return { hull: s.toUpperCase(), isCopy: false };
  let prefix = (m[1] ?? '').toUpperCase();
  let digits = m[2]!;
  if (!prefix && digits.length === 3) prefix = 'S';
  if (prefix === 'S' && digits.length === 2) digits = `0${digits}`;
  const suffix = m[3]!.replace(/^[\s\-._]+/, '');
  return { hull: `${prefix}${digits}`, isCopy: suffix !== '' };
}

/** Cell kind of a numeric slot value. */
export function kindOf(v: number | string | null | undefined): CellKind {
  if (v === null || v === undefined || v === '') return 'blank';
  if (typeof v === 'string')
    return v === '#N/A' ? 'na' : v.startsWith('#') ? 'value-error' : 'text';
  return v === 0 ? 'zero' : v < 0 ? 'negative' : 'number';
}

/** Compact weekly row: one S-code × week pair. */
export interface WeeklyIn {
  sheet: string;
  team: string;
  title?: string;
  hull: string;
  position: number;
  report?: number;
  label?: string;
  planned?: number | string | null;
  actual?: number | string | null;
  row?: number;
  source?: FactWeekly['source'];
}

function colName(c: number): string {
  let s = '';
  let n = c;
  while (n > 0) {
    const r = (n - 1) % 26;
    s = String.fromCharCode(65 + r) + s;
    n = Math.floor((n - 1) / 26);
  }
  return s;
}

/** Full `FactWeekly` from a compact row (cell range = column of the position, Planned row above Actual row). */
export function weeklyRow(w: WeeklyIn, datasetId = 'pva', fileName = 'pva.xlsx'): FactWeekly {
  const report = w.report ?? w.position;
  const pk = kindOf(w.planned);
  const ak = kindOf(w.actual);
  const col = colName(3 + w.position);
  const row = w.row ?? 10;
  const iso = `2026-W${String(Math.min(report, 53)).padStart(2, '0')}`;
  const out: FactWeekly = {
    datasetId,
    source: w.source ?? 'pva-team-sheet',
    hull: w.hull,
    sourceProject: w.hull,
    team: w.team,
    workstream: w.title ?? `${w.team} - Team ${w.team}`,
    isoWeek: iso,
    isoWeeksCovered: report === 1 ? ['2025-W52', '2026-W01'] : [iso],
    reportIndex: report,
    weekLabel: w.label ?? `Week ${report}`,
    position: w.position,
    planned: typeof w.planned === 'number' ? w.planned : null,
    actual: typeof w.actual === 'number' ? w.actual : null,
    isBlankPlanned: pk === 'blank',
    isBlankActual: ak === 'blank',
    rawPlanned: pk,
    rawActual: ak,
    isLabelPositionMismatch: report !== w.position,
    sourceRef: { fileName, sheet: w.sheet, range: `${col}${row}:${col}${row + 1}` },
  };
  if ((w.source ?? 'pva-team-sheet') === 'pva-team-sheet') out.teamSheet = w.sheet;
  if (typeof w.planned === 'string') out.rawPlannedText = w.planned;
  if (typeof w.actual === 'string') out.rawActualText = w.actual;
  return out;
}

/** Empty bundle of a kind. */
export function emptyBundle(
  kind: DatasetKind,
  id: string,
  fileName = `${id}.xlsx`,
  uploadedAt = '2026-11-30T00:00:00Z',
): DatasetBundle {
  return {
    meta: {
      id,
      name: id,
      kind,
      fileName,
      uploadedAt,
      rowCounts: {},
      detection: { kind, rule: 'test', confidence: 1, matchedSheets: [], matchedHeaders: [] },
    },
    tables: { dim_team: [], dim_project: [], dim_week: [] },
    structure: {},
    report: { fileName, status: 'ok', sheets: [], items: [], warnings: [], rowCounts: {} },
  };
}

/** A PvA bundle from compact weekly rows (and optional PSR rows / blocks). */
export function pvaBundle(
  rows: readonly WeeklyIn[],
  opts: {
    id?: string;
    fileName?: string;
    psr?: readonly PsrIn[];
    blocks?: PvaBlock[];
    lastReport?: number;
    teams?: DimTeam[];
  } = {},
): DatasetBundle {
  const id = opts.id ?? 'pva';
  const fileName = opts.fileName ?? 'pva.xlsx';
  const b = emptyBundle('pva-workbook', id, fileName);
  b.tables.fact_weekly = rows.map((r) => weeklyRow(r, id, fileName));
  if (opts.psr) b.tables.fact_psr = opts.psr.map((p) => psrRow(p, id, fileName));
  if (opts.teams) b.tables.dim_team = opts.teams;
  if (opts.blocks) b.structure.pva = { blocks: opts.blocks, reportCalendar: [], kpiCells: [] };
  if (opts.lastReport) b.meta.reportWeekRange = { first: 1, last: opts.lastReport };
  return b;
}

/** Compact PSR row. */
export interface PsrIn {
  report: number;
  ship: string;
  level?: PsrLevel;
  code?: string | null;
  description?: string | null;
  nodeKey?: string;
  parentKey?: string | null;
  categoryNo?: string | null;
  category?: string | null;
  groupNo?: string | null;
  periodActual?: number | null;
  periodProgress?: number | null;
  overallActual?: number | null;
  overallProgress?: number | null;
  overallProdPct?: number | null;
  periodProdPct?: number | null;
  pctComplete?: number | null;
  reportDate?: string | null;
  derived?: boolean;
  note?: string | null;
  cls?: FactPsr['class'];
  row?: number;
}

/** Full `FactPsr` from a compact row. */
export function psrRow(p: PsrIn, datasetId = 'psr', fileName = 'psr.xlsx'): FactPsr {
  const level = p.level ?? 'Code';
  const iso = `2026-W${String(p.report).padStart(2, '0')}`;
  const depth = ({ 'Yard Total': 0, Category: 1, Group: 2, Code: 3 } as const)[level];
  return {
    datasetId,
    reportIndex: p.report,
    reportWeekLabel: p.report === 1 ? '2552 - 2601' : `26${String(p.report).padStart(2, '0')}`,
    isoWeek: iso,
    isoWeeksCovered: p.report === 1 ? ['2025-W52', '2026-W01'] : [iso],
    reportDate: p.reportDate ?? null,
    ship: p.ship,
    hull: p.ship === 'ALL' ? null : p.ship,
    isAllShips: p.ship === 'ALL',
    shipName: null,
    level,
    categoryNo: p.categoryNo ?? null,
    category: p.category ?? null,
    groupNo: p.groupNo ?? null,
    group: null,
    code: level === 'Code' ? (p.code ?? null) : null,
    description: p.description ?? null,
    coordinator: null,
    class: p.cls ?? null,
    classBasis: null,
    budget: null,
    pctComplete: p.pctComplete ?? null,
    overallActual: p.overallActual ?? null,
    overallProgress: p.overallProgress ?? null,
    overallProdPct: p.overallProdPct ?? null,
    periodActual: p.periodActual ?? null,
    periodProgress: p.periodProgress ?? null,
    periodProdPct: p.periodProdPct ?? null,
    sourcePdf: null,
    derived: p.derived ?? false,
    note: p.note ?? null,
    levelDepth: depth,
    nodeKey: p.nodeKey ?? (level === 'Code' ? `C6/G${(p.code ?? '').slice(0, 2)}/${p.code}` : 'YT'),
    parentKey: p.parentKey === undefined ? (level === 'Yard Total' ? null : 'YT') : p.parentKey,
    sourceRef: { fileName, sheet: 'Raw Data (Parsed)', row: p.row ?? 2 },
  };
}

/** A PSR-only bundle. */
export function psrBundle(
  rows: readonly PsrIn[],
  id = 'psr',
  fileName = 'psr.xlsx',
): DatasetBundle {
  const b = emptyBundle('psr-raw', id, fileName);
  b.tables.fact_psr = rows.map((r) => psrRow(r, id, fileName));
  return b;
}

/** Compact assignment row (missing fields get neutral defaults). */
export interface AsgIn {
  project?: string;
  status?: P6Status;
  team?: string;
  taskId?: number;
  taskrsrcId?: number;
  activityId?: string;
  activityName?: string;
  wbs?: string;
  department?: string | null;
  resourceId?: string | null;
  location?: string | null;
  role?: string | null;
  budgetHrs?: number;
  actualHrs?: number;
  remainingHrs?: number;
  plannedStart?: number | null;
  plannedFinish?: number | null;
  actualStart?: number | null;
  actualFinish?: number | null;
  remainingStart?: number | null;
  remainingFinish?: number | null;
  earlyStart?: number | null;
  earlyFinish?: number | null;
  lateFinish?: number | null;
  totalFloatHrs?: number | null;
  calendarHrsPerWeek?: number | null;
  dataDate?: number;
  row?: number;
}

/** Expected department rule: 60x → P600; 6[1-9]x → 6[1-9]00; 6[1-9]00 → itself; 7xx → 7100. */
export function expectedDepartment(team: string): string | null {
  if (/^60\d$/.test(team)) return 'P600';
  if (/^6[1-9]\d$/.test(team)) return `${team.slice(0, 2)}00`;
  if (/^6[1-9]00$/.test(team)) return team;
  if (/^7\d\d$/.test(team)) return '7100';
  return null;
}

let seq = 1;

/** Full `FactAssignment` with derived fields. */
export function assignmentRow(a: AsgIn, datasetId = 'asg', fileName = 'asg.xlsx'): FactAssignment {
  const id = seq++;
  const project = a.project ?? 'S.040';
  const team = a.team ?? '612';
  const { hull, isCopy } = canonicalProject(project);
  const budget = a.budgetHrs ?? 0;
  const actual = a.actualHrs ?? 0;
  const remaining = a.remainingHrs ?? 0;
  const dd = a.dataDate ?? 46341;
  const rs = a.remainingStart === undefined ? null : a.remainingStart;
  const rf = a.remainingFinish === undefined ? null : a.remainingFinish;
  const pf = a.plannedFinish === undefined ? null : a.plannedFinish;
  const name = a.activityName ?? `Activity ${id}`;
  const br = /\[([^\]]*)\]\s*$/.exec(name);
  const wbs = a.wbs ?? `${project}.07.BLK.DCNS.001.02`;
  const rest = wbs.startsWith(`${project}.`)
    ? wbs.slice(project.length + 1).split('.')
    : wbs.split('.');
  const cal = a.calendarHrsPerWeek === undefined ? 40 : a.calendarHrsPerWeek;
  const tf = a.totalFloatHrs === undefined ? null : a.totalFloatHrs;
  return {
    datasetId,
    project,
    hull,
    isCopy,
    taskId: a.taskId ?? id,
    taskrsrcId: a.taskrsrcId ?? id,
    activityId: a.activityId ?? `A${id}`,
    activityName: name,
    status: a.status ?? 'Not Started',
    activityType: 'TT_Task',
    wbs,
    team,
    department: a.department === undefined ? expectedDepartment(team) : a.department,
    location: a.location ?? null,
    resourceId: a.resourceId === undefined ? team : a.resourceId,
    role: a.role ?? null,
    budgetHrs: budget,
    actualHrs: actual,
    remainingHrs: remaining,
    plannedStart: a.plannedStart ?? null,
    plannedFinish: pf,
    actualStart: a.actualStart ?? null,
    actualFinish: a.actualFinish ?? null,
    remainingStart: rs,
    remainingFinish: rf,
    earlyStart: a.earlyStart === undefined ? rs : a.earlyStart,
    earlyFinish: a.earlyFinish === undefined ? rf : a.earlyFinish,
    lateFinish: a.lateFinish === undefined ? rf : a.lateFinish,
    totalFloatHrs: tf,
    calendarHrsPerWeek: cal,
    dataDate: dd,
    eac: actual + remaining,
    growthPct: budget === 0 ? null : (actual + remaining) / budget - 1,
    vac: budget - actual - remaining,
    floatWeeks: tf === null ? null : tf / (cal && cal > 0 ? cal : 40),
    isOverdue: rs !== null && Math.floor(rs) <= Math.floor(dd) + 1,
    isFirstWeek: (rf ?? 0) < Math.floor(dd) + 1 + 7,
    family: team.slice(0, 2),
    expectedDepartment: expectedDepartment(team),
    isSixHundreds: team.startsWith('6'),
    isDepartmentCode: /^6\d00$/.test(team),
    wbsLevels: [project, ...rest],
    nameBracketCode: br ? br[1]!.trim() : null,
    remainingDurationDays: rs !== null && rf !== null ? Math.floor(rf) - Math.floor(rs) : null,
    slippageDays: rf !== null && pf !== null ? Math.floor(rf) - Math.floor(pf) : null,
    sourceRef: { fileName, sheet: 'P6_Data', row: a.row ?? id + 1 },
  };
}

/** An assignment bundle. */
export function asgBundle(
  rows: readonly AsgIn[],
  id = 'asg',
  fileName = 'asg.xlsx',
  uploadedAt = '2026-11-30T00:00:00Z',
): DatasetBundle {
  const b = emptyBundle('p6-assignments', id, fileName, uploadedAt);
  b.tables.fact_assignment = rows.map((r) => assignmentRow(r, id, fileName));
  return b;
}

/** Compact history row. */
export interface HistIn {
  project?: string;
  projectGroup?: string;
  periodStart: number;
  periodEnd?: number;
  periodName?: string;
  team?: string;
  actualHrs: number;
  activitiesWorked?: number;
  row?: number;
}

/** Full `FactHistory` with derived fields. */
export function historyRow(
  h: HistIn,
  datasetId = 'hist',
  fileName = 'hist.xlsx',
  counted = COUNTED_HULLS,
  dataDate = 46341,
): FactHistory {
  const project = h.project ?? 'S.040';
  const team = h.team ?? '612';
  const { hull, isCopy } = canonicalProject(project);
  return {
    datasetId,
    project,
    hull,
    isCopy,
    projectGroup:
      h.projectGroup ??
      (['S.040', 'S.041', 'S.042'].includes(project) ? 'In Scope' : 'Other Project'),
    periodName: h.periodName ?? serialToIso(h.periodStart),
    periodStart: h.periodStart,
    periodEnd: h.periodEnd ?? h.periodStart + 6,
    isoWeek: isoWeekKeyOfSerial(h.periodStart),
    team,
    actualHrs: h.actualHrs,
    activitiesWorked: h.activitiesWorked ?? 1,
    family: team.slice(0, 2),
    isCountedHull: counted.map((c) => c.toLowerCase()).includes(project.toLowerCase()),
    isAfterDataDate: h.periodStart > dataDate,
    isDepartmentCode: /^6\d00$/.test(team),
    isSixHundreds: team.startsWith('6'),
    sourceRef: { fileName, sheet: 'P6_History', row: h.row ?? 2 },
  };
}

/** A history bundle. */
export function histBundle(
  rows: readonly HistIn[],
  id = 'hist',
  fileName = 'hist.xlsx',
  uploadedAt = '2026-11-30T00:00:00Z',
): DatasetBundle {
  const b = emptyBundle('p6-history', id, fileName, uploadedAt);
  b.tables.fact_history = rows.map((r) => historyRow(r, id, fileName));
  return b;
}

/** A rebalancing-inputs bundle with the workbook defaults (optionally overridden). */
export function rebalanceInputsBundle(
  over: Partial<RebalancingWorkbookInputs> = {},
  id = 'rb',
  fileName = 'rb.xlsx',
): DatasetBundle {
  const b = emptyBundle('rebalancing-workbook', id, fileName);
  b.tables.rebalancing_inputs = {
    projects: [
      { code: 'S.040', priority: 1, milestone: '2027-03-31' },
      { code: 'S.041', priority: 2, milestone: '2027-09-30' },
      { code: 'S.042', priority: 3, milestone: '2028-02-29' },
    ],
    priorityCheck: 'OK',
    marginMethod: 'Blend',
    customMargin: 0.15,
    historicalFloor: 0,
    historicalCap: 0.4,
    applyTo: 'All remaining work',
    historicalOverrunCached: null,
    marginInUseCached: null,
    capacityBasis: 'Best 13-week average',
    manualCapacity: null,
    capacityFactor: 1,
    reservedForOtherHulls: 4000,
    stdHoursPerWeek: 40,
    capacityInUseCached: null,
    demandBasis: 'P6 dates',
    curve: 'Bell',
    bellSigma: 0.2,
    targetCompletionDate: '2028-04-30',
    chartFamily: '67',
    dataDateCached: null,
    planStartCached: null,
    targetQuarterIndexCached: null,
    tradeFamilies: [],
    countedHulls: [],
    excludedTeams: [],
    teamsToWatch: [],
    sourceRef: { fileName, sheet: 'Inputs', range: 'B1:N57' },
    ...over,
  };
  return b;
}
