/**
 * Minimal typings for the parts of fontkit 3 used by the text outliner (fontkit ships no TypeScript types).
 */
declare module 'fontkit' {
  /** Glyph outline. */
  export interface FontkitPath {
    scale(sx: number, sy?: number): FontkitPath;
    translate(x: number, y: number): FontkitPath;
    toSVG(): string;
  }
  /** One glyph. */
  export interface FontkitGlyph {
    id: number;
    advanceWidth: number;
    path: FontkitPath;
  }
  /** A parsed font. */
  export interface FontkitFont {
    unitsPerEm: number;
    ascent: number;
    descent: number;
    familyName: string;
    version: string;
    numGlyphs: number;
    glyphsForString(text: string): FontkitGlyph[];
  }
  /** Parses TTF/OTF/WOFF/WOFF2 bytes. */
  export function create(buffer: Uint8Array, postscriptName?: string): FontkitFont;
}
