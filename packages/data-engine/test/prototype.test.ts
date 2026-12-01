/** Cell text such as `constructor` / `__proto__` never resolves to Object.prototype members (m12). */
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { ExcelJS } from './support/exceljs';
import { readUploadDetailed } from '../src/read-upload';
import { lookup, textRecord } from '../src/parse/context';

const dir = resolve(dirname(fileURLToPath(import.meta.url)), '../../../fixtures/data-engine');

describe('prototype-safe lookups (m12)', () => {
  it('looks up own keys only and builds prototype-free records', () => {
    const table: Record<string, string> = { completed: 'Completed' };
    expect(lookup(table, 'completed')).toBe('Completed');
    for (const k of ['constructor', 'toString', '__proto__', 'hasOwnProperty', 'valueOf']) expect(lookup(table, k)).toBeUndefined();
    const r = textRecord<number>();
    r['__proto__'] = 1;
    r['constructor'] = 2;
    expect(Object.keys(r).sort()).toEqual(['__proto__', 'constructor']);
    expect(({} as Record<string, unknown>)['polluted']).toBeUndefined();
    expect(Object.getPrototypeOf(r)).toBeNull();
  });

  it('a P6 status cell reading "constructor" stays text with a warning', async () => {
    const wb = new ExcelJS.Workbook();
    const file = readFileSync(resolve(dir, 'p6-queries.xlsx'));
    await wb.xlsx.load(file.buffer.slice(file.byteOffset, file.byteOffset + file.byteLength) as ArrayBuffer);
    let changed = 0;
    for (const ws of wb.worksheets) {
      for (let r = 1; r <= Math.min(10, ws.rowCount) && !changed; r++) {
        let statusCol = 0;
        ws.getRow(r).eachCell((c, col) => {
          if (/^status$/i.test((c.text ?? '').trim())) statusCol = statusCol || col;
        });
        if (!statusCol) continue;
        ws.getRow(r + 1).getCell(statusCol).value = 'constructor';
        changed++;
      }
    }
    expect(changed).toBeGreaterThan(0);
    const bytes = new Uint8Array(await wb.xlsx.writeBuffer());
    const parsed = readUploadDetailed(bytes, 'p6-proto.xlsx', { uploadedAt: '2026-11-30T09:00:00Z' });
    const asg = parsed.flatMap((p) => p.bundle.tables.fact_assignment ?? []);
    expect(asg.length).toBeGreaterThan(0);
    for (const a of asg) expect(typeof a.status).toBe('string');
    const warnings = parsed.flatMap((p) => p.bundle.report.warnings).map((w) => w.code);
    expect(warnings).toContain('unknown-status');
  });
});
