/**
 * Worksheet XML → compact cell store. A single forward pass over the `<sheetData>` text with `indexOf`;
 * cells are kept in typed arrays (row, column, type, number, string index, style, flags) and indexed by
 * row, so 900k-cell sheets parse in well under a second and use little memory.
 *
 * @packageDocumentation
 */
import { parseDateText } from '../../calendar/excel-serial';
import { cellRef, parseRange } from './refs';
import { attr, decodeEntities, decodeText, elements, stringItemText } from './xml';
import type { StyleTable } from './styles';

/** Value type of a stored cell. `blank` = present without a value (styled empty cell) or absent. */
export type CellType = 'blank' | 'number' | 'string' | 'boolean' | 'error';

const T_BLANK = 0;
const T_NUMBER = 1;
const T_STRING = 2;
const T_BOOL = 3;
const T_ERROR = 4;
const TYPE_NAMES: CellType[] = ['blank', 'number', 'string', 'boolean', 'error'];

const F_FORMULA = 1;
const F_SHARED_CHILD = 2;

/** One cell, materialised on demand. */
export interface Cell {
  /** 1-based row. */
  row: number;
  /** 1-based column. */
  col: number;
  /** A1 reference. */
  ref: string;
  /** Value type. */
  type: CellType;
  /** Number, string, boolean, error text (`#N/A`), or `null` for blanks. */
  value: number | string | boolean | null;
  /** The cell holds a formula (`<f>` present). Its cached result is `value` (including 0). */
  hasFormula: boolean;
  /** Formula text when written on this cell (shared-formula children have none). */
  formula?: string;
  /** Cell style index (`s`), 0 by default. */
  style: number;
}

/** Options for {@link parseSheetXml}. */
export interface SheetParseOptions {
  /** Stop after this row (detection reads only header rows). */
  maxRow?: number;
  /** Keep formula texts (default true). */
  formulas?: boolean;
}

class Grow {
  rows = new Int32Array(1024);
  cols = new Int32Array(1024);
  types = new Uint8Array(1024);
  flags = new Uint8Array(1024);
  nums = new Float64Array(1024);
  strs = new Int32Array(1024);
  styles = new Int32Array(1024);
  n = 0;

  ensure(): void {
    if (this.n < this.rows.length) return;
    const cap = this.rows.length * 2;
    const g = <T extends Int32Array | Uint8Array | Float64Array>(a: T): T => {
      const b = new (a.constructor as new (n: number) => T)(cap);
      b.set(a);
      return b;
    };
    this.rows = g(this.rows);
    this.cols = g(this.cols);
    this.types = g(this.types);
    this.flags = g(this.flags);
    this.nums = g(this.nums);
    this.strs = g(this.strs);
    this.styles = g(this.styles);
  }
}

/**
 * Cells of one worksheet. Row/column numbers are 1-based. Absent cells read as blank.
 */
export class SheetData {
  /** Sheet name. */
  readonly name: string;
  /** `<dimension ref>` as written (may be absent or stale). */
  readonly dimension: string | undefined;
  /** Merged ranges (`A1:C1`). The value lives in the top-left cell only. */
  readonly merges: string[];
  /** Highest row with a cell. */
  readonly maxRow: number;
  /** Highest column with a cell. */
  readonly maxCol: number;
  /** Number of stored cells (including styled empty cells). */
  readonly cellCount: number;
  /** `true` when parsing stopped at `maxRow` (partial read). */
  readonly partial: boolean;

  private readonly rowsA: Int32Array;
  private readonly colsA: Int32Array;
  private readonly typesA: Uint8Array;
  private readonly flagsA: Uint8Array;
  private readonly numsA: Float64Array;
  private readonly strsA: Int32Array;
  private readonly stylesA: Int32Array;
  private readonly sst: readonly string[];
  private readonly local: string[];
  private readonly formulaText: Map<number, string>;
  private readonly rowFirst: Int32Array;
  private readonly rowLast: Int32Array;
  private readonly styleTable: StyleTable | undefined;

