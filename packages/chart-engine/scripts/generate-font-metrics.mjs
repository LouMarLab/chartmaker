// Generates packages/chart-engine/assets/font-metrics/inter.json from the static Inter instances shipped by
// @fontsource/inter (same design source as the @fontsource-variable/inter wght axis the app loads; the default
// 400 instance is byte-for-byte identical in advances and kerning).
//
// Dev-time only:  node packages/chart-engine/scripts/generate-font-metrics.mjs
// The JSON output is committed so text measurement is identical in Node, workers and browsers without loading
// any font file at runtime.
import { createRequire } from 'node:module';
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const fontkit = require('fontkit');
const here = dirname(fileURLToPath(import.meta.url));
const fontDir = join(dirname(require.resolve('@fontsource/inter/package.json')), 'files');

/** Characters whose advances are recorded: printable ASCII, Latin-1 and the symbols charts typically use. */
const chars = [];
for (let c = 0x20; c <= 0x7e; c++) chars.push(c);
for (let c = 0xa0; c <= 0xff; c++) chars.push(c);
for (const s of '–—‘’“”•…‰€−×÷±≤≥≈≠→←↑↓²³°▲▼Δσμ∑√∞') chars.push(s.codePointAt(0));

/** Characters taking part in kerning pairs ("kerning-lite": printable ASCII only). */
const kernChars = [];
for (let c = 0x21; c <= 0x7e; c++) kernChars.push(String.fromCharCode(c));
/** Drop tiny adjustments (< ~0.5 % em) to keep the table small. */
const KERN_MIN_UNITS = 10;

const variants = [
  { key: '400', file: 'inter-latin-400-normal.woff' },
  { key: '500', file: 'inter-latin-500-normal.woff' },
  { key: '600', file: 'inter-latin-600-normal.woff' },
  { key: '700', file: 'inter-latin-700-normal.woff' },
  { key: '400italic', file: 'inter-latin-400-italic.woff' },
  { key: '700italic', file: 'inter-latin-700-italic.woff' },
];

const out = { family: 'Inter', source: '@fontsource/inter@5.3.0 static latin instances', unitsPerEm: 0, variants: {} };
for (const v of variants) {
  const font = fontkit.openSync(join(fontDir, v.file));
  const advances = {};
  for (const cp of chars) {
    const g = font.glyphForCodePoint(cp);
    if (g && g.id !== 0) advances[String.fromCodePoint(cp)] = g.advanceWidth;
  }
  const kern = {};
  for (const a of kernChars) {
    for (const b of kernChars) {
      const k = font.layout(a + b).advanceWidth - (advances[a] ?? 0) - (advances[b] ?? 0);
      if (Math.abs(k) >= KERN_MIN_UNITS) kern[a + b] = k;
    }
  }
  out.unitsPerEm = font.unitsPerEm;
  out.variants[v.key] = {
    ascender: font.ascent,
    descender: font.descent,
    lineGap: font.lineGap,
    capHeight: font.capHeight,
    xHeight: font.xHeight,
    defaultAdvance: advances['n'],
    tabularDigitAdvance: font.layout('0', ['tnum']).advanceWidth,
    advances,
    kern,
  };
  console.log(v.key, Object.keys(advances).length, 'glyphs', Object.keys(kern).length, 'kern pairs');
}
const target = join(here, '..', 'assets', 'font-metrics');
mkdirSync(target, { recursive: true });
writeFileSync(join(target, 'inter.json'), JSON.stringify(out) + '\n');
