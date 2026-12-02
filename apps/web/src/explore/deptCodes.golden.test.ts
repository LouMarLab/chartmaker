/**
 * Product owner, 2026-12-02 (supersedes A-65's default): team charts on P6 tables INCLUDE the department-level codes
 * (6100 … 6900). The default float-review query therefore sums every assignment's remaining hours; "Leave them out"
 * gives the team-only total. Golden on the real Queries export (aggregates only; skipped with a message when
 * `sample-data/` is absent) and the synthetic-fixture twin that always runs.
 */
import { describe, expect, it } from 'vitest';
import { existsSync, readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { QueryResult, UploadFile } from '@chartmaker/contracts';
import { composeEngine } from '../worker/composeEngine';
import { presetSpec } from '../integration/charts';
import { toQuerySpec } from './model';

const HERE = dirname(fileURLToPath(import.meta.url));
const FIX = resolve(HERE, '../../../../fixtures/data-engine');
const SAMPLE = process.env.CHARTMAKER_SAMPLE_DATA ?? resolve(HERE, '../../../../sample-data');
const QUERIES = 'Rebalancing Dataset Queries.xlsx';

function upload(dir: string, name: string): UploadFile {
  const b = readFileSync(resolve(dir, name));
  return { name, bytes: b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer, uploadedAt: '2026-12-02T12:00:00Z' };
}

const sum = (r: QueryResult, field: string): number => {
  const i = r.fields.findIndex((f) => f.name === field);
  const col = r.columns[i] as ArrayLike<number>;
  let s = 0;
  for (let k = 0; k < r.rowCount; k++) s += Number.isFinite(col[k]) ? col[k]! : 0;
  return s;
};

/** Totals of the float-review team chart on Query2: default (codes included) and with "Leave them out". */
async function totals(dir: string, file: string): Promise<{ included: number; excluded: number; all: number; deptTeams: string[] }> {
  const e = composeEngine();
  const loaded = await e.load([upload(dir, file)]);
  const q2 = loaded.datasets.find((d) => d.kind === 'p6-assignments')!;
  const fields = await e.fields(q2.id);
  const spec = { ...presetSpec('p6.float.histogram'), hideEmpty: false };
  const noLimit = (q: ReturnType<typeof toQuerySpec>) => {
    const out = { ...q };
    delete out.topN;
    delete out.downsample;
    return out;
  };
  const inc = await e.query(noLimit(toQuerySpec(spec, fields, [q2.id], [])));
  const exc = await e.query(noLimit(toQuerySpec({ ...spec, excludeDeptCodes: true }, fields, [q2.id], [])));
  const all = await e.query({ datasetIds: [q2.id], table: 'fact_assignment', filters: [], groupBy: [], measures: [{ as: 'remaining', agg: 'sum', field: 'remaining' }] });
  const ti = inc.fields.findIndex((f) => f.name === 'team');
  const teams = Array.from({ length: inc.rowCount }, (_, k) => String((inc.columns[ti] as ArrayLike<unknown>)[k]));
  return { included: sum(inc, 'remaining'), excluded: sum(exc, 'remaining'), all: sum(all, 'remaining'), deptTeams: teams.filter((t) => /^6\d00$/.test(t)) };
}

describe('department-level codes on team charts (synthetic twin)', () => {
  it('the default team chart includes them and equals the all-rows total; Leave them out removes them', async () => {
    const t = await totals(FIX, 'p6-queries.xlsx');
    expect(t.deptTeams.length).toBeGreaterThan(0);
    expect(t.included).toBeCloseTo(t.all, 6);
    expect(t.excluded).toBeLessThan(t.included);
  });
});

const available = existsSync(resolve(SAMPLE, QUERIES));
if (!available) process.stderr.write(`[department-code golden] SKIPPED: ${QUERIES} not found (set CHARTMAKER_SAMPLE_DATA); the synthetic twin still runs\n`);

describe.skipIf(!available)(`department-level codes on team charts (real Queries export, golden)${available ? '' : ' – SKIPPED: sample-data absent'}`, () => {
  it('Query2: 2,564,647 h with the 7 codes (the default), 2,497,064 h team-only', async () => {
    const t = await totals(SAMPLE, QUERIES);
    expect(t.deptTeams).toHaveLength(7);
    expect(t.included).toBeCloseTo(2564646.93, 1);
    expect(t.included).toBeCloseTo(t.all, 6);
    expect(Math.round(t.excluded)).toBe(2497064);
  });
});
