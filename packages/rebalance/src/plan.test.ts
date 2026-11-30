import { describe, expect, it } from 'vitest';
import {
  finishIndex,
  greedyFill,
  lagRow,
  objectiveValue,
  prioritiesValid,
  priorityListText,
  priorityWeight,
  rateNeededRow,
} from './plan';
import { cumsum } from './prepare';

describe('greedy fill', () => {
  it('fills in priority order and carries backlog', () => {
    const g = greedyFill(
      [
        [100, 0, 0],
        [50, 50, 0],
      ],
      [120, 40, 100],
    );
    expect(g.scheduled).toEqual([
      [100, 0, 0],
      [20, 40, 40],
    ]);
    expect(g.backlog).toEqual([
      [0, 0, 0],
      [30, 40, 0],
    ]);
  });

  it('never works ahead of the plan and treats negative capacity as 0', () => {
    const g = greedyFill([[0, 10, 0]], [-5, 100, 100]);
    expect(g.scheduled[0]).toEqual([0, 10, 0]);
  });

  it('leaves a backlog after the last quarter when capacity is short', () => {
    const g = greedyFill([[100, 100]], [50, 50]);
    expect(g.backlog[0]![1]).toBe(100);
  });
});

describe('lag behind P6', () => {
  it('first quarter reaching cumulative planned − 1 h, minus k; only quarters with > 0.5 h', () => {
    const demand = [
      727582.42, 919524.43, 545101.58, 243118.27, 62230.98, 7280.07, 0, 0, 0, 0, 0, 0,
    ];
    const sched = [519382.9, 977661.92, 695163.6, 243118.27, 62230.98, 7280.07, 0, 0, 0, 0, 0, 0];
    expect(lagRow(demand, cumsum(demand), cumsum(sched))).toEqual([
      1, 1, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0,
    ]);
  });

  it('has a 1-hour tolerance', () => {
    expect(lagRow([10, 0], [10, 10], [9.2, 10])).toEqual([0, 0]);
    expect(lagRow([10, 0], [10, 10], [8.9, 10])).toEqual([1, 0]);
  });

  it('never reached → 13 − k for 12 quarters', () => {
    const d = [100, ...new Array(11).fill(0)];
    expect(lagRow(d, cumsum(d), new Array(12).fill(0))[0]).toBe(12);
  });
});

describe('finish index', () => {
  it('13 when > 0.5 h unscheduled, 0 when no hours, else last quarter > 0.5 h', () => {
    expect(finishIndex([1, 2, 0.4], 0)).toBe(2);
    expect(finishIndex([1, 2, 0.4], 0.6)).toBe(13);
    expect(finishIndex([0.1, 0.1], 0)).toBe(0);
    expect(finishIndex([0.3, 0.3], 0)).toBe(0); // ≥ 0.5 in total but no single quarter
  });
});

describe('objective', () => {
  it('(n + 1 − priority) × quarter# × hours + 1000 × unscheduled', () => {
    expect(priorityWeight(1, 3)).toBe(3);
    expect(priorityWeight(3, 3)).toBe(1);
    expect(priorityWeight(1, 4)).toBe(4);
    expect(
      objectiveValue(
        [
          [10, 0],
          [0, 5],
        ],
        [1, 2],
        [0, 2],
      ),
    ).toBe(2 * 1 * 10 + 1 * 2 * 5 + 1000 * 2);
  });
});

describe('rate needed', () => {
  it('Σ demand q..T ÷ Σ weeks q..T, 0 after T', () => {
    expect(rateNeededRow([100, 50, 30], [10, 5, 5], 2)).toEqual([10, 10, 0]);
    expect(rateNeededRow([100, 50], [10, 5], 0)).toEqual([0, 0]);
  });
  it('guards a zero-week window with one working day', () => {
    expect(rateNeededRow([10, 0], [0, 13], 1)).toEqual([50, 0]);
  });
});

describe('priorities', () => {
  it('each of 1..n exactly once', () => {
    expect(prioritiesValid([1, 2, 3])).toBe(true);
    expect(prioritiesValid([3, 1, 2])).toBe(true);
    expect(prioritiesValid([1, 1, 3])).toBe(false);
    expect(prioritiesValid([1, 2, 4])).toBe(false);
    expect(priorityListText(3)).toBe('1, 2, 3');
  });
});
