/**
 * Excel parity items closed in the final stream:
 * - R-7.3.7 / AL-50: number formats with fractions (`# ?/?`, fixed denominators), text sections (`@`) and conditions;
 * - R-7.3.5 / EL-22, EL-25, EL-39: category axis "crosses at category n" / "at maximum category", interval between
 *   tick marks, label position High / Low;
 * - R-7.3.22 / EL-102/103, CU-24: Colorful / Monochromatic colour sets and the Chart Styles gallery.
 * Expected strings are Excel's display text (leading/trailing alignment blanks of fractions trimmed).
 */
import { describe, expect, it } from 'vitest';
import type { ChartSpec, DataTable, Scene, SceneNode } from '@chartmaker/contracts';
import { validateChartSpec } from '@chartmaker/contracts';
import { bestFraction, createFormatter, createTextFormatter } from '../src/format/number-format.js';
import { CHART_STYLES, applyChartStyle, chartStyle } from '../src/theme/chart-styles.js';
import { PALETTES, resolvePalette } from '../src/theme/themes.js';
import { compileChart } from '../src/index.js';
import { renderSvgString } from '../src/render/svg.js';

const W = 480;
const H = 300;

function flat(n: SceneNode): SceneNode[] {
  return n.kind === 'group' ? [n, ...n.children.flatMap(flat)] : [n];
}

describe('number formats: fractions, text sections, conditions (AL-50)', () => {
  const cases: [string, number, string][] = [
    ['# ?/?', 1.25, '1 1/4'],
    ['# ?/?', 0.75, '3/4'],
    ['# ?/?', 2, '2'],
    ['# ?/?', 0, '0'],
    ['# ?/?', -1.5, '-1 1/2'],
    ['# ?/?', 0.333, '1/3'],
    ['# ??/??', 3.14159, '3 14/99'],
    ['# ???/???', 3.14159, '3  16/113'],
    ['# ??/??', 0.6875, '11/16'],
    ['?/?', 1.5, '3/2'],
    ['# ?/8', 2.3, '2 2/8'],
    ['# ?/4', 0.95, '1'],
    ['0/100', 0.37, '37/100'],
    ['#,##0 ?/?', 1234.5, '1,234 1/2'],
    ['# ?/?" h"', 7.5, '7 1/2 h'],
    ['[>=1000]#,##0,"k";0', 12500, '13k'],
    ['[>=1000]#,##0,"k";0', 950, '950'],
    ['[>=1000]#,##0,"k";0', -2500, '-2500'],
    ['[<0]"below "0;[>100]"above "0;0', -5, '-below 5'],
    ['[<0]"below "0;[>100]"above "0;0', 250, 'above 250'],
    ['[<0]"below "0;[>100]"above "0;0', 42, '42'],
    ['[Blue][<=0.5]0%;[Red]0.0%', 0.25, '25%'],
    ['[Blue][<=0.5]0%;[Red]0.0%', 0.755, '75.5%'],
    ['0.0;-0.0;"zero";"Team "@', 3, '3.0'],
    ['0.0;-0.0;"zero";"Team "@', 0, 'zero'],
    ['@', 12.5, '12.5'],
  ];
  it.each(cases)('%s formats %d as %s', (code, value, expected) => {
    expect(createFormatter(code)(value)).toBe(expected);
  });

  it('finds the closest fraction with the smallest denominator', () => {
    expect(bestFraction(0.5, 9)).toEqual([1, 2]);
    expect(bestFraction(Math.PI - 3, 9)).toEqual([1, 7]);
    expect(bestFraction(Math.PI - 3, 99)).toEqual([14, 99]);
    expect(bestFraction(Math.PI - 3, 999)).toEqual([16, 113]);
    expect(bestFraction(0, 9)).toEqual([0, 1]);
  });

  it('formats text with the text section (@) and leaves text alone without one', () => {
    expect(createTextFormatter('0.0;-0.0;0;"Team "@')?.('618')).toBe('Team 618');
    expect(createTextFormatter('@" hrs"')?.('n/a')).toBe('n/a hrs');
    expect(createTextFormatter('[Red]\\>@')?.('x')).toBe('>x');
    expect(createTextFormatter('#,##0')).toBeUndefined();
    expect(createTextFormatter(undefined)).toBeUndefined();
  });

  it('applies a text section to the text cells of a table column', () => {
    const data: DataTable = {
      fields: [
        { name: 'team', type: 'string' },
        { name: 'hours', type: 'number' },
      ],
      columns: { team: ['611', '612'], hours: [1.5, 2.25] },
    };
    const spec: ChartSpec = { specVersion: 1, id: 'tt', type: 'table', encodings: {}, options: { table: { columns: [{ field: 'team', numberFormat: '0;-0;0;"Team "@' }, { field: 'hours', numberFormat: '# ?/?' }] } } };
    const texts = flat(compileChart(spec, data, { width: W, height: 160 }).scene.root)
      .filter((n): n is Extract<SceneNode, { kind: 'text' }> => n.kind === 'text')
      .map((n) => (Array.isArray(n.text) ? n.text.join(' ') : n.text));
    expect(texts).toEqual(expect.arrayContaining(['Team 611', 'Team 612', '1 1/2', '2 1/4']));
  });
});

