/**
 * PNG chunk reading and insertion (no library): `tEXt`/`iTXt` provenance chunks and a `pHYs` chunk so Office places
 * 2×/3× images at their logical size (research E §2.1, §9). Pure, so it runs in Node, workers and browsers.
 *
 * @packageDocumentation
 */

const SIGNATURE = [137, 80, 78, 71, 13, 10, 26, 10];

let table: Uint32Array | null = null;

/** CRC-32 (ISO-HDLC, as used by PNG and zip). */
export function crc32(bytes: Uint8Array, start = 0, end = bytes.length): number {
  if (!table) {
    table = new Uint32Array(256);
    for (let n = 0; n < 256; n++) {
      let c = n;
      for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
      table[n] = c >>> 0;
    }
  }
  let c = 0xffffffff;
  for (let i = start; i < end; i++) c = (table[(c ^ (bytes[i] as number)) & 0xff] as number) ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

/** One chunk of a PNG stream. */
export interface PngChunk {
  type: string;
  /** Offset of the chunk's length field. */
  offset: number;
  data: Uint8Array;
}

/** Splits a PNG into chunks (throws on a bad signature or CRC). */
export function readPngChunks(bytes: Uint8Array): PngChunk[] {
  if (bytes.length < 8 || SIGNATURE.some((v, i) => bytes[i] !== v)) throw new Error('Not a PNG file');
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const out: PngChunk[] = [];
  let p = 8;
  while (p + 12 <= bytes.length) {
    const len = view.getUint32(p);
    const type = String.fromCharCode(...bytes.subarray(p + 4, p + 8));
    const data = bytes.subarray(p + 8, p + 8 + len);
    const crc = view.getUint32(p + 8 + len);
    if (crc32(bytes, p + 4, p + 8 + len) !== crc) throw new Error(`Bad CRC in PNG chunk ${type}`);
    out.push({ type, offset: p, data });
    p += 12 + len;
    if (type === 'IEND') break;
  }
  return out;
}

/** Header facts and text chunks of a PNG. */
export interface PngInfo {
  width: number;
  height: number;
  bitDepth: number;
  /** 6 = RGBA, 2 = RGB, … */
  colorType: number;
  hasAlpha: boolean;
  /** Pixels per metre from `pHYs`, when present. */
  pixelsPerMetre?: number;
  /** `tEXt` and `iTXt` keyword → text. */
  text: Record<string, string>;
  chunkTypes: string[];
}

const latin1 = (b: Uint8Array): string => String.fromCharCode(...b);

/** Reads size, colour type, pHYs and text chunks of a PNG. */
export function readPngInfo(bytes: Uint8Array): PngInfo {
  const chunks = readPngChunks(bytes);
  const ihdr = chunks[0];
  if (!ihdr || ihdr.type !== 'IHDR') throw new Error('PNG without IHDR');
  const v = new DataView(ihdr.data.buffer, ihdr.data.byteOffset, ihdr.data.byteLength);
  const colorType = ihdr.data[9] as number;
  const info: PngInfo = {
    width: v.getUint32(0),
    height: v.getUint32(4),
    bitDepth: ihdr.data[8] as number,
    colorType,
    hasAlpha: colorType === 4 || colorType === 6 || chunks.some((c) => c.type === 'tRNS'),
    text: {},
    chunkTypes: chunks.map((c) => c.type),
  };
  for (const c of chunks) {
    if (c.type === 'pHYs') {
      const pv = new DataView(c.data.buffer, c.data.byteOffset, c.data.byteLength);
      if (c.data[8] === 1) info.pixelsPerMetre = pv.getUint32(0);
    } else if (c.type === 'tEXt') {
      const z = c.data.indexOf(0);
      info.text[latin1(c.data.subarray(0, z))] = latin1(c.data.subarray(z + 1));
    } else if (c.type === 'iTXt') {
      // keyword \0 compressionFlag compressionMethod languageTag \0 translatedKeyword \0 text
      const z = c.data.indexOf(0);
      const keyword = latin1(c.data.subarray(0, z));
      if (c.data[z + 1] !== 0) continue; // compressed iTXt is not written by us
      let p = z + 3;
      p = c.data.indexOf(0, p) + 1;
      p = c.data.indexOf(0, p) + 1;
      info.text[keyword] = new TextDecoder().decode(c.data.subarray(p));
    }
  }
  return info;
}

function chunk(type: string, data: Uint8Array): Uint8Array {
  const out = new Uint8Array(12 + data.length);
  const v = new DataView(out.buffer);
  v.setUint32(0, data.length);
  for (let i = 0; i < 4; i++) out[4 + i] = type.charCodeAt(i);
  out.set(data, 8);
  v.setUint32(8 + data.length, crc32(out, 4, 8 + data.length));
  return out;
}

const isLatin1 = (s: string): boolean => /^[\u0001-ÿ]*$/.test(s);

/** A `tEXt` chunk (Latin-1 text) or an uncompressed `iTXt` chunk (UTF-8) when the text needs it. */
export function textChunk(keyword: string, text: string): Uint8Array {
  const key = keyword.replace(/[^ -~¡-ÿ]/g, '_').slice(0, 79) || 'Comment';
  const keyBytes = Uint8Array.from(key, (c) => c.charCodeAt(0));
  if (isLatin1(text)) {
    const data = new Uint8Array(keyBytes.length + 1 + text.length);
    data.set(keyBytes);
    for (let i = 0; i < text.length; i++) data[keyBytes.length + 1 + i] = text.charCodeAt(i);
    return chunk('tEXt', data);
  }
  const utf8 = new TextEncoder().encode(text);
  const data = new Uint8Array(keyBytes.length + 5 + utf8.length);
  data.set(keyBytes);
  // \0, compression flag 0, method 0, empty language tag \0, empty translated keyword \0
  data.set(utf8, keyBytes.length + 5);
  return chunk('iTXt', data);
}

/** A `pHYs` chunk for `dpi` dots per inch. */
export function physChunk(dpi: number): Uint8Array {
  const ppm = Math.round(dpi / 0.0254);
  const data = new Uint8Array(9);
  const v = new DataView(data.buffer);
  v.setUint32(0, ppm);
  v.setUint32(4, ppm);
  data[8] = 1;
  return chunk('pHYs', data);
}

/**
 * Inserts text chunks (and optionally `pHYs`) right after `IHDR`. Existing `pHYs` and text chunks with the same
 * keywords are replaced.
 */
export function insertPngMetadata(bytes: Uint8Array, opts: { text?: Record<string, string>; dpi?: number }): Uint8Array {
  const chunks = readPngChunks(bytes);
  const keys = new Set(Object.keys(opts.text ?? {}));
  const parts: Uint8Array[] = [Uint8Array.from(SIGNATURE)];
  for (const c of chunks) {
    const raw = bytes.subarray(c.offset, c.offset + 12 + c.data.length);
    if (c.type === 'pHYs' && opts.dpi) continue;
    if ((c.type === 'tEXt' || c.type === 'iTXt') && keys.has(latin1(c.data.subarray(0, c.data.indexOf(0))))) continue;
    parts.push(raw);
    if (c.type === 'IHDR') {
      if (opts.dpi) parts.push(physChunk(opts.dpi));
      for (const [k, v] of Object.entries(opts.text ?? {})) parts.push(textChunk(k, v));
    }
  }
  const total = parts.reduce((n, p) => n + p.length, 0);
  const out = new Uint8Array(total);
  let o = 0;
  for (const p of parts) {
    out.set(p, o);
    o += p.length;
  }
  return out;
}
