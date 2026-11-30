/**
 * FNV-1a 32-bit hashing for deterministic dataset ids and content fingerprints.
 *
 * @packageDocumentation
 */

/** Incremental FNV-1a (32-bit) over strings. */
export class Fnv1a {
  private h = 0x811c9dc5;

  /** Feeds a string (UTF-16 code units). */
  add(s: string): this {
    let h = this.h;
    for (let i = 0; i < s.length; i++) {
      h ^= s.charCodeAt(i);
      h = Math.imul(h, 0x01000193);
    }
    this.h = h;
    return this;
  }

  /** 8-hex-digit digest. */
  hex(): string {
    return (this.h >>> 0).toString(16).padStart(8, '0');
  }
}

/** One-shot FNV-1a of a string. */
export function fnv1a(s: string): string {
  return new Fnv1a().add(s).hex();
}
