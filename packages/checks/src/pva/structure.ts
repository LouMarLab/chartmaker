/**
 * Structural PvA checks on the workbook layout facts (`DatasetBundle.structure.pva`) and the parse report:
 * PVA-14, 15, 17, 24, 27, 28, 30, 31, 32, 33, 38.
 *
 * @packageDocumentation
 */
import type {
  CheckDefinition,
  CheckResult,
  DatasetBundle,
  Finding,
  PvaBlock,
  ReportedRow,
  SourceRef,
} from '@chartmaker/contracts';
import { defineCheck, SHARED, sev } from '../define';
import type { CheckContext } from '../types';
import { ids, psrBundles, psrRows, pvaBundles, teamSheetRows } from '../util/bundles';
import { fmtHours, fmtPct } from '../util/format';
import { listT, makeFinding, makeResult, notEnoughData, numT } from '../util/result';
import { noPva, sheetFilter, wsFilter } from './common';
import {
  isFixedPriceCode,
  PVA_SLOTS,
  type PvaMetrics,
  type ScodeRow,
  type Workstream,
} from './model';
import { pvaModels, pvaReviews } from './review';
import { auditCharts } from './charts';

function structured(ctx: CheckContext): DatasetBundle[] {
  return pvaBundles(ctx).filter((b) => (b.structure.pva?.blocks.length ?? 0) > 0);
}

function noStructure(def: CheckDefinition, ctx: CheckContext): CheckResult {
  return notEnoughData(
    def,
    ctx.thresholds,
    'the upload carries no Planned vs Actual sheet layout (block headers and totals)',
  );
}

function rangeText(cells: readonly string[]): string {
  if (cells.length === 0) return '';
  return cells.length === 1 ? cells[0]! : `${cells[0]}:${cells[cells.length - 1]}`;
}

/** Header problems of one block. */
export function headerIssues(block: PvaBlock): {
  mismatched: PvaBlock['header'];
  duplicates: number[];
  skipped: number[];
} {
  const mismatched = block.header.filter(
    (h) => h.reportIndex !== null && h.reportIndex !== h.position,
  );
  const seen = new Map<number, number>();
  for (const h of block.header)
    if (h.reportIndex !== null) seen.set(h.reportIndex, (seen.get(h.reportIndex) ?? 0) + 1);
  const duplicates = [...seen.entries()].filter(([, n]) => n > 1).map(([k]) => k);
  const skipped: number[] = [];
  const nums = block.header.map((h) => h.reportIndex).filter((n): n is number => n !== null);
  for (let i = 1; i < nums.length; i++)
    for (let k = nums[i - 1]! + 1; k < nums[i]!; k++) skipped.push(k);
  return { mismatched, duplicates, skipped };
}

/** PVA-14 Week header label ≠ position. */
export const PVA14 = defineCheck(
  {
    id: 'PVA-14',
    name: 'Week header label ≠ position',
    datasets: ['pva-workbook'],
    description:
      'Week header labels that disagree with their column position, are duplicated or skip numbers.',
    logic:
      'Per block, header label `Week N` ≠ its column position, duplicated labels, skipped labels. The label is the ' +
      'report week (verified 13,797 / 0 against the PSR); values are mapped by label.',
    thresholds: [],
    severityRules: [
      sev('high', 'sub-block whose mismatched positions hold data'),
      sev('review', 'ALL TABLES header, or mismatch without data'),
    ],
    entity: 'block',
    showMeChartPresetId: 'quality.register',
    structural: true,
  },
  (ctx, def) => {
    const t = ctx.thresholds;
    const bundles = pvaBundles(ctx);
    if (bundles.length === 0) return noPva(def, ctx);
    const findings: Finding[] = [];
    for (const b of bundles) {
      const rows = teamSheetRows(b);
      const blocks = b.structure.pva?.blocks ?? [];
      if (blocks.length === 0) {
        // Fallback: the facts carry the mismatch flag.
        const by = new Map<string, typeof rows>();
        for (const r of rows.filter((x) => x.isLabelPositionMismatch)) {
          const k = `${r.teamSheet ?? ''}|${r.team}`;
          by.set(k, [...(by.get(k) ?? []), r]);
        }
        for (const [k, list] of by) {
          const [sheet, code] = k.split('|') as [string, string];
          const pos = [...new Set(list.map((r) => r.position))].sort((x, y) => x - y);
          findings.push(
            makeFinding(def, t, {
              key: `${sheet}:${code}`,
              label: `${sheet} block ${code}`,
              datasetId: b.meta.id,
              severity: 'high',
              message: `Sheet ${sheet} block ${code}: positions ${pos.join(', ')} carry labels that differ from their position; values were mapped by label.`,
              values: { positions: pos.join(',') },
              sourceRefs: list.map((r) => r.sourceRef),
              filter: wsFilter({ sheet, code }),
            }),
          );
        }
        continue;
      }
      for (const blk of blocks) {
        const { mismatched, duplicates, skipped } = headerIssues(blk);
        if (mismatched.length === 0 && duplicates.length === 0 && skipped.length === 0) continue;
        const mm = new Set(mismatched.map((h) => h.position));
        const hasData = rows.some(
          (r) =>
            (r.teamSheet ?? '') === blk.sheet &&
            r.team === blk.workstream &&
            mm.has(r.position) &&
            (!r.isBlankPlanned || !r.isBlankActual),
        );
        const severity = !blk.isAllTables && hasData ? 'high' : 'review';
        const cells = rangeText(mismatched.map((h) => h.cell));
        const first = mismatched[0];
        const last = mismatched[mismatched.length - 1];
        const parts: string[] = [];
        if (first && last)
          parts.push(
            `positions ${first.position}..${last.position} are labelled Week ${first.reportIndex}..${last.reportIndex}` +
              (cells ? ` (${cells})` : ''),
          );
        if (duplicates.length) parts.push(`duplicated labels Week ${duplicates.join(', ')}`);
        if (skipped.length) parts.push(`labels skip Week ${skipped.join(', ')}`);
        findings.push(
          makeFinding(def, t, {
            key: `${blk.sheet}:${blk.isAllTables ? 'ALL' : blk.workstream}`,
            label: `${blk.sheet} ${blk.title}`,
            datasetId: b.meta.id,
            severity,
            message:
              `Sheet ${blk.sheet} block "${blk.title}": ${parts.join('; ')}. ` +
              (blk.isAllTables
                ? 'ALL TABLES labels are not used (totals are recomputed from the blocks).'
                : 'Values were mapped by label (the report week), not by position.'),
            values: {
              mismatchedPositions: mismatched.length,
              duplicates: duplicates.join(','),
              skipped: skipped.join(','),
              cells,
            },
            sourceRefs: cells
              ? [{ fileName: b.meta.fileName, sheet: blk.sheet, range: cells }]
              : [blk.sourceRef],
            filter: blk.isAllTables
              ? sheetFilter(blk.sheet)
              : wsFilter({ sheet: blk.sheet, code: blk.workstream }),
          }),
        );
      }
    }
    return makeResult(def, t, findings, { datasetIds: ids(bundles) });
  },
);

