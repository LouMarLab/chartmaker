import { describe, expect, it } from 'vitest';
import { rgb } from 'd3-color';
import { PALETTES } from '../src/theme/themes';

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
