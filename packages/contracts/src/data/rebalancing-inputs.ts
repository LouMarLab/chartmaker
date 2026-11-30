/**
 * Raw values of the Manhour Rebalancing workbook's `Inputs` sheet, exactly as found (research C §1).
 * The rebalance package turns these into its own scenario inputs; this type only records what
 * the upload contained (so a scenario can be seeded from the workbook).
 *
 * @packageDocumentation
 */
import type { IsoDate } from '../common/primitives';
import type { SourceRef } from './source';

/** One project row of Inputs B6:D8. */
export interface RebalancingInputProject {
  /** P6 short name as typed (`S.040`) – "Codes must match P6 exactly". */
  code: string;
  /** Priority 1…n (C6:C8); `null` when blank or non-numeric. */
  priority: number | null;
  /** Milestone finish month (D6:D8, only month/year matter); `null` = no cap. */
  milestone: IsoDate | null;
}

/** One trade-family row of Inputs B44:C53. */
export interface RebalancingInputFamily {
  /** Family code as text (`67`). */
  code: string;
  /** Family name (`Paint`). */
  name: string;
}

/**
 * Inputs sheet values (B1:N57). Text levers are kept as the raw strings because the workbook uses
 * data-validation lists whose spelling the model matches exactly; cached formula results
 * (D17, D18, D26, D38…D40) are recorded for golden comparison.
 */
export interface RebalancingWorkbookInputs {
  /** Projects and priorities (B6:D8). */
  projects: RebalancingInputProject[];
  /** D9 PrioCheck cached text (`OK` / `Use each of 1, 2, 3 once`). */
  priorityCheck: string | null;
  /** C12 margin method: `Historical` / `Custom` / `Blend`. */
  marginMethod: string;
  /** C13 custom margin (0.15). */
  customMargin: number | null;
  /** C14 historical floor (0). */
  historicalFloor: number | null;
  /** C15 historical cap (0.40). */
  historicalCap: number | null;
  /** C16 apply margin to: `All remaining work` / `Not-started work only`. */
  applyTo: string;
  /** D17 historical overrun, cached (0.16516613427259985). */
  historicalOverrunCached: number | null;
  /** D18 margin in use, cached (0.15758306713629994). */
  marginInUseCached: number | null;
  /** C21 capacity basis: `Best 13-week average` / `Recent 26-week average` / `Manual`. */
  capacityBasis: string;
  /** C22 manual capacity hrs/week (blank in the sample). */
  manualCapacity: number | null;
  /** C23 capacity factor (1 = 100 %). */
  capacityFactor: number | null;
  /** C24 reserved for other hulls, hrs/week (4,000). */
  reservedForOtherHulls: number | null;
  /** C25 standard hours per person per week (40). */
  stdHoursPerWeek: number | null;
  /** D26 capacity in use, cached (76,379.84). */
  capacityInUseCached: number | null;
  /** C29 demand basis: `P6 dates` / `Curve`. */
  demandBasis: string;
  /** C30 curve: `Flat` / `Front-loaded` / `Back-loaded` / `Bell`. */
  curve: string;
  /** C31 bell sigma (0.2). */
  bellSigma: number | null;
  /** C36 target completion date (typed, 2028-04-30). */
  targetCompletionDate: IsoDate | null;
  /** C37 trade family shown in the detail chart, as text (`67`). */
  chartFamily: string | null;
  /** D38 P6 data date, cached. */
  dataDateCached: IsoDate | null;
  /** D39 plan start, cached. */
  planStartCached: IsoDate | null;
  /** D40 target quarter #, cached (7). */
  targetQuarterIndexCached: number | null;
  /** Trade families (B44:C53, 10 rows). */
  tradeFamilies: RebalancingInputFamily[];
  /** Hulls counted in capacity history (H44:H57, blanks dropped): S.033…S.038, S.040…S.042, ST02, T.120, T.121. */
  countedHulls: string[];
  /** Teams excluded from margin history (J44:J49): 607, 655. */
  excludedTeams: string[];
  /** Teams to watch (M44:M55): 671, 672, 673, 651, 653, 654, 617, 646, 618, 698, 697, 645. */
  teamsToWatch: string[];
  /** Location of the Inputs block. */
  sourceRef: SourceRef;
}
