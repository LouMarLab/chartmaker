/**
 * Picture fills live in this browser tab only (product owner, 2026-12-02; assumption A-150).
 *
 * A picture chosen in the inspector is a `data:image/…` URL in the fill's `src`. On screen and in every export
 * (PNG, SVG, PDF, PowerPoint, Excel) the chart uses it as is. Anything that leaves the tab's memory – a saved
 * definition (backend or this browser's local store), a definition export file, a share link – goes through
 * {@link stripPictures}: the fill keeps its settings and gets a `ref` (a hash of the picture), but loses `src`. While
 * the tab stays open, {@link restorePictures} puts `src` back from this module's memory, so reopening a saved chart in
 * the same tab still shows its picture. After a reload or in another tab the memory is empty: the fill draws as
 * grey and the chart says the picture must be chosen again ({@link hasMissingPicture}).
 *
 * Nothing here touches localStorage, sessionStorage, IndexedDB or the network.
 */

/** ref → data URL, for the lifetime of this tab. */
const pictures = new Map<string, string>();

/** FNV-1a 32-bit hash of a string, as base 36. */
function fnv1a(s: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return (h >>> 0).toString(36);
}

/** The tab-local reference of a picture: `pic-<hash>-<length>` (stable for the same bytes). */
export function pictureRef(src: string): string {
  return `pic-${fnv1a(src)}-${src.length.toString(36)}`;
}

/** Keeps `src` in this tab's memory and returns its reference. */
export function rememberPicture(src: string): string {
  const ref = pictureRef(src);
  pictures.set(ref, src);
  return ref;
}

/** The picture of a reference, if this tab still has it. */
export function recallPicture(ref: string): string | undefined {
  return pictures.get(ref);
}

/** Forgets every picture (tests). */
export function forgetPictures(): void {
  pictures.clear();
}

function isPictureFill(v: unknown): v is { type: 'picture'; src?: unknown; ref?: unknown } {
  return !!v && typeof v === 'object' && !Array.isArray(v) && (v as { type?: unknown }).type === 'picture';
}

/** Applies `fn` to every picture fill in `value`; returns `value` itself when nothing changed. */
function mapPictures(value: unknown, fn: (fill: Record<string, unknown>) => Record<string, unknown>): unknown {
  if (Array.isArray(value)) {
    let changed = false;
    const out = value.map((x) => {
      const y = mapPictures(x, fn);
      if (y !== x) changed = true;
      return y;
    });
    return changed ? out : value;
  }
  if (!value || typeof value !== 'object') return value;
  const obj = value as Record<string, unknown>;
  const base = isPictureFill(obj) ? fn(obj) : obj;
  let changed = base !== obj;
  const out: Record<string, unknown> = { ...base };
  for (const [k, x] of Object.entries(base)) {
    const y = mapPictures(x, fn);
    if (y !== x) {
      out[k] = y;
      changed = true;
    }
  }
  return changed ? out : value;
}

/**
 * A copy of `value` without pictures: every picture fill keeps its settings and gets a `ref`, its `src` stays in
 * this tab's memory. Returns `value` itself when it has no picture with `src`.
 */
export function stripPictures<T>(value: T): T {
  return mapPictures(value, (fill) => {
    if (typeof fill.src !== 'string') return fill;
    const { src, ...rest } = fill;
    return { ...rest, ref: rememberPicture(src) };
  }) as T;
}

/** A copy of `value` with `src` put back on picture fills whose picture this tab still has. */
export function restorePictures<T>(value: T): T {
  return mapPictures(value, (fill) => {
    if (typeof fill.src === 'string' || typeof fill.ref !== 'string') return fill;
    const src = pictures.get(fill.ref);
    return src ? { ...fill, src } : fill;
  }) as T;
}

/** True when `value` has a picture fill whose picture is not in this tab (it draws grey). */
export function hasMissingPicture(value: unknown): boolean {
  let missing = false;
  mapPictures(value, (fill) => {
    if (typeof fill.src !== 'string') missing = true;
    return fill;
  });
  return missing;
}

/** A copy of `value` whose picture fills have no `src` and are not remembered (input from outside the tab). */
export function dropPictureData<T>(value: T): T {
  return mapPictures(value, (fill) => {
    if (!('src' in fill)) return fill;
    const { src: _src, ...rest } = fill;
    return rest;
  }) as T;
}
