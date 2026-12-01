/**
 * Minimal ZIP container reader: indexes the central directory once (ZIP and ZIP64) and inflates single entries on
 * demand with fflate's raw `inflateSync` (so detection reads only the parts it needs).
 *
 * Hardening against hostile uploads (M9): every size and offset is checked against the file before use, ZIP64
 * fields are read from their extra field with sanity checks (no fallback to a whole-archive unzip), and limits cap
 * the number of entries, the inflated size of one entry and of the whole archive, and the compression ratio
 * (zip bombs). An entry that inflates to a different size than its header declares is rejected.
 *
 * @packageDocumentation
 */
import { inflateSync } from 'fflate';

interface Entry {
  name: string;
  method: number;
  compressedSize: number;
  size: number;
  localOffset: number;
}

/** Limits applied while reading an archive. */
export interface ZipLimits {
  /** Maximum number of entries (default 20,000). */
  maxEntries: number;
  /** Maximum inflated size of one entry in bytes (default 768 MiB). */
  maxEntrySize: number;
  /** Maximum total inflated size of all entries in bytes (default 1.5 GiB). */
  maxTotalSize: number;
  /** Maximum inflated ÷ compressed ratio for entries larger than 1 MiB (default 250). */
  maxRatio: number;
}

/** Default limits: far above the largest real workbook (≈ 30× compression, < 200 MB inflated). */
export const DEFAULT_ZIP_LIMITS: ZipLimits = {
  maxEntries: 20_000,
  maxEntrySize: 768 * 1024 * 1024,
  maxTotalSize: 1536 * 1024 * 1024,
  maxRatio: 250,
};

const SIG_EOCD = 0x06054b50;
const SIG_EOCD64 = 0x06064b50;
const SIG_EOCD64_LOC = 0x07064b50;
const SIG_CEN = 0x02014b50;
const SIG_LOC = 0x04034b50;
const MAX32 = 0xffffffff;
const RATIO_FLOOR = 1024 * 1024;

/** Thrown when the bytes are not a readable ZIP (and therefore not an XLSX). */
export class ZipFormatError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'ZipFormatError';
  }
}

/** Thrown when an archive exceeds a {@link ZipLimits} limit (likely a zip bomb). */
export class ZipLimitError extends ZipFormatError {
  constructor(message: string) {
    super(message);
    this.name = 'ZipLimitError';
  }
}

/** Lazily inflating ZIP archive. */
export class ZipArchive {
  private readonly bytes: Uint8Array;
  private readonly view: DataView;
  private readonly entries = new Map<string, Entry>();
  private readonly limits: ZipLimits;
  private inflated = 0;

  constructor(bytes: Uint8Array, limits: Partial<ZipLimits> = {}) {
    this.bytes = bytes;
    this.view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    this.limits = { ...DEFAULT_ZIP_LIMITS, ...limits };
    this.index();
  }

  private u16(o: number): number {
    this.need(o, 2);
    return this.view.getUint16(o, true);
  }

  private u32(o: number): number {
    this.need(o, 4);
    return this.view.getUint32(o, true);
  }

  /** 64-bit little-endian value; rejects values beyond 2^53 (never valid in a browser-sized file). */
  private u64(o: number): number {
    this.need(o, 8);
    const lo = this.view.getUint32(o, true);
    const hi = this.view.getUint32(o + 4, true);
    if (hi > 0x1fffff) throw new ZipFormatError('corrupt ZIP64 field (value out of range)');
    return hi * 2 ** 32 + lo;
  }

  private need(o: number, n: number): void {
    if (!Number.isInteger(o) || o < 0 || o + n > this.bytes.length) throw new ZipFormatError('corrupt ZIP structure (offset outside the file)');
  }

