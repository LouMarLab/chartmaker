/**
 * QA CM-02 / CM-21: the capacity sensitivity rows and the remaining-hours scope, end to end (upload → check run →
 * H-08 duplicate pairs → model in the worker engine). Golden values on the real workbook (skipped with a message
 * when `sample-data/` is absent; aggregates only, no company rows) and the synthetic-fixture twin that always runs.
 *
 * The golden "excluding duplicate hulls" figures were cross-checked with the research Python reference
 * (tools/research/C/rebalance_ref.py with T.120 and T.121 left out of the counted list) and with check H-08's
 * documented effect (Best 13-week 80,379.84 → 59,861.74 hrs/week, docs/CHECKS.md).
 */
import { describe, expect, it } from 'vitest';
import { existsSync, readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { defaultScenarioInputs, type ScenarioInputs, type UploadFile } from '@chartmaker/contracts';
import { composeEngine } from './composeEngine';
import { capacityWarnings, duplicateHullPairs } from '../rebalancing/capacityFindings';
import { highCount, scopeText } from '../rebalancing/status';

const HERE = dirname(fileURLToPath(import.meta.url));
const FIX = resolve(HERE, '../../../../fixtures/data-engine');
const SAMPLE = process.env.CHARTMAKER_SAMPLE_DATA ?? resolve(HERE, '../../../../sample-data');
const WORKBOOK = 'Manhour_Rebalancing_S040-S042_QUARTERLY_milestones.xlsx';

function upload(dir: string, name: string): UploadFile {
  const b = readFileSync(resolve(dir, name));
  return { name, bytes: b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer, uploadedAt: '2026-12-02T12:00:00Z' };
}

/** Loads one file, runs the checks and the model (with the H-08 pairs) on it. */
async function run(dir: string, file: string, edit?: (i: ScenarioInputs) => void) {
  const e = composeEngine();
  const loaded = await e.load([upload(dir, file)]);
  const ds = loaded.datasets.find((d) => d.kind === 'rebalancing-workbook') ?? loaded.datasets.find((d) => d.kind === 'p6-assignments')!;
  const checks = await e.runChecks();
  const ids = loaded.datasets.map((d) => d.id);
  const pairs = duplicateHullPairs(checks, ids);
  const inputs = (await e.workbookScenarioInputs(ds.id)) ?? defaultScenarioInputs();
  edit?.(inputs);
  const r = await e.runScenarioWith(inputs, { datasetId: ds.id }, false, pairs);
  const without = (hulls: string[]) => e.runScenarioWith({ ...inputs, lists: { ...inputs.lists, countedHulls: inputs.lists.countedHulls.filter((h) => !hulls.includes(h)) } }, { datasetId: ds.id }, false);
  return { r, pairs, warnings: capacityWarnings(checks, ids), without, inputs };
}

describe('capacity sensitivity and scope (synthetic fixture, twin of the golden test)', () => {
  it('adds an "Excluding duplicate hulls" row that equals the model run without the duplicate', async () => {
    // The fixture's measured capacity is small, so no reservation keeps the capacity above zero.
    const { r, pairs, warnings, without } = await run(FIX, 'p6-queries.xlsx', (i) => {
      i.capacity.reservedForOtherHulls = 0;
    });
    expect(pairs).toContainEqual({ duplicate: 'T.121', original: 'ST02' });
    // Only T.121 ~ ST02 has both hulls counted (High); the other pairs have an uncounted copy (Review).
    expect(highCount(warnings.filter((g) => g.checkId === 'H-08'))).toBe(1);
    const excl = r.scenarios.find((s) => s.key === 'excludingDuplicates')!;
    expect(excl.excludedHulls).toEqual(['T.121']);
    expect(excl.label).toBe('Excluding duplicate hulls (T.121)');
    const direct = await without(['T.121']);
    expect(excl.capacity).toBeCloseTo(direct.capacity.inUse, 9);
    expect(excl.peakBacklog).toBeCloseTo(direct.summary.peakBacklog ?? NaN, 6);
    expect(excl.rebalancedFinish).toBe(direct.summary.rebalancedFinish);
    expect(excl.people).toBeCloseTo(direct.capacity.inUsePeople, 9);
    const inUse = r.scenarios.find((s) => s.key === 'inUse')!;
    expect(inUse.capacity).toBeCloseTo(r.capacity.inUse, 9);
    expect(excl.capacity).toBeLessThanOrEqual(inUse.capacity);
    // Recent 26-week vs best 13-week rows carry people and the overall finish as well.
    for (const s of r.scenarios) expect(s.people).toBeCloseTo(s.capacity / r.capacity.inUse * r.capacity.inUsePeople, 6);
  });

  it('explains the scope of "Remaining in P6" from the data', async () => {
    const { r } = await run(FIX, 'p6-queries.xlsx');
    const s = r.summary.scope;
    expect(s.remainingAllRows).toBeCloseTo(r.summary.remainingP6 + s.remainingOtherTeams + s.remainingUnmodelledProjects, 6);
    expect(s.otherTeamPrefixes).toEqual(['7']);
    expect(scopeText(r)).toMatch(/^600-series teams only · excludes [\d,]+ h in 7xx teams$/);
  });
});

const available = existsSync(resolve(SAMPLE, WORKBOOK));
if (!available) process.stderr.write(`[rebalance sensitivity golden] SKIPPED: ${WORKBOOK} not found (set CHARTMAKER_SAMPLE_DATA); the synthetic twin still runs\n`);

describe.skipIf(!available)(`capacity sensitivity and scope (real workbook, golden)${available ? '' : ' – SKIPPED: sample-data absent'}`, () => {
  it('reproduces the QA figures: capacity without T.120 / T.121, recent vs best, and the 600-series scope', async () => {
    const { r, pairs, warnings } = await run(SAMPLE, WORKBOOK);
    expect(pairs).toContainEqual({ duplicate: 'T.120', original: 'S.040' });
    expect(pairs).toContainEqual({ duplicate: 'T.121', original: 'ST02' });
    // H-08 High: T.120 ~ S.040 and T.121 ~ ST02 (both counted) – the "2 data warnings" of the banner.
    expect(highCount(warnings)).toBe(2);

    const byKey = Object.fromEntries(r.scenarios.map((s) => [s.key, s]));
    expect(byKey.inUse!.capacity).toBeCloseTo(76379.84, 2);
    expect(byKey.inUse!.people).toBeCloseTo(1909.5, 1);
    expect(byKey.inUse!.rebalancedFinish).toBe('Q1 2028');
    expect(byKey.inUse!.peakBacklog).toBeCloseTo(208199.52, 2);

    const excl = byKey.excludingDuplicates!;
    expect(excl.excludedHulls).toEqual(['T.120', 'T.121']);
    expect(excl.capacity).toBeCloseTo(55861.74, 2); // Best 13-week 59,861.74 − 4,000 reserved
    expect(excl.people).toBeCloseTo(1396.54, 2);
    expect(excl.finish).toEqual(['Q1 2027', 'Q3 2027', 'Q1 2028']);
    expect(excl.rebalancedFinish).toBe('Q1 2028');
    expect(excl.longestLag).toBe(1);
    expect(excl.peakBacklog).toBeCloseTo(552216.73, 2);
    expect(excl.notScheduled).toBeCloseTo(0, 6);

    expect(byKey.recent26!.capacity).toBeCloseTo(32461.58, 2);
    expect(byKey.recent26!.people).toBeCloseTo(811.54, 2);
    expect(byKey.recent26!.rebalancedFinish).toBe('Q2 2028');
    expect(byKey.recent26!.peakBacklog).toBeCloseTo(1133961.0, 2);
    expect(byKey.best13!.capacity).toBeCloseTo(76379.84, 2);

    const s = r.summary.scope;
    expect(Math.round(r.summary.remainingP6)).toBe(2163851);
    expect(Math.round(s.remainingAllRows)).toBe(2478919);
    expect(s.remainingOtherTeams).toBeCloseTo(315067.5, 2);
    expect(s.otherTeamPrefixes).toEqual(['7']);
    expect(s.remainingUnmodelledProjects).toBe(0);
    expect(scopeText(r)).toBe('600-series teams only · excludes 315,068 h in 7xx teams');
  }, 120_000);
});
