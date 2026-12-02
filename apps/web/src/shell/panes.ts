/**
 * Side-pane layout (CM-17). The filter pane and the inspector dock beside the canvas only while the canvas keeps at
 * least {@link MIN_CANVAS} px; otherwise they collapse to a rail – the inspector first, then the filter pane – and
 * opening a collapsed pane shows it as an overlay drawer over the canvas instead of squeezing it. A pane the user
 * collapsed stays collapsed at any width (remembered per viewer); the user's "open" returns a pane to automatic.
 * A page whose main settings live in the inspector (Explore) gives the inspector priority: when only one pane fits,
 * the inspector docks and the filter pane collapses to its rail (A-114).
 */

/** Docked pane width and collapsed rail width (px), as in app.css. */
export const PANE_W = 300;
export const RAIL_W = 48;
/** Narrowest canvas (px) the panes leave beside them before they collapse. */
export const MIN_CANVAS = 720;

/** The user's choice for a pane: automatic, or explicitly collapsed. */
export type PanePref = 'auto' | 'collapsed';
/** How a pane is shown. */
export type PaneMode = 'docked' | 'collapsed' | 'overlay';
/** The two panes. */
export type PaneId = 'filters' | 'inspector';

/**
 * Which panes dock at `width` (the workspace width; 0 = not measured = wide). `first` is the pane that keeps its
 * place when only one fits (default the filter pane; Explore passes the inspector).
 */
export function dockedPanes(width: number, prefs: Record<PaneId, PanePref>, first: PaneId = 'filters'): Record<PaneId, boolean> {
  const w = width > 0 ? width : Number.POSITIVE_INFINITY;
  const second: PaneId = first === 'filters' ? 'inspector' : 'filters';
  const a = prefs[first] === 'auto' && w - PANE_W - RAIL_W >= MIN_CANVAS;
  const b = prefs[second] === 'auto' && w - (a ? PANE_W : RAIL_W) - PANE_W >= MIN_CANVAS;
  return first === 'filters' ? { filters: a, inspector: b } : { filters: b, inspector: a };
}

/** Mode of each pane given the width, the user's choices, the open overlay and the pane with priority. */
export function paneModes(width: number, prefs: Record<PaneId, PanePref>, overlay: PaneId | null, first: PaneId = 'filters'): Record<PaneId, PaneMode> {
  const docked = dockedPanes(width, prefs, first);
  const mode = (p: PaneId): PaneMode => (docked[p] ? 'docked' : overlay === p ? 'overlay' : 'collapsed');
  return { filters: mode('filters'), inspector: mode('inspector') };
}

/**
 * The result of the pane's toggle button (or `[` / `]`): docked → collapsed (remembered); overlay → closed;
 * collapsed → docked when there is room once the user's "collapsed" is lifted, else opened as an overlay.
 */
export function togglePane(p: PaneId, width: number, prefs: Record<PaneId, PanePref>, overlay: PaneId | null, first: PaneId = 'filters'): { prefs: Record<PaneId, PanePref>; overlay: PaneId | null } {
  const mode = paneModes(width, prefs, overlay, first)[p];
  if (mode === 'docked') return { prefs: { ...prefs, [p]: 'collapsed' }, overlay };
  if (mode === 'overlay') return { prefs, overlay: null };
  const next = { ...prefs, [p]: 'auto' as const };
  return dockedPanes(width, next, first)[p] ? { prefs: next, overlay: overlay === p ? null : overlay } : { prefs: next, overlay: p };
}
