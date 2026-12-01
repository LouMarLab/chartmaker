/**
 * The colour scheme charts render in: the app scheme, unless a surrounding surface forces one (report pages are
 * always printed on white, so their charts render light in either app theme).
 */
import { createContext, useContext } from 'react';
import { useThemeStore } from './themeStore';

/** Forced chart scheme (`null` = follow the app). */
export const ChartSchemeContext = createContext<'light' | 'dark' | null>(null);

/** The scheme a chart should use. */
export function useChartScheme(): 'light' | 'dark' {
  const forced = useContext(ChartSchemeContext);
  const scheme = useThemeStore((s) => s.scheme);
  return forced ?? scheme;
}
