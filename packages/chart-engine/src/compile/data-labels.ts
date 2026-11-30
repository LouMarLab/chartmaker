/**
 * Data labels: content assembly (value, series name, category, x value, percentage, field, bubble size),
 * candidate positions per mark type (Excel positions), and collision-avoiding placement with leader lines.
 *
 * @packageDocumentation
 */
import { hsl } from 'd3-color';
import type { ChartSpec, ChartTheme, DataLabelShape, DataLabelsSpec, SceneNode } from '@chartmaker/contracts';
import { fmt } from '../geometry/curves.js';
import type { BoundSeries } from '../data/bind.js';
import { cellKey } from '../data/table.js';
import { createFormatter } from '../format/number-format.js';
import type { Box, Candidate, LabelRequest } from '../layout/label-placement.js';
import { placeLabels } from '../layout/label-placement.js';
import type { ChartContext, DataLabelRequest } from '../plugins/types.js';
import { round, textMark } from '../scene/marks.js';
import { insets, mergeStyles, resolveFont } from '../scene/style.js';
import { LINE_HEIGHT, measureText, verticalMetrics } from '../text/measure.js';

/** Effective label settings for a point (chart → series → point). */
export function labelSpecFor(spec: ChartSpec, series: BoundSeries, x: string, index: number): DataLabelsSpec | undefined {
  const point = series.spec?.points?.find((p) => (p.match.x !== undefined ? String(p.match.x) === x : p.match.index === index));
  const merged = { ...spec.dataLabels, ...series.spec?.dataLabels, ...point?.dataLabel };
  const style = mergeStyles(spec.dataLabels?.style, series.spec?.dataLabels?.style, point?.dataLabel?.style);
  if (merged.visible !== true) return undefined;
  return { ...merged, style };
}

function selected(only: DataLabelsSpec['only'], series: BoundSeries, index: number): boolean {
  if (!only || only === 'all') return true;
  const defined = series.points.filter((p) => p.raw !== null);
  if (defined.length === 0) return false;
  if (only === 'first') return defined[0]?.index === index;
  if (only === 'last') return defined[defined.length - 1]?.index === index;
  const vals = defined.map((p) => p.raw as number);
  const min = Math.min(...vals);
  const max = Math.max(...vals);
  const p = series.points[index];
  return p?.raw === min || p?.raw === max;
}

/** Builds label text. */
export function labelText(ctx: ChartContext, req: DataLabelRequest, ls: DataLabelsSpec): string {
  const { series, point } = req;
  const contents = ls.contents ?? ['value'];
  const parts: string[] = [];
  const valueFmt = ls.numberFormat ? createFormatter(ls.numberFormat) : (v: number) => ctx.formatValue(series, v);
  for (const c of contents) {
    switch (c) {
      case 'value':
        if (point.raw !== null) parts.push(valueFmt(point.raw));
        break;
      case 'seriesName':
        parts.push(series.label);
        break;
      case 'categoryName':
        parts.push(ctx.bound.categories[point.index]?.label ?? point.xKey);
        break;
      case 'xValue':
        parts.push(ctx.bound.xKind === 'category' ? (ctx.bound.categories[point.index]?.label ?? point.xKey) : ctx.xScale(series).format(point.x));
        break;
      case 'percentage': {
        const total = ctx.allSeries
          .filter((s) => !s.hidden && s.type === series.type)
          .reduce((acc, s) => acc + Math.abs(s.points[point.index]?.raw ?? 0), 0);
        if (point.raw !== null && total > 0) parts.push(createFormatter(ls.percentFormat ?? '0%')(point.raw / total));
        break;
      }
      case 'field': {
        const f = ls.field ?? ctx.spec.encodings.label;
        const v = f ? point.extra[f] : undefined;
        if (v !== undefined && v !== null) parts.push(typeof v === 'number' && ls.numberFormat ? valueFmt(v) : cellKey(v));
        break;
      }
      default: {
        const size = ctx.spec.encodings.size;
        const v = size ? point.extra[size] : undefined;
        if (typeof v === 'number') parts.push(valueFmt(v));
      }
    }
  }
  return parts.join(ls.separator ?? ', ');
}

