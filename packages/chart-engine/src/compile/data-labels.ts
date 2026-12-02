/**
 * Data labels: content assembly (value, series name, category, x value, percentage, field, bubble size),
 * candidate positions per mark type (Excel positions), and collision-avoiding placement with leader lines.
 *
 * @packageDocumentation
 */
import { hsl } from 'd3-color';
import type { ChartSpec, ChartTheme, DataLabelShape, DataLabelsSpec, SceneFont, SceneNode } from '@chartmaker/contracts';
import { fmt } from '../geometry/curves.js';
import type { BoundSeries } from '../data/bind.js';
import { cellKey } from '../data/table.js';
import { createFormatter } from '../format/number-format.js';
import type { Box, Candidate, LabelRequest } from '../layout/label-placement.js';
import { placeLabels } from '../layout/label-placement.js';
import type { ChartContext, DataLabelRequest } from '../plugins/types.js';
import { round, textMark } from '../scene/marks.js';
import { insets, mergeStyles, resolveFont } from '../scene/style.js';
import { LINE_HEIGHT, measureText, rotatedSize, verticalMetrics } from '../text/measure.js';
import type { StyledBlock, TextStyle } from '../text/styled.js';
import { centredBlockNode, directionRotation, resolveTextEffects, resolveTextStyle, styleHasTextOptions, styledBlock, styledTextNode } from '../text/styled.js';

/** Size of the legend key drawn inside a data label (EL-67), as a fraction of the label font size. */
export const LABEL_KEY_SIZE = 0.75;
/** Gap between a data label's legend key and its text (px). */
export const LABEL_KEY_GAP = 4;

/** Styled data label (EL-67 legend key, EL-79 direction/angle/wrap/margins, FO-63…69, manual layout). */
interface StyledLabel {
  block: StyledBlock;
  style: TextStyle;
  rotate: number;
  /** Legend key size (0 = none). */
  key: number;
  pad: { top: number; right: number; bottom: number; left: number };
}

