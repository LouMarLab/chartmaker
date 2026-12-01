/**
 * The built-in templates: definition envelopes shipped as JSON under `./builtin/` (generated from `authoring.ts` by
 * `pnpm --filter @chartmaker/web templates:build`), listed in file-name order.
 */
import type { DefinitionEnvelope, TemplateBody } from '@chartmaker/contracts';

/** A built-in template definition (its id is `builtin:<name>`). */
export type BuiltinTemplate = DefinitionEnvelope<TemplateBody> & { id: string };

const modules = import.meta.glob<DefinitionEnvelope<TemplateBody>>('./builtin/*.json', { eager: true, import: 'default' });

/** Every built-in template, in gallery order. */
export const BUILTIN_TEMPLATES: readonly BuiltinTemplate[] = Object.keys(modules)
  .sort()
  .map((k) => modules[k]!)
  .filter((t): t is BuiltinTemplate => typeof t.id === 'string');

/** Looks up a built-in template by id. */
export function builtinTemplate(id: string): BuiltinTemplate | undefined {
  return BUILTIN_TEMPLATES.find((t) => t.id === id);
}
