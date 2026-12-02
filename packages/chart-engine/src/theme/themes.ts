/**
 * Themes: light and dark variants generated together from one definition. Palettes are colour-blind-safe by
 * default ("calm" = the validated reference palette, ordered so adjacent pairs separate under CVD; "okabeIto" =
 * Okabe & Ito 2008). Excel's Office palettes are available by name for parity.
 *
 * @packageDocumentation
 */
import { hcl } from 'd3-color';
import type { ChartTheme, ChartThemeColors } from '@chartmaker/contracts';
import { BUNDLED_FONT_FAMILY } from '../text/measure.js';

/** A categorical palette with light and dark steps of the same hues. */
export interface PaletteDef {
  id: string;
  name: string;
  light: string[];
  /** Dark-surface steps; generated from `light` when omitted. */
  dark?: string[];
  /** Gallery group (Excel's "Change Colors" sets: Colorful, Monochromatic). Default `accessible` / `office`. */
  group?: 'accessible' | 'office' | 'colorful' | 'monochromatic';
}

/** Office theme accents 1–6 (Excel 2013–2022), the base of the Colorful and Monochromatic sets. */
const ACCENTS = ['#4472C4', '#ED7D31', '#A5A5A5', '#FFC000', '#5B9BD5', '#70AD47'];

/** `color` darkened (`f` < 0) or lightened (`f` > 0) towards black / white like Office's lumMod/lumOff. */
function shade(color: string, f: number): string {
  const c = hcl(color);
  c.l = f < 0 ? c.l * (1 + f) : c.l + (100 - c.l) * f;
  return c.formatHex().toUpperCase();
}

/**
 * Excel "Change Colors" sets (R-7.3.22, catalogue EL-102/103): Colorful 1–4 (accent orderings, then 60 % shades) and
 * Monochromatic 1–13 (1–7: one accent – or grey – from dark to light; 8–13: accents 1–6 from light to dark). Built
 * from the Office theme accents, like Excel's.
 */
function excelSets(): Record<string, PaletteDef> {
  const out: Record<string, PaletteDef> = {};
  const colorful: [number[], string][] = [
    [[0, 1, 2, 3, 4, 5], 'Colorful 1'],
    [[1, 3, 5], 'Colorful 2'],
    [[2, 4, 0], 'Colorful 3'],
    [[5, 4, 3, 2, 1, 0], 'Colorful 4'],
  ];
  colorful.forEach(([idx, name], i) => {
    const base = idx.map((k) => ACCENTS[k] as string);
    const light = [...base, ...base.map((c) => shade(c, -0.4)), ...base.map((c) => shade(c, 0.4))].slice(0, 8);
    out[`colorful${i + 1}`] = { id: `colorful${i + 1}`, name, light, group: 'colorful' };
  });
  const steps = [-0.5, -0.3, -0.15, 0, 0.2, 0.4, 0.55, 0.7];
  const ramps = [...ACCENTS, '#7F7F7F'].map((accent) => steps.map((f) => (f === 0 ? accent : shade(accent, f))));
  [...ramps, ...ramps.slice(0, 6).map((r) => [...r].reverse())].forEach((light, i) => {
    out[`monochromatic${i + 1}`] = { id: `monochromatic${i + 1}`, name: `Monochromatic ${i + 1}`, light, group: 'monochromatic' };
  });
  return out;
}

