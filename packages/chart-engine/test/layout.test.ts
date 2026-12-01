import { describe, expect, it } from 'vitest';
import type { SceneFont } from '@chartmaker/contracts';
import { layoutTickLabels } from '../src/layout/tick-labels.js';
import { boxesOverlap, placeLabels } from '../src/layout/label-placement.js';
import type { LabelRequest } from '../src/layout/label-placement.js';
import { arrangeLegendItems, layoutLegend, placeInsideLegend } from '../src/compile/legend.js';
import type { LegendItem } from '../src/plugins/types.js';
import { lightTheme } from '../src/theme/themes.js';

const font: SceneFont = { family: 'Inter', size: 11, weight: 400, style: 'normal' };
const ticks = (n: number, step: number, label = (i: number) => `Label ${i}`): { pos: number; label: string }[] =>
  Array.from({ length: n }, (_, i) => ({ pos: i * step + step / 2, label: label(i) }));

describe('tick label collision handling', () => {
  it('keeps labels horizontal when they fit', () => {
    const l = layoutTickLabels(ticks(4, 120), font, { orientation: 'horizontal' });
    expect(l).toMatchObject({ rotation: 0, interval: 1, stagger: false });
    expect(l.depth).toBeGreaterThan(0);
  });

  it('wraps category labels onto two lines before rotating', () => {
    const l = layoutTickLabels(ticks(6, 60, (i) => `Team ${600 + i} hull`), font, { orientation: 'horizontal', allowWrap: true });
    expect(l.rotation).toBe(0);
    expect(l.lines.every((x) => x.length <= 2)).toBe(true);
    expect(l.lines.some((x) => x.length === 2)).toBe(true);
  });

  it('does not wrap into a step too narrow for a whole word (rotates instead of drawing empty lines)', () => {
    const l = layoutTickLabels(ticks(12, 15, (i) => `Q${(i % 4) + 1} 2026`), font, { orientation: 'horizontal', allowWrap: true });
    expect(l.rotation).not.toBe(0);
    expect(l.lines.flat().filter((s) => s === '')).toEqual([]);
  });

  it('rotates −45° then −90° then skips labels', () => {
    const r45 = layoutTickLabels(ticks(20, 24, (i) => `2026-W${i}`), font, { orientation: 'horizontal' });
    expect(r45.rotation).toBe(-45);
    const r90 = layoutTickLabels(ticks(30, 15, (i) => `2026-W${i}`), font, { orientation: 'horizontal' });
    expect(r90.rotation).toBe(-90);
    expect(r90.interval).toBe(1);
    const skip = layoutTickLabels(ticks(200, 4, (i) => `W${i}`), font, { orientation: 'horizontal' });
    expect(skip.rotation).toBe(-90);
    expect(skip.interval).toBeGreaterThan(1);
    expect(skip.overhangStart).toBeGreaterThan(0);
  });

  it('honours stagger, hide, none, fixed rotation and interval', () => {
    const tight = ticks(12, 40, (i) => `Category ${i}`);
    const st = layoutTickLabels(tight, font, { orientation: 'horizontal', overlap: 'stagger' });
    expect(st.stagger).toBe(true);
    const veryTight = layoutTickLabels(ticks(40, 10, (i) => `Category ${i}`), font, { orientation: 'horizontal', overlap: 'stagger' });
    expect(veryTight.interval).toBeGreaterThan(1);
    const hide = layoutTickLabels(tight, font, { orientation: 'horizontal', overlap: 'hide' });
    expect(hide.rotation).toBe(0);
    expect(hide.interval).toBeGreaterThan(1);
    expect(layoutTickLabels(tight, font, { orientation: 'horizontal', overlap: 'none' }).interval).toBe(1);
    expect(layoutTickLabels(tight, font, { orientation: 'horizontal', rotation: 30 }).rotation).toBe(-30);
    expect(layoutTickLabels(tight, font, { orientation: 'horizontal', interval: 3 }).interval).toBe(3);
    expect(layoutTickLabels(tight, font, { orientation: 'horizontal', rotation: 0 }).rotation).toBe(0);
    const wrapForced = layoutTickLabels(ticks(3, 30, () => 'A very long label text'), font, { orientation: 'horizontal', overlap: 'wrap', allowWrap: true });
    expect(wrapForced.lines[0]?.length).toBe(2);
  });

  it('skips labels on vertical axes when rows collide', () => {
    expect(layoutTickLabels(ticks(5, 40), font, { orientation: 'vertical' }).interval).toBe(1);
    expect(layoutTickLabels(ticks(50, 5), font, { orientation: 'vertical' }).interval).toBeGreaterThan(1);
  });
});

