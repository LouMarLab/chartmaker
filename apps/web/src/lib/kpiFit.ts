/**
 * KPI value fitting (CM-07): the value's font size follows the tile, and when even the smallest size would not fit
 * the full number, compact notation (`2.48 M`) is shown instead – never clipped, never an inner scrollbar. The exact
 * value stays in the tooltip and the accessible name.
 */

/** Largest and smallest KPI value font sizes (px). */
export const KPI_FONT_MAX = 40;
export const KPI_FONT_MIN = 16;
/** Average advance of a tabular digit (and of most other characters in a formatted number), in em. */
const CHAR_EM = 0.6;
/** Line height of the value (matches `.kpi-value`). */
const LINE = 1.15;

/** `2478919` → `2.48 M`, `15320` → `15.3 k`, `512` → `512`; three significant digits, sign kept. */
export function compactNumber(v: number): string {
  const a = Math.abs(v);
  const units: [number, string][] = [
    [1e12, 'T'],
    [1e9, 'B'],
    [1e6, 'M'],
    [1e3, 'k'],
  ];
  for (const [n, u] of units) {
    if (a >= n) {
      const x = a / n;
      const digits = x >= 100 ? 0 : x >= 10 ? 1 : 2;
      return `${v < 0 ? '−' : ''}${x.toFixed(digits)} ${u}`;
    }
  }
  return `${v < 0 ? '−' : ''}${Number.isInteger(a) ? a : a.toFixed(a >= 10 ? 1 : 2)}`;
}

/** Font size (px) at which `chars` characters fit `width` × `height`, capped at {@link KPI_FONT_MAX}. */
export function fitFontPx(chars: number, width: number, height: number): number {
  const byWidth = width / Math.max(1, chars * CHAR_EM);
  const byHeight = height / LINE;
  return Math.max(0, Math.floor(Math.min(KPI_FONT_MAX, byWidth, byHeight)));
}

/** What to show in a box of `width` × `height` px: the full text when it fits at ≥ the minimum size, else compact. */
export function fitKpi(full: string, compact: string | null, width: number, height: number): { text: string; fontPx: number; compact: boolean } {
  const f = fitFontPx(full.length, width, height);
  if (f >= KPI_FONT_MIN || compact === null || compact === full) return { text: full, fontPx: Math.max(KPI_FONT_MIN, f), compact: false };
  return { text: compact, fontPx: Math.max(10, Math.min(KPI_FONT_MAX, fitFontPx(compact.length, width, height))), compact: true };
}
