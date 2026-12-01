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

/** Marks `key` dirty while `dirty` is true (and clean on unmount). */
export function useUnsavedWork(key: string, dirty: boolean): void {
  useEffect(() => {
    useUnsaved.getState().setDirty(key, dirty);
  }, [key, dirty]);
  useEffect(() => () => useUnsaved.getState().setDirty(key, false), [key]);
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
