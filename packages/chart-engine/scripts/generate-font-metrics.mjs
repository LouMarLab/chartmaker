// Generates packages/chart-engine/assets/font-metrics/inter.json from the static Inter instances shipped by
// @fontsource/inter (same design source as the @fontsource-variable/inter wght axis the app loads; the default
// 400 instance is byte-for-byte identical in advances and kerning).
//
// Dev-time only:  node packages/chart-engine/scripts/generate-font-metrics.mjs
// The JSON output is committed so text measurement is identical in Node, workers and browsers without loading
// any font file at runtime.
//
// Kerning and contextual alternates are deliberately NOT recorded: research E §7 showed that kerned shaping differs
// between engines (fontkit vs HarfBuzz/Chrome) and jsPDF cannot kern, so the only model identical in canvas, SVG,
// PNG, PDF and Node is "width = Σ advance widths" with kerning/ligatures switched off in every renderer.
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
  };
  console.log(v.key, Object.keys(advances).length, 'glyphs');
}
const target = join(here, '..', 'assets', 'font-metrics');
mkdirSync(target, { recursive: true });
writeFileSync(join(target, 'inter.json'), JSON.stringify(out) + '\n');