/** Totals by column position of S-code rows (Excel semantics: `null` = #N/A when no numeric value). */
export function columnTotals(rows: readonly ScodeRow[]): {
  planned: (number | null)[];
  actual: (number | null)[];
} {
  const planned: (number | null)[] = [];
  const actual: (number | null)[] = [];
  for (let i = 0; i < PVA_SLOTS; i++) {
    let p: number | null = null;
    let a: number | null = null;
    for (const r of rows) {
      const c = r.cells[i];
      if (c?.planned !== null && c?.planned !== undefined) p = (p ?? 0) + c.planned;
      if (c?.actual !== null && c?.actual !== undefined) a = (a ?? 0) + c.actual;
    }
    planned.push(p);
    actual.push(a);
  }
  return { planned, actual };
}

function cumulative(values: readonly (number | null)[]): (number | null)[] {
  let s = 0;
  return values.map((v) => {
    if (v === null) return null;
    s += v;
    return s;
  });
}

/** Reported row values re-keyed by column position through the block header. */
export function byPosition(block: PvaBlock, row: ReportedRow): Map<number, number | null> {
  const pos = new Map<number, number>();
  for (const h of block.header) if (h.reportIndex !== null) pos.set(h.reportIndex, h.position);
  const out = new Map<number, number | null>();
  for (const [k, v] of Object.entries(row.valuesByReport)) {
    const p = pos.get(Number(k));
    if (p !== undefined) out.set(p, v);
  }
  return out;
}

function workstreamsOf(ctx: CheckContext, datasetId: string): Workstream[] {
  const m = pvaModels(ctx, 'workbook').find((x) => x.datasetId === datasetId);
  return m ? [...m.workstreams, ...m.fixedPrice] : [];
}

