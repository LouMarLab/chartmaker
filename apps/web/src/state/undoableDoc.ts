/**
 * Factory for zustand stores holding one undoable document (dashboard, report layout, scenario levers), plus the
 * identity of the saved definition it was loaded from.
 */
import { create, type StoreApi, type UseBoundStore } from 'zustand';
import { CommandStack, snapshotCommand, stackFlags, type UndoableSlice } from './commandStack';

/** Saved definition identity. */
export interface SavedRef {
  id: string;
  version: number;
  name: string;
}

export interface UndoableDoc<T> extends UndoableSlice {
  doc: T;
  saved: SavedRef | null;
  dirty: boolean;
  apply(label: string, fn: (d: T) => T, mergeKey?: string): void;
  undo(): void;
  redo(): void;
  load(doc: T, saved?: SavedRef | null): void;
  markSaved(saved: SavedRef): void;
}

/** Creates an undoable document store. */
export function createUndoableDoc<T>(initial: () => T): UseBoundStore<StoreApi<UndoableDoc<T>>> {
  const stack = new CommandStack<T>();
  return create<UndoableDoc<T>>((set, get) => ({
    doc: initial(),
    saved: null,
    dirty: false,
    ...stackFlags(stack),
    apply(label, fn, mergeKey) {
      const doc = stack.execute(get().doc, snapshotCommand(label, fn, mergeKey));
      set({ doc, dirty: true, ...stackFlags(stack) });
    },
    undo() {
      if (!stack.canUndo) return;
      set({ doc: stack.undo(get().doc), dirty: true, ...stackFlags(stack) });
    },
    redo() {
      if (!stack.canRedo) return;
      set({ doc: stack.redo(get().doc), dirty: true, ...stackFlags(stack) });
    },
    load(doc, saved = null) {
      stack.clear();
      set({ doc, saved, dirty: false, ...stackFlags(stack) });
    },
    markSaved(saved) {
      set({ saved, dirty: false });
    },
  }));
}
