/**
 * Legend layout and marks. Top/bottom legends flow entries into centred rows (wrapping, max 3 rows); left/right
 * legends stack entries in a column (labels truncated to 30 % of the chart width, as many rows as fit the height);
 * entries that do not fit end in a "+N more" note; inside/custom positions float
 * over the plot. Entries are ordered by `legend.order`, filtered by `legend.hidden` and relabelled by
 * `legend.labels`.
 *
 * @packageDocumentation
 */
import type { ChartTheme, LegendPosition, LegendSpec, SceneFont, SceneNode } from '@chartmaker/contracts';
import type { LegendItem } from '../plugins/types.js';
import type { IdFactory } from '../scene/ids.js';
import { markerMark, round, textMark } from '../scene/marks.js';
import type { PaintRegistry } from '../scene/style.js';
import { insets, resolveFont } from '../scene/style.js';
import { LINE_HEIGHT, measureText, truncateText, verticalMetrics } from '../text/measure.js';
import type { Box } from '../layout/label-placement.js';
import type { MarkerShape } from '@chartmaker/contracts';
import type { TextEffects, TextStyle } from '../text/styled.js';
import { blockFromLines, resolveTextEffects, resolveTextStyle, styleHasTextOptions, styledMeasure, styledTextNode, truncateWith } from '../text/styled.js';

const SWATCH = 12;
const SWATCH_GAP = 6;
const ITEM_GAP = 16;
const ROW_GAP = 4;
const MAX_ROWS = 3;

/** Applies order / hidden / labels / reverse from the legend spec. */
export function arrangeLegendItems(items: LegendItem[], spec: LegendSpec | undefined, reverseDefault: boolean): LegendItem[] {
  const hidden = new Set(spec?.hidden ?? []);
  let out = items.filter((i) => !hidden.has(i.key)).map((i) => ({ ...i, label: spec?.labels?.[i.key] ?? i.label }));
  if (spec?.reverse ?? reverseDefault) out = out.reverse();
  const order = spec?.order ?? [];
  if (order.length) {
    const rank = (k: string): number => {
      const r = order.indexOf(k);
      return r < 0 ? order.length : r;
    };
    out = out.map((item, i) => ({ item, i })).sort((a, b) => rank(a.item.key) - rank(b.item.key) || a.i - b.i).map((x) => x.item);
  }
  return out;
}

/** Placed legend entry. */
interface PlacedEntry {
  item: LegendItem;
  x: number;
  y: number;
  label: string;
  width: number;
  /** Styled label (per-entry formatting EL-14, font effects / text options FO-63…69). */
  text?: { style: TextStyle; fx?: TextEffects };
}

/** Extra inputs for styled legends (paints for gradients/effects, the chart box for manual layouts). */
export interface LegendTextContext {
  paints: PaintRegistry;
  chart: Box;
}

function manualLegend(spec: LegendSpec | undefined): boolean {
  const l = spec?.layout;
  return !!l && (l.x !== undefined || l.y !== undefined);
}

/** "+N more" note of a legend that could not show every entry (QA CM-16). */
export interface LegendMore {
  /** Entries not shown. */
  count: number;
  /** Position relative to the legend box (like entries). */
  x: number;
  y: number;
  /** Text width. */
  width: number;
}

/** Text of the overflow note. */
export function moreLabel(count: number): string {
  return `+${count} more`;
}

/** Legend layout result. */
export interface LegendLayout {
  /** Entries that did not fit (rendered as a "+N more" note). */
  more?: LegendMore;
  /** Space taken from each side of the chart (0 when overlaid). */
  reserve: { top: number; right: number; bottom: number; left: number };
  /** Placement function given the final plot/chart boxes. */
  entries: PlacedEntry[];
  box: Box;
  font: SceneFont;
  color: string;
  position: LegendPosition;
  inside: boolean;
  /** Placed by a manual layout (`box` is final). */
  manual?: boolean;
}