function candidates(req: DataLabelRequest, pos: string, w: number, h: number): Candidate[] {
  const off = 6;
  const at = (name: string): Candidate => {
    const b = req.bar;
    if (b) {
      // Bars: positions along the bar direction.
      const endIsMax = b.horizontal ? !b.negative : b.negative; // end in increasing screen coordinate
      if (b.horizontal) {
        const endX = endIsMax ? b.x + b.width : b.x;
        const baseX = endIsMax ? b.x : b.x + b.width;
        const cy = b.y + b.height / 2 - h / 2 - req.y;
        switch (name) {
          case 'center':
            return { dx: b.x + b.width / 2 - w / 2 - req.x, dy: cy };
          case 'insideEnd':
            return { dx: endIsMax ? endX - w - 4 - req.x : endX + 4 - req.x, dy: cy };
          case 'insideBase':
            return { dx: endIsMax ? baseX + 4 - req.x : baseX - w - 4 - req.x, dy: cy };
          default:
            return { dx: endIsMax ? endX + 4 - req.x : endX - w - 4 - req.x, dy: cy };
        }
      }
      const endY = endIsMax ? b.y + b.height : b.y;
      const baseY = endIsMax ? b.y : b.y + b.height;
      const cx = b.x + b.width / 2 - w / 2 - req.x;
      switch (name) {
        case 'center':
          return { dx: cx, dy: b.y + b.height / 2 - h / 2 - req.y };
        case 'insideEnd':
          return { dx: cx, dy: endIsMax ? endY - h - 3 - req.y : endY + 3 - req.y };
        case 'insideBase':
          return { dx: cx, dy: endIsMax ? baseY + 3 - req.y : baseY - h - 3 - req.y };
        default:
          return { dx: cx, dy: endIsMax ? endY + 3 - req.y : endY - h - 3 - req.y };
      }
    }
    switch (name) {
      case 'center':
        return { dx: -w / 2, dy: -h / 2 };
      case 'below':
        return { dx: -w / 2, dy: off };
      case 'left':
        return { dx: -w - off, dy: -h / 2 };
      case 'right':
        return { dx: off, dy: -h / 2 };
      default:
        return { dx: -w / 2, dy: -h - off };
    }
  };
  const order = req.bar ? [pos, 'outsideEnd', 'insideEnd', 'center'] : [pos, 'above', 'right', 'below', 'left'];
  return [...new Set(order)].map(at);
}

function contrastText(fill: string | undefined, theme: ChartTheme): string {
  if (!fill) return theme.colors.text;
  const c = hsl(fill);
  return Number.isNaN(c.l) ? theme.colors.text : c.l > 0.62 ? '#191919' : '#ffffff';
}

/**
 * Background path of a callout-shaped label (EL-78): rounded rectangle, ellipse, rectangle / rounded rectangle /
 * ellipse with a wedge pointing at the data point, or a rectangle with a line to it.
 */
export function calloutPath(shape: DataLabelShape, box: Box, anchor: [number, number], radius?: number): string {
  const { x, y, width: w, height: h } = box;
  const cx = x + w / 2;
  const cy = y + h / 2;
  const r = shape === 'roundRect' || shape === 'wedgeRoundRect' ? Math.min(radius ?? 4, w / 2, h / 2) : 0;
  const rect = r > 0
    ? `M${fmt(x + r)},${fmt(y)}H${fmt(x + w - r)}A${fmt(r)},${fmt(r)} 0 0 1 ${fmt(x + w)},${fmt(y + r)}V${fmt(y + h - r)}A${fmt(r)},${fmt(r)} 0 0 1 ${fmt(x + w - r)},${fmt(y + h)}H${fmt(x + r)}A${fmt(r)},${fmt(r)} 0 0 1 ${fmt(x)},${fmt(y + h - r)}V${fmt(y + r)}A${fmt(r)},${fmt(r)} 0 0 1 ${fmt(x + r)},${fmt(y)}Z`
    : `M${fmt(x)},${fmt(y)}H${fmt(x + w)}V${fmt(y + h)}H${fmt(x)}Z`;
  const rx = w / 2 + 3;
  const ry = h / 2 + 2;
  const ellipse = `M${fmt(cx - rx)},${fmt(cy)}A${fmt(rx)},${fmt(ry)} 0 1,0 ${fmt(cx + rx)},${fmt(cy)}A${fmt(rx)},${fmt(ry)} 0 1,0 ${fmt(cx - rx)},${fmt(cy)}Z`;
  const inside = anchor[0] >= x && anchor[0] <= x + w && anchor[1] >= y && anchor[1] <= y + h;
  // Wedge base: on the side facing the anchor, centred, 8 px wide.
  const dx = anchor[0] - cx;
  const dy = anchor[1] - cy;
  const vertical = Math.abs(dy) * w >= Math.abs(dx) * h;
  const base: [number, number, number, number] = vertical
    ? [cx - 4, dy > 0 ? y + h : y, cx + 4, dy > 0 ? y + h : y]
    : [dx > 0 ? x + w : x, cy - 4, dx > 0 ? x + w : x, cy + 4];
  const wedge = inside ? '' : `M${fmt(base[0])},${fmt(base[1])}L${fmt(anchor[0])},${fmt(anchor[1])}L${fmt(base[2])},${fmt(base[3])}Z`;
  switch (shape) {
    case 'ellipse':
      return ellipse;
    case 'wedgeEllipse':
      return ellipse + wedge;
    case 'wedgeRect':
    case 'wedgeRoundRect':
      return rect + wedge;
    case 'lineCallout':
      return inside ? rect : `${rect}M${fmt((base[0] + base[2]) / 2)},${fmt((base[1] + base[3]) / 2)}L${fmt(anchor[0])},${fmt(anchor[1])}`;
    default:
      return rect;
  }
}

