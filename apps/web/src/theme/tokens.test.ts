import { describe, expect, it } from 'vitest';
import { DARK, LIGHT, contrastRatio, tokensCss, type ColorTokens } from './tokens';

/** Text/background pairs the UI uses, with the WCAG 2.2 AA minimum (4.5 text, 3 large text / UI components). */
const PAIRS: [keyof ColorTokens, keyof ColorTokens, number][] = [
  ['text', 'bg', 4.5],
  ['text', 'surface', 4.5],
  ['text', 'surface2', 4.5],
  ['textMuted', 'surface', 4.5],
  ['textMuted', 'surface2', 4.5],
  ['textSubtle', 'surface', 4.5],
  ['accentText', 'accent', 4.5],
  ['accentSoftText', 'accentSoft', 4.5],
  ['accent', 'surface', 4.5],
  ['danger', 'dangerSoft', 4.5],
  ['warning', 'warningSoft', 4.5],
  ['success', 'successSoft', 4.5],
  ['info', 'infoSoft', 4.5],
  ['danger', 'surface', 4.5],
  ['chartAxis', 'chartBg', 4.5],
  ['borderStrong', 'surface', 3],
  ['focus', 'surface', 3],
  ['sevHigh', 'surface', 3],
  ['sevReview', 'surface', 3],
];

describe('design tokens', () => {
  for (const [name, t] of [
    ['light', LIGHT],
    ['dark', DARK],
  ] as const) {
    it(`${name}: every UI text/background pair meets WCAG 2.2 AA`, () => {
      for (const [fg, bg, min] of PAIRS) {
        const ratio = contrastRatio(t[fg], t[bg]);
        expect(ratio, `${fg} on ${bg} = ${ratio.toFixed(2)}`).toBeGreaterThanOrEqual(min);
      }
    });
  }

  it('light and dark define the same tokens and are emitted together', () => {
    expect(Object.keys(DARK).sort()).toEqual(Object.keys(LIGHT).sort());
    const css = tokensCss();
    expect(css).toContain('--c-text:#16202a');
    expect(css).toContain('prefers-color-scheme: dark');
    expect(css).toContain(':root[data-theme="dark"]');
    expect(css).toContain('prefers-reduced-motion');
    expect(css).toContain('--space-2:8px');
  });
});
