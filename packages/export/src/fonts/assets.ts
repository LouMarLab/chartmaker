/**
 * Bundled Inter 4.001 font files (OFL-1.1, see `assets/fonts/OFL.txt`), loaded lazily and offline.
 *
 * - WOFF2 variable subsets from `@fontsource-variable/inter@5.3.0`: SVG `@font-face` embedding and Canvas
 *   `FontFace` for PNG export (screen rendering uses the same files).
 * - Static TTF instances from `@expo-google-fonts/inter@0.4.2`: jsPDF embedding (jsPDF needs TTF and has no
 *   variable-font support) and text outlining with fontkit (2,926 glyphs, so Greek/arrows/maths outline too).
 *
 * All sources are the same Inter build, so advance widths match the chart engine's metric table (research E §6).
 * The files are referenced with `new URL(…, import.meta.url)` so Vite emits them as assets; in Node they are read
 * from disk. Hosts that serve fonts differently call {@link setFontAssetLoader}.
 *
 * @packageDocumentation
 */

/** Names of the bundled font files. */
export type FontAssetName =
  | 'Inter_400Regular.ttf'
  | 'Inter_500Medium.ttf'
  | 'Inter_600SemiBold.ttf'
  | 'Inter_700Bold.ttf'
  | 'Inter_400Regular_Italic.ttf'
  | 'Inter_700Bold_Italic.ttf'
  | 'inter-latin-wght-normal.woff2'
  | 'inter-latin-ext-wght-normal.woff2'
  | 'inter-greek-wght-normal.woff2'
  | 'inter-cyrillic-wght-normal.woff2'
  | 'inter-latin-wght-italic.woff2';

/** Every bundled font file. */
export const FONT_ASSETS: readonly FontAssetName[] = [
  'Inter_400Regular.ttf',
  'Inter_500Medium.ttf',
  'Inter_600SemiBold.ttf',
  'Inter_700Bold.ttf',
  'Inter_400Regular_Italic.ttf',
  'Inter_700Bold_Italic.ttf',
  'inter-latin-wght-normal.woff2',
  'inter-latin-ext-wght-normal.woff2',
  'inter-greek-wght-normal.woff2',
  'inter-cyrillic-wght-normal.woff2',
  'inter-latin-wght-italic.woff2',
];

/** Loads the bytes of one font file. */
export type FontAssetLoader = (name: FontAssetName) => Promise<Uint8Array>;

// Literal `new URL('…', import.meta.url)` expressions so bundlers (Vite) detect and emit the files.
const URLS: Record<FontAssetName, () => URL> = {
  'Inter_400Regular.ttf': () => new URL('../../assets/fonts/Inter_400Regular.ttf', import.meta.url),
  'Inter_500Medium.ttf': () => new URL('../../assets/fonts/Inter_500Medium.ttf', import.meta.url),
  'Inter_600SemiBold.ttf': () => new URL('../../assets/fonts/Inter_600SemiBold.ttf', import.meta.url),
  'Inter_700Bold.ttf': () => new URL('../../assets/fonts/Inter_700Bold.ttf', import.meta.url),
  'Inter_400Regular_Italic.ttf': () => new URL('../../assets/fonts/Inter_400Regular_Italic.ttf', import.meta.url),
  'Inter_700Bold_Italic.ttf': () => new URL('../../assets/fonts/Inter_700Bold_Italic.ttf', import.meta.url),
  'inter-latin-wght-normal.woff2': () => new URL('../../assets/fonts/inter-latin-wght-normal.woff2', import.meta.url),
  'inter-latin-ext-wght-normal.woff2': () => new URL('../../assets/fonts/inter-latin-ext-wght-normal.woff2', import.meta.url),
  'inter-greek-wght-normal.woff2': () => new URL('../../assets/fonts/inter-greek-wght-normal.woff2', import.meta.url),
  'inter-cyrillic-wght-normal.woff2': () => new URL('../../assets/fonts/inter-cyrillic-wght-normal.woff2', import.meta.url),
  'inter-latin-wght-italic.woff2': () => new URL('../../assets/fonts/inter-latin-wght-italic.woff2', import.meta.url),
};

/** URL of a bundled font file (for hosts that want to preload or fetch it themselves). */
export function fontAssetUrl(name: FontAssetName): URL {
  return URLS[name]();
}

/** The part of `node:fs/promises` the Node fallback uses. */
interface NodeFs {
  readFile(url: URL): Promise<Uint8Array>;
}

async function defaultLoader(name: FontAssetName): Promise<Uint8Array> {
  const url = fontAssetUrl(name);
  if (url.protocol === 'file:') {
    // Node (tests, scripts). The specifier is a variable so browser bundlers do not try to include `node:fs`.
    const spec = 'node:fs/promises';
    const fs = (await import(/* @vite-ignore */ spec)) as NodeFs;
    return new Uint8Array(await fs.readFile(url));
  }
  const res = await fetch(url);
  if (!res.ok) throw new Error(`Could not load font ${name}: HTTP ${res.status}`);
  return new Uint8Array(await res.arrayBuffer());
}

