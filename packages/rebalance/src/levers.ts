/**
 * Sensible ranges of the numeric scenario levers and the validation the Rebalancing page applies before it runs
 * the model (QA CM-11: a −50 % margin halved demand and still said "OK"). The JSON Schema of saved scenarios is
 * deliberately wider (it accepts any stored workbook value); these bounds are what the page lets the model run on.
 * Bounds and reasons: docs/REBALANCING_SPEC.md §3 and docs/ASSUMPTIONS.md (A-73).
 */
import type { ScenarioInputs } from '@chartmaker/contracts';

/** Range of one numeric lever, in stored units (fractions for percentages). */
export interface LeverBound {
  /** Lever name as shown on the page. */
  label: string;
  min: number;
  max: number;
  step: number;
  /** Stored value × scale = shown value (100 for percentages). */
  scale: number;
  /** Unit shown after the number. */
  unit: string;
}

/** Numeric levers with a range. */
export type LeverKey =
  | 'margin.custom'
  | 'margin.historicalFloor'
  | 'margin.historicalCap'
  | 'capacity.manualHrsPerWeek'
  | 'capacity.factor'
  | 'capacity.reservedForOtherHulls'
  | 'capacity.stdHoursPerPersonWeek'
  | 'demand.bellSigma';

/** Ranges of the numeric levers (stored units). */
export const LEVER_BOUNDS: Readonly<Record<LeverKey, LeverBound>> = {
  'margin.custom': { label: 'Custom margin', min: 0, max: 1, step: 0.005, scale: 100, unit: '%' },
  'margin.historicalFloor': {
    label: 'Historical floor',
    min: 0,
    max: 1,
    step: 0.01,
    scale: 100,
    unit: '%',
  },
  'margin.historicalCap': {
    label: 'Historical cap',
    min: 0,
    max: 1,
    step: 0.01,
    scale: 100,
    unit: '%',
  },
  'capacity.manualHrsPerWeek': {
    label: 'Manual capacity',
    min: 0,
    max: 500_000,
    step: 100,
    scale: 1,
    unit: 'hrs/wk',
  },
  'capacity.factor': {
    label: 'Capacity factor',
    min: 0.1,
    max: 3,
    step: 0.01,
    scale: 100,
    unit: '%',
  },
  'capacity.reservedForOtherHulls': {
    label: 'Reserved for other hulls',
    min: 0,
    max: 100_000,
    step: 100,
    scale: 1,
    unit: 'hrs/wk',
  },
  'capacity.stdHoursPerPersonWeek': {
    label: 'Standard hours per person',
    min: 10,
    max: 80,
    step: 0.5,
    scale: 1,
    unit: 'hrs/wk',
  },
  'demand.bellSigma': { label: 'Bell sigma', min: 0.05, max: 1, step: 0.01, scale: 1, unit: '' },
};

/** A lever value the page will not run the model on (`error`) or that the user should know about (`warning`). */
export interface LeverIssue {
  lever: LeverKey;
  level: 'error' | 'warning';
  message: string;
}

/**
 * The stored value of a lever, or `null` when it does not apply to the scenario (blank manual capacity, manual
 * capacity with another basis, Bell sigma without the Bell curve) – the page hides those controls.
 */
export function leverValue(inputs: ScenarioInputs, key: LeverKey): number | null {
  switch (key) {
    case 'margin.custom':
      return inputs.margin.custom;
    case 'margin.historicalFloor':
      return inputs.margin.historicalFloor;
    case 'margin.historicalCap':
      return inputs.margin.historicalCap;
    case 'capacity.manualHrsPerWeek':
      return inputs.capacity.basis === 'manual' ? inputs.capacity.manualHrsPerWeek : null;
    case 'capacity.factor':
      return inputs.capacity.factor;
    case 'capacity.reservedForOtherHulls':
      return inputs.capacity.reservedForOtherHulls;
    case 'capacity.stdHoursPerPersonWeek':
      return inputs.capacity.stdHoursPerPersonWeek;
    case 'demand.bellSigma':
      return inputs.demand.basis === 'curve' && inputs.demand.curve === 'bell'
        ? inputs.demand.bellSigma
        : null;
  }
}

/** Formats a stored lever value in its shown unit (`-50%`, `120,000 hrs/wk`). */
export function formatLever(key: LeverKey, value: number): string {
  const b = LEVER_BOUNDS[key];
  const shown = Math.round(value * b.scale * 1000) / 1000;
  const text = shown.toLocaleString('en-GB', { maximumFractionDigits: 3 });
  return b.unit === '%' ? `${text}%` : b.unit ? `${text} ${b.unit}` : text;
}

/**
 * Checks every numeric lever against {@link LEVER_BOUNDS}. Out-of-range or non-numeric values are errors (the page
 * does not run the model on them); a historical floor above the cap is a warning (the cap wins, §4).
 */
export function leverIssues(inputs: ScenarioInputs): LeverIssue[] {
  const out: LeverIssue[] = [];
  for (const key of Object.keys(LEVER_BOUNDS) as LeverKey[]) {
    const v = leverValue(inputs, key);
    if (v === null) continue;
    const b = LEVER_BOUNDS[key];
    if (!Number.isFinite(v)) {
      out.push({ lever: key, level: 'error', message: `${b.label} must be a number.` });
    } else if (v < b.min - 1e-12 || v > b.max + 1e-12) {
      out.push({
        lever: key,
        level: 'error',
        message: `${b.label} must be between ${formatLever(key, b.min)} and ${formatLever(key, b.max)} (entered ${formatLever(key, v)}).`,
      });
    }
  }
  const m = inputs.margin;
  if (m.method !== 'custom' && m.historicalFloor > m.historicalCap) {
    out.push({
      lever: 'margin.historicalFloor',
      level: 'warning',
      message: `Historical floor ${formatLever('margin.historicalFloor', m.historicalFloor)} is above the cap ${formatLever('margin.historicalCap', m.historicalCap)} – the cap is used.`,
    });
  }
  return out;
}
