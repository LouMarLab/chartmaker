import { describe, expect, it } from 'vitest';
import type { DashboardItem } from '@chartmaker/contracts';
import { minTileWidth, responsiveGrid } from './layout';

describe('responsive dashboard grid (CM-17)', () => {
  const kpi = (id: string, x: number, y: number): DashboardItem => ({ id, kind: 'kpi', x, y, w: 3, h: 2 });
  const chart = (id: string, x: number, y: number, w = 6): DashboardItem => ({ id, kind: 'chart', x, y, w, h: 4 });
  const halves = [kpi('k1', 0, 0), kpi('k2', 3, 0), chart('c2', 6, 2), chart('c1', 0, 2)];
  const thirds = [chart('a', 0, 0, 4), chart('b', 4, 0, 4), chart('c', 8, 0, 4), kpi('k', 0, 4)];

  it('minimum widths: charts 240, text 160, KPIs (and KPI charts) 120', () => {
    expect(minTileWidth({ kind: 'chart' })).toBe(240);
    expect(minTileWidth({ kind: 'insights' })).toBe(240);
    expect(minTileWidth({ kind: 'text' })).toBe(160);
    expect(minTileWidth({ kind: 'kpi' })).toBe(120);
    expect(minTileWidth({ kind: 'chart', chart: { spec: { specVersion: 1, id: 'k', type: 'kpi', encodings: { y: 'v' } } } })).toBe(120);
  });

  it('keeps saved positions when every tile is wide enough (or before measuring)', () => {
    for (const w of [0, 1400]) {
      const g = responsiveGrid(halves, 12, w, 12);
      expect(g.mode).toBe('explicit');
      expect(g.placements.get('c2')).toEqual({ colStart: 7, colSpan: 6, rowStart: 3, rowSpan: 4 });
    }
    // Half-width charts still sit side by side in a ~575-px canvas (527-px grid).
    expect(responsiveGrid(halves, 12, 527, 12).mode).toBe('explicit');
  });

  it('a row of three charts flows two per row in a ~575-px canvas instead of one column', () => {
    expect(responsiveGrid(thirds, 12, 900, 12).mode).toBe('explicit');
    const g = responsiveGrid(thirds, 12, 527, 12);
    expect(g.mode).toBe('flow');
    expect(g.order).toEqual(['a', 'b', 'c', 'k']);
    expect(g.placements.get('a')).toEqual({ colSpan: 6, rowSpan: 4 });
    expect(g.placements.get('k')).toEqual({ colSpan: 3, rowSpan: 2 });
  });

  it('one column on a phone-width container', () => {
    const g = responsiveGrid(thirds, 12, 300, 12);
    expect(g.mode).toBe('single');
    expect(g.placements.get('k')).toEqual({ colSpan: 12, rowSpan: 2 });
  });
});
