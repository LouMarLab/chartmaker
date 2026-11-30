/**
 * CLI: regenerate `packages/contracts/schemas/*.schema.json` from the TypeScript contracts.
 *
 *   pnpm --filter @chartmaker/contracts gen:schemas
 *
 * Writes one file per `@schemaFile` tag and deletes stale `*.schema.json` files (samples are kept).
 */
import { mkdirSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { generateSchemas, SCHEMAS_DIR } from './schema-gen';

const files = await generateSchemas();
mkdirSync(SCHEMAS_DIR, { recursive: true });
const wanted = new Set(files.map((f) => f.fileName));
for (const existing of readdirSync(SCHEMAS_DIR)) {
  if (existing.endsWith('.schema.json') && !wanted.has(existing)) {
    rmSync(join(SCHEMAS_DIR, existing));
    console.log(`removed stale ${existing}`);
  }
}
for (const f of files) {
  writeFileSync(join(SCHEMAS_DIR, f.fileName), f.text);
  console.log(`wrote schemas/${f.fileName} (${f.typeName})`);
}
