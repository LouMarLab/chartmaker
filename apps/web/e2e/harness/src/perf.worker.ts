/**
 * Perf harness worker: the real `DataEngine` (same as the app's worker) loaded with N deterministic synthetic
 * `fact_weekly` rows (data-engine's benchmark generator – no company data), served over the data-engine RPC.
 */
import type { FacetCounts, FacetRequest, QueryResult, QuerySpec } from '@chartmaker/contracts';
import { DataEngine, exposeApi, type MessageEndpoint } from '@chartmaker/data-engine';
import {
  weeklyBundle,
  weeklyRows,
} from '../../../../../packages/data-engine/test/support/synthetic';

const engine = new DataEngine();

/** The worker API. */
export interface PerfWorkerApi {
  load(rows: number): Promise<{ rows: number; ms: number }>;
  query(spec: QuerySpec): Promise<QueryResult>;
  facetsAll(request: FacetRequest): Promise<FacetCounts[]>;
}

const api: PerfWorkerApi = {
  async load(rows) {
    const t0 = performance.now();
    engine.addDatasets([weeklyBundle(weeklyRows(rows, 'perf', 5), 'perf', '2026-11-08')]);
    return { rows, ms: performance.now() - t0 };
  },
  async query(spec) {
    return engine.query(spec);
  },
  async facetsAll(request) {
    return engine.facetsAll(request);
  },
};

exposeApi(self as unknown as MessageEndpoint, api);
