import { beforeEach, describe, expect, it } from 'vitest';
import { dockedPanes, MIN_CANVAS, PANE_W, paneModes, RAIL_W, togglePane, type PaneId, type PanePref } from './panes';
import { handleShortcut, paneModeOf, useShell } from './shortcuts';

const auto: Record<PaneId, PanePref> = { filters: 'auto', inspector: 'auto' };

describe('pane layout (CM-17)', () => {
  it('docks both panes on a wide screen, collapses the inspector first, then the filters', () => {
    expect(dockedPanes(1440, auto)).toEqual({ filters: true, inspector: true });
    expect(dockedPanes(1206, auto)).toEqual({ filters: true, inspector: false });
    expect(dockedPanes(900, auto)).toEqual({ filters: false, inspector: false });
    expect(dockedPanes(0, auto)).toEqual({ filters: true, inspector: true }); // not measured yet
  });

  it('keeps an explicitly collapsed pane collapsed at any width', () => {
    expect(dockedPanes(1920, { filters: 'collapsed', inspector: 'auto' })).toEqual({ filters: false, inspector: true });
  });

  it('opens an auto-collapsed pane as an overlay, closes it again, and remembers an explicit collapse', () => {
    // 1206 px: the inspector is a rail; opening it gives a drawer over the canvas, not a squeeze.
    let st = togglePane('inspector', 1206, auto, null);
    expect(st).toEqual({ prefs: auto, overlay: 'inspector' });
    expect(paneModes(1206, st.prefs, st.overlay)).toEqual({ filters: 'docked', inspector: 'overlay' });
    st = togglePane('inspector', 1206, st.prefs, st.overlay);
    expect(st.overlay).toBeNull();
    // Collapsing the docked filter pane is remembered; opening it again docks it where there is room.
    st = togglePane('filters', 1206, auto, null);
    expect(st.prefs.filters).toBe('collapsed');
    expect(paneModes(1440, st.prefs, null).filters).toBe('collapsed');
    st = togglePane('filters', 1440, st.prefs, null);
    expect(st).toEqual({ prefs: auto, overlay: null });
  });
});

describe('inspector priority on Explore (A-114)', () => {
  it('docks the inspector and folds the filters to their rail when only one pane fits; the canvas keeps ≥ 720 px', () => {
    expect(dockedPanes(1206, auto, 'inspector')).toEqual({ filters: false, inspector: true });
    expect(1206 - RAIL_W - PANE_W).toBeGreaterThanOrEqual(MIN_CANVAS); // 858 px canvas
    expect(dockedPanes(1440, auto, 'inspector')).toEqual({ filters: true, inspector: true });
    expect(dockedPanes(900, auto, 'inspector')).toEqual({ filters: false, inspector: false });
    // An explicit collapse of the inspector still wins: the filters dock in its place.
    expect(dockedPanes(1206, { filters: 'auto', inspector: 'collapsed' }, 'inspector')).toEqual({ filters: true, inspector: false });
    // The filter pane then opens as a drawer.
    const st = togglePane('filters', 1206, auto, null, 'inspector');
    expect(paneModes(1206, st.prefs, st.overlay, 'inspector')).toEqual({ filters: 'overlay', inspector: 'docked' });
  });

  it('follows the page: priority is set while Explore is mounted and reset afterwards', () => {
    useShell.setState({ panePrefs: { ...auto }, paneOverlay: null, workspaceWidth: 1206, panePriority: 'filters' });
    expect(paneModeOf('inspector')).toBe('collapsed');
    useShell.getState().setPanePriority('inspector');
    expect(paneModeOf('inspector')).toBe('docked');
    expect(paneModeOf('filters')).toBe('collapsed');
    useShell.getState().setPanePriority('filters');
    expect(paneModeOf('filters')).toBe('docked');
  });
});

describe('pane shortcuts', () => {
  beforeEach(() => useShell.setState({ panePrefs: { ...auto }, paneOverlay: null, workspaceWidth: 1206, panePriority: 'filters' }));
  const key = (k: string) => ({ key: k, ctrlKey: false, metaKey: false, shiftKey: false, altKey: false, target: null });

  it('] opens the auto-collapsed inspector as an overlay and Escape closes it', () => {
    expect(paneModeOf('inspector')).toBe('collapsed');
    expect(handleShortcut(key(']'), { g: false })).toBe(true);
    expect(paneModeOf('inspector')).toBe('overlay');
    expect(handleShortcut(key('Escape'), { g: false })).toBe(true);
    expect(paneModeOf('inspector')).toBe('collapsed');
    expect(handleShortcut(key('Escape'), { g: false })).toBe(false);
  });

  it('/ opens collapsed filters for searching', () => {
    useShell.setState({ workspaceWidth: 900 });
    useShell.getState().requestSearch();
    expect(paneModeOf('filters')).toBe('overlay');
  });
});
