/**
 * Registry of unsaved work. Pages mark keys dirty (`explore`, `dashboard`, `report`, `scenario`, `mappings`); while
 * anything is dirty – or data is loaded, since uploaded data is never stored and is lost when the tab closes –
 * the browser asks before closing the tab (`beforeunload`).
 */
import { useEffect } from 'react';
import { create } from 'zustand';

interface UnsavedState {
  dirty: Record<string, boolean>;
  /** Uploaded datasets are in memory only. */
  dataLoaded: boolean;
  setDirty(key: string, dirty: boolean): void;
  setDataLoaded(loaded: boolean): void;
}

export const useUnsaved = create<UnsavedState>((set, get) => ({
  dirty: {},
  dataLoaded: false,
  setDirty(key, dirty) {
    if (!!get().dirty[key] === dirty) return;
    set({ dirty: { ...get().dirty, [key]: dirty } });
  },
  setDataLoaded(dataLoaded) {
    set({ dataLoaded });
  },
}));

/** True when closing the tab would lose something. */
export function hasUnsavedWork(s: Pick<UnsavedState, 'dirty' | 'dataLoaded'> = useUnsaved.getState()): boolean {
  return s.dataLoaded || Object.values(s.dirty).some(Boolean);
}

/**
 * Marks `key` dirty while `dirty` is true. The flag is NOT cleared on unmount: the document stores keep their edits
 * when the page is left (m9); `initUnsavedTracking` keeps the flags in step with the stores app-wide.
 */
export function useUnsavedWork(key: string, dirty: boolean): void {
  useEffect(() => {
    useUnsaved.getState().setDirty(key, dirty);
  }, [key, dirty]);
}

interface DirtyStore {
  getState(): { dirty: boolean };
  subscribe(fn: (s: { dirty: boolean }) => void): () => void;
}

/**
 * Keeps `useUnsaved` in step with document stores' `dirty` flags (m9). Each store module registers itself when it
 * is first loaded, so the flags follow the stores, not the mounted page. Returns an unsubscribe function.
 */
export function trackDirty(stores: Record<string, DirtyStore>): () => void {
  const unsubs = Object.entries(stores).map(([key, store]) => {
    useUnsaved.getState().setDirty(key, store.getState().dirty);
    return store.subscribe((s) => useUnsaved.getState().setDirty(key, s.dirty));
  });
  return () => unsubs.forEach((u) => u());
}

/** Installs the `beforeunload` guard. */
export function initBeforeUnload(): () => void {
  const handler = (e: BeforeUnloadEvent): void => {
    if (!hasUnsavedWork()) return;
    e.preventDefault();
    // Legacy browsers need returnValue set to show the prompt.
    e.returnValue = '';
  };
  window.addEventListener('beforeunload', handler);
  return () => window.removeEventListener('beforeunload', handler);
}
