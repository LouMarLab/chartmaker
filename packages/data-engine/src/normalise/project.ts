/**
 * Project-code canonicalisation (DATA_DICTIONARY §1.7, research B §6).
 *
 * @packageDocumentation
 */
import type { HullCode, ProjectCopyKind } from '@chartmaker/contracts';

/** Result of canonicalising one raw project spelling. */
export interface CanonicalProject {
  /** Raw spelling as found (kept verbatim). */
  raw: string;
  /** Canonical hull (`S040`), or the upper-cased raw text when unrecognised. */
  canonical: HullCode;
  /** Suffix after the code (`aa-1`, `IMS - 12/25`), `''` for primaries. */
  suffix: string;
  /** Suffix present → copy / snapshot / what-if. */
  isCopy: boolean;
  /** Copy kind for display (copies only). */
  copyKind?: ProjectCopyKind;
  /** `false` when the text did not match the pattern (warning `unrecognised-project`, X-03). */
  recognised: boolean;
}

const PROJECT_RE = /^(?:(ST|S|T)\s*\.?\s*)?(\d{2,3})(.*)$/i;

/** Copy kind of a suffix (rule 6). */
export function copyKindOf(suffix: string): ProjectCopyKind {
  if (/^IMS/i.test(suffix)) return 'snapshot-ims';
  if (/^REV \d+/i.test(suffix)) return 'snapshot-revision';
  if (/SIM/i.test(suffix)) return 'what-if';
  if (/^\d+$|^[a-z]+-\d+$/i.test(suffix)) return 'copy';
  return 'partial';
}

const cache = new Map<string, CanonicalProject>();

/**
 * Canonicalises a raw project / ship code:
 * collapse whitespace → match `^(?:(ST|S|T)\s*\.?\s*)?(\d{2,3})(.*)$` → 3 digits without prefix get `S`,
 * `S` + 2 digits is left-padded → suffix (without leading `-`, `.`, `_`, spaces) marks a copy.
 *
 * @example canonicalProject('S.040aa-1') // { canonical: 'S040', suffix: 'aa-1', isCopy: true, copyKind: 'copy' }
 */
export function canonicalProject(raw: string): CanonicalProject {
  const hit = cache.get(raw);
  if (hit) return hit;
  const s = raw.replace(/\s+/g, ' ').trim();
  const m = PROJECT_RE.exec(s);
  let out: CanonicalProject;
  if (!m || (m[1] === undefined && m[2]!.length !== 3)) {
    out = { raw, canonical: s.toUpperCase(), suffix: '', isCopy: false, recognised: false };
  } else {
    const prefix = (m[1] ?? 'S').toUpperCase();
    let digits = m[2]!;
    if (prefix === 'S' && digits.length === 2) digits = `0${digits}`;
    const suffix = m[3]!.replace(/^[\s\-._]+/, '').trim();
    out = { raw, canonical: `${prefix}${digits}`, suffix, isCopy: suffix !== '', recognised: true };
    if (out.isCopy) out.copyKind = copyKindOf(suffix);
  }
  if (cache.size > 10_000) cache.clear();
  cache.set(raw, out);
  return out;
}

/**
 * The Rebalancing workbook's default "Hulls counted in capacity history" (Inputs H44:H57).
 * T.120/T.121 are kept for workbook parity although they duplicate ST01/S.040 and ST02 (H-08).
 */
export const DEFAULT_COUNTED_HULLS: readonly string[] = [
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
];

/** Case-insensitive, trimmed membership test against a counted-hull list (raw P6 short names). */
export function makeCountedMatcher(list: readonly string[]): (project: string) => boolean {
  const set = new Set(list.map((p) => p.trim().toUpperCase()));
  return (project) => set.has(project.trim().toUpperCase());
}

/** Known ship names from the PSR (used when no PSR is loaded). */
export const KNOWN_SHIP_NAMES: Readonly<Record<string, string>> = {
  S035: 'NSMV III',
  S036: 'NSMV IV',
  S037: 'NSMV V',
  S038: 'SRIV I',
  S040: 'CV3600 Aloha Class-L I',
  S041: 'CV3600 Aloha Class-L II',
  S042: 'CV3600 Aloha Class-L II',
};
