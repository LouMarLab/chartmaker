import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { generateSchemas, SCHEMAS_DIR } from '../scripts/schema-gen';
import { DEFINITION_TYPES, validateDefinition, type DefinitionEnvelope } from '../src';

const SAMPLES_DIR = join(SCHEMAS_DIR, 'samples');

function readJson(path: string): unknown {
  return JSON.parse(readFileSync(path, 'utf8')) as unknown;
}

function sample(name: string): DefinitionEnvelope<Record<string, unknown>> {
  return readJson(join(SAMPLES_DIR, name)) as DefinitionEnvelope<Record<string, unknown>>;
}

describe('generated JSON Schemas', () => {
  it('are up to date with the TypeScript contracts (run `pnpm --filter @chartmaker/contracts gen:schemas`)', async () => {
    const generated = await generateSchemas();
    const onDisk = readdirSync(SCHEMAS_DIR)
      .filter((f) => f.endsWith('.schema.json'))
      .sort();
    expect(generated.map((g) => g.fileName).sort()).toEqual(onDisk);
    for (const g of generated) {
      expect(readFileSync(join(SCHEMAS_DIR, g.fileName), 'utf8'), g.fileName).toBe(g.text);
    }
  }, 60_000);

  it('exist for every definition type plus the envelope, as draft-07', () => {
    for (const name of [...DEFINITION_TYPES, 'definition-envelope']) {
      const schema = readJson(join(SCHEMAS_DIR, `${name}.schema.json`)) as {
        $schema: string;
        title: string;
      };
      expect(schema.$schema).toBe('http://json-schema.org/draft-07/schema#');
      expect(schema.title).toBe(name);
    }
  });
});

describe('sample definitions', () => {
  it('cover every definition type', () => {
    const types = readdirSync(SAMPLES_DIR)
      .filter((f) => f.endsWith('.sample.json') && f !== 'export-envelope.sample.json')
      .map((f) => sample(f).type)
      .sort();
    expect(types).toEqual([...DEFINITION_TYPES].sort());
  });

  for (const file of readdirSync(SAMPLES_DIR).filter((f) => f.endsWith('.sample.json'))) {
    it(`${file} validates (envelope + body + size + row-data guard)`, () => {
      const result = validateDefinition(sample(file));
      expect(result.issues).toEqual([]);
      expect(result.ok).toBe(true);
    });
  }

  it('accepts the backend export-file envelope with only type, name and body required', () => {
    const exported = sample('export-envelope.sample.json');
    expect(exported.format).toBe('chartmaker.definition');
    expect(validateDefinition(exported).ok).toBe(true);
    const minimal = { type: 'filterSet', name: 'x', body: { clauses: [] } };
    expect(validateDefinition(minimal).issues).toEqual([]);
  });

  it('accepts every envelope of an export bundle', () => {
    const bundle = {
      format: 'chartmaker.definitions',
      definitions: [sample('export-envelope.sample.json'), sample('chart.sample.json')],
    };
    for (const env of bundle.definitions) expect(validateDefinition(env).ok).toBe(true);
  });
});

describe('validateDefinition rejects', () => {
  const base = sample('filterSet.sample.json');

  it('a missing name, unknown type and wrong format marker', () => {
    const { name: _name, ...noName } = base;
    expect(validateDefinition(noName).issues.some((i) => i.kind === 'envelope')).toBe(true);
    expect(validateDefinition({ ...base, type: 'spreadsheet' }).ok).toBe(false);
    expect(validateDefinition({ ...base, format: 'something-else' }).ok).toBe(false);
    expect(validateDefinition(null).ok).toBe(false);
  });

  it('unknown envelope properties and bad timestamps', () => {
    expect(validateDefinition({ ...base, rows: [] }).ok).toBe(false);
    expect(validateDefinition({ ...base, createdAt: '30/11/2026' }).ok).toBe(false);
  });

  it('a body that does not match its type schema', () => {
    const bad = {
      ...base,
      body: { clauses: [{ id: 'x', kind: 'values', field: 'team', mode: 'maybe', values: [] }] },
    };
    const result = validateDefinition(bad);
    expect(result.ok).toBe(false);
    expect(result.issues.every((i) => i.kind === 'schema')).toBe(true);
    expect(result.issues[0]?.path.startsWith('/body')).toBe(true);
    const extra = { ...base, body: { clauses: [], dataRows: [] } };
    expect(validateDefinition(extra).issues.some((i) => i.message.includes('dataRows'))).toBe(true);
  });

  it('a body over the size limit', () => {
    const big = { ...base, body: { clauses: [], appliesTo: ['pva-workbook'] } };
    const result = validateDefinition(big, { sizeLimits: { filterSet: 10 } });
    expect(result.issues.map((i) => i.kind)).toEqual(['size']);
  });

  it('a body that smuggles data rows', () => {
    const values = Array.from({ length: 6000 }, (_, i) => i);
    const smuggled = {
      ...base,
      body: { clauses: [{ id: 'v', kind: 'values', field: 'planned', mode: 'include', values }] },
    };
    const result = validateDefinition(smuggled);
    expect(result.ok).toBe(false);
    expect(result.rowData.map((f) => f.rule)).toEqual(['numericArray']);
  });

  it('a chart spec without specVersion', () => {
    const chart = sample('chart.sample.json');
    const body = { ...chart.body, spec: { mark: 'line' } };
    expect(validateDefinition({ ...chart, body }).ok).toBe(false);
  });
});
