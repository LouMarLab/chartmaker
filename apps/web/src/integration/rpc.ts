/**
 * Minimal typed postMessage RPC between the UI thread and the analysis worker.
 *
 * TODO(integration): replace with `exposeApi` / `createClient` from `@chartmaker/data-engine` (src/rpc) once merged;
 * the call sites (`engine.worker.ts`, `engineClient.ts`) only use these two functions.
 */

interface RpcRequest {
  id: number;
  method: string;
  args: unknown[];
}

type RpcResponse = { id: number; ok: true; value: unknown } | { id: number; ok: false; error: string };

/** The part of a worker scope / Worker / MessagePort the RPC needs. */
export interface Endpoint {
  postMessage(message: unknown, transfer?: Transferable[]): void;
  addEventListener(type: 'message', listener: (ev: MessageEvent) => void): void;
  removeEventListener?(type: 'message', listener: (ev: MessageEvent) => void): void;
}

/** Collects ArrayBuffers of uploaded files (`{ bytes: ArrayBuffer }`) so they are transferred, not copied. */
function transferables(args: unknown[]): Transferable[] {
  const out: Transferable[] = [];
  const visit = (v: unknown, depth: number): void => {
    if (depth > 2 || v === null || typeof v !== 'object') return;
    if (v instanceof ArrayBuffer) {
      out.push(v);
      return;
    }
    if (Array.isArray(v)) v.forEach((x) => visit(x, depth + 1));
    else if ('bytes' in v) visit((v as { bytes: unknown }).bytes, depth + 1);
  };
  args.forEach((a) => visit(a, 0));
  return out;
}

/** Serves `impl`'s methods on `target` (call inside the worker). */
export function exposeApi(target: Endpoint, impl: object): void {
  target.addEventListener('message', (ev: MessageEvent) => {
    const req = ev.data as RpcRequest;
    if (!req || typeof req.id !== 'number' || typeof req.method !== 'string') return;
    const fn = (impl as Record<string, unknown>)[req.method];
    const reply = (res: RpcResponse): void => target.postMessage(res);
    if (typeof fn !== 'function') {
      reply({ id: req.id, ok: false, error: `Unknown engine method: ${req.method}` });
      return;
    }
    Promise.resolve()
      .then(() => (fn as (...a: unknown[]) => unknown).apply(impl, req.args))
      .then(
        (value) => reply({ id: req.id, ok: true, value }),
        (err: unknown) => reply({ id: req.id, ok: false, error: err instanceof Error ? err.message : String(err) }),
      );
  });
}

/** Creates a typed client whose methods post to `target` and resolve with the worker's answer. */
export function createClient<T extends object>(target: Endpoint): T {
  let next = 1;
  const pending = new Map<number, { resolve: (v: unknown) => void; reject: (e: Error) => void }>();
  target.addEventListener('message', (ev: MessageEvent) => {
    const res = ev.data as RpcResponse;
    const p = res && pending.get(res.id);
    if (!p) return;
    pending.delete(res.id);
    if (res.ok) p.resolve(res.value);
    else p.reject(new Error(res.error));
  });
  return new Proxy({} as T, {
    get(_t, prop) {
      if (typeof prop !== 'string' || prop === 'then') return undefined;
      return (...args: unknown[]) =>
        new Promise((resolve, reject) => {
          const id = next++;
          pending.set(id, { resolve, reject });
          target.postMessage({ id, method: prop, args } satisfies RpcRequest, transferables(args));
        });
    },
  });
}