describe('data label placement', () => {
  const req = (key: string, x: number, y: number, overlap: LabelRequest['overlap'] = 'hide', priority = 0): LabelRequest<null> => ({
    key,
    anchorX: x,
    anchorY: y,
    width: 30,
    height: 12,
    candidates: [{ dx: -15, dy: -18 }, { dx: 4, dy: -6 }],
    priority,
    overlap,
    payload: null,
  });
  const bounds = { x: 0, y: 0, width: 400, height: 300 };

  it('places non-colliding labels at their preferred position', () => {
    const out = placeLabels([req('a', 50, 100), req('b', 200, 100)], bounds);
    expect(out.every((p) => p.visible)).toBe(true);
    expect(out[0]?.box).toEqual({ x: 35, y: 82, width: 30, height: 12 });
  });

  it('never overlaps visible labels; tries alternates, then hides', () => {
    const many = Array.from({ length: 40 }, (_, i) => req(`k${i}`, 100 + i * 3, 100));
    const out = placeLabels(many, bounds);
    const vis = out.filter((p) => p.visible);
    for (let i = 0; i < vis.length; i++) {
      for (let j = i + 1; j < vis.length; j++) expect(boxesOverlap((vis[i] as (typeof vis)[number]).box, (vis[j] as (typeof vis)[number]).box)).toBe(false);
    }
    expect(vis.length).toBeLessThan(40);
  });

  it('moves labels with leader lines in leader mode and respects priority', () => {
    const out = placeLabels([req('low', 100, 100, 'leader', 0), req('high', 100, 100, 'leader', 5), req('third', 100, 100, 'leader', 1)], bounds);
    expect(out[1]?.leader).toBeUndefined();
    expect(out.filter((p) => p.leader).length).toBeGreaterThan(0);
    expect(out.every((p) => p.visible)).toBe(true);
  });

  it('allow mode keeps overlapping labels; out-of-bounds labels are hidden', () => {
    const out = placeLabels([req('a', 100, 100, 'allow'), req('b', 100, 100, 'allow')], bounds);
    expect(out.every((p) => p.visible)).toBe(true);
    expect(placeLabels([req('edge', 1000, 1000)], bounds)[0]?.visible).toBe(false);
    expect(placeLabels([req('o', 100, 100)], bounds, [{ x: 0, y: 0, width: 400, height: 300 }])[0]?.visible).toBe(false);
    expect(placeLabels([], bounds)).toEqual([]);
  });
});

describe('legend layout', () => {
  const items: LegendItem[] = ['Planned', 'Actual', 'Capacity', 'Backlog', 'Rebalanced demand'].map((label) => ({
    key: label.toLowerCase(),
    label,
    swatch: { kind: 'rect', fill: '#257de0' },
    seriesKey: label.toLowerCase(),
  }));
  const area = { x: 10, y: 10, width: 300, height: 200 };

  it('arranges entries by order / hidden / labels / reverse', () => {
    const out = arrangeLegendItems(items, { order: ['backlog', 'actual'], hidden: ['capacity'], labels: { planned: 'Plan' } }, false);
    expect(out.map((i) => i.label)).toEqual(['Backlog', 'Actual', 'Plan', 'Rebalanced demand']);
    expect(arrangeLegendItems(items, undefined, true)[0]?.key).toBe('rebalanced demand');
    expect(arrangeLegendItems(items, { reverse: false }, true)[0]?.key).toBe('planned');
  });

  it('flows bottom legends into wrapped rows and reserves space', () => {
    const l = layoutLegend(items, { position: 'bottom' }, area, lightTheme, 'Inter');
    expect(l?.reserve.bottom).toBeGreaterThan(0);
    const rows = new Set(l?.entries.map((e) => e.y));
    expect(rows.size).toBeGreaterThan(1);
    expect(l?.box.width).toBeLessThanOrEqual(300);
    expect(layoutLegend(items, { position: 'top', title: 'Series' }, area, lightTheme, 'Inter')?.reserve.top).toBeGreaterThan(0);
  });

  it('stacks side legends and places inside / custom legends over the plot', () => {
    for (const position of ['left', 'right', 'topLeft', 'topRight', 'bottomLeft', 'bottomRight'] as const) {
      const l = layoutLegend(items, { position }, area, lightTheme, 'Inter');
      expect((l?.reserve.left ?? 0) + (l?.reserve.right ?? 0)).toBeGreaterThan(0);
    }
    const plot = { x: 50, y: 50, width: 200, height: 100 };
    for (const position of ['insideTopLeft', 'insideTopRight', 'insideBottomLeft', 'insideBottomRight', 'custom'] as const) {
      const l = layoutLegend(items, { position, x: 0.5, y: 0.5 }, area, lightTheme, 'Inter');
      expect(l?.inside).toBe(true);
      expect(l?.reserve).toEqual({ top: 0, right: 0, bottom: 0, left: 0 });
      const box = placeInsideLegend(l as NonNullable<typeof l>, plot, area, { position, x: 0.5, y: 0.5 });
      expect(box.width).toBeGreaterThan(0);
    }
    expect(layoutLegend(items, { visible: false }, area, lightTheme, 'Inter')).toBeUndefined();
    expect(layoutLegend([], undefined, area, lightTheme, 'Inter')).toBeUndefined();
  });
});
