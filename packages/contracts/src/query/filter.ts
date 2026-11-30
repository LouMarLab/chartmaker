/**
 * Filter contracts: clauses, the global/pinned filter state and saved filter sets.
 * Filters always reference semantic field names (see `FIELD_CATALOGUE`).
 *
 * @packageDocumentation
 */
import type { Id, IsoDate, IsoWeekKey, Scalar } from '../common/primitives';
import type { DatasetKind } from '../data/source';
import type { DataConfidenceRating, CheckSeverity } from '../checks/severity';

/** Fields common to every clause. */
export interface FilterClauseBase {
  /** Stable id (filter chips, URL state). */
  id: Id;
  /** Disabled clauses are kept (chip shown greyed) but not applied. */
  enabled?: boolean;
  /** Display label override for the chip. */
  label?: string;
}

/** Include or exclude a set of values of one field (faceted list, search inside lists). */
export interface ValuesClause extends FilterClauseBase {
  /** Discriminator. */
  kind: 'values';
  /** Semantic field name. */
  field: string;
  /** `include` keeps only these values; `exclude` removes them. */
  mode: 'include' | 'exclude';
  /** Values; `null` selects blanks. */
  values: Scalar[];
}

/** Numeric range on one field (inclusive by default). */
export interface RangeClause extends FilterClauseBase {
  /** Discriminator. */
  kind: 'range';
  /** Semantic field name (numeric). */
  field: string;
  /** Lower bound (omit = unbounded). */
  min?: number;
  /** Upper bound (omit = unbounded). */
  max?: number;
  /** Lower bound inclusive (default true). */
  includeMin?: boolean;
  /** Upper bound inclusive (default true). */
  includeMax?: boolean;
  /** Keep rows whose value is null (default false). */
  includeNull?: boolean;
}

/** Date range on a date field (P6 dates), inclusive, compared as calendar days. */
export interface DateRangeClause extends FilterClauseBase {
  /** Discriminator. */
  kind: 'dateRange';
  /** Semantic field name (type `date`). */
  field: string;
  /** First day (omit = unbounded). */
  from?: IsoDate;
  /** Last day (omit = unbounded). */
  to?: IsoDate;
  /** Keep rows whose date is blank (default false). */
  includeNull?: boolean;
}

/**
 * Week-range preset. `ytd` = ISO week 1 of the anchor's ISO year … anchor; `lastNWeeks` = the N weeks
 * ending at the anchor (presets 4/13/26/52 in the UI); `quarter` = the ISO weeks whose Thursday falls in
 * the quarter; `custom` = `from`…`to`; `all` = no restriction.
 */
export type WeekRangePreset = 'all' | 'ytd' | 'lastNWeeks' | 'quarter' | 'custom';

/** Where relative week presets end. */
export type WeekAnchor = 'latestWeek' | 'dataDate' | IsoWeekKey;

/** ISO week range with presets (brush on the week axis writes a `custom` clause). */
export interface WeekRangeClause extends FilterClauseBase {
  /** Discriminator. */
  kind: 'weekRange';
  /** Week field (default `isoWeek`). */
  field?: string;
  /** Preset. */
  preset: WeekRangePreset;
  /** N for `lastNWeeks`. */
  n?: number;
  /** Quarter for `quarter`, `YYYY-Qn`. */
  quarter?: string;
  /** First week for `custom`. */
  from?: IsoWeekKey;
  /** Last week for `custom`. */
  to?: IsoWeekKey;
  /** End of relative presets (default `latestWeek` = last week with data in the dataset). */
  anchor?: WeekAnchor;
}

/** PSR report-week range (report indices, inclusive). */
export interface ReportWeekRangeClause extends FilterClauseBase {
  /** Discriminator. */
  kind: 'reportWeekRange';
  /** First report index. */
  from: number;
  /** Last report index. */
  to: number;
}

