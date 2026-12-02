/**
 * Chart-builder store. Every change goes through the generic command stack, so it can be undone (inspector edits
 * carry the inspector's description); the selected element's style can be copied and pasted between charts
 * (`@chartmaker/inspector` copyStyle/pasteStyle), and the format painter applies it to the next chart clicked.
 */
import { trackDirty } from '../state/unsavedWork';
import { create } from 'zustand';
import { copyStyle as copyElementStyle, pasteStyle as pasteElementStyle, type CopiedStyle, type ElementSelection } from '@chartmaker/inspector';
import { overridesFor, toChartSpec } from './chartSpec';
import { CommandStack, snapshotCommand, stackFlags, type UndoableSlice } from '../state/commandStack';
import { emptySpec, withAutoTitle, type BuilderSpec } from './model';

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
  /** Element selected for the inspector (chart area until a mark is clicked). */
  selection: ElementSelection;
  setSelection(sel: ElementSelection): void;
  /** Copied element style (copy/paste style, format painter). Shared app-wide. */
  styleClipboard: CopiedStyle | null;
  /** Format painter armed: the next chart clicked receives the clipboard style. */
  painterActive: boolean;
  apply(label: string, fn: (s: BuilderSpec) => BuilderSpec, mergeKey?: string): void;
  undo(): void;
  redo(): void;
  /** Loads a spec (new chart, preset or saved definition) and clears the history. */
  load(spec: BuilderSpec, saved?: Saved | null): void;
  markSaved(saved: Saved): void;
  /** Copies the style of the selected element. */
  copyStyle(): void;
  /** Pastes the copied style onto the selected element of the current chart (undoable). */
  pasteStyle(): void;
  setPainter(active: boolean): void;
  /** Format-painter hook: returns the style to apply to a target chart and disarms the painter. */
  takePaint(): CopiedStyle | null;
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
  selection: { element: 'chartArea' },
  setSelection: (selection) => set({ selection }),
  painterActive: false,
  ...stackFlags(stack),
  apply(label, fn, mergeKey) {
    // An automatic title follows the chart type and fields (QA CM-13); a typed title is kept.
    const spec = stack.execute(get().spec, snapshotCommand(label, (s) => withAutoTitle(s, fn(s)), mergeKey));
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
    set({ spec, saved, dirty: false, selection: { element: 'chartArea' }, ...stackFlags(stack) });
  },
  markSaved(saved) {
    set({ saved, dirty: false });
  },
  copyStyle() {
    set({ styleClipboard: copyElementStyle(toChartSpec(get().spec), get().selection) });
  },
  pasteStyle() {
    const style = get().styleClipboard;
    if (!style) return;
    const sel = get().selection;
    get().apply('Paste style', (s) => {
      const next = pasteElementStyle(toChartSpec(s), sel, style);
      const overrides = overridesFor(s, next);
      const out = { ...s };
      if (overrides) out.overrides = overrides;
      else delete out.overrides;
      return out;
    });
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

// Unsaved-work flag follows the store, not the mounted page (m9).
trackDirty({ explore: useBuilder });