/** Computes legend size and reserved space within `area` (chart inner box). */
export function layoutLegend(
  items: LegendItem[],
  spec: LegendSpec | undefined,
  area: Box,
  theme: ChartTheme,
  family: string,
  text?: LegendTextContext,
): LegendLayout | undefined {
  if (spec?.visible === false || items.length === 0) return undefined;
  const fontDefaults = { family, size: theme.fonts.legend, weight: theme.fonts.weight, color: theme.colors.textMuted };
  const { font, color } = resolveFont(spec?.style?.font, fontDefaults);
  const pad = insets(spec?.style?.padding, 0);
  const position: LegendPosition = spec?.position ?? 'bottom';
  // Manual layout (EL-05, FO-75): placed at x/y, flowing in w × h, reserving no space.
  const L = spec?.layout;
  const manual = manualLegend(spec);
  if (text && (L?.w !== undefined || L?.h !== undefined)) {
    area = { ...area, ...(L?.w !== undefined ? { width: Math.max(1, L.w * text.chart.width - pad.left - pad.right) } : {}), ...(L?.h !== undefined ? { height: Math.max(1, L.h * text.chart.height - pad.top - pad.bottom) } : {}) };
  }
  const inside = position.startsWith('inside') || position === 'custom' || spec?.overlay === true || manual;
  // Per-entry styles (EL-14) and the legend's own font effects / text options (FO-63…69).
  const styleOf = (key: string): PlacedEntry['text'] => {
    const es = spec?.entryStyles?.[key];
    const base = spec?.style;
    if (!text || (!es && !styleHasTextOptions(base))) return undefined;
    const fontSpec = { ...base?.font, ...es?.font };
    const opts = es?.text || base?.text ? { ...base?.text, ...es?.text } : undefined;
    const st = resolveTextStyle(fontSpec, opts, resolveFont(fontSpec, fontDefaults), text.paints);
    const fx = resolveTextEffects(opts, st.color, text.paints);
    return { style: st, ...(fx ? { fx } : {}) };
  };
  const styles = items.map((i) => styleOf(i.key));
  const lh = Math.max(font.size, ...styles.map((t) => t?.style.lineFont.size ?? 0)) * LINE_HEIGHT;
  const rowH = Math.max(SWATCH, lh);
  const vertical = position === 'left' || position === 'right' || (inside && !(manual && L?.w !== undefined));
  const maxLabel = vertical ? Math.max(40, area.width * (manual && L?.w !== undefined ? 1 : 0.3) - SWATCH - SWATCH_GAP) : Math.max(40, area.width - SWATCH - SWATCH_GAP);
  const titleH = spec?.title ? rowH + ROW_GAP : 0;
  const labelled = items.map((item, i) => {
    const st = styles[i];
    if (st) {
      const m = styledMeasure(st.style);
      const label = truncateWith(item.label, m, maxLabel);
      return { item, label, width: SWATCH + SWATCH_GAP + m(label), text: st };
    }
    const label = truncateText(item.label, font, maxLabel);
    return { item, label, width: SWATCH + SWATCH_GAP + measureText(label, font) };
  });
  const entries: PlacedEntry[] = [];
  let more: LegendMore | undefined;
  const moreW = (n: number): number => measureText(moreLabel(n), font);
  let boxW: number;
  let boxH: number;
  if (vertical) {
    // Entries that would run past the available height are summarised as "+N more" (never silently dropped).
    const fit = Math.max(1, Math.floor((area.height - titleH + ROW_GAP) / (rowH + ROW_GAP)));
    const shown = labelled.length > fit ? labelled.slice(0, Math.max(0, fit - 1)) : labelled;
    const hiddenCount = labelled.length - shown.length;
    boxW = Math.max(...shown.map((l) => l.width), spec?.title ? measureText(spec.title, font) : 0, hiddenCount ? moreW(hiddenCount) : 0);
    let y = titleH;
    for (const l of shown) {
      entries.push({ ...l, x: 0, y });
      y += rowH + ROW_GAP;
    }
    if (hiddenCount) {
      more = { count: hiddenCount, x: 0, y, width: moreW(hiddenCount) };
      y += rowH + ROW_GAP;
    }
    boxH = y - ROW_GAP;
  } else {
    const rows: (typeof labelled)[] = [[]];
    let rowW = 0;
    let placed = 0;
    for (const l of labelled) {
      const cur = rows[rows.length - 1] as typeof labelled;
      if (cur.length && rowW + ITEM_GAP + l.width > area.width) {
        if (rows.length >= (manual && L?.h !== undefined ? Math.max(1, Math.floor((area.height - titleH + ROW_GAP) / (rowH + ROW_GAP))) : MAX_ROWS)) break;
        rows.push([l]);
        rowW = l.width;
      } else {
        rowW += (cur.length ? ITEM_GAP : 0) + l.width;
        cur.push(l);
      }
      placed++;
    }
    let hiddenCount = labelled.length - placed;
    if (hiddenCount > 0) {
      // Make room for the "+N more" note at the end of the last row.
      const last = rows[rows.length - 1] as typeof labelled;
      const width = (): number => last.reduce((s, l, i) => s + l.width + (i ? ITEM_GAP : 0), 0);
      while (last.length > 1 && width() + ITEM_GAP + moreW(hiddenCount) > area.width) {
        last.pop();
        hiddenCount++;
      }
    }
    const widths = rows.map((r, ri) => r.reduce((s, l, i) => s + l.width + (i ? ITEM_GAP : 0), 0) + (hiddenCount > 0 && ri === rows.length - 1 ? ITEM_GAP + moreW(hiddenCount) : 0));
    boxW = Math.max(...widths);
    rows.forEach((r, ri) => {
      let x = (boxW - (widths[ri] as number)) / 2;
      for (const l of r) {
        entries.push({ ...l, x, y: titleH + ri * (rowH + ROW_GAP) });
        x += l.width + ITEM_GAP;
      }
      if (hiddenCount > 0 && ri === rows.length - 1) more = { count: hiddenCount, x, y: titleH + ri * (rowH + ROW_GAP), width: moreW(hiddenCount) };
    });
    boxH = titleH + rows.length * rowH + (rows.length - 1) * ROW_GAP;
  }
  boxW += pad.left + pad.right;
  boxH += pad.top + pad.bottom;
  if (text && L?.w !== undefined) boxW = L.w * text.chart.width;
  if (text && L?.h !== undefined) boxH = L.h * text.chart.height;
  const gap = theme.spacing[3] ?? 12;
  const reserve = { top: 0, right: 0, bottom: 0, left: 0 };
  let box: Box;
  if (manual && text) box = { x: (L?.x ?? 0) * text.chart.width, y: (L?.y ?? 0) * text.chart.height, width: boxW, height: boxH };
  else if (inside) box = { x: 0, y: 0, width: boxW, height: boxH }; // placed against the plot later
  else {
    switch (position) {
      case 'top':
        reserve.top = boxH + gap;
        box = { x: area.x + (area.width - boxW) / 2, y: area.y, width: boxW, height: boxH };
        break;
      case 'left':
        reserve.left = boxW + gap;
        box = { x: area.x, y: area.y + (area.height - boxH) / 2, width: boxW, height: boxH };
        break;
      case 'right':
      case 'topRight':
      case 'bottomRight':
        reserve.right = boxW + gap;
        box = {
          x: area.x + area.width - boxW,
          y: position === 'topRight' ? area.y : position === 'bottomRight' ? area.y + area.height - boxH : area.y + (area.height - boxH) / 2,
          width: boxW,
          height: boxH,
        };
        break;
      case 'topLeft':
      case 'bottomLeft':
        reserve.left = boxW + gap;
        box = { x: area.x, y: position === 'topLeft' ? area.y : area.y + area.height - boxH, width: boxW, height: boxH };
        break;
      default:
        reserve.bottom = boxH + gap;
        box = { x: area.x + (area.width - boxW) / 2, y: area.y + area.height - boxH, width: boxW, height: boxH };
    }
  }
  return {
    reserve,
    ...(more ? { more: { ...more, x: more.x + pad.left, y: more.y + pad.top } } : {}),
    entries: entries.map((e) => ({ ...e, x: e.x + pad.left, y: e.y + pad.top })),
    box,
    font,
    color,
    position,
    inside,
    ...(manual && text ? { manual: true } : {}),
  };
}