/**
 * Hierarchy whose nodes a tree clause selects.
 * - `org`: department → family → team → subTeam (codes as text).
 * - `wbs`: wbsL1 … wbsL6.
 */
export type FilterTree = 'org' | 'wbs';

/** One selected node: its path from the root (e.g. `['6100', '61', '612']`). */
export interface TreeSelection {
  /** Path of codes from the root; a shorter path selects the whole subtree. */
  path: string[];
  /** Include (default) or exclude the subtree. */
  mode?: 'include' | 'exclude';
}

/** Tree selection (department → family → team → sub-team, or WBS). */
export interface TreeClause extends FilterClauseBase {
  /** Discriminator. */
  kind: 'tree';
  /** Which hierarchy. */
  tree: FilterTree;
  /** Selected nodes; rows match when any include path matches and no exclude path matches. */
  selections: TreeSelection[];
}

/** "Only flagged by checks": keep rows whose entity has a finding. */
export interface FlaggedClause extends FilterClauseBase {
  /** Discriminator. */
  kind: 'flagged';
  /** Restrict to these checks (omit = any check). */
  checkIds?: string[];
  /** Minimum severity (default `info`). */
  minSeverity?: CheckSeverity;
}

/** Data-confidence rating filter (PVA-11 rating of the row's workstream). */
export interface RatingClause extends FilterClauseBase {
  /** Discriminator. */
  kind: 'rating';
  /** Ratings to keep. */
  ratings: DataConfidenceRating[];
}

/** Free-text search on a string field. */
export interface TextClause extends FilterClauseBase {
  /** Discriminator. */
  kind: 'text';
  /** Semantic field name (string). */
  field: string;
  /** Search text (case-insensitive). */
  text: string;
  /** Match mode (default `contains`). */
  match?: 'contains' | 'startsWith' | 'equals';
}

/** Any filter clause. Clauses in one list are ANDed; values inside a clause are ORed. */
export type FilterClause =
  | ValuesClause
  | RangeClause
  | DateRangeClause
  | WeekRangeClause
  | ReportWeekRangeClause
  | TreeClause
  | FlaggedClause
  | RatingClause
  | TextClause;

/**
 * Measure selection in the filter panel (Planned, Actual, Gap, Ratio, optionally cumulative).
 * Charts that bind a "selected measures" slot read it; others ignore it.
 */
export interface MeasureSelection {
  /** Semantic measure names (`planned`, `actual`, `gap`, `ratio`). */
  measures: string[];
  /** Show cumulative values. */
  cumulative?: boolean;
}

/** A group of clauses with an optional dataset restriction. */
export interface FilterGroup {
  /** Clauses (ANDed). */
  clauses: FilterClause[];
  /** Restrict to these datasets (omit = active dataset(s)). */
  datasetIds?: Id[];
  /** Measure selection. */
  measures?: MeasureSelection;
}

/** Filters pinned to one chart: `merge` = global ∧ pinned, `override` = pinned only (global ignored). */
export interface PinnedFilter extends FilterGroup {
  /** How the pinned clauses combine with the global ones. */
  mode: 'merge' | 'override';
}

/**
 * Complete filter state of the app (serialisable to the URL for sharing a view).
 */
export interface FilterState {
  /** Global filters (left panel). */
  global: FilterGroup;
  /** Per-chart pinned filters, keyed by chart instance id. */
  pinned: Record<string, PinnedFilter>;
  /** Transient cross-filter clauses from clicking marks (cleared on reset; not saved in filter sets). */
  crossFilter?: FilterClause[];
}

/**
 * Saved filter set (body of a `filterSet` definition).
 */
export interface FilterSetDefinition {
  /** Clauses. */
  clauses: FilterClause[];
  /** Measure selection. */
  measures?: MeasureSelection;
  /** Dataset kinds the set is meant for (fields are resolved by name, so it may apply to others). */
  appliesTo?: DatasetKind[];
}
