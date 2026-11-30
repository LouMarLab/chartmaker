import { describe, expect, it } from 'vitest';
import type { ChartSpec, ExcelPatternName, SceneNode } from '@chartmaker/contracts';
import {
  EXCEL_PATTERNS,
  PaintRegistry,
  accessibleMarkList,
  arrowHeadPath,
  arrowMarks,
  compileChart,
  excelPatternTile,
  isExcelPattern,
  markListHtml,
  parsePath,
  patternCoverage,
  renderSvgString,
  renderToCanvas,
} from '../src/index.js';
import { calloutPath } from '../src/compile/data-labels.js';
import type { Canvas2DLike } from '../src/index.js';
import * as F from './family-fixtures.js';

function all(n: SceneNode): SceneNode[] {
  return n.kind === 'group' ? [n, ...n.children.flatMap(all)] : [n];
}
const spec = (id: string, over: Partial<ChartSpec>): ChartSpec => ({ specVersion: 1, id, type: 'column', encodings: {}, ...over });

describe('Excel pattern fills (FO-09)', () => {
  it('defines all 54 OOXML presets with sensible coverage', () => {
    const names = Object.keys(EXCEL_PATTERNS) as ExcelPatternName[];
    expect(names).toHaveLength(54);
    expect(patternCoverage('pct25')).toBe(0.25);
    expect(patternCoverage('pct50')).toBe(0.5);
    expect(patternCoverage('pct75')).toBe(0.75);
    const pct = ['pct5', 'pct10', 'pct20', 'pct25', 'pct30', 'pct40', 'pct50', 'pct60', 'pct70', 'pct75', 'pct80', 'pct90'] as const;
    for (let i = 1; i < pct.length; i++) expect(patternCoverage(pct[i] as ExcelPatternName)).toBeGreaterThan(patternCoverage(pct[i - 1] as ExcelPatternName));
    for (const n of names) {
      expect(isExcelPattern(n)).toBe(true);
      const t = excelPatternTile(n, '#000', `p-${n}`);
      expect(t.children.length).toBeGreaterThan(0);
      expect(t.size % 8).toBe(0);
    }
    expect(isExcelPattern('diagonal')).toBe(false);
    expect(excelPatternTile('lgGrid', '#000', 'g').size).toBe(16);
  });

  it('registers pattern defs (deduplicated) that both renderers draw', () => {
    const paints = new PaintRegistry('x');
    const a = paints.paint({ type: 'pattern', pattern: 'smCheck', foreground: '#f00', background: '#fff' });
    const b = paints.paint({ type: 'pattern', pattern: 'smCheck', foreground: '#f00', background: '#fff' });
    expect(a).toEqual(b);
    expect(paints.defs).toHaveLength(1);
    expect(paints.defs[0]?.kind).toBe('pattern');
    const s = spec('pat', { encodings: { x: 'family', y: 'hours' }, series: [{ key: 'hours', style: { fill: { type: 'pattern', pattern: 'wdDnDiag', foreground: '#1f4e79' } } }] });
    const r = compileChart(s, F.familyShares(), { width: 400, height: 260 });
    expect(renderSvgString(r.scene)).toContain('<pattern');
    const calls: string[] = [];
    const ctx = new Proxy({}, { get: (_t, k) => (typeof k === 'string' && ['canvas'].includes(k) ? undefined : (..._args: unknown[]) => (calls.push(String(k)), k === 'createPattern' ? {} : k === 'measureText' ? { width: 10 } : undefined)), set: () => true }) as unknown as Canvas2DLike;
    renderToCanvas(ctx, r.scene);
    expect(calls.length).toBeGreaterThan(10);
  });

  it('glow and soft edges become centred shadow defs; shadows win', () => {
    const p = new PaintRegistry('fx');
    const glow = p.effect({ glow: { color: '#ff0', size: 6 } });
    expect(p.defs.find((d) => d.id === glow)).toMatchObject({ kind: 'shadow', dx: 0, dy: 0, blur: 6, color: '#ff0' });
    const soft = p.effect({ softEdge: 3 }, '#123456');
    expect(p.defs.find((d) => d.id === soft)).toMatchObject({ blur: 3, color: '#123456' });
    const sh = p.effect({ shadow: { dx: 2 }, glow: { size: 9 } });
    expect(p.defs.find((d) => d.id === sh)).toMatchObject({ dx: 2 });
    expect(p.effect(undefined)).toBeUndefined();
    expect(p.effect({})).toBeUndefined();
  });
});

