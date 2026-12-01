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
