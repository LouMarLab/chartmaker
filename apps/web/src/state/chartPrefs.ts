/**
 * Per-viewer chart interaction preferences (kept in localStorage; a convenience, never data):
 * - what a brush (drag across a week axis) does: filter the global week range, or zoom the chart;
 * - whether the mouse wheel zooms only while the chart has focus / Ctrl is held (default), or never.
 */
import { create } from 'zustand';

/** What a brush on a week axis does. */
export type BrushAction = 'filter' | 'zoom';
/** When the wheel zooms a chart. */
export type WheelZoom = 'focus-or-modifier' | 'never';

const KEY = 'chartmaker.chartPrefs';

interface Stored {
  brushAction: BrushAction;
  wheelZoom: WheelZoom;
}

const DEFAULTS: Stored = { brushAction: 'filter', wheelZoom: 'focus-or-modifier' };

function read(): Stored {
  try {
    const raw = globalThis.localStorage?.getItem(KEY);
    if (!raw) return DEFAULTS;
    const v = JSON.parse(raw) as Partial<Stored>;
    return {
      brushAction: v.brushAction === 'zoom' ? 'zoom' : 'filter',
      wheelZoom: v.wheelZoom === 'never' ? 'never' : 'focus-or-modifier',
    };
  } catch {
    return DEFAULTS;
  }
}

function write(v: Stored): void {
  try {
    globalThis.localStorage?.setItem(KEY, JSON.stringify(v));
  } catch {
    // Storage disabled: the preference lasts for this session.
  }
}

interface ChartPrefs extends Stored {
  setBrushAction(a: BrushAction): void;
  setWheelZoom(w: WheelZoom): void;
}

/** Chart interaction preferences. */
export const useChartPrefs = create<ChartPrefs>((set, get) => ({
  ...read(),
  setBrushAction: (brushAction) => {
    set({ brushAction });
    write({ brushAction, wheelZoom: get().wheelZoom });
  },
  setWheelZoom: (wheelZoom) => {
    set({ wheelZoom });
    write({ brushAction: get().brushAction, wheelZoom });
  },
}));