/** True when a label set needs the styled path. */
function labelNeedsStyled(ls: DataLabelsSpec): boolean {
  return ls.showLegendKey === true || ls.layout !== undefined || styleHasTextOptions(ls.style);
}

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
export function dataLabelMarks(ctx: ChartContext, requests: DataLabelRequest[], bounds: Box, chart?: Box): SceneNode[] {
  type Payload = { text: string; ls: DataLabelsSpec; req: DataLabelRequest; inside: boolean; styled?: StyledLabel };
  const reqs: LabelRequest<Payload>[] = [];
  const family = ctx.theme.fonts.family;
  for (const req of requests) {
    const ls = labelSpecFor(ctx.spec, req.series, req.point.xKey, req.point.index);
    if (!ls || !selected(ls.only, req.series, req.point.index)) continue;
    const text = labelText(ctx, req, ls);
    if (!text) continue;
    const { font } = resolveFont(ls.style?.font, { family, size: ctx.theme.fonts.label, weight: ctx.theme.fonts.weight, color: ctx.theme.colors.text });
    const pos = !ls.position || ls.position === 'auto' ? req.defaultPosition : ls.position;
    if (labelNeedsStyled(ls)) {
      const sl = styledLabel(ctx, ls, text, font, chart ?? bounds);
      const L = ls.layout;
      const cw = (chart ?? bounds).width;
      const chh = (chart ?? bounds).height;
      const w = L?.w !== undefined ? L.w * cw : (sl.rotate ? rotatedSize(sl.block.width + sl.key, sl.block.height, sl.rotate).width : sl.block.width + sl.key) + sl.pad.left + sl.pad.right;
      const h = L?.h !== undefined ? L.h * chh : (sl.rotate ? rotatedSize(sl.block.width + sl.key, sl.block.height, sl.rotate).height : Math.max(sl.block.height, sl.key)) + sl.pad.top + sl.pad.bottom;
      // Manual position: an offset from the automatic position (fractions of the chart, OOXML label layout).
      const moved = L?.x !== undefined || L?.y !== undefined;
      const shift = (c: Candidate): Candidate => ({ dx: c.dx + (L?.x ?? 0) * cw, dy: c.dy + (L?.y ?? 0) * chh });
      const cands = candidates(req, pos, w, h);
      reqs.push({
        key: `${req.series.key}:${req.point.index}`,
        anchorX: req.x,
        anchorY: req.y,
        width: w,
        height: h,
        candidates: moved ? [shift(cands[0] as Candidate)] : cands,
        priority: Math.abs(req.point.raw ?? 0) / 1e12 + (ls.only && ls.only !== 'all' ? 1 : 0) + (moved ? 2 : 0),
        overlap: moved ? 'allow' : (ls.overlap ?? (ls.leaderLines === false ? 'hide' : 'leader')),
        payload: { text, ls, req, inside: req.bar !== undefined && pos !== 'outsideEnd' && !moved, styled: sl },
      });
      continue;
    }
    const pad = insets(ls.style?.padding, ls.style?.fill || (ls.shape && ls.shape !== 'rect') ? 3 : 0);
    const w = measureText(text, font) + pad.left + pad.right;
    const h = font.size * LINE_HEIGHT + pad.top + pad.bottom;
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
    const { text, ls, req, inside, styled } = p.request.payload;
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
    if (styled) nodes.push(...styledLabelNodes(ctx, styled, ls, req, p.box, id, color));
    else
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

/** Measures a styled data label (font effects, text options, wrap, direction, margins, legend key). */
function styledLabel(ctx: ChartContext, ls: DataLabelsSpec, text: string, font: SceneFont, chart: Box): StyledLabel {
  const opts = ls.style?.text;
  const st = resolveTextStyle(ls.style?.font, opts, { font, color: ctx.theme.colors.text }, ctx.paints);
  const shaped = ls.style?.fill !== undefined || (ls.shape !== undefined && ls.shape !== 'rect');
  const pad = insets(opts?.margins ?? ls.style?.padding, shaped ? 3 : 0);
  const rotate = directionRotation(opts);
  const stacked = opts?.direction === 'stacked';
  const key = ls.showLegendKey ? Math.round(st.lineFont.size * LABEL_KEY_SIZE) + LABEL_KEY_GAP : 0;
  // Wrap (EL-79): at the manual width, else at 20 % of the chart width.
  const wrapAt = opts?.wrap ? Math.max(20, (ls.layout?.w !== undefined ? ls.layout.w * chart.width : chart.width * 0.2) - pad.left - pad.right - key) : Infinity;
  const block = styledBlock(text, st, wrapAt, Infinity, stacked);
  return { block, style: st, rotate, key, pad };
}

/** Text, legend key and decorations of a placed styled data label. */
function styledLabelNodes(ctx: ChartContext, sl: StyledLabel, ls: DataLabelsSpec, req: DataLabelRequest, box: Box, id: string, color: string): SceneNode[] {
  const out: SceneNode[] = [];
  const opts = ls.style?.text;
  // Colour may depend on the final placement (inside a bar): re-resolve with it.
  const st = resolveTextStyle(ls.style?.font, opts, { font: sl.style.lineFont, color }, ctx.paints);
  const block = st.fill === sl.style.fill && st.color === sl.style.color ? sl.block : styledBlock(sl.block.lines.map((l) => l.text).join('\n'), st, Infinity, Infinity, opts?.direction === 'stacked');
  const fx = resolveTextEffects(opts, st.color, ctx.paints);
  const inner = { x: box.x + sl.pad.left, y: box.y + sl.pad.top, width: box.width - sl.pad.left - sl.pad.right, height: box.height - sl.pad.top - sl.pad.bottom };
  const datum = ctx.datum(req.series, req.point);
  // Legend key (EL-67): the series swatch, a square (a short line for line-like series) before the text.
  const keyNode = (x: number, y: number): SceneNode => {
    const k = sl.key - LABEL_KEY_GAP;
    const lineLike = req.series.type === 'line' || req.series.type === 'scatter' || req.series.type === 'radar';
    if (lineLike) return { kind: 'line', id: `${id}-key`, role: 'data-label-key', x1: round(x), y1: round(y + k / 2), x2: round(x + k), y2: round(y + k / 2), stroke: { paint: ctx.seriesColor(req.series), width: 2 }, aria: { hidden: true } };
    const fill = ctx.paints.paint(ctx.seriesStyle(req.series, req.point).fill) ?? ctx.seriesColor(req.series);
    return { kind: 'rect', id: `${id}-key`, role: 'data-label-key', x: round(x), y: round(y), width: k, height: k, fill, aria: { hidden: true } };
  };
  const textBox = { x: inner.x + sl.key, y: inner.y, width: inner.width - sl.key, height: inner.height };
  const at = { id: `${id}-text`, role: 'data-label', aria: { hidden: true }, datum };
  if (sl.rotate || opts?.direction === 'stacked') {
    const cx = inner.x + inner.width / 2;
    const cy = inner.y + inner.height / 2;
    if (sl.key > 0) {
      // Key and text turn together: both are laid out in the label's own frame, centred on the box.
      const k = sl.key - LABEL_KEY_GAP;
      const bw = block.width + sl.key;
      out.push({
        kind: 'group',
        id: `${id}-content`,
        role: 'data-label',
        transform: { translate: [round(cx), round(cy)], ...(sl.rotate ? { rotate: sl.rotate } : {}) },
        children: [keyNode(-bw / 2, -block.height / 2 + (Math.min(block.height, block.lineHeight) - k) / 2), centredBlockNode(block, -bw / 2 + sl.key + block.width / 2, 0, 0, at, fx)],
      });
    } else out.push(centredBlockNode(block, cx, cy, sl.rotate, at, fx));
  } else {
    if (sl.key > 0) out.push(keyNode(inner.x, inner.y + (Math.min(inner.height, sl.block.lineHeight) - (sl.key - LABEL_KEY_GAP)) / 2));
    // Vertical alignment inside a manually sized box (FO-68); default: top, like the automatic box.
    const va = opts?.verticalAlign ?? 'top';
    const top = va.startsWith('middle') ? textBox.y + (textBox.height - block.height) / 2 : va.startsWith('bottom') ? textBox.y + textBox.height - block.height : textBox.y;
    const centred = va.endsWith('Centered');
    out.push(styledTextNode(block, { ...at, x: centred ? textBox.x + textBox.width / 2 : textBox.x, y: top + block.baseline, anchor: centred ? 'middle' : 'start' }, fx));
  }
  return out;
}
