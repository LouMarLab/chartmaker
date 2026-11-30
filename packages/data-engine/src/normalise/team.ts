/**
 * Team-code rules (DATA_DICTIONARY §1.8). Codes are text; never coerce to numbers.
 *
 * @packageDocumentation
 */
import type { TeamClass } from '@chartmaker/contracts';

/** Trade family names (Rebalancing `Inputs!B44:C53`). */
export const DEFAULT_FAMILY_NAMES: Readonly<Record<string, string>> = {
  '60': 'Production general',
  '61': 'Outfitting',
  '62': 'Engine room',
  '63': 'Prefab',
  '64': 'Section assembly',
  '65': 'Hull erection',
  '66': 'Shop outfitting',
  '67': 'Paint',
  '68': 'Test & commissioning',
  '69': 'Field support',
};

/** Indirect 6xx codes besides supervisors (600–607, 693, 697, 699). */
const INDIRECT = new Set([
  '600',
  '601',
  '602',
  '603',
  '604',
  '605',
  '606',
  '607',
  '693',
  '697',
  '699',
]);

/** Codes excluded from productivity comparison by default (indirect "as reported"). */
export const NOT_COMPARABLE_CODES: ReadonlySet<string> = new Set(['693', '697']);

/** Trims a code cell to text (`6100`, `P600`). Numbers are written without decimals when integral. */
export function codeText(v: string | number | boolean | null | undefined): string | null {
  if (v === null || v === undefined) return null;
  if (typeof v === 'number') return Number.isInteger(v) ? String(v) : String(v);
  if (typeof v === 'boolean') return v ? 'TRUE' : 'FALSE';
  const s = v.trim();
  return s === '' ? null : s;
}

/** Trade family = first two characters of a 6xx/7xx(x) numeric code; `null` otherwise. */
export function familyOf(code: string): string | null {
  return /^[67]\d{2,3}$/.test(code) ? code.slice(0, 2) : null;
}

/** First two characters of the team text (P6 rule used on fact rows, `6100` → `61`). */
export function familyPrefix(code: string): string {
  return code.slice(0, 2);
}

/** 4-digit department-level code used as Team (`6100` … `6900`, also `6000`). */
export function isDepartmentCode(code: string): boolean {
  return /^6\d00$/.test(code);
}

/** Supervisor code `6x0` (610 … 690). 600 is Production General, not a supervisor. */
export function isSupervisorCode(code: string): boolean {
  return /^6[1-9]0$/.test(code);
}

/** Team text starts with `6` (the 600s model scope). */
export function isSixHundreds(code: string): boolean {
  return code.startsWith('6');
}

/** Expected department: 60x → P600; 6[1-9]x → 6[1-9]00; 6[1-9]00 → itself; 7xx → 7100. */
export function expectedDepartment(code: string): string | null {
  if (/^6[1-9]00$/.test(code)) return code;
  if (/^60\d$/.test(code)) return 'P600';
  const m = /^6([1-9])\d$/.exec(code);
  if (m) return `6${m[1]}00`;
  if (/^7\d\d$/.test(code)) return '7100';
  return null;
}

/** Class by code rule (used when no PSR class is known). */
export function classByRule(code: string): TeamClass | null {
  if (/^7\d\d$/.test(code)) return 'Fixed price';
  if (!/^6\d\d$/.test(code)) return null;
  if (INDIRECT.has(code) || isSupervisorCode(code)) return 'Indirect';
  return 'Direct';
}

/** Default comparable flag: Direct 3-digit 6xx, not a supervisor, not in {693, 697}. */
export function defaultComparable(code: string, cls: TeamClass | null): boolean {
  return (
    cls === 'Direct' &&
    /^6\d\d$/.test(code) &&
    !isSupervisorCode(code) &&
    !NOT_COMPARABLE_CODES.has(code)
  );
}

/** Splits a block title `612 - General Services` → `{ code: '612', name: 'General Services' }`. */
export function splitBlockTitle(title: string): { code: string; name: string } | null {
  const m = /^\s*(\d{3,4})\s*(?:[-–]\s*)?(.*)$/.exec(title);
  if (!m) return null;
  return { code: m[1]!, name: m[2]!.replace(/\s+/g, ' ').trim() };
}
