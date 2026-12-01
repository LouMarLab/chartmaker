/**
 * Local definitions store in IndexedDB, implementing the same `DefinitionsClient` interface as the REST client.
 * Used when the backend is unreachable (e.g. `vite dev` without the .NET server). Definitions only – the app never
 * writes uploaded rows to browser storage either.
 */
import { assertValidDefinition } from './validateClient';
import type { DefinitionBundle, DefinitionEnvelope } from '@chartmaker/contracts';
import {
  DefinitionsError,
  envelopesOf,
  type CurrentUser,
  type DefinitionInput,
  type DefinitionRecord,
  type DefinitionsClient,
  type ListQuery,
  type ListResult,
  type VersionInfo,
} from './types';

const DB_NAME = 'chartmaker-definitions';
const DB_VERSION = 1;
const DEFS = 'definitions';
const VERSIONS = 'versions';

/** The local user (this browser). */
export const LOCAL_USER: CurrentUser = {
  id: 'local.user',
  displayName: 'You (this browser)',
  email: null,
  isTeamAdmin: true,
  roles: ['local'],
  authenticationType: 'local',
};

interface StoredVersion extends VersionInfo {
  id: string;
}

function req<T>(r: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    r.onsuccess = () => resolve(r.result);
    r.onerror = () => reject(r.error ?? new Error('IndexedDB request failed'));
  });
}

function txDone(tx: IDBTransaction): Promise<void> {
  return new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error ?? new Error('IndexedDB transaction failed'));
    tx.onabort = () => reject(tx.error ?? new Error('IndexedDB transaction aborted'));
  });
}

let counter = 0;
function newId(): string {
  counter += 1;
  const r = typeof crypto !== 'undefined' && 'randomUUID' in crypto ? crypto.randomUUID() : `${Date.now().toString(36)}-${counter}`;
  return `local-${r}`;
}

function sortKey(sort: string | undefined): { key: keyof DefinitionRecord; desc: boolean } {
  const s = sort ?? '-updatedAt';
  const desc = s.startsWith('-');
  const key = (desc ? s.slice(1) : s) as keyof DefinitionRecord;
  return { key, desc };
}

/** The IndexedDB client. */
export class IdbDefinitionsClient implements DefinitionsClient {
  readonly mode = 'local' as const;
  private dbp: Promise<IDBDatabase> | null = null;

  constructor(
    private readonly factory: IDBFactory = globalThis.indexedDB,
    private readonly now: () => string = () => new Date().toISOString(),
    private readonly dbName = DB_NAME,
  ) {}

  private db(): Promise<IDBDatabase> {
    if (!this.dbp) {
      this.dbp = new Promise((resolve, reject) => {
        if (!this.factory) {
          reject(new DefinitionsError('IndexedDB is not available in this browser.', 0));
          return;
        }
        const open = this.factory.open(this.dbName, DB_VERSION);
        open.onupgradeneeded = () => {
          const db = open.result;
          if (!db.objectStoreNames.contains(DEFS)) db.createObjectStore(DEFS, { keyPath: 'id' });
          if (!db.objectStoreNames.contains(VERSIONS)) {
            const vs = db.createObjectStore(VERSIONS, { keyPath: ['id', 'version'] });
            vs.createIndex('byId', 'id');
          }
        };
        open.onsuccess = () => resolve(open.result);
        open.onerror = () => reject(open.error ?? new Error('Cannot open IndexedDB'));
      });
    }
    return this.dbp;
  }

  private async read(id: string): Promise<DefinitionRecord | undefined> {
    const db = await this.db();
    return req(db.transaction(DEFS).objectStore(DEFS).get(id)) as Promise<DefinitionRecord | undefined>;
  }

  private async mustRead(id: string): Promise<DefinitionRecord> {
    const d = await this.read(id);
    if (!d || (d as { deletedAt?: string }).deletedAt) throw new DefinitionsError('Definition not found.', 404);
    return d;
  }

  private async write(rec: DefinitionRecord, changeKind: string): Promise<DefinitionRecord> {
    const db = await this.db();
    const tx = db.transaction([DEFS, VERSIONS], 'readwrite');
    tx.objectStore(DEFS).put(rec);
    const v: StoredVersion = {
      id: rec.id,
      version: rec.version,
      name: rec.name,
      description: rec.description ?? null,
      tags: rec.tags,
      schemaVersion: rec.schemaVersion,
      visibility: rec.visibility,
      changeKind,
      changedBy: LOCAL_USER.id,
      changedByName: LOCAL_USER.displayName,
      changedAt: rec.updatedAt ?? this.now(),
      body: rec.body,
    };
    tx.objectStore(VERSIONS).put(v);
    await txDone(tx);
    return rec;
  }

