/**
 * The definitions client interface, shared by the REST client (`/api/definitions`, docs/BACKEND.md) and the local
 * IndexedDB fallback used when the backend is unreachable. Only definitions are stored – never data rows.
 */
import type {
  DefinitionBundle,
  DefinitionEnvelope,
  DefinitionType,
  StoredDefinition,
  Visibility,
} from '@chartmaker/contracts';

/** A stored definition as the app sees it (envelope + backend extras). */
export type DefinitionRecord<TBody = unknown> = StoredDefinition<TBody> & {
  /** Owner display name. */
  ownerName?: string;
  /** Team default for its type. */
  isTeamDefault?: boolean;
  /** The current user may modify it. */
  canEdit?: boolean;
};

/** List / search parameters (`GET /api/definitions`). */
export interface ListQuery {
  type?: DefinitionType | DefinitionType[];
  q?: string;
  tag?: string;
  owner?: 'me' | 'all';
  visibility?: Visibility;
  isTeamDefault?: boolean;
  page?: number;
  pageSize?: number;
  /** `name`, `type`, `createdAt`, `updatedAt`, `-` prefix = descending (default `-updatedAt`). */
  sort?: string;
  includeBody?: boolean;
}

/** A page of definitions. */
export interface ListResult {
  items: DefinitionRecord[];
  page: number;
  pageSize: number;
  total: number;
}

/** Body of create / update. */
export interface DefinitionInput<TBody = unknown> {
  type: DefinitionType;
  name: string;
  description?: string;
  tags?: string[];
  schemaVersion?: number;
  visibility?: Visibility;
  body: TBody;
}

/** One entry of a definition's history. */
export interface VersionInfo {
  version: number;
  name: string;
  description?: string | null;
  tags: string[];
  schemaVersion: number;
  visibility: Visibility;
  changeKind: string;
  changedBy: string;
  changedByName: string;
  changedAt: string;
  body?: unknown;
}

/** `GET /api/me`. */
export interface CurrentUser {
  id: string;
  displayName: string;
  email?: string | null;
  isTeamAdmin: boolean;
  roles: string[];
  authenticationType?: string | null;
}

/** Error from the definitions store, with the HTTP-like status and validation details. */
export class DefinitionsError extends Error {
  constructor(
    message: string,
    /** HTTP status (404 not found, 409/412 version conflict, 422 validation, 0 network). */
    readonly status: number,
    /** Validation kind (`body`, `size`, `rowData`, `schema`, `envelope`). */
    readonly kind?: string,
    /** Validation errors. */
    readonly errors?: { path?: string; message: string; rule?: string }[],
  ) {
    super(message);
    this.name = 'DefinitionsError';
  }

  /** True for optimistic-concurrency conflicts (someone saved a newer version). */
  get isConflict(): boolean {
    return this.status === 409 || this.status === 412;
  }
}

/** The definitions client. */
export interface DefinitionsClient {
  /** `remote` = backend API; `local` = IndexedDB in this browser. */
  readonly mode: 'remote' | 'local';
  me(): Promise<CurrentUser>;
  list(query?: ListQuery): Promise<ListResult>;
  get<TBody = unknown>(id: string): Promise<DefinitionRecord<TBody>>;
  create<TBody = unknown>(input: DefinitionInput<TBody>): Promise<DefinitionRecord<TBody>>;
  /** Full replace; `version` is the version being replaced (sent as `If-Match`). */
  update<TBody = unknown>(id: string, input: DefinitionInput<TBody>, version: number): Promise<DefinitionRecord<TBody>>;
  remove(id: string, version?: number): Promise<void>;
  duplicate(id: string, name?: string): Promise<DefinitionRecord>;
  versions(id: string): Promise<VersionInfo[]>;
  getVersion(id: string, version: number): Promise<VersionInfo>;
  restore(id: string, version: number): Promise<DefinitionRecord>;
  exportOne(id: string): Promise<DefinitionEnvelope>;
  importMany(input: DefinitionEnvelope | DefinitionEnvelope[] | DefinitionBundle): Promise<DefinitionRecord[]>;
  publish(id: string): Promise<DefinitionRecord>;
  unpublish(id: string): Promise<DefinitionRecord>;
  setDefault(id: string): Promise<DefinitionRecord>;
  clearDefault(id: string): Promise<DefinitionRecord>;
}

/** Normalises the three import shapes to a list. */
export function envelopesOf(input: DefinitionEnvelope | DefinitionEnvelope[] | DefinitionBundle): DefinitionEnvelope[] {
  if (Array.isArray(input)) return input;
  if ((input as DefinitionBundle).format === 'chartmaker.definitions') return (input as DefinitionBundle).definitions;
  return [input as DefinitionEnvelope];
}
