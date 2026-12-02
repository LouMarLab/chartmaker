import { describe, expect, it } from 'vitest';
import { rgb } from 'd3-color';
import { PALETTES, darkTheme, lightTheme, resolvePalette } from '../src/theme/themes';

/** WCAG 2.x relative luminance. */
function luminance(hex: string): number {
  const c = rgb(hex);
  const f = (v: number): number => {
    const s = v / 255;
    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * f(c.r) + 0.7152 * f(c.g) + 0.0722 * f(c.b);
}

function contrast(a: string, b: string): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x) as [number, number];
  return (hi + 0.05) / (lo + 0.05);
}

describe('default palette contrast (WCAG 2.2 SC 1.4.11, non-text ≥ 3:1)', () => {
  const calm = PALETTES['calm'];
  it('every light-mode colour clears 3:1 on the light background', () => {
    for (const c of calm?.light ?? []) expect(contrast(c, '#ffffff'), c).toBeGreaterThanOrEqual(3);
  });
  it('every dark-mode colour clears 3:1 on the dark background', () => {
    for (const c of calm?.dark ?? []) expect(contrast(c, '#191919'), c).toBeGreaterThanOrEqual(3);
  });
});

describe('"Accessible contrast" palette (IA-16): text ≥ 4.5:1 and marks ≥ 3:1 in both themes', () => {
  const pal = PALETTES['accessibleContrast'];
  // Engine theme backgrounds and the app's chart backgrounds (apps/web/src/theme/tokens.ts: chartBg).
  const light = [lightTheme.colors.background, '#ffffff'];
  const dark = [darkTheme.colors.background, '#151c24'];
  it('is in the colour-blind-safe group and keeps the default palette unchanged', () => {
    expect(pal?.group).toBe('accessible');
    expect(pal?.light).toHaveLength(8);
    expect(pal?.dark).toHaveLength(8);
    expect(resolvePalette(undefined, 'light')).toEqual(PALETTES['calm']?.light);
  });
  it.each([
    ['light', light],
    ['dark', dark],
  ] as const)('every %s colour reaches 4.5:1 (text) and so 3:1 (marks) against the background', (mode, bgs) => {
    const colours = mode === 'light' ? (pal?.light ?? []) : (pal?.dark ?? []);
    for (const c of colours) {
      for (const bg of bgs) {
        const r = contrast(c, bg);
        expect(r, `${c} on ${bg}`).toBeGreaterThanOrEqual(4.5);
        expect(r, `${c} on ${bg}`).toBeGreaterThanOrEqual(3);
      }
    }
  });
  it('the theme text colours reach 4.5:1 in both themes', () => {
    for (const t of [lightTheme, darkTheme]) {
      expect(contrast(t.colors.text, t.colors.background)).toBeGreaterThanOrEqual(4.5);
      expect(contrast(t.colors.textMuted, t.colors.background)).toBeGreaterThanOrEqual(4.5);
    }
  });
});
