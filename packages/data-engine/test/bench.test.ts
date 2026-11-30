/**
 * Performance budget (spec §5): filter + group + aggregate on 200k rows < 50 ms in Node (median of
 * repeated runs, after the columns have been built once).
 */
import { describe, expect, it } from 'vitest';
import type { QuerySpec } from '@chartmaker/contracts';
import { DataEngine } from '../src/engine';
import { weeklyBundle, weeklyRows } from './support/synthetic';

/** Coverage instrumentation slows hot loops ~4×; the budget applies to uninstrumented runs. */
const worker = (globalThis as Record<string, unknown>).__vitest_worker__ as
  { config?: { coverage?: { enabled?: boolean } } } | undefined;
const FACTOR = worker?.config?.coverage?.enabled ? 4 : 1;

describe('query benchmark', () => {
  it('filters, groups and aggregates 200k rows in < 50 ms', () => {
    const engine = new DataEngine();
    engine.addDatasets([weeklyBundle(weeklyRows(200_000, 'bench', 5), 'bench', '2026-11-08')]);
    const spec: QuerySpec = {
      datasetIds: ['bench'],
      table: 'fact_weekly',
      filters: [
        {
          id: 'h',
          kind: 'values',
          field: 'hull',
          mode: 'include',
          values: ['S037', 'S040', 'S041'],
        },
        { id: 't', kind: 'values', field: 'team', mode: 'exclude', values: ['711'] },
        { id: 'w', kind: 'weekRange', preset: 'lastNWeeks', n: 26 },
      ],
      groupBy: [{ field: 'team' }, { field: 'isoWeek' }],
      measures: [
        { as: 'planned', agg: 'sum', field: 'planned' },
        { as: 'actual', agg: 'sum', field: 'actual' },
        {
          as: 'ratio',
          agg: 'ratio',
          numerator: { agg: 'sum', field: 'planned' },
          denominator: { agg: 'sum', field: 'actual' },
        },
      ],
    };
    const first = engine.querySync(spec); // builds the lazy columns
    expect(first.matchedRows).toBeGreaterThan(50_000);
    const times: number[] = [];
    for (let i = 0; i < 9; i++) {
      const t0 = performance.now();
      engine.querySync(spec);
      times.push(performance.now() - t0);
    }
    times.sort((a, b) => a - b);
    const median = times[4]!;
    process.stderr.write(
      `[data-engine bench] 200k rows filter+group+aggregate: median ${median.toFixed(1)} ms (min ${times[0]!.toFixed(1)}, max ${times[8]!.toFixed(1)}), ${first.matchedRows} rows matched, ${first.rowCount} groups\n`,
    );
    expect(median).toBeLessThan(50 * FACTOR);

    const facetT0 = performance.now();
    engine.facetsAll({
      datasetIds: ['bench'],
      table: 'fact_weekly',
      fields: ['team', 'hull', 'isoWeek'],
      filters: spec.filters,
    });
    const facetMs = performance.now() - facetT0;
    process.stderr.write(
      `[data-engine bench] facets (3 fields) on 200k rows: ${facetMs.toFixed(1)} ms\n`,
    );
    expect(facetMs).toBeLessThan(150 * FACTOR);
  }, 30_000);
});
