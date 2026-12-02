/**
 * Fills that need the geometry of the mark they paint (resolved per mark after the marks exist) and texture tiles:
 *
 * - **Picture** (CO-06, FO-08): a user picture (embedded data URL) stretched over the mark's box, stacked along a
 *   bar at its aspect ratio, stacked with N value units per picture, or tiled with offset / scale / alignment /
 *   mirroring; transparency is the image opacity. Pictures become pattern tiles holding `image` marks, so every
 *   renderer and exporter that draws patterns draws them.
 * - **Rectangular** and **path** gradients (FO-04): drawn as {@link GRADIENT_BANDS} nested colour bands (rectangles
 *   from the centre or a corner; scaled copies of the mark's outline towards its centre) in a pattern tile the size
 *   of the mark. SVG and Canvas have no native equivalent, so all renderers draw the same stepped approximation.
 * - **Texture** (FO-08): the built-in procedural textures (`textures.ts`), tiled from the user-space origin.
 *
 * @packageDocumentation
 */
import type { PathGradientFill, PatternDef, PictureFill, RectangularGradientFill, SceneNode, TextureFill } from '@chartmaker/contracts';
import { outlinePath } from '../geometry/offset.js';
import { GRADIENT_BANDS, colorAt } from './gradients.js';
import { textureTile } from './textures.js';

/** Fills resolved per mark. */
export type DeferredFill = PictureFill | RectangularGradientFill | PathGradientFill;

/** A box in chart px. */
export interface FillBox {
  x: number;
  y: number;
  width: number;
  height: number;
}

/** Where a bar starts and how long one value unit is (picture stacking along columns and bars, CO-06). */
export interface BarPlacement {
  /** Bars grow horizontally (bar chart). */
  horizontal: boolean;
  /** Pixel position of the bar's base on the value axis. */
  base: number;
  /** Pixels per value unit (absolute). */
  unitPx: number;
}

const r2 = (v: number): number => Math.round(v * 100) / 100;

/**
 * True for embedded raster pictures (the only picture sources the engine draws; nothing is ever fetched). A picture
 * fill without `src` (a saved chart opened outside the tab that chose the picture) is not embedded.
 */
export function isEmbeddedPicture(src: string | undefined): src is string {
  return src !== undefined && /^data:image\/(png|jpeg|gif|webp);base64,[A-Za-z0-9+/=\s]+$/.test(src);
}

/** Pattern def of a texture fill (tiled from the user-space origin, shared by every mark using it). */
export function texturePattern(fill: TextureFill, id: string): PatternDef {
  const tile = textureTile(fill.texture, id);
  const k = Math.min(10, Math.max(0.1, fill.scale ?? 1));
  const opacity = 1 - Math.min(1, Math.max(0, fill.transparency ?? 0));
  const size = r2(tile.size * k);
  const group: SceneNode = {
    kind: 'group',
    id: `${id}-g`,
    role: 'pattern',
    ...(k !== 1 ? { transform: { scale: k } } : {}),
    ...(opacity < 1 ? { opacity } : {}),
    children: tile.children,
  };
  const bg = opacity < 1 ? alphaHex(tile.base, opacity) : tile.base;
  return {
    kind: 'pattern',
    id,
    size,
    background: bg,
    children: [group],
    ...(fill.offsetX ? { x: fill.offsetX } : {}),
    ...(fill.offsetY ? { y: fill.offsetY } : {}),
  };
}

function alphaHex(hex: string, a: number): string {
  const h = hex.replace('#', '');
  return `rgba(${parseInt(h.slice(0, 2), 16)},${parseInt(h.slice(2, 4), 16)},${parseInt(h.slice(4, 6), 16)},${r2(a)})`;
}

