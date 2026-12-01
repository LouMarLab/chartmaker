import { describe, expect, it } from 'vitest';
import { addWeeks, compareWeeks, describeWeek, quarterOfWeek, quarterWeeks } from './weeks';

describe('UI week helpers (on the data-engine calendar)', () => {
  it('crosses the 2026 W53 year boundary', () => {
    expect(addWeeks('2026-W52', 1)).toBe('2026-W53');
    expect(addWeeks('2026-W53', 1)).toBe('2027-W01');
    expect(addWeeks('2027-W01', -1)).toBe('2026-W53');
    expect(compareWeeks('2026-W53', '2027-W01')).toBe(-1);
  });

  it('assigns quarters by the Thursday', () => {
    expect(quarterOfWeek('2026-W53')).toBe('2026-Q4');
    expect(quarterOfWeek('2027-W01')).toBe('2027-Q1');
    expect(quarterWeeks('2026-Q4')).toEqual({ from: '2026-W40', to: '2026-W53' });
  });

  it('describes a week (and leaves unknown keys alone)', () => {
    expect(describeWeek('2026-W45')).toBe('W45 2026 (2 Nov 2026 – 8 Nov 2026)');
    expect(describeWeek('2026-W53')).toBe('W53 2026 (28 Dec 2026 – 3 Jan 2027)');
    expect(describeWeek('2027-W53')).toBe('2027-W53');
  });
});
