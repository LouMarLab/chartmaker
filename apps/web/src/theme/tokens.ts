/**
 * Design tokens. Light and dark variants are defined side by side from one source and emitted together as CSS
 * custom properties (`tokensCss`), so every component (and the chart adapter) reads the same values. The contrast
 * of every text/background pair used by the UI is unit-tested against WCAG 2.2 AA (tokens.test.ts).
 *
 * @packageDocumentation
 */

/** Colour tokens with one value per scheme. */
export interface ColorTokens {
  bg: string;
  surface: string;
  surface2: string;
  surfaceSunken: string;
  border: string;
  borderStrong: string;
  text: string;
  textMuted: string;
  textSubtle: string;
  accent: string;
  accentHover: string;
  accentText: string;
  accentSoft: string;
  accentSoftText: string;
  focus: string;
  danger: string;
  dangerSoft: string;
  warning: string;
  warningSoft: string;
  success: string;
  successSoft: string;
  info: string;
  infoSoft: string;
  /** Severity dots in the filter panel / register. */
  sevHigh: string;
  sevReview: string;
  sevInfo: string;
  /** Chart canvas colours (the chart adapter maps these into the chart-engine theme). */
  chartBg: string;
  chartGrid: string;
  chartAxis: string;
  /** Colour-blind-safe categorical palette (Okabe–Ito derived, tuned per scheme). */
  cat1: string;
  cat2: string;
  cat3: string;
  cat4: string;
  cat5: string;
  cat6: string;
  cat7: string;
  cat8: string;
  /** Shaded-gap fills (Planned ahead / Actual ahead). */
  gapAhead: string;
  gapBehind: string;
  overlay: string;
  shadowColor: string;
}

/** Light scheme. */
export const LIGHT: ColorTokens = {
  bg: '#f5f7f9',
  surface: '#ffffff',
  surface2: '#f0f3f6',
  surfaceSunken: '#e9edf1',
  border: '#d7dde4',
  borderStrong: '#8a96a3',
  text: '#16202a',
  textMuted: '#4a5664',
  textSubtle: '#5d6977',
  accent: '#0b6683',
  accentHover: '#09566f',
  accentText: '#ffffff',
  accentSoft: '#e3f1f6',
  accentSoftText: '#074c62',
  focus: '#1a73e8',
  danger: '#b3261e',
  dangerSoft: '#fbe9e7',
  warning: '#8a5300',
  warningSoft: '#fff3dc',
  success: '#1e6b34',
  successSoft: '#e5f4e8',
  info: '#1f5fa8',
  infoSoft: '#e6effa',
  sevHigh: '#c62828',
  sevReview: '#b26a00',
  sevInfo: '#1f5fa8',
  chartBg: '#ffffff',
  chartGrid: '#e3e8ee',
  chartAxis: '#4a5664',
  cat1: '#0072b2',
  cat2: '#d55e00',
  cat3: '#009e73',
  cat4: '#cc79a7',
  cat5: '#7a6a00',
  cat6: '#56b4e9',
  cat7: '#8c4b00',
  cat8: '#5c5c5c',
  gapAhead: 'rgba(30, 140, 70, 0.28)',
  gapBehind: 'rgba(200, 40, 40, 0.26)',
  overlay: 'rgba(15, 23, 32, 0.45)',
  shadowColor: 'rgba(16, 24, 40, 0.10)',
};

/** Dark scheme. */
export const DARK: ColorTokens = {
  bg: '#0e1319',
  surface: '#151c24',
  surface2: '#1b232d',
  surfaceSunken: '#0b1015',
  border: '#2a3441',
  borderStrong: '#6b7886',
  text: '#e7ecf1',
  textMuted: '#a9b4c0',
  textSubtle: '#98a4b1',
  accent: '#5ec4e4',
  accentHover: '#82d3ec',
  accentText: '#04212b',
  accentSoft: '#153544',
  accentSoftText: '#b9e8f6',
  focus: '#7cb4ff',
  danger: '#ff8a80',
  dangerSoft: '#3a1a19',
  warning: '#ffc266',
  warningSoft: '#3a2a10',
  success: '#7fd59a',
  successSoft: '#14301e',
  info: '#8ab8f0',
  infoSoft: '#16263a',
  sevHigh: '#ff6b6b',
  sevReview: '#ffb74d',
  sevInfo: '#8ab8f0',
  chartBg: '#151c24',
  chartGrid: '#26303c',
  chartAxis: '#a9b4c0',
  cat1: '#56b4e9',
  cat2: '#f28e2b',
  cat3: '#3fc59a',
  cat4: '#e39cc4',
  cat5: '#e0c94a',
  cat6: '#8fd3f5',
  cat7: '#f0a868',
  cat8: '#b3b3b3',
  gapAhead: 'rgba(90, 200, 120, 0.30)',
  gapBehind: 'rgba(255, 110, 110, 0.30)',
  overlay: 'rgba(0, 0, 0, 0.6)',
  shadowColor: 'rgba(0, 0, 0, 0.45)',
};

