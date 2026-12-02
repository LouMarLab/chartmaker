/**
 * Chooses the definitions store: the backend API when `/api/me` answers, else the local IndexedDB store with the
 * same interface. The choice is made once at start-up (and on "Retry connection" in Settings) so the app never
 * splits saves between the two.
 */
import { create } from 'zustand';
import type { DefinitionType } from '@chartmaker/contracts';
import { IdbDefinitionsClient, LOCAL_USER } from './idbClient';
import { RestDefinitionsClient } from './restClient';
import { DefinitionsError, type CurrentUser, type DefinitionRecord, type DefinitionsClient } from './types';
import { restorePictures, stripPictures } from '../state/tabPictures';

type FetchLike = (input: string, init?: RequestInit) => Promise<Response>;

/** Options for {@link connectDefinitions}. */
export interface ConnectOptions {
  fetchImpl?: FetchLike;
  baseUrl?: string;
  idbFactory?: IDBFactory;
  /** Probe timeout (ms). */
  timeoutMs?: number;
}

/**
 * Probes the backend and returns the client to use plus the current user. Unreachable (network error, timeout,
 * non-JSON answer, 5xx) → local store. 401/403 → remote client with an error (sign-in is IT's scheme).
 */
export async function connectDefinitions(opts: ConnectOptions = {}): Promise<{ client: DefinitionsClient; user: CurrentUser; reason?: string }> {
  const fetchImpl: FetchLike = opts.fetchImpl ?? ((i, init) => fetch(i, init));
  const timeoutMs = opts.timeoutMs ?? 3000;
  const timed: FetchLike = (i, init) =>
    Promise.race([
      fetchImpl(i, init),
      new Promise<Response>((_, reject) => setTimeout(() => reject(new Error('timeout')), timeoutMs)),
    ]);
  const remote = new RestDefinitionsClient(opts.baseUrl ?? '/api', fetchImpl);
  try {
    const user = await new RestDefinitionsClient(opts.baseUrl ?? '/api', timed).me();
    return { client: remote, user };
  } catch (e) {
    const err = e instanceof DefinitionsError ? e : new DefinitionsError(String(e), 0);
    if (err.status === 401 || err.status === 403) {
      return { client: remote, user: { ...LOCAL_USER, id: 'anonymous', displayName: 'Not signed in', isTeamAdmin: false }, reason: 'Not signed in' };
    }
    const local = new IdbDefinitionsClient(opts.idbFactory ?? globalThis.indexedDB);
    return { client: local, user: LOCAL_USER, reason: err.message };
  }
}

/**
 * True when a definitions call failed because the server is not there (network error, timeout, non-API answer,
 * 5xx) – as opposed to a refusal (validation, conflict, permission) the user must act on.
 */
export function isServerUnavailable(e: unknown): boolean {
  return e instanceof DefinitionsError && (e.status === 0 || e.status >= 500);
}

/**
 * Wraps the server client so every call reports availability: a call that fails because the server is gone sets
 * {@link DefinitionsState.unavailable} (the shell shows a banner), the next successful call clears it. Nothing is
 * retried or stored elsewhere silently – the failing action shows its own error with a Retry.
 */
export function trackAvailability(client: DefinitionsClient): DefinitionsClient {
  return new Proxy(client, {
    get(target, prop, receiver) {
      const v = Reflect.get(target, prop, receiver) as unknown;
      if (typeof v !== 'function') return v;
      return (...args: unknown[]) => {
        const out = (v as (...a: unknown[]) => unknown).apply(target, args);
        if (!(out instanceof Promise)) return out;
        return out.then(
          (r: unknown) => {
            if (useDefinitions.getState().unavailable) useDefinitions.setState({ unavailable: null });
            return r;
          },
          (e: unknown) => {
            if (isServerUnavailable(e)) useDefinitions.setState({ unavailable: e instanceof Error ? e.message : String(e) });
            throw e;
          },
        );
      };
    },
  });
}

/** Methods whose result is written to a file the user keeps: pictures are not put back (A-150). */
const KEEP_STRIPPED = new Set<PropertyKey>(['exportOne']);

/**
 * Wraps a definitions client so pictures never leave the tab (A-150): every argument is passed through
 * {@link stripPictures} (picture fills keep their settings and a `ref`, the picture stays in the tab's memory) and
 * every result except an export file through {@link restorePictures} (the picture comes back while the tab is open).
 */
export function keepPicturesInTab(client: DefinitionsClient): DefinitionsClient {
  return new Proxy(client, {
    get(target, prop, receiver) {
      const v = Reflect.get(target, prop, receiver) as unknown;
      if (typeof v !== 'function') return v;
      return (...args: unknown[]) => {
        const out = (v as (...a: unknown[]) => unknown).apply(target, args.map((a) => stripPictures(a)));
        if (KEEP_STRIPPED.has(prop) || !(out instanceof Promise)) return out;
        return out.then((r: unknown) => restorePictures(r));
      };
    },
  });
}

interface DefinitionsState {
  client: DefinitionsClient | null;
  user: CurrentUser | null;
  /** Why the local store is in use (shown in the user menu / Settings). */
  reason?: string;
  /** Set while the definitions server (remote mode) stopped answering: the last failure's message. */
  unavailable: string | null;
  connecting: boolean;
  /** Bumped after every save so lists refresh. */
  revision: number;
  connect(opts?: ConnectOptions): Promise<void>;
  /** Asks the server again (`/api/me`); true when it answers. */
  retryServer(): Promise<boolean>;
  touch(): void;
}

export const useDefinitions = create<DefinitionsState>((set, get) => ({
  client: null,
  user: null,
  unavailable: null,
  connecting: false,
  revision: 0,
  async connect(opts) {
    set({ connecting: true });
    const res = await connectDefinitions(opts);
    const client = keepPicturesInTab(res.client.mode === 'remote' ? trackAvailability(res.client) : res.client);
    set({ client, user: res.user, reason: res.reason, unavailable: null, connecting: false, revision: get().revision + 1 });
  },
  async retryServer() {
    const c = get().client;
    if (!c) return false;
    try {
      await c.me();
      set({ unavailable: null, revision: get().revision + 1 });
      return true;
    } catch {
      return false;
    }
  },
  touch() {
    set({ revision: get().revision + 1 });
  },
}));

/** The client (throws before `connect`). */
export function definitions(): DefinitionsClient {
  const c = useDefinitions.getState().client;
  if (!c) throw new DefinitionsError('The definitions store is still connecting.', 0);
  return c;
}

/** Lists definitions of some types (with bodies), newest first. Empty while connecting or on error. */
export async function listDefinitions(type: DefinitionType | DefinitionType[], q?: string): Promise<DefinitionRecord[]> {
  const c = useDefinitions.getState().client;
  if (!c) return [];
  const res = await c.list({ type, includeBody: true, pageSize: 200, sort: '-updatedAt', ...(q ? { q } : {}) });
  return res.items;
}
