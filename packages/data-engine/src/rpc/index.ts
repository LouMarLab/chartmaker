/**
 * Tiny typed RPC over `postMessage` (ADR-0003): `exposeApi(endpoint, impl)` in the worker,
 * `createClient<Api>(worker)` on the UI thread. Request id + method + args; results and errors are
 * routed back by id. ArrayBuffers inside arguments and results (typed-array columns, upload bytes) are
 * **transferred**, not copied. Generic over any interface; no third-party library.
 *
 * @packageDocumentation
 */

/** Anything with `postMessage` + message events: `Worker`, `self` in a worker, `MessagePort`. */
export interface MessageEndpoint {
  postMessage(message: unknown, transfer?: Transferable[]): void;
  addEventListener(type: 'message', listener: (ev: MessageEvent) => void): void;
  removeEventListener(type: 'message', listener: (ev: MessageEvent) => void): void;
  /** `MessagePort`s must be started when listening via `addEventListener`. */
  start?(): void;
}

/** Wire request. */
export interface RpcRequest {
  __cmRpc: 1;
  id: number;
  method: string;
  args: unknown[];
}

/** Wire response. */
export interface RpcResponse {
  __cmRpc: 1;
  id: number;
  ok: boolean;
  value?: unknown;
  error?: { name: string; message: string; stack?: string };
}

/** Promise-returning view of an API (`Remote<EngineApi>`). */
export type Remote<T> = {
  [K in keyof T as T[K] extends (...args: never[]) => unknown ? K : never]: T[K] extends (
    ...args: infer A
  ) => infer R
    ? (...args: A) => Promise<Awaited<R>>
    : never;
};

/** RPC options. */
export interface RpcOptions {
  /** Transfer every ArrayBuffer found in arguments / results (default true). */
  autoTransfer?: boolean;
}

const explicit = new WeakMap<object, Transferable[]>();

/** Marks a value to be sent with an explicit transfer list (overrides auto-detection). */
export function transfer<T extends object>(value: T, transferables: Transferable[]): T {
  explicit.set(value, transferables);
  return value;
}

/**
 * Collects the distinct ArrayBuffers of typed arrays / ArrayBuffers inside `value` (objects and arrays
 * walked up to `depth` levels). SharedArrayBuffers are never transferred.
 */
export function collectTransferables(value: unknown, depth = 5): ArrayBuffer[] {
  const found = new Set<ArrayBuffer>();
  const seen = new Set<object>();
  const walk = (v: unknown, d: number): void => {
    if (v === null || typeof v !== 'object' || d < 0 || seen.has(v)) return;
    seen.add(v);
    if (v instanceof ArrayBuffer) {
      found.add(v);
      return;
    }
    if (ArrayBuffer.isView(v)) {
      const b = v.buffer;
      if (b instanceof ArrayBuffer) found.add(b);
      return;
    }
    if (Array.isArray(v)) {
      // plain value arrays (strings/numbers) cannot hold buffers – skip long ones quickly
      if (v.length > 64 && typeof v[0] !== 'object') return;
      for (const x of v) walk(x, d - 1);
      return;
    }
    for (const x of Object.values(v)) walk(x, d - 1);
  };
  walk(value, depth);
  return [...found];
}

function transfersOf(value: unknown, auto: boolean): Transferable[] {
  if (value !== null && typeof value === 'object' && explicit.has(value))
    return explicit.get(value)!;
  return auto ? collectTransferables(value) : [];
}

function isRequest(d: unknown): d is RpcRequest {
  return typeof d === 'object' && d !== null && (d as RpcRequest).__cmRpc === 1 && 'method' in d;
}

function isResponse(d: unknown): d is RpcResponse {
  return typeof d === 'object' && d !== null && (d as RpcResponse).__cmRpc === 1 && 'ok' in d;
}

/**
 * Serves `impl` on `endpoint`: every request calls `impl[method](...args)` (sync or async) and posts the
 * result or the error back. Returns a function that stops serving.
 */