/** Scheme-independent tokens: 4/8-px spacing scale, radii, type scale, motion. */
export const SCALE = {
  space: { 0: '0', 1: '4px', 2: '8px', 3: '12px', 4: '16px', 5: '20px', 6: '24px', 8: '32px', 10: '40px', 12: '48px', 16: '64px' },
  radius: { sm: '4px', md: '8px', lg: '12px', pill: '999px' },
  font: {
    family: "'Inter Variable', Inter, system-ui, -apple-system, 'Segoe UI', Roboto, sans-serif",
    mono: "ui-monospace, 'SF Mono', 'Cascadia Mono', Consolas, monospace",
    xs: '12px',
    sm: '13px',
    md: '14px',
    lg: '16px',
    xl: '20px',
    xxl: '24px',
    display: '30px',
  },
  motion: { fast: '120ms', base: '180ms', slow: '260ms', ease: 'cubic-bezier(0.2, 0, 0, 1)' },
} as const;

const kebab = (s: string): string => s.replace(/[A-Z0-9]/g, (m) => `-${m.toLowerCase()}`);

function colorVars(t: ColorTokens): string {
  return Object.entries(t)
    .map(([k, v]) => `--c-${kebab(k)}:${v};`)
    .join('');
}

function scaleVars(): string {
  const out: string[] = [];
  for (const [k, v] of Object.entries(SCALE.space)) out.push(`--space-${k}:${v};`);
  for (const [k, v] of Object.entries(SCALE.radius)) out.push(`--radius-${k}:${v};`);
  for (const [k, v] of Object.entries(SCALE.font)) out.push(`--font-${k}:${v};`);
  for (const [k, v] of Object.entries(SCALE.motion)) out.push(`--motion-${k}:${v};`);
  return out.join('');
}

/**
 * CSS for both schemes. Without an explicit `data-theme` the OS preference applies (first visit); the header toggle
 * sets `data-theme="light|dark"` on `<html>`.
 */
export function tokensCss(): string {
  const light = colorVars(LIGHT);
  const dark = colorVars(DARK);
  return [
    `:root{${scaleVars()}${light}color-scheme:light;}`,
    `@media (prefers-color-scheme: dark){:root:not([data-theme="light"]){${dark}color-scheme:dark;}}`,
    `:root[data-theme="dark"]{${dark}color-scheme:dark;}`,
    `:root[data-theme="light"]{${light}color-scheme:light;}`,
    `@media (prefers-reduced-motion: reduce){:root{--motion-fast:0ms;--motion-base:0ms;--motion-slow:0ms;}}`,
    `:root[data-motion="reduce"]{--motion-fast:0ms;--motion-base:0ms;--motion-slow:0ms;}`,
  ].join('\n');
}

/** Categorical palette of a scheme, in order. */
export function palette(t: ColorTokens): string[] {
  return [t.cat1, t.cat2, t.cat3, t.cat4, t.cat5, t.cat6, t.cat7, t.cat8];
}

// ── WCAG contrast helpers (used by tests and the palette editor) ─────────────────────────────────

/** Parses `#rrggbb` into [r, g, b] 0–255. */
export function parseHex(hex: string): [number, number, number] {
  const m = /^#([0-9a-f]{6})$/i.exec(hex);
  if (!m || !m[1]) throw new Error(`Not a #rrggbb colour: ${hex}`);
  const n = parseInt(m[1], 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

/** WCAG relative luminance. */
export function luminance(hex: string): number {
  const [r, g, b] = parseHex(hex).map((c) => {
    const s = c / 255;
    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  }) as [number, number, number];
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

/** WCAG contrast ratio of two `#rrggbb` colours (1…21). */
export function contrastRatio(a: string, b: string): number {
  const la = luminance(a);
  const lb = luminance(b);
  const [hi, lo] = la > lb ? [la, lb] : [lb, la];
  return (hi + 0.05) / (lo + 0.05);
}
