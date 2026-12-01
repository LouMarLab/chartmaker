/**
 * PvA team sheets (`610` … `700`) → `fact_weekly` (`source = 'pva-team-sheet'`) and `PvaBlock` structure
 * facts. Blocks are located by pattern (a row whose D cell is `Week 1`), values are mapped by the
 * sub-block **header label** (`Week N` = report N; DATA_DICTIONARY §2.1 header trap), the column
 * position is kept, and every row is read defensively (unexpected rows are skipped with a reason).
 *
 * @packageDocumentation
 */
import type { CellKind, FactWeekly, PvaBlock, ReportedRow, SourceRef } from '@chartmaker/contracts';
import type { SheetData } from '../io/xlsx/sheet';
import { cellRef, colToLetters } from '../io/xlsx/refs';
import type { ReportCalendar } from '../calendar/report-calendar';
import { canonicalProject } from '../normalise/project';
import { splitBlockTitle } from '../normalise/team';
import { classifySlot, emptyKindCounts, norm, type ParseContext, type SlotValue, usedRange, lookup } from './context';

/** First column of the week values (D). */
export const FIRST_WEEK_COL = 4;
const WEEK_LABEL_RE = /^week\s*(\d+)$/i;

/** One located S-code pair inside a block. */
interface Pair {
  scode: string;
  plannedRow: number;
  actualRow: number | null;
}

/** One located block before value extraction. */
interface LocatedBlock {
  headerRow: number;
  title: string;
  kind: string;
  isAllTables: boolean;
  labels: { label: string; reportIndex: number | null; position: number; col: number }[];
  bodyRows: number[];
}

/** Week-header labels of a block header row (contiguous `Week N` cells from D). */
function readLabels(sheet: SheetData, row: number): LocatedBlock['labels'] {
  const out: LocatedBlock['labels'] = [];
  for (let c = FIRST_WEEK_COL; ; c++) {
    const t = sheet.text(row, c);
    const m = t === null ? null : WEEK_LABEL_RE.exec(t.trim());
    if (!m) break;
    out.push({
      label: t!.trim(),
      reportIndex: Number(m[1]),
      position: c - FIRST_WEEK_COL + 1,
      col: c,
    });
  }
  return out;
}

/** `true` when row `r` is a block header (D = `Week 1`). */
export function isBlockHeaderRow(sheet: SheetData, r: number): boolean {
  const t = sheet.text(r, FIRST_WEEK_COL);
  return t !== null && /^week\s*1$/i.test(t.trim());
}

/** Locates every block (sub-team blocks and ALL TABLES) on a team sheet. */
export function locateBlocks(sheet: SheetData): LocatedBlock[] {
  const blocks: LocatedBlock[] = [];
  for (const r of sheet.rowNumbers()) {
    if (!isBlockHeaderRow(sheet, r)) continue;
    const title = (sheet.text(r, 2) ?? '').trim() === '' ? '' : sheet.text(r, 2)!;
    const kind = sheet.text(r, 3) ?? '';
    const body: number[] = [];
    for (let rr = r + 1; rr <= sheet.maxRow; rr++) {
      if (sheet.isBlank(rr, 2) && sheet.isBlank(rr, 3)) break;
      if (isBlockHeaderRow(sheet, rr)) break;
      body.push(rr);
    }
    blocks.push({
      headerRow: r,
      title,
      kind,
      isAllTables: /ALL\s+TABLES/i.test(title),
      labels: readLabels(sheet, r),
      bodyRows: body,
    });
  }
  return blocks;
}

/** Options for {@link parseTeamSheet}. */
export interface TeamSheetOptions {
  /**
   * Emit a row for every S-code × header column, including both-blank pairs after the sheet's last
   * reported week (default false: such future slots are omitted; leading/inner blanks are always kept).
   */
  dense: boolean;
}

