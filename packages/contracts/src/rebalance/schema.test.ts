import { describe, expect, it } from 'vitest';
import {
  DEFAULT_SCENARIO_INPUTS,
  defaultScenarioInputs,
  isScenarioInputs,
  scenarioInputsSchema,
  validateScenarioInputs,
} from './index';

type Obj = Record<string, unknown>;

describe('scenario inputs schema', () => {
  it('accepts the workbook defaults', () => {
    const r = validateScenarioInputs(DEFAULT_SCENARIO_INPUTS);
    expect(r.errors).toEqual([]);
    expect(r.valid).toBe(true);
    expect(isScenarioInputs(defaultScenarioInputs())).toBe(true);
  });

  it('defaults are the workbook Inputs values', () => {
    const d = defaultScenarioInputs();
    expect(d.projects.map((p) => [p.code, p.priority, p.milestone])).toEqual([
      ['S.040', 1, '2027-03-31'],
      ['S.041', 2, '2027-09-30'],
      ['S.042', 3, '2028-02-29'],
    ]);
    expect(d.capacity.reservedForOtherHulls).toBe(4000);
    expect(d.lists.countedHulls).toHaveLength(12);
    expect(d.lists.teamsToWatch).toHaveLength(12);
    expect(d.lists.tradeFamilies).toHaveLength(10);
    // the copy is independent of the frozen default
    d.projects[0]!.priority = 3;
    expect(DEFAULT_SCENARIO_INPUTS.projects[0]!.priority).toBe(1);
  });

  it('accepts nullable fields and month-only milestones', () => {
    const d = defaultScenarioInputs();
    d.projects[0]!.milestone = null;
    d.projects[1]!.milestone = '2027-09';
    d.targetDate = null;
    d.capacity.manualHrsPerWeek = 50000;
    d.capacity.basis = 'manual';
    expect(validateScenarioInputs(d).valid).toBe(true);
  });

  it.each<[string, (d: Obj) => void]>([
    ['wrong enum', (d) => ((d.margin as Obj).method = 'Blend')],
    ['bad date', (d) => (d.targetDate = '30/04/2028')],
    ['missing lever', (d) => delete (d.capacity as Obj).factor],
    ['extra property', (d) => (d.rows = [])],
    ['sigma 0', (d) => ((d.demand as Obj).bellSigma = 0)],
    ['numeric team code', (d) => ((d.lists as Obj).teamsToWatch = [671])],
    ['priority not integer', (d) => ((d.projects as Obj[])[0]!.priority = 1.5)],
    ['no projects', (d) => (d.projects = [])],
    ['wrong version', (d) => (d.version = 2)],
  ])('rejects %s', (_name, mutate) => {
    const d = defaultScenarioInputs() as unknown as Obj;
    mutate(d);
    const r = validateScenarioInputs(d);
    expect(r.valid).toBe(false);
    expect(r.errors.length).toBeGreaterThan(0);
    expect(isScenarioInputs(d)).toBe(false);
  });

  it('has a stable $id', () => {
    expect(scenarioInputsSchema.$id).toContain('scenario-inputs');
  });
});