/** PVA-15 Totals reconciliation. */
export const PVA15 = defineCheck(
  {
    id: 'PVA-15',
    name: 'Totals reconciliation',
    datasets: ['pva-workbook'],
    description:
      'Block totals, ALL TABLES totals and cumulative rows recomputed from the S-code rows.',
    logic:
      'Recompute block totals, ALL TABLES totals and cumulative rows from the S-code rows by column with Excel ' +
      'semantics (#N/A when no S-code value in the column); compare with the reported rows; |difference| > ' +
      '{tolerance} h or #N/A on one side only is a difference.',
    thresholds: [SHARED.tolerance(0.5)],
    severityRules: [sev('high', 'any difference')],
    entity: 'block',
    showMeChartPresetId: 'quality.register',
    structural: true,
  },
  (ctx, def) => {
    const t = ctx.thresholds;
    const bundles = structured(ctx);
    if (bundles.length === 0)
      return pvaBundles(ctx).length === 0 ? noPva(def, ctx) : noStructure(def, ctx);
    const tol = numT(t, 'tolerance', 0.5);
    const findings: Finding[] = [];
    let compared = 0;
    for (const b of bundles) {
      const wss = workstreamsOf(ctx, b.meta.id);
      for (const blk of b.structure.pva!.blocks) {
        const rows = blk.isAllTables
          ? wss.filter((w) => w.sheet === blk.sheet).flatMap((w) => w.rows)
          : (wss.find((w) => w.sheet === blk.sheet && w.code === blk.workstream)?.rows ?? []);
        const tot = columnTotals(rows);
        const computed: Record<ReportedRow['measure'], (number | null)[]> = {
          planned: tot.planned,
          actual: tot.actual,
          cumulativePlanned: cumulative(tot.planned),
          cumulativeActual: cumulative(tot.actual),
        };
        const diffs: string[] = [];
        let maxDiff = 0;
        for (const rr of blk.reportedRows) {
          for (const [p, v] of byPosition(blk, rr)) {
            if (p < 1 || p > PVA_SLOTS) continue;
            compared++;
            const c = computed[rr.measure][p - 1] ?? null;
            const bad = v === null || c === null ? v !== c : Math.abs(v - c) > tol;
            if (!bad) continue;
            if (v !== null && c !== null) maxDiff = Math.max(maxDiff, Math.abs(v - c));
            diffs.push(
              `${rr.label} position ${p}: reported ${v === null ? '#N/A' : fmtHours(v)}, recomputed ${c === null ? '#N/A' : fmtHours(c)}`,
            );
          }
        }
        if (diffs.length === 0) continue;
        findings.push(
          makeFinding(def, t, {
            key: `${blk.sheet}:${blk.isAllTables ? 'ALL' : blk.workstream}`,
            label: `${blk.sheet} ${blk.title}`,
            datasetId: b.meta.id,
            severity: 'high',
            message: `Sheet ${blk.sheet} block "${blk.title}": ${diffs.length} total cell(s) differ from the recomputation (tolerance ${tol} h) – ${diffs.slice(0, 5).join('; ')}${diffs.length > 5 ? '; …' : ''}.`,
            values: { differences: diffs.length, maxDifference: maxDiff },
            hours: maxDiff,
            sourceRefs: blk.reportedRows.map((r) => r.sourceRef),
            filter: blk.isAllTables
              ? sheetFilter(blk.sheet)
              : wsFilter({ sheet: blk.sheet, code: blk.workstream }),
          }),
        );
      }
    }
    return makeResult(def, t, findings, {
      datasetIds: ids(bundles),
      counts: { cellsCompared: compared },
    });
  },
);

/** PVA-24 Sub-team vs team totals. */
export const PVA24 = defineCheck(
  {
    id: 'PVA-24',
    name: 'Sub-team vs team totals',
    datasets: ['pva-workbook'],
    description: "Σ of the sub-team blocks' reported totals equals the sheet's ALL TABLES rows.",
    logic:
      'Per sheet and column: Σ of the sub-blocks’ reported Total Planned / Total Actual (#N/A blocks ignored; #N/A ' +
      'when every block is #N/A) vs the ALL TABLES Total Planned / Total Actual; |difference| > {tolerance} h.',
    thresholds: [SHARED.tolerance(0.5)],
    severityRules: [sev('high', 'any difference')],
    entity: 'sheet',
    showMeChartPresetId: 'quality.register',
    structural: true,
  },
  (ctx, def) => {
    const t = ctx.thresholds;
    const bundles = structured(ctx);
    if (bundles.length === 0)
      return pvaBundles(ctx).length === 0 ? noPva(def, ctx) : noStructure(def, ctx);
    const tol = numT(t, 'tolerance', 0.5);
    const findings: Finding[] = [];
    for (const b of bundles) {
      const blocks = b.structure.pva!.blocks;
      for (const all of blocks.filter((x) => x.isAllTables)) {
        const subs = blocks.filter((x) => !x.isAllTables && x.sheet === all.sheet);
        const diffs: string[] = [];
        for (const measure of ['planned', 'actual'] as const) {
          const reported = all.reportedRows.find((r) => r.measure === measure);
          if (!reported) continue;
          const sumByPos = new Map<number, number | null>();
          for (const s of subs) {
            const row = s.reportedRows.find((r) => r.measure === measure);
            if (!row) continue;
            for (const [p, v] of byPosition(s, row)) {
              const prev = sumByPos.get(p) ?? null;
              sumByPos.set(p, v === null ? prev : (prev ?? 0) + v);
            }
          }
          for (const [p, v] of byPosition(all, reported)) {
            const s = sumByPos.get(p) ?? null;
            const bad = v === null || s === null ? v !== s : Math.abs(v - s) > tol;
            if (bad)
              diffs.push(
                `${reported.label} position ${p}: ALL TABLES ${v === null ? '#N/A' : fmtHours(v)} vs Σ blocks ${s === null ? '#N/A' : fmtHours(s)}`,
              );
          }
        }
        if (diffs.length === 0) continue;
        findings.push(
          makeFinding(def, t, {
            key: `sheet:${all.sheet}`,
            label: `Sheet ${all.sheet}`,
            datasetId: b.meta.id,
            severity: 'high',
            message: `Sheet ${all.sheet}: ${diffs.length} ALL TABLES cell(s) differ from the sum of the sub-blocks (tolerance ${tol} h) – ${diffs.slice(0, 5).join('; ')}.`,
            values: { differences: diffs.length },
            sourceRefs: all.reportedRows.map((r) => r.sourceRef),
            filter: sheetFilter(all.sheet),
          }),
        );
      }
    }
    return makeResult(def, t, findings, { datasetIds: ids(bundles) });
  },
);

