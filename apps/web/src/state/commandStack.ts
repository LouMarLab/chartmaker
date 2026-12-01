/**
 * Generic undo/redo command stack. Every editable document in the app (chart builder spec, dashboard, report
 * layout, scenario levers) is changed through commands so every change can be undone.
 *
 * A command transforms an immutable state into a new one and knows how to reverse it. `snapshotCommand` builds the
 * common case (replace with a new value, undo restores the previous value). Consecutive commands with the same
 * `mergeKey` (e.g. dragging a slider or typing in a title) coalesce into one undo step.
 */

/** A reversible change of a state `S`. */
export interface Command<S> {
  /** Label shown in the undo/redo tooltips ("Change chart type"). */
  label: string;
  /** Applies the change. Must not mutate `state`. */
  apply(state: S): S;
  /** Reverts the change. Must not mutate `state`. */
  revert(state: S): S;
  /** Consecutive commands with the same key merge into one undo step. */
  mergeKey?: string;
}

/** Builds a command that replaces the state with `next(state)` and undoes to the state before. */
export function snapshotCommand<S>(label: string, next: (s: S) => S, mergeKey?: string): Command<S> {
  let before: S | undefined;
  let after: S | undefined;
  const cmd: Command<S> = {
    label,
    apply(state) {
      before = state;
      after = next(state);
      return after;
    },
    revert() {
      return before as S;
    },
  };
  if (mergeKey !== undefined) cmd.mergeKey = mergeKey;
  return cmd;
}

/** Undo/redo stack over a value of type `S`. */
export class CommandStack<S> {
  private undoStack: Command<S>[] = [];
  private redoStack: Command<S>[] = [];
  private lastMergeAt = 0;

  /**
   * @param limit maximum undo depth.
   * @param mergeWindowMs commands with equal `mergeKey` within this window coalesce.
   * @param now clock used for merging (injectable for tests).
   */
  constructor(
    private readonly limit = 200,
    private readonly mergeWindowMs = 800,
    private readonly now: () => number = () => Date.now(),
  ) {}

  /** Applies a command and records it. Clears the redo stack. */
  execute(state: S, cmd: Command<S>): S {
    const next = cmd.apply(state);
    const top = this.undoStack[this.undoStack.length - 1];
    const t = this.now();
    if (top && cmd.mergeKey !== undefined && top.mergeKey === cmd.mergeKey && t - this.lastMergeAt <= this.mergeWindowMs) {
      // Coalesce: keep the first command's "before", adopt the latest "after".
      // Re-applying the merged command after an undo reproduces the latest state.
      const first = top;
      const merged: Command<S> = {
        label: first.label,
        apply: () => next,
        revert: (s) => first.revert(s),
      };
      if (first.mergeKey !== undefined) merged.mergeKey = first.mergeKey;
      this.undoStack[this.undoStack.length - 1] = merged;
    } else {
      this.undoStack.push(cmd);
      if (this.undoStack.length > this.limit) this.undoStack.shift();
    }
    this.lastMergeAt = t;
    this.redoStack = [];
    return next;
  }

  /** Undoes the last command (returns the state unchanged when there is nothing to undo). */
  undo(state: S): S {
    const cmd = this.undoStack.pop();
    if (!cmd) return state;
    this.redoStack.push(cmd);
    this.lastMergeAt = 0;
    return cmd.revert(state);
  }

  /** Re-applies the last undone command. */
  redo(state: S): S {
    const cmd = this.redoStack.pop();
    if (!cmd) return state;
    this.undoStack.push(cmd);
    this.lastMergeAt = 0;
    return cmd.apply(state);
  }

  get canUndo(): boolean {
    return this.undoStack.length > 0;
  }

  get canRedo(): boolean {
    return this.redoStack.length > 0;
  }

  /** Label of the command `undo` would revert. */
  get undoLabel(): string | undefined {
    return this.undoStack[this.undoStack.length - 1]?.label;
  }

  /** Label of the command `redo` would re-apply. */
  get redoLabel(): string | undefined {
    return this.redoStack[this.redoStack.length - 1]?.label;
  }

  /** Forgets the history (e.g. after loading a saved definition). */
  clear(): void {
    this.undoStack = [];
    this.redoStack = [];
    this.lastMergeAt = 0;
  }
}

/** State slice for zustand stores that hold an undoable document. */
export interface UndoableSlice {
  canUndo: boolean;
  canRedo: boolean;
  undoLabel?: string;
  redoLabel?: string;
}

/** Reads the stack flags for a store update. */
export function stackFlags<S>(stack: CommandStack<S>): UndoableSlice {
  return {
    canUndo: stack.canUndo,
    canRedo: stack.canRedo,
    undoLabel: stack.undoLabel,
    redoLabel: stack.redoLabel,
  };
}
