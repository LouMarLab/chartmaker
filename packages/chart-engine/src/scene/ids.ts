/**
 * Deterministic, collision-free mark ids. Every character outside `[A-Za-z0-9]` is escaped as `_<hex>`, parts
 * are joined with `-`, and ids are prefixed with `c-<specId>` so several charts can share one document.
 *
 * @packageDocumentation
 */

/** Escapes one id part. */
export function escapeIdPart(part: string | number): string {
  return String(part).replace(/[^A-Za-z0-9]/g, (ch) => `_${ch.codePointAt(0)?.toString(16) ?? '0'}`);
}

/** Builds ids scoped to one chart. */
export class IdFactory {
  private readonly prefix: string;

  constructor(specId: string) {
    this.prefix = `c-${escapeIdPart(specId)}`;
  }

  /** Id from parts, e.g. `id('series', 'planned', 'point', 3)`. */
  id(...parts: (string | number)[]): string {
    return [this.prefix, ...parts.map(escapeIdPart)].join('-');
  }
}
