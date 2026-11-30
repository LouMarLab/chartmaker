/**
 * Threshold profiles (saved as `checkProfile` definitions) and insights (rule-based findings text).
 *
 * @packageDocumentation
 */
import type { Id } from '../common/primitives';
import type { CheckId, ShowMe, ThresholdValue } from './check';
import type { CheckSeverity } from './severity';

/**
 * Body of a `checkProfile` definition: threshold overrides per check. Keys not present fall back to
 * the check's defaults, so a profile only stores what the user changed.
 */
export interface ThresholdProfileBody {
  /** `values[checkId][thresholdKey] = value`. */
  values: Record<CheckId, Record<string, ThresholdValue>>;
  /** The team default profile (only a team admin may set it; one per team). */
  isTeamDefault: boolean;
  /** Checks switched off in this profile. */
  disabledChecks?: CheckId[];
  /** Severity overrides per check (e.g. downgrade P6-16 to info). */
  severityOverrides?: Record<CheckId, CheckSeverity>;
}

/** A threshold profile with its identity (the envelope id/name, flattened for convenience). */
export interface ThresholdProfile extends ThresholdProfileBody {
  /** Profile id (= definition id). */
  id: Id;
  /** Profile name. */
  name: string;
}

/**
 * One insight produced by the rule-based reasoning engine (no AI): a deterministic sentence from a
 * named template, with the numbers and thresholds behind it.
 */
export interface Insight {
  /** Stable id (rule id + entity key). */
  id: Id;
  /** Insight rule (template) id, e.g. `INS-SPIKE-MASK` (see CHECKS.md §7). */
  ruleId: string;
  /** Severity (ranking tier). */
  severity: CheckSeverity;
  /** Hours involved (ranking within a tier). */
  impactHours: number;
  /** Short title (`618 E/R & Machinery Final Outfitting – batch postings`). */
  title: string;
  /** The rendered sentence. */
  text: string;
  /** Numbers used in the sentence, by placeholder name. */
  numbers: Record<string, number>;
  /** Thresholds that made the rule fire. */
  thresholds: Record<string, ThresholdValue>;
  /** Suggested next step (Bottlenecks fix/confirm/prevent texts where they apply). */
  nextStep: string;
  /** Checks whose results fed the rule. */
  sourceCheckIds: CheckId[];
  /** Entity label (team, family, hull …). */
  entityLabel?: string;
  /** Open a demonstrating chart. */
  showMe?: ShowMe;
}

/** A sentence template of the insight engine (catalogued in CHECKS.md §7). */
export interface InsightTemplate {
  /** Rule id. */
  ruleId: string;
  /** Checks it reads. */
  sourceCheckIds: CheckId[];
  /** When the rule fires, in words. */
  when: string;
  /** Title template with `{placeholders}`. */
  title: string;
  /** Sentence template with `{placeholders}` and format hints (`{share:0%}`, `{ratio:0.00}`, `{hours:#,##0}`). */
  template: string;
  /** Next-step text template. */
  nextStep: string;
  /** Severity of the produced insight. */
  severity: CheckSeverity;
}