describe('arrows, callouts, invert if negative, multi-level categories', () => {
  it('arrow heads point along the end tangent (FO-27/28)', () => {
    for (const type of ['arrow', 'open', 'stealth', 'diamond', 'oval'] as const) {
      const h = arrowHeadPath({ type }, [100, 50], [0, 50], 2);
      expect(h).toBeDefined();
      const pts = parsePath(h?.d ?? '');
      expect(pts.length).toBeGreaterThan(1);
    }
    const a = arrowHeadPath({ type: 'arrow', length: 'lg', width: 'sm' }, [100, 50], [0, 50], 1);
    expect(a?.d).toBe('M100,50L90,52L90,48Z');
    expect(arrowHeadPath({ type: 'none' }, [1, 1], [0, 0], 1)).toBeUndefined();
    expect(arrowHeadPath({ type: 'arrow' }, [1, 1], [1, 1], 1)).toBeUndefined();
    const marks = arrowMarks({ startArrow: { type: 'open' }, endArrow: { type: 'arrow' } }, [[0, 0], [10, 0], [20, 5]], { paint: '#000', width: 1 }, 'l');
    expect(marks.map((m) => m.id)).toEqual(['l-arrow-start', 'l-arrow-end']);
    expect(arrowMarks(undefined, [[0, 0]], { paint: '#000', width: 1 }, 'l')).toEqual([]);
  });

  it('callout label shapes point a wedge at the data point (EL-78)', () => {
    const box = { x: 10, y: 10, width: 40, height: 12 };
    expect(calloutPath('wedgeRect', box, [30, 60])).toContain('L30,60');
    expect(calloutPath('wedgeEllipse', box, [80, 16])).toContain('L80,16');
    expect(calloutPath('roundRect', box, [30, 60], 3)).toContain('A3,3');
    expect(calloutPath('lineCallout', box, [30, 60])).toMatch(/M30,22L30,60$/);
    expect(calloutPath('wedgeRoundRect', box, [20, 15])).not.toContain('L20,15');
    expect(calloutPath('ellipse', box, [0, 0])).toMatch(/^M7,16A23,8/);
  });

  it('negative bars use the inverted fill with a series-colour outline (CO-04)', () => {
    const r = compileChart(spec('inv', { encodings: { x: 'step', y: 'delta' }, options: { bar: { invertIfNegative: true, invertColor: '#ffffff' } } }), F.bridge(), { width: 480, height: 300 });
    const bars = all(r.scene.root).filter((m) => m.role === 'series-mark' && m.datum);
    const neg = bars.filter((m) => (m.datum?.values['delta'] as number) < 0);
    expect(neg).toHaveLength(2);
    for (const b of neg) expect(b.kind === 'rect' || b.kind === 'path' ? b.fill : '').toBe('#ffffff');
  });

  it('multi-level categories keep repeated inner labels apart and draw group labels (EL-28)', () => {
    const r = compileChart(spec('ml', { encodings: { x: 'family', xGroup: 'hull', y: 'hours' } }), F.hierarchyHours(), { width: 480, height: 300 });
    expect(r.bound.categories).toHaveLength(9);
    expect(r.bound.categories.filter((c) => c.label === 'Steel')).toHaveLength(3);
    const groups = all(r.scene.root).filter((m) => m.id.includes('-group-') && m.kind === 'text').map((m) => (m.kind === 'text' ? m.text : ''));
    expect(groups).toEqual(['S037', 'S040', 'S041']);
    expect(all(r.scene.root).filter((m) => m.id.includes('-divider-'))).toHaveLength(2);
  });
});

describe('Canvas accessible mark list (IA-10)', () => {
  it('lists every focusable mark grouped by series, legend last', () => {
    const r = compileChart(spec('a11y', { type: 'line', encodings: { x: 'week', y: ['planned', 'actual'] } }), F.weeklyCumulative(6, 6), { width: 400, height: 260 });
    const list = accessibleMarkList(r.scene);
    expect(list.groups.map((g) => g.label)).toEqual(['Planned', 'Actual', 'Legend']);
    expect(list.groups[0]?.items).toHaveLength(6);
    expect(list.groups[0]?.items[0]?.itemId).toBe(`${list.groups[0]?.items[0]?.markId}-a11y`);
    const html = markListHtml(list);
    expect(html).toContain('role="option"');
    expect(html).toContain('clip:rect(0,0,0,0)');
    expect(html).toContain('Planned, 2026-W05');
  });
});
