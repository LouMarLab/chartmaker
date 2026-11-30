/**
 * Manhour Rebalancing workbook `Inputs` sheet → `rebalancing_inputs` (DATA_DICTIONARY §2.5). The sheet is
 * a fixed template; cells are read at their documented addresses and the section labels are verified
 * (a moved layout raises a warning instead of silently reading wrong cells).
 *
 * @packageDocumentation
 */
import type { RebalancingWorkbookInputs } from '@chartmaker/contracts';
import type { SheetData } from '../io/xlsx/sheet';
import { parseCellRef } from '../io/xlsx/refs';
import { parseDateText, serialToIsoDate } from '../calendar/excel-serial';
import { codeText } from '../normalise/team';
import { norm, type ParseContext, usedRange } from './context';

function at(ref: string): [number, number] {
  const p = parseCellRef(ref)!;
  return [p.row, p.col];
}

/** Expected labels (normalised prefix) used to verify the template layout. */
const LABELS: [string, string][] = [
  ['B5', 'project (p6 short name)'],
  ['B12', 'margin method'],
  ['B21', 'capacity basis'],
  ['B29', 'demand basis'],
  ['B36', 'target completion date'],
  ['B43', 'trade family'],
  ['H43', 'hulls counted in capacity history'],
];

/** `true` when the sheet carries the Inputs template labels. */
export function looksLikeInputs(sheet: SheetData): boolean {
  return LABELS.filter(([ref, l]) => norm(sheet.text(...at(ref))).startsWith(l)).length >= 4;
}

/** Parses the Inputs sheet. */
export function parseRebalancingInputs(
  sheet: SheetData,
  ctx: ParseContext,
  date1904: boolean,
): RebalancingWorkbookInputs {
  const name = sheet.name;
  const bad = LABELS.filter(([ref, l]) => !norm(sheet.text(...at(ref))).startsWith(l));
  if (bad.length > 0) {
    ctx.warn(
      'inputs-layout',
      'warning',
      `Inputs: expected labels missing at ${bad.map(([r]) => r).join(', ')}; values may be misread`,
    );
  }
  const num = (ref: string): number | null => {
    const v = sheet.value(...at(ref));
    if (typeof v === 'number') return v;
    if (typeof v === 'string' && v.trim() !== '' && !Number.isNaN(Number(v))) return Number(v);
    return null;
  };
  const text = (ref: string): string | null => {
    const v = sheet.value(...at(ref));
    if (v === null || typeof v === 'boolean') return null;
    const s = String(v).trim();
    return s === '' ? null : s;
  };
  const isoDate = (ref: string): string | null => {
    const v = sheet.value(...at(ref));
    if (typeof v === 'number') return serialToIsoDate(date1904 ? v + 1462 : v);
    if (typeof v === 'string') {
      const s = parseDateText(v);
      return s === null ? null : serialToIsoDate(s);
    }
    return null;
  };
  const list = (col: string, from: number, to: number): string[] => {
    const out: string[] = [];
    for (let r = from; r <= to; r++) {
      const v = codeText(sheet.value(r, parseCellRef(`${col}1`)!.col) as string | number | null);
      if (v !== null && v !== '~') out.push(v);
    }
    return out;
  };

  const projects: RebalancingWorkbookInputs['projects'] = [];
  for (let r = 6; r <= 8; r++) {
    const code = text(`B${r}`);
    if (code === null) continue;
    const pr = num(`C${r}`);
    projects.push({ code, priority: pr, milestone: isoDate(`D${r}`) });
  }
  const tradeFamilies: RebalancingWorkbookInputs['tradeFamilies'] = [];
  for (let r = 44; r <= 53; r++) {
    const code = codeText(sheet.value(r, 2) as string | number | null);
    const fname = text(`C${r}`);
    if (code !== null && fname !== null) tradeFamilies.push({ code, name: fname });
  }
  const inputs: RebalancingWorkbookInputs = {
    projects,
    priorityCheck: text('D9'),
    marginMethod: text('C12') ?? '',
    customMargin: num('C13'),
    historicalFloor: num('C14'),
    historicalCap: num('C15'),
    applyTo: text('C16') ?? '',
    historicalOverrunCached: num('D17'),
    marginInUseCached: num('D18'),
    capacityBasis: text('C21') ?? '',
    manualCapacity: num('C22'),
    capacityFactor: num('C23'),
    reservedForOtherHulls: num('C24'),
    stdHoursPerWeek: num('C25'),
    capacityInUseCached: num('D26'),
    demandBasis: text('C29') ?? '',
    curve: text('C30') ?? '',
    bellSigma: num('C31'),
    targetCompletionDate: isoDate('C36'),
    chartFamily: text('C37'),
    dataDateCached: isoDate('D38'),
    planStartCached: isoDate('D39'),
    targetQuarterIndexCached: num('D40'),
    tradeFamilies,
    countedHulls: list('H', 44, 57),
    excludedTeams: list('J', 44, 49),
    teamsToWatch: list('M', 44, 55),
    sourceRef: ctx.ref(name, 'B1:N57'),
  };
  ctx.sheet({
    sheet: name,
    role: 'rebalancing-inputs',
    status: bad.length > 0 ? 'partial' : 'read',
    usedRange: usedRange(sheet),
    rowsRead: 57,
    rowsSkipped: 0,
  });
  ctx.item({
    action: 'read',
    scope: 'sheet',
    description: `Inputs: ${projects.length} projects, ${inputs.countedHulls.length} counted hulls, ${inputs.teamsToWatch.length} teams to watch`,
    sourceRef: inputs.sourceRef,
  });
  return inputs;
}
