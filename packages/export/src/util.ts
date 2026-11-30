/**
 * Small, dependency-free helpers shared by every exporter: number formatting, XML escaping, colour parsing and
 * base64. Everything here runs in Node, workers and browsers.
 *
 * @packageDocumentation
 */

/** Rounds to 2 decimals and prints `-0` as `0` (deterministic SVG numbers). */
export function num(n: number): string {
  const r = Math.round(n * 100) / 100;
  return Object.is(r, -0) ? '0' : String(r);
}

/** Escapes text for XML content and attribute values. */
export function xmlEscape(s: string): string {
  return s
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;')
    // Characters not allowed in XML 1.0 (C0 controls except tab, LF, CR).
    // eslint-disable-next-line no-control-regex -- stripping control characters is the point
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, '');
}

/** An sRGB colour with alpha (0–1). */
export interface Rgba {
  r: number;
  g: number;
  b: number;
  a: number;
}

const NAMED: Record<string, string> = {
  black: '#000000',
  white: '#ffffff',
  red: '#ff0000',
  green: '#008000',
  blue: '#0000ff',
  gray: '#808080',
  grey: '#808080',
  silver: '#c0c0c0',
  orange: '#ffa500',
  yellow: '#ffff00',
  purple: '#800080',
};

/**
 * Parses a CSS colour (`#rgb`, `#rgba`, `#rrggbb`, `#rrggbbaa`, `rgb()`, `rgba()`, a few names, `transparent`).
 * Returns `null` for `none` and for anything it cannot read.
 */
export function parseColor(input: string): Rgba | null {
  const s = input.trim().toLowerCase();
  if (s === 'none' || s === '') return null;
  if (s === 'transparent') return { r: 0, g: 0, b: 0, a: 0 };
  const named = NAMED[s];
  if (named) return parseColor(named);
  let m = /^#([0-9a-f]{3,4})$/.exec(s);
  if (m) {
    const h = m[1] as string;
    const c = (i: number): number => parseInt((h[i] as string) + (h[i] as string), 16);
    return { r: c(0), g: c(1), b: c(2), a: h.length === 4 ? c(3) / 255 : 1 };
  }
  m = /^#([0-9a-f]{6})([0-9a-f]{2})?$/.exec(s);
  if (m) {
    const h = m[1] as string;
    return {
      r: parseInt(h.slice(0, 2), 16),
      g: parseInt(h.slice(2, 4), 16),
      b: parseInt(h.slice(4, 6), 16),
      a: m[2] ? parseInt(m[2], 16) / 255 : 1,
    };
  }
  m = /^rgba?\(([^)]*)\)$/.exec(s);
  if (m) {
    const parts = (m[1] as string).split(/[\s,/]+/).filter(Boolean);
    const ch = (p: string | undefined): number => {
      if (p === undefined) return 0;
      return p.endsWith('%') ? (parseFloat(p) / 100) * 255 : parseFloat(p);
    };
    const alpha = parts[3] === undefined ? 1 : parts[3].endsWith('%') ? parseFloat(parts[3]) / 100 : parseFloat(parts[3]);
    const out = { r: ch(parts[0]), g: ch(parts[1]), b: ch(parts[2]), a: alpha };
    if ([out.r, out.g, out.b, out.a].some((v) => Number.isNaN(v))) return null;
    return out;
  }
  return null;
}

/** `#rrggbb` (alpha dropped). */
export function toHex(c: Rgba): string {
  const h = (v: number): string => Math.round(Math.min(255, Math.max(0, v))).toString(16).padStart(2, '0');
  return `#${h(c.r)}${h(c.g)}${h(c.b)}`;
}

/** Composites `c` (with alpha `c.a × alpha`) over the opaque `backdrop`. */
export function blend(c: Rgba, backdrop: Rgba, alpha = 1): Rgba {
  const a = Math.min(1, Math.max(0, c.a * alpha));
  return {
    r: c.r * a + backdrop.r * (1 - a),
    g: c.g * a + backdrop.g * (1 - a),
    b: c.b * a + backdrop.b * (1 - a),
    a: 1,
  };
}

/** Base64 of bytes without Node's Buffer (works in browsers and workers too). */
export function toBase64(bytes: Uint8Array): string {
  let s = '';
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    s += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return btoa(s);
}

/** Bytes of a base64 string. */
export function fromBase64(b64: string): Uint8Array {
  const s = atob(b64);
  const out = new Uint8Array(s.length);
  for (let i = 0; i < s.length; i++) out[i] = s.charCodeAt(i);
  return out;
}

/** Reads a Blob / ArrayBuffer / typed array as `Uint8Array`. */
export async function toBytes(data: Blob | ArrayBuffer | Uint8Array): Promise<Uint8Array> {
  if (data instanceof Uint8Array) return data;
  if (data instanceof ArrayBuffer) return new Uint8Array(data);
  return new Uint8Array(await data.arrayBuffer());
}

/** A rectangle (x, y = top-left). */
export interface Box {
  x: number;
  y: number;
  width: number;
  height: number;
}

/** Largest box with the aspect ratio `w:h` that fits `box`, centred in it. */
export function fitBox(w: number, h: number, box: Box): Box {
  if (w <= 0 || h <= 0) return { ...box };
  const k = Math.min(box.width / w, box.height / h);
  const width = w * k;
  const height = h * k;
  return { x: box.x + (box.width - width) / 2, y: box.y + (box.height - height) / 2, width, height };
}
