/**
 * Helpers to declare checks tersely and consistently.
 *
 * @packageDocumentation
 */
import type {
  CheckDefinition,
  CheckGroup,
  CheckResult,
  SeverityRule,
  ThresholdDef,
  ThresholdUnit,
  ThresholdValue,
} from '@chartmaker/contracts';
import type { CheckContext, CheckImplementation } from './types';

/** Group of a check id (`PVA-11` → `PVA`). */
export function groupOf(id: string): CheckGroup {
  return id.slice(0, id.indexOf('-')) as CheckGroup;
}

/** Definition fields without the derived group. */
export type DefinitionInput = Omit<CheckDefinition, 'group'>;

/** Declares a check: definition + rule. */
export function defineCheck(
  definition: DefinitionInput,
  run: (ctx: CheckContext, def: CheckDefinition) => CheckResult,
): CheckImplementation {
  const def: CheckDefinition = { ...definition, group: groupOf(definition.id) };
  return { definition: def, run: (ctx) => run(ctx, def) };
}

/** Declares a threshold. */
export function th(
  key: string,
  label: string,
  defaultValue: ThresholdValue,
  unit: ThresholdUnit,
  extra: Partial<Pick<ThresholdDef, 'min' | 'max' | 'options' | 'description'>> = {},
): ThresholdDef {
  return { key, label, default: defaultValue, unit, ...extra };
}

/** Declares a severity rule. */
export function sev(severity: SeverityRule['severity'], when: string): SeverityRule {
  return { severity, when };
}

/** Common thresholds shared by several PvA checks (same key, same default everywhere). */
export const SHARED = {
  spikeWeeks: (): ThresholdDef =>
    th('spikeWeeks', 'Spike weeks', ['14', '36'], 'week-list', {
      description: 'Report weeks / slots treated as batch-posting spikes (W14, W36 in the sample).',
    }),
  slotMode: (): ThresholdDef =>
    th('slotMode', 'Slot mode', 'workbook', 'text', {
      options: ['workbook', 'report-index'],
      description:
        'workbook = column position (D = 1 … BC = 52, reproduces the Review); report-index = header label, ' +
        'missing report weeks back-filled from the PSR Code rows.',
    }),
  notComparableTeams: (): ThresholdDef =>
    th('notComparableTeams', 'Not-comparable teams', ['693', '697'], 'code-list', {
      description:
        'Indirect codes reported "as reported" and excluded from productivity comparisons.',
    }),
  minActivePairs: (): ThresholdDef =>
    th('minActivePairs', 'Minimum active pairs', 10, 'count', { min: 0, max: 1000 }),
  tolerance: (dflt: number, unit: ThresholdUnit = 'hours', max = 1000): ThresholdDef =>
    th('tolerance', 'Tolerance', dflt, unit, { min: 0, max }),
};

/**
 * Keys whose value is shared between checks: a profile override on the owner check applies to every other check
 * using the same key unless that check overrides it itself.
 */
export const SHARED_THRESHOLD_OWNERS: Readonly<Record<string, string>> = {
  spikeWeeks: 'PVA-04',
  slotMode: 'PVA-11',
  notComparableTeams: 'PVA-11',
  minActivePairs: 'PVA-11',
};
