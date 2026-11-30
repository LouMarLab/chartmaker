/**
 * Threshold profiles: defaults derived from the check definitions, profile resolution (with shared keys) and
 * validation of values against each threshold's type, options and min/max.
 *
 * @packageDocumentation
 */
import type {
  CheckDefinition,
  ThresholdDef,
  ThresholdProfile,
  ThresholdProfileBody,
  ThresholdValue,
} from '@chartmaker/contracts';
import { SHARED_THRESHOLD_OWNERS } from '../define';
import { CHECK_DEFINITIONS } from '../registry';
import type { ThresholdMap } from '../types';

/** Default threshold values of every check (`defaults[checkId][key]`), from the definitions. */
export function defaultThresholds(
  defs: readonly CheckDefinition[] = CHECK_DEFINITIONS,
): Record<string, Record<string, ThresholdValue>> {
  const out: Record<string, Record<string, ThresholdValue>> = {};
  for (const d of defs) {
    const m: Record<string, ThresholdValue> = {};
    for (const t of d.thresholds) m[t.key] = Array.isArray(t.default) ? [...t.default] : t.default;
    out[d.id] = m;
  }
  return out;
}

/** The built-in "Workbook defaults" profile: no overrides, every threshold at its catalogue default. */
export const WORKBOOK_DEFAULTS_PROFILE: Readonly<ThresholdProfile> = Object.freeze({
  id: 'builtin:workbook-defaults',
  name: 'Workbook defaults',
  values: {},
  isTeamDefault: false,
});

/**
 * Resolves a profile to the thresholds in effect per check: catalogue defaults, then shared keys set on their owner
 * check (e.g. `spikeWeeks` on PVA-04 applies to PVA-05 and PVA-11), then each check's own overrides. Values for
 * unknown checks or keys are ignored (see {@link validateProfile}).
 */
export function resolveThresholds(
  profile?: ThresholdProfileBody | null,
  defs: readonly CheckDefinition[] = CHECK_DEFINITIONS,
): Record<string, ThresholdMap> {
  const out = defaultThresholds(defs);
  const values = profile?.values ?? {};
  for (const d of defs) {
    const m = out[d.id]!;
    for (const t of d.thresholds) {
      const owner = SHARED_THRESHOLD_OWNERS[t.key];
      const shared = owner && owner !== d.id ? values[owner]?.[t.key] : undefined;
      if (shared !== undefined) m[t.key] = shared;
      const own = values[d.id]?.[t.key];
      if (own !== undefined) m[t.key] = own;
    }
  }
  return out;
}

/** One validation problem of a profile. */
export interface ThresholdIssue {
  checkId: string;
  key: string;
  message: string;
}

/** Validates one threshold value; `null` when valid. */
export function validateThresholdValue(t: ThresholdDef, value: unknown): string | null {
  const listUnits = new Set(['week-list', 'code-list']);
  if (listUnits.has(t.unit) || Array.isArray(t.default)) {
    if (!Array.isArray(value) || !value.every((v) => typeof v === 'string'))
      return `${t.label} must be a list of text values`;
    if (t.unit === 'week-list' && !value.every((v) => /^W?\d{1,2}$/i.test(v.trim())))
      return `${t.label} must list week numbers (e.g. 14, 36)`;
    return null;
  }
  if (typeof t.default === 'string') {
    if (typeof value !== 'string') return `${t.label} must be text`;
    if (t.options && !t.options.includes(value))
      return `${t.label} must be one of ${t.options.join(', ')}`;
    return null;
  }
  if (typeof value !== 'number' || !Number.isFinite(value)) return `${t.label} must be a number`;
  if (t.min !== undefined && value < t.min) return `${t.label} must be at least ${t.min}`;
  if (t.max !== undefined && value > t.max) return `${t.label} must be at most ${t.max}`;
  return null;
}

/** Validates every value of a profile against the definitions; an empty list means valid. */
export function validateProfile(
  profile: ThresholdProfileBody,
  defs: readonly CheckDefinition[] = CHECK_DEFINITIONS,
): ThresholdIssue[] {
  const issues: ThresholdIssue[] = [];
  const byId = new Map(defs.map((d) => [d.id, d]));
  for (const [checkId, values] of Object.entries(profile.values ?? {})) {
    const d = byId.get(checkId);
    if (!d) {
      issues.push({ checkId, key: '', message: `unknown check ${checkId}` });
      continue;
    }
    for (const [key, value] of Object.entries(values)) {
      const t = d.thresholds.find((x) => x.key === key);
      if (!t) {
        issues.push({ checkId, key, message: `${checkId} has no threshold "${key}"` });
        continue;
      }
      const m = validateThresholdValue(t, value);
      if (m) issues.push({ checkId, key, message: `${checkId}: ${m}` });
    }
  }
  for (const id of profile.disabledChecks ?? [])
    if (!byId.has(id))
      issues.push({ checkId: id, key: '', message: `unknown check ${id} in disabledChecks` });
  for (const [id, s] of Object.entries(profile.severityOverrides ?? {})) {
    if (!byId.has(id))
      issues.push({ checkId: id, key: '', message: `unknown check ${id} in severityOverrides` });
    else if (!['info', 'review', 'high'].includes(s))
      issues.push({ checkId: id, key: '', message: `invalid severity ${String(s)}` });
  }
  return issues;
}
