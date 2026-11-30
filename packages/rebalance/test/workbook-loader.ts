/**
 * Test-side loader for the real Rebalancing workbook (golden tests only). Reads P6_Data, P6_History and the
 * Inputs values with ExcelJS and maps them onto the rebalance contracts. Never used by the app (the data-engine
 * owns production parsing).
 */
import { existsSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import ExcelJS from 'exceljs';
import type {
  CapacityBasis,
  CurveShape,
  DemandBasis,
  MarginApplyTo,
  MarginMethod,
  RebalanceAssignmentRow,
  RebalanceData,
  RebalanceHistoryRow,
  ScenarioInputs,
} from '@chartmaker/contracts';

export const WORKBOOK = 'Manhour_Rebalancing_S040-S042_QUARTERLY_milestones.xlsx';

/** sample-data folder: $CHARTMAKER_SAMPLE_DATA, else the nearest `sample-data/` walking up from this file. */
export function sampleDataDir(): string | null {
  const env = process.env.CHARTMAKER_SAMPLE_DATA;
  if (env) return existsSync(env) ? env : null;
  let dir = dirname(fileURLToPath(import.meta.url));
  for (;;) {
    const cand = join(dir, 'sample-data');
    if (existsSync(cand)) return cand;
    const up = resolve(dir, '..');
    if (up === dir) return null;
    dir = up;
  }
}

const EPOCH_MS = Date.UTC(1899, 11, 30);

type Cell = ExcelJS.CellValue;

/** Cell value → plain value (formula result, rich text joined). */
function plain(v: Cell): unknown {
  if (v === null || v === undefined) return null;
  if (typeof v === 'object' && !(v instanceof Date)) {
    if ('result' in v) return plain((v as { result: Cell }).result);
    if ('richText' in v)
      return (v as { richText: { text: string }[] }).richText.map((t) => t.text).join('');
    if ('text' in v) return (v as { text: string }).text;
    if ('error' in v) return null;
  }
  return v;
}

function serial(v: Cell): number | null {
  const p = plain(v);
  if (p === null || p === '') return null;
  if (p instanceof Date) return (p.getTime() - EPOCH_MS) / 86_400_000;
  if (typeof p === 'number') return p;
  return null;
}

function num(v: Cell): number | null {
  const p = plain(v);
  return typeof p === 'number' ? p : null;
}

function text(v: Cell): string {
  const p = plain(v);
  if (p === null) return '';
  if (p instanceof Date) return p.toISOString().slice(0, 10);
  return String(p);
}

function iso(v: Cell): string | null {
  const s = serial(v);
  if (s === null || s === 0) return null;
  return new Date(EPOCH_MS + Math.floor(s) * 86_400_000).toISOString().slice(0, 10);
}

const MARGIN: Record<string, MarginMethod> = {
  Historical: 'historical',
  Custom: 'custom',
  Blend: 'blend',
};
const APPLY: Record<string, MarginApplyTo> = {
  'All remaining work': 'allRemaining',
  'Not-started work only': 'notStartedOnly',
};
const BASIS: Record<string, CapacityBasis> = {
  'Best 13-week average': 'best13',
  'Recent 26-week average': 'recent26',
  Manual: 'manual',
};
const DEMAND: Record<string, DemandBasis> = { 'P6 dates': 'p6Dates', Curve: 'curve' };
const CURVE: Record<string, CurveShape> = {
  Flat: 'flat',
  'Front-loaded': 'frontLoaded',
  'Back-loaded': 'backLoaded',
  Bell: 'bell',
};

export interface LoadedWorkbook {
  data: RebalanceData;
  inputs: ScenarioInputs;
}

/** Loads the workbook's raw tables and Inputs. */
export async function loadWorkbook(path: string): Promise<LoadedWorkbook> {
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.readFile(path);
  const p6 = wb.getWorksheet('P6_Data');
  const hs = wb.getWorksheet('P6_History');
  const ws = wb.getWorksheet('Inputs');
  if (!p6 || !hs || !ws) throw new Error('P6_Data, P6_History or Inputs sheet missing');

  const assignments: RebalanceAssignmentRow[] = [];
  p6.eachRow({ includeEmpty: false }, (row, r) => {
    if (r === 1) return;
    const c = (i: number): Cell => row.getCell(i).value;
    if (plain(c(1)) === null) return;
    const teamRaw = plain(c(9));
    assignments.push({
      project: text(c(1)),
      status: text(c(6)),
      team: teamRaw === null ? '' : String(teamRaw),
      budgetHrs: num(c(14)),
      actualHrs: num(c(15)),
      remainingHrs: num(c(16)),
      remainingStart: serial(c(21)),
      remainingFinish: serial(c(22)),
      totalFloatHrs: num(c(26)),
      dataDate: serial(c(28)),
      teamStoredAsText: typeof teamRaw === 'string',
    });
  });
  const history: RebalanceHistoryRow[] = [];
  hs.eachRow({ includeEmpty: false }, (row, r) => {
    if (r === 1) return;
    const c = (i: number): Cell => row.getCell(i).value;
    if (plain(c(1)) === null) return;
    const teamRaw = plain(c(6));
    history.push({
      project: text(c(1)),
      periodStart: serial(c(4)) ?? 0,
      team: teamRaw === null ? '' : String(teamRaw),
      actualHrs: num(c(7)),
    });
  });

  const v = (ref: string): Cell => ws.getCell(ref).value;
  const manual = num(v('C22'));
  const inputs: ScenarioInputs = {
    version: 1,
    projects: [6, 7, 8].map((r) => ({
      code: text(v(`B${r}`)),
      priority: num(v(`C${r}`)) ?? 0,
      milestone: iso(v(`D${r}`)),
    })),
    margin: {
      method: MARGIN[text(v('C12'))]!,
      custom: num(v('C13')) ?? 0,
      historicalFloor: num(v('C14')) ?? 0,
      historicalCap: num(v('C15')) ?? 0,
      applyTo: APPLY[text(v('C16'))]!,
    },
    capacity: {
      basis: BASIS[text(v('C21'))]!,
      manualHrsPerWeek: manual,
      factor: num(v('C23')) ?? 0,
      reservedForOtherHulls: num(v('C24')) ?? 0,
      stdHoursPerPersonWeek: num(v('C25')) ?? 0,
    },
    demand: {
      basis: DEMAND[text(v('C29'))]!,
      curve: CURVE[text(v('C30'))]!,
      bellSigma: num(v('C31')) ?? 0,
    },
    targetDate: iso(v('C36')),
    chartFamily: text(v('C37')),
    lists: {
      tradeFamilies: Array.from({ length: 10 }, (_, i) => ({
        code: text(v(`B${44 + i}`)),
        name: text(v(`C${44 + i}`)),
      })),
      countedHulls: Array.from({ length: 14 }, (_, i) => text(v(`H${44 + i}`))),
      marginExcludedTeams: Array.from({ length: 6 }, (_, i) => text(v(`J${44 + i}`))),
      teamsToWatch: Array.from({ length: 12 }, (_, i) => text(v(`M${44 + i}`))),
    },
  };
  return { data: { assignments, history }, inputs };
}
