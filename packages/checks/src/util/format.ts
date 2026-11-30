/**
 * Deterministic number formatting and the `{name:format}` template renderer used by findings and insights.
 * Formats follow Excel number-format codes: `0%`, `0.0%`, `0.00`, `0.0`, `0`, `#,##0`, `#,##0.0`.
 *
 * @packageDocumentation
 */
import { roundHalfAway } from './stats';

function groupThousands(intPart: string): string {
  return intPart.replace(/\B(?=(\d{3})+(?!\d))/g, ',');
}

/**
 * Formats a number with an Excel-style format code (half away from zero, like Excel's `TEXT`).
 * Unknown codes fall back to up to 4 significant decimals.
 */
export function formatNumber(value: number, format = '#,##0'): string {
  if (!Number.isFinite(value)) return String(value);
  const pct = format.endsWith('%');
  const code = pct ? format.slice(0, -1) : format;
  const v = pct ? value * 100 : value;
  const m = /^(#,##)?0(?:\.(0+))?$/.exec(code);
  if (!m) {
    const r = roundHalfAway(v, 4);
    return `${String(r)}${pct ? '%' : ''}`;
  }
  const dp = m[2]?.length ?? 0;
  const r = roundHalfAway(v, dp);
  const neg = r < 0 && r !== 0;
  const [i, d] = Math.abs(r).toFixed(dp).split('.');
  const intText = m[1] ? groupThousands(i!) : i!;
  return `${neg ? '-' : ''}${intText}${d !== undefined ? `.${d}` : ''}${pct ? '%' : ''}`;
}

/** Hours with thousands separators (`#,##0`). */
export function fmtHours(value: number): string {
  return formatNumber(value, '#,##0');
}

/** Percentage with `dp` decimals (`0.0%` for dp = 1). */
export function fmtPct(value: number, dp = 1): string {
  return formatNumber(value, dp > 0 ? `0.${'0'.repeat(dp)}%` : '0%');
}

/** Ratio with two decimals. */
export function fmtRatio(value: number): string {
  return formatNumber(value, '0.00');
}

/** Value accepted by {@link renderTemplate}. */
export type TemplateValue = string | number | boolean | null | undefined;

/**
 * Renders `{name}` / `{name:format}` placeholders. Numbers are formatted with the format code (default `#,##0`
 * for numbers without one is *not* applied – they print as-is); strings are inserted verbatim. Unknown
 * placeholders are left untouched so a missing value is visible in tests.
 */
export function renderTemplate(
  template: string,
  values: Readonly<Record<string, TemplateValue>>,
): string {
  return template.replace(
    /\{([A-Za-z_][\w]*)(?::([^}]+))?\}/g,
    (whole, name: string, format?: string) => {
      if (!(name in values)) return whole;
      const v = values[name];
      if (v === null || v === undefined) return '';
      if (typeof v === 'number') return format ? formatNumber(v, format) : String(v);
      return String(v);
    },
  );
}

/** Week list as text: `[14, 36]` → `W14 and W36`; three or more → `W1, W2 and W3`. */
export function weekListText(weeks: readonly number[]): string {
  const w = weeks.map((n) => `W${n}`);
  if (w.length <= 1) return w.join('');
  return `${w.slice(0, -1).join(', ')} and ${w[w.length - 1]}`;
}
