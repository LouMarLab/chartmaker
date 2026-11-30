import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { defaultScenarioInputs, type UploadFile } from '@chartmaker/contracts';
import { composeEngine, probeChecks } from './composeEngine';

const FIX = resolve(dirname(fileURLToPath(import.meta.url)), '../../../../fixtures/data-engine');
const upload = (name: string): UploadFile => {
  const b = readFileSync(resolve(FIX, name));
  return { name, bytes: b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer, uploadedAt: '2026-11-30T12:00:00Z' };
};

describe('worker engine composition', () => {
  it('loads every synthetic fixture through data-engine (a Queries export is two datasets, a Rebalancing workbook one)', async () => {
    const e = composeEngine(undefined);
    const res = await e.load([upload('pva-mini.xlsx'), upload('p6-queries.xlsx'), upload('rebalancing-mini.xlsx'), upload('unknown.xlsx')]);
    expect(res.datasets.map((d) => d.kind)).toEqual(['pva-workbook', 'p6-assignments', 'p6-history', 'rebalancing-workbook']);
    expect(res.rejected.map((r) => r.fileName)).toEqual(['unknown.xlsx']);
    expect(res.datasets[0]!.uploadedAt).toBe('2026-11-30T12:00:00Z');
  });

  it('answers facetsAll per field (each under the other clauses) and queries', async () => {
    const e = composeEngine(undefined);
    const [pva] = (await e.load([upload('pva-mini.xlsx')])).datasets;
    const facets = await e.facetsAll({
      datasetIds: [pva!.id],
      table: 'fact_weekly',
      fields: ['hull', 'team'],
      filters: [{ id: 'values:hull', kind: 'values', field: 'hull', mode: 'include', values: ['S040'] }],
    });
    expect(facets.map((f) => f.field)).toEqual(['hull', 'team']);
    expect(facets[0]!.values.map((v) => v.value)).toEqual(['S036', 'S037', 'S040', 'S041', 'S042']);
    const q = await e.query({ datasetIds: [pva!.id], table: 'fact_weekly', filters: [], groupBy: [{ field: 'isoWeek' }], measures: [{ as: 'planned', agg: 'sum', field: 'planned' }] });
    expect(q.rowCount).toBeGreaterThan(40);
  });

  it('runs interim checks until @chartmaker/checks exports runAllChecks, and feeds badges back to facets', async () => {
    const e = composeEngine(undefined);
    const [pva] = (await e.load([upload('pva-mini.xlsx'), upload('p6-queries.xlsx')])).datasets;
    expect((await e.engineInfo()).standIn).toBe(true);
    const s = await e.runChecks();
    expect(s.results.map((r) => r.checkId)).toEqual(['PVA-03', 'PVA-01', 'P6-02', 'P6-09']);
    const team = await e.facetsAll({ datasetIds: [pva!.id], table: 'fact_weekly', fields: ['team'], filters: [] });
    expect(team[0]!.values.some((v) => v.flagged === 'review')).toBe(true);
    expect(probeChecks({})).toBeUndefined();
  });

  it('delegates to runAllChecks when the checks package provides it', async () => {
    const e = composeEngine(() => ({ results: [], insights: [], ratings: {}, badges: { 'team:612': 'high' }, durationMs: 1 }));
    await e.load([upload('pva-mini.xlsx')]);
    expect((await e.engineInfo()).checks).toBe(true);
    expect((await e.runChecks()).badges).toEqual({ 'team:612': 'high' });
  });

  it('runs and compares rebalancing scenarios on uploaded P6 rows', async () => {
    const e = composeEngine(undefined);
    const ds = (await e.load([upload('rebalancing-mini.xlsx')])).datasets[0]!;
    const base = defaultScenarioInputs();
    const r = await e.runScenario(base, ds.id);
    expect(r.dates.dataDateIso).toBe('2026-11-15');
    expect(r.quarters).toHaveLength(12);
    const plus = defaultScenarioInputs();
    plus.capacity.factor = 1.1;
    const c = await e.compareScenarios([base, plus], ds.id);
    expect(c.scenarios[1]!.capacityInUse).toBeGreaterThanOrEqual(c.scenarios[0]!.capacityInUse);
  });
});
