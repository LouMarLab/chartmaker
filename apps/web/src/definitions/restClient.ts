/**
 * REST client for the definitions backend (docs/BACKEND.md). Optimistic concurrency uses `If-Match: "<version>"`;
 * errors are RFC 9457 problem details mapped to `DefinitionsError`.
 */
import type { DefinitionBundle, DefinitionEnvelope, DefinitionType, Visibility } from '@chartmaker/contracts';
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

/** Definition as returned by the API (`DefinitionDto`). */
interface DefinitionDto {
  id: string;
  type: DefinitionType;
  name: string;
  description?: string | null;
  tags: string[];
  schemaVersion: number;
  ownerId: string;
  ownerName?: string;
  visibility: Visibility;
  isTeamDefault: boolean;
  version: number;
  createdAt: string;
  updatedAt: string;
  canEdit: boolean;
  body?: unknown;
}

/** Maps the API DTO to the app's record (contract envelope field names). */
export function fromDto<T = unknown>(d: DefinitionDto): DefinitionRecord<T> {
  const rec: DefinitionRecord<T> = {
    id: d.id,
    type: d.type,
    name: d.name,
    tags: d.tags ?? [],
    schemaVersion: d.schemaVersion ?? 1,
    visibility: d.visibility,
    version: d.version,
    owner: d.ownerId,
    createdAt: d.createdAt,
    updatedAt: d.updatedAt,
    isTeamDefault: d.isTeamDefault,
    canEdit: d.canEdit,
    body: d.body as T,
  };
  if (d.description) rec.description = d.description;
  if (d.ownerName) rec.ownerName = d.ownerName;
  return rec;
}

type FetchLike = (input: string, init?: RequestInit) => Promise<Response>;

/** The REST client. */
export class RestDefinitionsClient implements DefinitionsClient {
  readonly mode = 'remote' as const;

  constructor(
    private readonly baseUrl = '/api',
    private readonly fetchImpl: FetchLike = (i, init) => fetch(i, init),
  ) {}

  private async request<T>(method: string, path: string, body?: unknown, headers: Record<string, string> = {}): Promise<T> {
    let res: Response;
    try {
      const init: RequestInit = {
        method,
        credentials: 'same-origin',
        headers: { Accept: 'application/json', ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}), ...headers },
      };
      if (body !== undefined) init.body = JSON.stringify(body);
      res = await this.fetchImpl(`${this.baseUrl}${path}`, init);
    } catch (e) {
      throw new DefinitionsError(`Cannot reach the definitions server: ${e instanceof Error ? e.message : String(e)}`, 0);
    }
    if (res.status === 204) return undefined as T;
    const ct = res.headers.get('content-type') ?? '';
    const isJson = ct.includes('json');
    if (!res.ok) {
      let problem: { title?: string; detail?: string; kind?: string; errors?: { path?: string; message: string; rule?: string }[] } = {};
      if (isJson) {
        try {
          problem = (await res.json()) as typeof problem;
        } catch {
          // Body not JSON after all; keep the status text.
        }
      }
      throw new DefinitionsError(problem.detail ?? problem.title ?? `${res.status} ${res.statusText}`, res.status, problem.kind, problem.errors);
    }
    if (!isJson) {
      // A proxy or static host answered instead of the API (e.g. index.html): treat as unreachable.
      throw new DefinitionsError('The definitions server did not answer with JSON.', 0);
    }
    return (await res.json()) as T;
  }

  async me(): Promise<CurrentUser> {
    return this.request<CurrentUser>('GET', '/me');
  }

  async list(query: ListQuery = {}): Promise<ListResult> {
    const qs = new URLSearchParams();
    if (query.type) qs.set('type', Array.isArray(query.type) ? query.type.join(',') : query.type);
    if (query.q) qs.set('q', query.q);
    if (query.tag) qs.set('tag', query.tag);
    if (query.owner) qs.set('owner', query.owner);
    if (query.visibility) qs.set('visibility', query.visibility);
    if (query.isTeamDefault !== undefined) qs.set('isTeamDefault', String(query.isTeamDefault));
    if (query.page) qs.set('page', String(query.page));
    if (query.pageSize) qs.set('pageSize', String(query.pageSize));
    if (query.sort) qs.set('sort', query.sort);
    if (query.includeBody) qs.set('includeBody', 'true');
    const q = qs.toString();
    const res = await this.request<{ items: DefinitionDto[]; page: number; pageSize: number; total: number }>('GET', `/definitions${q ? `?${q}` : ''}`);
    return { ...res, items: res.items.map((d) => fromDto(d)) };
  }

  async get<T>(id: string): Promise<DefinitionRecord<T>> {
    return fromDto<T>(await this.request<DefinitionDto>('GET', `/definitions/${encodeURIComponent(id)}`));
  }

  async create<T>(input: DefinitionInput<T>): Promise<DefinitionRecord<T>> {
    return fromDto<T>(await this.request<DefinitionDto>('POST', '/definitions', input));
  }

  async update<T>(id: string, input: DefinitionInput<T>, version: number): Promise<DefinitionRecord<T>> {
    return fromDto<T>(
      await this.request<DefinitionDto>('PUT', `/definitions/${encodeURIComponent(id)}`, input, { 'If-Match': `"${version}"` }),
    );
  }

  async remove(id: string, version?: number): Promise<void> {
    await this.request<void>('DELETE', `/definitions/${encodeURIComponent(id)}`, undefined, version ? { 'If-Match': `"${version}"` } : {});
  }

  async duplicate(id: string, name?: string): Promise<DefinitionRecord> {
    return fromDto(await this.request<DefinitionDto>('POST', `/definitions/${encodeURIComponent(id)}/duplicate`, name ? { name } : {}));
  }

  async versions(id: string): Promise<VersionInfo[]> {
    return this.request<VersionInfo[]>('GET', `/definitions/${encodeURIComponent(id)}/versions`);
  }

  async getVersion(id: string, version: number): Promise<VersionInfo> {
    return this.request<VersionInfo>('GET', `/definitions/${encodeURIComponent(id)}/versions/${version}`);
  }

  async restore(id: string, version: number): Promise<DefinitionRecord> {
    return fromDto(await this.request<DefinitionDto>('POST', `/definitions/${encodeURIComponent(id)}/restore/${version}`));
  }

  async exportOne(id: string): Promise<DefinitionEnvelope> {
    return this.request<DefinitionEnvelope>('GET', `/definitions/${encodeURIComponent(id)}/export`);
  }

  async importMany(input: DefinitionEnvelope | DefinitionEnvelope[] | DefinitionBundle): Promise<DefinitionRecord[]> {
    const res = await this.request<{ items: DefinitionDto[] }>('POST', '/definitions/import', envelopesOf(input));
    return res.items.map((d) => fromDto(d));
  }

  private async action(id: string, name: string): Promise<DefinitionRecord> {
    return fromDto(await this.request<DefinitionDto>('POST', `/definitions/${encodeURIComponent(id)}/${name}`));
  }

  publish(id: string): Promise<DefinitionRecord> {
    return this.action(id, 'publish');
  }

  unpublish(id: string): Promise<DefinitionRecord> {
    return this.action(id, 'unpublish');
  }

  setDefault(id: string): Promise<DefinitionRecord> {
    return this.action(id, 'set-default');
  }

  clearDefault(id: string): Promise<DefinitionRecord> {
    return this.action(id, 'clear-default');
  }
}
