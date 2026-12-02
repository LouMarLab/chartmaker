/**
 * Deterministic content hash of an uploaded file's bytes (duplicate-upload detection, CM-09). Computed in the
 * browser; the bytes never leave it. SHA-256 through Web Crypto where it exists (secure contexts), else a 64-bit
 * FNV-1a over the bytes (two 32-bit lanes). The prefix names the algorithm so the two never compare equal by accident.
 */

/** 64-bit FNV-1a (as two 32-bit lanes with different offsets) of `bytes`, plus the length. */
export function fnv64(bytes: Uint8Array): string {
  let a = 0x811c9dc5;
  let b = 0x050c5d1f;
  for (let i = 0; i < bytes.length; i++) {
    const x = bytes[i]!;
    a = Math.imul(a ^ x, 0x01000193) >>> 0;
    b = Math.imul(b ^ x ^ (i & 0xff), 0x01000193) >>> 0;
  }
  return `fnv:${a.toString(16).padStart(8, '0')}${b.toString(16).padStart(8, '0')}:${bytes.length}`;
}

/** Hex SHA-256 of `bytes`, or `null` where Web Crypto is unavailable (plain-HTTP intranet hosts). */
async function sha256(bytes: ArrayBuffer): Promise<string | null> {
  const subtle = globalThis.crypto?.subtle as SubtleCrypto | undefined;
  if (!subtle) return null;
  try {
    const d = new Uint8Array(await subtle.digest('SHA-256', bytes));
    return `sha256:${Array.from(d, (x) => x.toString(16).padStart(2, '0')).join('')}`;
  } catch {
    return null;
  }
}

/** Content hash of a file's bytes (same bytes → same hash, whatever the file name). */
export async function fileHash(bytes: ArrayBuffer, opts: { webCrypto?: boolean } = {}): Promise<string> {
  const viaCrypto = opts.webCrypto === false ? null : await sha256(bytes);
  return viaCrypto ?? fnv64(new Uint8Array(bytes));
}
