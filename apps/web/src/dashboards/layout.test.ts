import { describe, expect, it } from 'vitest';
import type { DashboardItem } from '@chartmaker/contracts';
import { responsiveGrid } from './layout';

describe('responsive dashboard grid (CM-17)', () => {
  const kpi = (id: string, x: number, y: number): DashboardItem => ({ id, kind: 'kpi', x, y, w: 3, h: 2 });
  const chart = (id: string, x: number, y: number): DashboardItem => ({ id, kind: 'chart', x, y, w: 6, h: 4 });
  const items = [kpi('k1', 0, 0), kpi('k2', 3, 0), chart('c2', 6, 2), chart('c1', 0, 2)];

  it('keeps saved positions when every tile is wide enough (or before measuring)', () => {
    for (const w of [0, 1400]) {
      const g = responsiveGrid(items, 12, w, 12);
      expect(g.mode).toBe('explicit');
      expect(g.placements.get('c2')).toEqual({ colStart: 7, colSpan: 6, rowStart: 3, rowSpan: 4 });
    }
  });

  it('flows two tiles per row in a ~575-px canvas instead of stacking one column', () => {
    const g = responsiveGrid(items, 12, 527, 12);
    expect(g.mode).toBe('flow');
    expect(g.order).toEqual(['k1', 'k2', 'c1', 'c2']);
    expect(g.placements.get('k1')).toEqual({ colSpan: 5, rowSpan: 2 });
    expect(g.placements.get('c1')).toEqual({ colSpan: 6, rowSpan: 4 });
    // Two KPIs side by side, two charts side by side.
    expect(g.placements.get('k1')!.colSpan + g.placements.get('k2')!.colSpan).toBeLessThanOrEqual(12);
    expect(g.placements.get('c1')!.colSpan + g.placements.get('c2')!.colSpan).toBeLessThanOrEqual(12);
  });

  it('keeps the layout at ~900 px and widens only what is too narrow at ~600 px', () => {
    expect(responsiveGrid(items, 12, 900, 12).mode).toBe('explicit');
    const g = responsiveGrid(items, 12, 600, 12);
    expect(g.mode).toBe('flow');
    expect(g.placements.get('k1')!.colSpan).toBe(4);
    expect(g.placements.get('c1')!.colSpan).toBe(6);
  });

  it('one column on a phone-width container', () => {
    const g = responsiveGrid(items, 12, 340, 12);
    expect(g.mode).toBe('single');
    expect(g.placements.get('k2')).toEqual({ colSpan: 12, rowSpan: 2 });
  });
});
