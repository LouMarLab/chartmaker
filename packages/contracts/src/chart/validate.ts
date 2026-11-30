/**
 * Validation and migration helpers for chart specs.
 *
 * @packageDocumentation
 */
import Ajv from 'ajv';
import type { ErrorObject, ValidateFunction } from 'ajv';
import { chartSpecSchema } from './schema.js';
import { CHART_SPEC_VERSION } from './spec.js';
import type { ChartSpec } from './spec.js';

/** One validation problem (JSON pointer + message). */
export interface SpecValidationIssue {
  path: string;
  message: string;
}

/** Result of {@link validateChartSpec}. */
export type SpecValidationResult = { valid: true; spec: ChartSpec } | { valid: false; issues: SpecValidationIssue[] };

let compiled: ValidateFunction | undefined;

function validator(): ValidateFunction {
  if (!compiled) {
    const ajv = new Ajv({ allErrors: true, strict: true, allowUnionTypes: true });
    compiled = ajv.compile(chartSpecSchema);
  }
  return compiled;
}

function toIssue(e: ErrorObject): SpecValidationIssue {
  const extra = e.keyword === 'additionalProperties' ? ` (${String(e.params['additionalProperty'])})` : '';
  return { path: e.instancePath || '/', message: `${e.message ?? 'invalid'}${extra}` };
}

/** Validates a (current-version) spec against the JSON Schema. */
export function validateChartSpec(value: unknown): SpecValidationResult {
  const v = validator();
  if (v(value)) return { valid: true, spec: value as ChartSpec };
  return { valid: false, issues: (v.errors ?? []).map(toIssue) };
}

/** A migration step from version `n` to `n + 1`. */
export type ChartSpecMigration = (spec: Record<string, unknown>) => Record<string, unknown>;

/**
 * Migration steps keyed by the version they migrate **from**. Version 0 is a spec without `specVersion` (drafts
 * saved before versioning); it is structurally identical to v1. Add `1: (s) => ({ ...s, specVersion: 2, … })`
 * when v2 is introduced.
 */
export const chartSpecMigrations: Record<number, ChartSpecMigration> = {
  0: (spec) => ({ ...spec, specVersion: 1 }),
};

/** Result of {@link migrateChartSpec}. */
export interface MigrationResult {
  spec: Record<string, unknown>;
  fromVersion: number;
  toVersion: number;
  /** Versions the spec passed through. */
  steps: number[];
}

/**
 * Upgrades a stored spec to {@link CHART_SPEC_VERSION} by applying migration steps in order. Throws for specs
 * newer than this build or with a gap in the migration chain. Validate the result with {@link validateChartSpec}.
 */
export function migrateChartSpec(
  input: Record<string, unknown>,
  migrations: Record<number, ChartSpecMigration> = chartSpecMigrations,
  target: number = CHART_SPEC_VERSION,
): MigrationResult {
  const raw = input['specVersion'];
  const fromVersion = typeof raw === 'number' ? raw : 0;
  if (fromVersion > target) {
    throw new Error(`Chart spec version ${fromVersion} is newer than supported version ${target}.`);
  }
  let spec = input;
  const steps: number[] = [];
  for (let v = fromVersion; v < target; v++) {
    const step = migrations[v];
    if (!step) throw new Error(`No chart spec migration from version ${v}.`);
    spec = step(spec);
    steps.push(v);
  }
  return { spec, fromVersion, toVersion: target, steps };
}
