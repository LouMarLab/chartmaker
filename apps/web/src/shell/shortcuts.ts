/**
 * Keyboard shortcuts: one registry used by the global handler and the cheat sheet (`?`). Page-level undo/redo and
 * save are routed to whichever page registered a handler (`useCommandShortcuts`).
 */
import { useEffect } from 'react';
import { create } from 'zustand';
import { ROUTES, useRouter } from '../router/router';
import { useThemeStore } from '../theme/themeStore';
import { paneModes, togglePane, type PaneId, type PaneMode, type PanePref } from './panes';

/** A shortcut entry for the cheat sheet. */
export interface ShortcutInfo {
  keys: string;
  description: string;
  group: 'Navigation' | 'Panels' | 'Editing' | 'General';
}

export const SHORTCUTS: readonly ShortcutInfo[] = [
  { keys: '?', description: 'Show keyboard shortcuts', group: 'General' },
  { keys: 't', description: 'Toggle light / dark theme', group: 'General' },
  { keys: 'u', description: 'Upload files', group: 'General' },
  { keys: '/', description: 'Search in the filter panel', group: 'Panels' },
  { keys: '[', description: 'Collapse / expand the filter panel', group: 'Panels' },
  { keys: ']', description: 'Collapse / expand the inspector', group: 'Panels' },
  { keys: 'Ctrl+Z', description: 'Undo', group: 'Editing' },
  { keys: 'Ctrl+Shift+Z / Ctrl+Y', description: 'Redo', group: 'Editing' },
  { keys: 'Ctrl+S', description: 'Save the current chart, dashboard, report or scenario', group: 'Editing' },
  { keys: 'Ctrl+Alt+C', description: 'Copy chart style', group: 'Editing' },
  { keys: 'Ctrl+Alt+V', description: 'Paste chart style', group: 'Editing' },
  ...ROUTES.filter((r) => r.key !== '?').map((r) => ({ keys: `g then ${r.key}`, description: `Go to ${r.label}`, group: 'Navigation' as const })),
];

/** Handlers a page can register for editing shortcuts. */
export interface CommandHandlers {
  undo?(): void;
  redo?(): void;
  save?(): void;
  copyStyle?(): void;
  pasteStyle?(): void;
}

interface ShellUi {
  /** The user's choice per pane (remembered per viewer): automatic, or collapsed. */
  panePrefs: Record<PaneId, PanePref>;
  /** The pane open as an overlay drawer (at most one). */
  paneOverlay: PaneId | null;
  /** Workspace width (px) the pane layout is computed for; 0 = not measured. */
  workspaceWidth: number;
  /** The pane that docks first when only one fits (the page sets it; default the filter pane). */
  panePriority: PaneId;
  shortcutsOpen: boolean;
  uploadRequested: number;
  searchRequested: number;
  handlers: CommandHandlers;
  toggleFilters(): void;
  toggleInspector(): void;
  /** Closes the overlay drawer, if any. Returns true when one was open. */
  closeOverlay(): boolean;
  setWorkspaceWidth(width: number): void;
  setShortcutsOpen(open: boolean): void;
  requestUpload(): void;
  requestSearch(): void;
  setHandlers(h: CommandHandlers): void;
  setPanePriority(p: PaneId): void;
}

const readBool = (k: string): boolean => {
  try {
    return globalThis.localStorage?.getItem(k) === '1';
  } catch {
    return false;
  }
};
const writeBool = (k: string, v: boolean): void => {
  try {
    globalThis.localStorage?.setItem(k, v ? '1' : '0');
  } catch {
    // ignore
  }
};

const PREF_KEYS: Record<PaneId, string> = { filters: 'chartmaker.filtersCollapsed', inspector: 'chartmaker.inspectorCollapsed' };

export const useShell = create<ShellUi>((set, get) => {
  const toggle = (p: PaneId): void => {
    const { panePrefs, paneOverlay, workspaceWidth, panePriority } = get();
    const next = togglePane(p, workspaceWidth, panePrefs, paneOverlay, panePriority);
    for (const id of ['filters', 'inspector'] as const) if (next.prefs[id] !== panePrefs[id]) writeBool(PREF_KEYS[id], next.prefs[id] === 'collapsed');
    set({ panePrefs: next.prefs, paneOverlay: next.overlay });
  };
  return {
    panePrefs: { filters: readBool(PREF_KEYS.filters) ? 'collapsed' : 'auto', inspector: readBool(PREF_KEYS.inspector) ? 'collapsed' : 'auto' },
    paneOverlay: null,
    workspaceWidth: 0,
    panePriority: 'filters',
    shortcutsOpen: false,
    uploadRequested: 0,
    searchRequested: 0,
    handlers: {},
    toggleFilters: () => toggle('filters'),
    toggleInspector: () => toggle('inspector'),
    closeOverlay() {
      if (!get().paneOverlay) return false;
      set({ paneOverlay: null });
      return true;
    },
    setWorkspaceWidth(width) {
      if (width !== get().workspaceWidth) set({ workspaceWidth: width });
    },
    setShortcutsOpen: (open) => set({ shortcutsOpen: open }),
    requestUpload: () => set({ uploadRequested: get().uploadRequested + 1 }),
    requestSearch: () => {
      if (paneModeOf('filters') === 'collapsed') toggle('filters');
      set({ searchRequested: get().searchRequested + 1 });
    },
    setHandlers: (handlers) => set({ handlers }),
    setPanePriority(p) {
      if (p !== get().panePriority) set({ panePriority: p, paneOverlay: null });
    },
  };
});

