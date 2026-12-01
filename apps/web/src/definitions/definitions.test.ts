import { describe, expect, it, vi } from 'vitest';
import { IDBFactory } from 'fake-indexeddb';
import { RestDefinitionsClient } from './restClient';
import { IdbDefinitionsClient } from './idbClient';
import { connectDefinitions } from './definitionsStore';
import { DefinitionsError } from './types';
import { defaultScenarioInputs, type ChartDefinitionBody } from '@chartmaker/contracts';
import { newDashboard } from '../dashboards/layout';

const CHART: ChartDefinitionBody = { spec: { specVersion: 1, id: 'c1', type: 'line', encodings: { x: 'isoWeek', y: 'planned' } } };

type Call = { url: string; init: RequestInit };

function mockFetch(handler: (url: string, init: RequestInit) => { status: number; body?: unknown; type?: string }) {
  const calls: Call[] = [];
  const fn = vi.fn(async (url: string, init: RequestInit = {}) => {
    calls.push({ url, init });
    const r = handler(url, init);
    return new Response(r.body === undefined ? null : JSON.stringify(r.body), {
      status: r.status,
      headers: { 'content-type': r.type ?? (r.status >= 400 ? 'application/problem+json' : 'application/json') },
    });
  });
  return { fn, calls };
}

const dto = (over: Record<string, unknown> = {}) => ({
  id: 'a1',
  type: 'chart',
  name: 'Weekly gap',
  description: null,
  tags: ['psr'],
  schemaVersion: 1,
  ownerId: 'dev.user',
  ownerName: 'Dev User',
  visibility: 'private',
  isTeamDefault: false,
  version: 3,
  createdAt: '2026-11-01T00:00:00Z',
  updatedAt: '2026-11-02T00:00:00Z',
  canEdit: true,
  body: { spec: { specVersion: 1 } },
  ...over,
});

describe('REST definitions client', () => {
  it('lists with query parameters and maps DTOs to envelopes', async () => {
    const { fn, calls } = mockFetch(() => ({ status: 200, body: { items: [dto()], page: 1, pageSize: 50, total: 1 } }));
    const c = new RestDefinitionsClient('/api', fn);
    const res = await c.list({ type: ['chart', 'dashboard'], q: 'gap', includeBody: true, sort: 'name' });
    expect(calls[0]!.url).toBe('/api/definitions?type=chart%2Cdashboard&q=gap&sort=name&includeBody=true');
    expect(res.items[0]).toMatchObject({ id: 'a1', owner: 'dev.user', ownerName: 'Dev User', version: 3, tags: ['psr'], canEdit: true });
  });

  it('sends If-Match on update and maps 412 to a conflict', async () => {
    const { fn, calls } = mockFetch((url, init) =>
      init.method === 'PUT' && (init.headers as Record<string, string>)['If-Match'] === '"3"'
        ? { status: 412, body: { title: 'Precondition failed', detail: 'Stale version' } }
        : { status: 200, body: dto() },
    );
    const c = new RestDefinitionsClient('/api', fn);
    const err = await c.update('a1', { type: 'chart', name: 'x', body: {} }, 3).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(DefinitionsError);
    expect((err as DefinitionsError).isConflict).toBe(true);
    expect((err as DefinitionsError).message).toBe('Stale version');
    expect(calls[0]!.init.body).toBe(JSON.stringify({ type: 'chart', name: 'x', body: {} }));
  });

  it('reports validation errors (row-data rejection) with their kind', async () => {
    const { fn } = mockFetch(() => ({ status: 422, body: { title: 'Rejected', kind: 'rowData', errors: [{ path: '$.rows', message: 'looks like data', rule: 'homogeneousObjects' }] } }));
    const err = (await new RestDefinitionsClient('/api', fn).create({ type: 'chart', name: 'x', body: {} }).catch((e: unknown) => e)) as DefinitionsError;
    expect(err.status).toBe(422);
    expect(err.kind).toBe('rowData');
    expect(err.errors?.[0]?.rule).toBe('homogeneousObjects');
  });

  it('calls duplicate, versions, export, import, publish and set-default endpoints', async () => {
    const { fn, calls } = mockFetch((url) => {
      if (url.endsWith('/versions')) return { status: 200, body: [{ version: 3, name: 'x', tags: [], schemaVersion: 1, visibility: 'private', changeKind: 'updated', changedBy: 'u', changedByName: 'U', changedAt: '' }] };
      if (url.endsWith('/export')) return { status: 200, body: { format: 'chartmaker.definition', type: 'chart', name: 'x', body: {} } };
      if (url.endsWith('/import')) return { status: 201, body: { items: [dto({ id: 'n1' })] } };
      return { status: 200, body: dto() };
    });
    const c = new RestDefinitionsClient('/api', fn);
    await c.duplicate('a1', 'Copy');
    expect((await c.versions('a1'))[0]!.version).toBe(3);
    expect((await c.exportOne('a1')).format).toBe('chartmaker.definition');
    expect((await c.importMany({ format: 'chartmaker.definitions', definitions: [{ type: 'chart', name: 'x', body: {} }] }))[0]!.id).toBe('n1');
    await c.publish('a1');
    await c.setDefault('a1');
    await c.restore('a1', 2);
    expect(calls.map((x) => `${x.init.method} ${x.url}`)).toEqual([
      'POST /api/definitions/a1/duplicate',
      'GET /api/definitions/a1/versions',
      'GET /api/definitions/a1/export',
      'POST /api/definitions/import',
      'POST /api/definitions/a1/publish',
      'POST /api/definitions/a1/set-default',
      'POST /api/definitions/a1/restore/2',
    ]);
    expect(JSON.parse(String(calls[3]!.init.body))).toHaveLength(1);
  });
});

