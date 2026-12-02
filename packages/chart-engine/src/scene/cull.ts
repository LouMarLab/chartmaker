/**
 * Vertical culling of a scene for row virtualisation (BX-32): a tall chart (e.g. a Gantt with thousands of
 * activities) is drawn at its full height inside a scrolling frame, but only the marks that touch the visible band
 * are put on screen. The scene keeps its width, height and every group, so positions and scrolling are unchanged;
 * exports and print use the full scene.
 *
 * @packageDocumentation
 */
import type { Scene, SceneNode } from '@chartmaker/contracts';
import { chooseRenderer } from '../render/canvas.js';

/** Vertical extent `[top, bottom]` of a leaf mark in its group's coordinates, or `null` when unknown (kept). */
function extent(n: SceneNode): [number, number] | null {
  switch (n.kind) {
    case 'rect':
    case 'image':
      return [Math.min(n.y, n.y + n.height), Math.max(n.y, n.y + n.height)];
    case 'line':
      return [Math.min(n.y1, n.y2), Math.max(n.y1, n.y2)];
    case 'circle':
      return [n.cy - n.r, n.cy + n.r];
    case 'polyline': {
      if (!n.points.length) return null;
      let lo = Infinity;
      let hi = -Infinity;
      for (const [, y] of n.points) [lo, hi] = [Math.min(lo, y), Math.max(hi, y)];
      return [lo, hi];
    }
    case 'text': {
      if (n.rotate) return null;
      const lines = n.lines?.length ?? 1;
      const lh = n.lineHeight ?? n.font.size * 1.2;
      return [n.y - n.font.size, n.y + (lines - 1) * lh + n.font.size * 0.3];
    }
    case 'path': {
      // Numbers of the path data in x,y pairs (M/L/C/Q coordinates; H/V/A paths are rare here and are kept).
      if (/[HhVvAaSsTt]/.test(n.d) || /[a-z]/.test(n.d.replace(/e[-+]?\d/gi, ''))) return null;
      const nums = n.d.match(/-?\d*\.?\d+(?:e[-+]?\d+)?/gi)?.map(Number) ?? [];
      if (nums.length < 2) return null;
      let lo = Infinity;
      let hi = -Infinity;
      for (let i = 1; i < nums.length; i += 2) [lo, hi] = [Math.min(lo, nums[i]!), Math.max(hi, nums[i]!)];
      return [lo, hi];
    }
    default:
      return null;
  }
}

function cullNode(n: SceneNode, y0: number, y1: number): SceneNode | null {
  if (n.kind === 'group') {
    const t = n.transform;
    // Rotated or scaled groups are kept whole; a translation shifts the band.
    if (t && ((t.rotate ?? 0) !== 0 || (t.scale ?? 1) !== 1)) return n;
    const dy = t?.translate?.[1] ?? 0;
    const children: SceneNode[] = [];
    let changed = false;
    for (const c of n.children) {
      const k = cullNode(c, y0 - dy, y1 - dy);
      if (k !== c) changed = true;
      if (k) children.push(k);
    }
    return changed ? { ...n, children } : n;
  }
  const e = extent(n);
  if (!e) return n;
  return e[1] < y0 || e[0] > y1 ? null : n;
}

/**
 * The scene with every leaf mark that lies entirely above `y0` or below `y1` (scene pixels) left out. Groups, defs,
 * size and metadata are kept (except the mark count and renderer choice, which follow the marks left); marks whose
 * extent cannot be read cheaply (rotated text, arcs) are kept.
 */
export function cullScene(scene: Scene, y0: number, y1: number): Scene {
  const root = cullNode(scene.root, y0, y1);
  if (root === scene.root) return scene;
  const out: Scene = { ...scene, root: root as Scene['root'] };
  // The mark count (and so the automatic SVG / Canvas choice) follows what is left on screen.
  const markCount = leafCount(out);
  out.meta = { ...scene.meta, markCount };
  out.meta.renderer = chooseRenderer(out);
  return out;
}

/** Number of leaf marks in a scene (for tests and diagnostics). */
export function leafCount(scene: Scene): number {
  let n = 0;
  const stack: SceneNode[] = [scene.root];
  while (stack.length) {
    const m = stack.pop()!;
    if (m.kind === 'group') stack.push(...m.children);
    else n++;
  }
  return n;
}