  private index(): void {
    const b = this.bytes;
    if (b.length < 22) throw new ZipFormatError('file too small to be a ZIP/XLSX');
    let eocd = -1;
    const stop = Math.max(0, b.length - 22 - 65535);
    for (let i = b.length - 22; i >= stop; i--) {
      if (this.view.getUint32(i, true) === SIG_EOCD) {
        eocd = i;
        break;
      }
    }
    if (eocd < 0) throw new ZipFormatError('no ZIP end-of-central-directory record (not an XLSX file)');
    let total = this.u16(eocd + 10);
    let cdOffset = this.u32(eocd + 16);
    if (total === 0xffff || cdOffset === MAX32) {
      // ZIP64: locator right before the EOCD points at the ZIP64 end-of-central-directory record.
      const loc = eocd - 20;
      if (loc < 0 || this.u32(loc) !== SIG_EOCD64_LOC) throw new ZipFormatError('corrupt ZIP64 archive (no end-of-central-directory locator)');
      const rec = this.u64(loc + 8);
      if (rec >= loc || this.u32(rec) !== SIG_EOCD64) throw new ZipFormatError('corrupt ZIP64 archive (bad end-of-central-directory record)');
      total = this.u64(rec + 32);
      cdOffset = this.u64(rec + 48);
    }
    if (total > this.limits.maxEntries) throw new ZipLimitError(`too many entries in the archive (${total} > ${this.limits.maxEntries})`);
    if (cdOffset >= b.length) throw new ZipFormatError('corrupt ZIP central directory (offset outside the file)');
    const dec = new TextDecoder('utf-8');
    let declared = 0;
    let p = cdOffset;
    for (let i = 0; i < total; i++) {
      if (p + 46 > b.length || this.u32(p) !== SIG_CEN) throw new ZipFormatError('corrupt ZIP central directory');
      const method = this.u16(p + 10);
      let compressedSize = this.u32(p + 20);
      let size = this.u32(p + 24);
      const nameLen = this.u16(p + 28);
      const extraLen = this.u16(p + 30);
      const commentLen = this.u16(p + 32);
      let localOffset = this.u32(p + 42);
      this.need(p + 46, nameLen + extraLen + commentLen);
      const name = dec.decode(b.subarray(p + 46, p + 46 + nameLen));
      if (size === MAX32 || compressedSize === MAX32 || localOffset === MAX32) {
        // ZIP64 extended information extra field (0x0001): only the overflowing values, in this order.
        const z = this.zip64Extra(p + 46 + nameLen, extraLen);
        if (!z) throw new ZipFormatError(`corrupt ZIP64 entry ${name} (missing extended information)`);
        let q = 0;
        const next = (): number => {
          if (q + 8 > z.len) throw new ZipFormatError(`corrupt ZIP64 entry ${name} (short extended information)`);
          const v = this.u64(z.at + q);
          q += 8;
          return v;
        };
        if (size === MAX32) size = next();
        if (compressedSize === MAX32) compressedSize = next();
        if (localOffset === MAX32) localOffset = next();
      }
      if (localOffset + 30 > b.length || compressedSize > b.length) throw new ZipFormatError(`corrupt ZIP entry ${name} (sizes outside the file)`);
      if (size > this.limits.maxEntrySize) throw new ZipLimitError(`entry ${name} is too large when unpacked (${size} bytes)`);
      if (method === 8 && size > RATIO_FLOOR && size > compressedSize * this.limits.maxRatio) {
        throw new ZipLimitError(`entry ${name} expands ${Math.round(size / Math.max(1, compressedSize))}× (likely a zip bomb)`);
      }
      declared += size;
      if (declared > this.limits.maxTotalSize) throw new ZipLimitError(`archive is too large when unpacked (> ${this.limits.maxTotalSize} bytes)`);
      // A map keyed by entry name; prototype-like names are plain keys here.
      this.entries.set(name, { name, method, compressedSize, size, localOffset });
      p += 46 + nameLen + extraLen + commentLen;
    }
  }

  private zip64Extra(start: number, len: number): { at: number; len: number } | null {
    let o = start;
    const end = start + len;
    while (o + 4 <= end) {
      const id = this.u16(o);
      const n = this.u16(o + 2);
      if (o + 4 + n > end) return null;
      if (id === 0x0001) return { at: o + 4, len: n };
      o += 4 + n;
    }
    return null;
  }

  /** Entry names in archive order. */
  names(): string[] {
    return [...this.entries.keys()];
  }

  /** `true` when the archive has the entry. */
  has(name: string): boolean {
    return this.entries.has(name);
  }

  /** Inflated bytes of an entry, or `null` when absent. */
  read(name: string): Uint8Array | null {
    const e = this.entries.get(name);
    if (!e) return null;
    const lo = e.localOffset;
    if (this.u32(lo) !== SIG_LOC) throw new ZipFormatError(`corrupt local header for ${name}`);
    const start = lo + 30 + this.u16(lo + 26) + this.u16(lo + 28);
    if (start + e.compressedSize > this.bytes.length) throw new ZipFormatError(`corrupt ZIP entry ${name} (data outside the file)`);
    const data = this.bytes.subarray(start, start + e.compressedSize);
    let out: Uint8Array;
    if (e.method === 0) {
      if (e.compressedSize !== e.size) throw new ZipFormatError(`corrupt stored entry ${name} (size mismatch)`);
      out = data;
    } else if (e.method === 8) {
      if (this.inflated + e.size > this.limits.maxTotalSize) throw new ZipLimitError('archive is too large when unpacked');
      // Inflate into a buffer of exactly the declared size: a stream that would produce more cannot grow it.
      const buf = new Uint8Array(e.size);
      try {
        out = inflateSync(data, { out: buf });
      } catch (err) {
        throw new ZipFormatError(`cannot inflate ${name}: ${(err as Error).message}`);
      }
      if (out.length !== e.size) throw new ZipFormatError(`corrupt ZIP entry ${name} (inflated ${out.length} bytes, header says ${e.size})`);
    } else throw new ZipFormatError(`unsupported ZIP compression method ${e.method} for ${name}`);
    this.inflated += out.length;
    return out;
  }

  /** Entry decoded as UTF-8 text, or `null`. */
  text(name: string): string | null {
    const bytes = this.read(name);
    return bytes ? new TextDecoder('utf-8').decode(bytes) : null;
  }
}