/** Places requested labels and returns their marks. */
export function dataLabelMarks(ctx: ChartContext, requests: DataLabelRequest[], bounds: Box): SceneNode[] {
  type Payload = { text: string; ls: DataLabelsSpec; req: DataLabelRequest; inside: boolean };
  const reqs: LabelRequest<Payload>[] = [];
  const family = ctx.theme.fonts.family;
  for (const req of requests) {
    const ls = labelSpecFor(ctx.spec, req.series, req.point.xKey, req.point.index);
    if (!ls || !selected(ls.only, req.series, req.point.index)) continue;
    const text = labelText(ctx, req, ls);
    if (!text) continue;
    const { font } = resolveFont(ls.style?.font, { family, size: ctx.theme.fonts.label, weight: ctx.theme.fonts.weight, color: ctx.theme.colors.text });
    const pad = insets(ls.style?.padding, ls.style?.fill || (ls.shape && ls.shape !== 'rect') ? 3 : 0);
    const w = measureText(text, font) + pad.left + pad.right;
    const h = font.size * LINE_HEIGHT + pad.top + pad.bottom;
    const pos = !ls.position || ls.position === 'auto' ? req.defaultPosition : ls.position;
    const overlap = ls.overlap ?? (ls.leaderLines === false ? 'hide' : 'leader');
    reqs.push({
      key: `${req.series.key}:${req.point.index}`,
      anchorX: req.x,
      anchorY: req.y,
      width: w,
      height: h,
      candidates: candidates(req, pos, w, h),
      priority: Math.abs(req.point.raw ?? 0) / 1e12 + (ls.only && ls.only !== 'all' ? 1 : 0),
      overlap,
      payload: { text, ls, req, inside: req.bar !== undefined && pos !== 'outsideEnd' },
    });
  }
  const placed = placeLabels(reqs, bounds);
  const out: SceneNode[] = [];
  for (const p of placed) {
    if (!p.visible) continue;
    const { text, ls, req, inside } = p.request.payload;
    const id = ctx.ids.id('label', req.series.key, req.point.index);
    const seriesFill = ctx.seriesColor(req.series);
    const insideBar = inside && req.bar !== undefined && !p.leader && p.box.y >= req.bar.y - 1 && p.box.y + p.box.height <= req.bar.y + req.bar.height + 1 && p.box.x >= req.bar.x - 1 && p.box.x + p.box.width <= req.bar.x + req.bar.width + 1;
    const { font, color } = resolveFont(ls.style?.font, {
      family,
      size: ctx.theme.fonts.label,
      weight: ctx.theme.fonts.weight,
      color: insideBar ? contrastText(seriesFill, ctx.theme) : ctx.theme.colors.text,
    });
    const pad = insets(ls.style?.padding, ls.style?.fill || (ls.shape && ls.shape !== 'rect') ? 3 : 0);
    const vm = verticalMetrics(font);
    const lh = font.size * LINE_HEIGHT;
    const nodes: SceneNode[] = [];
    if (p.leader) {
      nodes.push({
        kind: 'line',
        id: `${id}-leader`,
        role: 'leader-line',
        x1: round(p.leader[0]),
        y1: round(p.leader[1]),
        x2: round(p.leader[2]),
        y2: round(p.leader[3]),
        stroke: ctx.paints.stroke(undefined, { color: ctx.theme.colors.textMuted, width: 1 }) ?? { paint: ctx.theme.colors.textMuted, width: 1 },
        aria: { hidden: true },
      });
    }
    const shaped = ls.shape !== undefined && ls.shape !== 'rect';
    const bgFill = ctx.paints.paint(ls.style?.fill ?? (shaped ? ctx.theme.colors.background : undefined));
    const bgStroke = ls.style?.stroke || shaped ? ctx.paints.stroke(ls.style?.stroke, { color: ctx.theme.colors.textMuted, width: 1 }) : undefined;
    if (shaped && ls.shape) {
      nodes.push({
        kind: 'path',
        id: `${id}-bg`,
        role: 'data-label',
        d: calloutPath(ls.shape, p.box, [req.x, req.y], ls.style?.cornerRadius),
        ...(bgFill !== undefined ? { fill: bgFill } : {}),
        ...(bgStroke ? { stroke: bgStroke } : {}),
      });
    } else if (bgFill !== undefined || bgStroke) {
      nodes.push({
        kind: 'rect',
        id: `${id}-bg`,
        role: 'data-label',
        x: round(p.box.x),
        y: round(p.box.y),
        width: round(p.box.width),
        height: round(p.box.height),
        ...(ls.style?.cornerRadius !== undefined ? { rx: ls.style.cornerRadius } : {}),
        ...(bgFill !== undefined ? { fill: bgFill } : {}),
        ...(bgStroke ? { stroke: bgStroke } : {}),
      });
    }
    nodes.push(
      textMark(
        `${id}-text`,
        'data-label',
        text,
        p.box.x + pad.left,
        p.box.y + pad.top + (lh - vm.ascent - vm.descent) / 2 + vm.ascent,
        font,
        color,
        'start',
        { datum: ctx.datum(req.series, req.point), aria: { hidden: true } },
      ),
    );
    out.push(nodes.length === 1 ? (nodes[0] as SceneNode) : { kind: 'group', id, role: 'data-label', children: nodes });
  }
  return out;
}
