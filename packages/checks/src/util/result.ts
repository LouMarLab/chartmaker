/**
 * Builders for findings and check results, and typed threshold accessors.
 *
 * @packageDocumentation
 */
import type {
  CheckDefinition,
  CheckResult,
  CheckSeverity,
  CheckSeverityOrOk,
  EntityKind,
  Finding,
  FilterClause,
  Scalar,
  SourceRef,
  ThresholdValue,
} from '@chartmaker/contracts';
import { SEVERITY_ORDER } from '@chartmaker/contracts';
import type { ThresholdMap } from '../types';

/** Maximum source references kept per finding. */
export const MAX_SOURCE_REFS = 50;

/** Input of {@link makeFinding}. */
export interface FindingInput {
  /** Entity key (team code, `610!G37:G38`, taskrsrc_id …). */
  key: string;
  /** Entity kind (defaults to the check's entity kind). */
  kind?: EntityKind;
  /** Display label. */
  label?: string;
  /** Severity. */
  severity: CheckSeverity;
  /** Plain-language message naming the rule, numbers and thresholds. */
  message: string;
  /** Named values. */
  values?: Record<string, Scalar>;
  /** Hours involved (impact ranking). */
  hours?: number;
  /** Source cells/rows. */
  sourceRefs?: readonly SourceRef[];
  /** Filter clauses isolating the finding for "Show me". */
  filter?: FilterClause[];
  /** Chart preset (defaults to the check's preset). */
  chartPresetId?: string;
  /** Dataset to open "Show me" on. */
  datasetId?: string;
}

/** Builds a {@link Finding} for a check. */
export function makeFinding(
  def: CheckDefinition,
  thresholds: ThresholdMap,
  f: FindingInput,
): Finding {
  const out: Finding = {
    id: `${def.id}:${f.datasetId ? `${f.datasetId}:` : ''}${f.key}`,
    checkId: def.id,
    entity: { kind: f.kind ?? def.entity, key: f.key, ...(f.label ? { label: f.label } : {}) },
    severity: f.severity,
    message: f.message,
    values: f.values ?? {},
    thresholdsUsed: { ...thresholds },
    sourceRefs: (f.sourceRefs ?? []).slice(0, MAX_SOURCE_REFS),
    showMe: {
      chartPresetId: f.chartPresetId ?? def.showMeChartPresetId,
      filter: f.filter ?? [],
      ...(f.datasetId ? { datasetId: f.datasetId } : {}),
    },
  };
  if (f.hours !== undefined && Number.isFinite(f.hours)) out.hours = f.hours;
  return out;
}

/** Highest severity of a list of findings, or `ok`. */
export function highestSeverity(
  findings: readonly { severity: CheckSeverityOrOk }[],
): CheckSeverityOrOk {
  let best = 0;
  for (const f of findings) best = Math.max(best, SEVERITY_ORDER.indexOf(f.severity));
  return SEVERITY_ORDER[best]!;
}

/** Options of {@link makeResult}. */
export interface ResultOptions {
  /** Datasets covered. */
  datasetIds: string[];
  /** Extra counts (merged over `findings`). */
  counts?: Record<string, number>;
  /** Headline value. */
  value?: Scalar;
  /** Summary sentence. */
  summary?: string;
  /** Overrides the computed severity (RB checks report `ok`/`info`/`high` from the status text). */
  severity?: CheckSeverityOrOk;
}

/** Builds a {@link CheckResult} from findings. */
export function makeResult(
  def: CheckDefinition,
  thresholds: ThresholdMap,
  findings: Finding[],
  opts: ResultOptions,
): CheckResult {
  const severity = opts.severity ?? highestSeverity(findings);
  let hours = 0;
  for (const f of findings) hours += Math.abs(f.hours ?? 0);
  const res: CheckResult = {
    checkId: def.id,
    datasetIds: opts.datasetIds,
    status:
      findings.length > 0 || (opts.severity !== undefined && opts.severity !== 'ok')
        ? 'finding'
        : 'ok',
    severity,
    counts: { findings: findings.length, ...(opts.counts ?? {}) },
    hoursInvolved: hours,
    findings,
    thresholdsUsed: { ...thresholds },
  };
  if (opts.value !== undefined) res.value = opts.value;
  if (opts.summary !== undefined) res.summary = opts.summary;
  return res;
}

/** A `not-enough-data` result with a plain reason (never an error). */
export function notEnoughData(
  def: CheckDefinition,
  thresholds: ThresholdMap,
  reason: string,
  datasetIds: string[] = [],
): CheckResult {
  return {
    checkId: def.id,
    datasetIds,
    status: 'not-enough-data',
    severity: 'ok',
    counts: { findings: 0 },
    hoursInvolved: 0,
    findings: [],
    thresholdsUsed: { ...thresholds },
    summary: `Not enough data: ${reason}.`,
    notRunReason: reason,
  };
}

/** Numeric threshold (falls back to `fallback` when missing or not numeric). */
export function numT(t: ThresholdMap, key: string, fallback = 0): number {
  const v = t[key];
  if (typeof v === 'number') return v;
  if (typeof v === 'string' && v.trim() !== '' && Number.isFinite(Number(v))) return Number(v);
  return fallback;
}

/** Text threshold. */
export function textT(t: ThresholdMap, key: string, fallback = ''): string {
  const v = t[key];
  return typeof v === 'string' ? v : v === undefined ? fallback : String(v);
}

/** List threshold (a single text value is split on commas). */
export function listT(t: ThresholdMap, key: string, fallback: string[] = []): string[] {
  const v = t[key];
  if (Array.isArray(v)) return v.map((x) => String(x).trim()).filter((x) => x !== '');
  if (typeof v === 'string')
    return v
      .split(',')
      .map((x) => x.trim())
      .filter((x) => x !== '');
  if (typeof v === 'number') return [String(v)];
  return fallback;
}

/** Week-list threshold as numbers (`['14','36']` → `[14, 36]`). */
export function weekListT(t: ThresholdMap, key: string): number[] {
  return listT(t, key)
    .map((x) => Number(x.replace(/^W/i, '')))
    .filter((n) => Number.isInteger(n) && n > 0);
}

/** A values-include filter clause with a deterministic id. */
export function valuesClause(field: string, values: Scalar[]): FilterClause {
  return {
    id: `${field}=${values.map(String).join(',')}`,
    kind: 'values',
    field,
    mode: 'include',
    values,
  };
}

/** Threshold value as display text (`['693','697']` → `693, 697`). */
export function thresholdText(v: ThresholdValue | undefined): string {
  if (Array.isArray(v)) return v.join(', ');
  return v === undefined ? '' : String(v);
}