/** Supervisor code `6x0` (610 … 690). */
function isSupervisorCode(code: string): boolean {
  return /^6[1-9]0$/.test(code);
}

/** PVA-17 Excluded from productivity comparisons. */
export const PVA17 = defineCheck(
  {
    id: 'PVA-17',
    name: 'Excluded from productivity comparisons',
    datasets: ['pva-workbook', 'psr-raw'],
    description:
      'Indirect, supervisor, fixed-price and not-comparable codes left out of productivity comparisons.',
    logic:
      'Lists codes excluded from productivity comparisons: fixed-price 7xx contracts (rows without Actual are ' +
      'expected), supervisors 6x0, Indirect codes (team master) and the not-comparable list {notComparableTeams}.',
    thresholds: [SHARED.notComparableTeams()],
    severityRules: [sev('info', 'each excluded code / fixed-price sheet')],
    entity: 'team',
    showMeChartPresetId: 'quality.register',
  },
  (ctx, def) => {
    const t = ctx.thresholds;
    const bundles = [...new Set([...pvaBundles(ctx), ...psrBundles(ctx)])];
    if (bundles.length === 0)
      return notEnoughData(def, t, 'no Planned vs Actual or PSR rows in the current scope');
    const notComparable = listT(t, 'notComparableTeams', ['693', '697']);
    const findings: Finding[] = [];
    const classOf = new Map<string, { cls: string | null; comparable: boolean | null }>();
    for (const b of ctx.bundles)
      for (const d of b.tables.dim_team ?? [])
        if (!classOf.has(d.code))
          classOf.set(d.code, { cls: d.class, comparable: d.comparableForProductivity });
    for (const b of bundles) {
      // Fixed-price sheets: blocks, blank Actual cells and #N/A Actual totals – expected.
      const rows = teamSheetRows(b).filter((r) => isFixedPriceCode(r.team));
      const sheets = [...new Set(rows.map((r) => r.teamSheet ?? ''))];
      for (const sheet of sheets) {
        const sr = rows.filter((r) => (r.teamSheet ?? '') === sheet);
        const blocks = new Set(sr.map((r) => r.team)).size;
        const blankActual = sr.filter((r) => r.isBlankActual).length;
        let naActual = 0;
        for (const blk of b.structure.pva?.blocks ?? [])
          if (blk.sheet === sheet)
            for (const rr of blk.reportedRows)
              if (rr.measure === 'actual')
                naActual += Object.values(rr.kindsByReport).filter((k) => k === 'na').length;
        findings.push(
          makeFinding(def, t, {
            key: `sheet:${sheet}`,
            kind: 'sheet',
            label: `Sheet ${sheet}`,
            datasetId: b.meta.id,
            severity: 'info',
            message:
              `Sheet ${sheet}: ${blocks} fixed-price contract block(s) with ${fmtHours(blankActual)} blank Actual cells` +
              `${naActual ? ` and ${fmtHours(naActual)} #N/A Actual totals` : ''} – expected (no Actuals are reported for fixed-price work); excluded from productivity comparisons.`,
            values: { blocks, blankActualCells: blankActual, naActualTotals: naActual },
            filter: sheetFilter(sheet),
          }),
        );
      }
      const codes = new Set<string>();
      for (const r of b.tables.fact_weekly ?? []) codes.add(r.team);
      for (const r of psrRows(b)) if (r.level === 'Code' && r.code) codes.add(r.code);
      for (const code of [...codes].sort()) {
        if (!/^6\d\d$/.test(code)) continue;
        const info = classOf.get(code);
        let reason: string | null = null;
        if (notComparable.includes(code))
          reason = `in the not-comparable list (${notComparable.join(', ')})`;
        else if (isSupervisorCode(code)) reason = 'a supervisor code (6x0)';
        else if (info?.cls === 'Indirect') reason = 'an Indirect code';
        else if (info && info.comparable === false)
          reason = 'marked not comparable in the team master';
        if (!reason) continue;
        if (findings.some((f) => f.entity.key === code)) continue;
        findings.push(
          makeFinding(def, t, {
            key: code,
            label: code,
            datasetId: b.meta.id,
            severity: 'info',
            message: `${code} is excluded from productivity comparisons: it is ${reason}.`,
            values: { reason },
            filter: [
              {
                id: `team=${code}`,
                kind: 'values',
                field: 'team',
                mode: 'include',
                values: [code],
              },
            ],
          }),
        );
      }
    }
    return makeResult(def, t, findings, { datasetIds: ids(bundles) });
  },
);

function sheetReports(b: DatasetBundle): Map<string, Set<number>> {
  const out = new Map<string, Set<number>>();
  const blocks = b.structure.pva?.blocks ?? [];
  if (blocks.length > 0) {
    for (const blk of blocks) {
      if (blk.isAllTables) continue;
      const s = out.get(blk.sheet) ?? new Set<number>();
      for (const h of blk.header) if (h.reportIndex !== null) s.add(h.reportIndex);
      out.set(blk.sheet, s);
    }
    return out;
  }
  for (const r of teamSheetRows(b)) {
    const sheet = r.teamSheet ?? '';
    const s = out.get(sheet) ?? new Set<number>();
    s.add(r.reportIndex);
    out.set(sheet, s);
  }
  return out;
}

