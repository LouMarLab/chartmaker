import { deflateSync } from 'node:zlib';
import { describe, expect, it } from 'vitest';
import { crc32, insertPngMetadata, readPngChunks, readPngInfo, textChunk } from '../src/png/png-chunks.js';
import { effectiveScale, MAX_CANVAS_SIDE } from '../src/png/export-png.js';
import { decodePng } from './helpers/png-decode.js';

/** A tiny RGBA PNG built in Node (2×2: red, green / blue, transparent). */
function tinyPng(): Uint8Array {
  const chunk = (type: string, data: Uint8Array): Uint8Array => {
    const out = new Uint8Array(12 + data.length);
    const v = new DataView(out.buffer);
    v.setUint32(0, data.length);
    out.set(Buffer.from(type, 'latin1'), 4);
    out.set(data, 8);
    v.setUint32(8 + data.length, crc32(out, 4, 8 + data.length));
    return out;
  };
  const ihdr = new Uint8Array(13);
  const v = new DataView(ihdr.buffer);
  v.setUint32(0, 2);
  v.setUint32(4, 2);
  ihdr.set([8, 6, 0, 0, 0], 8);
  const raw = Uint8Array.from([0, 255, 0, 0, 255, 0, 255, 0, 255, 0, 0, 0, 255, 255, 0, 0, 0, 0]);
  const parts = [Uint8Array.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr), chunk('IDAT', deflateSync(raw)), chunk('IEND', new Uint8Array())];
  return Uint8Array.from(parts.flatMap((p) => [...p]));
}

describe('PNG chunks', () => {
  it('computes CRC-32 check values', () => {
    expect(crc32(new TextEncoder().encode('123456789'))).toBe(0xcbf43926);
    expect(crc32(new Uint8Array())).toBe(0);
  });

  it('inserts tEXt, iTXt and pHYs after IHDR and keeps the image intact', () => {
    const png = tinyPng();
    const out = insertPngMetadata(png, { text: { Title: 'Planned vs Actual', Filters: 'Week ≥ 2026-W40', Dataset: 'Synthetic' }, dpi: 192 });
    const info = readPngInfo(out);
    expect(info.chunkTypes).toEqual(['IHDR', 'pHYs', 'tEXt', 'iTXt', 'tEXt', 'IDAT', 'IEND']);
    expect(info.text).toEqual({ Title: 'Planned vs Actual', Filters: 'Week ≥ 2026-W40', Dataset: 'Synthetic' });
    expect(info.pixelsPerMetre).toBe(Math.round(192 / 0.0254));
    expect(info.width).toBe(2);
    expect(info.hasAlpha).toBe(true);
    const img = decodePng(out);
    expect(img.pixel(0, 0)).toEqual([255, 0, 0, 255]);
    expect(img.pixel(1, 1)[3]).toBe(0);
    // Re-inserting replaces instead of duplicating.
    const again = readPngInfo(insertPngMetadata(out, { text: { Title: 'New' }, dpi: 96 }));
    expect(again.chunkTypes.filter((t) => t === 'pHYs')).toHaveLength(1);
    expect(again.text.Title).toBe('New');
  });

  it('rejects corrupt files', () => {
    const png = tinyPng();
    expect(() => readPngChunks(new Uint8Array(4))).toThrow(/Not a PNG/);
    const bad = png.slice();
    bad[20] = (bad[20] as number) ^ 0xff;
    expect(() => readPngChunks(bad)).toThrow(/CRC/);
    expect(textChunk('Ä key\u0001', 'x').length).toBeGreaterThan(12);
  });

  it('clamps the scale to the canvas size limit', () => {
    expect(effectiveScale({ width: 800, height: 400 }, 3)).toBe(3);
    expect(effectiveScale({ width: 8000, height: 400 }, 3)).toBeCloseTo(MAX_CANVAS_SIDE / 8000);
  });
});
