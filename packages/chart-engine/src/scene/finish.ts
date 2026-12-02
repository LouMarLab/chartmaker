/**
 * The last compile step: effects that need the finished geometry of a mark.
 *
 * 1. **Per-mark fills** – pictures and rectangular / path gradients are resolved against the mark's box (and the
 *    bar placement the column plugin recorded) into pattern defs.
 * 2. **Perspective shadows** (FO-42) – a blurred silhouette (the mark's outline under the perspective map) is drawn
 *    behind the mark.
 * 3. **Compound lines** (FO-23) – a stroke with a compound type becomes 2–3 parallel strokes (offset outlines for
 *    rectangles, circles, polylines and paths; parallel segments for lines); the mark keeps its fill, datum and
 *    accessible name.
 *
 * Renderers therefore only ever see plain marks, patterns and shadow filters.
 *
 * @packageDocumentation
 */
import type { SceneNode, SceneStroke } from '@chartmaker/contracts';
import { pathBounds } from '../geometry/path.js';
import { compoundBands, mapPath, offsetPolyline, outlinePath, outlinePolylines } from '../geometry/offset.js';
import type { FillBox } from './fills.js';
import { perspectiveMap } from './shadows.js';
import type { PaintRegistry } from './style.js';

const r2 = (v: number): number => Math.round(v * 100) / 100;

/** Box of a leaf mark (undefined for text, images and groups). */
export function markBox(n: SceneNode): FillBox | undefined {
  switch (n.kind) {
    case 'rect':
      return { x: Math.min(n.x, n.x + n.width), y: Math.min(n.y, n.y + n.height), width: Math.abs(n.width), height: Math.abs(n.height) };
    case 'circle':
      return { x: n.cx - n.r, y: n.cy - n.r, width: 2 * n.r, height: 2 * n.r };
    case 'path':
      return n.d ? pathBounds(n.d) : undefined;
    case 'polyline': {
      if (!n.points.length) return undefined;
      const xs = n.points.map((p) => p[0]);
      const ys = n.points.map((p) => p[1]);
      return { x: Math.min(...xs), y: Math.min(...ys), width: Math.max(...xs) - Math.min(...xs), height: Math.max(...ys) - Math.min(...ys) };
    }
    default:
      return undefined;
  }
}

function withAlpha(color: string, a: number): string {
  const m = /^#([0-9a-f]{6})$/i.exec(color);
  if (!m) return color;
  const h = m[1] as string;
  return `rgba(${parseInt(h.slice(0, 2), 16)},${parseInt(h.slice(2, 4), 16)},${parseInt(h.slice(4, 6), 16)},${r2(a)})`;
}

function compoundMarks(n: SceneNode, stroke: SceneStroke): SceneNode[] {
  const kind = stroke.compound;
  if (!kind) return [];
  const { compound: _c, ...base } = stroke;
  const W = stroke.width;
  const out: SceneNode[] = [];
  const common = (i: number): Pick<SceneNode, 'id' | 'role'> & { aria: { hidden: true } } => ({ id: `${n.id}-cmpd${i}`, role: n.role, aria: { hidden: true } });
  const extra = { ...(n.opacity !== undefined ? { opacity: n.opacity } : {}), ...(n.clipPath ? { clipPath: n.clipPath } : {}) };
  compoundBands(kind).forEach(([off, frac], i) => {
    const s: SceneStroke = { ...base, width: r2(W * frac) };
    const o = off * W;
    switch (n.kind) {
      case 'line': {
        const dx = n.x2 - n.x1;
        const dy = n.y2 - n.y1;
        const len = Math.hypot(dx, dy) || 1;
        const nx = (dy / len) * o;
        const ny = (-dx / len) * o;
        out.push({ kind: 'line', ...common(i), x1: r2(n.x1 + nx), y1: r2(n.y1 + ny), x2: r2(n.x2 + nx), y2: r2(n.y2 + ny), stroke: s, ...extra });
        return;
      }
      case 'rect': {
        const b = markBox(n) as FillBox;
        const w = b.width + 2 * o;
        const h = b.height + 2 * o;
        if (w <= 0 || h <= 0) return;
        const rx = n.rx ? Math.max(0, n.rx + o) : 0;
        out.push({ kind: 'rect', ...common(i), x: r2(b.x - o), y: r2(b.y - o), width: r2(w), height: r2(h), ...(rx ? { rx: r2(rx) } : {}), stroke: s, ...extra });
        return;
      }
      case 'circle':
        if (n.r + o > 0) out.push({ kind: 'circle', ...common(i), cx: n.cx, cy: n.cy, r: r2(n.r + o), stroke: s, ...extra });
        return;
      default:
        outlinePolylines(n).forEach((sub, k) => {
          const pts = offsetPolyline(sub.points, sub.closed, o).map(([x, y]) => [r2(x), r2(y)] as [number, number]);
          if (pts.length > 1) out.push({ kind: 'polyline', ...common(i), id: `${n.id}-cmpd${i}-${k}`, points: pts, ...(sub.closed ? { closed: true } : {}), stroke: s, ...extra });
        });
    }
  });
  return out;
}

