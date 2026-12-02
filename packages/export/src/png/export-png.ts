/**
 * PNG export at 1×/2×/3×: the chart engine's Canvas2D renderer draws the scene on an `OffscreenCanvas` (worker or
 * main thread) or an `HTMLCanvasElement`, with Inter registered through `FontFace` from bundled bytes (offline).
 * Provenance goes into `tEXt`/`iTXt` chunks and a `pHYs` chunk records 96·scale dpi (research E §2).
 *
 * @packageDocumentation
 */
import type { PatternDef, Scene } from '@chartmaker/contracts';
import { canvasPatternFactory, decodeSceneImages, renderToCanvas } from '@chartmaker/chart-engine';
import type { Canvas2DLike } from '@chartmaker/chart-engine';
import { ensureCanvasFonts } from '../fonts/font-face.js';
import { provenanceRecord } from '../meta.js';
import type { ExportMeta } from '../meta.js';
import { sceneText, textMarks, withBackground } from '../scene/scene-utils.js';
import type { ExportBackground } from '../scene/scene-utils.js';
import { insertPngMetadata } from './png-chunks.js';

/** Largest canvas side Chromium allows. */
export const MAX_CANVAS_SIDE = 16_384;

/** Options of {@link exportPng}. */
export interface PngExportOptions {
  /** Pixel scale (default 2). */
  scale?: 1 | 2 | 3;
  /** `theme` (default), `transparent` or a CSS colour. */
  background?: ExportBackground;
  /** Provenance written to `tEXt` chunks (`Title`, `Software`, `Source`, `Dataset`, `DataDate`, `Filters`, …). */
  meta?: ExportMeta;
  /** Title chunk (default: the chart title). */
  title?: string;
  /** Write a `pHYs` chunk (96 × scale dpi). Default true. */
  physicalSize?: boolean;
}

/** Canvas surface used for rendering. */
interface Surface {
  ctx: Canvas2DLike & { createPattern?(image: unknown, repetition: string): unknown };
  toPng(): Promise<Uint8Array>;
}

function createSurface(width: number, height: number): Surface {
  const g = globalThis as unknown as { OffscreenCanvas?: typeof OffscreenCanvas; document?: Document };
  if (g.OffscreenCanvas) {
    const canvas = new g.OffscreenCanvas(width, height);
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('2D canvas context unavailable');
    return {
      ctx: ctx as unknown as Surface['ctx'],
      toPng: async () => new Uint8Array(await (await canvas.convertToBlob({ type: 'image/png' })).arrayBuffer()),
    };
  }
  if (g.document) {
    const canvas = g.document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('2D canvas context unavailable');
    return {
      ctx: ctx as unknown as Surface['ctx'],
      toPng: () =>
        new Promise((resolve, reject) =>
          canvas.toBlob((b) => (b ? b.arrayBuffer().then((a) => resolve(new Uint8Array(a)), reject) : reject(new Error('toBlob failed'))), 'image/png'),
        ),
    };
  }
  throw new Error('PNG export needs a browser or worker with OffscreenCanvas / HTMLCanvasElement');
}

/** The effective scale after clamping to the canvas size limit. */
export function effectiveScale(scene: Pick<Scene, 'width' | 'height'>, scale: number): number {
  const max = Math.max(scene.width, scene.height, 1);
  return Math.min(scale, MAX_CANVAS_SIDE / max);
}

/**
 * Pattern tiles (Excel patterns, textures, picture fills, banded gradients): each def's tile is drawn on a small
 * canvas at the export scale and repeated from the tile origin (`canvasPatternFactory` of the chart engine).
 */
function patternFactory(surface: Surface, scale: number, images: (href: string) => unknown): (def: PatternDef) => unknown {
  return canvasPatternFactory(
    surface.ctx,
    (w, h) => {
      const tile = createSurface(w, h);
      return { ctx: tile.ctx, canvas: (tile.ctx as unknown as { canvas: unknown }).canvas };
    },
    scale,
    images,
  );
}

/** Raw PNG bytes of `scene` (see {@link exportPng}). */
export async function exportPngBytes(scene: Scene, opts: PngExportOptions = {}): Promise<Uint8Array> {
  const k = effectiveScale(scene, opts.scale ?? 2);
  const s = withBackground(scene, opts.background ?? 'theme');
  const texts = textMarks(s);
  if (texts.length) {
    await ensureCanvasFonts(sceneText(s), {
      normal: texts.some((t) => t.font.style !== 'italic'),
      italic: texts.some((t) => t.font.style === 'italic'),
    });
  }
  const width = Math.max(1, Math.round(s.width * k));
  const height = Math.max(1, Math.round(s.height * k));
  const surface = createSurface(width, height);
  // Picture fills: embedded images are decoded before drawing (Canvas needs bitmaps).
  const images = await decodeSceneImages(s);
  renderToCanvas(surface.ctx, s, { pixelRatio: k, createPattern: patternFactory(surface, k, images), images });
  const png = await surface.toPng();
  const text: Record<string, string> = {
    Title: opts.title ?? (s.meta.title || s.meta.description.title || 'Chart'),
    Software: `Chartmaker${opts.meta ? ` ${opts.meta.appVersion}` : ''}`,
  };
  if (opts.meta) {
    text.Source = opts.meta.datasetName;
    Object.assign(text, provenanceRecord(opts.meta));
  }
  if (s.meta.description.summary) text.Description = s.meta.description.summary;
  return insertPngMetadata(png, { text, ...(opts.physicalSize === false ? {} : { dpi: 96 * k }) });
}

/** Exports `scene` as a PNG Blob (browser main thread or worker). */
export async function exportPng(scene: Scene, opts: PngExportOptions = {}): Promise<Blob> {
  const bytes = await exportPngBytes(scene, opts);
  return new Blob([bytes.slice().buffer], { type: 'image/png' });
}