function columns(n = 8): DataTable {
  const cat = Array.from({ length: n }, (_, i) => `C${i + 1}`);
  return {
    fields: [
      { name: 'cat', type: 'string' },
      { name: 'v', type: 'number' },
    ],
    columns: { cat, v: cat.map((_, i) => ((i * 37) % 11) - 3) },
  };
}

const colSpec = (axes: ChartSpec['axes']): ChartSpec => ({ specVersion: 1, id: 'ax', type: 'column', encodings: { x: 'cat', y: 'v' }, axes });

function axisNodes(scene: Scene, axis: string): SceneNode[] {
  const g = flat(scene.root).find((n) => n.kind === 'group' && n.role === 'axis' && n.id.endsWith(`axis-${axis}`));
  return g && g.kind === 'group' ? flat(g) : [];
}

describe('category axis crossing, tick-mark interval and label position (EL-22, EL-25, EL-39)', () => {
  it('validates the new axis options', () => {
    expect(validateChartSpec(colSpec({ x: { crossesAt: 3, tickMarkInterval: 2, labels: { position: 'high' } } })).valid).toBe(true);
    expect(validateChartSpec(colSpec({ x: { tickMarkInterval: 0 } })).valid).toBe(false);
  });

  it('moves the value axis to category n (between tick marks: the left edge of category n)', () => {
    const scene = compileChart(colSpec({ x: { crossesAt: 3 }, y: { majorTickMark: 'outside' } }), columns(), { width: W, height: H }).scene;
    const plot = scene.meta.plotArea;
    const step = plot.width / 8;
    const line = axisNodes(scene, 'y').find((n) => n.kind === 'line' && n.role === 'axis-line');
    expect(Math.abs((line?.kind === 'line' ? line.x1 : 0) - (plot.x + 2 * step))).toBeLessThanOrEqual(1);
    // Ticks and labels follow the line (next to axis).
    const tick = axisNodes(scene, 'y').find((n) => n.kind === 'line' && n.role === 'axis-tick');
    expect(Math.abs((tick?.kind === 'line' ? Math.max(tick.x1, tick.x2) : 0) - (plot.x + 2 * step))).toBeLessThanOrEqual(1);
    const label = axisNodes(scene, 'y').find((n) => n.kind === 'text' && n.role === 'axis-label');
    expect(label?.kind === 'text' && label.x).toBeLessThan(plot.x + 2 * step);
    expect(label?.kind === 'text' && label.x).toBeGreaterThan(plot.x);
  });

  it('on tick marks, category n is the crossing point itself; "max" puts the value axis on the right', () => {
    const on = compileChart(colSpec({ x: { crossesAt: 3, categoryPosition: 'onTicks' } }), columns(), { width: W, height: H }).scene;
    const step = on.meta.plotArea.width / 7;
    const l1 = axisNodes(on, 'y').find((n) => n.kind === 'line' && n.role === 'axis-line');
    expect(Math.abs((l1?.kind === 'line' ? l1.x1 : 0) - (on.meta.plotArea.x + 2 * step))).toBeLessThanOrEqual(1);
    const max = compileChart(colSpec({ x: { crossesAt: 'max' } }), columns(), { width: W, height: H }).scene;
    const p = max.meta.plotArea;
    const label = axisNodes(max, 'y').find((n) => n.kind === 'text' && n.role === 'axis-label');
    expect(label?.kind === 'text' && label.x).toBeGreaterThan(p.x + p.width);
    expect(p.x).toBeLessThan(40);
  });

  it('draws a major tick mark and gridline every n categories', () => {
    const scene = compileChart(colSpec({ x: { tickMarkInterval: 3, majorTickMark: 'outside', gridlines: { major: true } } }), columns(9), { width: W, height: H }).scene;
    const ticks = axisNodes(scene, 'x').filter((n) => n.kind === 'line' && n.role === 'axis-tick');
    expect(ticks).toHaveLength(4); // boundaries 0, 3, 6, 9 of 9 categories
    const all = compileChart(colSpec({ x: { majorTickMark: 'outside' } }), columns(9), { width: W, height: H }).scene;
    expect(axisNodes(all, 'x').filter((n) => n.kind === 'line' && n.role === 'axis-tick')).toHaveLength(10);
  });

  it('puts the labels High (top / right) or Low (bottom / left) whatever the crossing', () => {
    const high = compileChart(colSpec({ x: { labels: { position: 'high' } } }), columns(), { width: W, height: H }).scene;
    const lx = axisNodes(high, 'x').find((n) => n.kind === 'text' && n.role === 'axis-label');
    expect(lx?.kind === 'text' && lx.y).toBeLessThan(high.meta.plotArea.y);
    const yHigh = compileChart(colSpec({ y: { labels: { position: 'high' } } }), columns(), { width: W, height: H }).scene;
    const ly = axisNodes(yHigh, 'y').find((n) => n.kind === 'text' && n.role === 'axis-label');
    expect(ly?.kind === 'text' && ly.x).toBeGreaterThan(yHigh.meta.plotArea.x + yHigh.meta.plotArea.width);
    const low = compileChart(colSpec({ x: { crossesAt: 'max' }, y: { labels: { position: 'low' } } }), columns(), { width: W, height: H }).scene;
    const ll = axisNodes(low, 'y').find((n) => n.kind === 'text' && n.role === 'axis-label');
    expect(ll?.kind === 'text' && ll.x).toBeLessThan(low.meta.plotArea.x);
    // Category labels next to an axis line that crosses inside the plot (negative values).
    const next = compileChart(colSpec({ x: { labels: { position: 'nextTo' } } }), columns(), { width: W, height: H }).scene;
    const nl = axisNodes(next, 'x').find((n) => n.kind === 'text' && n.role === 'axis-label');
    expect(nl?.kind === 'text' && nl.y).toBeLessThan(next.meta.plotArea.y + next.meta.plotArea.height);
  });

  it('snapshot: crossing at category 3, ticks every 2, value labels high', async () => {
    const s = colSpec({ x: { crossesAt: 3, tickMarkInterval: 2, majorTickMark: 'outside', gridlines: { major: true } }, y: { labels: { position: 'high' } } });
    await expect(renderSvgString(compileChart(s, columns(), { width: W, height: H }).scene)).toMatchFileSnapshot('__snapshots__/axis-crossing-interval-high.svg');
  });
});

