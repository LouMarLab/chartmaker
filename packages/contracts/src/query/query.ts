/**
 * Query contracts: what the UI asks the worker for (filter → group → aggregate → window → pivot →
 * sort/limit) and the columnar result it gets back.
 *
 * @packageDocumentation
 */
import type { Id, Scalar } from '../common/primitives';
import type { CanonicalTableName, SourceRef } from '../data/source';
import type { FieldRole, SemanticFieldType, FieldUnit } from '../data/fields';
import type { FilterClause } from './filter';

/** Plain aggregations over one field. `count` counts rows (field optional); `distinct` counts distinct values. */
export type SimpleAggregation = 'sum' | 'avg' | 'min' | 'max' | 'count' | 'distinct' | 'median';

/** Every aggregation a measure can use. */
export type Aggregation = SimpleAggregation | 'ratio' | 'share-of-total';

/** Aggregate of one field, optionally over a filtered subset (e.g. "planned where week ∈ W14, W36"). */
export interface SimpleMeasure {
  /** Aggregation. */
  agg: SimpleAggregation;
  /** Semantic field (optional for `count`). */
  field?: string;
  /** Extra clauses applied only to this measure (conditional aggregate). */
  where?: FilterClause[];
}

/** Output measure: a simple aggregate. */
export interface SimpleMeasureSpec extends SimpleMeasure {
  /** Output column name. */
  as: string;
}

/** Output measure: ratio of two aggregates (`Σ planned ÷ Σ actual`); `null` when the denominator is 0. */
export interface RatioMeasureSpec {
  /** Output column name. */
  as: string;
  /** Discriminator. */
  agg: 'ratio';
  /** Semantic ratio field this measure computes (`growthPct`, `ratio` …): its unit and label apply to the output. */
  field?: string;
  /** Numerator. */
  numerator: SimpleMeasure;
  /** Denominator. */
  denominator: SimpleMeasure;
}

/** Output measure: share of the total (`value ÷ Σ value` over the whole result or within `within` groups). */
export interface ShareOfTotalMeasureSpec {
  /** Output column name. */
  as: string;
  /** Discriminator. */
  agg: 'share-of-total';
  /** The aggregate whose share is computed. */
  of: SimpleMeasure;
  /** Group-by fields defining the total's partition (omit = grand total). */
  within?: string[];
}

/** Any measure in a query. */
export type MeasureSpec = SimpleMeasureSpec | RatioMeasureSpec | ShareOfTotalMeasureSpec;

/** Time binning for date/week group-by fields. */
export type TimeBin = 'week' | 'month' | 'quarter' | 'year';

/** One group-by field. */
export interface GroupBySpec {
  /** Semantic field. */
  field: string;
  /** Output column name (default = field). */
  as?: string;
  /** Bin a date/week field to a coarser unit. */
  timeBin?: TimeBin;
  /** Bin a numeric field into equal-width bins. */
  binWidth?: number;
  /** Emit groups with no rows (dense weeks/categories for charts that need gaps). */
  dense?: boolean;
}

/** Window function applied after aggregation. */
export type WindowKind = 'cumulative' | 'rolling' | 'rank' | 'diff';

/** Window over the aggregated rows. */
export interface WindowSpec {
  /** Kind: running sum, rolling N, rank, difference to previous row. */
  kind: WindowKind;
  /** Input measure (an `as` name). */
  measure: string;
  /** Output column name. */
  as: string;
  /** N for `rolling` (e.g. 4 or 13 weeks) and the lag for `diff` (default 1). */
  n?: number;
  /** Aggregation inside the rolling window (default `avg`). */
  rollingAgg?: 'avg' | 'sum' | 'min' | 'max' | 'median';
  /** Partition fields (window restarts per partition), e.g. `['hull']`. */
  partitionBy?: string[];
  /** Order field (default: the first time group-by). */
  orderBy?: string;
  /** Rank direction (default `desc`). */
  direction?: 'asc' | 'desc';
}

/** Pivot the result: one output column per distinct value of `columnField`. */
export interface PivotSpec {
  /** Fields that stay as rows. */
  rowFields: string[];
  /** Field whose values become columns. */
  columnField: string;
  /** Measure (an `as` name) shown in the cells. */
  valueMeasure: string;
  /** Cap on generated columns; the rest go to an "Other" column. */
  maxColumns?: number;
  /** Add row and column totals. */
  totals?: boolean;
}

/** Sort key. */
export interface QuerySortSpec {
  /** Output column name. */
  field: string;
  /** Direction (default `asc`). */
  direction?: 'asc' | 'desc';
}

/** Keep the top N groups by a measure. */
export interface TopNSpec {
  /** How many to keep. */
  n: number;
  /** Measure (an `as` name) to rank by. */
  by: string;
  /** Direction (default `desc` = largest). */
  direction?: 'asc' | 'desc';
  /** Group field ranked (default: the first group-by). */
  field?: string;
  /** Fold the rest into an "Other" bucket. */
  otherBucket?: boolean;
  /** Apply only when the ranked field has more than this many groups (e.g. 20: "Top 15 + Other" above 20 slices). */
  onlyAbove?: number;
}

/**
 * A query against one canonical table of one or more datasets. The worker applies, in order:
 * filters → group-by + measures → windows → topN → pivot → sort → limit.
 */
