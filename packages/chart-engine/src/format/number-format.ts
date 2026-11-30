/**
 * Excel-style number and date formats (the subset charts need), plus `d3:` passthrough to d3-format.
 *
 * Supported number codes: `General`, `0`, `0.0`, `#,##0`, `#,##0.00`, `0%`, `0.0%`, `0.00E+00`, literal prefixes
 * and suffixes (`"h"`, `$`, `€`, `\x`), trailing thousands scaling commas (`#,##0,"k"`), up to four sections
 * `positive;negative;zero;text`, `[Color]`/`[condition]` brackets (ignored).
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

/** Builds a formatter for one numeric section. Returns the absolute-value formatter and whether it has code. */
function numericSection(section: string): (abs: number) => string {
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
  const sections = splitSections(code);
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