describe('colour sets and Chart Styles (EL-102/103, CU-24)', () => {
  it('ships Colorful 1–4 and Monochromatic 1–13 with eight colours each', () => {
    const colorful = Object.values(PALETTES).filter((p) => p.group === 'colorful');
    const mono = Object.values(PALETTES).filter((p) => p.group === 'monochromatic');
    expect(colorful.map((p) => p.name)).toEqual(['Colorful 1', 'Colorful 2', 'Colorful 3', 'Colorful 4']);
    expect(mono).toHaveLength(13);
    expect(PALETTES['monochromatic8']?.light).toEqual([...(PALETTES['monochromatic1']?.light ?? [])].reverse());
    for (const p of [...colorful, ...mono]) {
      expect(p.light).toHaveLength(8);
      expect(new Set(p.light).size).toBe(8);
      expect(resolvePalette(p.id, 'dark')).toHaveLength(8);
    }
    expect(PALETTES['colorful1']?.light.slice(0, 6)).toEqual(['#4472C4', '#ED7D31', '#A5A5A5', '#FFC000', '#5B9BD5', '#70AD47']);
    // Monochromatic: one hue, dark to light.
    expect(PALETTES['monochromatic1']?.light[3]).toBe('#4472C4');
  });

  it('every Chart Style validates, compiles and replaces (not stacks) the previous one', () => {
    const base: ChartSpec = { ...colSpec(undefined), title: 'Styled', style: { palette: 'calm', font: { family: 'Inter' } } };
    for (const s of CHART_STYLES) {
      const spec = applyChartStyle(base, s.id);
      expect(validateChartSpec(spec).valid, s.id).toBe(true);
      const r = compileChart(spec, columns(), { width: W, height: H });
      expect(r.diagnostics.filter((d) => d.level === 'error'), s.id).toEqual([]);
      expect(spec.style?.chartStyle).toBe(s.id);
      expect(spec.style?.font?.family).toBe('Inter');
    }
    const dark = applyChartStyle(base, 'style8');
    expect(dark.style?.chartArea?.fill).toEqual({ type: 'solid', color: '#262626' });
    const back = applyChartStyle(dark, 'style1');
    expect(back.style?.chartArea).toBeUndefined();
    expect(back.style?.font).toEqual({ family: 'Inter' });
    expect(back.axes?.y?.gridlines?.major).toBe(true);
    const labels = applyChartStyle(base, 'style2');
    expect(labels.dataLabels?.visible).toBe(true);
    expect(labels.axes?.y?.labels?.visible).toBe(false);
    expect(applyChartStyle(base, 'style9').style?.palette).toBe('monochromatic1');
    expect(applyChartStyle(base, 'nope')).toBe(base);
    expect(chartStyle('style6')?.chartArea?.cornerRadius).toBe(10);
  });

  it('snapshot: Style 6 (soft card) and Style 8 (dark)', async () => {
    const base: ChartSpec = { ...colSpec(undefined), title: 'Styled chart' };
    await expect(renderSvgString(compileChart(applyChartStyle(base, 'style6'), columns(), { width: W, height: H }).scene)).toMatchFileSnapshot('__snapshots__/chart-style-6.svg');
    await expect(renderSvgString(compileChart(applyChartStyle(base, 'style8'), columns(), { width: W, height: H }).scene)).toMatchFileSnapshot('__snapshots__/chart-style-8.svg');
  });
});
