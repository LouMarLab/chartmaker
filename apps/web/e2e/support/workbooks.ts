/**
 * Workbook helpers for the end-to-end and performance suites (Node side, test code only):
 *
 * - {@link modifyPvaWorkbook}: copies a Planned vs Actual workbook to a temp path with changed Planned values (so a
 *   template reloaded against it must redraw), used for the "reload against a modified upload" step of SPEC §13.5.
 * - {@link writeLargePvaWorkbook}: a SYNTHETIC Planned vs Actual workbook of a chosen size (≈ 200k weekly rows for
 *   the §5 filter budget). Values are deterministic (no `Math.random`).
 *
 * ExcelJS is resolved through the data-engine's test support re-export, like the fixture generator.
 */
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { ExcelJS } from '../../../../packages/data-engine/test/support/exceljs';

/** A fresh temp directory OUTSIDE the repository (modified copies of company data must never land in the repo). */
export function tempDir(prefix = 'chartmaker-e2e-'): string {
  return mkdtempSync(join(tmpdir(), prefix));
}

/** What {@link modifyPvaWorkbook} changed. */
export interface PvaModification {
  /** Output path. */
  path: string;
  /** Team sheets whose Planned rows were changed. */
  sheets: string[];
  /** Number of Planned cells changed. */
  changedCells: number;
  /** Every changed Planned value v became `v * factor + offset`. */
  factor: number;
  offset: number;
}

/** Team sheet names of the PvA workbook (610 … 700). */
const TEAM_SHEET = /^(6\d0|700)$/;

/**
 * Copies `src` to `<dir>/<name>` with every numeric Planned cell (column C = "Planned", weeks from column D) on every
 * team sheet scaled: `v → v * factor + offset`. Totals rows are left alone (the app recomputes from the blocks).
 */
export async function modifyPvaWorkbook(
  src: string,
  dir: string,
  name: string,
  opts: { factor?: number; offset?: number } = {},
): Promise<PvaModification> {
  const factor = opts.factor ?? 10;
  const offset = opts.offset ?? 100;
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.readFile(src);
  const sheets: string[] = [];
  let changedCells = 0;
  for (const ws of wb.worksheets) {
    if (!TEAM_SHEET.test(ws.name.trim())) continue;
    sheets.push(ws.name);
    ws.eachRow((row) => {
      if (row.getCell(3).value !== 'Planned') return;
      row.eachCell((cell, col) => {
        if (col > 3 && typeof cell.value === 'number') {
          cell.value = cell.value * factor + offset;
          changedCells++;
        }
      });
    });
  }
  if (!sheets.length) throw new Error(`No team sheets in ${src}`);
  const path = join(dir, name);
  await wb.xlsx.writeFile(path);
  return { path, sheets, changedCells, factor, offset };
}

/** Size of a synthetic workbook from {@link writeLargePvaWorkbook}. */
export interface LargePvaOptions {
  /** Team sheets (610, 620, … 700): at most 10. */
  sheets: number;
  /** Sub-team blocks per sheet (codes x11 … x19): at most 9. */
  blocksPerSheet: number;
  /** Hull S-codes per block (S100, S101, …). */
  hulls: number;
  /** Weeks (report 1 … n), at most 52. */
  weeks: number;
}

/** Default: 10 sheets × 8 blocks × 49 hulls × 52 weeks = 203,840 weekly rows. */
export const LARGE_PVA: LargePvaOptions = { sheets: 10, blocksPerSheet: 8, hulls: 49, weeks: 52 };

/** Number of `fact_weekly` rows the workbook yields (one per block × hull × week). */
export function largePvaRowCount(o: LargePvaOptions = LARGE_PVA): number {
  return o.sheets * o.blocksPerSheet * o.hulls * o.weeks;
}

/**
 * Writes a synthetic PvA workbook (team sheets only, the same block layout as the real workbook: B = S-code,
 * C = Planned/Actual, D… = "Week 1" …) with the ExcelJS streaming writer. Deterministic values.
 */