/** Built-in categorical palettes. */
export const PALETTES: Record<string, PaletteDef> = {
  calm: {
    id: 'calm',
    name: 'Calm (colour-blind safe)',
    group: 'accessible',
    light: ['#257de0', '#ee6d2b', '#00a784', '#ca8400', '#dc6f9c', '#008a17', '#6a4ce2', '#ec4647'],
    dark: ['#338ced', '#e76624', '#00a888', '#d28e05', '#e24d8b', '#0aac23', '#9887ef', '#eb6263'],
  },
  okabeIto: {
    id: 'okabeIto',
    name: 'Okabe–Ito (colour-blind safe)',
    group: 'accessible',
    light: ['#0072B2', '#E69F00', '#009E73', '#D55E00', '#56B4E9', '#CC79A7', '#F0E442', '#000000'],
    dark: ['#3a9ad9', '#E69F00', '#1fb58c', '#e9762b', '#56B4E9', '#d98fba', '#F0E442', '#bdbdbd'],
  },
  /**
   * Accessible contrast (IA-16): every colour reaches 4.5:1 against the chart background in its theme (so it also
   * works as text, e.g. data labels in the series colour) and therefore 3:1 for marks; adjacent pairs stay apart
   * under protanopia, deuteranopia and tritanopia (ΔE ≥ 10). Checked by `test/palette-contrast.test.ts`.
   */
  accessibleContrast: {
    id: 'accessibleContrast',
    name: 'Accessible contrast (text 4.5:1)',
    group: 'accessible',
    light: ['#1f5fbf', '#b34700', '#1a7a3a', '#8a3fbf', '#c0244a', '#00758a', '#8a6100', '#5c5c5c'],
    dark: ['#6fa8ff', '#ff9a4d', '#4cc27a', '#c08cff', '#ff7a95', '#3cc4d9', '#e0b040', '#b0b0b0'],
  },
  office: {
    id: 'office',
    name: 'Office 2013–2022',
    group: 'office',
    light: ['#4472C4', '#ED7D31', '#A5A5A5', '#FFC000', '#5B9BD5', '#70AD47', '#264478', '#9E480E'],
  },
  office2023: {
    id: 'office2023',
    name: 'Office 2023+',
    group: 'office',
    light: ['#156082', '#E97132', '#196B24', '#0F9ED5', '#A02B93', '#4EA72E', '#0c3a4e', '#8b3d14'],
  },
  ...excelSets(),
};

const SEQUENTIAL = ['#cce3fd', '#9dc8f7', '#6aabf1', '#338ced', '#2370cd', '#1757ac', '#0e3d7e'];
const DIVERGING_LIGHT = ['#1757ac', '#519ced', '#b6d5f8', '#efefef', '#f6b3b3', '#ec4647', '#a82526'];
const DIVERGING_DARK = ['#519ced', '#2370cd', '#1b4277', '#383838', '#7a2a2a', '#eb6263', '#f6a5a5'];

/**
 * Steps a light-surface colour for a dark surface: keeps hue, lifts lightness into the dark band
 * (HCL L 55–75) so marks clear 3:1 against `#191919`.
 */
export function darkStep(color: string): string {
  const c = hcl(color);
  if (Number.isNaN(c.l)) return color;
  c.l = Math.min(75, Math.max(55, c.l + 8));
  return c.formatHex();
}

/** Resolves a palette id (or explicit colour list) for a mode. Unknown ids fall back to `calm`. */
export function resolvePalette(palette: string | string[] | undefined, mode: 'light' | 'dark'): string[] {
  if (Array.isArray(palette) && palette.length) return mode === 'dark' ? palette.map(darkStep) : palette;
  const def = PALETTES[typeof palette === 'string' ? palette : 'calm'] ?? (PALETTES['calm'] as PaletteDef);
  return mode === 'dark' ? (def.dark ?? def.light.map(darkStep)) : def.light;
}

const LIGHT_COLORS: ChartThemeColors = {
  background: '#ffffff',
  surface: '#f9f9f9',
  text: '#191919',
  textMuted: '#666666',
  axis: '#c2c2c2',
  grid: '#e7e7e7',
  gridMinor: '#f2f2f2',
  border: 'rgba(11,11,11,0.10)',
  textOnFill: '#ffffff',
  tooltipBackground: '#191919',
  tooltipText: '#efefef',
  positive: '#0aac23',
  negative: '#dc3c3d',
  neutral: '#9c9c9c',
  focus: '#257de0',
  brush: 'rgba(37,125,224,0.15)',
};

