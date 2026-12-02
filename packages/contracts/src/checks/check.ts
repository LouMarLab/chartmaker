/**
 * Check definitions, results and findings. The check library itself lives in `@chartmaker/checks`;
 * the complete catalogue (ids, logic, thresholds, expected results) is docs/CHECKS.md.
 *
 * @packageDocumentation
 */
import type { Id, Scalar } from '../common/primitives';
import type { DatasetKind, SourceRef } from '../data/source';
import type { FilterClause } from '../query/filter';
import type { CheckSeverity, CheckSeverityOrOk } from './severity';

/** Check families: PvA/PSR, P6 assignments, P6 history, rebalancing data checks, cross-dataset. */
export type CheckGroup = 'PVA' | 'P6' | 'H' | 'RB' | 'X';

/**
 * Check id, `<group>-<nn>` (e.g. `PVA-11`, `P6-07`, `H-08`, `RB-12`, `X-03`).
 *
 * @pattern ^(PVA|P6|H|RB|X)-\d{2}$
 */
export type CheckId = string;

/** A threshold value: number, text, or list (e.g. the not-comparable team list `['693','697']`). */
export type ThresholdValue = number | string | string[];

/** Unit of a threshold (drives the editor widget and formatting). */
export type ThresholdUnit =
  | 'hours'
  | 'hours/week'
  | 'ratio'
  | 'fraction'
  | 'multiple'
  | 'weeks'
  | 'days'
  | 'count'
  | 'z-score'
  | 'week-list'
  | 'code-list'
  | 'text';

/** One editable threshold of a check. */
export interface ThresholdDef {
  /** Key, unique within the check (`zeroPlannedHigh`). */
  key: string;
  /** UI label. */
  label: string;
  /** Default value (from the workbook or the spec; see CHECKS.md). */
  default: ThresholdValue;
  /** Unit. */
  unit: ThresholdUnit;
  /** Minimum allowed (numeric thresholds). */
  min?: number;
  /** Maximum allowed (numeric thresholds). */
  max?: number;
  /** Allowed values for enumerated text thresholds (e.g. recent-window mode). */
  options?: string[];
  /** Help text. */
  description?: string;
}

/** A severity rule in words, evaluated top-down (first match wins). */
export interface SeverityRule {
  /** Resulting severity. */
  severity: CheckSeverityOrOk;
  /** Condition, in words, referencing threshold keys in braces (e.g. `share > {high}`). */
  when: string;
}

/** Kind of entity a finding is about. */
export type EntityKind =
  | 'dataset'
  | 'sheet'
  | 'block'
  | 'cell'
  | 'chart'
  | 'workstream'
  | 'team'
  | 'subTeam'
  | 'family'
  | 'department'
  | 'hull'
  | 'project'
  | 'week'
  | 'reportWeek'
  | 'pair'
  | 'psrLine'
  | 'assignment'
  | 'task'
  | 'resource'
  | 'wbs'
  | 'historyRow'
  | 'period'
  | 'scenario';

/** "Show me": the chart preset to open and the filter that isolates the finding. */
export interface ShowMe {
  /** Built-in chart preset id (see CHECKS.md "Show me" column, e.g. `pva.shadedGap.weekly`). */
  chartPresetId: string;
  /** Clauses to apply (pinned to the opened chart). */
  filter: FilterClause[];
  /** Optional dataset to open it on. */
  datasetId?: Id;
}

/** Static description of a check (the library's catalogue entry). */
export interface CheckDefinition {
  /** Id. */
  id: CheckId;
  /** Group. */
  group: CheckGroup;
  /** Short name. */
  name: string;
  /** Dataset kinds it needs (all must be loaded; X-checks need two or more). */
  datasets: DatasetKind[];
  /** One-paragraph description. */
  description: string;
  /** Exact logic in words (what the data showed). */
  logic: string;
  /** Editable thresholds. */
  thresholds: ThresholdDef[];
  /** Severity rules, top-down. */
  severityRules: SeverityRule[];
  /** Entity kind of its findings. */
  entity: EntityKind;
  /** Default "Show me" preset. */
  showMeChartPresetId: string;
  /** `true` when the check is a parse-level/structural audit (shown under "Data quality"). */
  structural?: boolean;
  /** `true` when disabled unless a profile enables it. */
  disabledByDefault?: boolean;
}

/**
 * Outcome of running one check. `not-enough-data` = empty scope (never an error); the app labels it "Not run" and
 * does not count it as a check that ran or passed.
 */
export type CheckStatus = 'ok' | 'finding' | 'not-enough-data' | 'error';

/** One finding (a row of the check register). */
export interface Finding {
  /** Stable id (check id + entity key), so findings can be diffed between runs. */
  id: Id;
  /** Check that produced it. */
  checkId: CheckId;
  /** What the finding is about. */
  entity: {
    /** Entity kind. */
    kind: EntityKind;
    /** Key (team code, hull, `610!G37:G38`, taskrsrc_id …). */
    key: string;
    /** Display label (`618 – E/R & Machinery Final Outfitting`). */
    label?: string;
  };
  /** Severity of this finding. */
  severity: CheckSeverity;
  /** Plain-language message. */
  message: string;
  /** Named values behind the message (shares, hours, counts …). */
  values: Record<string, Scalar>;
  /** Thresholds used (key → value). */
  thresholdsUsed: Record<string, ThresholdValue>;
  /** Hours involved (impact ranking). */
  hours?: number;
  /** Source cells/rows (capped by the check, e.g. first 50). */
  sourceRefs: SourceRef[];
  /** "Show me" action. */
  showMe: ShowMe;
}

/** Result of one check over the current scope. */
export interface CheckResult {
  /** Check id. */
  checkId: CheckId;
  /** Datasets the run covered. */
  datasetIds: Id[];
  /** Outcome. */
  status: CheckStatus;
  /** Highest finding severity, or `ok`. */
  severity: CheckSeverityOrOk;
  /** Counts (`findings`, `entitiesChecked`, `rowsChecked`, or check-specific keys). */
  counts: Record<string, number>;
  /** Sum of hours involved in findings. */
  hoursInvolved: number;
  /** Findings. */
  findings: Finding[];
  /** Thresholds in effect for the run. */
  thresholdsUsed: Record<string, ThresholdValue>;
  /** Headline value for checks that report a single number (e.g. RB-09 share 0.0689). */
  value?: Scalar;
  /** Summary sentence (e.g. RB status text `Info – corrections are netted into the weekly totals`). */
  summary?: string;
  /** Error message when `status = 'error'`. */
  error?: string;
  /**
   * Why the check did not run when `status = 'not-enough-data'` (e.g. `no PSR rows in the current scope`). The app
   * shows such checks as "Not run" – never as OK – with this reason.
   */
  notRunReason?: string;
}
