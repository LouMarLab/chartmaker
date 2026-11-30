/**
 * Client-side mirror of the backend's row-data heuristic (`server/src/Chartmaker.Api/Validation/RowDataGuard.cs`).
 * Definitions describe *how* to show data; they never need thousands of same-shaped records, long
 * numeric series or raw dataset columns. Same rule ids and default thresholds as the backend, so the
 * UI can refuse a save before the request is made.
 *
 * @packageDocumentation
 */

/** Thresholds (defaults = backend `RowDataOptions`). */
export interface RowDataOptions {
  /** Array with more than this many objects sharing one key set (default 500). */
  maxHomogeneousObjects: number;
  /** Array with more than this many objects of any shape (default 1,000). */
  maxObjectsPerArray: number;
  /** Array with more than this many equally long arrays (length ≥ 2) – rows as arrays (default 500). */
  maxHomogeneousArrays: number;
  /** Array with more than this many numbers (default 5,000). */
  maxNumericArrayLength: number;
  /** Array with more than this many strings (default 5,000). */
  maxStringArrayLength: number;
  /** Whole body: more than this many objects (with ≥ `minKeysForShapeCount` keys) sharing a key set (default 2,500). */
  maxSameShapeObjectsInDocument: number;
  /** Minimum keys for an object to count towards the document-wide shape rule (default 4). */
  minKeysForShapeCount: number;
  /** More than this many record-like objects (raw dataset column names) (default 50). */
  maxRecordLikeObjects: number;
  /** An object is record-like with at least this many suspicious keys (default 2). */
  minSuspiciousKeysPerRecord: number;
  /** Raw dataset column names (compared lower-case, letters and digits only). */
  suspiciousKeys: readonly string[];
  /** Maximum nesting depth (default 64). */
  maxDepth: number;
}

/** Raw column names of the P6 exports and the PSR extract (the backend's built-in list). */
export const DEFAULT_SUSPICIOUS_KEYS: readonly string[] = [
  'taskrsrc_id',
  'task_id',
  'rsrc_id',
  'proj_id',
  'proj_short_name',
  'task_code',
  'task_name',
  'target_qty',
  'act_reg_qty',
  'act_ot_qty',
  'remain_qty',
  'total_float_hr_cnt',
  'week_hr_cnt',
  'last_recalc_date',
  'Activity ID',
  'Activity Name',
  'Activity Type',
  'Budget Hrs',
  'Actual Hrs',
  'Remaining Hrs',
  'Planned Start',
  'Planned Finish',
  'Actual Start',
  'Actual Finish',
  'Remaining Start',
  'Remaining Finish',
  'Early Start',
  'Early Finish',
  'Late Finish',
  'Total Float Hrs',
  'Calendar Hrs/Week',
  'Resource ID',
  'Period Name',
  'Period Start',
  'Period End',
  'Activities Worked',
  'Project Group',
  'Report Week',
  'Report Date',
  'Ship Name',
  'Category No',
  'Group No',
  'Class Basis',
  'Overall Actual',
  'Overall Progress',
  'Overall Prod %',
  'Period Actual',
  'Period Progress',
  'Period Prod %',
];

/** Default thresholds, identical to the backend. */
export const DEFAULT_ROW_DATA_OPTIONS: Readonly<RowDataOptions> = {
  maxHomogeneousObjects: 500,
  maxObjectsPerArray: 1000,
  maxHomogeneousArrays: 500,
  maxNumericArrayLength: 5000,
  maxStringArrayLength: 5000,
  maxSameShapeObjectsInDocument: 2500,
  minKeysForShapeCount: 4,
  maxRecordLikeObjects: 50,
  minSuspiciousKeysPerRecord: 2,
  suspiciousKeys: DEFAULT_SUSPICIOUS_KEYS,
  maxDepth: 64,
};

/** Rule ids (same strings as the backend). */
export type RowDataRule =
  | 'homogeneousObjects'
  | 'objectsPerArray'
  | 'homogeneousArrays'
  | 'numericArray'
  | 'stringArray'
  | 'sameShapeObjects'
  | 'datasetColumns'
  | 'depth';