  /** @internal */
  constructor(init: {
    name: string;
    dimension: string | undefined;
    merges: string[];
    g: Grow;
    sst: readonly string[];
    local: string[];
    formulaText: Map<number, string>;
    styles: StyleTable | undefined;
    partial: boolean;
  }) {
    const { g } = init;
    this.name = init.name;
    this.dimension = init.dimension;
    this.merges = init.merges;
    this.sst = init.sst;
    this.local = init.local;
    this.formulaText = init.formulaText;
    this.styleTable = init.styles;
    this.partial = init.partial;
    const n = g.n;
    // Ensure (row, col) order – Excel writes it, other writers usually do; sort if not.
    let sorted = true;
    for (let i = 1; i < n; i++) {
      const dr = g.rows[i]! - g.rows[i - 1]!;
      if (dr < 0 || (dr === 0 && g.cols[i]! <= g.cols[i - 1]!)) {
        sorted = false;
        break;
      }
    }
    if (sorted) {
      this.rowsA = g.rows.subarray(0, n);
      this.colsA = g.cols.subarray(0, n);
      this.typesA = g.types.subarray(0, n);
      this.flagsA = g.flags.subarray(0, n);
      this.numsA = g.nums.subarray(0, n);
      this.strsA = g.strs.subarray(0, n);
      this.stylesA = g.styles.subarray(0, n);
    } else {
      // Later duplicates of the same (row, col) win.
      const idx = Array.from({ length: n }, (_, i) => i).sort(
        (a, b) => g.rows[a]! - g.rows[b]! || g.cols[a]! - g.cols[b]! || a - b,
      );
      const keep: number[] = [];
      for (let k = 0; k < idx.length; k++) {
        const i = idx[k]!;
        const nx = idx[k + 1];
        if (nx !== undefined && g.rows[nx] === g.rows[i] && g.cols[nx] === g.cols[i]) continue;
        keep.push(i);
      }
      const m = keep.length;
      this.rowsA = new Int32Array(m);
      this.colsA = new Int32Array(m);
      this.typesA = new Uint8Array(m);
      this.flagsA = new Uint8Array(m);
      this.numsA = new Float64Array(m);
      this.strsA = new Int32Array(m);
      this.stylesA = new Int32Array(m);
      const ft = new Map<number, string>();
      keep.forEach((i, j) => {
        this.rowsA[j] = g.rows[i]!;
        this.colsA[j] = g.cols[i]!;
        this.typesA[j] = g.types[i]!;
        this.flagsA[j] = g.flags[i]!;
        this.numsA[j] = g.nums[i]!;
        this.strsA[j] = g.strs[i]!;
        this.stylesA[j] = g.styles[i]!;
        const f = this.formulaText.get(i);
        if (f !== undefined) ft.set(j, f);
      });
      this.formulaText = ft;
    }
    const count = this.rowsA.length;
    this.cellCount = count;
    let maxRow = 0;
    let maxCol = 0;
    for (let i = 0; i < count; i++) {
      if (this.rowsA[i]! > maxRow) maxRow = this.rowsA[i]!;
      if (this.colsA[i]! > maxCol) maxCol = this.colsA[i]!;
    }
    this.maxRow = maxRow;
    this.maxCol = maxCol;
    this.rowFirst = new Int32Array(maxRow + 2).fill(-1);
    this.rowLast = new Int32Array(maxRow + 2).fill(-1);
    for (let i = 0; i < count; i++) {
      const r = this.rowsA[i]!;
      if (this.rowFirst[r] === -1) this.rowFirst[r] = i;
      this.rowLast[r] = i;
    }
  }

  private find(row: number, col: number): number {
    if (row < 1 || row > this.maxRow) return -1;
    let lo = this.rowFirst[row]!;
    if (lo < 0) return -1;
    let hi = this.rowLast[row]!;
    const cols = this.colsA;
    while (lo <= hi) {
      const mid = (lo + hi) >> 1;
      const c = cols[mid]!;
      if (c === col) return mid;
      if (c < col) lo = mid + 1;
      else hi = mid - 1;
    }
    return -1;
  }

  private str(i: number): string {
    const s = this.strsA[i]!;
    return s >= 0 ? (this.sst[s] ?? '') : (this.local[-s - 2] ?? '');
  }

  /** Value type of a cell (`blank` when absent). */
  type(row: number, col: number): CellType {
    const i = this.find(row, col);
    return i < 0 ? 'blank' : TYPE_NAMES[this.typesA[i]!]!;
  }

