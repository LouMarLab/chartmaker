/**
 * Small factories for scene marks used across the compiler and plugins.
 *
 * @packageDocumentation
 */
import type {
  CircleMark,
  DatumRef,
  MarkAria,
  MarkerShape,
  PathMark,
  SceneFont,
  SceneNode,
  ScenePaint,
  SceneStroke,
  TextMark,
} from '@chartmaker/contracts';
import { isOpenShape, symbolPath } from '../geometry/curves.js';
import { LINE_HEIGHT, measureText } from '../text/measure.js';

/** Creates a text mark (single or multi-line); measures its width. */
export function textMark(
  id: string,
  role: string,
  text: string | string[],
  x: number,
  y: number,
  font: SceneFont,
  fill: ScenePaint,
  anchor: TextMark['anchor'] = 'start',
  extra: { rotate?: number; aria?: MarkAria; datum?: DatumRef; opacity?: number } = {},
): TextMark {
  const lines = Array.isArray(text) ? text : [text];
  const width = Math.max(0, ...lines.map((l) => measureText(l, font)));
  return {
    kind: 'text',
    id,
    role,
    x: round(x),
    y: round(y),
    text: lines.join(' '),
    ...(lines.length > 1 ? { lines, lineHeight: round(font.size * LINE_HEIGHT) } : {}),
    font,
    fill,
    anchor,
    width: round(width),
    ...(extra.rotate ? { rotate: extra.rotate } : {}),
    ...(extra.aria ? { aria: extra.aria } : {}),
    ...(extra.datum ? { datum: extra.datum } : {}),
    ...(extra.opacity !== undefined && extra.opacity < 1 ? { opacity: extra.opacity } : {}),
  };
}

/** Creates a marker mark (circle or symbol path). */
export function markerMark(
  id: string,
  role: string,
  shape: MarkerShape,
  cx: number,
  cy: number,
  size: number,
  fill: ScenePaint | undefined,
  stroke: SceneStroke | undefined,
  extra: { datum?: DatumRef; aria?: MarkAria } = {},
): SceneNode {
  if (shape === 'circle') {
    const m: CircleMark = {
      kind: 'circle',
      id,
      role,
      cx: round(cx),
      cy: round(cy),
      r: round(size / 2),
      ...(fill !== undefined ? { fill } : {}),
      ...(stroke ? { stroke } : {}),
      ...extra,
    };
    return m;
  }
  const open = isOpenShape(shape);
  const m: PathMark = {
    kind: 'path',
    id,
    role,
    d: symbolPath(shape, cx, cy, size),
    ...(!open && fill !== undefined ? { fill } : {}),
    ...(open ? { stroke: stroke ?? { paint: typeof fill === 'string' ? fill : '#000', width: 1.5 } } : stroke ? { stroke } : {}),
    ...extra,
  };
  return m;
}

/** Rounds to 2 decimals (deterministic output). */
export function round(v: number): number {
  const r = Math.round(v * 100) / 100;
  return Object.is(r, -0) ? 0 : r;
}

/** Counts leaf marks of a node tree. */
export function countMarks(nodes: readonly SceneNode[]): number {
  let n = 0;
  for (const node of nodes) n += node.kind === 'group' ? countMarks(node.children) : 1;
  return n;
}
