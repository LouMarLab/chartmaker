/**
 * The live Review: golden values on the real workbook (research A §3.5–3.9; skipped with a message when
 * `sample-data/` is absent) and the synthetic-fixture twin that always runs.
 */
import { describe, expect, it } from 'vitest';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { UploadFile } from '@chartmaker/contracts';
import { composeEngine } from './composeEngine';

const HERE = dirname(fileURLToPath(import.meta.url));
const FIX = resolve(HERE, '../../../../fixtures/data-engine');
const SAMPLE = process.env.CHARTMAKER_SAMPLE_DATA ?? resolve(HERE, '../../../../sample-data');

function upload(dir: string, name: string): UploadFile {
  const b = readFileSync(resolve(dir, name));
  return { name, bytes: b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer, uploadedAt: '2026-11-30T12:00:00Z' };
}

describe('live Review (synthetic fixture)', () => {
  it('rebuilds every Review table from the checks model and follows the filter scope', async () => {
    const e = composeEngine();
    await e.load([upload(FIX, 'pva-mini.xlsx')]);
    const r = await e.review();
    expect(r).not.toBeNull();
    const total = r!.workstreams.reduce((a, w) => a + w.planned, 0);
    expect(r!.headline.planned).toBeCloseTo(total, 6);
    expect(r!.sheets.reduce((a, s) => a + s.planned, 0)).toBeCloseTo(total, 6);
    expect(r!.hulls.reduce((a, s) => a + s.planned, 0)).toBeCloseTo(total, 6);
    expect(r!.weekly.reduce((a, s) => a + s.planned, 0)).toBeCloseTo(total, 6);
    expect(Object.values(r!.ratingCounts).reduce((a, b) => a + b, 0)).toBe(r!.workstreams.length);
    expect(r!.register.length).toBe(r!.workstreams.reduce((a, w) => a + w.negativePairs, 0));
    const sheet = r!.sheets[0]!.sheet;
    const scoped = await e.review(undefined, [{ id: 's', kind: 'values', field: 'teamSheet', mode: 'include', values: [sheet] }]);
    expect(scoped!.sheets.map((s) => s.sheet)).toEqual([sheet]);
    expect(scoped!.headline.planned).toBeCloseTo(r!.sheets[0]!.planned, 6);
  });

  it('returns null without a PvA workbook', async () => {
    const e = composeEngine();
    await e.load([upload(FIX, 'p6-queries.xlsx')]);
    expect(await e.review()).toBeNull();
  });
});

const pvaFile = existsSync(SAMPLE) ? readdirSync(SAMPLE).find((f) => /planned.*actual.*\.xlsx$/i.test(f)) : undefined;

describe.skipIf(!pvaFile)('live Review (real workbook, golden research A §3)', () => {
  it('reproduces the headline, sheet 610, workstream 612 and the audit', async () => {
    const e = composeEngine();
    await e.load([upload(SAMPLE, pvaFile!)]);
    const r = (await e.review())!;
    expect(Math.round(r.headline.planned)).toBe(2_062_590);
    expect(Math.round(r.headline.worked)).toBe(1_682_592);
    expect(r.headline.ratio).toBeCloseTo(1.2258, 4);
    expect(r.headline.recentRatio).toBeCloseTo(0.8767, 4);
    expect(r.headline.spikeShare).toBeCloseTo(0.3266, 4);
    expect(r.headline.exSpikeRatio).toBeCloseTo(0.8584, 4);
    expect(r.workstreams).toHaveLength(62);
    expect(r.register).toHaveLength(54);
    expect(r.audit).toEqual({ pairSlots: 16_120, nonblankSlots: 11_065, oneSidedBlanks: 0, internalGaps: 0, nonNumeric: 0 });
    expect(r.ratingCounts).toEqual({ Review: 35, 'High review': 12, Good: 2, 'No evidence': 6, Insufficient: 5, 'Not comparable': 2 });
    const s610 = r.sheets.find((s) => s.sheet === '610')!;
    expect(Math.round(s610.planned)).toBe(311_474);
    expect(Math.round(s610.worked)).toBe(230_771);
    expect(s610.recentRatio).toBeCloseTo(0.671, 4);
    expect(s610.spikeShare).toBeCloseTo(0.4519, 4);
    expect(s610.negativePairs).toBe(9);
    expect(s610.activeTeams).toBe(8);
    const w612 = r.workstreams.find((w) => w.team === '612')!;
    expect([Math.round(w612.planned), Math.round(w612.worked), w612.rating]).toEqual([47_187, 38_470, 'Review']);
    expect(w612.zeroPlannedShare).toBeCloseTo(0.042, 3);
    expect(w612.spikeShare).toBeCloseTo(0.2664, 4);
  }, 60_000);
});