  /** `true` when the cell is absent or has no value (an empty string counts as blank). */
  isBlank(row: number, col: number): boolean {
    const i = this.find(row, col);
    if (i < 0) return true;
    const t = this.typesA[i]!;
    return t === T_BLANK || (t === T_STRING && this.str(i) === '');
  }

  /** Raw value: number, string, boolean, error text or `null`. */
  value(row: number, col: number): number | string | boolean | null {
    const i = this.find(row, col);
    return i < 0 ? null : this.valueAt(i);
  }

  private valueAt(i: number): number | string | boolean | null {
    switch (this.typesA[i]) {
      case T_NUMBER:
        return this.numsA[i]!;
      case T_STRING:
      case T_ERROR:
        return this.str(i);
      case T_BOOL:
        return this.numsA[i] !== 0;
      default:
        return null;
    }
  }

  /** Number of a numeric cell, else `null` (text that looks numeric is **not** converted). */
  number(row: number, col: number): number | null {
    const i = this.find(row, col);
    return i >= 0 && this.typesA[i] === T_NUMBER ? this.numsA[i]! : null;
  }

  /** String of a text cell, else `null`. */
  string(row: number, col: number): string | null {
    const i = this.find(row, col);
    return i >= 0 && this.typesA[i] === T_STRING ? this.str(i) : null;
  }

  /** Error text (`#N/A`, `#VALUE!` …) of an error cell, else `null`. */
  error(row: number, col: number): string | null {
    const i = this.find(row, col);
    return i >= 0 && this.typesA[i] === T_ERROR ? this.str(i) : null;
  }

  /**
   * Text rendering used for labels and code columns: strings as is, numbers via `String()` (so a code
   * typed as a number becomes its text), booleans `TRUE`/`FALSE`, errors their text; `null` for blanks.
   */
  text(row: number, col: number): string | null {
    const v = this.value(row, col);
    if (v === null) return null;
    if (typeof v === 'boolean') return v ? 'TRUE' : 'FALSE';
    return String(v);
  }

  /** `true` when the cell holds a formula. */
  hasFormula(row: number, col: number): boolean {
    const i = this.find(row, col);
    return i >= 0 && (this.flagsA[i]! & F_FORMULA) !== 0;
  }

  /** Formula text written on the cell (`undefined` for shared-formula children and non-formulas). */
  formula(row: number, col: number): string | undefined {
    const i = this.find(row, col);
    return i < 0 ? undefined : this.formulaText.get(i);
  }

  /** Style index of a cell (0 when absent). */
  style(row: number, col: number): number {
    const i = this.find(row, col);
    return i < 0 ? 0 : this.stylesA[i]!;
  }

  /** `true` when the cell's number format is a date/time format (hint only). */
  isDateFormatted(row: number, col: number): boolean {
    const i = this.find(row, col);
    return i >= 0 && (this.styleTable?.isDateStyle(this.stylesA[i]!) ?? false);
  }

  /** Full cell record, or `undefined` when absent. */
  get(row: number, col: number): Cell | undefined {
    const i = this.find(row, col);
    return i < 0 ? undefined : this.cellAt(i);
  }

  private cellAt(i: number): Cell {
    const row = this.rowsA[i]!;
    const col = this.colsA[i]!;
    const c: Cell = {
      row,
      col,
      ref: cellRef(row, col),
      type: TYPE_NAMES[this.typesA[i]!]!,
      value: this.valueAt(i),
      hasFormula: (this.flagsA[i]! & F_FORMULA) !== 0,
      style: this.stylesA[i]!,
    };
    const f = this.formulaText.get(i);
    if (f !== undefined) c.formula = f;
    return c;
  }

  /** Columns that hold a stored cell in `row`, ascending. */
  rowColumns(row: number): number[] {
    if (row < 1 || row > this.maxRow) return [];
    const a = this.rowFirst[row]!;
    if (a < 0) return [];
    const out: number[] = [];
    for (let i = a; i <= this.rowLast[row]!; i++) out.push(this.colsA[i]!);
    return out;
  }

  /** Rows that hold at least one stored cell, ascending. */
  rowNumbers(): number[] {
    const out: number[] = [];
    for (let r = 1; r <= this.maxRow; r++) if (this.rowFirst[r]! >= 0) out.push(r);
    return out;
  }

