/**
 * Synthetic "re-pulled" Queries export for the Reconcile datasets page (no company data): a copy of
 * `p6-queries.xlsx` (same data date) whose Query2 differs row by row, plus `p6-queries-changed.expected.json` with
 * the differences against the original (A = p6-queries.xlsx, B = p6-queries-changed.xlsx), computed here.
 *
 * - taskrsrc_id 101: Remaining Hrs + 25;
 * - the second assignment: Status → Completed, Budget Hrs + 10;
 * - the last assignment is removed (only in A);
 * - a new assignment (taskrsrc_id 999, a copy of the first with 30 h remaining) is added (only in B).
 * Query3 is unchanged.
 *
 * Run: pnpm --filter @chartmaker/data-engine exec tsx ../../fixtures/data-engine/gen/changed-queries.ts
 */
import { writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { ExcelJS } from '../../../packages/data-engine/test/support/exceljs';

const dir = join(dirname(fileURLToPath(import.meta.url)), '..');

async function main(): Promise<void> {
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.readFile(join(dir, 'p6-queries.xlsx'));
  const ws = wb.getWorksheet('Query2');
  if (!ws) throw new Error('Query2 missing');
  const header = (ws.getRow(1).values as unknown[]).map((v) => String(v ?? ''));
  const col = (name: string): number => {
    const i = header.indexOf(name);
    if (i < 1) throw new Error(`column ${name} missing`);
    return i;
  };
  const [cId, cStatus, cBudget, cRemaining, cTeam, cProject] = ['taskrsrc_id', 'Status', 'Budget Hrs', 'Remaining Hrs', 'Team', 'Project'].map(col) as [number, number, number, number, number, number];
  const last = ws.actualRowCount;
  const num = (r: number, c: number): number => Number(ws.getRow(r).getCell(c).value ?? 0);
  let remainingA = 0;
  for (let r = 2; r <= last; r++) remainingA += num(r, cRemaining);

  const first = ws.getRow(2);
  if (Number(first.getCell(cId).value) !== 101) throw new Error('expected taskrsrc_id 101 in row 2');
  first.getCell(cRemaining).value = num(2, cRemaining) + 25;
  const second = ws.getRow(3);
  second.getCell(cStatus).value = 'Completed';
  second.getCell(cBudget).value = num(3, cBudget) + 10;
  const removed = { id: Number(ws.getRow(last).getCell(cId).value), team: String(ws.getRow(last).getCell(cTeam).value), project: String(ws.getRow(last).getCell(cProject).value), remaining: num(last, cRemaining) };
  // Replace the last row by the new assignment (a copy of the first row with its own id and 30 h remaining).
  const values = (first.values as unknown[]).slice();
  values[cId] = 999;
  values[cRemaining] = 30;
  const lastRow = ws.getRow(last);
  values.forEach((v, i) => {
    if (i >= 1) lastRow.getCell(i).value = v as ExcelJS.CellValue;
  });
  let remainingB = 0;
  for (let r = 2; r <= last; r++) remainingB += num(r, cRemaining);

  const expected = {
    assignmentsA: last - 1,
    assignmentsB: last - 1,
    onlyInA: 1,
    onlyInB: 1,
    common: last - 2,
    changedKeys: 2,
    differing: { 'Remaining Hrs': 1, 'Budget Hrs': 1, 'Actual Hrs': 0, Status: 1 },
    removed,
    remainingA,
    remainingB,
    remainingDelta: remainingB - remainingA,
  };
  wb.created = new Date(Date.UTC(2026, 10, 15));
  wb.modified = new Date(Date.UTC(2026, 10, 15));
  const buf = await wb.xlsx.writeBuffer();
  writeFileSync(join(dir, 'p6-queries-changed.xlsx'), new Uint8Array(buf as ArrayBuffer));
  writeFileSync(join(dir, 'p6-queries-changed.expected.json'), `${JSON.stringify(expected, null, 2)}\n`);
  process.stdout.write('wrote p6-queries-changed.xlsx\n');
}

void main();