describe('IndexedDB fallback store', () => {
  const make = () => {
    let t = 0;
    return new IdbDefinitionsClient(new IDBFactory(), () => `2026-11-30T12:00:${String(t++).padStart(2, '0')}Z`);
  };

  it('implements create / get / update with version checks / list / search', async () => {
    const c = make();
    const a = await c.create({ type: 'chart', name: 'Weekly gap', tags: ['psr'], body: CHART });
    await c.create({ type: 'dashboard', name: 'Team 610', body: newDashboard() });
    expect(a.version).toBe(1);
    const u = await c.update(a.id, { type: 'chart', name: 'Weekly gap v2', body: CHART }, 1);
    expect(u.version).toBe(2);
    await expect(c.update(a.id, { type: 'chart', name: 'stale', body: {} }, 1)).rejects.toMatchObject({ status: 412 });
    expect((await c.list({ type: 'chart' })).items.map((d) => d.name)).toEqual(['Weekly gap v2']);
    expect((await c.list({ q: 'team' })).items.map((d) => d.name)).toEqual(['Team 610']);
    expect((await c.list()).items[0]!.body).toBeUndefined();
    expect((await c.get(a.id)).name).toBe('Weekly gap v2');
  });

  it('keeps versions, restores, duplicates, exports, imports, publishes and deletes', async () => {
    const c = make();
    const s1 = { inputs: defaultScenarioInputs() };
    const s2 = { inputs: { ...defaultScenarioInputs(), projects: defaultScenarioInputs().projects.slice(0, 2) } };
    const a = await c.create({ type: 'scenario', name: 'Base', body: s1 });
    await c.update(a.id, { type: 'scenario', name: 'Base', body: s2 }, 1);
    expect((await c.versions(a.id)).map((v) => v.version)).toEqual([2, 1]);
    const r = await c.restore(a.id, 1);
    expect(r.body).toEqual(s1);
    expect(r.version).toBe(3);
    const d = await c.duplicate(a.id);
    expect(d.name).toBe('Base (copy)');
    const env = await c.exportOne(a.id);
    expect(env).toMatchObject({ format: 'chartmaker.definition', type: 'scenario', source: { id: a.id, version: 3 } });
    const imported = await c.importMany([env]);
    expect(imported[0]!.version).toBe(1);
    await expect(c.importMany([{ type: 'chart', name: '', body: {} }])).rejects.toMatchObject({ status: 422 });
    expect((await c.setDefault(a.id)).isTeamDefault).toBe(true);
    expect((await c.publish(d.id)).visibility).toBe('team');
    await c.remove(a.id);
    await expect(c.get(a.id)).rejects.toMatchObject({ status: 404 });
  });
});

describe('IndexedDB store validation (m11)', () => {
  it('rejects invalid bodies and row data before writing, on create, update and import', async () => {
    const c = new IdbDefinitionsClient(new IDBFactory());
    await expect(c.create({ type: 'chart', name: 'Bad', body: { spec: { specVersion: 1 } } })).rejects.toMatchObject({ status: 422, kind: 'schema' });
    const rows = Array.from({ length: 400 }, (_, i) => ({ team: `6${i % 9}0`, isoWeek: `2026-W${String((i % 52) + 1).padStart(2, '0')}`, planned: 100 + i, actual: 90 + i }));
    const withRows = { ...CHART, rows };
    await expect(c.create({ type: 'chart', name: 'Rows', body: withRows })).rejects.toMatchObject({ status: 422, kind: 'rowData' });
    await expect(c.create({ type: 'chart', name: 'Rows', body: withRows })).rejects.toThrow(/data rows/);
    const ok = await c.create({ type: 'chart', name: 'Good', body: CHART });
    await expect(c.update(ok.id, { type: 'chart', name: 'Good', body: withRows }, 1)).rejects.toMatchObject({ status: 422 });
    await expect(c.importMany([{ type: 'chart', name: 'A', body: CHART }, { type: 'chart', name: 'B', body: withRows }])).rejects.toThrow(/Item 2/);
    // All or nothing: the valid first item was not imported either.
    expect((await c.list({ type: 'chart' })).items.map((d) => d.name)).toEqual(['Good']);
  });
});

describe('store selection', () => {
  it('uses the API when /api/me answers with JSON', async () => {
    const { fn } = mockFetch(() => ({ status: 200, body: { id: 'dev.user', displayName: 'Dev User', isTeamAdmin: true, roles: [] } }));
    const res = await connectDefinitions({ fetchImpl: fn, idbFactory: new IDBFactory() });
    expect(res.client.mode).toBe('remote');
    expect(res.user.displayName).toBe('Dev User');
  });

  it('falls back to IndexedDB when the server is unreachable or answers HTML', async () => {
    const down = vi.fn(async () => {
      throw new TypeError('Failed to fetch');
    });
    expect((await connectDefinitions({ fetchImpl: down, idbFactory: new IDBFactory() })).client.mode).toBe('local');
    const html = mockFetch(() => ({ status: 200, body: '<html>', type: 'text/html' }));
    expect((await connectDefinitions({ fetchImpl: html.fn, idbFactory: new IDBFactory() })).client.mode).toBe('local');
    const bad = mockFetch(() => ({ status: 502 }));
    const res = await connectDefinitions({ fetchImpl: bad.fn, idbFactory: new IDBFactory() });
    expect(res.client.mode).toBe('local');
    expect(res.reason).toBeTruthy();
  });
});
