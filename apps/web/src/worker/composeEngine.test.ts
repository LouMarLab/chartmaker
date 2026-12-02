import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { defaultScenarioInputs, type DatasetKind, type UploadFile } from '@chartmaker/contracts';
import { activeBundles, checkScope, composeEngine } from './composeEngine';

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

  it('checks the selected or newest upload per slot; the P6 upload before it is "previous" (CM-05)', async () => {
    const calls: { kinds: string[]; previous: string[] }[] = [];
    const e = composeEngine((bundles, _p, _s, previous) => {
      calls.push({ kinds: bundles.map((b) => b.meta.kind), previous: (previous ?? []).map((b) => b.meta.kind) });
      return { results: [], insights: [], ratings: {}, badges: {}, durationMs: 0 };
    });
    // The Rebalancing workbook is uploaded FIRST: at the equal data date it is still the current P6 upload.
    const wb = { ...upload('rebalancing-mini.xlsx'), uploadedAt: '2026-11-30T11:00:00Z' };
    const loaded = (await e.load([upload('pva-mini.xlsx'), wb, upload('p6-queries.xlsx')])).datasets;
    const s1 = await e.runChecks();
    expect(calls.at(-1)).toEqual({ kinds: ['pva-workbook', 'rebalancing-workbook'], previous: ['p6-assignments', 'p6-history'] });
    expect(s1.scope?.datasetIds).toEqual([loaded[0]!.id, loaded.find((d) => d.kind === 'rebalancing-workbook')!.id]);
    // Choosing the Queries export makes it current (the workbook is then the later upload, not "previous").
    await e.setCheckSelection({ p6: loaded.find((d) => d.kind === 'p6-history')!.id });
    await e.runChecks();
    expect(calls.at(-1)).toEqual({ kinds: ['pva-workbook', 'p6-assignments', 'p6-history'], previous: [] });
    // Leaving a slot out.
    await e.setCheckSelection({ p6: 'none' });
    await e.runChecks();
    expect(calls.at(-1)!.kinds).toEqual(['pva-workbook']);
    expect(activeBundles([], {})).toEqual([]);
  });

  it('the same distinct data gives the same register in any upload order, and a duplicate re-upload changes nothing (CM-05)', async () => {
    const files = ['pva-mini.xlsx', 'p6-queries.xlsx', 'rebalancing-mini.xlsx'];
    const register = async (order: string[], extra: string[] = []): Promise<unknown> => {
      const e = composeEngine();
      const kindOf = new Map<string, string>();
      let minute = 0;
      for (const name of [...order, ...extra]) {
        const res = await e.load([{ ...upload(name), uploadedAt: `2026-11-30T12:${String(minute++).padStart(2, '0')}:00Z` }]);
        for (const d of res.datasets) kindOf.set(d.id, `${d.kind}#${d.contentHash}`);
      }
      const s = await e.runChecks();
      const norm = (t: string): string => [...kindOf].reduce((acc, [id, k]) => acc.split(id).join(k), t);
      return {
        scope: s.scope?.datasetIds.map(norm),
        results: s.results.map((r) => [r.checkId, r.status, r.severity, r.findings.map((f) => [norm(f.id), f.severity, norm(f.message), f.hours ?? null])]),
      };
    };
    const a = await register(files);
    expect(await register([...files].reverse())).toEqual(a);
    expect(await register([files[1]!, files[2]!, files[0]!])).toEqual(a);
    expect(await register(files, ['p6-queries.xlsx', 'pva-mini.xlsx'])).toEqual(a);
  }, 120_000);

  it('checkScope: uploads with equal content count once, newest data date wins, selection and previous', () => {
    const m = (id: string, kind: DatasetKind, fileName: string, uploadedAt: string, dataDate: string, contentHash: string) => ({ id, kind, fileName, uploadedAt, dataDate, contentHash });
    // A Queries export (two datasets, one upload), its identical re-upload, an older pull and a Rebalancing workbook.
    const q2 = m('q2', 'p6-assignments', 'q.xlsx', '2026-11-20T00:00:00Z', '2026-11-15', 'h2');
    const q3 = m('q3', 'p6-history', 'q.xlsx', '2026-11-20T00:00:00Z', '2026-11-15', 'h3');
    const q2b = m('q2b', 'p6-assignments', 'q.xlsx', '2026-11-25T00:00:00Z', '2026-11-15', 'h2');
    const q3b = m('q3b', 'p6-history', 'q.xlsx', '2026-11-25T00:00:00Z', '2026-11-15', 'h3');
    const old = m('old', 'p6-assignments', 'old.xlsx', '2026-11-29T00:00:00Z', '2026-11-08', 'h1');
    const wb = m('wb', 'rebalancing-workbook', 'wb.xlsx', '2026-11-01T00:00:00Z', '2026-11-15', 'h4');
    const pva = m('pva', 'pva-workbook', 'pva.xlsx', '2026-11-01T00:00:00Z', '2026-11-08', 'h5');
    for (const list of [
      [q2, q3, q2b, q3b, old, wb, pva],
      [wb, old, q3b, q2b, pva, q3, q2],
    ]) {
      const s = checkScope(list);
      expect(s.current.map((x) => x.id)).toEqual(['pva', 'wb']);
      expect(s.previous.map((x) => x.id)).toEqual(['q2', 'q3']);
      expect(s.duplicateOf).toEqual({ q2b: 'q2', q3b: 'q3' });
    }
    // Selecting the duplicate copy makes that copy stand for the content; selecting the older pull makes it current.
    expect(checkScope([q2, q3, q2b, q3b, old], { p6: 'q3b' })).toMatchObject({ current: [q2b, q3b], previous: [old], duplicateOf: { q2: 'q2b', q3: 'q3b' } });
    expect(checkScope([q2, q3, old], { p6: 'old' })).toMatchObject({ current: [old], previous: [] });
    expect(checkScope([pva, wb], { p6: 'none' })).toMatchObject({ current: [pva], excluded: ['p6'] });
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
