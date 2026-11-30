/**
 * The UI's handle on the analysis engine. In the browser the engine runs in a Web Worker
 * (src/worker/engine.worker.ts) behind a typed RPC; where workers are unavailable (unit tests) it runs in-process.
 * Tests inject a stub with `setEngine`.
 *
 * TODO(integration): when `@chartmaker/data-engine` ships its RPC (`createClient<T>(worker)`), swap the local
 * `createClient` import below; nothing else in the app changes.
 */
import type { FacetCounts, FacetRequest } from '@chartmaker/contracts';
import { createClient, type Endpoint } from './rpc';
import type { EngineInfo, WorkerEngine } from '../worker/composeEngine';

/** The engine API as the UI sees it. */
export type EngineClient = WorkerEngine;
export type { EngineInfo };

let current: EngineClient | null = null;

function createWorkerClient(): EngineClient {
  const worker = new Worker(new URL('../worker/engine.worker.ts', import.meta.url), { type: 'module', name: 'chartmaker-engine' });
  return createClient<EngineClient>(worker as unknown as Endpoint);
}

/** In-process engine (no worker): loaded lazily so the analysis packages stay out of the main bundle. */
function createInProcessClient(): EngineClient {
  const ready = import('../worker/composeEngine').then((m) => m.composeEngine());
  return new Proxy({} as EngineClient, {
    get(_t, prop) {
      if (typeof prop !== 'string' || prop === 'then') return undefined;
      return async (...args: unknown[]) => {
        const e = (await ready) as unknown as Record<string, (...a: unknown[]) => unknown>;
        const fn = e[prop];
        if (typeof fn !== 'function') throw new Error(`Unknown engine method: ${prop}`);
        return fn.apply(e, args);
      };
    },
  });
}

/** The engine singleton. */
export function getEngine(): EngineClient {
  if (!current) {
    const canUseWorker = typeof Worker !== 'undefined' && typeof window !== 'undefined' && !import.meta.env.VITEST;
    current = canUseWorker ? createWorkerClient() : createInProcessClient();
  }
  return current;
}

/** Replaces the engine (tests, or a future engine selection). */
export function setEngine(engine: EngineClient | null): void {
  current = engine;
}

/** Facet counts for several fields (one engine call per field, in parallel). */
export async function facetsFor(req: FacetRequest): Promise<FacetCounts[]> {
  const engine = getEngine();
  const results = await Promise.all(req.fields.map((field) => engine.facets({ ...req, fields: [field] })));
  return results.filter((r) => r.field !== '');
}
