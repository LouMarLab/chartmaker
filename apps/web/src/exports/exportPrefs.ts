/**
 * Export options (M5), remembered per viewer in localStorage (a convenience only): PNG scale and background, SVG
 * text handling, PowerPoint image vs native shapes, and the optional Excel sheets.
 */
import { create } from 'zustand';

/** Export options. */
export interface ExportOptions {
  pngScale: 1 | 2 | 3;
  /** `theme` = the chart's own background colour; `transparent` = no background. */
  pngBackground: 'theme' | 'transparent';
  /** `embed` = text stays text with the font embedded; `outline` = text converted to paths (for Office). */
  svgText: 'embed' | 'outline';
  /** `image` = each chart as a picture; `native` = editable PowerPoint shapes. */
  pptxMode: 'image' | 'native';
  /** Excel: add the chart's summary table as shown (a pivot sheet). */
  xlsxPivot: boolean;
  /** Excel: add the check register. */
  xlsxChecks: boolean;
  /** Excel: add the rebalancing scenario tables (when a scenario has been run). */
  xlsxScenario: boolean;
}

export const DEFAULT_EXPORT_OPTIONS: ExportOptions = {
  pngScale: 2,
  pngBackground: 'theme',
  svgText: 'embed',
  pptxMode: 'image',
  xlsxPivot: true,
  xlsxChecks: true,
  xlsxScenario: false,
};

const KEY = 'chartmaker.exportOptions';

/** Reads stored options, keeping only valid values. */
export function parseExportOptions(raw: string | null): ExportOptions {
  if (!raw) return DEFAULT_EXPORT_OPTIONS;
  try {
    const v = JSON.parse(raw) as Partial<ExportOptions>;
    const d = DEFAULT_EXPORT_OPTIONS;
    return {
      pngScale: v.pngScale === 1 || v.pngScale === 3 ? v.pngScale : v.pngScale === 2 ? 2 : d.pngScale,
      pngBackground: v.pngBackground === 'transparent' ? 'transparent' : 'theme',
      svgText: v.svgText === 'outline' ? 'outline' : 'embed',
      pptxMode: v.pptxMode === 'native' ? 'native' : 'image',
      xlsxPivot: typeof v.xlsxPivot === 'boolean' ? v.xlsxPivot : d.xlsxPivot,
      xlsxChecks: typeof v.xlsxChecks === 'boolean' ? v.xlsxChecks : d.xlsxChecks,
      xlsxScenario: typeof v.xlsxScenario === 'boolean' ? v.xlsxScenario : d.xlsxScenario,
    };
  } catch {
    return DEFAULT_EXPORT_OPTIONS;
  }
}

function read(): ExportOptions {
  try {
    return parseExportOptions(globalThis.localStorage?.getItem(KEY) ?? null);
  } catch {
    return DEFAULT_EXPORT_OPTIONS;
  }
}

interface ExportPrefsState {
  options: ExportOptions;
  /** The options dialog is open. */
  dialogOpen: boolean;
  set(patch: Partial<ExportOptions>): void;
  setDialogOpen(open: boolean): void;
}

/** Export options store. */
export const useExportPrefs = create<ExportPrefsState>((set, get) => ({
  options: read(),
  dialogOpen: false,
  set(patch) {
    const options = { ...get().options, ...patch };
    set({ options });
    try {
      globalThis.localStorage?.setItem(KEY, JSON.stringify(options));
    } catch {
      // Storage disabled: options last for this session.
    }
  },
  setDialogOpen(open) {
    set({ dialogOpen: open });
  },
}));
