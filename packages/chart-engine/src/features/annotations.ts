/**
 * Annotations (BX-53/54): text, callouts, arrows and markers. Data-pinned annotations reference **field values**
 * (x value, series key, or a `match` of row fields), never indexes, so they survive re-binding. Anchors that no
 * longer resolve are reported as `annotation-orphaned` diagnostics.
 *
 * @packageDocumentation
 */
import type { AnnotationSpec, SceneNode } from '@chartmaker/contracts';
import type { BoundPoint, BoundSeries } from '../data/bind.js';
import { cellKey, toDateMs } from '../data/table.js';
import { parseDateValue } from '../format/dates.js';
import type { ChartContext } from '../plugins/types.js';
import { markerMark, round, textMark } from '../scene/marks.js';
import { insets, resolveFont } from '../scene/style.js';
import { LINE_HEIGHT, verticalMetrics } from '../text/measure.js';

/** Resolved anchor in chart pixels. */
export interface AnnotationAnchor {
  x: number;
  y: number;
  series?: BoundSeries;
  point?: BoundPoint;
}

function sameX(ctx: ChartContext, point: BoundPoint, target: string | number): boolean {
  if (ctx.bound.xKind === 'date') {
    const ms = parseDateValue(target);
    return ms !== null && ms === point.x;
  }
  if (ctx.bound.xKind === 'linear') return Number(target) === point.x;
  const s = String(target);
  return point.xKey === s || ctx.bound.categories[point.index]?.label === s;
}

/** Resolves an annotation target to chart pixels, or `null` when orphaned. */
export function resolveAnchor(ctx: ChartContext, a: AnnotationSpec): AnnotationAnchor | null {
  const t = a.target;
  if ('position' in t) {
    const frac = (t.units ?? 'fraction') === 'fraction';
    return {
      x: frac ? ctx.plot.x + t.position.x * ctx.plot.width : t.position.x,
      y: frac ? ctx.plot.y + t.position.y * ctx.plot.height : t.position.y,
    };
  }
  const visible = ctx.allSeries.filter((s) => !s.hidden);
  let series: BoundSeries | undefined;
  let point: BoundPoint | undefined;
  if (t.match) {
    const table = ctx.bound.table;
    const entries = Object.entries(t.match);
    const cols = entries.map(([f]) => table.col(f));
    if (cols.some((c) => c === undefined)) return null;
    let row = -1;
    for (let i = 0; i < table.rowCount && row < 0; i++) {
      if (entries.every(([, v], k) => cellKey(cols[k]?.[i] ?? null) === cellKey(v))) row = i;
    }
    if (row < 0) return null;
    const xRef = ctx.spec.encodings.x;
    const sRef = ctx.spec.encodings.series;
    const xRaw = xRef ? (table.col(xRef)?.[row] ?? null) : row + 1;
    const sVal = sRef ? cellKey(table.col(sRef)?.[row] ?? null) : undefined;
    series = visible.find((s) => (t.series ? s.key === t.series : sVal !== undefined ? cellKey(s.seriesValue ?? null) === sVal : true));
    const xKey = ctx.bound.xKind === 'date' ? String(toDateMs(xRaw)) : cellKey(xRaw);
    point = series?.points.find((p) => p.xKey === xKey || p.rowIndex === row);
  } else {
    series = t.series ? visible.find((s) => s.key === t.series || s.label === t.series) : visible[0];
    if (!series) return null;
    if (t.x !== undefined) point = series.points.find((p) => sameX(ctx, p, t.x as string | number));
  }
  if (!series || !point) return null;
  const value = t.y ?? point.y;
  if (value === null) return null;
  const [x, y] = ctx.position(series, point.x, value);
  return { x, y, series, point };
}