  /** Visits every stored cell in (row, column) order. */
  forEachCell(cb: (cell: Cell) => void): void {
    for (let i = 0; i < this.cellCount; i++) cb(this.cellAt(i));
  }

  /** Number of stored formula cells without a cached value (`<f>` present, no `<v>`). */
  uncachedFormulaCount(): number {
    let n = 0;
    for (let i = 0; i < this.cellCount; i++) {
      if ((this.flagsA[i]! & F_FORMULA) !== 0 && this.typesA[i] === T_BLANK) n++;
    }
    return n;
  }
}

/** Shared-strings part → array of strings (rich-text runs concatenated, phonetic runs skipped). */
export function parseSharedStrings(xml: string | null): string[] {
  if (!xml) return [];
  const out: string[] = [];
  for (const si of elements(xml, 'si')) out.push(si.inner === null ? '' : stringItemText(si.inner));
  return out;
}

function tagAttr(xml: string, from: number, to: number, name: string): string | undefined {
  return attr(xml.slice(from, to), name);
}

/** Fast numeric parse of `xml[start, end)`; exact for ≤ 15 significant digits, else `Number()`. */
function parseNum(xml: string, start: number, end: number): number {
  let p = start;
  let neg = false;
  let c = xml.charCodeAt(p);
  if (c === 45) {
    neg = true;
    c = xml.charCodeAt(++p);
  }
  let mant = 0;
  let digits = 0;
  let scale = 0;
  let seenDot = false;
  for (; p < end; p++) {
    c = xml.charCodeAt(p);
    if (c >= 48 && c <= 57) {
      if (digits === 0 && c === 48 && !seenDot) continue; // leading zeros
      mant = mant * 10 + (c - 48);
      digits++;
      if (seenDot) scale++;
    } else if (c === 46 && !seenDot) {
      seenDot = true;
    } else {
      return Number(xml.slice(start, end));
    }
  }
  if (digits > 15 || scale > 22) return Number(xml.slice(start, end));
  if (p === start || (digits === 0 && !seenDot && end - start === (neg ? 1 : 0))) return NaN;
  const v = scale === 0 ? mant : mant / POW10[scale]!;
  return neg ? -v : v;
}

const POW10: number[] = Array.from({ length: 23 }, (_, i) => 10 ** i);

function isWs(c: number): boolean {
  return c === 32 || c === 9 || c === 10 || c === 13;
}

/**
 * Parses one worksheet part. `sst` is the workbook's shared-string table; `styles` gives number formats.
 */