/** Current mode of a pane (docked, collapsed rail, or overlay drawer). */
export function paneModeOf(p: PaneId, s: Pick<ShellUi, 'workspaceWidth' | 'panePrefs' | 'paneOverlay'> & Partial<Pick<ShellUi, 'panePriority'>> = useShell.getState()): PaneMode {
  return paneModes(s.workspaceWidth, s.panePrefs, s.paneOverlay, s.panePriority ?? 'filters')[p];
}

/** Gives `p` priority in the pane layout while the calling page is mounted (Explore: the inspector, A-114). */
export function usePanePriority(p: PaneId): void {
  useEffect(() => {
    useShell.getState().setPanePriority(p);
    return () => useShell.getState().setPanePriority('filters');
  }, [p]);
}

/** Subscribes to a pane's mode. */
export function usePaneMode(p: PaneId): PaneMode {
  return useShell((s) => paneModeOf(p, s));
}

/** Registers editing handlers while the calling page is mounted. */
export function useCommandShortcuts(handlers: CommandHandlers): void {
  useEffect(() => {
    useShell.getState().setHandlers(handlers);
    return () => {
      if (useShell.getState().handlers === handlers) useShell.getState().setHandlers({});
    };
  }, [handlers]);
}

function isTyping(target: EventTarget | null): boolean {
  const el = target as HTMLElement | null;
  if (!el) return false;
  const tag = el.tagName;
  return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || el.isContentEditable;
}

/** Handles one keydown; returns true when it was consumed. Exported for tests. */
export function handleShortcut(e: Pick<KeyboardEvent, 'key' | 'ctrlKey' | 'metaKey' | 'shiftKey' | 'altKey' | 'target'>, pending: { g: boolean }): boolean {
  const shell = useShell.getState();
  const mod = e.ctrlKey || e.metaKey;
  const key = e.key.length === 1 ? e.key.toLowerCase() : e.key;
  if (mod && !e.altKey) {
    if (key === 'z' && !e.shiftKey && shell.handlers.undo) return shell.handlers.undo(), true;
    if (((key === 'z' && e.shiftKey) || key === 'y') && shell.handlers.redo) return shell.handlers.redo(), true;
    if (key === 's' && shell.handlers.save) return shell.handlers.save(), true;
    return false;
  }
  if (mod && e.altKey) {
    if (key === 'c' && shell.handlers.copyStyle) return shell.handlers.copyStyle(), true;
    if (key === 'v' && shell.handlers.pasteStyle) return shell.handlers.pasteStyle(), true;
    return false;
  }
  if (e.key === 'Escape' && shell.closeOverlay()) return true;
  if (e.altKey || isTyping(e.target)) return false;
  if (pending.g) {
    pending.g = false;
    const route = ROUTES.find((r) => r.key === key);
    if (route) {
      useRouter.getState().navigate(route.path);
      return true;
    }
    return false;
  }
  switch (e.key) {
    case '?':
      shell.setShortcutsOpen(true);
      return true;
    case 'g':
      pending.g = true;
      setTimeout(() => (pending.g = false), 1200);
      return true;
    case 't':
      useThemeStore.getState().toggle();
      return true;
    case 'u':
      shell.requestUpload();
      return true;
    case '/':
      shell.requestSearch();
      return true;
    case '[':
      shell.toggleFilters();
      return true;
    case ']':
      shell.toggleInspector();
      return true;
  }
  return false;
}

/** Installs the global keyboard handler. */
export function useGlobalShortcuts(): void {
  useEffect(() => {
    const pending = { g: false };
    const onKey = (e: KeyboardEvent): void => {
      if (e.defaultPrevented) return;
      if (document.querySelector('[role="dialog"]') && !(e.ctrlKey || e.metaKey)) return; // dialogs own the keyboard
      if (handleShortcut(e, pending)) e.preventDefault();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);
}