  async me(): Promise<CurrentUser> {
    return LOCAL_USER;
  }

  async list(query: ListQuery = {}): Promise<ListResult> {
    const db = await this.db();
    const all = ((await req(db.transaction(DEFS).objectStore(DEFS).getAll())) as (DefinitionRecord & { deletedAt?: string })[]).filter(
      (d) => !d.deletedAt,
    );
    const types = query.type ? (Array.isArray(query.type) ? query.type : [query.type]) : null;
    const q = query.q?.toLowerCase();
    let items = all.filter(
      (d) =>
        (!types || types.includes(d.type)) &&
        (!q || d.name.toLowerCase().includes(q) || (d.description ?? '').toLowerCase().includes(q) || d.tags.some((t) => t.toLowerCase().includes(q))) &&
        (!query.tag || d.tags.includes(query.tag)) &&
        (!query.visibility || d.visibility === query.visibility) &&
        (query.isTeamDefault === undefined || !!d.isTeamDefault === query.isTeamDefault),
    );
    const { key, desc } = sortKey(query.sort);
    items.sort((a, b) => {
      const x = String(a[key] ?? '');
      const y = String(b[key] ?? '');
      return desc ? y.localeCompare(x) : x.localeCompare(y);
    });
    const page = Math.max(1, query.page ?? 1);
    const pageSize = Math.min(200, Math.max(1, query.pageSize ?? 50));
    const total = items.length;
    items = items.slice((page - 1) * pageSize, page * pageSize);
    if (!query.includeBody) items = items.map((d) => ({ ...d, body: undefined }));
    return { items, page, pageSize, total };
  }

  async get<T>(id: string): Promise<DefinitionRecord<T>> {
    return (await this.mustRead(id)) as DefinitionRecord<T>;
  }

  async create<T>(input: DefinitionInput<T>): Promise<DefinitionRecord<T>> {
    if (!input.name?.trim()) throw new DefinitionsError('A name is required.', 422, 'envelope', [{ path: '$.name', message: 'Required' }]);
    // Same gates as the backend: schemas, size limit and the row-data guard (m11).
    await assertValidDefinition(input as DefinitionInput<T> & { [k: string]: unknown });
    const t = this.now();
    const rec: DefinitionRecord<T> = {
      id: newId(),
      type: input.type,
      name: input.name,
      tags: input.tags ?? [],
      schemaVersion: input.schemaVersion ?? 1,
      visibility: input.visibility ?? 'private',
      version: 1,
      owner: LOCAL_USER.id,
      ownerName: LOCAL_USER.displayName,
      createdAt: t,
      updatedAt: t,
      isTeamDefault: false,
      canEdit: true,
      body: input.body,
    };
    if (input.description) rec.description = input.description;
    return (await this.write(rec as DefinitionRecord, 'created')) as DefinitionRecord<T>;
  }

  async update<T>(id: string, input: DefinitionInput<T>, version: number): Promise<DefinitionRecord<T>> {
    const cur = await this.mustRead(id);
    if (cur.version !== version) throw new DefinitionsError(`Version conflict: stored version is ${cur.version}.`, 412);
    if (input.type !== cur.type) throw new DefinitionsError('The type of a definition cannot change.', 422, 'envelope');
    await assertValidDefinition(input as DefinitionInput<T> & { [k: string]: unknown });
    const rec: DefinitionRecord<T> = {
      ...(cur as DefinitionRecord<T>),
      name: input.name,
      tags: input.tags ?? [],
      schemaVersion: input.schemaVersion ?? cur.schemaVersion,
      visibility: input.visibility ?? cur.visibility,
      version: cur.version + 1,
      updatedAt: this.now(),
      body: input.body,
    };
    if (input.description !== undefined) rec.description = input.description;
    return (await this.write(rec as DefinitionRecord, 'updated')) as DefinitionRecord<T>;
  }

  async remove(id: string, version?: number): Promise<void> {
    const cur = await this.mustRead(id);
    if (version !== undefined && cur.version !== version) throw new DefinitionsError('Version conflict.', 412);
    const db = await this.db();
    const tx = db.transaction(DEFS, 'readwrite');
    tx.objectStore(DEFS).put({ ...cur, deletedAt: this.now() });
    await txDone(tx);
  }

  async duplicate(id: string, name?: string): Promise<DefinitionRecord> {
    const cur = await this.mustRead(id);
    const input: DefinitionInput = { type: cur.type, name: name ?? `${cur.name} (copy)`, tags: cur.tags, schemaVersion: cur.schemaVersion, body: structuredClone(cur.body) };
    if (cur.description) input.description = cur.description;
    const created = await this.create(input);
    return created;
  }

