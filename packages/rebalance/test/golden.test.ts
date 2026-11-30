/**
 * Golden test against the real Rebalancing workbook (company data in sample-data/, never committed).
 * Skips with a message when the workbook is absent; its synthetic twin is test/synthetic.test.ts.
 *
 * Run: CHARTMAKER_SAMPLE_DATA=/path/to/sample-data pnpm vitest run --project rebalance
 */
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { beforeAll, describe, expect, it } from 'vitest';
import type { ScenarioInputs, RebalanceData } from '@chartmaker/contracts';
import { runScenario } from '../src';
import {
  Comparer,
  compareDerived,
  compareGolden,
  derivedInputs,
  type Golden,
} from './golden-assert';
import { WORKBOOK, loadWorkbook, sampleDataDir } from './workbook-loader';

const here = dirname(fileURLToPath(import.meta.url));
const golden: Golden = JSON.parse(
  readFileSync(resolve(here, '../../../docs/research/golden/rebalance.json'), 'utf8'),
);
const dir = sampleDataDir();
const path = dir ? join(dir, WORKBOOK) : null;
const available = path !== null && existsSync(path);
const SKIP_MESSAGE =
  `SKIPPED: ${WORKBOOK} not found (set CHARTMAKER_SAMPLE_DATA to the sample-data folder); ` +
  'the synthetic fixture test (test/synthetic.test.ts) still runs';
if (!available) process.stderr.write(`[rebalance golden] ${SKIP_MESSAGE}\n`);

describe.skipIf(!available)(
  `rebalancing golden (real workbook)${available ? '' : ` – ${SKIP_MESSAGE}`}`,
  () => {
    let data: RebalanceData;
    let inputs: ScenarioInputs;

    beforeAll(async () => {
      const wb = await loadWorkbook(path!);
      data = wb.data;
      inputs = wb.inputs;
    }, 180_000);

    it('reads the workbook Inputs exactly as the golden file records them', () => {
      const gi = golden.inputs;
      expect(inputs.projects).toEqual(
        gi.projects.map((p: Golden) => ({
          code: p.code,
          priority: p.priority,
          milestone: p.milestone,
        })),
      );
      expect(inputs.margin.custom).toBe(gi.custom_margin);
      expect(inputs.capacity.reservedForOtherHulls).toBe(gi.reserved_other_hulls);
      expect(inputs.targetDate).toBe(gi.target_date);
      expect(inputs.chartFamily).toBe(gi.chart_family);
      expect(inputs.lists.countedHulls.filter((h) => h !== '')).toEqual(
        gi.hulls_counted_in_capacity,
      );
      expect(inputs.lists.teamsToWatch.filter((h) => h !== '')).toEqual(gi.teams_to_watch);
    });

    it('reproduces every golden value of the saved scenario', () => {
      const r = runScenario(inputs, data);
      const c = compareGolden(r, golden);
      console.info(
        `[rebalance golden] ${c.checked - c.failures.length} of ${c.checked} golden values match`,
      );
      expect(c.failures.slice(0, 40)).toEqual([]);
      expect(c.checked).toBeGreaterThan(2500);
      expect(r.planStatus.text).toBe('OK – plan is current and optimal');
      expect(r.plan?.lp?.agrees).toBe(true);
      expect(r.plan?.lp?.objective).toBeCloseTo(golden.rebalanced_plan.objective, 2);
    });

    it.each(Object.keys(golden.derived_not_in_workbook))('reproduces derived variant %s', (key) => {
      const r = runScenario(derivedInputs(inputs, key), data);
      const c = new Comparer();
      compareDerived(
        key,
        r,
        golden.derived_not_in_workbook[key],
        inputs.projects.map((p) => p.code),
        c,
      );
      expect(c.failures).toEqual([]);
    });

    it('runs in under 200 ms on the real data', () => {
      runScenario(inputs, data); // warm-up (JIT)
      const runs = 5;
      const t0 = performance.now();
      for (let i = 0; i < runs; i++) runScenario(inputs, data);
      const ms = (performance.now() - t0) / runs;
      console.info(
        `[rebalance golden] runScenario: ${ms.toFixed(1)} ms per run (${data.assignments.length} assignments, ${data.history.length} history rows)`,
      );
      expect(ms).toBeLessThan(200);
    });
  },
);
