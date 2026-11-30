/**
 * Deterministic synthetic datasets for query-engine tests and benchmarks (no Math.random).
 */
import type {
  CellKind,
  DatasetBundle,
  DimTeam,
  FactHistory,
  FactWeekly,
} from '@chartmaker/contracts';
import {
  addWeeks,
  buildDimWeek,
  defaultReportCalendar,
  weekMondaySerial,
} from '../../src/calendar/index';
import { TeamMasterBuilder } from '../../src/model/dims';

/** Mulberry32 PRNG. */
export function prng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export const TEAMS = ['612', '613', '615', '631', '632', '641', '651', '671', '693', '711'];
export const HULLS = ['S036', 'S037', 'S040', 'S041', 'S042'];

const kind = (v: number | null): CellKind =>
  v === null ? 'blank' : v === 0 ? 'zero' : v < 0 ? 'negative' : 'number';

/** `n` fact_weekly rows over 52 reports, 10 teams and 5 hulls (some blanks, zeros and negatives). */
export function weeklyRows(n: number, datasetId = 'ds-a', seed = 1): FactWeekly[] {
  const rnd = prng(seed);
  const cal = defaultReportCalendar();
  const rows: FactWeekly[] = [];
  for (let i = 0; i < n; i++) {
    const team = TEAMS[i % TEAMS.length]!;
    const hull = HULLS[Math.floor(i / TEAMS.length) % HULLS.length]!;
    const reportIndex = 1 + (Math.floor(i / 50) % 52);
    const u = rnd();
    const planned = u < 0.1 ? null : u < 0.25 ? 0 : Math.round((rnd() - 0.05) * 200);
    const v = rnd();
    const actual = v < 0.1 ? null : v < 0.2 ? 0 : Math.round((rnd() - 0.03) * 180);
    const weeks = cal.isoWeeksOf(reportIndex);
    rows.push({
      datasetId,
      source: 'pva-team-sheet',
      hull,
      sourceProject: hull,
      team,
      teamSheet: `${team.slice(0, 2)}0`,
      workstream: `${team} - Team ${team}`,
      isoWeek: weeks[weeks.length - 1]!,
      isoWeeksCovered: weeks,
      reportIndex,
      weekLabel: `Week ${reportIndex}`,
      position: reportIndex,
      planned,
      actual,
      isBlankPlanned: planned === null,
      isBlankActual: actual === null,
      rawPlanned: kind(planned),
      rawActual: kind(actual),
      isLabelPositionMismatch: false,
      sourceRef: {
        fileName: 'synthetic.xlsx',
        sheet: `${team.slice(0, 2)}0`,
        range: `D${i + 2}:D${i + 3}`,
      },
    });
  }
  return rows;
}

/** `n` fact_history rows. */
export function historyRows(n: number, datasetId = 'ds-h', seed = 7): FactHistory[] {
  const rnd = prng(seed);
  const out: FactHistory[] = [];
  for (let i = 0; i < n; i++) {
    const team = TEAMS[i % TEAMS.length]!;
    const week = addWeeks('2025-W40', Math.floor(i / 20) % 60);
    const start = weekMondaySerial(week);
    out.push({
      datasetId,
      project: i % 7 === 0 ? 'S.040aa-1' : 'S.040',
      hull: 'S040',
      isCopy: i % 7 === 0,
      projectGroup: 'In Scope',
      periodName: '',
      periodStart: start,
      periodEnd: start + 6,
      isoWeek: week,
      team,
      actualHrs: Math.round(rnd() * 500) - 20,
      activitiesWorked: 1 + Math.floor(rnd() * 9),
      family: team.slice(0, 2),
      isCountedHull: i % 7 !== 0,
      isAfterDataDate: false,
      isDepartmentCode: false,
      isSixHundreds: team.startsWith('6'),
      sourceRef: {
        fileName: 'hist.xlsx',
        sheet: 'Query3',
        range: `A${i + 2}:H${i + 2}`,
        row: i + 2,
      },
    });
  }
  return out;
}

/** Team master for {@link TEAMS}. */
export function teamsFor(rows: FactWeekly[]): DimTeam[] {
  const b = new TeamMasterBuilder();
  b.addWeekly(rows, 'pva-workbook');
  return b.build();
}

/** A minimal bundle around synthetic weekly rows. */
export function weeklyBundle(
  rows: FactWeekly[],
  id = rows[0]?.datasetId ?? 'ds-a',
  dataDate?: string,
): DatasetBundle {
  const meta: DatasetBundle['meta'] = {
    id,
    name: id,
    kind: 'pva-workbook',
    fileName: `${id}.xlsx`,
    uploadedAt: '2026-11-30T00:00:00Z',
    rowCounts: { fact_weekly: rows.length },
    detection: {
      kind: 'pva-workbook',
      rule: 'synthetic',
      confidence: 1,
      matchedSheets: [],
      matchedHeaders: [],
    },
  };
  if (dataDate) meta.dataDate = dataDate;
  return {
    meta,
    tables: {
      fact_weekly: rows,
      dim_team: teamsFor(rows),
      dim_project: [],
      dim_week: buildDimWeek(
        rows.flatMap((r) => r.isoWeeksCovered),
        defaultReportCalendar(),
      ),
    },
    structure: {},
    report: {
      fileName: `${id}.xlsx`,
      status: 'ok',
      sheets: [],
      items: [],
      warnings: [],
      rowCounts: {},
    },
  };
}

/** A minimal bundle around synthetic history rows. */
export function historyBundle(rows: FactHistory[], id = 'ds-h'): DatasetBundle {
  const b = weeklyBundle([], id);
  b.meta.kind = 'p6-history';
  b.tables = {
    fact_history: rows,
    dim_team: [],
    dim_project: [],
    dim_week: buildDimWeek(rows.map((r) => r.isoWeek)),
  };
  return b;
}
