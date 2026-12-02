/**
 * Stakeholder QA 2026-12-02, stream B (chart engine): legend overflow note, pie-of-pie second-plot labels,
 * categorical text alternatives without trend words, and word spaces in wrapped SVG text.
 */
import { describe, expect, it } from 'vitest';
import type { ChartSpec, DataTable, SceneNode, TextMark } from '@chartmaker/contracts';
import { compileChart, renderSvgString } from '../src/index.js';
import { interpolateScene } from '../src/interaction/transition.js';

function all(n: SceneNode): SceneNode[] {
  return n.kind === 'group' ? [n, ...n.children.flatMap(all)] : [n];
}
const texts = (root: SceneNode): TextMark[] => all(root).filter((n): n is TextMark => n.kind === 'text');
const spec = (id: string, over: Partial<ChartSpec>): ChartSpec => ({ specVersion: 1, id, type: 'column', encodings: { x: 'team', y: 'hours' }, ...over });

/** `n` synthetic teams with decreasing hours (team codes as text). */
function teams(n: number, field = 'team'): DataTable {
  const codes = Array.from({ length: n }, (_, i) => String(600 + i));
  return {
    fields: [
      { name: field, type: 'string' },
      { name: 'hours', type: 'number' },
    ],
    columns: { [field]: codes, hours: codes.map((_, i) => (n - i) * 10) },
  };
}

describe('legend overflow (CM-16 c)', () => {
  it('ends a full bottom legend with "+N more" that accounts for every entry', () => {
    const r = compileChart(spec('pie80', { type: 'pie', legend: { position: 'bottom' } }), teams(80), { width: 600, height: 400 });
    const legend = all(r.scene.root).find((n) => n.id.endsWith('legend'))!;
    const items = all(legend).filter((n) => n.role === 'legend-item' && n.kind === 'group');
    const more = texts(legend).find((t) => /^\+\d+ more$/.test(t.text));
    expect(more).toBeDefined();
    expect(items.length + Number(/\+(\d+)/.exec(more!.text)![1])).toBe(80);
  });

  it('limits a right legend to the chart height and notes the rest', () => {
    const r = compileChart(spec('pieRight', { type: 'pie', legend: { position: 'right' } }), teams(80), { width: 600, height: 300 });
    const legend = all(r.scene.root).find((n) => n.id.endsWith('legend'))!;
    const items = all(legend).filter((n) => n.role === 'legend-item' && n.kind === 'group');
    const more = texts(legend).find((t) => /more$/.test(t.text))!;
    expect(items.length).toBeLessThan(80);
    expect(items.length + Number(/\+(\d+)/.exec(more.text)![1])).toBe(80);
    for (const t of texts(legend)) expect(t.y).toBeLessThanOrEqual(300);
  });

  it('shows no note when every entry fits', () => {
    const r = compileChart(spec('pie5', { type: 'pie' }), teams(5), { width: 600, height: 400 });
    expect(texts(r.scene.root).some((t) => /more$/.test(t.text))).toBe(false);
  });
});

describe('pie of pie (CM-16 d)', () => {
  it('labels the second plot with category and share when the spec shows no data labels', () => {
    const r = compileChart(spec('pop', { type: 'pieOfPie', options: { pie: { splitBy: 'position', splitValue: 4 } } }), teams(12), { width: 640, height: 360 });
    const labels = texts(r.scene.root).filter((t) => t.role === 'data-label');
    expect(labels.map((t) => t.text.split(',')[0]).sort()).toEqual(['608', '609', '610', '611']);
    expect(labels.every((t) => /%$/.test(t.text))).toBe(true);
  });

  it('keeps the second plot unlabelled when data labels are switched off', () => {
    const r = compileChart(spec('pop-off', { type: 'barOfPie', dataLabels: { visible: false } }), teams(12), { width: 640, height: 360 });
    expect(texts(r.scene.root).filter((t) => t.role === 'data-label')).toHaveLength(0);
  });
});

describe('text alternatives (CM-19)', () => {
  it('describes categorical axes by highest, lowest and total – no trend words', () => {
    const r = compileChart(spec('cat', {}), teams(10), { width: 600, height: 300 });
    const s = r.scene.meta.description.summary;
    expect(s).toContain('highest 100 (600)');
    expect(s).toContain('lowest 10 (609)');
    expect(s).toContain('total 550 over 10 categories');
    expect(s).not.toMatch(/rising|falling|flat|cross/);
  });

  it('keeps trend wording for ordered axes (ISO weeks)', () => {
    const data: DataTable = {
      fields: [
        { name: 'isoWeek', type: 'string' },
        { name: 'hours', type: 'number' },
      ],
      columns: { isoWeek: ['2026-W01', '2026-W02', '2026-W03'], hours: [10, 20, 30] },
    };
    const r = compileChart(spec('wk', { type: 'line', encodings: { x: 'isoWeek', y: 'hours' } }), data, { width: 600, height: 300 });
    expect(r.scene.meta.description.summary).toContain('rising overall');
  });

  it('joins wrapped SVG text lines with a space so the text content keeps word breaks', () => {
    const title = 'Planned hours against the available capacity by team';
    const r = compileChart(spec('wrap', { title }), teams(4), { width: 300, height: 300 });
    const svg = renderSvgString(r.scene);
    const titleMark = texts(r.scene.root).find((t) => t.role === 'title')!;
    expect(titleMark.lines!.length).toBeGreaterThan(1);
    const el = /<text[^>]*>((?:<tspan[^>]*>[^<]*<\/tspan>\s?)+)<\/text>/.exec(svg)![1]!;
    const content = el.replace(/<[^>]+>/g, '');
    expect(content.replace(/\s+/g, ' ')).toBe(title);
  });
});

describe('transitions keep arc flags whole (CM-27 console noise)', () => {
  it('does not interpolate a pie slice whose large-arc flag flips', () => {
    const pie = (hours: number[]): ReturnType<typeof compileChart>['scene'] =>
      compileChart(spec('flip', { type: 'pie' }), { fields: [{ name: 'team', type: 'string' }, { name: 'hours', type: 'number' }], columns: { team: ['a', 'b'], hours } }, { width: 400, height: 300 }).scene;
    const mid = interpolateScene(pie([30, 70]), pie([70, 30]), 0.5);
    const paths = all(mid.root).flatMap((n) => (n.kind === 'path' ? [n.d] : []));
    expect(paths.length).toBeGreaterThan(0);
    for (const d of paths) {
      for (const m of d.matchAll(/A([^A-Za-z]*)/g)) {
        const nums = (m[1] ?? '').trim().split(/[\s,]+/);
        expect(['0', '1']).toContain(nums[3]);
        expect(['0', '1']).toContain(nums[4]);
      }
    }
  });
});
