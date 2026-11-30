/**
 * Number formats from `xl/styles.xml`, used only as a hint whether a numeric cell is date-formatted
 * (dates are decoded by column header, never by number format – DATA_DICTIONARY §1.2).
 *
 * @packageDocumentation
 */
import { attr, elements } from './xml';

/** Built-in number format codes Excel does not write into styles.xml (ids that matter for dates). */
const BUILTIN_DATE_IDS = new Set<number>([
  14, 15, 16, 17, 18, 19, 20, 21, 22, 27, 28, 29, 30, 31, 32, 33, 34, 35, 36, 45, 46, 47, 50, 51,
  52, 53, 54, 55, 56, 57, 58,
]);

/** `true` when a number-format code displays a date or time. */
export function isDateFormatCode(code: string): boolean {
  const s = code
    .replace(/"[^"]*"/g, '') // quoted literals
    .replace(/\\./g, '') // escaped characters
    .replace(/\[(?!h\]|hh\]|m\]|mm\]|s\]|ss\])[^\]]*\]/gi, '') // colours/locales/conditions, not elapsed time
    .replace(/General/gi, '');
  return /[dmyhs]/i.test(s);
}

/** Parsed number formats per cell style index. */
export class StyleTable {
  /** numFmtId per `cellXfs` index. */
  readonly xfNumFmt: number[];
  /** Custom format codes by id. */
  readonly formats: Map<number, string>;
  private readonly dateXf: boolean[];

  constructor(xml: string | null) {
    this.formats = new Map();
    this.xfNumFmt = [];
    if (xml) {
      for (const f of elements(xml, 'numFmt')) {
        const id = Number(attr(f.tag, 'numFmtId'));
        const code = attr(f.tag, 'formatCode');
        if (Number.isFinite(id) && code !== undefined) this.formats.set(id, code);
      }
      const cx = xml.indexOf('<cellXfs');
      if (cx >= 0) {
        const end = xml.indexOf('</cellXfs>', cx);
        for (const xf of elements(xml, 'xf', cx, end < 0 ? xml.length : end)) {
          this.xfNumFmt.push(Number(attr(xf.tag, 'numFmtId') ?? 0));
        }
      }
    }
    this.dateXf = this.xfNumFmt.map((id) => this.isDateFormatId(id));
  }

  /** `true` when a number-format id is a date/time format. */
  isDateFormatId(id: number): boolean {
    const custom = this.formats.get(id);
    if (custom !== undefined) return isDateFormatCode(custom);
    return BUILTIN_DATE_IDS.has(id);
  }

  /** `true` when cell style `s` is date-formatted. */
  isDateStyle(s: number): boolean {
    return this.dateXf[s] ?? false;
  }

  /** Format code of style `s` (`General` for built-in id 0 or unknown ids). */
  formatCode(s: number): string {
    const id = this.xfNumFmt[s] ?? 0;
    return this.formats.get(id) ?? (id === 0 ? 'General' : `builtin:${id}`);
  }
}
