/**
 * Canvas pattern support shared by the on-screen Canvas renderer (`mountChart`) and the PNG exporter: draws a pattern
 * def's tile (any size, any user-space origin, including picture-fill images) on a small canvas with the same
 * renderer and turns it into a repeating `CanvasPattern` aligned like the SVG `<pattern>`; plus asynchronous image
 * decoding of the scene's embedded pictures.
 *
 * @packageDocumentation
 */
import type { PatternDef, Scene } from '@chartmaker/contracts';
import { renderToCanvas, sceneImageHrefs } from './canvas.js';
import type { Canvas2DLike } from './canvas.js';

/** A 2-D context that can create repeating patterns (browser `CanvasRenderingContext2D`, OffscreenCanvas). */
export type PatternContext = Canvas2DLike & { createPattern?(image: unknown, repetition: string): unknown };

/** Creates an off-screen tile surface of `w` × `h` device px (null when none can be made). */
export type TileSurfaceFactory = (w: number, h: number) => { ctx: PatternContext; canvas: unknown } | null;

function tileScene(def: PatternDef, w: number, h: number): Scene {
  return {
    width: w,
    height: h,
    ...(def.background ? { background: def.background } : {}),
    defs: [],
    root: { kind: 'group', id: `${def.id}-tile`, role: 'pattern', children: def.children },
    meta: {
      specId: def.id,
      chartType: 'pattern',
      title: '',
      markCount: def.children.length,
      renderer: 'canvas',
      plotArea: { x: 0, y: 0, width: w, height: h },
      scales: [],
      fonts: [],
      description: { title: '', summary: '', table: { caption: '', columns: [], rows: [] } },
      diagnostics: [],
    },
  };
}

/**
 * Pattern factory for `renderToCanvas({ createPattern })`: renders each pattern tile at `scale` device px per CSS px
 * and repeats it from the def's origin. Results are cached per def id. Falls back to the tile background colour.
 */
export function canvasPatternFactory(target: PatternContext, surface: TileSurfaceFactory, scale: number, images?: (href: string) => unknown): (def: PatternDef) => unknown {
  const cache = new Map<string, unknown>();
  return (def) => {
    if (cache.has(def.id)) return cache.get(def.id);
    const w = def.width ?? def.size;
    const h = def.height ?? def.size;
    const pw = Math.max(1, Math.round(w * scale));
    const ph = Math.max(1, Math.round(h * scale));
    const tile = surface(pw, ph);
    let out: unknown = def.background;
    if (tile) {
      renderToCanvas(tile.ctx, tileScene(def, w, h), { pixelRatio: pw / w, ...(images ? { images } : {}) });
      const pattern = target.createPattern?.(tile.canvas, 'repeat') as { setTransform?(m: DOMMatrix2DInit): void } | null | undefined;
      if (pattern) {
        pattern.setTransform?.({ a: w / pw, b: 0, c: 0, d: h / ph, e: def.x ?? 0, f: def.y ?? 0 });
        out = pattern;
      }
    }
    cache.set(def.id, out);
    return out;
  };
}

/** Decodes a `data:image/…;base64,` URL into an `ImageBitmap` (browsers and workers); `undefined` when impossible. */
export async function decodeDataUrl(href: string): Promise<unknown> {
  const m = /^data:(image\/[a-z+]+);base64,(.*)$/s.exec(href);
  const g = globalThis as unknown as { createImageBitmap?: (b: Blob) => Promise<unknown>; atob?: (s: string) => string };
  if (!m || !g.createImageBitmap || !g.atob) return undefined;
  try {
    const bin = g.atob((m[2] as string).replace(/\s/g, ''));
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    return await g.createImageBitmap(new Blob([bytes], { type: m[1] as string }));
  } catch {
    return undefined;
  }
}

/** Decodes every embedded image of a scene; resolves to a lookup for `renderToCanvas({ images })`. */
export async function decodeSceneImages(scene: Pick<Scene, 'root' | 'defs'>): Promise<(href: string) => unknown> {
  const hrefs = sceneImageHrefs(scene);
  const decoded = new Map<string, unknown>();
  await Promise.all(hrefs.map(async (h) => decoded.set(h, await decodeDataUrl(h))));
  return (href) => decoded.get(href);
}
