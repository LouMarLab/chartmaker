/**
 * `validateDefinition` – the one piece of runtime logic in contracts: envelope schema, body schema
 * for the envelope's type, size limit and the row-data heuristic, i.e. the same gate the backend applies.
 *
 * @packageDocumentation
 */
import { Ajv, type ErrorObject, type ValidateFunction } from 'ajv';
import {
  DEFINITION_SIZE_LIMITS,
  DEFINITION_TYPES,
  type DefinitionType,
} from '../definitions/envelope';
import { BODY_SCHEMAS, ENVELOPE_SCHEMA } from './schemas';
import { inspectRowData, type RowDataFinding, type RowDataOptions } from './row-data';
import { findEmbeddedPictures } from './pictures';

/** Which gate produced an issue. */
export type ValidationIssueKind = 'envelope' | 'schema' | 'size' | 'rowData' | 'picture';

/** One validation problem. */
export interface ValidationIssue {
  /** Gate. */
  kind: ValidationIssueKind;
  /** JSON pointer / JSONPath-like location (`/body/items/0/x`, `$.items`). */
  path: string;
  /** Message. */
  message: string;
}

/** Result of {@link validateDefinition}. */
export interface ValidationResult {
  /** `true` when there are no issues. */
  ok: boolean;
  /** Issues, envelope first. */
  issues: ValidationIssue[];
  /** Row-data findings (also listed in `issues`). */
  rowData: RowDataFinding[];
  /** UTF-8 size of the body JSON in bytes. */
  bodyBytes: number;
}

/** Options for {@link validateDefinition}. */
export interface ValidateDefinitionOptions {
  /** Override size limits per type. */
  sizeLimits?: Partial<Record<DefinitionType, number>>;
  /** Override row-data thresholds. */
  rowData?: Partial<RowDataOptions>;
}

let ajv: Ajv | undefined;
const compiled = new Map<string, ValidateFunction>();

function validator(key: string, schema: object): ValidateFunction {
  let fn = compiled.get(key);
  if (!fn) {
    ajv ??= new Ajv({ allErrors: true, strict: false });
    fn = ajv.compile(schema);
    compiled.set(key, fn);
  }
  return fn;
}

function toIssues(
  kind: ValidationIssueKind,
  prefix: string,
  errors: ErrorObject[] | null | undefined,
): ValidationIssue[] {
  return (errors ?? []).slice(0, 50).map((e) => ({
    kind,
    path: `${prefix}${e.instancePath}` || '/',
    message:
      e.keyword === 'additionalProperties'
        ? `${e.message ?? 'invalid'}: ${String((e.params as { additionalProperty?: unknown }).additionalProperty)}`
        : (e.message ?? 'invalid'),
  }));
}

function isDefinitionType(v: unknown): v is DefinitionType {
  return typeof v === 'string' && (DEFINITION_TYPES as readonly string[]).includes(v);
}

/**
 * Validates a definition envelope (stored or export-file shape) and its body:
 * 1. `definition-envelope.schema.json`; 2. `<type>.schema.json` for the body; 3. body size limit
 * (`DEFINITION_SIZE_LIMITS`); 4. `looksLikeRowData`; 5. no embedded pictures (A-150). Never throws for bad input.
 */
export function validateDefinition(
  envelope: unknown,
  options: ValidateDefinitionOptions = {},
): ValidationResult {
  const issues: ValidationIssue[] = [];
  const envValid = validator('definition-envelope', ENVELOPE_SCHEMA)(envelope);
  if (!envValid)
    issues.push(
      ...toIssues('envelope', '', validator('definition-envelope', ENVELOPE_SCHEMA).errors),
    );

  const env = (typeof envelope === 'object' && envelope !== null ? envelope : {}) as {
    type?: unknown;
    body?: unknown;
  };
  const body = env.body;
  let bodyBytes = 0;
  let rowData: RowDataFinding[] = [];
  if (body !== undefined) {
    bodyBytes = new TextEncoder().encode(JSON.stringify(body)).length;
    if (isDefinitionType(env.type)) {
      const fn = validator(env.type, BODY_SCHEMAS[env.type]);
      if (!fn(body)) issues.push(...toIssues('schema', '/body', fn.errors));
      const limit = options.sizeLimits?.[env.type] ?? DEFINITION_SIZE_LIMITS[env.type];
      if (bodyBytes > limit) {
        issues.push({
          kind: 'size',
          path: '/body',
          message: `Body is ${bodyBytes} bytes; the limit for ${env.type} is ${limit}.`,
        });
      }
    }
    rowData = inspectRowData(body, options.rowData);
    for (const f of rowData) issues.push({ kind: 'rowData', path: f.path, message: f.message });
    for (const f of findEmbeddedPictures(body)) issues.push({ kind: 'picture', path: f.path, message: f.message });
  }
  return { ok: issues.length === 0, issues, rowData, bodyBytes };
}