/** Annotation marks. */
export function annotationMarks(ctx: ChartContext): SceneNode[] {
  const out: SceneNode[] = [];
  const theme = ctx.theme;
  for (const a of ctx.spec.annotations ?? []) {
    const anchor = resolveAnchor(ctx, a);
    if (!anchor) {
      ctx.diagnostics.push({ level: 'warning', code: 'annotation-orphaned', message: `Annotation "${a.id}" no longer matches the data` });
      continue;
    }
    const id = ctx.ids.id('annotation', a.id);
    const { font, color } = resolveFont(a.style?.font, { family: theme.fonts.family, size: theme.fonts.annotation, weight: 500, color: theme.colors.text });
    const vm = verticalMetrics(font);
    const dx = a.dx ?? (a.kind === 'marker' ? 10 : 0);
    const dy = a.dy ?? (a.kind === 'marker' ? -10 : a.kind === 'text' ? 0 : -28);
    const lx = anchor.x + dx;
    const ly = anchor.y + dy;
    const stroke = ctx.paints.stroke(a.style?.stroke, { color: theme.colors.textMuted, width: 1 }) ?? { paint: theme.colors.textMuted, width: 1 };
    const children: SceneNode[] = [];
    const text = a.text ?? '';
    const label = text ? textMark(`${id}-text`, 'annotation', text, lx, ly, font, color, dx < 0 ? 'end' : dx > 0 ? 'start' : 'middle') : undefined;
    if (a.kind === 'marker') {
      children.push(markerMark(`${id}-marker`, 'annotation', a.style?.marker?.shape === 'auto' || !a.style?.marker?.shape ? 'circle' : a.style.marker.shape, anchor.x, anchor.y, a.style?.marker?.size ?? 12, undefined, { ...stroke, width: 2, paint: typeof stroke.paint === 'string' ? stroke.paint : theme.colors.text }));
    }
    if ((a.kind === 'callout' || a.kind === 'arrow') && (dx !== 0 || dy !== 0)) {
      // Connector from the label box edge to the anchor.
      const ex = lx;
      const ey = dy < 0 ? ly + vm.descent + 3 : ly - vm.ascent - 3;
      children.push({ kind: 'line', id: `${id}-connector`, role: 'annotation', x1: round(ex), y1: round(ey), x2: round(anchor.x), y2: round(anchor.y), stroke });
      if (a.kind === 'arrow') {
        const ang = Math.atan2(anchor.y - ey, anchor.x - ex);
        const s = 7;
        const p1 = [anchor.x - s * Math.cos(ang - 0.4), anchor.y - s * Math.sin(ang - 0.4)];
        const p2 = [anchor.x - s * Math.cos(ang + 0.4), anchor.y - s * Math.sin(ang + 0.4)];
        children.push({
          kind: 'path',
          id: `${id}-head`,
          role: 'annotation',
          d: `M${round(anchor.x)},${round(anchor.y)}L${round(p1[0] as number)},${round(p1[1] as number)}L${round(p2[0] as number)},${round(p2[1] as number)}Z`,
          fill: stroke.paint,
        });
      }
    }
    if (label && a.kind === 'callout') {
      const pad = insets(a.style?.padding, 4);
      const w = label.width + pad.left + pad.right;
      const h = font.size * LINE_HEIGHT + pad.top + pad.bottom;
      const bx = label.anchor === 'middle' ? lx - w / 2 : label.anchor === 'end' ? lx - w + pad.right : lx - pad.left;
      const fill = ctx.paints.paint(a.style?.fill ?? theme.colors.background);
      children.push({
        kind: 'rect',
        id: `${id}-box`,
        role: 'annotation',
        x: round(bx),
        y: round(ly - vm.ascent - pad.top - (font.size * LINE_HEIGHT - vm.ascent - vm.descent) / 2),
        width: round(w),
        height: round(h),
        rx: a.style?.cornerRadius ?? 4,
        ...(fill !== undefined ? { fill } : {}),
        stroke,
      });
    }
    if (label) children.push(label);
    out.push({ kind: 'group', id, role: 'annotation', children, aria: { label: text || `Annotation ${a.id}` } });
  }
  return out;
}