  async versions(id: string): Promise<VersionInfo[]> {
    await this.mustRead(id);
    const db = await this.db();
    const all = (await req(db.transaction(VERSIONS).objectStore(VERSIONS).index('byId').getAll(id))) as StoredVersion[];
    return all
      .sort((a, b) => b.version - a.version)
      .map(({ id: _id, body: _b, ...v }) => v);
  }

  async getVersion(id: string, version: number): Promise<VersionInfo> {
    const db = await this.db();
    const v = (await req(db.transaction(VERSIONS).objectStore(VERSIONS).get([id, version]))) as StoredVersion | undefined;
    if (!v) throw new DefinitionsError('Version not found.', 404);
    const { id: _id, ...rest } = v;
    return rest;
  }

  async restore(id: string, version: number): Promise<DefinitionRecord> {
    const cur = await this.mustRead(id);
    const v = await this.getVersion(id, version);
    const rec: DefinitionRecord = {
      ...cur,
      name: v.name,
      tags: v.tags,
      schemaVersion: v.schemaVersion,
      version: cur.version + 1,
      updatedAt: this.now(),
      body: v.body,
    };
    return this.write(rec, `restored:${version}`);
  }

  async exportOne(id: string): Promise<DefinitionEnvelope> {
    const d = await this.mustRead(id);
    const env: DefinitionEnvelope = {
      format: 'chartmaker.definition',
      formatVersion: 1,
      type: d.type,
      name: d.name,
      tags: d.tags,
      schemaVersion: d.schemaVersion,
      body: d.body,
      exportedAt: this.now(),
      exportedBy: LOCAL_USER.id,
      source: { id: d.id, version: d.version, ownerId: d.owner ?? LOCAL_USER.id },
    };
    if (d.description) env.description = d.description;
    return env;
  }

  async importMany(input: DefinitionEnvelope | DefinitionEnvelope[] | DefinitionBundle): Promise<DefinitionRecord[]> {
    const list = envelopesOf(input);
    const bad = list
      .map((e, index) => ({ index, ok: !!e && typeof e.type === 'string' && typeof e.name === 'string' && e.name.trim() !== '' && typeof e.body === 'object' && e.body !== null }))
      .filter((x) => !x.ok);
    if (bad.length) {
      throw new DefinitionsError(
        `Import rejected: ${bad.length} item(s) are missing type, name or body.`,
        422,
        'envelope',
        bad.map((b) => ({ path: `$[${b.index}]`, message: 'type, name and body are required' })),
      );
    }
    // Validate every item before writing any (an import is all or nothing).
    for (const [i, e] of list.entries()) await assertValidDefinition({ type: e.type, name: e.name, body: e.body, ...(e.tags ? { tags: e.tags } : {}) }, i);
    const out: DefinitionRecord[] = [];
    for (const e of list) {
      const input: DefinitionInput = { type: e.type, name: e.name, tags: e.tags ?? [], schemaVersion: e.schemaVersion ?? 1, body: e.body };
      if (e.description) input.description = e.description;
      out.push(await this.create(input));
    }
    return out;
  }

  private async patch(id: string, fn: (d: DefinitionRecord) => DefinitionRecord, kind: string): Promise<DefinitionRecord> {
    const cur = await this.mustRead(id);
    return this.write({ ...fn(cur), version: cur.version + 1, updatedAt: this.now() }, kind);
  }

  publish(id: string): Promise<DefinitionRecord> {
    return this.patch(id, (d) => ({ ...d, visibility: 'team' }), 'published');
  }

  unpublish(id: string): Promise<DefinitionRecord> {
    return this.patch(id, (d) => ({ ...d, visibility: 'private', isTeamDefault: false }), 'unpublished');
  }

  async setDefault(id: string): Promise<DefinitionRecord> {
    const cur = await this.mustRead(id);
    const others = await this.list({ type: cur.type, isTeamDefault: true, includeBody: true, pageSize: 200 });
    for (const o of others.items) if (o.id !== id) await this.patch(o.id, (d) => ({ ...d, isTeamDefault: false }), 'clearedDefault');
    return this.patch(id, (d) => ({ ...d, visibility: 'team', isTeamDefault: true }), 'setDefault');
  }

  clearDefault(id: string): Promise<DefinitionRecord> {
    return this.patch(id, (d) => ({ ...d, isTeamDefault: false }), 'clearedDefault');
  }
}
