/**
 * Chart theme tokens. Light and dark variants are generated together from one definition (see
 * `createThemePair` in the chart engine) so charts adapt to the app's mode.
 *
 * @packageDocumentation
 */

/** Colour tokens. */
export interface ChartThemeColors {
  /** Chart surface. */
  background: string;
  /** Page plane behind the chart. */
  surface: string;
  /** Primary ink (titles, values). */
  text: string;
  /** Secondary ink (axis labels and titles, legend, subtitle). */
  textMuted: string;
  /** Baseline / axis line. */
  axis: string;
  /** Major gridline (hairline). */
  grid: string;
  gridMinor: string;
  /** Hairline border ring. */
  border: string;
  /** Label ink inside a dark fill. */
  textOnFill: string;
  tooltipBackground: string;
  tooltipText: string;
  /** "Good" / positive delta. */
  positive: string;
  /** "Bad" / negative delta. */
  negative: string;
  neutral: string;
  /** Crosshair, brush and focus ring. */
  focus: string;
  brush: string;
}

/** Palettes. */
export interface ChartThemePalettes {
  /** Identity colours in fixed order (never cycled by rank). */
  categorical: string[];
  /** One hue light → dark (magnitude). */
  sequential: string[];
  /** Two hues with a neutral midpoint (polarity). */
  diverging: string[];
}

/** Font tokens (sizes in px). */
export interface ChartThemeFonts {
  family: string;
  monoFamily: string;
  title: number;
  subtitle: number;
  axisTitle: number;
  tick: number;
  legend: number;
  label: number;
  dataTable: number;
  annotation: number;
  titleWeight: number;
  weight: number;
  lineHeight: number;
}

/** Stroke & mark tokens. */
export interface ChartThemeMarks {
  lineWidth: number;
  axisWidth: number;
  gridWidth: number;
  markerSize: number;
  /** Corner radius of bar data-ends. */
  barRadius: number;
  /** Gap between adjacent fills (px). */
  fillGap: number;
  bandOpacity: number;
  areaOpacity: number;
}

/** A complete theme. */
export interface ChartTheme {
  id: string;
  name: string;
  mode: 'light' | 'dark';
  colors: ChartThemeColors;
  palettes: ChartThemePalettes;
  fonts: ChartThemeFonts;
  marks: ChartThemeMarks;
  /** 4/8-px spacing scale: index 0..7 → 0, 4, 8, 12, 16, 24, 32, 48. */
  spacing: number[];
}