export interface QuerySpec {
  /** Datasets to read (rows are unioned; `dataset` is available as a field). */
  datasetIds: Id[];
  /** Canonical table. */
  table: CanonicalTableName;
  /** Filter clauses (already merged global + pinned + cross-filter). */
  filters: FilterClause[];
  /** Group-by fields (empty = one grand-total row, or raw rows when `measures` is empty). */
  groupBy: GroupBySpec[];
  /** Measures. */
  measures: MeasureSpec[];
  /** Window functions. */
  windows?: WindowSpec[];
  /** Pivot. */
  pivot?: PivotSpec;
  /** Sort. */
  sort?: QuerySortSpec[];
  /** Row limit. */
  limit?: number;
  /**
   * Largest-Triangle-Three-Buckets downsampling of the sorted result to at most `threshold` rows before `limit`
   * (line charts over many points keep their shape instead of being cut). `x` must be numeric or ordered rows
   * (the row index is used when it is not numeric); `y` is a numeric output column.
   */
  downsample?: { x: string; y: string; threshold: number };
  /** Top-N. */
  topN?: TopNSpec;
  /** Also return the source-reference index ("Show source"). */
  includeSourceRefs?: boolean;
  /** Raw-row mode: fields to return when `measures` is empty. */
  select?: string[];
}

/** Column payload. Typed arrays are used for numeric columns so results can be transferred. */
export type ColumnData =
  | Float64Array
  | Int32Array
  | Uint8Array
  | ReadonlyArray<number | null>
  | ReadonlyArray<string | null>
  | ReadonlyArray<boolean | null>;

/** Description of one result column. */
export interface ResultField {
  /** Output name (group-by `as`, measure `as`, window `as`, or pivot value). */
  name: string;
  /** Semantic field it derives from, when any. */
  sourceField?: string;
  /** Value type. */
  type: SemanticFieldType;
  /** Dimension or measure. */
  role: FieldRole;
  /** Unit. */
  unit?: FieldUnit;
  /** UI label. */
  label?: string;
  /** For numeric typed-array columns: positions that are null (NaN is also treated as null). */
  nullMask?: Uint8Array;
  /** For pivot columns: the column-field value this column stands for. */
  pivotValue?: Scalar;
}

/**
 * Compressed-sparse index from result rows to source references: the refs of row *i* are
 * `refs[refIds[rowOffsets[i]] … refIds[rowOffsets[i + 1] − 1]]`.
 */
export interface SourceRefIndex {
  /** Distinct source references. */
  refs: SourceRef[];
  /** `rowCount + 1` offsets into `refIds`. */
  rowOffsets: Int32Array | number[];
  /** Indices into `refs`. */
  refIds: Int32Array | number[];
  /** `true` when refs per row were capped (very large groups). */
  truncated?: boolean;
}

/** Columnar query result (aggregated – typically ≤ a few thousand rows). */
export interface QueryResult {
  /** Column descriptions, same order as `columns`. */
  fields: ResultField[];
  /** Column data. */
  columns: ColumnData[];
  /** Number of rows. */
  rowCount: number;
  /** Rows matched by the filters before grouping. */
  matchedRows: number;
  /** `true` when `limit`/`topN` removed rows. */
  truncated?: boolean;
  /** Rows before `limit` was applied (set when the limit cut rows). */
  totalRows?: number;
  /** Rows before LTTB downsampling (set when `downsample` reduced the rows). */
  downsampledFrom?: number;
  /** Source references per result row, when requested. */
  sourceRefs?: SourceRefIndex;
  /** Fields that could not be resolved on this table (ignored). */
  unresolvedFields?: string[];
  /** Non-fatal warnings. */
  warnings?: string[];
}

/** One value of a facet with its count under the other active filters. */
export interface FacetValue {
  /** Value (`null` = blank). */
  value: Scalar;
  /** Display label (e.g. `612 – General Services`). */
  label?: string;
  /** Rows (or entities) with this value under the current filters. */
  count: number;
  /** Currently selected in an include/exclude clause. */
  selected?: boolean;
  /** Highest check severity among findings on this value (red dot in the panel). */
  flagged?: 'info' | 'review' | 'high';
  /** Rating, for workstream/team facets. */
  rating?: string;
}

/** Faceted counts for one field (shown next to every value in the filter panel). */
export interface FacetCounts {
  /** Semantic field. */
  field: string;
  /** Values, sorted by the request's order. */
  values: FacetValue[];
  /** Rows matched by all other clauses. */
  total: number;
  /** Values omitted because of the size cap. */
  truncated: boolean;
  /** Count of blanks. */
  missing?: number;
}

/** Request for facet counts (counts exclude the field's own clause, as in faceted search). */
export interface FacetRequest {
  /** Datasets. */
  datasetIds: Id[];
  /** Table. */
  table: CanonicalTableName;
  /** Fields to facet. */
  fields: string[];
  /** Current clauses. */
  filters: FilterClause[];
  /** Search text inside the value list. */
  search?: string;
  /** Maximum values per field (default 200). */
  maxValues?: number;
  /** Sort values by count or by value (default `value`). */
  orderBy?: 'count' | 'value';
}