function strokeOf(n: SceneNode): SceneStroke | undefined {
  return n.kind === 'rect' || n.kind === 'path' || n.kind === 'polyline' || n.kind === 'circle' || n.kind === 'line' ? n.stroke : undefined;
}

function visit(n: SceneNode, paints: PaintRegistry): SceneNode {
  if (n.kind === 'group') {
    const children = n.children.map((c) => visit(c, paints));
    return children.every((c, i) => c === n.children[i]) ? n : { ...n, children };
  }
  let node: SceneNode = n;
  // 1. Per-mark fills.
  if ((node.kind === 'rect' || node.kind === 'path' || node.kind === 'polyline' || node.kind === 'circle') && node.fill !== undefined && typeof node.fill !== 'string' && paints.isDeferred(node.fill)) {
    const box = markBox(node);
    const fill = box ? paints.resolveDeferred(node.fill, node, box) : undefined;
    const { fill: _f, ...rest } = node;
    node = (fill !== undefined ? { ...rest, fill } : rest) as SceneNode;
  }
  // 2. Perspective shadow silhouette behind the mark.
  const before: SceneNode[] = [];
  const persp = paints.perspectiveOf(node.shadow);
  if (persp) {
    const { shadow: _s, ...rest } = node;
    node = rest as SceneNode;
    const box = markBox(node);
    const d = node.kind !== 'line' ? outlinePath(node) : undefined;
    if (box && d) {
      const silhouette = mapPath(d, perspectiveMap(persp, box.y + box.height));
      const blur = persp.blur > 0 ? paints.knockout(persp.blur, persp.color, persp.opacity) : undefined;
      before.push({
        kind: 'path',
        id: `${n.id}-persp`,
        role: 'shadow',
        d: silhouette,
        fill: withAlpha(persp.color, persp.opacity),
        ...(blur ? { shadow: blur } : {}),
        ...(node.clipPath ? { clipPath: node.clipPath } : {}),
        aria: { hidden: true },
      });
    }
  }
  // 3. Compound strokes.
  const stroke = strokeOf(node);
  const after = stroke?.compound ? compoundMarks(node, stroke) : [];
  if (stroke?.compound) {
    if (node.kind === 'line') {
      return { kind: 'group', id: `${n.id}-fx`, role: n.role, children: [...before, ...after], aria: { hidden: true } };
    }
    const { stroke: _st, ...rest } = node as Exclude<SceneNode, { kind: 'line' | 'group' | 'text' | 'image' }>;
    node = rest as SceneNode;
  }
  if (!before.length && !after.length) return node;
  return { kind: 'group', id: `${n.id}-fx`, role: n.role, children: [...before, node, ...after] };
}

/** Applies per-mark fills, perspective shadows and compound strokes to a list of marks (see the module docs). */
export function finishNodes(nodes: SceneNode[], paints: PaintRegistry): SceneNode[] {
  return nodes.map((n) => visit(n, paints));
}
