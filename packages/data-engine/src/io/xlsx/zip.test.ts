/** Hostile and malformed ZIP archives (M9): every case is rejected quickly with a clear error, never hangs. */
import { describe, expect, it } from 'vitest';
import { strToU8, zipSync } from 'fflate';
import { ZipArchive, ZipFormatError, ZipLimitError } from './zip';
import { openWorkbook } from './workbook';

const SIG_CEN = 0x02014b50;
const SIG_EOCD = 0x06054b50;

/** Offset of the (first) central directory header and of the EOCD record. */
function layout(z: Uint8Array): { cen: number; eocd: number } {
  const v = new DataView(z.buffer, z.byteOffset, z.byteLength);
  let eocd = -1;
  for (let i = z.length - 22; i >= 0; i--) if (v.getUint32(i, true) === SIG_EOCD) {
    eocd = i;
    break;
  }
  const cen = v.getUint32(eocd + 16, true);
  expect(v.getUint32(cen, true)).toBe(SIG_CEN);
  return { cen, eocd };
}

function patch(z: Uint8Array, fn: (v: DataView, l: { cen: number; eocd: number }) => void): Uint8Array {
  const c = z.slice();
  fn(new DataView(c.buffer), layout(c));
  return c;
}

/** A hand-built ZIP64 archive with one stored entry whose sizes and offset live in the ZIP64 extra field. */
function zip64(name: string, body: Uint8Array, opts: { badRecord?: boolean; shortExtra?: boolean; hugeValue?: boolean } = {}): Uint8Array {
  const enc = strToU8(name);
  const parts: number[] = [];
  const u16 = (n: number): void => void parts.push(n & 0xff, (n >>> 8) & 0xff);
  const u32 = (n: number): void => void parts.push(n & 0xff, (n >>> 8) & 0xff, (n >>> 16) & 0xff, (n >>> 24) & 0xff);
  const u64 = (n: number): void => {
    u32(n % 2 ** 32);
    u32(opts.hugeValue ? 0xffffffff : Math.floor(n / 2 ** 32));
  };
  // Local header + data (stored).
  u32(0x04034b50); u16(45); u16(0); u16(0); u16(0); u16(0); u32(0); u32(body.length); u32(body.length); u16(enc.length); u16(0);
  parts.push(...enc, ...body);
  const cen = parts.length;
  const extra = opts.shortExtra ? 8 : 24;
  u32(SIG_CEN); u16(45); u16(45); u16(0); u16(0); u16(0); u16(0); u32(0);
  u32(0xffffffff); u32(0xffffffff); u16(enc.length); u16(4 + extra); u16(0); u16(0); u16(0); u32(0); u32(0xffffffff);
  parts.push(...enc);
  u16(0x0001); u16(extra);
  u64(body.length);
  if (!opts.shortExtra) {
    u64(body.length);
    u64(0);
  }
  const cdSize = parts.length - cen;
  const rec = parts.length;
  u32(opts.badRecord ? 0x12345678 : 0x06064b50); u64(44); u16(45); u16(45); u32(0); u32(0); u64(1); u64(1); u64(cdSize); u64(cen);
  u32(0x07064b50); u32(0); u64(rec); u32(1);
  u32(SIG_EOCD); u16(0); u16(0); u16(0xffff); u16(0xffff); u32(0xffffffff); u32(0xffffffff); u16(0);
  return Uint8Array.from(parts);
}