/** PVA-27 Report weeks missing from a team sheet. */
export const PVA27 = defineCheck(
  {
    id: 'PVA-27',
    name: 'Report weeks missing from a team sheet',
    datasets: ['pva-workbook', 'psr-raw'],
    description:
      "PSR report weeks for a sheet's codes that are absent from the sheet's block headers.",
    logic:
      "Report weeks present in the PSR Code rows for a sheet's codes but absent from the sheet's sub-block header " +
      'labels (610/620: reports 42 and 43 were overwritten by 44–45).',
    thresholds: [],
    severityRules: [sev('high', 'any missing report week')],
    entity: 'sheet',
    showMeChartPresetId: 'pva.coverage.heatmap',
    structural: true,
  },
  (ctx, def) => {
    const t = ctx.thresholds;
    const bundles = pvaBundles(ctx);
    if (bundles.length === 0) return noPva(def, ctx);
    const psr = psrBundles(ctx);
    if (psr.length === 0)
      return notEnoughData(def, t, 'no PSR rows to compare the team sheets with', ids(bundles));
    const findings: Finding[] = [];
    for (const b of bundles) {
      const p = psrRows(b).length > 0 ? psrRows(b) : psr.flatMap((x) => psrRows(x));
      const reports = sheetReports(b);
      const codesBySheet = new Map<string, Set<string>>();
      for (const r of teamSheetRows(b)) {
        const s = codesBySheet.get(r.teamSheet ?? '') ?? new Set<string>();
        s.add(r.team);
        codesBySheet.set(r.teamSheet ?? '', s);
      }
      for (const [sheet, codes] of codesBySheet) {
        const have = reports.get(sheet) ?? new Set<number>();
        const psrReports = new Set(
          p
            .filter((r) => r.level === 'Code' && r.code !== null && codes.has(r.code))
            .map((r) => r.reportIndex),
        );
        const missing = [...psrReports].filter((r) => !have.has(r)).sort((x, y) => x - y);
        if (missing.length === 0) continue;
        findings.push(
          makeFinding(def, t, {
            key: `sheet:${sheet}`,
            label: `Sheet ${sheet}`,
            datasetId: b.meta.id,
            severity: 'high',
            message: `Sheet ${sheet}: report week(s) ${missing.join(', ')} are in the PSR for its codes but missing from the sheet's week headers.`,
            values: { missing: missing.join(','), count: missing.length },
            filter: sheetFilter(sheet),
          }),
        );
      }
    }
    return makeResult(def, t, findings, { datasetIds: ids(bundles) });
  },
);

/** PVA-28 ALL TABLES labels disagree with sub-block labels. */
export const PVA28 = defineCheck(
  {
    id: 'PVA-28',
    name: 'ALL TABLES labels disagree with sub-block labels',
    datasets: ['pva-workbook'],
    description:
      "The ALL TABLES header label set differs from the sub-blocks' label set on the same sheet.",
    logic:
      "Compares the set of `Week N` labels of the ALL TABLES header with the union of the sub-blocks' labels.",
    thresholds: [],
    severityRules: [sev('review', 'label sets differ')],
    entity: 'sheet',
    showMeChartPresetId: 'quality.register',
    structural: true,
  },
  (ctx, def) => {
    const t = ctx.thresholds;
    const bundles = structured(ctx);
    if (bundles.length === 0)
      return pvaBundles(ctx).length === 0 ? noPva(def, ctx) : noStructure(def, ctx);
    const findings: Finding[] = [];
    for (const b of bundles) {
      const blocks = b.structure.pva!.blocks;
      for (const all of blocks.filter((x) => x.isAllTables)) {
        const allSet = new Set(
          all.header.map((h) => h.reportIndex).filter((x): x is number => x !== null),
        );
        const subSet = new Set(
          blocks
            .filter((x) => !x.isAllTables && x.sheet === all.sheet)
            .flatMap((x) => x.header.map((h) => h.reportIndex))
            .filter((x): x is number => x !== null),
        );
        const onlyAll = [...allSet].filter((x) => !subSet.has(x)).sort((a, c) => a - c);
        const onlySub = [...subSet].filter((x) => !allSet.has(x)).sort((a, c) => a - c);
        if (onlyAll.length === 0 && onlySub.length === 0) continue;
        findings.push(
          makeFinding(def, t, {
            key: `sheet:${all.sheet}`,
            label: `Sheet ${all.sheet}`,
            datasetId: b.meta.id,
            severity: 'review',
            message:
              `Sheet ${all.sheet}: ALL TABLES labels ${onlyAll.length ? `Week ${onlyAll.join(', ')}` : 'none'} are not ` +
              `used by the sub-blocks, which label ${onlySub.length ? `Week ${onlySub.join(', ')}` : 'nothing else'} instead – the ` +
              'workbook charts label the same points differently.',
            values: { onlyAllTables: onlyAll.join(','), onlySubBlocks: onlySub.join(',') },
            sourceRefs: [all.sourceRef],
            filter: sheetFilter(all.sheet),
          }),
        );
      }
    }
    return makeResult(def, t, findings, { datasetIds: ids(bundles) });
  },
);

