/**
 * Minimal PNG decoder for tests (8-bit RGB/RGBA, non-interlaced), using Node's zlib.
 */
import { inflateSync } from 'node:zlib';
import { readPngChunks, readPngInfo } from '../../src/png/png-chunks.js';

/** Decoded image: RGBA bytes, row-major. */
export interface DecodedPng {
  width: number;
  height: number;
  rgba: Uint8Array;
  pixel(x: number, y: number): [number, number, number, number];
}

/** Decodes an 8-bit RGB or RGBA PNG. */
export function decodePng(bytes: Uint8Array): DecodedPng {
  const info = readPngInfo(bytes);
  if (info.bitDepth !== 8 || (info.colorType !== 6 && info.colorType !== 2)) throw new Error(`Unsupported PNG ${info.colorType}/${info.bitDepth}`);
  const channels = info.colorType === 6 ? 4 : 3;
  const idat = readPngChunks(bytes).filter((c) => c.type === 'IDAT');
  const joined = new Uint8Array(idat.reduce((n, c) => n + c.data.length, 0));
  let o = 0;
  for (const c of idat) {
    joined.set(c.data, o);
    o += c.data.length;
  }
  const raw = inflateSync(joined);
  const { width, height } = info;
  const stride = width * channels;
  const out = new Uint8Array(width * height * channels);
  for (let y = 0; y < height; y++) {
    const filter = raw[y * (stride + 1)] as number;
    const line = raw.subarray(y * (stride + 1) + 1, (y + 1) * (stride + 1));
    for (let x = 0; x < stride; x++) {
      const a = x >= channels ? (out[y * stride + x - channels] as number) : 0;
      const b = y > 0 ? (out[(y - 1) * stride + x] as number) : 0;
      const c = x >= channels && y > 0 ? (out[(y - 1) * stride + x - channels] as number) : 0;
      let v = line[x] as number;
      if (filter === 1) v += a;
      else if (filter === 2) v += b;
      else if (filter === 3) v += Math.floor((a + b) / 2);
      else if (filter === 4) {
        const p = a + b - c;
        const pa = Math.abs(p - a);
        const pb = Math.abs(p - b);
        const pc = Math.abs(p - c);
        v += pa <= pb && pa <= pc ? a : pb <= pc ? b : c;
      }
      out[y * stride + x] = v & 0xff;
    }
  }
  const rgba = new Uint8Array(width * height * 4);
  for (let i = 0; i < width * height; i++) {
    rgba[i * 4] = out[i * channels] as number;
    rgba[i * 4 + 1] = out[i * channels + 1] as number;
    rgba[i * 4 + 2] = out[i * channels + 2] as number;
    rgba[i * 4 + 3] = channels === 4 ? (out[i * channels + 3] as number) : 255;
  }
  return {
    width,
    height,
    rgba,
    pixel: (x, y) => {
      const i = (y * width + x) * 4;
      return [rgba[i] as number, rgba[i + 1] as number, rgba[i + 2] as number, rgba[i + 3] as number];
    },
  };
}
