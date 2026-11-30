import { describe, expect, it, vi } from 'vitest';
import type * as Lp from './lp';

// Simulates an LP that disagrees with the greedy plan, to exercise the "lpMismatch" status.
vi.mock('./lp', async (orig) => {
  const real = await orig<typeof Lp>();
  return {
    ...real,
    lpCheck: () => ({ status: 'optimal', objective: 1, scheduled: [], unscheduled: [] }),
  };
});

const { runScenario } = await import('./run');
const { syntheticData, syntheticInputs } = await import('../test/synthetic-fixture');

describe('LP cross-check disagreement', () => {
  it('reports the mismatch instead of claiming optimality', () => {
    const r = runScenario(syntheticInputs('base'), syntheticData);
    expect(r.planStatus.code).toBe('lpMismatch');
    expect(r.planStatus.text).toMatch(
      /^Check – the LP cross-check gives 1 against [\d,]+ for the plan/,
    );
    expect(r.plan?.lp?.agrees).toBe(false);
  });
});