export function exposeApi<T extends object>(
  endpoint: MessageEndpoint,
  impl: T,
  opts: RpcOptions = {},
): () => void {
  const auto = opts.autoTransfer ?? true;
  const listener = (ev: MessageEvent): void => {
    const req = ev.data;
    if (!isRequest(req)) return;
    const reply = (res: RpcResponse, transferables: Transferable[] = []): void => {
      try {
        endpoint.postMessage(res, transferables);
      } catch (e) {
        endpoint.postMessage({
          __cmRpc: 1,
          id: res.id,
          ok: false,
          error: { name: 'DataCloneError', message: (e as Error).message },
        } satisfies RpcResponse);
      }
    };
    const fn = (impl as Record<string, unknown>)[req.method];
    if (typeof fn !== 'function') {
      reply({
        __cmRpc: 1,
        id: req.id,
        ok: false,
        error: { name: 'TypeError', message: `unknown method ${req.method}` },
      });
      return;
    }
    Promise.resolve()
      .then(() => (fn as (...a: unknown[]) => unknown).apply(impl, req.args))
      .then(
        (value) => reply({ __cmRpc: 1, id: req.id, ok: true, value }, transfersOf(value, auto)),
        (e: unknown) => {
          const err = e instanceof Error ? e : new Error(String(e));
          const out: RpcResponse['error'] = { name: err.name, message: err.message };
          if (err.stack) out.stack = err.stack;
          reply({ __cmRpc: 1, id: req.id, ok: false, error: out });
        },
      );
  };
  endpoint.addEventListener('message', listener);
  endpoint.start?.();
  return () => endpoint.removeEventListener('message', listener);
}

/** Error re-thrown on the client for a failed remote call (keeps the remote name and stack). */
export class RemoteError extends Error {
  readonly remoteStack: string | undefined;
  constructor(name: string, message: string, stack?: string) {
    super(message);
    this.name = name;
    this.remoteStack = stack;
  }
}

/**
 * Creates a typed client for an API served with {@link exposeApi}. Every method returns a promise;
 * `dispose()` stops listening and rejects pending calls.
 */
export function createClient<T extends object>(
  endpoint: MessageEndpoint,
  opts: RpcOptions = {},
): Remote<T> & { dispose(): void } {
  const auto = opts.autoTransfer ?? true;
  let next = 1;
  const pending = new Map<
    number,
    { resolve: (v: unknown) => void; reject: (e: unknown) => void }
  >();
  const listener = (ev: MessageEvent): void => {
    const res = ev.data;
    if (!isResponse(res)) return;
    const p = pending.get(res.id);
    if (!p) return;
    pending.delete(res.id);
    if (res.ok) p.resolve(res.value);
    else
      p.reject(
        new RemoteError(
          res.error?.name ?? 'Error',
          res.error?.message ?? 'remote call failed',
          res.error?.stack,
        ),
      );
  };
  endpoint.addEventListener('message', listener);
  endpoint.start?.();
  const dispose = (): void => {
    endpoint.removeEventListener('message', listener);
    for (const p of pending.values())
      p.reject(new RemoteError('AbortError', 'RPC client disposed'));
    pending.clear();
  };
  return new Proxy({} as Remote<T> & { dispose(): void }, {
    get(_t, prop) {
      if (prop === 'dispose') return dispose;
      if (typeof prop !== 'string' || prop === 'then') return undefined;
      return (...args: unknown[]) =>
        new Promise((resolve, reject) => {
          const id = next++;
          pending.set(id, { resolve, reject });
          const req: RpcRequest = { __cmRpc: 1, id, method: prop, args };
          try {
            endpoint.postMessage(req, [...new Set(args.flatMap((a) => transfersOf(a, auto)))]);
          } catch (e) {
            pending.delete(id);
            reject(e);
          }
        });
    },
  });
}
