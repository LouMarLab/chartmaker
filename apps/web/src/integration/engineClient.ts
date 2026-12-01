/**
 * The UI's handle on the analysis engine. In the browser the engine runs in a Web Worker
 * (src/worker/engine.worker.ts) behind the data-engine's typed RPC; where workers are unavailable (unit tests) it
 * runs in-process. Tests inject a stub with `setEngine`.
 */
import type { FacetCounts, FacetRequest } from '@chartmaker/contracts';
import { createClient, type MessageEndpoint } from '@chartmaker/data-engine/rpc';
import type { EngineInfo, WorkerEngine } from '../worker/composeEngine';

/** The engine API as the UI sees it. */
export type EngineClient = WorkerEngine;
export type { EngineInfo };

let current: EngineClient | null = null;

/** Thrown when the worker did not finish parsing in time; the worker was stopped and replaced (M9). */
export class EngineTimeoutError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'EngineTimeoutError';
  }
}

/** Parse budget for an upload: 60 s plus 15 s per 10 MB (real workbooks parse in a few seconds). */
export function parseTimeoutMs(totalBytes: number): number {
  return 60_000 + Math.ceil(totalBytes / 10_000_000) * 15_000;
}

/**
 * Runs `call` with a watchdog: when it does not settle within `ms`, `onTimeout` runs (the worker is terminated) and
 * the promise rejects with {@link EngineTimeoutError}.
 */
export function withWatchdog<T>(call: Promise<T>, ms: number, onTimeout: () => void, what: string): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const t = setTimeout(() => {
      onTimeout();
      reject(new EngineTimeoutError(`${what} did not finish within ${Math.round(ms / 1000)} s and was stopped. The file may be damaged or crafted to hang the parser; it was rejected. Files loaded before it must be loaded again.`));
    }, ms);
    call.then(
      (v) => {
        clearTimeout(t);
        resolve(v);
      },
      (e: unknown) => {
        clearTimeout(t);
        reject(e instanceof Error ? e : new Error(String(e)));
      },
    );
  });
}

function createWorkerClient(): EngineClient {
  const worker = new Worker(new URL('../worker/engine.worker.ts', import.meta.url), { type: 'module', name: 'chartmaker-engine' });
  const client = createClient<EngineClient>(worker as unknown as MessageEndpoint) as unknown as EngineClient;
  const kill = (): void => {
    worker.terminate();
    if (current === guarded) current = null; // the next call starts a fresh worker
  };
  // Uploads run under a watchdog: a hostile file can never leave the single analysis worker hung.
  const guarded = new Proxy(client, {
    get(target, prop, receiver) {
      const v = Reflect.get(target, prop, receiver) as unknown;
      if (prop !== 'load' || typeof v !== 'function') return v;
      return (uploads: { bytes: ArrayBuffer }[], ...rest: unknown[]) => {
        const bytes = uploads.reduce((a, u) => a + (u.bytes?.byteLength ?? 0), 0);
        return withWatchdog((v as (...a: unknown[]) => Promise<unknown>).call(target, uploads, ...rest), parseTimeoutMs(bytes), kill, 'Reading the upload');
      };
    },
  });
  return guarded;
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

/** Facet counts for several fields in one call (each field counted under all OTHER clauses). */
export async function facetsFor(req: FacetRequest): Promise<FacetCounts[]> {
  return getEngine().facetsAll(req);
}
