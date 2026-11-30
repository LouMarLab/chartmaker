/**
 * The definition envelope: the only thing the backend stores (no data rows, ever).
 * Bodies are validated against `packages/contracts/schemas/<type>.schema.json`.
 *
 * @packageDocumentation
 */
import type { Id, IsoDateTime } from '../common/primitives';

/** Kinds of saved definitions. Each has a body schema `schemas/<type>.schema.json`. */
export type DefinitionType =
  | 'chart'
  | 'template'
  | 'dashboard'
  | 'report'
  | 'filterSet'
  | 'checkProfile'
  | 'scenario'
  | 'teamMaster'
  | 'preferences'
  | 'theme'
  | 'style';

/** Every {@link DefinitionType} (the backend's allowed `type` values). */
export const DEFINITION_TYPES: readonly DefinitionType[] = [
  'chart',
  'template',
  'dashboard',
  'report',
  'filterSet',
  'checkProfile',
  'scenario',
  'teamMaster',
  'preferences',
  'theme',
  'style',
];

/** Who can see a definition: only its owner, or the whole team (publishing to team needs the team-admin role). */
export type Visibility = 'private' | 'team';

/** Where an exported definition came from (backend export files, `GET /api/definitions/{id}/export`). */
export interface DefinitionExportSource {
  /** Id of the exported definition (a GUID on the backend). */
  id: Id;
  /** Its version at export time. */
  version: number;
  /** Its owner's user id. */
  ownerId: string;
}

/**
 * A definition envelope, in one of two shapes that share this contract:
 *
 * - **stored** (API / local store): `id`, `visibility`, `version` are set by the store; `owner`,
 *   `createdAt`, `updatedAt` by the backend;
 * - **export file** (`*.chartmaker.json`, accepted by `POST /api/definitions/import` as one envelope, an
 *   array, or a bundle `{ format: 'chartmaker.definitions', definitions: [...] }`): `format`,
 *   `formatVersion`, `exportedAt`, `exportedBy`, `source` are set and the store fields are absent.
 *
 * Only `type`, `name` and `body` are required (the backend's import rule). `body` is type-specific
 * (see `DefinitionBodyMap`) and validated against `schemas/<type>.schema.json`. `schemaVersion` is the
 * body schema version used to migrate old bodies (default 1).
 */
export interface DefinitionEnvelope<TBody = unknown> {
  /** Export-file marker; always `chartmaker.definition` when present. */
  format?: 'chartmaker.definition';
  /**
   * Export-file format version (1).
   *
   * @minimum 1
   */
  formatVersion?: number;
  /** Id (assigned by the backend or the local store; built-ins use `builtin:<name>`). Absent in export files. */
  id?: Id;
  /** Definition type. */
  type: DefinitionType;
  /**
   * Display name.
   *
   * @minLength 1
   * @maxLength 200
   */
  name: string;
  /**
   * Optional description.
   *
   * @maxLength 4000
   */
  description?: string;
  /** Tags for search. */
  tags?: string[];
  /**
   * Body schema version (default 1).
   *
   * @minimum 1
   */
  schemaVersion?: number;
  /** Type-specific body. */
  body: TBody;
  /** Owner user id (set by the backend from `ICurrentUser`). */
  owner?: string;
  /** Visibility (default `private`). */
  visibility?: Visibility;
  /**
   * Revision number, starting at 1 (stored envelopes).
   *
   * @minimum 1
   */
  version?: number;
  /** Creation time (backend clock). */
  createdAt?: IsoDateTime;
  /** Last update time (backend clock). */
  updatedAt?: IsoDateTime;
  /** Export time (export files). */
  exportedAt?: IsoDateTime;
  /** Exporting user id (export files). */
  exportedBy?: string;
  /** Origin of an exported definition (export files). */
  source?: DefinitionExportSource;
}

/**
 * A stored definition: the envelope with the store-assigned fields present.
 */
export type StoredDefinition<TBody = unknown> = DefinitionEnvelope<TBody> & {
  /** Id. */
  id: Id;
  /** Tags. */
  tags: string[];
  /** Body schema version. */
  schemaVersion: number;
  /** Visibility. */
  visibility: Visibility;
  /** Revision number. */
  version: number;
};

/** Marker of an export bundle (`POST /api/definitions/import` also accepts this). */
export interface DefinitionBundle {
  /** Always `chartmaker.definitions`. */
  format: 'chartmaker.definitions';
  /** The envelopes. */
  definitions: DefinitionEnvelope[];
}

/** An untyped definition body: any JSON object (its type schema validates it separately). */
export type DefinitionBodyObject = Record<string, unknown>;

/**
 * The envelope with an untyped body – the shape `definition-envelope.schema.json` validates.
 *
 * @schemaFile definition-envelope
 */
export type AnyDefinitionEnvelope = DefinitionEnvelope<DefinitionBodyObject>;

/** Current body schema version for every type (bump when a body shape changes incompatibly). */
export const CURRENT_SCHEMA_VERSION = 1;

/**
 * Body size limits enforced by the backend (bytes of UTF-8 JSON), mirroring ADR-0004:
 * 512 KB by default, 2 MB for dashboards and reports.
 */
export const DEFINITION_SIZE_LIMITS: Readonly<Record<DefinitionType, number>> = {
  chart: 512 * 1024,
  template: 2 * 1024 * 1024,
  dashboard: 2 * 1024 * 1024,
  report: 2 * 1024 * 1024,
  filterSet: 512 * 1024,
  checkProfile: 512 * 1024,
  scenario: 512 * 1024,
  teamMaster: 512 * 1024,
  preferences: 512 * 1024,
  theme: 512 * 1024,
  style: 512 * 1024,
};
