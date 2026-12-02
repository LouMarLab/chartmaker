/**
 * Scene transitions (IA-14): marks are matched by stable id; numeric geometry is interpolated with
 * d3-interpolate, path data with `interpolateString` when the command structure matches; entering marks fade in.
 * Callers skip transitions when `prefers-reduced-motion` is set (see `InteractionController.transitionDuration`).
 *
 * @packageDocumentation
 */
import { interpolateNumber, interpolateString } from 'd3-interpolate';
import type { GroupMark, Scene, SceneNode } from '@chartmaker/contracts';

function index(n: SceneNode, map: Map<string, SceneNode>): void {
  map.set(n.id, n);
  if (n.kind === 'group') n.children.forEach((c) => index(c, map));
}

const lerp = (a: number, b: number, t: number): number => interpolateNumber(a, b)(t);

/** The large-arc and sweep flags of every arc command (flags must never be interpolated: 0.99 is not a flag). */
function arcFlags(d: string): string {
  return [...d.matchAll(/A([^A-Za-z]*)/g)].map((m) => (m[1] ?? '').trim().split(/[\s,]+/).slice(3, 5).join('')).join('|');
}

function sameStructure(a: string, b: string): boolean {
  return a.replace(/[-\d.e]+/g, '#') === b.replace(/[-\d.e]+/g, '#') && arcFlags(a) === arcFlags(b);
}

function tween(from: SceneNode | undefined, to: SceneNode, t: number): SceneNode {
  if (to.kind === 'group') {
    return { ...to, children: to.children.map((c) => tween(undefined, c, t)) };
  }
  if (!from || from.kind !== to.kind) return t >= 1 ? to : { ...to, opacity: (to.opacity ?? 1) * t };
  switch (to.kind) {
    case 'rect': {
      const f = from as typeof to;
      return { ...to, x: lerp(f.x, to.x, t), y: lerp(f.y, to.y, t), width: lerp(f.width, to.width, t), height: lerp(f.height, to.height, t) };
    }
    case 'circle': {
      const f = from as typeof to;
      return { ...to, cx: lerp(f.cx, to.cx, t), cy: lerp(f.cy, to.cy, t), r: lerp(f.r, to.r, t) };
    }
    case 'line': {
      const f = from as typeof to;
      return { ...to, x1: lerp(f.x1, to.x1, t), y1: lerp(f.y1, to.y1, t), x2: lerp(f.x2, to.x2, t), y2: lerp(f.y2, to.y2, t) };
    }
    case 'text': {
      const f = from as typeof to;
      return { ...to, x: lerp(f.x, to.x, t), y: lerp(f.y, to.y, t) };
    }
    case 'polyline': {
      const f = from as typeof to;
      if (f.points.length !== to.points.length) return to;
      return { ...to, points: to.points.map(([x, y], i) => [lerp((f.points[i] as [number, number])[0], x, t), lerp((f.points[i] as [number, number])[1], y, t)] as [number, number]) };
    }
    case 'path': {
      const f = from as typeof to;
      return sameStructure(f.d, to.d) ? { ...to, d: interpolateString(f.d, to.d)(t) } : to;
    }
    default:
      return to;
  }
}

/** Interpolates from scene `a` to scene `b` at `t` ∈ [0, 1] (returns `b`'s structure). */
export function interpolateScene(a: Scene, b: Scene, t: number): Scene {
  if (t >= 1) return b;
  const prev = new Map<string, SceneNode>();
  index(a.root, prev);
  const k = Math.max(0, t);
  const walk = (n: SceneNode): SceneNode => {
    if (n.kind === 'group') return { ...n, children: n.children.map(walk) } as GroupMark;
    return tween(prev.get(n.id), n, k);
  };
  return { ...b, root: walk(b.root) as GroupMark };
}
