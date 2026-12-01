/**
 * PVA-33 chart reference audit (research A §5.2, §8): reads the workbook's chart inventory
 * (`structure.pva.charts`, from the data-engine reader) against the parsed team-sheet blocks and reports
 *
 * - `chart-ref` – a series plotting a team-sheet row outside every block, or a row that is not one of its block's
 *   total rows; a category reference that is not its block's header row;
 * - `chart-title` – a title naming another code than the block its series plot;
 * - `chart-sheet` – a chart on a team sheet plotting another team's data sheet;
 * - `chart-band` – a dashboard chart in the band of another team than the data it plots (TEMP Dashboard
 *   chart175/176: the 640 ALL TABLES charts in the 630 band);
 * - `chart-unnamed` – series without a name (Excel shows "Series1…": the K4 charts of 630–690);
 * - `chart-trapped` – category labels taken from a header row whose labels are not the report weeks (610/620).
 *
 * @packageDocumentation
 */
import type { PvaBlock, PvaWorkbookStructure, WorkbookChart } from '@chartmaker/contracts';

/** One audit issue of a chart. */
export interface ChartIssue {
  kind: 'chart-ref' | 'chart-title' | 'chart-sheet' | 'chart-band' | 'chart-unnamed' | 'chart-trapped';
  chart: WorkbookChart;
  message: string;
  /** Team sheet / team the issue is about (filter of "Show me"). */
  teamSheet?: string;
}

/** `'610'!$D$17:$BA$17` → sheet `610`, rows 17–17; null for literals or unparseable text. */
export function parseSeriesRef(ref: string | null): { sheet: string; top: number; bottom: number; range: string } | null {
  if (!ref || ref === '(literal)') return null;
  const m = /^(?:'((?:[^']|'')+)'|([^!]+))!\$?([A-Z]{1,3})\$?(\d+)(?::\$?([A-Z]{1,3})\$?(\d+))?$/.exec(ref.trim());
  if (!m) return null;
  const sheet = (m[1] ?? m[2] ?? '').replace(/''/g, "'");
  const top = Number(m[4]);
  const bottom = m[6] ? Number(m[6]) : top;
  return { sheet, top: Math.min(top, bottom), bottom: Math.max(top, bottom), range: `${m[3]}${m[4]}${m[5] ? `:${m[5]}${m[6]}` : ''}` };
}

function rowsOf(range: string | undefined, cell: string | undefined): [number, number] | null {
  const t = range ?? cell;
  if (!t) return null;
  const nums = [...t.matchAll(/(\d+)/g)].map((x) => Number(x[1]));
  if (!nums.length) return null;
  return [Math.min(...nums), Math.max(...nums)];
}

interface BlockIndex {
  block: PvaBlock;
  top: number;
  bottom: number;
  headerRow: number | null;
  totalRows: Set<number>;
  trapped: boolean;
  code: string;
}

function indexBlocks(blocks: readonly PvaBlock[]): Map<string, BlockIndex[]> {
  const by = new Map<string, BlockIndex[]>();
  for (const b of blocks) {
    const span = rowsOf(b.sourceRef.range, b.sourceRef.cell);
    if (!span) continue;
    const h = b.header[0]?.cell;
    const headerRow = h ? Number(/(\d+)$/.exec(h)?.[1] ?? NaN) : NaN;
    const totals = new Set<number>();
    for (const r of b.reportedRows) {
      const rr = rowsOf(r.sourceRef.range, r.sourceRef.cell);
      if (rr) for (let i = rr[0]; i <= rr[1]; i++) totals.add(i);
    }
    const entry: BlockIndex = {
      block: b,
      top: Math.min(span[0], Number.isFinite(headerRow) ? headerRow : span[0]),
      bottom: span[1],
      headerRow: Number.isFinite(headerRow) ? headerRow : null,
      totalRows: totals,
      trapped: b.header.some((x) => x.reportIndex !== null && x.reportIndex !== x.position),
      code: b.isAllTables ? b.sheet : (/^\s*(\d{3,4})\b/.exec(b.workstream)?.[1] ?? b.workstream),
    };
    by.set(b.sheet, [...(by.get(b.sheet) ?? []), entry]);
  }
  return by;
}

