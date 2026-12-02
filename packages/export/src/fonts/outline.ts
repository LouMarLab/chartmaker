/**
 * "Outline text" option (research E §1.3): converts every text mark into filled glyph outlines with fontkit, for
 * consumers that ignore `@font-face` in SVG (PowerPoint, Word, Illustrator). fontkit is loaded lazily.
 *
 * Glyph positions come from the chart engine's own advance table (`measureText` of each prefix), so outlined text
 * sits exactly where the layout measured it (kerning and ligatures are off everywhere). Tabular digits are centred
 * in their tabular cell. The original string is kept as the path's `aria-label`.
 *
 * @packageDocumentation
 */
import type { GroupMark, PathMark, Scene, SceneNode, TextMark } from '@chartmaker/contracts';
import { LINE_HEIGHT, measureText } from '@chartmaker/chart-engine';
import type { FontkitFont } from 'fontkit';
import { mapNode } from '../scene/scene-utils.js';
import { loadFontAsset, ttfAssetFor } from './assets.js';
import type { FontAssetName } from './assets.js';

const fonts = new Map<FontAssetName, Promise<FontkitFont>>();

async function fontFor(asset: FontAssetName): Promise<FontkitFont> {
  let p = fonts.get(asset);
  if (!p) {
    p = (async () => {
      const fontkit = await import('fontkit');
      return fontkit.create(await loadFontAsset(asset));
    })();
    fonts.set(asset, p);
  }
  return p;
}

const round = (d: string): string =>
  d.replace(/-?\d*\.\d+(?:e[-+]?\d+)?|-?\d+e[-+]?\d+/gi, (m) => {
    const r = Math.round(Number(m) * 100) / 100;
    return Object.is(r, -0) ? '0' : String(r);
  });

/** Outline path data of one line of text with its alphabetic baseline at (x, y) and the given anchor. */
export function outlineLine(font: FontkitFont, t: Pick<TextMark, 'font' | 'anchor' | 'letterSpacing'>, line: string, x: number, y: number): string {
  const ls = t.letterSpacing ?? 0;
  const width = measureText(line, t.font) + (ls ? Array.from(line).length * ls : 0);
  let left = x - (t.anchor === 'middle' ? width / 2 : t.anchor === 'end' ? width : 0);
  const s = t.font.size / font.unitsPerEm;
  let d = '';
  const chars = Array.from(line);
  const glyphs = font.glyphsForString(line);
  // glyphsForString maps code points 1:1 (no shaping), so glyphs line up with chars.
  chars.forEach((ch, i) => {
    const g = glyphs[i];
    const cell = measureText(ch, t.font);
    if (g) {
      const gw = g.advanceWidth * s;
      const off = Math.abs(cell - gw) > 0.01 ? (cell - gw) / 2 : 0;
      d += g.path.scale(s, -s).translate(left + off, y).toSVG();
    }
    left += cell + ls;
  });
  return round(d);
}

/** Converts one text mark into a path (or a rotated group holding the path). */
async function outlineText(t: TextMark): Promise<SceneNode> {
  const font = await fontFor(ttfAssetFor(t.font.weight, t.font.style === 'italic'));
  const lines = t.lines ?? [t.text];
  const lh = t.lineHeight ?? t.font.size * LINE_HEIGHT;
  const rotated = !!t.rotate;
  const ox = rotated ? 0 : t.x;
  const oy = rotated ? 0 : t.y;
  const d = lines.map((l, i) => outlineLine(font, t, l, ox, oy + i * lh)).join('');
  const label = lines.join(' ');
  const path: PathMark = {
    kind: 'path',
    id: t.id,
    role: t.role,
    d,
    fill: t.fill,
    ...(t.stroke ? { stroke: t.stroke } : {}),
    aria: { ...t.aria, label: t.aria?.label ?? label },
    ...(t.datum ? { datum: t.datum } : {}),
    ...(t.opacity !== undefined ? { opacity: t.opacity } : {}),
    ...(t.clipPath ? { clipPath: t.clipPath } : {}),
  };
  if (!rotated) return path;
  const group: GroupMark = {
    kind: 'group',
    id: `${t.id}-outline`,
    role: t.role,
    transform: { translate: [t.x, t.y], rotate: t.rotate ?? 0 },
    children: [{ ...path, clipPath: undefined } as PathMark],
    ...(t.clipPath ? { clipPath: t.clipPath } : {}),
  };
  return group;
}

/** Returns a copy of `scene` with every text mark replaced by glyph outlines. */
export async function outlineScene(scene: Scene): Promise<Scene> {
  const texts = new Map<string, SceneNode>();
  const pending: Promise<void>[] = [];
  mapNode(scene.root, (n) => {
    if (n.kind === 'text') pending.push(outlineText(n).then((o) => void texts.set(n.id, o)));
    return n;
  });
  await Promise.all(pending);
  const root = mapNode(scene.root, (n) => (n.kind === 'text' ? (texts.get(n.id) ?? n) : n)) as GroupMark;
  return { ...scene, root };
}
