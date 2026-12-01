import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { defaultScenarioInputs, type UploadFile } from '@chartmaker/contracts';
import { activeBundles, composeEngine } from './composeEngine';

const FIX = resolve(dirname(fileURLToPath(import.meta.url)), '../../../../fixtures/data-engine');
const upload = (name: string): UploadFile => {
  const b = readFileSync(resolve(FIX, name));
  return { name, bytes: b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer, uploadedAt: '2026-11-30T12:00:00Z' };
};

describe('worker engine composition', () => {
  it('loads every synthetic fixture through data-engine (a Queries export is two datasets, a Rebalancing workbook one)', async () => {
    const e = composeEngine();
    const res = await e.load([upload('pva-mini.xlsx'), upload('p6-queries.xlsx'), upload('rebalancing-mini.xlsx'), upload('unknown.xlsx')]);
    expect(res.datasets.map((d) => d.kind)).toEqual(['pva-workbook', 'p6-assignments', 'p6-history', 'rebalancing-workbook']);
    expect(res.rejected.map((r) => r.fileName)).toEqual(['unknown.xlsx']);
    expect(res.datasets[0]!.uploadedAt).toBe('2026-11-30T12:00:00Z');
  });

  it('answers facetsAll per field (each under the other clauses) and queries', async () => {
    const e = composeEngine();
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

  it('a newer check run cancels the older one of the same kind; queries are answered meanwhile (m14)', async () => {
    const e = composeEngine();
    const [pva] = (await e.load([upload('pva-mini.xlsx')])).datasets;
    const scope = { global: { clauses: [{ id: 'v', kind: 'values' as const, field: 'team', mode: 'include' as const, values: ['612'] }] }, pinned: {} };
    const first = e.runChecks(undefined, scope);
    const second = e.runChecks(undefined, scope);
    const q = e.query({ datasetIds: [pva!.id], table: 'fact_weekly', filters: [], groupBy: [], measures: [{ as: 'p', agg: 'sum', field: 'planned' }] });
    await expect(first).rejects.toThrow(/cancelled/);
    expect((await q).rowCount).toBe(1);
    expect((await second).results.length).toBeGreaterThan(90);
    const third = e.runChecks();
    await e.cancelChecks();
    await expect(third).rejects.toThrow(/cancelled/);
  });

  it('runs the check library and feeds badges back to the facets', async () => {
    const e = composeEngine();
    const [pva] = (await e.load([upload('pva-mini.xlsx'), upload('p6-queries.xlsx')])).datasets;
    expect((await e.engineInfo()).checks).toBe(true);
    const s = await e.runChecks();
    expect(s.results.length).toBeGreaterThan(50);
    expect(Object.keys(s.ratings).length).toBeGreaterThan(0);
    const flagged = Object.keys(s.badges).filter((k) => k.startsWith('team:'));
    expect(flagged.length).toBeGreaterThan(0);
    const team = await e.facetsAll({ datasetIds: [pva!.id], table: 'fact_weekly', fields: ['team'], filters: [] });
    expect(team[0]!.values.some((v) => v.flagged)).toBe(true);
  });

  it('checks only the active upload per source role (no double counting)', async () => {
    const e = composeEngine((bundles) => ({ results: [], insights: [], ratings: {}, badges: { [`n:${bundles.map((b) => b.meta.kind).join(',')}`]: 'info' }, durationMs: 0 }));
    const queries = upload('p6-queries.xlsx');
    const wb = { ...upload('rebalancing-mini.xlsx'), uploadedAt: '2026-11-30T12:05:00Z' };
    const loaded = (await e.load([upload('pva-mini.xlsx'), queries, wb])).datasets;
    // Default: the most recently loaded P6 upload (the Rebalancing workbook).
    expect(Object.keys((await e.runChecks()).badges)).toEqual(['n:pva-workbook,rebalancing-workbook']);
    await e.setActiveSources({ p6: loaded.find((d) => d.kind === 'p6-history')!.id });
    expect(Object.keys((await e.runChecks()).badges)).toEqual(['n:pva-workbook,p6-assignments,p6-history']);
    expect(activeBundles([], {})).toEqual([]);
  });

  it('delegates to runAllChecks when the checks package provides it', async () => {
    const e = composeEngine(() => ({ results: [], insights: [], ratings: {}, badges: { 'team:612': 'high' }, durationMs: 1 }));
    await e.load([upload('pva-mini.xlsx')]);
    expect((await e.engineInfo()).checks).toBe(true);
    expect((await e.runChecks()).badges).toEqual({ 'team:612': 'high' });
  });

  it('runs and compares rebalancing scenarios on uploaded P6 rows', async () => {
    const e = composeEngine();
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
