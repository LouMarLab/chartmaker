/**
 * Theme and motion preference. First visit follows the OS (`prefers-color-scheme`); the header toggle stores an
 * explicit choice in localStorage (and, via the preferences definition, on the server when reachable).
 */
import { create } from 'zustand';

export type ThemePreference = 'light' | 'dark' | 'system';
export type MotionPreference = 'system' | 'reduce' | 'full';

const THEME_KEY = 'chartmaker.theme';
const MOTION_KEY = 'chartmaker.motion';

function readStorage(key: string): string | null {
  try {
    return globalThis.localStorage?.getItem(key) ?? null;
  } catch {
    return null;
  }
}

function writeStorage(key: string, value: string): void {
  try {
    globalThis.localStorage?.setItem(key, value);
  } catch {
    // Storage can be disabled (private mode); the preference then lasts for the session only.
  }
}

/** OS colour scheme. */
export function systemScheme(): 'light' | 'dark' {
  return typeof window !== 'undefined' && window.matchMedia?.('(prefers-color-scheme: dark)').matches
    ? 'dark'
    : 'light';
}

/** Resolves a preference to the scheme in effect. */
export function resolveScheme(pref: ThemePreference): 'light' | 'dark' {
  return pref === 'system' ? systemScheme() : pref;
}

function applyToDocument(pref: ThemePreference, motion: MotionPreference): void {
  if (typeof document === 'undefined') return;
  const root = document.documentElement;
  if (pref === 'system') root.removeAttribute('data-theme');
  else root.setAttribute('data-theme', pref);
  if (motion === 'system') root.removeAttribute('data-motion');
  else root.setAttribute('data-motion', motion);
}

interface ThemeState {
  preference: ThemePreference;
  motion: MotionPreference;
  /** Scheme in effect. */
  scheme: 'light' | 'dark';
  setPreference(pref: ThemePreference): void;
  setMotion(motion: MotionPreference): void;
  /** Flips between light and dark (stores an explicit choice). */
  toggle(): void;
}

const initialPref = ((): ThemePreference => {
  const v = readStorage(THEME_KEY);
  return v === 'light' || v === 'dark' || v === 'system' ? v : 'system';
})();
const initialMotion = ((): MotionPreference => {
  const v = readStorage(MOTION_KEY);
  return v === 'reduce' || v === 'full' || v === 'system' ? v : 'system';
})();

export const useThemeStore = create<ThemeState>((set, get) => ({
  preference: initialPref,
  motion: initialMotion,
  scheme: resolveScheme(initialPref),
  setPreference(pref) {
    writeStorage(THEME_KEY, pref);
    applyToDocument(pref, get().motion);
    set({ preference: pref, scheme: resolveScheme(pref) });
  },
  setMotion(motion) {
    writeStorage(MOTION_KEY, motion);
    applyToDocument(get().preference, motion);
    set({ motion });
  },
  toggle() {
    get().setPreference(get().scheme === 'dark' ? 'light' : 'dark');
  },
}));

/** Applies the stored preference to `<html>` and follows OS changes while the preference is `system`. */
export function initTheme(): void {
  const { preference, motion } = useThemeStore.getState();
  applyToDocument(preference, motion);
  if (typeof window === 'undefined' || !window.matchMedia) return;
  window.matchMedia('(prefers-color-scheme: dark)').addEventListener?.('change', () => {
    const s = useThemeStore.getState();
    if (s.preference === 'system') useThemeStore.setState({ scheme: systemScheme() });
  });
}

/** True when animations should be skipped. */
export function prefersReducedMotion(): boolean {
  const m = useThemeStore.getState().motion;
  if (m !== 'system') return m === 'reduce';
  return typeof window !== 'undefined' && !!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
}