/** Parse-report warnings of the given codes, as info findings. */
function warningCheck(
  def: CheckDefinition,
  ctx: CheckContext,
  codes: (code: string) => boolean,
  requireEvidence: boolean,
): CheckResult {
  const t = ctx.thresholds;
  const bundles = pvaBundles(ctx);
  if (bundles.length === 0) return noPva(def, ctx);
  const findings: Finding[] = [];
  let evidence = false;
  for (const b of bundles) {
    for (const w of b.report.warnings) {
      if (!codes(w.code)) continue;
      evidence = true;
      findings.push(
        makeFinding(def, t, {
          key: `${w.code}:${(w.sourceRefs ?? []).map((r) => `${r.sheet}!${r.range ?? r.cell ?? ''}`).join(',') || w.message}`,
          kind: 'cell',
          label: w.code,
          datasetId: b.meta.id,
          severity: 'info',
          message:
            `${w.message}${w.count !== undefined ? ` (${fmtHours(w.count)} cell(s))` : ''}.`.replace(
              /\.\.$/,
              '.',
            ),
          values: { code: w.code, count: w.count ?? w.sourceRefs?.length ?? 1 },
          sourceRefs: w.sourceRefs ?? [],
          filter: [],
        }),
      );
    }
    if (b.report.items.some((i) => i.reasonCode !== undefined && codes(i.reasonCode)))
      evidence = true;
  }
  if (requireEvidence && !evidence)
    return notEnoughData(def, t, 'the parser reported no inventory for this audit', ids(bundles));
  return makeResult(def, t, findings, { datasetIds: ids(bundles) });
}

/** PVA-30 Hard-coded totals. */
export const PVA30 = defineCheck(
  {
    id: 'PVA-30',
    name: 'Hard-coded totals',
    datasets: ['pva-workbook'],
    description: 'Total cells holding a value where the block pattern expects a formula.',
    logic:
      'Reads the parser warnings `hardcoded-total` (values where a total formula is expected); they reconcile (PVA-15).',
    thresholds: [],
    severityRules: [sev('info', 'each hard-coded range')],
    entity: 'cell',
    showMeChartPresetId: 'quality.register',
    structural: true,
  },
  (ctx, def) => warningCheck(def, ctx, (c) => c === 'hardcoded-total', false),
);

/** PVA-31 Uncached or stale formula values. */
export const PVA31 = defineCheck(
  {
    id: 'PVA-31',
    name: 'Uncached or stale formula values',
    datasets: ['pva-workbook'],
    description:
      'Formula cells without a cached value, and cached values that disagree with recomputation.',
    logic:
      'Reads the parser warnings `uncached-formula` and `stale-cache`; the app always recomputes, which explains ' +
      'differences with what Excel shows before recalculation.',
    thresholds: [],
    severityRules: [sev('info', 'each warning')],
    entity: 'cell',
    showMeChartPresetId: 'quality.register',
    structural: true,
  },
  (ctx, def) =>
    warningCheck(def, ctx, (c) => c === 'uncached-formula' || c === 'stale-cache', false),
);

/** PVA-32 Dashboard KPI errors and stale labels. */
export const PVA32 = defineCheck(
  {
    id: 'PVA-32',
    name: 'Dashboard KPI errors and stale labels',
    datasets: ['pva-workbook'],
    description:
      'Error values in team-sheet dashboard KPIs and stale "Latest week with data" labels.',
    logic:
      'Dashboard KPI cells (`BH9`/`BJ9`) whose cached value is an error, plus parser warnings `stale-label` ("Latest ' +
      'week with data" ≠ the last report week present).',
    thresholds: [],
    severityRules: [sev('info', 'each KPI error or stale label')],
    entity: 'cell',
    showMeChartPresetId: 'quality.register',
    structural: true,
  },
  (ctx, def) => {
    const t = ctx.thresholds;
    const bundles = pvaBundles(ctx);
    if (bundles.length === 0) return noPva(def, ctx);
    const base = warningCheck(def, ctx, (c) => c === 'stale-label', false);
    const findings = [...base.findings];
    for (const b of bundles)
      for (const k of b.structure.pva?.kpiCells ?? []) {
        if (k.kind !== 'value-error' && k.kind !== 'na' && k.kind !== 'text') continue;
        findings.push(
          makeFinding(def, t, {
            key: `${k.sheet}!${k.cell}`,
            label: `${k.sheet}!${k.cell}`,
            datasetId: b.meta.id,
            severity: 'info',
            message:
              `${k.sheet}!${k.cell}: the "Weeks actual > planned" KPI shows an error (${k.kind})` +
              `${k.formula ? ` – formula ${k.formula}` : ''}; PVA-13 rebuilds it.`,
            values: { kind: k.kind, formula: k.formula ?? null },
            sourceRefs: [{ fileName: b.meta.fileName, sheet: k.sheet, cell: k.cell }],
            filter: sheetFilter(k.sheet),
          }),
        );
      }
    return makeResult(def, t, findings, { datasetIds: ids(bundles) });
  },
);