/** Output of one team sheet. */
export interface TeamSheetResult {
  rows: FactWeekly[];
  blocks: PvaBlock[];
  kpiCells: { sheet: string; cell: string; formula?: string; kind: CellKind }[];
  /** Highest report index holding a value on this sheet. */
  lastReport: number;
  /** Report indices with at least one non-blank value. */
  reportsWithData: Set<number>;
  /** Per-measure cell-kind census over every S-code slot within the header width. */
  census: { planned: Record<CellKind, number>; actual: Record<CellKind, number> };
  /** Sub-block header labels missing in the 1…last-label sequence (610/620: 42, 43). */
  missingReports: number[];
}

const MEASURE_OF_LABEL: Record<string, ReportedRow['measure']> = {
  'total planned': 'planned',
  'total actual': 'actual',
  'cumulative planned': 'cumulativePlanned',
  'cumulative actual': 'cumulativeActual',
};

/**
 * Parses one team sheet. `calendar` maps report indices to ISO weeks.
 */
export function parseTeamSheet(
  sheet: SheetData,
  ctx: ParseContext,
  datasetId: string,
  calendar: ReportCalendar,
  opts: TeamSheetOptions,
): TeamSheetResult {
  const name = sheet.name;
  const located = locateBlocks(sheet);
  const census = { planned: emptyKindCounts(), actual: emptyKindCounts() };
  const blocks: PvaBlock[] = [];
  const rows: FactWeekly[] = [];
  const reportsWithData = new Set<number>();
  let rowsSkipped = 0;
  let hardcoded = 0;
  const hardcodedRefs: SourceRef[] = [];

  // First pass: pairs per sub-block, and the last report with data on the sheet.
  interface Sub {
    lb: LocatedBlock;
    code: string;
    pairs: Pair[];
    totals: { label: string; row: number }[];
    skipped: { cell: string; reason: string }[];
  }
  const subs: Sub[] = [];
  let lastReport = 0;
  let sheetPositionToReport: Map<number, number> | null = null;

  for (const lb of located) {
    const skipped: { cell: string; reason: string }[] = [];
    if (lb.isAllTables) continue;
    const split = splitBlockTitle(lb.title);
    if (!split) {
      ctx.skip(
        'block',
        `block "${lb.title}" (${name}!B${lb.headerRow})`,
        'no-team-code',
        'Block title does not start with a team code',
        ctx.ref(name, `B${lb.headerRow}`),
      );
      rowsSkipped += lb.bodyRows.length;
      continue;
    }
    if (lb.labels.length === 0) continue;
    if (!sheetPositionToReport) {
      sheetPositionToReport = new Map(
        lb.labels.map((l) => [l.position, l.reportIndex ?? l.position]),
      );
    }
    const pairs: Pair[] = [];
    const totals: { label: string; row: number }[] = [];
    const seen = new Set<string>();
    const body = lb.bodyRows;
    for (let i = 0; i < body.length; i++) {
      const r = body[i]!;
      const c = norm(sheet.text(r, 3));
      const b = (sheet.text(r, 2) ?? '').trim();
      if (c === 'planned' && b !== '') {
        const next = body[i + 1];
        let actualRow: number | null = null;
        if (
          next !== undefined &&
          norm(sheet.text(next, 3)) === 'actual' &&
          sheet.isBlank(next, 2)
        ) {
          actualRow = next;
          i++;
        }
        const cp = canonicalProject(b);
        if (!cp.recognised) {
          skipped.push({ cell: `B${r}`, reason: `unrecognised S-code "${b}"` });
          rowsSkipped += actualRow ? 2 : 1;
          continue;
        }
        if (seen.has(b.toUpperCase())) {
          skipped.push({
            cell: `B${r}`,
            reason: `duplicate S-code row ${b} in the block (first kept)`,
          });
          rowsSkipped += actualRow ? 2 : 1;
          ctx.warn(
            'duplicate-scode',
            'warning',
            'Duplicate S-code rows inside a block (first kept)',
            {
              ref: ctx.ref(name, `B${r}`),
            },
          );
          continue;
        }
        seen.add(b.toUpperCase());
        if (actualRow === null) {
          ctx.warn(
            'missing-actual-row',
            'warning',
            'Planned row without an Actual row below it (Actual read as blank)',
            {
              ref: ctx.ref(name, `B${r}`),
            },
          );
        }
        pairs.push({ scode: b, plannedRow: r, actualRow });
      } else if (c === 'total planned' || c === 'total actual') {
        totals.push({ label: sheet.text(r, 3)!.trim(), row: r });
      } else if (c === 'actual') {
        skipped.push({ cell: `C${r}`, reason: 'Actual row without a Planned row above it' });
        rowsSkipped++;
      } else {
        skipped.push({
          cell: `B${r}`,
          reason: `unrecognised row (B="${b}", C="${sheet.text(r, 3) ?? ''}")`,
        });
        rowsSkipped++;
      }
    }
    for (const s of skipped) {
      ctx.skip(
        'row',
        `${name}!${s.cell} in block ${lb.title}`,
        'unrecognised-row',
        s.reason,
        ctx.ref(name, s.cell),
      );
    }
    // last report with data
    for (const p of pairs) {
      for (const l of lb.labels) {
        if (l.reportIndex === null) continue;
        const blankP = sheet.isBlank(p.plannedRow, l.col);
        const blankA = p.actualRow === null || sheet.isBlank(p.actualRow, l.col);
        if (!blankP || !blankA) {
          reportsWithData.add(l.reportIndex);
          if (l.reportIndex > lastReport) lastReport = l.reportIndex;
        }
      }
    }
    subs.push({ lb, code: split.code, pairs, totals, skipped });
  }

  // Second pass: rows, census and structure.
  let labelMismatchBlocks = 0;
  let valuesBeyond = 0;
  for (const s of subs) {
    const { lb, code } = s;
    const width = lb.labels.length;
    const mism = lb.labels.filter((l) => l.reportIndex !== l.position);
    if (mism.length > 0) {
      labelMismatchBlocks++;
      ctx.warn(
        'label-position-mismatch',
        'info',
        'Week header labels differ from column positions; values are mapped by label (= report index)',
        {
          key: name,
          ref: ctx.ref(
            name,
            `${cellRef(lb.headerRow, mism[0]!.col)}:${cellRef(lb.headerRow, mism[mism.length - 1]!.col)}`,
          ),
        },
      );
    }
    for (const p of s.pairs) {
      const cp = canonicalProject(p.scode);
      for (const l of lb.labels) {
        const pv: SlotValue = classifySlot(sheet, p.plannedRow, l.col);
        const av: SlotValue =
          p.actualRow === null
            ? { kind: 'blank', value: null }
            : classifySlot(sheet, p.actualRow, l.col);
        census.planned[pv.kind]++;
        census.actual[av.kind]++;
        if (l.reportIndex === null) continue;
        if (!opts.dense && pv.kind === 'blank' && av.kind === 'blank' && l.reportIndex > lastReport)
          continue;
        const weeks = calendar.isoWeeksOf(l.reportIndex);
        const letter = colToLetters(l.col);
        const row: FactWeekly = {
          datasetId,
          source: 'pva-team-sheet',
          hull: cp.canonical,
          sourceProject: p.scode,
          team: code,
          teamSheet: name,
          workstream: lb.title,
          isoWeek: weeks[weeks.length - 1] ?? '',
          isoWeeksCovered: weeks,
          reportIndex: l.reportIndex,
          weekLabel: l.label,
          position: l.position,
          planned: pv.value,
          actual: av.value,
          isBlankPlanned: pv.kind === 'blank',
          isBlankActual: av.kind === 'blank',
          rawPlanned: pv.kind,
          rawActual: av.kind,
          isLabelPositionMismatch: l.reportIndex !== l.position,
          sourceRef: ctx.ref(
            name,
            p.actualRow === null
              ? `${letter}${p.plannedRow}`
              : `${letter}${p.plannedRow}:${letter}${p.actualRow}`,
          ),
        };
        if (pv.text !== undefined) row.rawPlannedText = pv.text;
        if (av.text !== undefined) row.rawActualText = av.text;
        rows.push(row);
      }
      // values right of the header width (misaligned rows)
      for (const r of p.actualRow === null ? [p.plannedRow] : [p.plannedRow, p.actualRow]) {
        for (let c = FIRST_WEEK_COL + width; c < FIRST_WEEK_COL + width + 2; c++) {
          if (!sheet.isBlank(r, c)) {
            valuesBeyond++;
            ctx.warn(
              'value-beyond-header',
              'warning',
              'Values right of the last week header were ignored',
              {
                ref: ctx.ref(name, cellRef(r, c)),
              },
            );
          }
        }
      }
    }
    const reportedRows: ReportedRow[] = [];
    for (const t of s.totals) {
      const rr = reportedRow(sheet, ctx, t.row, t.label, lb.labels, null);
      reportedRows.push(rr.row);
      hardcoded += rr.hardcoded.length;
      for (const h of rr.hardcoded)
        if (hardcodedRefs.length < 20) hardcodedRefs.push(ctx.ref(name, h));
    }
    const lastCol = colToLetters(FIRST_WEEK_COL + Math.max(width, 1) - 1);
    const lastBody = lb.bodyRows[lb.bodyRows.length - 1] ?? lb.headerRow;
    blocks.push({
      sheet: name,
      title: lb.title,
      workstream: code,
      isAllTables: false,
      header: lb.labels.map((l) => ({
        label: l.label,
        reportIndex: l.reportIndex,
        position: l.position,
        cell: cellRef(lb.headerRow, l.col),
      })),
      reportedRows,
      skipped: s.skipped,
      sourceRef: ctx.ref(name, `B${lb.headerRow}:${lastCol}${lastBody}`),
    });
    ctx.item({
      action: 'read',
      scope: 'block',
      description: `block ${lb.title} (${name}!B${lb.headerRow}): ${s.pairs.length} S-code pairs × ${width} weeks`,
      sourceRef: ctx.ref(name, `B${lb.headerRow}:${lastCol}${lastBody}`),
      count: s.pairs.length,
    });
  }

  // ALL TABLES blocks: structure only (recomputed from the sub-blocks, never used for values).
  for (const lb of located) {
    if (!lb.isAllTables) continue;
    const reportedRows: ReportedRow[] = [];
    for (const r of lb.bodyRows) {
      const label = (sheet.text(r, 2) ?? '').trim();
      if (!lookup(MEASURE_OF_LABEL, norm(label))) continue;
      const rr = reportedRow(sheet, ctx, r, label, lb.labels, sheetPositionToReport);
      reportedRows.push(rr.row);
    }
    const width = lb.labels.length;
    const lastCol = colToLetters(FIRST_WEEK_COL + Math.max(width, 1) - 1);
    const lastBody = lb.bodyRows[lb.bodyRows.length - 1] ?? lb.headerRow;
    blocks.push({
      sheet: name,
      title: lb.title,
      workstream: 'ALL',
      isAllTables: true,
      header: lb.labels.map((l) => ({
        label: l.label,
        reportIndex: l.reportIndex,
        position: l.position,
        cell: cellRef(lb.headerRow, l.col),
      })),
      reportedRows,
      skipped: [],
      sourceRef: ctx.ref(name, `B${lb.headerRow}:${lastCol}${lastBody}`),
    });
    ctx.skip(
      'block',
      `block ${lb.title} (${name}!B${lb.headerRow})`,
      'recomputed',
      'ALL TABLES totals are recomputed from the sub-team blocks (its week labels are unreliable); kept for reconciliation only',
      ctx.ref(name, `B${lb.headerRow}:${lastCol}${lastBody}`),
    );
  }

  // Missing report weeks in the sub-block labels.
  const labelSet = new Set<number>();
  for (const s of subs)
    for (const l of s.lb.labels) if (l.reportIndex !== null) labelSet.add(l.reportIndex);
  const missing: number[] = [];
  for (let i = 1; i <= lastReport; i++) if (!labelSet.has(i)) missing.push(i);
  if (missing.length > 0) {
    ctx.warn(
      'report-weeks-missing',
      'warning',
      `Sheet ${name}: report weeks ${missing.join(', ')} have no column (header labels skip them)`,
      { key: name, ref: ctx.ref(name, `D${subs[0]?.lb.headerRow ?? 1}`) },
    );
  }
  if (hardcoded > 0) {
    ctx.warn(
      'hardcoded-total',
      'info',
      `Sheet ${name}: total cells hold values where formulas are expected`,
      {
        key: name,
        count: hardcoded,
      },
    );
    const w = ctx
      .warnings()
      .find((x) => x.code === 'hardcoded-total' && x.message.includes(`Sheet ${name}:`));
    if (w) w.sourceRefs = hardcodedRefs;
  }
  if (
    census.actual.blank === Object.values(census.actual).reduce((a, b) => a + b, 0) &&
    subs.length > 0
  ) {
    ctx.warn(
      'no-actuals',
      'info',
      `Sheet ${name}: every Actual cell is blank (fixed-price contracts report no actuals)`,
      {
        key: name,
      },
    );
  }
  void labelMismatchBlocks;
  void valuesBeyond;

  // Dashboard KPI "Weeks actual > planned".
  const kpiCells: TeamSheetResult['kpiCells'] = [];
  for (let r = 1; r <= Math.min(20, sheet.maxRow); r++) {
    const cols = sheet.rowColumns(r);
    for (const c of cols) {
      if (!/^weeks actual\s*>\s*planned/i.test((sheet.text(r, c) ?? '').trim())) continue;
      const vc = cols.find((x) => x > c && (!sheet.isBlank(r, x) || sheet.hasFormula(r, x)));
      if (vc === undefined) continue;
      const k = classifySlot(sheet, r, vc).kind;
      const kpi: TeamSheetResult['kpiCells'][number] = {
        sheet: name,
        cell: cellRef(r, vc),
        kind: k,
      };
      const f = sheet.formula(r, vc);
      if (f !== undefined) kpi.formula = f;
      kpiCells.push(kpi);
    }
  }

  const all = emptyKindCounts();
  for (const k of Object.keys(all) as CellKind[]) all[k] = census.planned[k] + census.actual[k];
  ctx.sheet({
    sheet: name,
    role: 'pva-team-sheet',
    status: rowsSkipped > 0 ? 'partial' : 'read',
    usedRange: usedRange(sheet),
    rowsRead: subs.reduce((n, s) => n + s.pairs.length * 2, 0),
    rowsSkipped,
    blocksFound: located.length,
    cellKindCounts: all,
    ...(rowsSkipped > 0 ? { reason: 'some block rows could not be interpreted (see items)' } : {}),
  });

  return { rows, blocks, kpiCells, lastReport, reportsWithData, census, missingReports: missing };
}

