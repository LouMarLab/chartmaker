/**
 * Synthetic twin of the golden test (always runs): a generated dataset and expected values computed by the Python
 * reference implementation (fixtures/rebalance/gen/generate.py), compared with the same code as the real golden.
 */
import { describe, expect, it } from 'vitest';
import { validateScenarioInputs } from '@chartmaker/contracts';
import { runScenario } from '../src';
import { Comparer, compareDerived, compareGolden, derivedInputs } from './golden-assert';
import { readFixture as read, syntheticData, syntheticInputs } from './synthetic-fixture';

describe.each(['base', 'tight', 'manual'])('synthetic fixture – %s', (variant) => {
  const inputs = syntheticInputs(variant);
  const expected = read(`synthetic-${variant}.expected.json`);

  it('has a valid scenario definition', () => {
    expect(validateScenarioInputs(inputs).errors).toEqual([]);
  });

  it('reproduces every expected value', () => {
    const r = runScenario(inputs, syntheticData);
    const c = compareGolden(r, expected);
    expect(c.failures.slice(0, 40)).toEqual([]);
    expect(c.checked).toBeGreaterThan(800);
    if (expected.rebalanced_plan.plan_status === 'UNSCHEDULED') {
      expect(r.planStatus.code).toBe('unscheduled');
      expect(r.planStatus.text).toMatch(
        /^Capacity too low – [\d,]+ hrs cannot be scheduled within the 12 quarters/,
      );
      expect(r.plan?.lp).toBeNull();
    } else {
      expect(r.planStatus.code).toBe('optimal');
      expect(r.plan?.lp?.agrees).toBe(true);
    }
  });

  it.each(Object.keys(expected.derived_not_in_workbook))('reproduces derived variant %s', (key) => {
    const r = runScenario(derivedInputs(inputs, key), syntheticData);
    const c = new Comparer();
    compareDerived(
      key,
      r,
      expected.derived_not_in_workbook[key],
      inputs.projects.map((p) => p.code),
      c,
    );
    expect(c.failures).toEqual([]);
  });
});

describe('golden comparer', () => {
  it('reports a mismatch', () => {
    const r = runScenario(syntheticInputs('base'), syntheticData);
    const expected = structuredClone(read('synthetic-base.expected.json'));
    expected.results_summary.peak_backlog += 1;
    expected.bottlenecks.chart_title += '!';
    const c = compareGolden(r, expected);
    expect(c.failures).toHaveLength(2);
  });
});
