/**
 * Scenario definition of the manhour rebalancing model (saved as a definition of type "scenario").
 *
 * Every lever of the workbook's `Inputs` sheet (SPEC §9.1 as corrected by docs/research/C-rebalancing.md).
 * Dates in a scenario are ISO date strings (`YYYY-MM-DD`; a milestone may also be `YYYY-MM`). Ratios are
 * fractions (0.15 = 15 %). See docs/REBALANCING_SPEC.md for what each lever does.
 */

/** Current version of the {@link ScenarioInputs} shape. */
export const SCENARIO_INPUTS_VERSION = 1 as const;

/** Margin method (Inputs!C12). */
export type MarginMethod = 'historical' | 'custom' | 'blend';
/** What the margin is applied to (Inputs!C16). */
export type MarginApplyTo = 'allRemaining' | 'notStartedOnly';
/** Capacity basis (Inputs!C21). */
export type CapacityBasis = 'best13' | 'recent26' | 'manual';
/** Demand spreading basis (Inputs!C29). */
export type DemandBasis = 'p6Dates' | 'curve';
/** Curve shape used when the demand basis is "curve" (Inputs!C30). */
export type CurveShape = 'flat' | 'frontLoaded' | 'backLoaded' | 'bell';

/** Workbook wording of each option (used in headers and help). */
export const MARGIN_METHOD_LABELS: Readonly<Record<MarginMethod, string>> = {
  historical: 'Historical',
  custom: 'Custom',
  blend: 'Blend',
};
/** Display labels for the margin "apply to" options, as worded on the Inputs sheet. */
export const MARGIN_APPLY_TO_LABELS: Readonly<Record<MarginApplyTo, string>> = {
  allRemaining: 'All remaining work',
  notStartedOnly: 'Not-started work only',
};
/** Display labels for the capacity basis options, as worded on the Inputs sheet. */
export const CAPACITY_BASIS_LABELS: Readonly<Record<CapacityBasis, string>> = {
  best13: 'Best 13-week average',
  recent26: 'Recent 26-week average',
  manual: 'Manual',
};
/** Display labels for the demand-spreading options (P6 dates or Curve). */
export const DEMAND_BASIS_LABELS: Readonly<Record<DemandBasis, string>> = {
  p6Dates: 'P6 dates',
  curve: 'Curve',
};
/** Display labels for the curve shapes used when demand is re-spread as a curve. */
export const CURVE_SHAPE_LABELS: Readonly<Record<CurveShape, string>> = {
  flat: 'Flat',
  frontLoaded: 'Front-loaded',
  backLoaded: 'Back-loaded',
  bell: 'Bell',
};

/** One modelled hull (Inputs rows 6–8). */
export interface ScenarioProject {
  /** P6 project short name (must match P6; compared case-insensitively). */
  code: string;
  /** Priority 1..n, each used once (1 gets capacity first). */
  priority: number;
  /** Milestone finish month (`YYYY-MM` or `YYYY-MM-DD`; only month and year matter); `null` = no cap. */
  milestone: string | null;
}

/** A trade family (Inputs B44:C53): two-digit team-code prefix and its name. */
export interface TradeFamily {
  code: string;
  name: string;
}

/** Margin lever (Inputs section 2). */
export interface MarginInputs {
  method: MarginMethod;
  /** Custom margin (fraction). */
  custom: number;
  /** Lower bound applied to the historical overrun (fraction). */
  historicalFloor: number;
  /** Upper bound applied to the historical overrun (fraction). */
  historicalCap: number;
  applyTo: MarginApplyTo;
}

/** Capacity lever (Inputs section 3). */
export interface CapacityInputs {
  basis: CapacityBasis;
  /** Manual capacity in hrs/week, used as typed (no factor, no reservation); `null` = none (falls back to Best). */
  manualHrsPerWeek: number | null;
  /** Capacity factor (1 = 100 %; 1.1 = +10 %). */
  factor: number;
  /** Hrs/week of 600s capacity reserved for other hulls (subtracted from Recent/Best only). */
  reservedForOtherHulls: number;
  /** Standard hours per person per week (converts hrs/week to people). */
  stdHoursPerPersonWeek: number;
}

