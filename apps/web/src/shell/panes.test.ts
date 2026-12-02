import { beforeEach, describe, expect, it } from 'vitest';
import { dockedPanes, paneModes, togglePane, type PaneId, type PanePref } from './panes';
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

describe('pane shortcuts', () => {
  beforeEach(() => useShell.setState({ panePrefs: { ...auto }, paneOverlay: null, workspaceWidth: 1206 }));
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
