/**
 * Picture fills are kept in the browser tab only (product owner, 2026-12-02; assumption A-150): a saved definition
 * may carry a picture fill's settings and its tab-local `ref`, but never the picture itself. This scan finds picture
 * fills that still carry `src`, and any embedded image data URL, so the definition validators can refuse them (the
 * app strips pictures before saving; the backend applies the same rule).
 *
 * @packageDocumentation
 */

/** One embedded picture found in a definition body (location only, never the data). */
export interface EmbeddedPictureFinding {
  /** JSONPath-like location (`$.spec.series[0].style.fill.src`). */
  path: string;
  /** Explanation. */
  message: string;
}

const DATA_IMAGE = /^data:image\//i;
const MAX_FINDINGS = 20;

/** Finds embedded pictures in a definition body: picture fills with `src`, or any `data:image/…` string. */
export function findEmbeddedPictures(body: unknown): EmbeddedPictureFinding[] {
  const out: EmbeddedPictureFinding[] = [];
  const walk = (v: unknown, path: string, depth: number): void => {
    if (out.length >= MAX_FINDINGS || depth > 64) return;
    if (typeof v === 'string') {
      if (DATA_IMAGE.test(v)) out.push({ path, message: 'An embedded picture is not stored: pictures stay in the browser tab that chose them.' });
      return;
    }
    if (Array.isArray(v)) {
      v.forEach((x, i) => walk(x, `${path}[${i}]`, depth + 1));
      return;
    }
    if (v && typeof v === 'object') {
      const o = v as Record<string, unknown>;
      if (o.type === 'picture' && 'src' in o && !(typeof o.src === 'string' && DATA_IMAGE.test(o.src))) {
        out.push({ path: `${path}.src`, message: 'A picture fill is stored without its picture (src); pictures stay in the browser tab.' });
      }
      for (const [k, x] of Object.entries(o)) walk(x, `${path}.${k}`, depth + 1);
    }
  };
  walk(body, '$', 0);
  return out;
}
