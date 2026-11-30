import { describe, expect, it } from 'vitest';
import { exportSvg } from '../src/index.js';
import { parseXml, verifySvg } from '../src/verify/index.js';
import { woff2SubsetsFor } from '../src/fonts/assets.js';
import { withBackground, sceneFeatures, textMarks } from '../src/scene/scene-utils.js';
import { META, columnScene, fancyScene, shadedGapScene } from './fixtures.js';

describe('exportSvg', () => {
  it('produces a well-formed standalone SVG with embedded Inter and provenance', async () => {
    const scene = shadedGapScene();
    const svg = await exportSvg(scene, { meta: META });
    expect(svg.startsWith('<?xml version="1.0" encoding="UTF-8"?>')).toBe(true);
    const s = verifySvg(svg);
    expect(s.width).toBe(640);
    expect(s.height).toBe(360);
    expect(s.embeddedFonts).toBeGreaterThanOrEqual(1);
    expect(svg).toContain("font-family:'Inter'");
    expect(svg).toContain("format('woff2')");
    expect(svg).toContain('font-kerning:none');
    expect(s.title).toContain('Planned vs Actual');
    expect(s.desc).toContain('Dataset: Synthetic PvA (fixture)');
    expect(s.desc).toContain('Data date: 2026-11-15');
    expect(s.provenance).toMatchObject({
      dataset: 'Synthetic PvA (fixture)',
      dataDate: '2026-11-15',
      filters: 'Team in 610, 618; Week ≥ 2026-W40',
      appVersion: '0.1.0-test',
      reportWeek: '2026-W47',
    });
    expect(s.textElements).toBe(textMarks(scene).length);
    // No external references, foreignObject or CSS classes.
    expect(svg).not.toMatch(/<foreignObject|class="|https?:\/\/(?!www\.w3\.org)/);
    expect(svg).not.toContain('dominant-baseline');
  });

  it('is deterministic', async () => {
    const a = await exportSvg(columnScene(), { meta: META });
    const b = await exportSvg(columnScene(), { meta: META });
    expect(a).toBe(b);
  });

  it('embeds only the subsets the text needs', async () => {
    expect(woff2SubsetsFor('Hours', { normal: true, italic: false }).map((s) => s.asset)).toEqual(['inter-latin-wght-normal.woff2']);
    expect(woff2SubsetsFor('Δ hours Ž', { normal: true, italic: true }).map((s) => s.asset)).toEqual([
      'inter-latin-wght-normal.woff2',
      'inter-latin-ext-wght-normal.woff2',
      'inter-greek-wght-normal.woff2',
      'inter-latin-wght-italic.woff2',
    ]);
    const svg = await exportSvg(fancyScene(), { meta: META });
    expect(verifySvg(svg).embeddedFonts).toBe(2); // latin normal + latin italic (italic title)
  });

  it('outlines text to glyph paths on request', async () => {
    const scene = columnScene();
    const svg = await exportSvg(scene, { text: 'outline', meta: META });
    const s = verifySvg(svg);
    expect(s.textElements).toBe(0);
    expect(s.embeddedFonts).toBe(0);
    expect(s.pathElements).toBeGreaterThan(textMarks(scene).length);
    // Strings stay accessible.
    expect(svg).toContain('aria-label="Hours by team"');
    // Rotated text (if any) becomes a rotated group; every glyph path is finite.
    expect(svg).not.toMatch(/NaN|Infinity/);
    expect(svg).toContain('text="outline"');
  });

  it('supports system fonts, transparent and custom backgrounds', async () => {
    const scene = columnScene();
    const sys = await exportSvg(scene, { text: 'system', background: 'transparent' });
    const s = verifySvg(sys);
    expect(s.embeddedFonts).toBe(0);
    const root = parseXml(sys);
    const area = root.children.find((c) => c.attrs['data-role'] === 'chart-area');
    expect(area?.attrs.fill ?? 'none').toBe('none');
    const red = await exportSvg(scene, { text: 'system', background: '#ff0000' });
    expect(red).toMatch(/data-role="chart-area"[^>]*fill="#ff0000"/);
    expect(withBackground(scene, 'transparent').background).toBeUndefined();
  });

  it('inventories features that other formats approximate', () => {
    const f = sceneFeatures(fancyScene());
    expect(f.gradients).toBeGreaterThan(0);
    expect(f.patterns).toBe(1);
    expect(f.italicTexts).toBe(1);
    expect(sceneFeatures(columnScene())).toMatchObject({ gradients: 0, patterns: 0, clippedOverflow: 0 });
  });
});

describe('parseXml', () => {
  it('rejects malformed XML', () => {
    expect(() => parseXml('<a><b></a>')).toThrow(/does not close/);
    expect(() => parseXml('<a x=1/>')).toThrow(/unquoted/);
    expect(() => parseXml('<a x="1" x="2"/>')).toThrow(/duplicate/);
    expect(() => parseXml('<a>&nbsp;</a>')).toThrow(/entity/);
    expect(() => parseXml('<a/><b/>')).toThrow(/after the root/);
    expect(parseXml('<?xml version="1.0"?><!-- c --><a k="&lt;&amp;"><![CDATA[x<y]]><b/>t&#x3b1;</a>')).toMatchObject({
      name: 'a',
      attrs: { k: '<&' },
      text: 'x<ytα',
    });
  });
});
