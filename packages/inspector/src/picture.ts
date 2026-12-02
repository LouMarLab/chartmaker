/**
 * Picture fills from a user-chosen image file (CO-06, FO-08), read and downscaled **in the browser**: the file never
 * leaves it. The result is a `data:` URL kept in this tab only (never in a saved definition, A-150) and capped at
 * {@link PICTURE_FILL_MAX_CHARS} (256 KB): larger pictures are downscaled (longest side ≤ 1024 px, then smaller) and
 * re-encoded as PNG, then JPEG, until they fit (assumption A-142).
 *
 * @packageDocumentation
 */
import type { PictureFill } from '@chartmaker/contracts';
import { PICTURE_FILL_MAX_CHARS } from '@chartmaker/contracts';

/** A decoded image (natural size + a drawable source). */
export interface DecodedPicture {
  width: number;
  height: number;
  source: unknown;
}

/** Browser hooks (injectable for tests). */
export interface PictureCodec {
  /** Reads a file as a data URL. */
  readDataUrl(file: Blob): Promise<string>;
  /** Decodes a file into a drawable image. */
  decode(file: Blob): Promise<DecodedPicture>;
  /** Draws `source` at `w` × `h` and encodes it (`image/png` or `image/jpeg` with `quality`). */
  encode(source: unknown, w: number, h: number, type: 'image/png' | 'image/jpeg', quality?: number): Promise<string>;
}

/** Longest side of an embedded picture in px. */
export const PICTURE_MAX_SIDE = 1024;

const ALLOWED = /^data:image\/(png|jpeg|gif|webp);base64,/;

/** The browser codec: FileReader, `createImageBitmap` and a canvas (`OffscreenCanvas` when available). */
export const browserPictureCodec: PictureCodec = {
  readDataUrl: (file) =>
    new Promise((resolve, reject) => {
      const r = new FileReader();
      r.onload = () => resolve(String(r.result));
      r.onerror = () => reject(r.error ?? new Error('Could not read the file'));
      r.readAsDataURL(file);
    }),
  decode: async (file) => {
    const bmp = await createImageBitmap(file);
    return { width: bmp.width, height: bmp.height, source: bmp };
  },
  encode: async (source, w, h, type, quality) => {
    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('No 2-D canvas available to resize the picture');
    ctx.drawImage(source as CanvasImageSource, 0, 0, w, h);
    return canvas.toDataURL(type, quality);
  },
};

/**
 * Builds a picture fill from an image file: kept as is when it is a PNG/JPEG/GIF/WebP within the size cap and
 * {@link PICTURE_MAX_SIDE}, otherwise downscaled and re-encoded until it fits. Rejects files that are not images or
 * cannot be made small enough.
 */
export async function pictureFillFromFile(file: Blob & { name?: string }, codec: PictureCodec = browserPictureCodec, maxChars = PICTURE_FILL_MAX_CHARS): Promise<PictureFill & { src: string }> {
  if (file.type && !file.type.startsWith('image/')) throw new Error('Choose an image file (PNG, JPEG, GIF or WebP)');
  const img = await codec.decode(file);
  if (!(img.width > 0 && img.height > 0)) throw new Error('The picture has no size');
  const name = file.name ? { name: file.name } : {};
  const longest = Math.max(img.width, img.height);
  if (longest <= PICTURE_MAX_SIDE && file.size <= maxChars * 0.74) {
    const url = await codec.readDataUrl(file);
    if (ALLOWED.test(url) && url.length <= maxChars) return { type: 'picture', src: url, width: img.width, height: img.height, mode: 'stretch', ...name };
  }
  let k = Math.min(1, PICTURE_MAX_SIDE / longest);
  for (let attempt = 0; attempt < 8; attempt++) {
    const w = Math.max(1, Math.round(img.width * k));
    const h = Math.max(1, Math.round(img.height * k));
    for (const [type, q] of [['image/png', undefined], ['image/jpeg', 0.85], ['image/jpeg', 0.7]] as const) {
      const url = await codec.encode(img.source, w, h, type, q);
      if (ALLOWED.test(url) && url.length <= maxChars) return { type: 'picture', src: url, width: w, height: h, mode: 'stretch', ...name };
    }
    k *= 0.7;
  }
  throw new Error('The picture is too large even after downscaling');
}
