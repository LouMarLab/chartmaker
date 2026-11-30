/** User palette overrides (categorical chart colours), applied as CSS variables and kept per browser. */
import { DARK, LIGHT, palette } from './tokens';

const KEY = 'chartmaker.palette';

/** Overrides per scheme (index → colour). */
export interface PaletteOverrides {
  light: (string | null)[];
  dark: (string | null)[];
}

export function readPalette(): PaletteOverrides {
  try {
    const raw = globalThis.localStorage?.getItem(KEY);
    if (raw) return JSON.parse(raw) as PaletteOverrides;
  } catch {
    // ignore
  }
  return { light: [], dark: [] };
}

/** Effective palette for a scheme. */
export function effectivePalette(scheme: 'light' | 'dark', o: PaletteOverrides = readPalette()): string[] {
  const base = palette(scheme === 'dark' ? DARK : LIGHT);
  return base.map((c, i) => o[scheme][i] ?? c);
}

/** Saves and applies overrides. */
export function writePalette(o: PaletteOverrides): void {
  try {
    globalThis.localStorage?.setItem(KEY, JSON.stringify(o));
  } catch {
    // ignore
  }
  applyPalette(o);
}

/** Injects the override CSS. */
export function applyPalette(o: PaletteOverrides = readPalette()): void {
  if (typeof document === 'undefined') return;
  let el = document.getElementById('chartmaker-palette');
  if (!el) {
    el = document.createElement('style');
    el.id = 'chartmaker-palette';
    document.head.appendChild(el);
  }
  const vars = (list: (string | null)[]): string => list.map((c, i) => (c ? `--c-cat-${i + 1}:${c};` : '')).join('');
  el.textContent = [
    `:root{${vars(o.light)}}`,
    `:root[data-theme="dark"]{${vars(o.dark)}}`,
    `@media (prefers-color-scheme: dark){:root:not([data-theme="light"]){${vars(o.dark)}}}`,
  ].join('\n');
}