/** One reason a body looks like row data (structure only – never values). */
export interface RowDataFinding {
  /** Rule id. */
  rule: RowDataRule;
  /** JSONPath-like location (`$.items[3].data`). */
  path: string;
  /** Measured count. */
  count: number;
  /** Threshold exceeded. */
  limit: number;
  /** Explanation. */
  message: string;
}

const MAX_FINDINGS = 20;

/** Lower-cases and keeps letters and digits only (`"Period Actual"` → `periodactual`). */
function normalizeKey(key: string): string {
  return key.toLowerCase().replace(/[^\p{L}\p{N}]/gu, '');
}

function isWeekColumn(key: string): boolean {
  const m = /^(week|wk|w)(\d{1,2})$/.exec(key);
  return m !== null;
}

function childPath(parent: string, name: string): string {
  return /^[A-Za-z_][A-Za-z0-9_]*$/.test(name)
    ? `${parent}.${name}`
    : `${parent}['${name.replace(/'/g, "\\'")}']`;
}

function isPlainObject(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

/**
 * Inspects a definition body and returns every row-data rule it violates (empty = looks like a definition).
 * Pure and deterministic.
 */
export function inspectRowData(
  body: unknown,
  options: Partial<RowDataOptions> = {},
): RowDataFinding[] {
  const o: RowDataOptions = { ...DEFAULT_ROW_DATA_OPTIONS, ...options };
  const suspicious = new Set(o.suspiciousKeys.map(normalizeKey).filter((k) => k.length > 0));
  const findings: RowDataFinding[] = [];
  const add = (f: RowDataFinding): void => {
    if (findings.length < MAX_FINDINGS) findings.push(f);
  };
  const shapeCounts = new Map<string, number>();
  const shapeFirstPath = new Map<string, string>();
  let recordLike = 0;
  let recordLikeFirstPath: string | undefined;
  let depthReported = false;
  const smallestLimit = Math.min(
    o.maxHomogeneousObjects,
    o.maxObjectsPerArray,
    o.maxHomogeneousArrays,
    o.maxNumericArrayLength,
    o.maxStringArrayLength,
  );

  const inspectObject = (obj: Record<string, unknown>, path: string): void => {
    const names = Object.keys(obj);
    let suspiciousCount = 0;
    let weekColumns = 0;
    let hasPlan = false;
    let hasActual = false;
    let hasWeek = false;
    for (const name of names) {
      const key = normalizeKey(name);
      if (suspicious.has(key)) suspiciousCount++;
      hasPlan ||= key.includes('plan');
      hasActual ||= key.includes('actual');
      hasWeek ||= key.includes('week') || key.includes('period');
      if (isWeekColumn(key)) weekColumns++;
    }
    if (
      suspiciousCount >= o.minSuspiciousKeysPerRecord ||
      (hasPlan && hasActual && hasWeek) ||
      weekColumns >= 10
    ) {
      recordLike++;
      recordLikeFirstPath ??= path;
    }
    if (names.length >= o.minKeysForShapeCount) {
      const signature = [...names].sort().join('\u001f');
      shapeCounts.set(signature, (shapeCounts.get(signature) ?? 0) + 1);
      if (!shapeFirstPath.has(signature)) shapeFirstPath.set(signature, path);
    }
  };

  /** Returns false when the array was flagged (do not descend). */
  const inspectArray = (arr: unknown[], path: string): boolean => {
    if (arr.length <= smallestLimit) return true;
    let numbers = 0;
    let strings = 0;
    let objects = 0;
    const objectShapes = new Map<string, number>();
    const arrayLengths = new Map<number, number>();
    for (const item of arr) {
      if (typeof item === 'number') numbers++;
      else if (typeof item === 'string') strings++;
      else if (Array.isArray(item))
        arrayLengths.set(item.length, (arrayLengths.get(item.length) ?? 0) + 1);
      else if (isPlainObject(item)) {
        objects++;
        const sig = Object.keys(item).sort().join('\u001f');
        objectShapes.set(sig, (objectShapes.get(sig) ?? 0) + 1);
      }
    }
    let flagged = false;
    const maxShape = Math.max(0, ...objectShapes.values());
    if (maxShape > o.maxHomogeneousObjects) {
      flagged = true;
      add({
        rule: 'homogeneousObjects',
        path,
        count: maxShape,
        limit: o.maxHomogeneousObjects,
        message: `Array at ${path} holds ${maxShape} objects with the same keys (limit ${o.maxHomogeneousObjects}); this looks like table rows.`,
      });
    } else if (objects > o.maxObjectsPerArray) {
      flagged = true;
      add({
        rule: 'objectsPerArray',
        path,
        count: objects,
        limit: o.maxObjectsPerArray,
        message: `Array at ${path} holds ${objects} objects (limit ${o.maxObjectsPerArray}); this looks like table rows.`,
      });
    }
    let maxRows = 0;
    for (const [len, n] of arrayLengths) if (len >= 2 && n > maxRows) maxRows = n;
    if (maxRows > o.maxHomogeneousArrays) {
      flagged = true;
      add({
        rule: 'homogeneousArrays',
        path,
        count: maxRows,
        limit: o.maxHomogeneousArrays,
        message: `Array at ${path} holds ${maxRows} equally long arrays (limit ${o.maxHomogeneousArrays}); this looks like table rows.`,
      });
    }
    if (numbers > o.maxNumericArrayLength) {
      flagged = true;
      add({
        rule: 'numericArray',
        path,
        count: numbers,
        limit: o.maxNumericArrayLength,
        message: `Array at ${path} holds ${numbers} numbers (limit ${o.maxNumericArrayLength}); this looks like a data column.`,
      });
    }
    if (strings > o.maxStringArrayLength) {
      flagged = true;
      add({
        rule: 'stringArray',
        path,
        count: strings,
        limit: o.maxStringArrayLength,
        message: `Array at ${path} holds ${strings} strings (limit ${o.maxStringArrayLength}); this looks like a data column.`,
      });
    }
    return !flagged;
  };

  const walk = (value: unknown, path: string, depth: number): void => {
    if (findings.length >= MAX_FINDINGS) return;
    if (depth > o.maxDepth) {
      if (!depthReported) {
        depthReported = true;
        add({
          rule: 'depth',
          path,
          count: depth,
          limit: o.maxDepth,
          message: `The body is nested deeper than ${o.maxDepth} levels.`,
        });
      }
      return;
    }
    if (Array.isArray(value)) {
      if (inspectArray(value, path))
        value.forEach((item, i) => walk(item, `${path}[${i}]`, depth + 1));
    } else if (isPlainObject(value)) {
      inspectObject(value, path);
      for (const [k, v] of Object.entries(value)) walk(v, childPath(path, k), depth + 1);
    }
  };

  walk(body, '$', 0);

  for (const [signature, count] of shapeCounts) {
    if (count > o.maxSameShapeObjectsInDocument) {
      const keys = signature.split('\u001f').length;
      add({
        rule: 'sameShapeObjects',
        path: shapeFirstPath.get(signature) ?? '$',
        count,
        limit: o.maxSameShapeObjectsInDocument,
        message: `${count} objects in the body share the same ${keys} keys (limit ${o.maxSameShapeObjectsInDocument}); this looks like table rows.`,
      });
    }
  }
  if (recordLike > o.maxRecordLikeObjects) {
    add({
      rule: 'datasetColumns',
      path: recordLikeFirstPath ?? '$',
      count: recordLike,
      limit: o.maxRecordLikeObjects,
      message: `${recordLike} objects carry raw dataset columns (limit ${o.maxRecordLikeObjects}). Uploaded data must stay in the browser.`,
    });
  }
  return findings;
}

/**
 * `true` when the body looks like data rows rather than a definition – e.g. an array of more than 500
 * same-key objects or more than 5,000 numbers (backend heuristic, ADR-0004).
 */
export function looksLikeRowData(body: unknown, options: Partial<RowDataOptions> = {}): boolean {
  return inspectRowData(body, options).length > 0;
}
