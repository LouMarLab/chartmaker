/**
 * Per-viewer chart interaction preferences (kept in localStorage; a convenience, never data):
 * - what a brush (drag across a week axis) does: filter the global week range, or zoom the chart;
 * - whether the mouse wheel zooms only while the chart has focus / Ctrl is held (default), or never;
 * - "Don't rely on colour alone" (IA-15): every chart without its own setting gives each series a pattern, dash and
 *   marker shape (default off).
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
  distinctPatterns: boolean;
}

const DEFAULTS: Stored = { brushAction: 'filter', wheelZoom: 'focus-or-modifier', distinctPatterns: false };

function read(): Stored {
  try {
    const raw = globalThis.localStorage?.getItem(KEY);
    if (!raw) return DEFAULTS;
    const v = JSON.parse(raw) as Partial<Stored>;
    return {
      brushAction: v.brushAction === 'zoom' ? 'zoom' : 'filter',
      wheelZoom: v.wheelZoom === 'never' ? 'never' : 'focus-or-modifier',
      distinctPatterns: v.distinctPatterns === true,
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
  setDistinctPatterns(on: boolean): void;
}

/** Chart interaction preferences. */
export const useChartPrefs = create<ChartPrefs>((set, get) => {
  const save = (patch: Partial<Stored>): void => {
    set(patch);
    const s = get();
    write({ brushAction: s.brushAction, wheelZoom: s.wheelZoom, distinctPatterns: s.distinctPatterns });
  };
  return {
    ...read(),
    setBrushAction: (brushAction) => save({ brushAction }),
    setWheelZoom: (wheelZoom) => save({ wheelZoom }),
    setDistinctPatterns: (distinctPatterns) => save({ distinctPatterns }),
  };
});
