/**
 * Data-label collision avoidance (research D BX-99). Greedy placement in priority order over candidate positions;
 * a uniform grid index keeps it near-linear. Per request: `hide` drops labels that cannot be placed, `leader`
 * searches outwards for a free spot and draws a leader line, `allow` keeps the preferred spot.
 *
 * @packageDocumentation
 */

/** Axis-aligned rectangle. */
export interface Box {
  x: number;
  y: number;
  width: number;
  height: number;
}

/** A candidate placement: box offset relative to the anchor. */
export interface Candidate {
  dx: number;
  dy: number;
}

/** A label to place. Width/height are the label box size; candidates give the box's top-left relative to anchor. */
export interface LabelRequest<T = unknown> {
  key: string;
  anchorX: number;
  anchorY: number;
  width: number;
  height: number;
  candidates: Candidate[];
  priority: number;
  overlap: 'hide' | 'leader' | 'allow';
  payload: T;
}

/** Placement result. */
export interface PlacedLabel<T = unknown> {
  request: LabelRequest<T>;
  box: Box;
  visible: boolean;
  /** Leader line from anchor to the label box (when moved). */
  leader?: [number, number, number, number];
}

/** True when two boxes overlap (touching edges do not count). */
export function boxesOverlap(a: Box, b: Box, pad = 0): boolean {
  return a.x < b.x + b.width + pad && b.x < a.x + a.width + pad && a.y < b.y + b.height + pad && b.y < a.y + a.height + pad;
}

class GridIndex {
  private readonly cells = new Map<string, Box[]>();
  constructor(private readonly size: number) {}

  private keys(b: Box): string[] {
    const out: string[] = [];
    const x0 = Math.floor(b.x / this.size);
    const x1 = Math.floor((b.x + b.width) / this.size);
    const y0 = Math.floor(b.y / this.size);
    const y1 = Math.floor((b.y + b.height) / this.size);
    for (let i = x0; i <= x1; i++) for (let j = y0; j <= y1; j++) out.push(`${i},${j}`);
    return out;
  }

  insert(b: Box): void {
    for (const k of this.keys(b)) {
      const c = this.cells.get(k);
      if (c) c.push(b);
      else this.cells.set(k, [b]);
    }
  }

  collides(b: Box, pad: number): boolean {
    for (const k of this.keys(b)) for (const o of this.cells.get(k) ?? []) if (boxesOverlap(b, o, pad)) return true;
    return false;
  }
}

function inside(b: Box, bounds: Box): boolean {
  return b.x >= bounds.x - 0.5 && b.y >= bounds.y - 0.5 && b.x + b.width <= bounds.x + bounds.width + 0.5 && b.y + b.height <= bounds.y + bounds.height + 0.5;
}

/** Nearest point of `b` to (x, y). */
function nearestPoint(b: Box, x: number, y: number): [number, number] {
  return [Math.min(Math.max(x, b.x), b.x + b.width), Math.min(Math.max(y, b.y), b.y + b.height)];
}

/**
 * Places labels. `obstacles` (e.g. markers) are avoided like placed labels. Output order matches input order.
 */
export function placeLabels<T>(
  requests: readonly LabelRequest<T>[],
  bounds: Box,
  obstacles: readonly Box[] = [],
  pad = 1,
): PlacedLabel<T>[] {
  const avg = requests.length ? requests.reduce((s, r) => s + r.width + r.height, 0) / (2 * requests.length) : 20;
  const grid = new GridIndex(Math.max(16, avg * 2));
  for (const o of obstacles) grid.insert(o);
  const order = requests.map((_, i) => i).sort((a, b) => (requests[b]?.priority ?? 0) - (requests[a]?.priority ?? 0) || a - b);
  const result: PlacedLabel<T>[] = new Array<PlacedLabel<T>>(requests.length);
  for (const i of order) {
    const r = requests[i] as LabelRequest<T>;
    const boxAt = (c: Candidate): Box => ({ x: r.anchorX + c.dx, y: r.anchorY + c.dy, width: r.width, height: r.height });
    const first = r.candidates[0] ?? { dx: -r.width / 2, dy: -r.height / 2 };
    let placed: PlacedLabel<T> | undefined;
    for (const c of r.candidates) {
      const b = boxAt(c);
      if (inside(b, bounds) && !grid.collides(b, pad)) {
        placed = { request: r, box: b, visible: true };
        break;
      }
    }
    if (!placed && r.overlap === 'allow') placed = { request: r, box: boxAt(first), visible: true };
    if (!placed && r.overlap === 'leader') {
      const base = boxAt(first);
      const step = r.height + 2;
      search: for (let ring = 1; ring <= 12; ring++) {
        for (const [mx, my] of [[0, -1], [0, 1], [1, -1], [-1, -1], [1, 1], [-1, 1], [1, 0], [-1, 0]] as const) {
          const b = { ...base, x: base.x + mx * ring * (r.width / 2 + 2), y: base.y + my * ring * step };
          if (inside(b, bounds) && !grid.collides(b, pad)) {
            const [nx, ny] = nearestPoint(b, r.anchorX, r.anchorY);
            placed = { request: r, box: b, visible: true, leader: [r.anchorX, r.anchorY, nx, ny] };
            break search;
          }
        }
      }
    }
    placed ??= { request: r, box: boxAt(first), visible: false };
    if (placed.visible) grid.insert(placed.box);
    result[i] = placed;
  }
  return result;
}