function reportedRow(
  sheet: SheetData,
  ctx: ParseContext,
  row: number,
  label: string,
  labels: LocatedBlock['labels'],
  positionToReport: Map<number, number> | null,
): { row: ReportedRow; hardcoded: string[] } {
  const valuesByReport: Record<number, number | null> = {};
  const kindsByReport: Record<number, CellKind> = {};
  const hardcoded: string[] = [];
  for (const l of labels) {
    const idx = positionToReport
      ? (positionToReport.get(l.position) ?? l.reportIndex)
      : l.reportIndex;
    if (idx === null) continue;
    const v = classifySlot(sheet, row, l.col);
    valuesByReport[idx] = v.value;
    kindsByReport[idx] = v.kind;
    if (v.kind !== 'blank' && !sheet.hasFormula(row, l.col)) hardcoded.push(cellRef(row, l.col));
  }
  const first = labels[0];
  const last = labels[labels.length - 1];
  return {
    row: {
      label,
      measure: lookup(MEASURE_OF_LABEL, norm(label)) ?? 'planned',
      valuesByReport,
      kindsByReport,
      sourceRef: ctx.ref(
        sheet.name,
        first && last ? `${cellRef(row, first.col)}:${cellRef(row, last.col)}` : `B${row}`,
      ),
    },
    hardcoded,
  };
}