describe('ZIP reader limits and malformed archives (M9)', () => {
  it('reads a well-formed ZIP64 archive from its extended information', () => {
    const z = new ZipArchive(zip64('xl/workbook.xml', strToU8('<workbook/>')));
    expect(z.names()).toEqual(['xl/workbook.xml']);
    expect(z.text('xl/workbook.xml')).toBe('<workbook/>');
  });

  it('rejects malformed ZIP64 structures instead of looping', () => {
    const body = strToU8('<x/>');
    expect(() => new ZipArchive(zip64('a', body, { badRecord: true }))).toThrow(/ZIP64/);
    expect(() => new ZipArchive(zip64('a', body, { shortExtra: true }))).toThrow(/ZIP64/);
    expect(() => new ZipArchive(zip64('a', body, { hugeValue: true }))).toThrow(ZipFormatError);
    // EOCD says ZIP64 but there is no locator.
    const plain = zipSync({ a: strToU8('hi') }, { level: 0 });
    const noLoc = patch(plain, (v, l) => v.setUint16(l.eocd + 10, 0xffff, true));
    expect(() => new ZipArchive(noLoc)).toThrow(/locator/);
  });

  it('rejects offsets and sizes outside the file', () => {
    const z = zipSync({ a: strToU8('hello'), b: strToU8('world') });
    expect(() => new ZipArchive(patch(z, (v, l) => v.setUint32(l.eocd + 16, 0x7fffffff, true)))).toThrow(ZipFormatError);
    expect(() => new ZipArchive(patch(z, (v, l) => v.setUint32(l.cen + 42, 0x7ffffff0, true)))).toThrow(/outside the file/);
    expect(() => new ZipArchive(patch(z, (v, l) => v.setUint32(l.cen + 20, 0x7ffffff0, true)))).toThrow(/outside the file/);
    expect(() => new ZipArchive(patch(z, (v, l) => v.setUint16(l.cen + 28, 0xfff0, true)))).toThrow(ZipFormatError);
    expect(() => new ZipArchive(patch(z, (v, l) => v.setUint16(l.eocd + 10, 50, true)))).toThrow(/central directory/);
  });

  it('rejects zip bombs by ratio, entry size, total size and entry count', () => {
    const zeros = new Uint8Array(8 * 1024 * 1024);
    const bomb = zipSync({ 'xl/worksheets/sheet1.xml': zeros }, { level: 9 });
    expect(bomb.length).toBeLessThan(100_000);
    expect(() => new ZipArchive(bomb)).toThrow(ZipLimitError);
    expect(() => new ZipArchive(bomb)).toThrow(/zip bomb/);
    // Raised ratio: the per-entry size limit still applies.
    expect(() => new ZipArchive(bomb, { maxRatio: 1e9, maxEntrySize: 1024 * 1024 })).toThrow(/too large/);
    const two = zipSync({ a: new Uint8Array(600), b: new Uint8Array(600) });
    expect(() => new ZipArchive(two, { maxTotalSize: 1000 })).toThrow(/too large when unpacked/);
    expect(() => new ZipArchive(two, { maxEntries: 1 })).toThrow(/too many entries/);
    expect(() => openWorkbook(bomb)).toThrow(ZipLimitError);
  });

  it('never inflates more than the declared size and detects short streams', () => {
    const z = zipSync({ a: strToU8('x'.repeat(5000)) }, { level: 6 });
    // Header claims 10 bytes: the output buffer cannot grow past them.
    const small = new ZipArchive(patch(z, (v, l) => v.setUint32(l.cen + 24, 10, true)));
    let out: Uint8Array | null = null;
    try {
      out = small.read('a');
    } catch (e) {
      expect(e).toBeInstanceOf(ZipFormatError);
    }
    if (out) expect(out.length).toBeLessThanOrEqual(10);
    // Header claims more than the stream holds.
    const big = new ZipArchive(patch(z, (v, l) => v.setUint32(l.cen + 24, 9000, true)));
    expect(() => big.read('a')).toThrow(/inflated 5000 bytes, header says 9000/);
    // Corrupt deflate data.
    const corrupt = patch(z, (v, l) => {
      const lo = v.getUint32(l.cen + 42, true);
      const start = lo + 30 + v.getUint16(lo + 26, true);
      for (let i = 0; i < 8; i++) v.setUint8(start + i, 0xff);
    });
    expect(() => new ZipArchive(corrupt).read('a')).toThrow(ZipFormatError);
    // Stored entry whose sizes disagree, and an unknown method.
    const stored = zipSync({ a: strToU8('abc') }, { level: 0 });
    expect(() => new ZipArchive(patch(stored, (v, l) => v.setUint32(l.cen + 24, 2, true))).read('a')).toThrow(/size mismatch/);
    expect(() => new ZipArchive(patch(stored, (v, l) => v.setUint16(l.cen + 10, 12, true))).read('a')).toThrow(/compression method 12/);
  });

  it('treats prototype-like entry names as plain names', () => {
    const z = new ZipArchive(zipSync({ __proto__x: strToU8('a'), constructor: strToU8('b') }));
    expect(z.has('constructor')).toBe(true);
    expect(z.has('toString')).toBe(false);
    expect(z.text('constructor')).toBe('b');
    expect(z.read('hasOwnProperty')).toBeNull();
  });
});