const DARK_COLORS: ChartThemeColors = {
  background: '#191919',
  surface: '#0b0b0b',
  text: '#efefef',
  textMuted: '#9c9c9c',
  axis: '#474747',
  grid: '#303030',
  gridMinor: '#252525',
  border: 'rgba(255,255,255,0.10)',
  textOnFill: '#ffffff',
  tooltipBackground: '#efefef',
  tooltipText: '#191919',
  positive: '#53c556',
  negative: '#eb6263',
  neutral: '#6b6b6b',
  focus: '#338ced',
  brush: 'rgba(51,140,237,0.2)',
};

/** Options of {@link createThemePair}. */
export interface ThemeOptions {
  id?: string;
  name?: string;
  palette?: string | string[];
  fontFamily?: string;
  /** Colour overrides applied to both modes (e.g. brand accent). */
  colors?: Partial<ChartThemeColors>;
  /** Overrides applied to the dark variant only. */
  darkColors?: Partial<ChartThemeColors>;
}

/** Creates the light and dark variants of a theme together. */
export function createThemePair(opts: ThemeOptions = {}): { light: ChartTheme; dark: ChartTheme } {
  const base = opts.id ?? 'default';
  const make = (mode: 'light' | 'dark'): ChartTheme => ({
    id: `${base}-${mode}`,
    name: `${opts.name ?? 'Default'} (${mode})`,
    mode,
    colors: {
      ...(mode === 'light' ? LIGHT_COLORS : DARK_COLORS),
      ...opts.colors,
      ...(mode === 'dark' ? opts.darkColors : {}),
    },
    palettes: {
      categorical: resolvePalette(opts.palette, mode),
      sequential: mode === 'light' ? SEQUENTIAL : [...SEQUENTIAL].reverse(),
      diverging: mode === 'light' ? DIVERGING_LIGHT : DIVERGING_DARK,
    },
    fonts: {
      family: opts.fontFamily ?? BUNDLED_FONT_FAMILY,
      monoFamily: 'ui-monospace, SFMono-Regular, Menlo, Consolas, monospace',
      title: 16,
      subtitle: 12,
      axisTitle: 12,
      tick: 11,
      legend: 12,
      label: 11,
      dataTable: 11,
      annotation: 11,
      titleWeight: 600,
      weight: 400,
      lineHeight: 1.25,
    },
    marks: {
      lineWidth: 2,
      axisWidth: 1,
      gridWidth: 1,
      markerSize: 8,
      barRadius: 2,
      fillGap: 1,
      bandOpacity: 0.35,
      areaOpacity: 0.85,
    },
    spacing: [0, 4, 8, 12, 16, 24, 32, 48],
  });
  return { light: make('light'), dark: make('dark') };
}

const DEFAULT_PAIR = createThemePair();
const registry = new Map<string, ChartTheme>([
  ['light', DEFAULT_PAIR.light],
  ['dark', DEFAULT_PAIR.dark],
  [DEFAULT_PAIR.light.id, DEFAULT_PAIR.light],
  [DEFAULT_PAIR.dark.id, DEFAULT_PAIR.dark],
]);

/** Default light theme. */
export const lightTheme: ChartTheme = DEFAULT_PAIR.light;
/** Default dark theme. */
export const darkTheme: ChartTheme = DEFAULT_PAIR.dark;

/** Registers a theme (and its pair) so specs can reference it by id. */
export function registerTheme(theme: ChartTheme): void {
  registry.set(theme.id, theme);
}

/**
 * Looks up a theme: explicit theme object wins, then the spec's theme id, then `auto` → `preferredMode`.
 */
export function getTheme(id: string | undefined, preferredMode: 'light' | 'dark' = 'light'): ChartTheme {
  if (!id || id === 'auto') return preferredMode === 'dark' ? darkTheme : lightTheme;
  return registry.get(id) ?? registry.get(`${id}-${preferredMode}`) ?? (preferredMode === 'dark' ? darkTheme : lightTheme);
}
