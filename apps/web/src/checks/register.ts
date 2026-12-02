/**
 * Pure helpers of the check register (Checks page): deterministic ordering, the "Not run" split of the check results
 * and the evidence of a finding (the numbers behind it, the rule with its thresholds, the data it read). No React.
 */
import { CHECK_IDS, SEVERITY_ORDER, type CheckResult, type CheckRunSummary, type Finding, type Scalar, type ThresholdValue } from '@chartmaker/contracts';

const CATALOGUE = new Map(CHECK_IDS.map((id, i) => [id, i]));
const cmp = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);

/**
 * Register order: severity (high first), hours involved (largest first), catalogue order of the check, then the
 * finding id – a total order, so the same findings always list the same way whatever the upload order (QA CM-05).
 */
export function compareFindings(a: Finding, b: Finding): number {
  return (
    SEVERITY_ORDER.indexOf(b.severity) - SEVERITY_ORDER.indexOf(a.severity) ||
    (b.hours ?? 0) - (a.hours ?? 0) ||
    (CATALOGUE.get(a.checkId) ?? 999) - (CATALOGUE.get(b.checkId) ?? 999) ||
    cmp(a.id, b.id)
  );
}

/** Checks that ran (ok, finding, error) and checks that did not (`not-enough-data`) – QA CM-03. */
export function runCounts(checks: Pick<CheckRunSummary, 'results'> | null): { ran: number; notRun: number; total: number; notRunResults: CheckResult[] } {
  const results = checks?.results ?? [];
  const notRunResults = results.filter((r) => r.status === 'not-enough-data');
  return { ran: results.length - notRunResults.length, notRun: notRunResults.length, total: results.length, notRunResults };
}

/** `zeroPlannedWorked` → `Zero planned worked`; keys with spaces or colons are kept. */
export function humanKey(key: string): string {
  if (/[\s:]/.test(key)) return key.charAt(0).toUpperCase() + key.slice(1);
  const words = key
    .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
    .replace(/([A-Z]+)([A-Z][a-z])/g, '$1 $2')
    .toLowerCase();
  return words.charAt(0).toUpperCase() + words.slice(1);
}

/** A finding value for the Evidence panel: shares as %, ratios with 2 decimals, hours and counts with separators. */
export function evidenceValue(key: string, v: Scalar | ThresholdValue | undefined): string {
  if (Array.isArray(v)) return v.join(', ');
  if (v === null || v === undefined || v === '') return '–';
  if (typeof v === 'boolean') return v ? 'Yes' : 'No';
  if (typeof v !== 'number') return String(v);
  if (!Number.isFinite(v)) return String(v);
  if (/share|pct|percent|relative|growth|swing/i.test(key) && Math.abs(v) <= 5) return `${(v * 100).toLocaleString('en-US', { maximumFractionDigits: 2 })}%`;
  if (/ratio|multiple|z$|zscore/i.test(key)) return v.toLocaleString('en-US', { maximumFractionDigits: 2 });
  if (Number.isInteger(v)) return v.toLocaleString('en-US');
  return v.toLocaleString('en-US', { maximumFractionDigits: Math.abs(v) >= 100 ? 0 : 2 });
}

/** The rule of a check in words with its thresholds filled in (`share > {high}` → `share > 0.25`). */
export function ruleText(logic: string, thresholds: Record<string, ThresholdValue>): string {
  return logic.replace(/\{(\w+)\}/g, (m, k: string) => (k in thresholds ? evidenceValue(k, thresholds[k]) : m));
}

/** What a finding is scoped to, from its "Show me" filter (`team = 612`, `project = S.040, T.120`). */
export function findingScope(f: Finding): string[] {
  return f.showMe.filter.flatMap((c) => (c.kind === 'values' && c.field !== 'dataset' ? [`${c.field} = ${c.values.map(String).join(', ')}`] : []));
}

/**
 * The largest other findings of the same check (by hours), shown as contributors of an aggregate finding that has no
 * single source cell (QA CM-18).
 */
export function contributors(f: Finding, all: readonly Finding[], n = 5): Finding[] {
  return all
    .filter((x) => x.checkId === f.checkId && x.id !== f.id && (x.hours ?? 0) > 0)
    .sort(compareFindings)
    .slice(0, n);
}
