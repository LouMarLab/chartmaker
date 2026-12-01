/**
 * The chart-engine theme built from the app's design tokens, so charts sit on the same surface, ink, gridline and
 * palette colours as the rest of the UI in both schemes; plus the dark-mode adaptation of explicit (workbook)
 * colours in template specs.
 */
import type { ChartSpec, ChartTheme } from '@chartmaker/contracts';
import { createThemePair, darkStep } from '@chartmaker/chart-engine';
import { DARK, LIGHT, SCALE } from './tokens';
import { effectivePalette } from './palette';

const cache = new Map<string, ChartTheme>();

/** The chart theme of a scheme (app tokens + the effective categorical palette). */
export function appChartTheme(scheme: 'light' | 'dark'): ChartTheme {
  const pal = effectivePalette(scheme);
  const key = `${scheme}|${pal.join(',')}`;
  const hit = cache.get(key);
  if (hit) return hit;
  const t = (x: typeof LIGHT) => ({
    background: x.chartBg,
    surface: x.surface2,
    text: x.text,
    textMuted: x.textMuted,
    axis: x.borderStrong,
    grid: x.chartGrid,
    focus: x.focus,
  });
  const pair = createThemePair({ id: 'chartmaker', name: 'Chartmaker', colors: t(LIGHT), darkColors: t(DARK), fontFamily: SCALE.font.family.split(',')[0]?.replace(/'/g, '') });
  const theme: ChartTheme = { ...pair[scheme], palettes: { ...pair[scheme].palettes, categorical: pal } };
  cache.set(key, theme);
  return theme;
}

const HEX = /^#[0-9a-f]{6}$/i;

/**
 * Dark-mode version of a spec with explicit colours (the workbook presets): hex colours are stepped into the dark
 * band (same hue, readable on the dark surface) and explicit light gridline / chart-border colours are dropped so the
 * theme's own apply. Light mode returns the spec unchanged.
 */
export function adaptSpecColours(spec: ChartSpec, scheme: 'light' | 'dark'): ChartSpec {
  if (scheme === 'light') return spec;
  const walk = (v: unknown, path: string[]): unknown => {
    if (Array.isArray(v)) return v.map((x) => walk(x, path));
    if (v && typeof v === 'object') {
      const out: Record<string, unknown> = {};
      for (const [k, x] of Object.entries(v)) {
        const p = [...path, k];
        if (k === 'color' && (path.includes('gridlines') || (path.includes('chartArea') && path.includes('stroke')))) continue;
        out[k] = walk(x, p);
      }
      return out;
    }
    if (typeof v === 'string' && HEX.test(v) && ['color', 'fill', 'positiveColor', 'negativeColor', 'plannedAheadColor', 'actualAheadColor', 'aboveColor', 'belowColor'].includes(path[path.length - 1] ?? '')) return darkStep(v);
    return v;
  };
  return walk(spec, []) as ChartSpec;
}
