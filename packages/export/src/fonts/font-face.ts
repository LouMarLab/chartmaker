/**
 * Font embedding for SVG (`@font-face` with base64 WOFF2) and font registration for Canvas (`FontFace`).
 *
 * @packageDocumentation
 */
import { BUNDLED_FONT_FAMILY } from '@chartmaker/chart-engine';
import { toBase64 } from '../util.js';
import { loadFontAsset, woff2SubsetsFor } from './assets.js';

/**
 * `@font-face` rules embedding the Inter WOFF2 subsets that cover `text` (variable font, weights 100–900).
 * `format('woff2')` (not `woff2-variations`) so non-browser SVG consumers accept it (research E §1.2).
 */
export async function fontFaceCss(text: string, styles: { normal: boolean; italic: boolean } = { normal: true, italic: false }): Promise<string> {
  const subsets = woff2SubsetsFor(text, styles);
  const rules = await Promise.all(
    subsets.map(async (s) => {
      const b64 = toBase64(await loadFontAsset(s.asset));
      return `@font-face{font-family:'${BUNDLED_FONT_FAMILY}';font-style:${s.style};font-weight:100 900;font-display:block;src:url(data:font/woff2;base64,${b64}) format('woff2');unicode-range:${s.unicodeRange}}`;
    }),
  );
  return rules.join('');
}

/** The subset of `FontFaceSet` used here (`document.fonts` / `self.fonts`). */
interface FontSetLike {
  add(face: FontFace): unknown;
}

const registered = new WeakMap<object, Set<string>>();

/**
 * Registers the bundled Inter subsets covering `text` with the page's or worker's font set (from ArrayBuffers, so
 * it works offline and without CSS races) and waits until they are loaded. No-op where `FontFace` is missing.
 */
export async function ensureCanvasFonts(text: string, styles: { normal: boolean; italic: boolean } = { normal: true, italic: false }): Promise<void> {
  const g = globalThis as unknown as { FontFace?: typeof FontFace; document?: { fonts?: FontSetLike }; fonts?: FontSetLike };
  const set = g.document?.fonts ?? g.fonts;
  if (!g.FontFace || !set) return;
  let done = registered.get(set);
  if (!done) {
    done = new Set();
    registered.set(set, done);
  }
  const todo = woff2SubsetsFor(text, styles).filter((s) => !done.has(s.asset));
  await Promise.all(
    todo.map(async (s) => {
      const bytes = await loadFontAsset(s.asset);
      const buffer = bytes.slice().buffer;
      const face = new (g.FontFace as typeof FontFace)(BUNDLED_FONT_FAMILY, buffer, { weight: '100 900', style: s.style, unicodeRange: s.unicodeRange });
      await face.load();
      set.add(face);
      done.add(s.asset);
    }),
  );
}
