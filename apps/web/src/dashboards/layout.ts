/** Pure dashboard-grid operations (tested in layout.test.ts). */
import type { DashboardBody, DashboardItem } from '@chartmaker/contracts';

/** A new, empty dashboard (12 columns, 80-px rows). */
export function newDashboard(): DashboardBody {
  return { layout: { columns: 12, rowHeight: 80, gap: 12, breakpoints: { '860': 1 } }, items: [], sharedFilters: [], filterScope: 'global', crossFilter: true };
}

/** First row below every tile. */
export function nextFreeRow(items: readonly DashboardItem[]): number {
  return items.reduce((a, i) => Math.max(a, i.y + i.h), 0);
}

/** Clamps a tile into the grid. */
export function clampTile(item: DashboardItem, columns: number): DashboardItem {
  const w = Math.max(1, Math.min(columns, Math.round(item.w)));
  const h = Math.max(1, Math.round(item.h));
  const x = Math.max(0, Math.min(columns - w, Math.round(item.x)));
  const y = Math.max(0, Math.round(item.y));
  return { ...item, x, y, w, h };
}

/** True when two tiles share at least one grid cell. */
export function overlaps(a: DashboardItem, b: DashboardItem): boolean {
  return a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
}

/**
 * Resolves overlaps after `id` moved or resized (n5): that tile keeps its place and every tile it now overlaps is
 * pushed down (cascading), in reading order. Tile order in the list is kept.
 */
export function pushDown(items: readonly DashboardItem[], id: string): DashboardItem[] {
  const fixed = items.find((i) => i.id === id);
  if (!fixed) return [...items];
  const placed: DashboardItem[] = [fixed];
  const moved = new Map<string, DashboardItem>([[fixed.id, fixed]]);
  const rest = items.filter((i) => i.id !== id).sort((a, b) => a.y - b.y || a.x - b.x);
  for (const it of rest) {
    let cur = it;
    for (let guard = 0; guard < 1000; guard++) {
      const hit = placed.filter((p) => overlaps(cur, p));
      if (!hit.length) break;
      cur = { ...cur, y: Math.max(...hit.map((p) => p.y + p.h)) };
    }
    placed.push(cur);
    moved.set(cur.id, cur);
  }
  return items.map((i) => moved.get(i.id) ?? i);
}

/** Moves a tile by (dx, dy) grid units (tiles it lands on are pushed down). */
export function moveTile(d: DashboardBody, id: string, dx: number, dy: number): DashboardBody {
  const items = d.items.map((i) => (i.id === id ? clampTile({ ...i, x: i.x + dx, y: i.y + dy }, d.layout.columns) : i));
  return { ...d, items: pushDown(items, id) };
}

/** Resizes a tile by (dw, dh) grid units (tiles it grows over are pushed down). */
export function resizeTile(d: DashboardBody, id: string, dw: number, dh: number): DashboardBody {
  const items = d.items.map((i) => (i.id === id ? clampTile({ ...i, w: i.w + dw, h: i.h + dh }, d.layout.columns) : i));
  return { ...d, items: pushDown(items, id) };
}

/** Adds a tile at the bottom. */
export function addTile(d: DashboardBody, item: Omit<DashboardItem, 'x' | 'y'> & { x?: number; y?: number }): DashboardBody {
  const placed = clampTile({ ...item, x: item.x ?? 0, y: item.y ?? nextFreeRow(d.items) } as DashboardItem, d.layout.columns);
  return { ...d, items: [...d.items, placed] };
}

/** Removes a tile. */
export function removeTile(d: DashboardBody, id: string): DashboardBody {
  return { ...d, items: d.items.filter((i) => i.id !== id) };
}

/** Where one tile goes in the rendered grid (CSS grid lines, 1-based). */
export interface TilePlacement {
  /** Explicit column start, or absent in flow mode. */
  colStart?: number;
  colSpan: number;
  /** Explicit row start, or absent in flow mode. */
  rowStart?: number;
  rowSpan: number;
}

/** The rendered grid: saved positions, a dense flow in reading order when tiles had to widen, or one column. */
export interface ResponsiveGrid {
  mode: 'explicit' | 'flow' | 'single';
  /** Placement per item id. */
  placements: Map<string, TilePlacement>;
  /** Item ids in rendering order. */
  order: string[];
}

/**
 * Narrowest width (px) a tile is drawn at before it takes more grid columns: charts and findings 220, text 160,
 * KPIs (also KPI-type charts) 120 – their value fits itself to the tile (CM-07).
 */
export function minTileWidth(item: Pick<DashboardItem, 'kind' | 'chart'>): number {
  const kpiChart = item.kind === 'chart' && !!item.chart && 'spec' in item.chart && item.chart.spec.type === 'kpi';
  if (item.kind === 'kpi' || kpiChart) return 120;
  if (item.kind === 'text') return 160;
  return 220;
}

/**
 * Lays the dashboard out for the width of its container (CM-17), not the window: with the filter pane and the
 * inspector open the canvas can be ~575 px on a 1206-px screen. Tiles keep their saved positions while every tile is
 * at least {@link minTileWidth} wide; otherwise narrow tiles take more columns and all tiles flow densely in reading
 * order (a 12-column layout still shows two tiles side by side at ~520 px); below two minimum widths, one column.
 * `width` 0 (not measured yet) keeps the saved positions. Replaces the old viewport breakpoint (`'860': 1`).
 */
export function responsiveGrid(items: readonly DashboardItem[], columns: number, width: number, gap: number): ResponsiveGrid {
  const order = [...items].sort((a, b) => a.y - b.y || a.x - b.x).map((i) => i.id);
  const placements = new Map<string, TilePlacement>();
  const colW = (width - gap * (columns - 1)) / columns;
  const need = (it: DashboardItem): number => Math.min(columns, Math.max(1, Math.ceil((minTileWidth(it) + gap) / (colW + gap))));
  if (width <= 0 || items.every((it) => it.w >= need(it))) {
    for (const it of items) placements.set(it.id, { colStart: it.x + 1, colSpan: it.w, rowStart: it.y + 1, rowSpan: it.h });
    return { mode: 'explicit', placements, order: items.map((i) => i.id) };
  }
  if (width < 2 * 160 + gap) {
    for (const it of items) placements.set(it.id, { colSpan: columns, rowSpan: it.h });
    return { mode: 'single', placements, order };
  }
  for (const it of items) placements.set(it.id, { colSpan: Math.max(it.w, need(it)), rowSpan: it.h });
  return { mode: 'flow', placements, order };
}
