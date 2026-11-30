/**
 * JSON Schema generation for the contracts package (shared by the `gen:schemas` CLI and the
 * "schemas are up to date" test).
 *
 * Discovery is glob-driven: every `*.ts` file under `src/` (tests excluded) is compiled into one
 * TypeScript program, and every exported type or interface whose TSDoc carries `@schemaFile <name>`
 * produces `schemas/<name>.schema.json`. When the chart/ and rebalance/ contract folders merge and
 * the placeholder refs are replaced by the real `ChartSpec` / `ScenarioInputs`, re-running the
 * generator picks them up without changes here (those folders may also tag their own root types).
 *
 * Output: JSON Schema **draft-07** (what ts-json-schema-generator emits; Ajv 8 and the backend's
 * JsonSchema.Net both support it), formatted with the repo's Prettier config.
 */
import { readdirSync, readFileSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';
import ts from 'typescript';
import { createGenerator } from 'ts-json-schema-generator';
import * as prettier from 'prettier';

/** A type tagged with `@schemaFile`. */
export interface SchemaTarget {
  /** Output base name (`chart` → `chart.schema.json`). */
  name: string;
  /** Exported type name. */
  typeName: string;
  /** Source file, relative to the package directory. */
  file: string;
}

/** One generated schema file. */
export interface GeneratedSchemaFile {
  /** File name inside `schemas/`. */
  fileName: string;
  /** Root type. */
  typeName: string;
  /** Formatted JSON text (ends with a newline). */
  text: string;
}

/** Package directory (`packages/contracts`). */
export const PACKAGE_DIR = resolve(import.meta.dirname, '..');

/** Output directory for schemas. */
export const SCHEMAS_DIR = join(PACKAGE_DIR, 'schemas');

/** Every non-test TypeScript source file under `src/`, sorted. */
export function listSourceFiles(srcDir: string = join(PACKAGE_DIR, 'src')): string[] {
  const out: string[] = [];
  const walk = (dir: string): void => {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const full = join(dir, entry.name);
      if (entry.isDirectory()) walk(full);
      else if (
        entry.name.endsWith('.ts') &&
        !entry.name.endsWith('.test.ts') &&
        !entry.name.endsWith('.d.ts')
      ) {
        out.push(full);
      }
    }
  };
  walk(srcDir);
  return out.sort();
}

function compilerOptions(): ts.CompilerOptions {
  const configPath = join(PACKAGE_DIR, 'tsconfig.json');
  const read = ts.readConfigFile(configPath, (p) => ts.sys.readFile(p));
  const parsed = ts.parseJsonConfigFileContent(read.config, ts.sys, PACKAGE_DIR);
  return { ...parsed.options, noEmit: true };
}

/** Finds every exported type alias / interface tagged `@schemaFile <name>`. */
export function discoverTargets(program: ts.Program, files: string[]): SchemaTarget[] {
  const targets: SchemaTarget[] = [];
  for (const file of files) {
    const sf = program.getSourceFile(file);
    if (!sf) continue;
    for (const stmt of sf.statements) {
      if (!ts.isTypeAliasDeclaration(stmt) && !ts.isInterfaceDeclaration(stmt)) continue;
      const exported = ts.getCombinedModifierFlags(stmt) & ts.ModifierFlags.Export;
      if (!exported) continue;
      for (const tag of ts.getJSDocTags(stmt)) {
        if (tag.tagName.text !== 'schemaFile') continue;
        const comment =
          typeof tag.comment === 'string' ? tag.comment : ts.getTextOfJSDocComment(tag.comment);
        const name = (comment ?? '').trim();
        if (!/^[A-Za-z][\w-]*$/.test(name)) {
          throw new Error(
            `${relative(PACKAGE_DIR, file)}: invalid @schemaFile name "${name}" on ${stmt.name.text}`,
          );
        }
        targets.push({ name, typeName: stmt.name.text, file: relative(PACKAGE_DIR, file) });
      }
    }
  }
  const seen = new Map<string, SchemaTarget>();
  for (const t of targets) {
    const prev = seen.get(t.name);
    if (prev)
      throw new Error(
        `@schemaFile ${t.name} declared twice: ${prev.typeName} (${prev.file}) and ${t.typeName} (${t.file})`,
      );
    seen.set(t.name, t);
  }
  return targets.sort((a, b) => a.name.localeCompare(b.name));
}

/** Generates every schema in memory (nothing is written). */
export async function generateSchemas(): Promise<GeneratedSchemaFile[]> {
  const files = listSourceFiles();
  const options = compilerOptions();
  // setParentNodes: JSDoc tag lookup (`ts.getJSDocTags`) needs parent pointers.
  const program = ts.createProgram(files, options, ts.createCompilerHost(options, true));
  const targets = discoverTargets(program, files);
  const generator = createGenerator({
    tsProgram: program,
    expose: 'export',
    topRef: true,
    jsDoc: 'extended',
    sortProps: true,
    skipTypeCheck: true,
    additionalProperties: false,
    encodeRefs: true,
    functions: 'fail',
  });
  const prettierConfig = JSON.parse(
    readFileSync(resolve(PACKAGE_DIR, '../../.prettierrc.json'), 'utf8'),
  ) as prettier.Options;
  const out: GeneratedSchemaFile[] = [];
  for (const t of targets) {
    const schema = generator.createSchema(t.typeName);
    const withMeta = {
      $schema: schema.$schema,
      $comment: `Generated from ${t.typeName} (${t.file}) by packages/contracts/scripts/gen-schemas.ts – do not edit.`,
      title: t.name,
      ...Object.fromEntries(Object.entries(schema).filter(([k]) => k !== '$schema')),
    };
    const text = await prettier.format(JSON.stringify(withMeta), {
      ...prettierConfig,
      parser: 'json',
    });
    out.push({ fileName: `${t.name}.schema.json`, typeName: t.typeName, text });
  }
  return out;
}
