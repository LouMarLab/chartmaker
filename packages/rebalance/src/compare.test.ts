import { describe, expect, it } from 'vitest';
import { compareScenarios, runAndCompare } from './compare';
import { runScenario } from './run';
import { syntheticData, syntheticInputs } from '../test/synthetic-fixture';

describe('scenario comparison', () => {
  const base = syntheticInputs('base');
  const tight = syntheticInputs('tight');
  const manual = syntheticInputs('manual');

  it('compares 2–4 scenarios against the first', () => {
    const c = runAndCompare(
      [
        { name: 'Base', inputs: base },
        { name: 'Tight', inputs: tight },
        { name: 'Manual', inputs: manual },
      ],
      syntheticData,
      { lpCheck: false },
    );
    expect(c.baseline).toBe('Base');
    expect(c.scenarios.map((s) => s.name)).toEqual(['Base', 'Tight', 'Manual']);
    expect(c.scenarios[1]!.planStatus).toBe('unscheduled');
    expect(c.scenarios[1]!.notScheduled).toBeGreaterThan(0);
    expect(c.projects.map((p) => p.project)).toEqual(['P.001', 'P.002', 'P.003']);
    for (const p of c.projects) {
      expect(p.deltaQuarters[0]).toBe(0);
      expect(p.labels).toHaveLength(3);
    }
    // tight leaves P.001 after the window (index 13)
    expect(c.projects[0]!.indices[1]).toBe(13);
    expect(c.quarters).toHaveLength(12);
    expect(c.quarters[0]!.deltaScheduled[0]).toBe(0);
    const q = c.quarters[3]!;
    expect(q.deltaBacklog[1]).toBeCloseTo(q.backlog[1]! - q.backlog[0]!, 9);
    expect(c.warnings).toEqual([]);
  });

  it('aligns scenarios on different data dates by calendar quarter and warns', () => {
    const shifted = {
      assignments: syntheticData.assignments.map((r) => ({
        ...r,
        dataDate: (r.dataDate ?? 0) + 92,
      })),
      history: syntheticData.history,
    };
    const a = runScenario(base, syntheticData, { lpCheck: false });
    const b = runScenario(base, shifted, { lpCheck: false });
    const c = compareScenarios([
      { name: 'May', result: a },
      { name: 'Aug', result: b },
    ]);
    expect(c.warnings[0]).toMatch(/different P6 data dates/);
    expect(c.quarters).toHaveLength(13);
    expect(c.quarters[0]!.scheduled[1]).toBeNull();
    expect(c.quarters[12]!.scheduled[0]).toBeNull();
    expect(c.quarters[12]!.deltaScheduled[1]).toBeNull();
  });

  it('handles blocked plans and projects missing from the baseline', () => {
    const blocked = structuredClone(base);
    blocked.projects[0]!.priority = 1; // P.002 is priority 1 too
    const extra = structuredClone(base);
    extra.projects.push({ code: 'X.999', priority: 4, milestone: null });
    const c = runAndCompare(
      [
        { name: 'Base', inputs: base },
        { name: 'Blocked', inputs: blocked },
        { name: 'Extra', inputs: extra },
        { name: 'Base again', inputs: base },
      ],
      syntheticData,
      { lpCheck: false },
    );
    expect(c.scenarios[1]!.planStatus).toBe('blocked');
    expect(c.scenarios[1]!.longestLag).toBeNull();
    expect(c.quarters[0]!.scheduled[1]).toBeNull();
    expect(c.projects.map((p) => p.project)).toContain('X.999');
    const x = c.projects.find((p) => p.project === 'X.999')!;
    expect(x.indices[0]).toBeNull();
    expect(x.deltaQuarters[2]).toBeNull();
    expect(c.scenarios[3]!.finishes).toEqual(c.scenarios[0]!.finishes);
  });

  it('rejects fewer than 2 or more than 4 scenarios', () => {
    const r = runScenario(base, syntheticData, { lpCheck: false });
    expect(() => compareScenarios([{ name: 'a', result: r }])).toThrow(RangeError);
    expect(() =>
      compareScenarios(Array.from({ length: 5 }, (_, i) => ({ name: String(i), result: r }))),
    ).toThrow(/2 to 4/);
  });
});
