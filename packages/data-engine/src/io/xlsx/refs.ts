/**
 * A1 reference helpers (1-based rows and columns).
 *
 * @packageDocumentation
 */

/** Column number (1-based) → letters (`1` → `A`, `27` → `AA`). */
export function colToLetters(col: number): string {
  let n = col;
  let s = '';
  while (n > 0) {
    const r = (n - 1) % 26;
    s = String.fromCharCode(65 + r) + s;
    n = Math.floor((n - 1) / 26);
  }
  return s;
}

/** Letters → column number (`AA` → 27); case-insensitive. Returns 0 for empty input. */
export function lettersToCol(letters: string): number {
  let n = 0;
  for (let i = 0; i < letters.length; i++) {
    const c = letters.charCodeAt(i) & ~32; // upper-case
    n = n * 26 + (c - 64);
  }
  return n;
}

/** `row`, `col` → `B12`. */
export function cellRef(row: number, col: number): string {
  return `${colToLetters(col)}${row}`;
}

/** Parses `B12` / `$B$12` → `{ row, col }`, or `null`. */
export function parseCellRef(ref: string): { row: number; col: number } | null {
  const m = /^\$?([A-Za-z]{1,3})\$?(\d+)$/.exec(ref.trim());
  if (!m) return null;
  return { row: Number(m[2]), col: lettersToCol(m[1]!) };
}

/** A1 range bounds. */
export interface RangeBounds {
  top: number;
  left: number;
  bottom: number;
  right: number;
}

/** Parses `A1:B3` (or a single cell) → bounds, or `null`. */
export function parseRange(ref: string): RangeBounds | null {
  const [a, b] = ref.split(':');
  const p = parseCellRef(a ?? '');
  const q = b === undefined ? p : parseCellRef(b);
  if (!p || !q) return null;
  return {
    top: Math.min(p.row, q.row),
    left: Math.min(p.col, q.col),
    bottom: Math.max(p.row, q.row),
    right: Math.max(p.col, q.col),
  };
}

/** Formats a range (single cell when both corners are equal). */
export function rangeRef(top: number, left: number, bottom: number, right: number): string {
  const a = cellRef(top, left);
  const b = cellRef(bottom, right);
  return a === b ? a : `${a}:${b}`;
}