/** PVA-33 Chart reference audit. */
export const PVA33 = defineCheck(
  {
    id: 'PVA-33',
    name: 'Chart reference audit',
    datasets: ['pva-workbook'],
    description:
      'Workbook charts whose series references, titles, bands, series names or category labels are inconsistent.',
    logic:
      'Audits the chart inventory the reader takes from the workbook (xl/charts via the drawing anchors, no cached ' +
      'values): series plotting a team-sheet row outside its block or not a total row, categories not taken from ' +
      "the block's header row, titles naming another code than the plotted block, team-sheet charts plotting another " +
      "team's sheet, dashboard charts in another team's band, series without names, and category labels from header " +
      'rows whose labels are not the report weeks (610/620).',
    thresholds: [],
    severityRules: [sev('info', 'each chart issue')],
    entity: 'chart',
    showMeChartPresetId: 'quality.register',
    structural: true,
  },
  (ctx, def) => {
    const t = ctx.thresholds;
    const bundles = pvaBundles(ctx);
    if (bundles.length === 0) return noPva(def, ctx);
    const findings: Finding[] = [];
    const counts: Record<string, number> = { charts: 0 };
    let inventoried = false;
    for (const b of bundles) {
      const issues = auditCharts(b.structure.pva);
      if (!issues) continue;
      inventoried = true;
      counts.charts! += b.structure.pva?.charts?.length ?? 0;
      for (const x of issues) {
        counts[x.kind] = (counts[x.kind] ?? 0) + 1;
        const where = `${x.chart.sheet}!${x.chart.anchor || '(absolute)'}`;
        findings.push(
          makeFinding(def, t, {
            key: `${x.kind}:${x.chart.part}`,
            kind: 'chart',
            label: `${x.chart.part} (${where})`,
            datasetId: b.meta.id,
            severity: 'info',
            message: `${x.chart.part} on ${where}${x.chart.title ? ` “${x.chart.title.length > 70 ? `${x.chart.title.slice(0, 69)}…` : x.chart.title}”` : ''}: ${x.message}.`,
            values: { issue: x.kind, chart: x.chart.part, sheet: x.chart.sheet, anchor: x.chart.anchor, ...(x.chart.band ? { band: x.chart.band } : {}) },
            sourceRefs: x.chart.anchor ? [{ fileName: b.meta.fileName, sheet: x.chart.sheet, ...(x.chart.anchor.includes(':') ? { range: x.chart.anchor } : { cell: x.chart.anchor }) }] : [],
            filter: x.teamSheet ? sheetFilter(x.teamSheet) : [],
          }),
        );
      }
    }
    if (!inventoried) return notEnoughData(def, t, 'the reader did not inventory the workbook charts', ids(bundles));
    return makeResult(def, t, findings, { datasetIds: ids(bundles), counts });
  },
);

/** Code of a Review workstream label (`612 - General Services` → `612`). */
function reviewCode(label: string): string {
  const m = /^\s*(\d{3,4})\b/.exec(label);
  return m ? m[1]! : label.trim();
}

/** Normalised header / headline key (`PLANNED HOURS` → `plannedhours`). */
function norm(k: string): string {
  return k.toLowerCase().replace(/[^a-z0-9%]/g, '');
}

/** Review column (normalised) → live metric, for the workstream and sheet tables. */
const REVIEW_COLUMNS: Record<string, keyof PvaMetrics | 'activeTeams'> = {
  plannedhrs: 'planned',
  workedhrs: 'worked',
  '0plannedworked%': 'zeroPlannedShare',
  'w1436planned%': 'spikeShare',
  negativepairs: 'negativePairs',
  activepairs: 'activePairs',
  activeteams: 'activeTeams',
};

/** Headline key (normalised) → live overall metric. */
const HEADLINE_KEYS: Record<string, keyof PvaMetrics> = {
  planned: 'planned',
  plannedhours: 'planned',
  worked: 'worked',
  workedhours: 'worked',
  ratio: 'ratio',
  plannedworked: 'ratio',
  negativepairs: 'negativePairs',
  activepairs: 'activePairs',
};

function differs(a: number, b: number): boolean {
  return Math.abs(a - b) > 1e-9 * Math.max(1, Math.abs(a), Math.abs(b));
}