let loader: FontAssetLoader = defaultLoader;
const cache = new Map<FontAssetName, Promise<Uint8Array>>();

/** Replaces the font loader (e.g. to serve fonts from a custom path). Pass `null` to restore the default. */
export function setFontAssetLoader(custom: FontAssetLoader | null): void {
  loader = custom ?? defaultLoader;
  cache.clear();
}

/** Bytes of a bundled font file (cached per loader). */
export function loadFontAsset(name: FontAssetName): Promise<Uint8Array> {
  let p = cache.get(name);
  if (!p) {
    p = loader(name);
    cache.set(name, p);
    p.catch(() => cache.delete(name));
  }
  return p;
}

/** Weights available as static TTFs (upright). */
export const TTF_WEIGHTS = [400, 500, 600, 700] as const;

/** Snaps a CSS weight to the bundled static instances (upright 400/500/600/700; italic 400/700). */
export function snapWeight(weight: number, italic: boolean): number {
  if (italic) return weight >= 550 ? 700 : 400;
  if (weight < 450) return 400;
  if (weight < 550) return 500;
  if (weight < 650) return 600;
  return 700;
}

/** The static TTF used for a weight/style. */
export function ttfAssetFor(weight: number, italic: boolean): FontAssetName {
  const w = snapWeight(weight, italic);
  if (italic) return w === 700 ? 'Inter_700Bold_Italic.ttf' : 'Inter_400Regular_Italic.ttf';
  switch (w) {
    case 500:
      return 'Inter_500Medium.ttf';
    case 600:
      return 'Inter_600SemiBold.ttf';
    case 700:
      return 'Inter_700Bold.ttf';
    default:
      return 'Inter_400Regular.ttf';
  }
}

/** One WOFF2 subset with its CSS `unicode-range` (copied from fontsource's `wght.css`). */
export interface Woff2Subset {
  asset: FontAssetName;
  style: 'normal' | 'italic';
  unicodeRange: string;
}

const LATIN = 'U+0000-00FF,U+0131,U+0152-0153,U+02BB-02BC,U+02C6,U+02DA,U+02DC,U+0304,U+0308,U+0329,U+2000-206F,U+20AC,U+2122,U+2191,U+2193,U+2212,U+2215,U+FEFF,U+FFFD';

/** The bundled WOFF2 subsets. */
export const WOFF2_SUBSETS: readonly Woff2Subset[] = [
  { asset: 'inter-latin-wght-normal.woff2', style: 'normal', unicodeRange: LATIN },
  {
    asset: 'inter-latin-ext-wght-normal.woff2',
    style: 'normal',
    unicodeRange:
      'U+0100-02BA,U+02BD-02C5,U+02C7-02CC,U+02CE-02D7,U+02DD-02FF,U+0304,U+0308,U+0329,U+1D00-1DBF,U+1E00-1E9F,U+1EF2-1EFF,U+2020,U+20A0-20AB,U+20AD-20C0,U+2113,U+2C60-2C7F,U+A720-A7FF',
  },
  {
    asset: 'inter-greek-wght-normal.woff2',
    style: 'normal',
    unicodeRange: 'U+0370-0377,U+037A-037F,U+0384-038A,U+038C,U+038E-03A1,U+03A3-03FF',
  },
  { asset: 'inter-cyrillic-wght-normal.woff2', style: 'normal', unicodeRange: 'U+0301,U+0400-045F,U+0490-0491,U+04B0-04B1,U+2116' },
  { asset: 'inter-latin-wght-italic.woff2', style: 'italic', unicodeRange: LATIN },
];

function parseRanges(range: string): [number, number][] {
  return range.split(',').map((part) => {
    const [a, b] = part.replace(/^U\+/i, '').split('-');
    const lo = parseInt(a as string, 16);
    return [lo, b === undefined ? lo : parseInt(b, 16)];
  });
}

const RANGES = new Map(WOFF2_SUBSETS.map((s) => [s, parseRanges(s.unicodeRange)]));

/**
 * The WOFF2 subsets needed for `text` (always the Latin subset of each style in use), so an embedded SVG carries
 * only the files whose characters it draws.
 */
export function woff2SubsetsFor(text: string, styles: { normal: boolean; italic: boolean }): Woff2Subset[] {
  const cps = new Set<number>();
  for (const ch of text) cps.add(ch.codePointAt(0) as number);
  return WOFF2_SUBSETS.filter((s) => {
    if (!styles[s.style]) return false;
    if (s.asset === 'inter-latin-wght-normal.woff2' || s.asset === 'inter-latin-wght-italic.woff2') return true;
    const ranges = RANGES.get(s) ?? [];
    for (const cp of cps) if (ranges.some(([lo, hi]) => cp >= lo && cp <= hi)) return true;
    return false;
  });
}
