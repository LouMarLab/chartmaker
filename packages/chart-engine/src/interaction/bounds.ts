/**
 * Bounding boxes of chart elements in chart coordinates (EL-05 / FO-75 drag and resize handles): the union of every
 * drawn mark whose id is `id` or starts with `id-`, with group transforms applied. Text boxes use the measured width
 * and the font size (ascent ≈ 0.8 em, descent ≈ 0.25 em), like hit-testing.
 *
 * @packageDocumentation
 */
import type { Scene, SceneNode, SceneTransform } from '@chartmaker/contracts';
import { pathBounds } from '../geometry/path.js';

type Matrix = [number, number, number, number, number, number];
const IDENTITY: Matrix = [1, 0, 0, 1, 0, 0];

function multiply(m1: Matrix, m2: Matrix): Matrix {
  const [a1, b1, c1, d1, e1, f1] = m1;
  const [a2, b2, c2, d2, e2, f2] = m2;
  return [a1 * a2 + c1 * b2, b1 * a2 + d1 * b2, a1 * c2 + c1 * d2, b1 * c2 + d1 * d2, a1 * e2 + c1 * f2 + e1, b1 * e2 + d1 * f2 + f1];
}

function transformMatrix(t: SceneTransform | undefined): Matrix {
  let m = IDENTITY;
  if (!t) return m;
  if (t.translate) m = multiply(m, [1, 0, 0, 1, t.translate[0], t.translate[1]]);
  if (t.rotate) {
    const r = (t.rotate * Math.PI) / 180;
    m = multiply(m, [Math.cos(r), Math.sin(r), -Math.sin(r), Math.cos(r), 0, 0]);
  }
  if (t.scale !== undefined) m = multiply(m, [t.scale, 0, 0, t.scale, 0, 0]);
  if (t.scaleY !== undefined) m = multiply(m, [1, 0, 0, t.scaleY, 0, 0]);
  return m;
}

/** Local box of a leaf mark (before transforms), or null for marks without extent. */
function localBox(n: SceneNode): [number, number, number, number] | null {
  switch (n.kind) {
    case 'rect':
    case 'image':
      return [Math.min(n.x, n.x + n.width), Math.min(n.y, n.y + n.height), Math.max(n.x, n.x + n.width), Math.max(n.y, n.y + n.height)];
    case 'circle':
      return [n.cx - n.r, n.cy - n.r, n.cx + n.r, n.cy + n.r];
    case 'line':
      return [Math.min(n.x1, n.x2), Math.min(n.y1, n.y2), Math.max(n.x1, n.x2), Math.max(n.y1, n.y2)];
    case 'polyline': {
      if (!n.points.length) return null;
      const xs = n.points.map((p) => p[0]);
      const ys = n.points.map((p) => p[1]);
      return [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)];
    }
    case 'path': {
      if (!n.d) return null;
      const b = pathBounds(n.d);
      return [b.x, b.y, b.x + b.width, b.y + b.height];
    }
    case 'text': {
      const x0 = n.anchor === 'middle' ? n.x - n.width / 2 : n.anchor === 'end' ? n.x - n.width : n.x;
      const extra = n.lines ? (n.lines.length - 1) * (n.lineHeight ?? n.font.size * 1.25) : 0;
      return [x0, n.y - n.font.size * 0.8, x0 + n.width, n.y + n.font.size * 0.25 + extra];
    }
    default:
      return null;
  }
}

/** Union bounding box of the element `id` (and its `id-…` parts) in chart coordinates, or undefined. */
export function elementBounds(scene: Scene, id: string): { x: number; y: number; width: number; height: number } | undefined {
  let x0 = Infinity;
  let y0 = Infinity;
  let x1 = -Infinity;
  let y1 = -Infinity;
  const matches = (nid: string): boolean => nid === id || nid.startsWith(`${id}-`);
  const visit = (n: SceneNode, m: Matrix, inside: boolean): void => {
    const hit = inside || matches(n.id);
    if (n.kind === 'group') {
      const gm = multiply(m, transformMatrix(n.transform));
      for (const c of n.children) visit(c, gm, hit);
      return;
    }
    if (!hit) return;
    const b = localBox(n);
    if (!b) return;
    // Text rotated by its own `rotate` turns about its anchor.
    const own: Matrix = n.kind === 'text' && n.rotate ? multiply(multiply([1, 0, 0, 1, n.x, n.y], transformMatrix({ rotate: n.rotate })), [1, 0, 0, 1, -n.x, -n.y]) : IDENTITY;
    const mm = multiply(m, own);
    for (const [px, py] of [
      [b[0], b[1]],
      [b[2], b[1]],
      [b[2], b[3]],
      [b[0], b[3]],
    ] as const) {
      const x = mm[0] * px + mm[2] * py + mm[4];
      const y = mm[1] * px + mm[3] * py + mm[5];
      x0 = Math.min(x0, x);
      y0 = Math.min(y0, y);
      x1 = Math.max(x1, x);
      y1 = Math.max(y1, y);
    }
  };
  visit(scene.root, IDENTITY, false);
  if (!Number.isFinite(x0)) return undefined;
  return { x: x0, y: y0, width: x1 - x0, height: y1 - y0 };
}