function picturePattern(f: PictureFill, b: FillBox, place: BarPlacement | undefined, id: string): PatternDef {
  const iw = f.width > 0 ? f.width : 1;
  const ih = f.height > 0 ? f.height : 1;
  const opacity = 1 - Math.min(1, Math.max(0, f.transparency ?? 0));
  let k = 0;
  const img = (x: number, y: number, w: number, h: number, flip?: 'x' | 'y' | 'xy'): SceneNode => ({
    kind: 'image',
    id: `${id}-i${k++}`,
    role: 'pattern',
    x: r2(x),
    y: r2(y),
    width: r2(w),
    height: r2(h),
    href: f.src ?? '',
    stretch: true,
    ...(flip ? { flip } : {}),
    ...(opacity < 1 ? { opacity: r2(opacity) } : {}),
  });
  const def = (x: number, y: number, w: number, h: number, children: SceneNode[]): PatternDef => ({
    kind: 'pattern',
    id,
    size: r2(w),
    width: r2(w),
    height: r2(h),
    x: r2(x),
    y: r2(y),
    children,
  });
  const mode = f.mode ?? 'stretch';
  if (mode === 'tile') {
    const t = f.tile ?? {};
    const tw = Math.max(1, (iw * (t.scaleX ?? 100)) / 100);
    const th = Math.max(1, (ih * (t.scaleY ?? 100)) / 100);
    const mx = t.mirror === 'horizontal' || t.mirror === 'both';
    const my = t.mirror === 'vertical' || t.mirror === 'both';
    const children = [img(0, 0, tw, th)];
    if (mx) children.push(img(tw, 0, tw, th, 'x'));
    if (my) children.push(img(0, th, tw, th, 'y'));
    if (mx && my) children.push(img(tw, th, tw, th, 'xy'));
    const align = t.align ?? 'topLeft';
    const ax = /Left$|^left$/.test(align) ? 0 : /Right$|^right$/.test(align) ? b.width - tw : (b.width - tw) / 2;
    const ay = align.startsWith('top') ? 0 : align.startsWith('bottom') ? b.height - th : (b.height - th) / 2;
    return def(b.x + ax + (t.offsetX ?? 0), b.y + ay + (t.offsetY ?? 0), tw * (mx ? 2 : 1), th * (my ? 2 : 1), children);
  }
  if (mode === 'stack' || mode === 'stackScale') {
    const units = Math.max(1e-9, f.unitsPerPicture ?? 1);
    if (place?.horizontal) {
      const th = Math.max(1, b.height);
      const tw = Math.max(1, mode === 'stack' ? (th * iw) / ih : units * place.unitPx);
      return def(place.base, b.y, tw, th, [img(0, 0, tw, th)]);
    }
    const tw = Math.max(1, b.width);
    const th = Math.max(1, mode === 'stack' || !place ? (tw * ih) / iw : units * place.unitPx);
    return def(b.x, place ? place.base : b.y + b.height, tw, th, [img(0, 0, tw, th)]);
  }
  return def(b.x, b.y, Math.max(1, b.width), Math.max(1, b.height), [img(0, 0, Math.max(1, b.width), Math.max(1, b.height))]);
}

function rectangularPattern(f: RectangularGradientFill, b: FillBox, id: string): PatternDef {
  const w = Math.max(1, b.width);
  const h = Math.max(1, b.height);
  const origin = f.origin ?? 'center';
  const children: SceneNode[] = [];
  for (let i = 0; i < GRADIENT_BANDS; i++) {
    const t = 1 - i / GRADIENT_BANDS;
    const bw = w * t;
    const bh = h * t;
    const x = origin === 'center' ? (w - bw) / 2 : origin.endsWith('Right') ? w - bw : 0;
    const y = origin === 'center' ? (h - bh) / 2 : origin.startsWith('bottom') ? h - bh : 0;
    children.push({ kind: 'rect', id: `${id}-b${i}`, role: 'pattern', x: r2(x), y: r2(y), width: r2(bw), height: r2(bh), fill: colorAt(f.stops, t) });
  }
  return { kind: 'pattern', id, size: r2(w), width: r2(w), height: r2(h), x: r2(b.x), y: r2(b.y), children };
}

function pathPattern(f: PathGradientFill, mark: SceneNode, b: FillBox, id: string): PatternDef {
  const d = outlinePath(mark);
  if (!d || mark.kind === 'rect') return rectangularPattern({ type: 'rectangular', origin: 'center', stops: f.stops }, b, id);
  const w = Math.max(1, b.width);
  const h = Math.max(1, b.height);
  const cx = b.x + b.width / 2;
  const cy = b.y + b.height / 2;
  const children: SceneNode[] = [];
  for (let i = 0; i < GRADIENT_BANDS; i++) {
    const t = 1 - i / GRADIENT_BANDS;
    children.push({
      kind: 'group',
      id: `${id}-b${i}`,
      role: 'pattern',
      transform: { translate: [r2((1 - t) * cx - b.x), r2((1 - t) * cy - b.y)], scale: Math.round(t * 1e4) / 1e4 },
      children: [{ kind: 'path', id: `${id}-b${i}-p`, role: 'pattern', d, fill: colorAt(f.stops, t) }],
    });
  }
  return { kind: 'pattern', id, size: r2(w), width: r2(w), height: r2(h), x: r2(b.x), y: r2(b.y), children };
}

/** Pattern def of a deferred fill for one mark (box `b`, optional bar placement). */
export function deferredPattern(fill: DeferredFill, mark: SceneNode, b: FillBox, place: BarPlacement | undefined, id: string): PatternDef {
  switch (fill.type) {
    case 'picture':
      return picturePattern(fill, b, place, id);
    case 'rectangular':
      return rectangularPattern(fill, b, id);
    default:
      return pathPattern(fill, mark, b, id);
  }
}
