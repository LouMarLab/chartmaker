import { describe, expect, it } from 'vitest';
import type { SceneFont } from '@chartmaker/contracts';
import {
  LINE_HEIGHT,
  defaultTextMeasurer,
  baselineOffset,
  measureBlock,
  measureText,
  rotatedSize,
  truncateText,
  verticalMetrics,
  wrapText,
} from '../src/text/measure.js';
import metrics from '../assets/font-metrics/inter.json';

const f = (size = 16, weight = 400, style: 'normal' | 'italic' = 'normal', tabularNumbers = false): SceneFont => ({
  family: 'Inter',
  size,
  weight,
  style,
  ...(tabularNumbers ? { tabularNumbers } : {}),
});

describe('measureText (bundled Inter metrics)', () => {
  const upm = metrics.unitsPerEm;
  const v400 = metrics.variants['400'];

  it('sums advance widths scaled to the font size', () => {
    expect(measureText('A', f(16))).toBeCloseTo(((v400.advances['A'] ?? 0) / upm) * 16, 6);
    expect(measureText('', f())).toBe(0);
    expect(measureText('n', f(32))).toBeCloseTo(2 * measureText('n', f(16)), 9);
  });

  it('does not kern (renderers switch kerning off; width = Σ advances)', () => {
    expect(measureText('AV', f())).toBeCloseTo(measureText('A', f()) + measureText('V', f()), 9);
    // Research E §7 reference: "Planned vs Actual W53" at Inter 400 13 px = 142.124 px.
    expect(measureText('Planned vs Actual W53', f(13))).toBeCloseTo(142.124, 2);
    expect(measureText('AVATAR To Ty Wa', f(13))).toBeCloseTo(115.597, 2);
    expect(measureText('1,234,567.89', f(13))).toBeCloseTo(80.114, 2);
  });

  it('interpolates between bundled weights and widens with weight', () => {
    const w400 = measureText('Planned hours', f(14, 400));
    const w500 = measureText('Planned hours', f(14, 500));
    const w450 = measureText('Planned hours', f(14, 450));
    const w700 = measureText('Planned hours', f(14, 700));
    expect(w450).toBeCloseTo((w400 + w500) / 2, 6);
    expect(w700).toBeGreaterThan(w400);
    expect(measureText('x', f(14, 900))).toBe(measureText('x', f(14, 700)));
    expect(measureText('x', f(14, 100))).toBe(measureText('x', f(14, 400)));
  });

  it('supports italic and tabular figures', () => {
    expect(measureText('Week', f(12, 400, 'italic'))).toBeGreaterThan(0);
    expect(measureText('Week', f(12, 550, 'italic'))).toBeGreaterThan(0);
    const tab = f(12, 400, 'normal', true);
    expect(measureText('1111', tab)).toBeCloseTo(measureText('0000', tab), 9);
    expect(measureText('1111', f(12))).toBeLessThan(measureText('0000', f(12)));
  });

  it('falls back for unknown glyphs (wide scripts ≈ 1 em)', () => {
    expect(measureText('漢', f(10))).toBeCloseTo(10, 6);
    expect(measureText('ā', f(10))).toBeCloseTo(measureText('n', f(10)), 6);
  });

  it('exposes the default measurer', () => {
    expect(defaultTextMeasurer.width('abc', f())).toBe(measureText('abc', f()));
    expect(defaultTextMeasurer.metrics(f()).ascent).toBeGreaterThan(0);
  });

  it('is deterministic across calls (cache)', () => {
    const a = measureText('Deterministic', f(13));
    expect(measureText('Deterministic', f(13))).toBe(a);
  });
});

describe('vertical metrics and blocks', () => {
  it('reports ascent/descent/cap height in px', () => {
    const m = verticalMetrics(f(20));
    expect(m.ascent).toBeGreaterThan(m.capHeight);
    expect(m.descent).toBeGreaterThan(0);
    expect(m.xHeight).toBeLessThan(m.capHeight);
    expect(verticalMetrics(f(20, 400, 'italic')).ascent).toBeGreaterThan(0);
  });

  it('places the baseline inside the line box', () => {
    const b = baselineOffset(f(16));
    expect(b).toBeGreaterThan(0);
    expect(b).toBeLessThan(16 * LINE_HEIGHT);
  });

  it('wraps words, forces breaks and truncates long words', () => {
    const font = f(12);
    const lines = wrapText('Planned versus actual hours by team', font, 90);
    expect(lines.length).toBeGreaterThan(1);
    for (const l of lines) expect(measureText(l, font)).toBeLessThanOrEqual(90);
    expect(wrapText('a\nb', font, 500)).toEqual(['a', 'b']);
    const limited = wrapText('one two three four five six seven', font, 40, 2);
    expect(limited).toHaveLength(2);
    expect(limited[1]?.endsWith('…')).toBe(true);
    expect(wrapText('Supercalifragilistic', font, 30)[0]?.endsWith('…')).toBe(true);
  });

  it('truncates with an ellipsis', () => {
    const font = f(12);
    expect(truncateText('short', font, 500)).toBe('short');
    const t = truncateText('A rather long legend label', font, 60);
    expect(t.endsWith('…')).toBe(true);
    expect(measureText(t, font)).toBeLessThanOrEqual(60);
    expect(truncateText('abc', font, 1)).toBe('');
  });

  it('measures blocks', () => {
    const b = measureBlock('Title line', f(16));
    expect(b.lines).toEqual(['Title line']);
    expect(b.height).toBeCloseTo(16 * LINE_HEIGHT);
    const wrapped = measureBlock('A long chart title that must wrap onto lines', f(16), 120, 2);
    expect(wrapped.lines.length).toBe(2);
    expect(wrapped.width).toBeLessThanOrEqual(120);
  });

  it('computes rotated bounding boxes', () => {
    expect(rotatedSize(100, 10, 0)).toEqual({ width: 100, height: 10 });
    const r = rotatedSize(100, 10, 90);
    expect(r.width).toBeCloseTo(10);
    expect(r.height).toBeCloseTo(100);
    expect(rotatedSize(100, 10, -45).height).toBeCloseTo((110 * Math.SQRT2) / 2);
  });
});
