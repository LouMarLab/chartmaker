/**
 * Parse-report bookkeeping shared by every parser: read/skipped items, aggregated warnings and
 * per-sheet summaries.
 *
 * @packageDocumentation
 */
import type {
  CellKind,
  ParseItem,
  ParseWarning,
  ParseWarningLevel,
  SheetParseSummary,
  SourceRef,
} from '@chartmaker/contracts';
import type { SheetData } from '../io/xlsx/sheet';

/** Example locations kept per aggregated warning. */
export const MAX_WARNING_REFS = 20;

/** Collects items, warnings and sheet summaries for one upload. */
export class ParseContext {
  readonly fileName: string;
  readonly items: ParseItem[] = [];
  readonly sheets: SheetParseSummary[] = [];
  private readonly warningMap = new Map<string, ParseWarning>();

  constructor(fileName: string) {
    this.fileName = fileName;
  }

  /** Source reference in this file. */
  ref(sheet: string, cellOrRange: string, row?: number): SourceRef {
    const r: SourceRef = { fileName: this.fileName, sheet };
    if (cellOrRange.includes(':')) r.range = cellOrRange;
    else r.cell = cellOrRange;
    if (row !== undefined) r.row = row;
    return r;
  }

  /**
   * Adds (or aggregates into) a warning. Warnings with the same `code` and `key` are merged: the count
   * grows and up to {@link MAX_WARNING_REFS} example references are kept.
   */
  warn(
    code: string,
    level: ParseWarningLevel,
    message: string,
    opts: { key?: string; ref?: SourceRef; count?: number } = {},
  ): void {
    const k = `${code}|${opts.key ?? message}`;
    const add = opts.count ?? 1;
    const w = this.warningMap.get(k);
    if (w) {
      w.count = (w.count ?? 1) + add;
      if (opts.ref && (w.sourceRefs?.length ?? 0) < MAX_WARNING_REFS) {
        (w.sourceRefs ??= []).push(opts.ref);
      }
      return;
    }
    const nw: ParseWarning = { code, level, message, count: add };
    if (opts.ref) nw.sourceRefs = [opts.ref];
    this.warningMap.set(k, nw);
  }

  /** Records an item read or skipped. */
  item(item: ParseItem): void {
    this.items.push(item);
  }

  /** Records a skipped item with a reason. */
  skip(
    scope: ParseItem['scope'],
    description: string,
    reasonCode: string,
    reason: string,
    sourceRef?: SourceRef,
    count?: number,
  ): void {
    const it: ParseItem = { action: 'skipped', scope, description, reasonCode, reason };
    if (sourceRef) it.sourceRef = sourceRef;
    if (count !== undefined) it.count = count;
    this.items.push(it);
  }

  /** Adds a sheet summary. */
  sheet(summary: SheetParseSummary): void {
    this.sheets.push(summary);
  }

  /** Warnings in insertion order. */
  warnings(): ParseWarning[] {
    return [...this.warningMap.values()];
  }
}

/** Used range of a sheet: its `<dimension>` when present, else computed from the cells. */
export function usedRange(sheet: SheetData): string | undefined {
  if (sheet.dimension) return sheet.dimension;
  return sheet.maxRow > 0 ? `A1:${colName(sheet.maxCol)}${sheet.maxRow}` : undefined;
}

function colName(col: number): string {
  let n = col;
  let s = '';
  while (n > 0) {
    s = String.fromCharCode(65 + ((n - 1) % 26)) + s;
    n = Math.floor((n - 1) / 26);
  }
  return s;
}

/** Classified numeric slot. */
export interface SlotValue {
  /** Cell kind. */
  kind: CellKind;
  /** Number (null unless kind is number/zero/negative). */
  value: number | null;
  /** Text for `na`, `value-error`, `text`. */
  text?: string;
}

/**
 * Classifies a cell that should hold a number (DATA_DICTIONARY §1.4): blank (absent / empty / whitespace),
 * number, zero, negative, `#N/A` → na, other errors → value-error, other text (and booleans) → text.
 */
export function classifySlot(sheet: SheetData, row: number, col: number): SlotValue {
  const v = sheet.value(row, col);
  if (v === null) return { kind: 'blank', value: null };
  if (typeof v === 'number') {
    return { kind: v === 0 ? 'zero' : v < 0 ? 'negative' : 'number', value: v };
  }
  const t = sheet.type(row, col);
  if (t === 'error')
    return { kind: v === '#N/A' ? 'na' : 'value-error', value: null, text: String(v) };
  if (typeof v === 'boolean') return { kind: 'text', value: null, text: v ? 'TRUE' : 'FALSE' };
  if (v.trim() === '') return { kind: 'blank', value: null };
  return { kind: 'text', value: null, text: v };
}

/** Empty cell-kind counter. */
export function emptyKindCounts(): Record<CellKind, number> {
  return { number: 0, zero: 0, negative: 0, blank: 0, na: 0, 'value-error': 0, text: 0 };
}

/**
 * Looks `key` up in a constant table keyed by cell text, own properties only: a cell reading `constructor`,
 * `toString` or `__proto__` must never resolve to an `Object.prototype` member (m12).
 */
export function lookup<T>(table: Readonly<Record<string, T>>, key: string): T | undefined {
  return Object.hasOwn(table, key) ? table[key] : undefined;
}

/** An empty record without a prototype, for keys taken from cell text (`__proto__` is then a plain key). */
export function textRecord<T>(): Record<string, T> {
  return Object.create(null) as Record<string, T>;
}

/** Normalises a label for comparisons: trimmed, inner whitespace collapsed, lower-case. */
export function norm(s: string | null | undefined): string {
  return (s ?? '').replace(/\s+/g, ' ').trim().toLowerCase();
}