/** Leading three-digit code of a title or sheet name (`612 - General Services – …` → `612`). */
function leadingCode(s: string | null | undefined): string | null {
  return s ? (/^\s*=?\s*'?(\d{3})(?!\d)/.exec(s)?.[1] ?? null) : null;
}

/** Audits every inventoried chart. Returns `null` when the workbook carries no inventory. */
export function auditCharts(structure: PvaWorkbookStructure | undefined): ChartIssue[] | null {
  const charts = structure?.charts;
  if (!charts) return null;
  const blocks = indexBlocks(structure.blocks);
  const teamSheets = new Set(blocks.keys());
  const issues: ChartIssue[] = [];
  for (const c of charts) {
    const series = c.groups.flatMap((g) => g.series);
    const plotted = new Set<string>();
    const refBlocks = new Set<BlockIndex>();
    let trapped = false;
    const refProblems: string[] = [];
    for (const s of series) {
      const v = parseSeriesRef(s.val);
      if (v) plotted.add(v.sheet);
      const inBlocks = v ? blocks.get(v.sheet) : undefined;
      if (!v || !inBlocks) continue;
      const b = inBlocks.find((x) => v.top >= x.top && v.top <= x.bottom);
      if (!b) {
        refProblems.push(`series "${s.name ?? '(no name)'}" plots ${v.sheet}!${v.range}, outside every block`);
        continue;
      }
      refBlocks.add(b);
      if (b.totalRows.size && !b.totalRows.has(v.top)) refProblems.push(`series "${s.name ?? '(no name)'}" plots ${v.sheet}!${v.range}, not a total row of ${b.block.title}`);
      const cat = parseSeriesRef(s.cat);
      if (cat && cat.sheet === v.sheet) {
        if (b.headerRow !== null && cat.top !== b.headerRow) refProblems.push(`categories ${cat.sheet}!${cat.range} are not the header row ${b.headerRow} of ${b.block.title}`);
        else if (b.trapped) trapped = true;
      }
    }
    if (refProblems.length) issues.push({ kind: 'chart-ref', chart: c, message: refProblems.join('; '), ...(refBlocks.size ? { teamSheet: [...refBlocks][0]!.block.sheet } : {}) });
    // Title naming another code than the plotted block.
    const tCode = leadingCode(c.title);
    const bCodes = [...new Set([...refBlocks].map((b) => b.code))];
    if (tCode && bCodes.length === 1 && bCodes[0] !== tCode) {
      issues.push({ kind: 'chart-title', chart: c, message: `the title names ${tCode} but the series plot block ${[...refBlocks][0]!.block.title}`, teamSheet: [...refBlocks][0]!.block.sheet });
    }
    // Team-sheet charts plot their own sheet (or that team's data sheets).
    const own = /^\d{3}$/.test(c.sheet) && teamSheets.has(c.sheet) ? c.sheet : null;
    const foreign = own ? [...plotted].filter((sh) => leadingCode(sh) !== null && leadingCode(sh) !== own) : [];
    if (own && foreign.length) issues.push({ kind: 'chart-sheet', chart: c, message: `the chart on sheet ${own} plots ${foreign.join(', ')}`, teamSheet: own });
    // Dashboard bands.
    if (c.band && /^\d{3}$/.test(c.band)) {
      const teams = [...new Set([...plotted].map(leadingCode).filter((x): x is string => x !== null))];
      if (teams.length && !teams.includes(c.band)) issues.push({ kind: 'chart-band', chart: c, message: `the chart sits in the ${c.band} band but plots ${teams.join(', ')}`, teamSheet: teams[0]! });
    }
    const unnamed = series.filter((s) => s.name === null || s.name === '').length;
    if (unnamed) issues.push({ kind: 'chart-unnamed', chart: c, message: `${unnamed} of ${series.length} series have no name (Excel shows "Series n" in the legend)`, ...(own ? { teamSheet: own } : {}) });
    if (trapped) {
      const b = [...refBlocks].find((x) => x.trapped)!;
      issues.push({ kind: 'chart-trapped', chart: c, message: `category labels come from the header row ${b.headerRow} of ${b.block.title}, whose labels are not the report weeks of their columns`, teamSheet: b.block.sheet });
    }
  }
  return issues;
}