/** Demand spreading lever (Inputs section 4). */
export interface DemandInputs {
  basis: DemandBasis;
  curve: CurveShape;
  /** Bell-curve sigma as a fraction of the project window (> 0). */
  bellSigma: number;
}

/** Lists (Inputs section 6). Blank entries are ignored. */
export interface ScenarioLists {
  tradeFamilies: TradeFamily[];
  /** Hulls whose history counts towards measured capacity. */
  countedHulls: string[];
  /** Back-charge teams excluded from the historical-overrun calculation. */
  marginExcludedTeams: string[];
  /** Individual team codes read on the Bottlenecks "Teams to watch" table. */
  teamsToWatch: string[];
}

/** A complete scenario definition. */
export interface ScenarioInputs {
  version: typeof SCENARIO_INPUTS_VERSION;
  projects: ScenarioProject[];
  margin: MarginInputs;
  capacity: CapacityInputs;
  demand: DemandInputs;
  /** Target completion date (ISO). `null` = the latest P6 finish of the modelled hulls (app extension). */
  targetDate: string | null;
  /** Trade family shown in the "Trade in detail" chart. */
  chartFamily: string;
  lists: ScenarioLists;
}

/** The workbook's Inputs values (Manhour_Rebalancing_S040-S042_QUARTERLY_milestones.xlsx). */
const WORKBOOK_INPUTS: ScenarioInputs = {
  version: SCENARIO_INPUTS_VERSION,
  projects: [
    { code: 'S.040', priority: 1, milestone: '2027-03-31' },
    { code: 'S.041', priority: 2, milestone: '2027-09-30' },
    { code: 'S.042', priority: 3, milestone: '2028-02-29' },
  ],
  margin: {
    method: 'blend',
    custom: 0.15,
    historicalFloor: 0,
    historicalCap: 0.4,
    applyTo: 'allRemaining',
  },
  capacity: {
    basis: 'best13',
    manualHrsPerWeek: null,
    factor: 1,
    reservedForOtherHulls: 4000,
    stdHoursPerPersonWeek: 40,
  },
  demand: { basis: 'p6Dates', curve: 'bell', bellSigma: 0.2 },
  targetDate: '2028-04-30',
  chartFamily: '67',
  lists: {
    tradeFamilies: [
      { code: '60', name: 'Production general' },
      { code: '61', name: 'Outfitting' },
      { code: '62', name: 'Engine room' },
      { code: '63', name: 'Prefab' },
      { code: '64', name: 'Section assembly' },
      { code: '65', name: 'Hull erection' },
      { code: '66', name: 'Shop outfitting' },
      { code: '67', name: 'Paint' },
      { code: '68', name: 'Test & commissioning' },
      { code: '69', name: 'Field support' },
    ],
    countedHulls: [
      'S.033',
      'S.034',
      'S.035',
      'S.036',
      'S.037',
      'S.038',
      'S.040',
      'S.041',
      'S.042',
      'ST02',
      'T.120',
      'T.121',
    ],
    marginExcludedTeams: ['607', '655'],
    teamsToWatch: [
      '671',
      '672',
      '673',
      '651',
      '653',
      '654',
      '617',
      '646',
      '618',
      '698',
      '697',
      '645',
    ],
  },
};

/** The workbook's Inputs values (frozen at the top level; use {@link defaultScenarioInputs} for a copy). */
export const DEFAULT_SCENARIO_INPUTS: Readonly<ScenarioInputs> = Object.freeze(WORKBOOK_INPUTS);

/** A deep, mutable copy of the workbook defaults. */
export function defaultScenarioInputs(): ScenarioInputs {
  return structuredClone(DEFAULT_SCENARIO_INPUTS) as ScenarioInputs;
}
