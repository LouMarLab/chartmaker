/** Remove with undo: a parked dataset comes back without re-parsing, at its former position (synthetic fixtures). */
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { DataEngine } from '../src/engine';

const dir = resolve(dirname(fileURLToPath(import.meta.url)), '../../../fixtures/data-engine');
const file = (name: string, uploadedAt: string) => {
  const b = readFileSync(resolve(dir, name));
  return { name, bytes: b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer, uploadedAt };
};

describe('DataEngine park / restore', () => {
  it('parks, restores in place and answers queries again', () => {
    const e = new DataEngine();
    e.loadSync([file('p6-queries.xlsx', '2026-11-30T09:00:00Z'), file('rebalancing-mini.xlsx', '2026-11-30T09:00:00Z')]);
    const before = e.listDatasetsSync().map((d) => d.id);
    expect(before.length).toBeGreaterThanOrEqual(3);
    const target = before[0]!;
    const rows = e.querySync({ datasetIds: [target], table: e.getBundle(target)!.tables.fact_assignment ? 'fact_assignment' : 'fact_history', filters: [], groupBy: [], measures: [] }).matchedRows;
    const bundle = e.getBundle(target);

    expect(e.parkDatasetSync(target)).toBe(true);
    expect(e.listDatasetsSync().map((d) => d.id)).toEqual(before.slice(1));
    expect(e.parkedIds()).toEqual([target]);
    expect(e.parkDatasetSync('nope')).toBe(false);

    const meta = e.restoreDatasetSync(target);
    expect(meta?.id).toBe(target);
    expect(e.getBundle(target)).toBe(bundle); // the same parsed bundle – no re-parse
    expect(e.listDatasetsSync().map((d) => d.id)).toEqual(before);
    expect(e.parkedIds()).toEqual([]);
    const again = e.querySync({ datasetIds: [target], table: bundle!.tables.fact_assignment ? 'fact_assignment' : 'fact_history', filters: [], groupBy: [], measures: [] }).matchedRows;
    expect(again).toBe(rows);
    expect(e.restoreDatasetSync(target)).toBeNull();
  });

  it('discarding frees the parked dataset; removing clears a parked copy', () => {
    const e = new DataEngine();
    e.loadSync([file('rebalancing-mini.xlsx', '2026-11-30T09:00:00Z')]);
    const id = e.listDatasetsSync()[0]!.id;
    e.parkDatasetSync(id);
    e.discardParkedSync(id);
    expect(e.restoreDatasetSync(id)).toBeNull();
    expect(e.listDatasetsSync()).toEqual([]);
  });
});
