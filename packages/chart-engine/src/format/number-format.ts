/**
 * Excel-style number and date formats (the subset charts need), plus `d3:` passthrough to d3-format.
 *
 * Supported number codes: `General`, `0`, `0.0`, `#,##0`, `#,##0.00`, `0%`, `0.0%`, `0.00E+00`, literal prefixes
 * and suffixes (`"h"`, `$`, `€`, `\x`), trailing thousands scaling commas (`#,##0,"k"`), fractions (`# ?/?`,
 * `# ??/??`, `?/?`, fixed denominators `# ?/8`, `0/100`), up to four sections `positive;negative;zero;text`, text
 * sections with `@` ({@link createTextFormatter}), conditions (`[>=1000]#,##0,"k";[<0]…;0`: a section is used when
 * its condition holds; the first section without a condition catches the rest; negatives matched by a condition
 * keep their minus sign) and `[Color]` brackets (ignored).
 * Supported date tokens: `yyyy yy mmmm mmm mm m dddd ddd dd d q` plus ISO extensions `ww` (ISO week, 2 digits),
 * `w` (ISO week) and `GGGG` (ISO week-year). Time tokens are not supported (charts here are day-grained).
 *
 * @packageDocumentation
 */
import { format as d3format } from 'd3-format';
import { isoWeekOf } from './dates.js';

/** A value formatter. */
export type Formatter = (value: number) => string;

const MONTHS = [
  'January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November',
  'December',
];
const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

/** Splits on `;` outside quotes. */
function splitSections(code: string): string[] {
  const out: string[] = [];
  let cur = '';
  let quoted = false;
  for (let i = 0; i < code.length; i++) {
    const ch = code[i] as string;
    if (ch === '"') quoted = !quoted;
    if (ch === '\\' && !quoted) {
      cur += ch + (code[i + 1] ?? '');
      i++;
      continue;
    }
    if (ch === ';' && !quoted) {
      out.push(cur);
      cur = '';
    } else cur += ch;
  }
  out.push(cur);
  return out;
}

/** Token of a format section: literal text or a format code run. */
interface Token {
  literal: boolean;
  text: string;
}

function tokenize(section: string): Token[] {
  const tokens: Token[] = [];
  const push = (literal: boolean, text: string): void => {
    const last = tokens[tokens.length - 1];
    if (last && last.literal === literal) last.text += text;
    else tokens.push({ literal, text });
  };
  for (let i = 0; i < section.length; i++) {
    const ch = section[i] as string;
    if (ch === '"') {
      const end = section.indexOf('"', i + 1);
      push(true, section.slice(i + 1, end < 0 ? undefined : end));
      i = end < 0 ? section.length : end;
    } else if (ch === '\\') {
      push(true, section[i + 1] ?? '');
      i++;
    } else if (ch === '[') {
      const end = section.indexOf(']', i);
      i = end < 0 ? section.length : end; // colour / condition / locale: ignored
    } else if (ch === '_') {
      push(true, ' ');
      i++;
    } else if (ch === '*') {
      i++; // fill character: ignored
    } else if ((ch === 'E' || ch === 'e') && (section[i + 1] === '+' || section[i + 1] === '-')) {
      push(false, `E${section[i + 1] as string}`);
      i++;
    } else if ('0#?.,%'.includes(ch)) {
      push(false, ch);
    } else push(true, ch);
  }
  return tokens;
}

/** True when the format code is a date format. */
export function isDateFormat(code: string): boolean {
  const stripped = code.replace(/"[^"]*"/g, '').replace(/\\./g, '').replace(/\[[^\]]*\]/g, '');
  return /(y{2,4}|m{1,4}|d{1,4}|q|w{1,2}|G{4})/i.test(stripped) && !/[0#]/.test(stripped);
}

function groupThousands(intPart: string): string {
  return intPart.replace(/\B(?=(\d{3})+(?!\d))/g, ',');
}

/** Literal text of a fraction format's prefix/suffix (quotes and escapes removed). */
function literalText(s: string): string {
  return s
    .replace(/"([^"]*)"/g, '$1')
    .replace(/\\(.)/g, '$1')
    .replace(/_./g, ' ')
    .replace(/\*./g, '');
}

