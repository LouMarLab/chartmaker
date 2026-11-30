/** Number and text formatting for the UI (en-US, deterministic). */

const int = new Intl.NumberFormat('en-US', { maximumFractionDigits: 0 });
const one = new Intl.NumberFormat('en-US', { minimumFractionDigits: 1, maximumFractionDigits: 1 });
const two = new Intl.NumberFormat('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

/** `1,234` (null → en dash). */
export function fmtInt(v: number | null | undefined): string {
  return v === null || v === undefined || !Number.isFinite(v) ? '–' : int.format(v);
}

/** `1,234.5`. */
export function fmt1(v: number | null | undefined): string {
  return v === null || v === undefined || !Number.isFinite(v) ? '–' : one.format(v);
}

/** `1,234.56`. */
export function fmt2(v: number | null | undefined): string {
  return v === null || v === undefined || !Number.isFinite(v) ? '–' : two.format(v);
}

/** Fraction → `15.8%` (digits default 1). */
export function fmtPct(v: number | null | undefined, digits = 1): string {
  if (v === null || v === undefined || !Number.isFinite(v)) return '–';
  return `${(v * 100).toFixed(digits)}%`;
}

/** Signed delta `+1,234` / `−1,234`. */
export function fmtDelta(v: number | null | undefined): string {
  if (v === null || v === undefined || !Number.isFinite(v)) return '–';
  if (Math.abs(v) < 0.5) return '0';
  return `${v > 0 ? '+' : '−'}${int.format(Math.abs(v))}`;
}

/** Any scalar for display. */
export function fmtValue(v: unknown): string {
  if (v === null || v === undefined || v === '') return '(blank)';
  if (typeof v === 'number') return Number.isInteger(v) ? fmtInt(v) : fmt2(v);
  if (typeof v === 'boolean') return v ? 'Yes' : 'No';
  return String(v);
}

/** Bytes → `1.2 MB`. */
export function fmtBytes(n: number | undefined): string {
  if (n === undefined) return '';
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`;
  return `${(n / 1024 / 1024).toFixed(1)} MB`;
}

/** Pluralises a count: `3 findings`. */
export function plural(n: number, one: string, many = `${one}s`): string {
  return `${fmtInt(n)} ${n === 1 ? one : many}`;
}

let seq = 0;
/** Short unique id for UI objects (not for data). */
export function uid(prefix = 'id'): string {
  seq += 1;
  const rnd = typeof crypto !== 'undefined' && 'randomUUID' in crypto ? crypto.randomUUID().slice(0, 8) : String(seq);
  return `${prefix}-${rnd}-${seq.toString(36)}`;
}
