/**
 * Minimal hash router with URL state (`#/explore?f=…&ds=…`). Hash routing needs no server configuration and keeps
 * shared links working behind any static host. The filter state lives in the `f` parameter (see filters/model.ts).
 */
import { create } from 'zustand';

/** Every page of the app. */
export const ROUTES = [
  { path: '/', label: 'Home', key: 'h' },
  { path: '/explore', label: 'Explore', key: 'e' },
  { path: '/dashboards', label: 'Dashboards', key: 'd' },
  { path: '/reports', label: 'Reports', key: 'r' },
  { path: '/checks', label: 'Checks', key: 'c' },
  { path: '/reconcile', label: 'Reconcile', key: 'o' },
  { path: '/insights', label: 'Insights', key: 'i' },
  { path: '/rebalancing', label: 'Rebalancing', key: 'b' },
  { path: '/data', label: 'Data', key: 'a' },
  { path: '/templates', label: 'Templates', key: 't' },
  { path: '/settings', label: 'Settings', key: 's' },
  { path: '/help', label: 'Help', key: '?' },
] as const;

export type RoutePath = (typeof ROUTES)[number]['path'];

/** Parsed location. */
export interface Location {
  path: string;
  params: Record<string, string>;
}

/** Parses a hash (`#/explore?f=abc`) into a location. */
export function parseHash(hash: string): Location {
  const h = hash.startsWith('#') ? hash.slice(1) : hash;
  const [rawPath = '', query = ''] = h.split('?', 2);
  const path = rawPath.startsWith('/') ? rawPath : `/${rawPath}`;
  const params: Record<string, string> = {};
  new URLSearchParams(query).forEach((v, k) => {
    params[k] = v;
  });
  return { path: path === '' ? '/' : path, params };
}

/** Formats a location as a hash. Empty parameters are dropped; keys are sorted for stable URLs. */
export function formatHash(loc: Location): string {
  const qs = new URLSearchParams();
  for (const k of Object.keys(loc.params).sort()) {
    const v = loc.params[k];
    if (v !== undefined && v !== '') qs.set(k, v);
  }
  const q = qs.toString();
  return `#${loc.path}${q ? `?${q}` : ''}`;
}

interface RouterState extends Location {
  /** Go to a page, optionally changing parameters (merged into the current ones unless `replaceParams`). */
  navigate(path: string, params?: Record<string, string | undefined>, opts?: { replace?: boolean; replaceParams?: boolean }): void;
  /** Change parameters on the current page without adding a history entry. */
  setParams(params: Record<string, string | undefined>): void;
}

function currentLocation(): Location {
  return typeof window === 'undefined' ? { path: '/', params: {} } : parseHash(window.location.hash);
}

function writeLocation(loc: Location, replace: boolean): void {
  if (typeof window === 'undefined') return;
  const hash = formatHash(loc);
  if (window.location.hash === hash) return;
  const url = `${window.location.pathname}${window.location.search}${hash}`;
  if (replace) window.history.replaceState(null, '', url);
  else window.history.pushState(null, '', url);
}

function mergeParams(base: Record<string, string>, patch: Record<string, string | undefined>): Record<string, string> {
  const out = { ...base };
  for (const [k, v] of Object.entries(patch)) {
    if (v === undefined || v === '') delete out[k];
    else out[k] = v;
  }
  return out;
}

export const useRouter = create<RouterState>((set, get) => ({
  ...currentLocation(),
  navigate(path, params = {}, opts = {}) {
    const base = opts.replaceParams ? {} : get().params;
    const loc = { path, params: mergeParams(base, params) };
    writeLocation(loc, !!opts.replace);
    set(loc);
  },
  setParams(params) {
    const loc = { path: get().path, params: mergeParams(get().params, params) };
    writeLocation(loc, true);
    set(loc);
  },
}));

/** Keeps the store in sync with back/forward navigation and typed URLs. */
export function initRouter(): () => void {
  const onChange = (): void => {
    const loc = currentLocation();
    const s = useRouter.getState();
    if (formatHash(loc) !== formatHash(s)) useRouter.setState(loc);
  };
  window.addEventListener('hashchange', onChange);
  window.addEventListener('popstate', onChange);
  return () => {
    window.removeEventListener('hashchange', onChange);
    window.removeEventListener('popstate', onChange);
  };
}
