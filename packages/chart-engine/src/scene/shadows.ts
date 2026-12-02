/**
 * Excel's shadow presets (research D FO-40..43): 9 outer, 9 inner (FO-41) and 5 perspective (FO-42) presets as
 * ready-made {@link ShadowSpec}s. Sizes follow the Office presets in px (1 pt = 4/3 px): outer blur 4 pt, distance
 * 3 pt, 60 % transparent; inner blur 5 pt, distance 4 pt, 50 % transparent (centre: blur 9 pt, no offset);
 * perspective silhouettes 6 px blur, 80 % transparent with the scale / skew chosen to match the gallery
 * (assumption A-144).
 *
 * @packageDocumentation
 */
import type { ShadowSpec } from '@chartmaker/contracts';

/** One named preset. */
export interface ShadowPreset {
  id: string;
  label: string;
  group: 'outer' | 'inner' | 'perspective';
  spec: ShadowSpec;
}

const r2 = (v: number): number => Math.round(v * 100) / 100 + 0;
const PT = 4 / 3;

function directional(group: 'outer' | 'inner', blur: number, dist: number, opacity: number): ShadowPreset[] {
  const names: [string, string, number, number][] = [
    ['TopLeft', 'top left', -1, -1],
    ['Top', 'top', 0, -1],
    ['TopRight', 'top right', 1, -1],
    ['Left', 'left', -1, 0],
    ['Center', 'center', 0, 0],
    ['Right', 'right', 1, 0],
    ['BottomLeft', 'bottom left', -1, 1],
    ['Bottom', 'bottom', 0, 1],
    ['BottomRight', 'bottom right', 1, 1],
  ];
  return names.map(([key, label, sx, sy]) => {
    const diag = sx !== 0 && sy !== 0 ? Math.SQRT1_2 : 1;
    // Outer: the shadow falls towards the named side. Inner: the shadow hugs the named edges, so it is offset away
    // from them (towards the opposite side).
    const dir = group === 'outer' ? 1 : -1;
    const centre = sx === 0 && sy === 0;
    const spec: ShadowSpec = {
      ...(group === 'inner' ? { type: 'inner' as const } : {}),
      preset: `${group}${key}`,
      color: '#000000',
      dx: r2(dir * sx * dist * diag),
      dy: r2(dir * sy * dist * diag),
      blur: r2(centre ? (group === 'inner' ? 9 * PT : blur * 1.5) : blur),
      opacity,
    };
    return { id: `${group}${key}`, label: `${group === 'outer' ? 'Offset' : 'Inside'}: ${label}`, group, spec };
  });
}

/** Every preset: 9 outer, 9 inner, 5 perspective. */
export const SHADOW_PRESETS: readonly ShadowPreset[] = [
  ...directional('outer', 4 * PT, 3 * PT, 0.4),
  ...directional('inner', 5 * PT, 4 * PT, 0.5),
  { id: 'perspectiveUpperLeft', label: 'Perspective: upper left', group: 'perspective', spec: { type: 'perspective', preset: 'perspectiveUpperLeft', color: '#000000', scaleY: 0.6, skewX: 45, dx: 0, dy: 0, blur: 6, opacity: 0.2 } },
  { id: 'perspectiveUpperRight', label: 'Perspective: upper right', group: 'perspective', spec: { type: 'perspective', preset: 'perspectiveUpperRight', color: '#000000', scaleY: 0.6, skewX: -45, dx: 0, dy: 0, blur: 6, opacity: 0.2 } },
  { id: 'perspectiveBelow', label: 'Perspective: below', group: 'perspective', spec: { type: 'perspective', preset: 'perspectiveBelow', color: '#000000', scaleY: -0.15, skewX: 0, dx: 0, dy: 2, blur: 4, opacity: 0.25 } },
  { id: 'perspectiveLowerLeft', label: 'Perspective: lower left', group: 'perspective', spec: { type: 'perspective', preset: 'perspectiveLowerLeft', color: '#000000', scaleY: -0.35, skewX: -40, dx: 0, dy: 1, blur: 6, opacity: 0.2 } },
  { id: 'perspectiveLowerRight', label: 'Perspective: lower right', group: 'perspective', spec: { type: 'perspective', preset: 'perspectiveLowerRight', color: '#000000', scaleY: -0.35, skewX: 40, dx: 0, dy: 1, blur: 6, opacity: 0.2 } },
];

/** A preset's spec by id (undefined for unknown ids). */
export function shadowPreset(id: string): ShadowSpec | undefined {
  const p = SHADOW_PRESETS.find((x) => x.id === id);
  return p ? { ...p.spec } : undefined;
}

/** Resolved perspective shadow parameters. */
export interface PerspectiveShadow {
  color: string;
  opacity: number;
  blur: number;
  dx: number;
  dy: number;
  scaleY: number;
  skewX: number;
}

/**
 * The perspective map of a mark standing on `ground` (the bottom of its box): a point `h` px above the ground moves
 * to `scaleY·h` above it (below it when negative) and shifts left by `tan(skewX)·scaleY·h`, then by (dx, dy).
 */
export function perspectiveMap(s: PerspectiveShadow, ground: number): (x: number, y: number) => [number, number] {
  const k = Math.tan((Math.max(-80, Math.min(80, s.skewX)) * Math.PI) / 180);
  const sy = Math.max(-1, Math.min(1, s.scaleY));
  return (x, y) => {
    const h = ground - y;
    return [x - k * sy * h + s.dx, ground - sy * h + s.dy];
  };
}
