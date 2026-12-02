/**
 * Scene-graph helpers for exporters: walking, background handling, feature inventory (what a target format must
 * approximate) and the text a scene draws.
 *
 * @packageDocumentation
 */
import type { GroupMark, RectMark, Scene, SceneDef, SceneNode, ScenePaint, TextMark } from '@chartmaker/contracts';
import { pathBounds } from '@chartmaker/chart-engine';

/** Background of an exported chart: none, the theme's chart background, or a CSS colour. */
export type ExportBackground = 'transparent' | 'theme' | (string & {});

/** Calls `fn` for every node (depth first, parents before children). */
export function walkScene(node: SceneNode, fn: (n: SceneNode, depth: number) => void, depth = 0): void {
  fn(node, depth);
  if (node.kind === 'group') for (const c of node.children) walkScene(c, fn, depth + 1);
}

/** Every text mark of a scene. */
export function textMarks(scene: Scene): TextMark[] {
  const out: TextMark[] = [];
  walkScene(scene.root, (n) => {
    if (n.kind === 'text') out.push(n);
  });
  return out;
}

/** All characters drawn by text marks (for font subset selection). */
export function sceneText(scene: Scene): string {
  return textMarks(scene)
    .map((t) => (t.lines ?? [t.text]).join('\n'))
    .join('\n');
}

/** Returns a copy of `node` with `fn` applied bottom-up (children first). */
export function mapNode(node: SceneNode, fn: (n: SceneNode) => SceneNode): SceneNode {
  if (node.kind === 'group') return fn({ ...node, children: node.children.map((c) => mapNode(c, fn)) });
  return fn(node);
}

function isChartArea(n: SceneNode): n is RectMark {
  return n.kind === 'rect' && n.role === 'chart-area';
}

/**
 * Applies an export background: `theme` keeps the scene as compiled; `transparent` removes the chart-area fill and
 * the scene background; a colour replaces both (a chart-area rect is added when the scene has none).
 */
export function withBackground(scene: Scene, background: ExportBackground = 'theme'): Scene {
  if (background === 'theme') return scene;
  const transparent = background === 'transparent';
  let found = false;
  const children = scene.root.children.map((c) => {
    if (!isChartArea(c)) return c;
    found = true;
    const { fill: _fill, shadow: _shadow, ...rest } = c;
    return transparent ? rest : { ...rest, fill: background };
  });
  if (!found && !transparent) {
    children.unshift({
      kind: 'rect',
      id: `${scene.root.id}-export-bg`,
      role: 'chart-area',
      x: 0,
      y: 0,
      width: scene.width,
      height: scene.height,
      fill: background,
      aria: { hidden: true },
    });
  }
  const root: GroupMark = { ...scene.root, children };
  const { background: _bg, ...rest } = scene;
  return transparent ? { ...rest, root } : { ...rest, root, background };
}

/** The opaque colour exported marks sit on (used to pre-blend translucent gradient stops for PDF). */
export function backdropColor(scene: Scene): string {
  const area = scene.root.children.find(isChartArea);
  const fill = area?.fill ?? scene.background;
  return typeof fill === 'string' ? fill : '#ffffff';
}

/** What a scene uses that some export targets cannot represent natively. */
export interface SceneFeatures {
  gradients: number;
  patterns: number;
  shadows: number;
  images: number;
  /** Marks whose geometry extends beyond their clip rectangle (needs real clipping). */
  clippedOverflow: number;
  /** Text marks (with italics / non-400 weights counted separately). */
  texts: number;
  italicTexts: number;
  /** Vertically mirrored groups (text reflections, FO-66): native shapes cannot mirror text. */
  mirrored: number;
}

function paintDef(p: ScenePaint | undefined, defs: Map<string, SceneDef>): SceneDef | undefined {
  return p !== undefined && typeof p !== 'string' ? defs.get(p.ref) : undefined;
}

/** Approximate bounds of a leaf mark in its own coordinates (no transforms). */
export function nodeBounds(n: SceneNode): { x0: number; y0: number; x1: number; y1: number } | null {
  switch (n.kind) {
    case 'rect':
    case 'image':
      return { x0: Math.min(n.x, n.x + n.width), y0: Math.min(n.y, n.y + n.height), x1: Math.max(n.x, n.x + n.width), y1: Math.max(n.y, n.y + n.height) };
    case 'circle':
      return { x0: n.cx - n.r, y0: n.cy - n.r, x1: n.cx + n.r, y1: n.cy + n.r };
    case 'line':
      return { x0: Math.min(n.x1, n.x2), y0: Math.min(n.y1, n.y2), x1: Math.max(n.x1, n.x2), y1: Math.max(n.y1, n.y2) };
    case 'polyline': {
      if (!n.points.length) return null;
      const xs = n.points.map((p) => p[0]);
      const ys = n.points.map((p) => p[1]);
      return { x0: Math.min(...xs), y0: Math.min(...ys), x1: Math.max(...xs), y1: Math.max(...ys) };
    }
    case 'path': {
      if (!n.d) return null;
      const b = pathBounds(n.d);
      return { x0: b.x, y0: b.y, x1: b.x + b.width, y1: b.y + b.height };
    }
    default:
      return null;
  }
}

/** Inventory of features used by a scene (drives the PPTX native-shape fallback). */
export function sceneFeatures(scene: Scene): SceneFeatures {
  const defs = new Map(scene.defs.map((d) => [d.id, d]));
  const f: SceneFeatures = { gradients: 0, patterns: 0, shadows: 0, images: 0, clippedOverflow: 0, texts: 0, italicTexts: 0, mirrored: 0 };
  const visit = (n: SceneNode, clip: SceneDef | undefined): void => {
    const c = n.clipPath ? defs.get(n.clipPath) : clip;
    if (n.shadow) f.shadows++;
    const paints: (ScenePaint | undefined)[] = [];
    if (n.kind === 'rect' || n.kind === 'path' || n.kind === 'polyline' || n.kind === 'circle') paints.push(n.fill, n.stroke?.paint);
    if (n.kind === 'line') paints.push(n.stroke.paint);
    if (n.kind === 'text') {
      paints.push(n.fill);
      f.texts++;
      if (n.font.style === 'italic') f.italicTexts++;
    }
    for (const p of paints) {
      const d = paintDef(p, defs);
      if (d?.kind === 'linearGradient' || d?.kind === 'radialGradient') f.gradients++;
      if (d?.kind === 'pattern') f.patterns++;
    }
    if (n.kind === 'image') f.images++;
    if (n.kind === 'group' && n.transform?.scaleY !== undefined && n.transform.scaleY < 0) f.mirrored++;
    if (c && c.kind === 'clipPath' && n.kind !== 'group' && n.kind !== 'text') {
      const b = nodeBounds(n);
      const tol = 0.5;
      if (!b || b.x0 < c.x - tol || b.y0 < c.y - tol || b.x1 > c.x + c.width + tol || b.y1 > c.y + c.height + tol) f.clippedOverflow++;
    }
    if (n.kind === 'group') for (const ch of n.children) visit(ch, c);
  };
  visit(scene.root, undefined);
  return f;
}
