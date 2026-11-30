/**
 * Minimal ZIP container reader: indexes the central directory once and inflates single entries on
 * demand with fflate (so detection reads only the parts it needs). ZIP64 archives fall back to
 * fflate's `unzipSync`.
 *
 * @packageDocumentation
 */
import { inflateSync, unzipSync } from 'fflate';

interface Entry {
  name: string;
  method: number;
  compressedSize: number;
  size: number;
  localOffset: number;
}

const SIG_EOCD = 0x06054b50;
const SIG_CEN = 0x02014b50;
const SIG_LOC = 0x04034b50;

/** Thrown when the bytes are not a readable ZIP (and therefore not an XLSX). */
export class ZipFormatError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'ZipFormatError';
  }
}

/** Lazily inflating ZIP archive. */
export class ZipArchive {
  private readonly bytes: Uint8Array;
  private readonly view: DataView;
  private readonly entries = new Map<string, Entry>();
  private fallback: Record<string, Uint8Array> | null = null;

  constructor(bytes: Uint8Array) {
    this.bytes = bytes;
    this.view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    this.index();
  }

  private u16(o: number): number {
    return this.view.getUint16(o, true);
  }

  private u32(o: number): number {
    return this.view.getUint32(o, true);
  }

  private index(): void {
    const b = this.bytes;
    if (b.length < 22) throw new ZipFormatError('file too small to be a ZIP/XLSX');
    let eocd = -1;
    const stop = Math.max(0, b.length - 22 - 65535);
    for (let i = b.length - 22; i >= stop; i--) {
      if (this.u32(i) === SIG_EOCD) {
        eocd = i;
        break;
      }
    }
    if (eocd < 0)
      throw new ZipFormatError('no ZIP end-of-central-directory record (not an XLSX file)');
    const total = this.u16(eocd + 10);
    const cdOffset = this.u32(eocd + 16);
    if (total === 0xffff || cdOffset === 0xffffffff) {
      this.useFallback();
      return;
    }
    const dec = new TextDecoder('utf-8');
    let p = cdOffset;
    for (let i = 0; i < total; i++) {
      if (p + 46 > b.length || this.u32(p) !== SIG_CEN) {
        throw new ZipFormatError('corrupt ZIP central directory');
      }
      const method = this.u16(p + 10);
      const compressedSize = this.u32(p + 20);
      const size = this.u32(p + 24);
      const nameLen = this.u16(p + 28);
      const extraLen = this.u16(p + 30);
      const commentLen = this.u16(p + 32);
      const localOffset = this.u32(p + 42);
      const name = dec.decode(b.subarray(p + 46, p + 46 + nameLen));
      if (compressedSize === 0xffffffff || size === 0xffffffff || localOffset === 0xffffffff) {
        this.useFallback();
        return;
      }
      this.entries.set(name, { name, method, compressedSize, size, localOffset });
      p += 46 + nameLen + extraLen + commentLen;
    }
  }

  private useFallback(): void {
    try {
      this.fallback = unzipSync(this.bytes);
    } catch (e) {
      throw new ZipFormatError(`cannot unzip: ${(e as Error).message}`);
    }
  }

  /** Entry names in archive order. */
  names(): string[] {
    return this.fallback ? Object.keys(this.fallback) : [...this.entries.keys()];
  }

  /** `true` when the archive has the entry. */
  has(name: string): boolean {
    return this.fallback ? name in this.fallback : this.entries.has(name);
  }

  /** Inflated bytes of an entry, or `null` when absent. */
  read(name: string): Uint8Array | null {
    if (this.fallback) return this.fallback[name] ?? null;
    const e = this.entries.get(name);
    if (!e) return null;
    const lo = e.localOffset;
    if (this.u32(lo) !== SIG_LOC) throw new ZipFormatError(`corrupt local header for ${name}`);
    const start = lo + 30 + this.u16(lo + 26) + this.u16(lo + 28);
    const data = this.bytes.subarray(start, start + e.compressedSize);
    if (e.method === 0) return data;
    if (e.method === 8) return inflateSync(data, { out: new Uint8Array(e.size) });
    throw new ZipFormatError(`unsupported ZIP compression method ${e.method} for ${name}`);
  }

  /** Entry decoded as UTF-8 text, or `null`. */
  text(name: string): string | null {
    const bytes = this.read(name);
    return bytes ? new TextDecoder('utf-8').decode(bytes) : null;
  }
}