/** PVA-38 Review sheet vintage. */
export const PVA38 = defineCheck(
  {
    id: 'PVA-38',
    name: 'Review sheet vintage',
    datasets: ['pva-workbook'],
    description: "Compares the workbook's own `610-690 Review` values with the live recomputation.",
    logic:
      'Compares the Review’s ratings, its workstream and sheet tables (planned, worked, 0-Planned %, W14+36 %, ' +
      'negative / active pairs, active teams) and headline values with the live recomputation and reports every ' +
      'differing value – the Review’s hard-coded columns are a W1–43 snapshot while the sheets run further.',
    thresholds: [SHARED.slotMode()],
    severityRules: [sev('info', 'each differing value')],
    entity: 'workstream',
    showMeChartPresetId: 'quality.register',
    structural: true,
  },
  (ctx, def) => {
    const t = ctx.thresholds;
    const bundles = pvaBundles(ctx).filter((b) => b.structure.pva?.reviewSheet);
    if (pvaBundles(ctx).length === 0) return noPva(def, ctx);
    if (bundles.length === 0)
      return notEnoughData(def, t, 'the workbook has no 610-690 Review sheet');
    const reviews = pvaReviews(ctx, t);
    const findings: Finding[] = [];
    const counts = { valuesCompared: 0, valuesDiffering: 0, ratingsDiffering: 0 };
    for (const b of bundles) {
      const r = reviews.find((x) => x.model.datasetId === b.meta.id);
      if (!r) continue;
      const rs = b.structure.pva!.reviewSheet!;
      const sheetName = '610-690 Review';
      const ref = (cell: string): SourceRef => ({
        fileName: b.meta.fileName,
        sheet: sheetName,
        cell,
      });
      const live = (sheet: string, code: string) =>
        r.workstreams.find((w) => w.ws.sheet === sheet && w.ws.code === code);
      for (const wr of rs.ratings) {
        const code = reviewCode(wr.workstream);
        const lw = live(String(wr.sheet), code);
        counts.valuesCompared++;
        if (lw && lw.outcome.rating === wr.rating) continue;
        counts.ratingsDiffering++;
        counts.valuesDiffering++;
        findings.push(
          makeFinding(def, t, {
            key: `${wr.sheet}:${code}:rating`,
            label: wr.workstream,
            datasetId: b.meta.id,
            severity: 'info',
            message: `Review ${wr.cell}: ${wr.workstream} is rated "${wr.rating}" in the workbook but "${lw?.outcome.rating ?? 'not found'}" live.`,
            values: { workbook: wr.rating, live: lw?.outcome.rating ?? null },
            sourceRefs: [ref(wr.cell)],
            filter: wsFilter({ sheet: String(wr.sheet), code }),
          }),
        );
      }
      const compareRow = (
        key: string,
        label: string,
        row: { row: number; values: Record<string, number | string | null> },
        m: PvaMetrics,
        activeTeams: number | null,
        filter: Finding['showMe']['filter'],
      ): void => {
        const diffs: string[] = [];
        const values: Record<string, number | null> = {};
        for (const [col, v] of Object.entries(row.values)) {
          const metric = REVIEW_COLUMNS[norm(col)];
          if (!metric || typeof v !== 'number') continue;
          const lv = metric === 'activeTeams' ? activeTeams : (m[metric] as number | null);
          if (lv === null) continue;
          counts.valuesCompared++;
          if (!differs(v, lv)) continue;
          counts.valuesDiffering++;
          values[`${metric}Workbook`] = v;
          values[`${metric}Live`] = lv;
          const pct = metric === 'zeroPlannedShare' || metric === 'spikeShare';
          diffs.push(
            `${col} ${pct ? fmtPct(v, 2) : fmtHours(v)} (workbook) vs ${pct ? fmtPct(lv, 2) : fmtHours(lv)} (live)`,
          );
        }
        if (diffs.length === 0) return;
        findings.push(
          makeFinding(def, t, {
            key,
            label,
            datasetId: b.meta.id,
            severity: 'info',
            message: `Review row ${row.row} (${label}): ${diffs.join('; ')} – the Review holds an earlier snapshot.`,
            values,
            sourceRefs: [{ fileName: b.meta.fileName, sheet: sheetName, row: row.row }],
            filter,
          }),
        );
      };
      for (const row of rs.tables?.workstreams ?? []) {
        const label = String(row.values['Team / workstream'] ?? row.values.Workstream ?? '');
        const sheet = String(row.values.Sheet ?? '');
        const lw = live(sheet, reviewCode(label));
        if (lw)
          compareRow(`${sheet}:${lw.ws.code}:table`, label, row, lw.metrics, null, wsFilter(lw.ws));
      }
      for (const row of rs.tables?.sheets ?? []) {
        const sheet = String(row.values.Sheet ?? '');
        const s = r.sheets.find((x) => x.key === sheet);
        if (s)
          compareRow(
            `sheet:${sheet}:table`,
            `Sheet ${sheet}`,
            row,
            s.metrics,
            s.activeTeams,
            sheetFilter(sheet),
          );
      }
      const o = r.overall.metrics;
      for (const [k, v] of Object.entries(rs.headline)) {
        const metric = HEADLINE_KEYS[norm(k)];
        if (!metric || typeof v !== 'number') continue;
        const lv = o[metric] as number | null;
        counts.valuesCompared++;
        if (lv !== null && !differs(v, lv)) continue;
        counts.valuesDiffering++;
        findings.push(
          makeFinding(def, t, {
            key: `headline:${k}`,
            kind: 'cell',
            label: k,
            datasetId: b.meta.id,
            severity: 'info',
            message: `Review headline "${k}" is ${v} in the workbook but ${lv ?? 'n/a'} live – the Review is a snapshot of an earlier vintage.`,
            values: { workbook: v, live: lv },
            filter: [],
          }),
        );
      }
    }
    return makeResult(def, t, findings, {
      datasetIds: ids(bundles),
      counts,
      summary:
        counts.valuesDiffering === 0
          ? 'The Review sheet agrees with the live recomputation.'
          : `${counts.valuesDiffering} of ${counts.valuesCompared} Review values differ from the live recomputation (${counts.ratingsDiffering} rating(s)); the Review's hard-coded columns are an earlier snapshot.`,
    });
  },
);
