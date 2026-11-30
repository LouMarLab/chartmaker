/**
 * Line arrow heads (research D FO-27/28): arrow, open arrow, stealth, diamond and oval heads at the start or end
 * of open lines, oriented by the end tangent. Sizes are multiples of the line width (small 2, medium 3, large 5,
 * at least 2 px per unit).
 *
 * @packageDocumentation
 */
import type { ArrowSpec, SceneNode, ScenePaint, SceneStroke, StrokeSpec } from '@chartmaker/contracts';
import { fmt } from './curves.js';

const SIZE = { sm: 2, med: 3, lg: 5 } as const;

/** Path (and whether it is filled) of an arrow head with its tip at `tip`, pointing away from `from`. */
export function arrowHeadPath(spec: ArrowSpec, tip: readonly [number, number], from: readonly [number, number], lineWidth: number): { d: string; filled: boolean } | undefined {
  if (spec.type === 'none') return undefined;
  const dx = tip[0] - from[0];
  const dy = tip[1] - from[1];
  const len = Math.hypot(dx, dy);
  if (!(len > 0)) return undefined;
  const ux = dx / len;
  const uy = dy / len;
  const unit = Math.max(2, lineWidth);
  const L = SIZE[spec.length ?? 'med'] * unit;
  const Wd = (SIZE[spec.width ?? 'med'] * unit) / 2;
  const at = (along: number, across: number): string => `${fmt(tip[0] - ux * along - uy * across)},${fmt(tip[1] - uy * along + ux * across)}`;
  switch (spec.type) {
    case 'open':
      return { d: `M${at(L, Wd)}L${at(0, 0)}L${at(L, -Wd)}`, filled: false };
    case 'stealth':
      return { d: `M${at(0, 0)}L${at(L, Wd)}L${at(L * 0.6, 0)}L${at(L, -Wd)}Z`, filled: true };
    case 'diamond':
      return { d: `M${at(0, 0)}L${at(L / 2, Wd)}L${at(L, 0)}L${at(L / 2, -Wd)}Z`, filled: true };
    case 'oval': {
      const r = Math.min(L, 2 * Wd) / 2;
      const c = at(r, 0).split(',').map(Number) as [number, number];
      return { d: `M${fmt(c[0] - r)},${fmt(c[1])}A${fmt(r)},${fmt(r)} 0 1,0 ${fmt(c[0] + r)},${fmt(c[1])}A${fmt(r)},${fmt(r)} 0 1,0 ${fmt(c[0] - r)},${fmt(c[1])}Z`, filled: true };
    }
    default:
      return { d: `M${at(0, 0)}L${at(L, Wd)}L${at(L, -Wd)}Z`, filled: true };
  }
}

/** Arrow-head marks for a polyline's `points` per `spec.startArrow` / `spec.endArrow`. */
export function arrowMarks(spec: StrokeSpec | undefined, points: readonly (readonly [number, number])[], stroke: SceneStroke, idPrefix: string): SceneNode[] {
  if (!spec || points.length < 2) return [];
  const out: SceneNode[] = [];
  const paint: ScenePaint = stroke.paint;
  const make = (a: ArrowSpec | undefined, tip: readonly [number, number], from: readonly [number, number], which: string): void => {
    if (!a) return;
    const h = arrowHeadPath(a, tip, from, stroke.width);
    if (!h) return;
    out.push({
      kind: 'path',
      id: `${idPrefix}-arrow-${which}`,
      role: 'arrow-head',
      d: h.d,
      ...(h.filled ? { fill: paint } : {}),
      stroke: { paint, width: h.filled ? Math.min(1, stroke.width) : stroke.width, join: 'miter', cap: 'butt', ...(stroke.opacity !== undefined ? { opacity: stroke.opacity } : {}) },
      aria: { hidden: true },
    });
  };
  make(spec.startArrow, points[0] as [number, number], points[1] as [number, number], 'start');
  make(spec.endArrow, points[points.length - 1] as [number, number], points[points.length - 2] as [number, number], 'end');
  return out;
}
