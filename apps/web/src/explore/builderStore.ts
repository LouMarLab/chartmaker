/**
 * Chart-builder store. Every change goes through the generic command stack, so it can be undone; style can be
 * copied and pasted between charts, and the format painter applies a copied style to the next chart clicked.
 */
import { create } from 'zustand';
import type { ChartStyleSpec } from '@chartmaker/contracts';
import { CommandStack, snapshotCommand, stackFlags, type UndoableSlice } from '../state/commandStack';
import { emptySpec, type BuilderSpec } from './model';

/** The chart instance id used for pinned filters on the Explore page. */
export const EXPLORE_CHART_ID = 'explore';

interface Saved {
  id: string;
  version: number;
  name: string;
}

interface BuilderState extends UndoableSlice {
  spec: BuilderSpec;
  saved: Saved | null;
  dirty: boolean;
  /** Copied style (copy/paste style, format painter). Shared app-wide. */
  styleClipboard: ChartStyleSpec | null;
  /** Format painter armed: the next chart clicked receives the clipboard style. */
  painterActive: boolean;
  apply(label: string, fn: (s: BuilderSpec) => BuilderSpec, mergeKey?: string): void;
  undo(): void;
  redo(): void;
  /** Loads a spec (new chart, preset or saved definition) and clears the history. */
  load(spec: BuilderSpec, saved?: Saved | null): void;
  markSaved(saved: Saved): void;
  copyStyle(from?: ChartStyleSpec): void;
  /** Pastes the copied style onto the current chart (undoable). */
  pasteStyle(): void;
  setPainter(active: boolean): void;
  /** Format-painter hook: returns the style to apply to a target chart and disarms the painter. */
  takePaint(): ChartStyleSpec | null;
}

const stack = new CommandStack<BuilderSpec>();

/** Exposed for tests. */
export function builderStack(): CommandStack<BuilderSpec> {
  return stack;
}

export const useBuilder = create<BuilderState>((set, get) => ({
  spec: emptySpec(),
  saved: null,
  dirty: false,
  styleClipboard: null,
  painterActive: false,
  ...stackFlags(stack),
  apply(label, fn, mergeKey) {
    const spec = stack.execute(get().spec, snapshotCommand(label, fn, mergeKey));
    set({ spec, dirty: true, ...stackFlags(stack) });
  },
  undo() {
    if (!stack.canUndo) return;
    set({ spec: stack.undo(get().spec), dirty: true, ...stackFlags(stack) });
  },
  redo() {
    if (!stack.canRedo) return;
    set({ spec: stack.redo(get().spec), dirty: true, ...stackFlags(stack) });
  },
  load(spec, saved = null) {
    stack.clear();
    set({ spec, saved, dirty: false, ...stackFlags(stack) });
  },
  markSaved(saved) {
    set({ saved, dirty: false });
  },
  copyStyle(from) {
    set({ styleClipboard: structuredClone(from ?? get().spec.style) });
  },
  pasteStyle() {
    const style = get().styleClipboard;
    if (!style) return;
    get().apply('Paste style', (s) => ({ ...s, style: structuredClone(style) }));
  },
  setPainter(active) {
    set({ painterActive: active && !!get().styleClipboard });
  },
  takePaint() {
    if (!get().painterActive) return null;
    set({ painterActive: false });
    return get().styleClipboard ? structuredClone(get().styleClipboard) : null;
  },
}));