export async function writeLargePvaWorkbook(
  path: string,
  o: LargePvaOptions = LARGE_PVA,
): Promise<number> {
  const wb = new ExcelJS.stream.xlsx.WorkbookWriter({
    filename: path,
    useSharedStrings: true,
    useStyles: false,
  });
  for (let s = 0; s < o.sheets; s++) {
    const sheetCode = s === 9 ? 700 : 610 + s * 10;
    const ws = wb.addWorksheet(String(sheetCode));
    const header = (title: string, kind: string): unknown[] => [
      null,
      title,
      kind,
      ...Array.from({ length: o.weeks }, (_, w) => `Week ${w + 1}`),
    ];
    for (let b = 0; b < o.blocksPerSheet; b++) {
      const code = sheetCode + 1 + b;
      ws.addRow(header(`${code} - Synthetic team ${code}`, 'Weekly Direct')).commit();
      for (let h = 0; h < o.hulls; h++) {
        const hull = `S${100 + h}`;
        const p: unknown[] = [null, hull, 'Planned'];
        const a: unknown[] = [null, null, 'Actual'];
        for (let w = 1; w <= o.weeks; w++) {
          p.push(((code * 7 + h * 13 + w * 3) % 23) + 1);
          a.push(((code * 5 + h * 11 + w * 7 + 5) % 23) + 1);
        }
        ws.addRow(p).commit();
        ws.addRow(a).commit();
      }
      ws.addRow([]).commit();
    }
    ws.commit();
  }
  await wb.commit();
  return largePvaRowCount(o);
}

/** A text column to overwrite with sentinels: every data row of `sheet` gets `${prefix}-${row}`. */
export interface SentinelColumn {
  sheet: string;
  header: string;
  prefix: string;
}

/**
 * Copies `src` to `<dir>/<name>` with sentinel text in the given columns (header row 1) and, optionally, sentinel
 * numbers in Planned cells (week 3, column F) of team sheets. Returns every sentinel written, so a test can assert
 * that none of them ever leaves the browser.
 */
export async function injectSentinels(
  src: string,
  dir: string,
  name: string,
  columns: SentinelColumn[],
  plannedNumbers: number[] = [],
): Promise<{ path: string; strings: string[]; numbers: number[] }> {
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.readFile(src);
  const strings: string[] = [];
  for (const c of columns) {
    const ws = wb.getWorksheet(c.sheet);
    if (!ws) throw new Error(`Sheet ${c.sheet} not found in ${src}`);
    const col = (ws.getRow(1).values as unknown[]).findIndex((h) => h === c.header);
    if (col < 1) throw new Error(`Column ${c.header} not found on ${c.sheet}`);
    for (let r = 2; r <= ws.rowCount; r++) {
      const s = `${c.prefix}-${r}`;
      ws.getCell(r, col).value = s;
      strings.push(s);
    }
  }
  const numbers: number[] = [];
  let k = 0;
  for (const ws of wb.worksheets) {
    if (k >= plannedNumbers.length) break;
    if (!TEAM_SHEET.test(ws.name.trim())) continue;
    ws.eachRow((row) => {
      if (k >= plannedNumbers.length || row.getCell(3).value !== 'Planned') return;
      if (typeof row.getCell(6).value !== 'number') return;
      row.getCell(6).value = plannedNumbers[k]!;
      numbers.push(plannedNumbers[k]!);
      k++;
    });
  }
  const path = join(dir, name);
  await wb.xlsx.writeFile(path);
  return { path, strings, numbers };
}

/** Distinct non-empty text values of one column (header row 1) – native values to scan requests for. */
export async function columnTexts(src: string, sheet: string, header: string): Promise<string[]> {
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.readFile(src);
  const ws = wb.getWorksheet(sheet);
  if (!ws) throw new Error(`Sheet ${sheet} not found in ${src}`);
  const col = (ws.getRow(1).values as unknown[]).findIndex((h) => h === header);
  const out = new Set<string>();
  for (let r = 2; r <= ws.rowCount; r++) {
    const v = ws.getCell(r, col).value;
    if (typeof v === 'string' && v.trim()) out.add(v.trim());
  }
  return [...out];
}
