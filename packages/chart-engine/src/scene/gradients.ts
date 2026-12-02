/**
 * Gradient helpers: Excel's preset gradients per accent colour (research D FO-03) and stop interpolation for the
 * stepped rectangular / path gradients (FO-04).
 *
 * Presets produce ordinary linear / radial gradient fills whose stops stay fully editable (like Excel, where a preset
 * only fills in the stops). The stop colours follow the Office theme's gradient recipes (tints towards white and
 * shades towards black of the accent); exact Excel values are approximated (assumption A-143).
 *
 * @packageDocumentation
 */
import { rgb } from 'd3-color';
import { interpolateRgb } from 'd3-interpolate';
import type { GradientStop, LinearGradientFill, RadialGradientFill } from '@chartmaker/contracts';

/** Preset gradient variants (Excel's preset gallery rows, plus a dark variant). */
export type PresetGradientVariant = 'light' | 'medium' | 'dark' | 'topSpotlight' | 'bottomSpotlight' | 'radial';

/** Every preset variant in gallery order with its Excel-style label. */
export const PRESET_GRADIENTS: readonly { id: PresetGradientVariant; label: string }[] = [
  { id: 'light', label: 'Light gradient' },
  { id: 'medium', label: 'Medium gradient' },
  { id: 'dark', label: 'Dark gradient' },
  { id: 'topSpotlight', label: 'Top spotlight' },
  { id: 'bottomSpotlight', label: 'Bottom spotlight' },
  { id: 'radial', label: 'Radial gradient' },
];

/** `color` mixed with white (`t` > 0, share of white) or black (`t` < 0, share of black). */
export function tintShade(color: string, t: number): string {
  const c = rgb(color);
  if (Number.isNaN(c.r)) return color;
  const target = t >= 0 ? 255 : 0;
  const k = Math.min(1, Math.abs(t));
  const ch = (v: number): number => Math.round(v + (target - v) * k);
  return rgb(ch(c.r), ch(c.g), ch(c.b)).formatHex();
}

/** The preset gradient `variant` built on `accent` (the series or accent colour). */
export function presetGradient(accent: string, variant: PresetGradientVariant): LinearGradientFill | RadialGradientFill {
  const s = (offset: number, t: number): GradientStop => ({ offset, color: t === 0 ? rgb(accent).formatHex() : tintShade(accent, t) });
  switch (variant) {
    case 'light':
      return { type: 'linear', angle: 90, stops: [s(0, 0.7), s(0.5, 0.55), s(1, 0.4)] };
    case 'medium':
      return { type: 'linear', angle: 90, stops: [s(0, 0.3), s(0.5, 0), s(1, -0.22)] };
    case 'dark':
      return { type: 'linear', angle: 90, stops: [s(0, 0), s(0.5, -0.25), s(1, -0.5)] };
    case 'topSpotlight':
      return { type: 'radial', cx: 0.5, cy: 0, r: 1, stops: [s(0, 0.75), s(0.6, 0.15), s(1, 0)] };
    case 'bottomSpotlight':
      return { type: 'radial', cx: 0.5, cy: 1, r: 1, stops: [s(0, 0.75), s(0.6, 0.15), s(1, 0)] };
    default:
      return { type: 'radial', cx: 0.5, cy: 0.5, r: 0.5, stops: [s(0, 0.6), s(1, 0)] };
  }
}

/** Sorted copy of gradient stops (offsets clamped to 0..1). */
function sorted(stops: readonly GradientStop[]): GradientStop[] {
  return stops.map((s) => ({ ...s, offset: Math.min(1, Math.max(0, s.offset)) })).sort((a, b) => a.offset - b.offset);
}

/** Colour (CSS `rgb()`/`rgba()`) of a gradient at position `t` in 0..1 (linear RGB interpolation between stops). */
export function colorAt(stops: readonly GradientStop[], t: number): string {
  const list = sorted(stops);
  if (!list.length) return '#000000';
  const first = list[0] as GradientStop;
  const last = list[list.length - 1] as GradientStop;
  const withOpacity = (color: string, opacity: number | undefined): string => {
    if (opacity === undefined || opacity >= 1) return rgb(color).formatRgb();
    const c = rgb(color);
    c.opacity = Math.max(0, opacity);
    return c.formatRgb();
  };
  if (t <= first.offset) return withOpacity(first.color, first.opacity);
  if (t >= last.offset) return withOpacity(last.color, last.opacity);
  for (let i = 0; i + 1 < list.length; i++) {
    const a = list[i] as GradientStop;
    const b = list[i + 1] as GradientStop;
    if (t < a.offset || t > b.offset) continue;
    const k = b.offset > a.offset ? (t - a.offset) / (b.offset - a.offset) : 0;
    const color = interpolateRgb(a.color, b.color)(k);
    const opacity = (a.opacity ?? 1) + ((b.opacity ?? 1) - (a.opacity ?? 1)) * k;
    return withOpacity(color, opacity);
  }
  return withOpacity(last.color, last.opacity);
}

/** Number of colour bands used to draw rectangular and path gradients (deterministic, renderer-independent). */
export const GRADIENT_BANDS = 24;