export function parseSheetXml(
  name: string,
  xml: string,
  sst: readonly string[],
  styles?: StyleTable,
  opts: SheetParseOptions = {},
): SheetData {
  const maxRowOpt = opts.maxRow ?? Infinity;
  const keepFormulas = opts.formulas ?? true;
  const g = new Grow();
  const local: string[] = [];
  const formulaText = new Map<number, string>();
  let partial = false;

  const sdStart = xml.indexOf('<sheetData');
  let dimension: string | undefined;
  const dimAt = xml.indexOf('<dimension');
  if (dimAt >= 0 && (sdStart < 0 || dimAt < sdStart)) {
    dimension = tagAttr(xml, dimAt, xml.indexOf('>', dimAt) + 1, 'ref');
  }

  let pos = sdStart < 0 ? xml.length : xml.indexOf('>', sdStart) + 1;
  const selfClosingSheetData = sdStart >= 0 && xml.charCodeAt(pos - 2) === 47;
  let sdEnd = xml.length;
  let curRow = 0;
  let nextCol = 1;
  const len = xml.length;

  const pushLocal = (i: number, s: string, type: number): void => {
    local.push(s);
    g.types[i] = type;
    g.strs[i] = -(local.length - 1) - 2;
  };

  if (!selfClosingSheetData && sdStart >= 0) {
    for (;;) {
      const lt = xml.indexOf('<', pos);
      if (lt < 0) break;
      const c1 = xml.charCodeAt(lt + 1);
      const c2 = xml.charCodeAt(lt + 2);
      if (c1 === 99 /* c */ && (isWs(c2) || c2 === 62 || c2 === 47)) {
        // ---- attributes (r, t, s) scanned in place -------------------------------------------
        let p = lt + 2;
        let rS = -1;
        let rE = -1;
        let tS = -1;
        let tE = -1;
        let style = 0;
        let selfClose = false;
        let gt = -1;
        while (p < len) {
          let ch = xml.charCodeAt(p);
          while (isWs(ch)) ch = xml.charCodeAt(++p);
          if (ch === 62) {
            gt = p;
            break;
          }
          if (ch === 47) {
            selfClose = true;
            gt = xml.indexOf('>', p);
            break;
          }
          const nS = p;
          while (p < len && ch !== 61 && !isWs(ch) && ch !== 62 && ch !== 47)
            ch = xml.charCodeAt(++p);
          const nE = p;
          while (p < len && ch !== 61) ch = xml.charCodeAt(++p);
          ch = xml.charCodeAt(++p);
          while (isWs(ch)) ch = xml.charCodeAt(++p);
          const vS = p + 1;
          const vE = xml.indexOf(ch === 39 ? "'" : '"', vS);
          if (nE - nS === 1) {
            const n = xml.charCodeAt(nS);
            if (n === 114) {
              rS = vS;
              rE = vE;
            } else if (n === 116) {
              tS = vS;
              tE = vE;
            } else if (n === 115) {
              let s = 0;
              for (let k = vS; k < vE; k++) s = s * 10 + (xml.charCodeAt(k) - 48);
              style = s;
            }
          }
          p = vE + 1;
        }
        let row = curRow;
        let col = nextCol;
        if (rS >= 0) {
          let k = rS;
          let cc = 0;
          let ch = xml.charCodeAt(k);
          while (k < rE && ch >= 65) {
            cc = cc * 26 + ((ch & ~32) - 64);
            ch = xml.charCodeAt(++k);
          }
          let rr = 0;
          for (; k < rE; k++) rr = rr * 10 + (xml.charCodeAt(k) - 48);
          col = cc;
          row = rr;
        }
        nextCol = col + 1;
        if (row > maxRowOpt) {
          partial = true;
          sdEnd = lt;
          break;
        }
        // t codes: 0 = n/absent, 1 = s, 2 = str, 3 = inlineStr, 4 = b, 5 = e, 6 = d
        let tCode = 0;
        if (tS >= 0) {
          const tl = tE - tS;
          const t0 = xml.charCodeAt(tS);
          if (tl === 1)
            tCode = t0 === 115 ? 1 : t0 === 98 ? 4 : t0 === 101 ? 5 : t0 === 100 ? 6 : 0;
          else if (tl === 3 && t0 === 115) tCode = 2;
          else if (tl === 9 && t0 === 105) tCode = 3;
        }
        g.ensure();
        const i = g.n++;
        g.rows[i] = row;
        g.cols[i] = col;
        g.styles[i] = style;
        g.types[i] = T_BLANK;
        g.flags[i] = 0;
        g.nums[i] = 0;
        g.strs[i] = -1;
        if (selfClose) {
          pos = gt + 1;
          continue;
        }
        // ---- children: <f>, <v>, <is> until </c> ------------------------------------------------
        let q = gt + 1;
        let vS = -1;
        let vE = -1;
        for (;;) {
          const cl = xml.indexOf('<', q);
          if (cl < 0) {
            q = len;
            break;
          }
          const k1 = xml.charCodeAt(cl + 1);
          if (k1 === 47 /* / */) {
            // </c> (or a stray closing tag – skip it)
            const ce = xml.indexOf('>', cl);
            q = ce + 1;
            if (xml.charCodeAt(cl + 2) === 99 && xml.charCodeAt(cl + 3) === 62) break;
            continue;
          }
          const tgt = xml.indexOf('>', cl);
          const selfCl = xml.charCodeAt(tgt - 1) === 47;
          if (k1 === 102 /* f */) {
            g.flags[i] = F_FORMULA;
            if (selfCl) {
              if (xml.slice(cl, tgt).includes('shared')) g.flags[i]! |= F_SHARED_CHILD;
              q = tgt + 1;
            } else {
              const fe = xml.indexOf('</f>', tgt);
              if (fe > tgt + 1) {
                if (keepFormulas) formulaText.set(i, decodeEntities(xml.slice(tgt + 1, fe)));
              } else if (xml.slice(cl, tgt).includes('shared')) {
                g.flags[i]! |= F_SHARED_CHILD;
              }
              q = fe + 4;
            }
          } else if (k1 === 118 /* v */) {
            if (selfCl) {
              vS = tgt + 1;
              vE = tgt + 1;
              q = tgt + 1;
            } else {
              vS = tgt + 1;
              vE = xml.indexOf('</v>', vS);
              q = vE + 4;
            }
          } else if (k1 === 105 /* i */ && xml.charCodeAt(cl + 2) === 115 /* s */) {
            const ie = xml.indexOf('</is>', tgt);
            if (!selfCl && ie > 0) {
              pushLocal(i, stringItemText(xml.slice(tgt + 1, ie)), T_STRING);
              q = ie + 5;
            } else {
              pushLocal(i, '', T_STRING);
              q = tgt + 1;
            }
          } else {
            // unknown child (extLst …): skip its element
            if (selfCl) q = tgt + 1;
            else {
              const nameEnd = (() => {
                let e = cl + 1;
                while (e < tgt && !isWs(xml.charCodeAt(e)) && xml.charCodeAt(e) !== 62) e++;
                return e;
              })();
              const close = xml.indexOf(`</${xml.slice(cl + 1, nameEnd)}>`, tgt);
              q = close < 0 ? tgt + 1 : close;
            }
          }
        }
        pos = q;
        if (tCode === 3 || vS < 0) continue;
        switch (tCode) {
          case 1: {
            let s = 0;
            for (let k = vS; k < vE; k++) {
              const d = xml.charCodeAt(k);
              if (d >= 48 && d <= 57) s = s * 10 + (d - 48);
            }
            g.types[i] = T_STRING;
            g.strs[i] = s;
            break;
          }
          case 2:
            pushLocal(i, decodeText(xml.slice(vS, vE)), T_STRING);
            break;
          case 4: {
            const b = xml.slice(vS, vE).trim().toLowerCase();
            g.types[i] = T_BOOL;
            g.nums[i] = b === '1' || b === 'true' ? 1 : 0;
            break;
          }
          case 5:
            pushLocal(i, decodeEntities(xml.slice(vS, vE)), T_ERROR);
            break;
          case 6: {
            const text = xml.slice(vS, vE);
            const serial = parseDateText(text);
            if (serial !== null) {
              g.types[i] = T_NUMBER;
              g.nums[i] = serial;
            } else pushLocal(i, text, T_STRING);
            break;
          }
          default: {
            if (vE === vS) break;
            const num = parseNum(xml, vS, vE);
            if (Number.isNaN(num)) pushLocal(i, decodeText(xml.slice(vS, vE)), T_STRING);
            else {
              g.types[i] = T_NUMBER;
              g.nums[i] = num;
            }
          }
        }
        continue;
      }
      if (c1 === 114 /* r */ && c2 === 111 /* o */ && xml.charCodeAt(lt + 3) === 119 /* w */) {
        const gt = xml.indexOf('>', lt);
        const rAttr = tagAttr(xml, lt, gt + 1, 'r');
        curRow = rAttr === undefined ? curRow + 1 : Number(rAttr);
        nextCol = 1;
        if (curRow > maxRowOpt) {
          partial = true;
          sdEnd = lt;
          break;
        }
        pos = gt + 1;
        continue;
      }
      if (c1 === 47 /* / */ && xml.startsWith('/sheetData', lt + 1)) {
        sdEnd = lt;
        break;
      }
      pos = lt + 1;
    }
  }

  const merges: string[] = [];
  if (!partial) {
    const mAt = xml.indexOf('<mergeCells', sdEnd);
    if (mAt >= 0) {
      const mEnd = xml.indexOf('</mergeCells>', mAt);
      for (const m of elements(xml, 'mergeCell', mAt, mEnd < 0 ? xml.length : mEnd)) {
        const ref = attr(m.tag, 'ref');
        if (ref && parseRange(ref)) merges.push(ref);
      }
    }
  }

  return new SheetData({
    name,
    dimension,
    merges,
    g,
    sst,
    local,
    formulaText,
    styles,
    partial,
  });
}
