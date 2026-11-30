import { describe, expect, it } from 'vitest';
import { inspectRowData, looksLikeRowData } from '../src';

const rows = (n: number, keys = ['a', 'b', 'c']): Record<string, number>[] =>
  Array.from({ length: n }, (_, i) => Object.fromEntries(keys.map((k) => [k, i])));

describe('looksLikeRowData (mirror of the backend RowDataGuard)', () => {
  it('accepts ordinary definition bodies', () => {
    expect(looksLikeRowData({ spec: { specVersion: 1 }, items: rows(50) })).toBe(false);
    expect(looksLikeRowData(null)).toBe(false);
    expect(looksLikeRowData('text')).toBe(false);
  });

  it('flags arrays of more than 500 same-key objects (boundary 500 ok)', () => {
    expect(looksLikeRowData({ data: rows(500) })).toBe(false);
    expect(inspectRowData({ data: rows(501) }).map((f) => [f.rule, f.path, f.count])).toEqual([
      ['homogeneousObjects', '$.data', 501],
    ]);
  });

  it('flags arrays of more than 1,000 objects of mixed shapes', () => {
    const mixed = Array.from({ length: 1001 }, (_, i) => ({ [`k${i % 3}`]: i }));
    expect(inspectRowData({ x: mixed }).map((f) => f.rule)).toEqual(['objectsPerArray']);
  });

  it('flags numeric arrays longer than 5,000 (boundary 5,000 ok) and string arrays', () => {
    expect(looksLikeRowData({ v: Array.from({ length: 5000 }, () => 1) })).toBe(false);
    expect(inspectRowData({ v: Array.from({ length: 5001 }, () => 1) }).map((f) => f.rule)).toEqual(
      ['numericArray'],
    );
    expect(
      inspectRowData({ s: Array.from({ length: 5001 }, () => 'x') }).map((f) => f.rule),
    ).toEqual(['stringArray']);
  });

  it('flags rows encoded as equally long arrays', () => {
    const matrix = Array.from({ length: 501 }, (_, i) => [i, i * 2]);
    expect(inspectRowData({ m: matrix }).map((f) => f.rule)).toEqual(['homogeneousArrays']);
  });

  it('flags same-shape objects spread over many arrays', () => {
    const body = { groups: Array.from({ length: 6 }, () => rows(450, ['w', 'x', 'y', 'z'])) };
    expect(inspectRowData(body).map((f) => f.rule)).toEqual(['sameShapeObjects']);
  });

  it('flags objects carrying raw dataset column names', () => {
    const records = Array.from({ length: 51 }, (_, i) => ({
      ['Period Actual']: i,
      ['Period Progress']: i,
      n: i,
    }));
    const split = { a: records.slice(0, 25), b: records.slice(25) };
    expect(inspectRowData(split).map((f) => f.rule)).toEqual(['datasetColumns']);
    const weekly = Array.from({ length: 51 }, () => ({
      plannedHrs: 1,
      actualHrs: 2,
      weekKey: 'x',
    }));
    expect(
      inspectRowData({ a: weekly.slice(0, 30), b: weekly.slice(30) }).map((f) => f.rule),
    ).toEqual(['datasetColumns']);
  });

  it('flags excessive nesting', () => {
    let deep: unknown = 1;
    for (let i = 0; i < 70; i++) deep = { d: deep };
    expect(inspectRowData(deep).map((f) => f.rule)).toEqual(['depth']);
  });

  it('honours overridden thresholds', () => {
    expect(
      looksLikeRowData(
        { v: [1, 2, 3, 4] },
        {
          maxNumericArrayLength: 3,
          maxHomogeneousObjects: 3,
          maxObjectsPerArray: 3,
          maxHomogeneousArrays: 3,
          maxStringArrayLength: 3,
        },
      ),
    ).toBe(true);
  });
});
