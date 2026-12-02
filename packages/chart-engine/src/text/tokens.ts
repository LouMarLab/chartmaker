/**
 * Title tokens (EL-03, Excel "title from a cell"): `{measure}`, `{dataset}`, `{team}`, `{hull}`, `{weekRange}`,
 * `{dataDate}` and `{filter:<field>}` in chart, subtitle and axis titles (and their rich-text runs) are replaced at
 * render time. The engine computes `{measure}` and `{weekRange}` from the bound data; the host application passes
 * the others (dataset name, filter values, data date) as `CompileOptions.textTokens`, which also override the
 * engine's own values. Unknown tokens are left as typed, so literal braces survive.
 *
 * @packageDocumentation
 */
import type { AxisSpec, ChartSpec, TitleSpec } from '@chartmaker/contracts';

/** Token values by name (`measure`, `team`, `filter:hull` …). */
export type TextTokens = Readonly<Record<string, string>>;

/** The documented title tokens (for help texts and pickers). */
export const TITLE_TOKENS: readonly string[] = ['measure', 'dataset', 'team', 'hull', 'weekRange', 'dataDate', 'filter:<field>'];

const TOKEN = /\{([A-Za-z][A-Za-z0-9_]*(?::[^{}]+)?)\}/g;

/** True when the text contains at least one `{token}`. */
export function hasTokens(text: string | undefined): boolean {
  return !!text && /\{[A-Za-z][^{}]*\}/.test(text);
}

/**
 * Replaces every known `{token}`; unknown tokens stay as typed. `filter:*` in the token map is the value of any
 * `{filter:<field>}` without its own entry (e.g. "All" for unfiltered fields).
 */
export function resolveTokens(text: string, tokens: TextTokens): string {
  return text.replace(TOKEN, (m, name: string) => {
    const key = name.trim();
    const v = tokens[key] ?? (key.startsWith('filter:') ? tokens['filter:*'] : undefined);
    return v === undefined ? m : v;
  });
}

function resolveTitle(t: TitleSpec | string | undefined, tokens: TextTokens): TitleSpec | string | undefined {
  if (t === undefined) return t;
  if (typeof t === 'string') return hasTokens(t) ? resolveTokens(t, tokens) : t;
  const runs = t.runs?.some((r) => hasTokens(r.text)) ? t.runs.map((r) => (hasTokens(r.text) ? { ...r, text: resolveTokens(r.text, tokens) } : r)) : t.runs;
  if (!hasTokens(t.text) && runs === t.runs) return t;
  return { ...t, text: resolveTokens(t.text, tokens), ...(runs ? { runs } : {}) };
}

function titleHasTokens(t: TitleSpec | string | undefined): boolean {
  if (t === undefined) return false;
  if (typeof t === 'string') return hasTokens(t);
  return hasTokens(t.text) || !!t.runs?.some((r) => hasTokens(r.text));
}

/** True when any title of the spec (chart, subtitle, axis titles) uses a token. */
export function specHasTokens(spec: ChartSpec): boolean {
  return titleHasTokens(spec.title) || titleHasTokens(spec.subtitle) || (['x', 'y', 'x2', 'y2'] as const).some((a) => titleHasTokens(spec.axes?.[a]?.title));
}

/** Returns the spec with every title token resolved (the same object when nothing changes). */
export function resolveSpecTokens(spec: ChartSpec, tokens: TextTokens): ChartSpec {
  if (!specHasTokens(spec)) return spec;
  const out: ChartSpec = { ...spec };
  const title = resolveTitle(spec.title, tokens);
  const subtitle = resolveTitle(spec.subtitle, tokens);
  if (title !== undefined) out.title = title;
  if (subtitle !== undefined) out.subtitle = subtitle;
  if (spec.axes) {
    const axes: NonNullable<ChartSpec['axes']> = { ...spec.axes };
    for (const a of ['x', 'y', 'x2', 'y2'] as const) {
      const ax: AxisSpec | undefined = spec.axes[a];
      if (!ax?.title) continue;
      const t = resolveTitle(ax.title, tokens);
      if (t !== undefined) axes[a] = { ...ax, title: t };
    }
    out.axes = axes;
  }
  return out;
}

/** ISO week key → `[year, week]`. */
function weekParts(key: string): [string, string] | undefined {
  const m = /^(\d{4})-W(\d{1,2})$/i.exec(key.trim());
  return m ? [m[1] as string, (m[2] as string).padStart(2, '0')] : undefined;
}

/** `W14–W20 2026`, or `W50 2025 – W03 2026` across years; `undefined` unless both ends are ISO week keys. */
export function weekRangeLabel(first: string, last: string): string | undefined {
  const a = weekParts(first);
  const b = weekParts(last);
  if (!a || !b) return undefined;
  if (a[0] === b[0]) return a[1] === b[1] ? `W${a[1]} ${a[0]}` : `W${a[1]}–W${b[1]} ${a[0]}`;
  return `W${a[1]} ${a[0]} – W${b[1]} ${b[0]}`;
}
