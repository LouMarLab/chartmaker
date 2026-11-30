/**
 * Source detection by sheet names, header rows and Excel table names – never by file name
 * (DATA_DICTIONARY §5). Reads only the first rows of each sheet.
 *
 * @packageDocumentation
 */
import type { DatasetKind, DetectionEvidence } from '@chartmaker/contracts';
import type { WorkbookReader } from './io/xlsx/workbook';
import { findPsrHeader, type PsrHeader } from './parse/psr';
import {
  ASSIGNMENT_HEADERS,
  ASSIGNMENT_SIGNATURE,
  HISTORY_HEADERS,
  HISTORY_SIGNATURE,
  mapHeader,
  type HeaderMap,
} from './parse/p6';
import { isBlockHeaderRow } from './parse/pva-team-sheet';
import { looksLikeInputs } from './parse/rebalancing-inputs';

/** Team-sheet names: supervisor codes `6x0` and `700`. */
export const TEAM_SHEET_NAME_RE = /^(6\d0|700)$/;

/** Everything the detector found. */
export interface Detection {
  /** Chosen kind (`null` = unrecognised). */
  kind: DatasetKind | null;
  /** Evidence for the parse report. */
  evidence: DetectionEvidence | null;
  /** Team sheets with a `Week 1` header in column D. */
  teamSheets: string[];
  /** PSR long-table sheet and its header. */
  psr?: { sheet: string; header: PsrHeader };
  /** Query A sheets. */
  assignments: { sheet: string; header: HeaderMap<(typeof ASSIGNMENT_HEADERS)[number][1]> }[];
  /** Query B sheets. */
  history: { sheet: string; header: HeaderMap<(typeof HISTORY_HEADERS)[number][1]> }[];
  /** Rebalancing `Inputs` sheet. */
  inputsSheet?: string;
  /** Why nothing matched. */
  reason?: string;
}

/** Detects the source kind of a workbook. */
export function detectWorkbook(wb: WorkbookReader): Detection {
  const names = wb.sheetNames();
  const worksheets = wb.sheets.filter((s) => s.kind === 'worksheet').map((s) => s.name);
  const tables = wb.tables();
  const tableNames = tables.map((t) => t.name);
  const det: Detection = {
    kind: null,
    evidence: null,
    teamSheets: [],
    assignments: [],
    history: [],
  };
  const matchedHeaders: string[] = [];

  for (const name of worksheets) {
    if (TEAM_SHEET_NAME_RE.test(name.trim())) {
      const head = wb.sheetHead(name, 40);
      if (head.rowNumbers().some((r) => isBlockHeaderRow(head, r))) det.teamSheets.push(name);
      continue;
    }
    const head = wb.sheetHead(name, 5);
    if (!det.psr) {
      const h = findPsrHeader(head);
      if (h) {
        det.psr = { sheet: name, header: h };
        matchedHeaders.push(...h.matched);
        continue;
      }
    }
    const a = mapHeader(head, ASSIGNMENT_HEADERS, ASSIGNMENT_SIGNATURE);
    if (a) {
      det.assignments.push({ sheet: name, header: a });
      matchedHeaders.push(...ASSIGNMENT_SIGNATURE);
      continue;
    }
    const hi = mapHeader(head, HISTORY_HEADERS, HISTORY_SIGNATURE);
    if (hi) {
      det.history.push({ sheet: name, header: hi });
      matchedHeaders.push(...HISTORY_SIGNATURE);
    }
  }
  const has = (n: string): boolean => names.includes(n);
  const rebalancingSheets =
    has('Inputs') && (has('600 Rebalance') || (has('Results') && has('Trades')));
  if (rebalancingSheets) {
    const head = wb.sheetHead('Inputs', 60);
    if (looksLikeInputs(head)) det.inputsSheet = 'Inputs';
  }

  const candidates: {
    kind: DatasetKind;
    confidence: number;
    rule: string;
    sheets: string[];
    notes?: string[];
  }[] = [];
  if (det.inputsSheet) {
    const sheets = ['Inputs', ...['600 Rebalance', 'Results', 'Trades'].filter(has)];
    const p6 = det.assignments.length + det.history.length;
    candidates.push({
      kind: 'rebalancing-workbook',
      confidence: p6 > 0 ? 1 : 0.8,
      rule: 'sheets:Inputs+600 Rebalance|Results+Trades',
      sheets: [
        ...sheets,
        ...det.assignments.map((x) => x.sheet),
        ...det.history.map((x) => x.sheet),
      ],
      ...(p6 === 0 ? { notes: ['no embedded P6 tables found'] } : {}),
    });
  }
  if (det.teamSheets.length > 0) {
    candidates.push({
      kind: 'pva-workbook',
      confidence: det.psr ? 1 : 0.6,
      rule: det.psr
        ? 'sheets:6x0/700 with Week 1 + PSR header'
        : 'sheets:6x0/700 with Week 1 (no PSR sheet)',
      sheets: [...det.teamSheets, ...(det.psr ? [det.psr.sheet] : [])],
      ...(det.psr ? {} : { notes: ['no PSR sheet: the built-in report calendar is used'] }),
    });
  }
  if (det.psr) {
    candidates.push({
      kind: 'psr-raw',
      confidence: det.teamSheets.length === 0 ? 1 : 0.5,
      rule: 'header:PSR long table',
      sheets: [det.psr.sheet],
    });
  }
  if (det.assignments.length > 0) {
    candidates.push({
      kind: 'p6-assignments',
      confidence: tableNames.includes('Query2') ? 1 : 0.9,
      rule: 'header:taskrsrc_id+Remaining Hrs',
      sheets: det.assignments.map((x) => x.sheet),
    });
  }
  if (det.history.length > 0) {
    candidates.push({
      kind: 'p6-history',
      confidence: tableNames.includes('Query3') ? 1 : 0.9,
      rule: 'header:Period Start+Activities Worked',
      sheets: det.history.map((x) => x.sheet),
    });
  }
  if (candidates.length === 0) {
    det.reason =
      'No known layout found: expected PvA team sheets (610…700 with "Week 1" in column D), the PSR long table, ' +
      'a P6 export (headers taskrsrc_id + Remaining Hrs, or Period Start + Activities Worked) or the Rebalancing workbook (Inputs …).';
    return det;
  }
  // Priority: rebalancing > pva > psr > p6 (P6 files may legitimately yield two datasets).
  const order: DatasetKind[] = [
    'rebalancing-workbook',
    'pva-workbook',
    'psr-raw',
    'p6-assignments',
    'p6-history',
  ];
  candidates.sort((a, b) => order.indexOf(a.kind) - order.indexOf(b.kind));
  const top = candidates[0]!;
  det.kind = top.kind;
  det.evidence = {
    kind: top.kind,
    rule: top.rule,
    confidence: top.confidence,
    matchedSheets: top.sheets,
    matchedHeaders: [...new Set(matchedHeaders)],
  };
  if (tableNames.length > 0) det.evidence.tableNames = tableNames;
  const alts = candidates.slice(1).map((c) => ({ kind: c.kind, confidence: c.confidence }));
  if (alts.length > 0) det.evidence.alternatives = alts;
  if (top.notes) det.evidence.notes = top.notes;
  return det;
}
