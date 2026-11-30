/**
 * JSON Schema (draft-07) for {@link ScenarioInputs} – the body of a saved definition of type "scenario".
 */
import Ajv from 'ajv';
import type { ErrorObject } from 'ajv';
import type { ScenarioInputs } from './inputs';

const isoDate = '^\\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\\d|3[01])$';
const isoMonthOrDate = '^\\d{4}-(0[1-9]|1[0-2])(-(0[1-9]|[12]\\d|3[01]))?$';
const code = { type: 'string', maxLength: 32 } as const;
const fraction = { type: 'number', minimum: -1, maximum: 10 } as const;

/** JSON Schema of a scenario definition body. */
export const scenarioInputsSchema = {
  $id: 'https://chartmaker.local/schemas/scenario-inputs.json',
  title: 'Rebalancing scenario',
  type: 'object',
  additionalProperties: false,
  required: [
    'version',
    'projects',
    'margin',
    'capacity',
    'demand',
    'targetDate',
    'chartFamily',
    'lists',
  ],
  properties: {
    version: { const: 1 },
    projects: {
      type: 'array',
      minItems: 1,
      maxItems: 12,
      items: {
        type: 'object',
        additionalProperties: false,
        required: ['code', 'priority', 'milestone'],
        properties: {
          code: { type: 'string', minLength: 1, maxLength: 32 },
          priority: { type: 'integer', minimum: 1, maximum: 12 },
          milestone: { anyOf: [{ type: 'null' }, { type: 'string', pattern: isoMonthOrDate }] },
        },
      },
    },
    margin: {
      type: 'object',
      additionalProperties: false,
      required: ['method', 'custom', 'historicalFloor', 'historicalCap', 'applyTo'],
      properties: {
        method: { enum: ['historical', 'custom', 'blend'] },
        custom: fraction,
        historicalFloor: fraction,
        historicalCap: fraction,
        applyTo: { enum: ['allRemaining', 'notStartedOnly'] },
      },
    },
    capacity: {
      type: 'object',
      additionalProperties: false,
      required: [
        'basis',
        'manualHrsPerWeek',
        'factor',
        'reservedForOtherHulls',
        'stdHoursPerPersonWeek',
      ],
      properties: {
        basis: { enum: ['best13', 'recent26', 'manual'] },
        manualHrsPerWeek: {
          anyOf: [{ type: 'null' }, { type: 'number', minimum: 0, maximum: 1e7 }],
        },
        factor: { type: 'number', minimum: 0, maximum: 10 },
        reservedForOtherHulls: { type: 'number', minimum: 0, maximum: 1e7 },
        stdHoursPerPersonWeek: { type: 'number', exclusiveMinimum: 0, maximum: 168 },
      },
    },
    demand: {
      type: 'object',
      additionalProperties: false,
      required: ['basis', 'curve', 'bellSigma'],
      properties: {
        basis: { enum: ['p6Dates', 'curve'] },
        curve: { enum: ['flat', 'frontLoaded', 'backLoaded', 'bell'] },
        bellSigma: { type: 'number', exclusiveMinimum: 0, maximum: 10 },
      },
    },
    targetDate: { anyOf: [{ type: 'null' }, { type: 'string', pattern: isoDate }] },
    chartFamily: code,
    lists: {
      type: 'object',
      additionalProperties: false,
      required: ['tradeFamilies', 'countedHulls', 'marginExcludedTeams', 'teamsToWatch'],
      properties: {
        tradeFamilies: {
          type: 'array',
          maxItems: 100,
          items: {
            type: 'object',
            additionalProperties: false,
            required: ['code', 'name'],
            properties: { code, name: { type: 'string', maxLength: 100 } },
          },
        },
        countedHulls: { type: 'array', maxItems: 200, items: code },
        marginExcludedTeams: { type: 'array', maxItems: 200, items: code },
        teamsToWatch: { type: 'array', maxItems: 200, items: code },
      },
    },
  },
} as const;

/** Outcome of {@link validateScenarioInputs}. */
export interface ScenarioValidation {
  valid: boolean;
  /** Human-readable errors ("/margin/method must be equal to one of the allowed values"). */
  errors: string[];
}

let compiled: (((data: unknown) => boolean) & { errors?: ErrorObject[] | null }) | undefined;

/** Validates a scenario definition body against {@link scenarioInputsSchema} (structure only). */
export function validateScenarioInputs(value: unknown): ScenarioValidation {
  if (!compiled) {
    const ajv = new Ajv({ allErrors: true, strict: true });
    compiled = ajv.compile(scenarioInputsSchema);
  }
  const valid = compiled(value);
  const errors = (compiled.errors ?? []).map(
    (e) => `${e.instancePath || '/'} ${e.message ?? 'is invalid'}`,
  );
  return { valid, errors };
}

/** Type guard form of {@link validateScenarioInputs}. */
export function isScenarioInputs(value: unknown): value is ScenarioInputs {
  return validateScenarioInputs(value).valid;
}