/** Positions an inside/custom legend against the plot box. */
export function placeInsideLegend(layout: LegendLayout, plot: Box, chart: Box, spec: LegendSpec | undefined): Box {
  if (layout.manual) return layout.box;
  const m = 8;
  const { width, height } = layout.box;
  switch (layout.position) {
    case 'insideTopLeft':
      return { x: plot.x + m, y: plot.y + m, width, height };
    case 'insideBottomLeft':
      return { x: plot.x + m, y: plot.y + plot.height - height - m, width, height };
    case 'insideBottomRight':
      return { x: plot.x + plot.width - width - m, y: plot.y + plot.height - height - m, width, height };
    case 'custom':
      return { x: chart.x + (spec?.x ?? 0) * chart.width, y: chart.y + (spec?.y ?? 0) * chart.height, width, height };
    default:
      // insideTopRight, or any edge position with `overlay: true`
      return { x: plot.x + plot.width - width - m, y: plot.y + m, width, height };
  }
}

/** Legend marks. Each entry is a `legend-item` group with a transparent hit rect carrying the series key. */
export function legendMarks(
  layout: LegendLayout,
  box: Box,
  spec: LegendSpec | undefined,
  theme: ChartTheme,
  paints: PaintRegistry,
  ids: IdFactory,
): SceneNode {
  const children: SceneNode[] = [];
  const style = spec?.style;
  const bgFill = paints.paint(style?.fill ?? (layout.inside ? theme.colors.background : undefined));
  const bgStroke = paints.stroke(style?.stroke, { color: theme.colors.border, width: layout.inside ? 1 : 0 });
  if (bgFill !== undefined || bgStroke) {
    const shadow = paints.shadow(style?.shadow);
    children.push({
      kind: 'rect',
      id: ids.id('legend', 'bg'),
      role: 'legend',
      x: round(box.x - (layout.inside ? 6 : 0)),
      y: round(box.y - (layout.inside ? 4 : 0)),
      width: round(box.width + (layout.inside ? 12 : 0)),
      height: round(box.height + (layout.inside ? 8 : 0)),
      ...(style?.cornerRadius !== undefined ? { rx: style.cornerRadius } : layout.inside ? { rx: 4 } : {}),
      ...(bgFill !== undefined ? { fill: bgFill } : {}),
      ...(bgStroke ? { stroke: bgStroke } : {}),
      ...(shadow ? { shadow } : {}),
      ...(layout.inside && style?.opacity === undefined ? { opacity: 0.92 } : style?.opacity !== undefined ? { opacity: style.opacity } : {}),
    });
  }
  const lh = layout.font.size * LINE_HEIGHT;
  const rowH = Math.max(SWATCH, lh);
  const vm = verticalMetrics(layout.font);
  if (spec?.title) {
    children.push(textMark(ids.id('legend', 'title'), 'legend-label', spec.title, box.x, box.y + vm.ascent, { ...layout.font, weight: 600 }, layout.color));
  }
  layout.entries.forEach((e, i) => {
    const x = box.x + e.x;
    const y = box.y + e.y;
    const cy = y + rowH / 2;
    const key = e.item.key;
    const sw: SceneNode[] = [];
    const s = e.item.swatch;
    const sid = ids.id('legend', 'item', key, 'swatch');
    if (s.kind === 'rect') {
      sw.push({
        kind: 'rect',
        id: sid,
        role: 'legend-swatch',
        x: round(x),
        y: round(cy - SWATCH / 2),
        width: SWATCH,
        height: SWATCH,
        rx: 2,
        ...(s.fill !== undefined ? { fill: s.fill } : {}),
        ...(s.stroke ? { stroke: s.stroke } : {}),
      });
    }
    if (s.kind === 'line' || s.kind === 'lineMarker') {
      sw.push({
        kind: 'line',
        id: `${sid}-line`,
        role: 'legend-swatch',
        x1: round(x),
        y1: round(cy),
        x2: round(x + SWATCH),
        y2: round(cy),
        stroke: s.stroke ?? { paint: theme.colors.text, width: 2 },
      });
    }
    if ((s.kind === 'marker' || s.kind === 'lineMarker') && s.marker) {
      sw.push(
        markerMark(`${sid}-marker`, 'legend-swatch', s.marker.shape as MarkerShape, x + SWATCH / 2, cy, Math.min(s.marker.size, SWATCH - 2), s.marker.fill, s.marker.stroke),
      );
    }
    const label = e.text
      ? styledTextNode(
          blockFromLines([e.label], e.text.style),
          { id: ids.id('legend', 'item', key, 'label'), role: 'legend-label', x: x + SWATCH + SWATCH_GAP, y: cy + verticalMetrics(e.text.style.lineFont).capHeight / 2, anchor: 'start' },
          e.text.fx,
        )
      : textMark(ids.id('legend', 'item', key, 'label'), 'legend-label', e.label, x + SWATCH + SWATCH_GAP, cy + vm.capHeight / 2, layout.font, layout.color);
    children.push({
      kind: 'group',
      id: ids.id('legend', 'item', key),
      role: 'legend-item',
      ...(e.item.inactive ? { opacity: 0.4 } : {}),
      aria: { label: `${e.label}${e.item.inactive ? ' (hidden)' : ''}`, role: 'button', focusable: true },
      children: [
        {
          kind: 'rect',
          id: ids.id('legend', 'item', key, 'hit'),
          role: 'legend-item',
          x: round(x - 2),
          y: round(y - 2),
          width: round(e.width + 4),
          height: round(rowH + 4),
          datum: { seriesKey: e.item.seriesKey ?? key, index: -1 - i, values: { legendKey: key } },
          aria: { hidden: true },
        },
        ...sw,
        label,
      ],
    });
  });
  if (layout.more) {
    const m = layout.more;
    const text = moreLabel(m.count);
    children.push(
      textMark(ids.id('legend', 'more'), 'legend-label', text, box.x + m.x, box.y + m.y + rowH / 2 + vm.capHeight / 2, { ...layout.font, style: 'italic' }, layout.color, 'start', {
        aria: { label: `${m.count} more legend ${m.count === 1 ? 'entry' : 'entries'} not shown` },
      }),
    );
  }
  return { kind: 'group', id: ids.id('legend'), role: 'legend', children, aria: { label: 'Legend' } };
}