/** Best fraction num/den ≈ x with den ≤ maxDen (smallest error, then smallest denominator). */
export function bestFraction(x: number, maxDen: number): [number, number] {
  let best: [number, number] = [Math.round(x), 1];
  let err = Math.abs(x - best[0]);
  for (let d = 2; d <= maxDen && err > 1e-12; d++) {
    const n = Math.round(x * d);
    const e = Math.abs(x - n / d);
    if (e < err - 1e-12) {
      best = [n, d];
      err = e;
    }
  }
  return best;
}

/** prefix · [integer code + spaces] · numerator code / denominator code or fixed denominator · suffix */
const FRACTION = /^(.*?)(?:([#0?,]+)( +))?([#0?]+)\/([#0?]+|[1-9]\d*)(.*)$/;

/** Fraction section (`# ?/?`, `# ??/??`, `?/?`, `# ?/8`) or null when the section is not a fraction. */
function fractionSection(section: string): ((abs: number) => string) | null {
  const cleaned = section.replace(/\[[^\]]*\]/g, '');
  if (!/[#0?]\/[#0?1-9]/.test(cleaned.replace(/"[^"]*"/g, ''))) return null;
  const m = FRACTION.exec(cleaned);
  if (!m) return null;
  const pre = m[1] ?? '';
  const intCode = m[2];
  const gap = m[3] ?? ' ';
  const numCode = m[4] ?? '?';
  const denCode = m[5] ?? '?';
  const post = m[6] ?? '';
  const prefix = literalText(pre);
  const suffix = literalText(post);
  const fixed = /^\d+$/.test(denCode) ? Number(denCode) : null;
  const maxDen = fixed ?? 10 ** denCode.length - 1;
  const grouping = !!intCode?.includes(',');
  const padNum = numCode.includes('?') ? numCode.length : 0;
  const padDen = fixed === null && denCode.includes('?') ? denCode.length : 0;
  return (abs: number) => {
    let whole = intCode ? Math.floor(abs) : 0;
    const frac = intCode ? abs - whole : abs;
    const [num0, den] = fixed !== null ? [Math.round(frac * fixed), fixed] : bestFraction(frac, maxDen);
    let num = num0;
    if (intCode && num === den && den > 0) {
      whole += 1;
      num = 0;
    }
    let wholeText = '';
    if (intCode && !(whole === 0 && num !== 0 && !intCode.includes('0'))) wholeText = grouping ? groupThousands(String(whole)) : String(whole);
    if (num === 0) return `${prefix}${wholeText || '0'}${suffix}`.trim();
    const fracText = `${String(num).padStart(padNum, ' ')}/${String(den).padEnd(padDen, ' ')}`;
    return `${prefix}${wholeText ? `${wholeText}${gap}` : ''}${fracText}${suffix}`.trim();
  };
}

/** Builds a formatter for one numeric section. Returns the absolute-value formatter and whether it has code. */
function numericSection(section: string): (abs: number) => string {
  const fraction = fractionSection(section);
  if (fraction) return fraction;
  const tokens = tokenize(section);
  const codeIndex = tokens.findIndex((t) => !t.literal);
  if (codeIndex < 0) return () => tokens.map((t) => t.text).join('');
  const lastCode = tokens.length - 1 - [...tokens].reverse().findIndex((t) => !t.literal);
  const prefix = tokens.slice(0, codeIndex).map((t) => t.text).join('');
  const suffix = tokens.slice(lastCode + 1).map((t) => t.text).join('');
  // Code tokens between first and last are concatenated; inner literals are kept in place of the code.
  const code = tokens
    .slice(codeIndex, lastCode + 1)
    .map((t) => (t.literal ? '' : t.text))
    .join('');
  const innerLiteral = tokens
    .slice(codeIndex, lastCode + 1)
    .filter((t) => t.literal)
    .map((t) => t.text)
    .join('');
  const percentCount = (code.match(/%/g) ?? []).length;
  const sci = /E([+-])/.exec(code);
  const mantissa = sci ? code.slice(0, sci.index) : code;
  const expDigits = sci ? code.slice(sci.index + 2).replace(/[^0#?]/g, '').length : 0;
  const body = mantissa.replace(/%/g, '');
  const trailingCommas = /,+$/.exec(body)?.[0].length ?? 0;
  const core = trailingCommas ? body.slice(0, -trailingCommas) : body;
  const dot = core.indexOf('.');
  const intCode = dot < 0 ? core : core.slice(0, dot);
  const decCode = dot < 0 ? '' : core.slice(dot + 1);
  const grouping = intCode.includes(',');
  const minInt = (intCode.match(/0/g) ?? []).length;
  const minDec = (decCode.match(/0/g) ?? []).length;
  const maxDec = (decCode.match(/[0#?]/g) ?? []).length;
  const scale = Math.pow(100, percentCount) / Math.pow(1000, trailingCommas);

  return (abs: number) => {
    let v = abs * scale;
    let expPart = '';
    if (sci) {
      let exp = v === 0 ? 0 : Math.floor(Math.log10(v));
      v = v / Math.pow(10, exp);
      if (Number(v.toFixed(maxDec)) >= 10) {
        v /= 10;
        exp += 1;
      }
      const sign = exp < 0 ? '-' : sci[1] === '+' ? '+' : '';
      expPart = `E${sign}${String(Math.abs(exp)).padStart(expDigits, '0')}`;
    }
    return prefix + numberPart(v) + innerLiteral + expPart + '%'.repeat(percentCount) + suffix;
  };

  function numberPart(v: number): string {
    let fixed = v.toFixed(maxDec);
    if (maxDec > minDec) {
      // Trim optional decimals (# and ?) down to minDec.
      const [i, d0 = ''] = fixed.split('.');
      let d = d0;
      while (d.length > minDec && d.endsWith('0')) d = d.slice(0, -1);
      fixed = d ? `${i}.${d}` : (i as string);
    }
    const [int0 = '', decPart] = fixed.split('.');
    let intPart = int0 === '0' && minInt === 0 ? '' : int0;
    intPart = intPart.padStart(minInt, '0');
    if (grouping) intPart = groupThousands(intPart);
    return decPart !== undefined ? `${intPart}.${decPart}` : intPart;
  }
}

/** Excel "General": up to 10 significant digits, exponent for very large/small magnitudes. */
export function formatGeneral(value: number): string {
  if (!Number.isFinite(value)) return String(value);
  const abs = Math.abs(value);
  if (abs !== 0 && (abs >= 1e11 || abs < 1e-9)) return value.toExponential(5).replace(/\.?0+e/, 'E').toUpperCase();
  return String(Number(value.toPrecision(10)));
}

const DATE_TOKEN = /^(yyyy|yy|mmmmm|mmmm|mmm|mm|m|dddd|ddd|dd|d|q|ww|w|GGGG)/i;

/** Splits a date code into quoted/escaped literals, date tokens and other literal characters. */
function dateTokens(code: string): { literal: boolean; text: string }[] {
  const out: { literal: boolean; text: string }[] = [];
  const s = code.replace(/\[[^\]]*\]/g, '');
  for (let i = 0; i < s.length; ) {
    const ch = s[i] as string;
    if (ch === '"') {
      const end = s.indexOf('"', i + 1);
      out.push({ literal: true, text: s.slice(i + 1, end < 0 ? undefined : end) });
      i = end < 0 ? s.length : end + 1;
    } else if (ch === '\\') {
      out.push({ literal: true, text: s[i + 1] ?? '' });
      i += 2;
    } else {
      const m = DATE_TOKEN.exec(s.slice(i));
      if (m) {
        out.push({ literal: false, text: m[0] });
        i += m[0].length;
      } else {
        out.push({ literal: true, text: ch });
        i++;
      }
    }
  }
  return out;
}

function dateFormatter(code: string): Formatter {
  const tokens = dateTokens(code);
  return (ms: number) => {
    const d = new Date(ms);
    const y = d.getUTCFullYear();
    const mo = d.getUTCMonth();
    const day = d.getUTCDate();
    const wd = d.getUTCDay();
    const iso = isoWeekOf(ms);
    let out = '';
    for (const t of tokens) {
      if (t.literal) {
        out += t.text;
        continue;
      }
      switch (t.text.toLowerCase()) {
        case 'yyyy':
          out += String(y);
          break;
        case 'yy':
          out += String(y % 100).padStart(2, '0');
          break;
        case 'mmmmm':
          out += (MONTHS[mo] as string)[0] as string;
          break;
        case 'mmmm':
          out += MONTHS[mo] as string;
          break;
        case 'mmm':
          out += (MONTHS[mo] as string).slice(0, 3);
          break;
        case 'mm':
          out += String(mo + 1).padStart(2, '0');
          break;
        case 'm':
          out += String(mo + 1);
          break;
        case 'dddd':
          out += DAYS[wd] as string;
          break;
        case 'ddd':
          out += (DAYS[wd] as string).slice(0, 3);
          break;
        case 'dd':
          out += String(day).padStart(2, '0');
          break;
        case 'd':
          out += String(day);
          break;
        case 'q':
          out += String(Math.floor(mo / 3) + 1);
          break;
        case 'ww':
          out += String(iso.week).padStart(2, '0');
          break;
        case 'w':
          out += String(iso.week);
          break;
        default:
          out += String(iso.year); // GGGG
      }
    }
    return out;
  };
}

/**
 * Creates a formatter from an Excel-style code (or `d3:<specifier>`). `undefined`/`General` → General.
 */
export function createFormatter(code: string | undefined): Formatter {
  if (!code || code.toLowerCase() === 'general') return formatGeneral;
  if (code.startsWith('d3:')) {
    const f = d3format(code.slice(3));
    return (v) => f(v);
  }
  if (isDateFormat(code)) return dateFormatter(code);
  // Text sections (`@`) never format numbers; a code that is only a text section formats numbers as General.
  const sections = splitSections(code).filter((sec) => !isTextSection(sec));
  if (sections.length === 0) return formatGeneral;
  const conditions = sections.map(sectionCondition);
  if (conditions.some((c) => c !== null)) {
    const fmts = sections.map((sec) => numericSection(sec));
    return (v: number) => {
      if (!Number.isFinite(v)) return '';
      for (let i = 0; i < fmts.length; i++) {
        const c = conditions[i];
        if (c && !c(v)) continue;
        const out = (fmts[i] as (abs: number) => string)(Math.abs(v));
        return v < 0 && /[1-9]/.test(out) ? `-${out}` : out;
      }
      return '#';
    };
  }
  const pos = numericSection(sections[0] ?? '');
  const neg = sections[1] !== undefined && sections[1] !== '' ? numericSection(sections[1]) : null;
  const zero = sections[2] !== undefined && sections[2] !== '' ? numericSection(sections[2]) : null;
  return (v: number) => {
    if (!Number.isFinite(v)) return '';
    if (v === 0 && zero) return zero(0);
    if (v < 0) {
      if (neg) return neg(-v);
      const s = pos(-v);
      // Do not print "-0" when rounding swallows the value.
      return /[1-9]/.test(s) ? `-${s}` : s;
    }
    return pos(v);
  };
}

/** True when a section is a text section (an `@` outside quotes). */
function isTextSection(section: string): boolean {
  return section.replace(/"[^"]*"/g, '').replace(/\\./g, '').includes('@');
}

/** The `[>=n]`-style condition of a section, or null. */
function sectionCondition(section: string): ((v: number) => boolean) | null {
  const m = /\[(<=|>=|<>|<|>|=)\s*(-?\d+(?:\.\d+)?(?:[eE][+-]?\d+)?)\]/.exec(section.replace(/"[^"]*"/g, ''));
  if (!m) return null;
  const n = Number(m[2]);
  switch (m[1]) {
    case '<':
      return (v) => v < n;
    case '<=':
      return (v) => v <= n;
    case '>':
      return (v) => v > n;
    case '>=':
      return (v) => v >= n;
    case '<>':
      return (v) => v !== n;
    default:
      return (v) => v === n;
  }
}

/**
 * Text formatter of a code's text section (`@`, Excel's fourth section or any section with `@`): `"Team "@` turns
 * `618` (as text) into `Team 618`. `undefined` when the code has no text section (text is shown as it is).
 */
export function createTextFormatter(code: string | undefined): ((text: string) => string) | undefined {
  if (!code || code.startsWith('d3:')) return undefined;
  const sec = splitSections(code).find(isTextSection);
  if (sec === undefined) return undefined;
  const parts: { at: boolean; text: string }[] = [];
  const cleaned = sec.replace(/\[[^\]]*\]/g, '');
  for (let i = 0; i < cleaned.length; i++) {
    const ch = cleaned[i] as string;
    if (ch === '"') {
      const end = cleaned.indexOf('"', i + 1);
      parts.push({ at: false, text: cleaned.slice(i + 1, end < 0 ? undefined : end) });
      i = end < 0 ? cleaned.length : end;
    } else if (ch === '\\') {
      parts.push({ at: false, text: cleaned[i + 1] ?? '' });
      i++;
    } else if (ch === '_') {
      parts.push({ at: false, text: ' ' });
      i++;
    } else if (ch === '*') i++;
    else parts.push({ at: ch === '@', text: ch });
  }
  return (text: string) => parts.map((p) => (p.at ? text : p.text)).join('');
}

/**
 * Default number format for an axis whose ticks are `step` apart: grouped thousands and just enough decimals to
 * distinguish ticks (e.g. step 0.25 → `#,##0.00`).
 */
export function autoNumberFormat(step: number, percent = false): string {
  const s = Math.abs(step) * (percent ? 100 : 1);
  let decimals = 0;
  if (s > 0 && s < 1) decimals = Math.min(10, Math.max(0, Math.ceil(-Math.log10(s) - 1e-9)));
  if (s > 0 && decimals < 10 && Math.abs(Math.round(s * 10 ** decimals) - s * 10 ** decimals) > 1e-6) decimals += 1;
  const base = decimals ? `#,##0.${'0'.repeat(decimals)}` : '#,##0';
  return percent ? `${base.replace('#,##', '')}%` : base;
}

/** Display-unit divisors and labels. */
export const DISPLAY_UNITS: Record<string, { divisor: number; label: string }> = {
  none: { divisor: 1, label: '' },
  hundreds: { divisor: 1e2, label: 'Hundreds' },
  thousands: { divisor: 1e3, label: 'Thousands' },
  tenThousands: { divisor: 1e4, label: 'Ten Thousands' },
  hundredThousands: { divisor: 1e5, label: 'Hundred Thousands' },
  millions: { divisor: 1e6, label: 'Millions' },
  tenMillions: { divisor: 1e7, label: 'Ten Millions' },
  hundredMillions: { divisor: 1e8, label: 'Hundred Millions' },
  billions: { divisor: 1e9, label: 'Billions' },
  trillions: { divisor: 1e12, label: 'Trillions' },
};
