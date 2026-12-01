/**
 * Axis measurement (space reserved for tick labels, titles and display-units labels) and axis / gridline marks.
 *
 * Side mapping: in a vertical chart `x` is at the bottom, `y` left, `x2` top, `y2` right; in a horizontal (bar)
 * chart `x` is left, `y` bottom, `x2` right, `y2` top. Tick labels sit at the plot edge of their side.
 *
 * @packageDocumentation
 */
import type { AxisSpec, ChartTheme, GridlineSpec, SceneFont, SceneNode, TitleSpec } from '@chartmaker/contracts';
import type { AxisScale } from '../scales/axis-scale.js';
import type { IdFactory } from '../scene/ids.js';
import { textMark, round } from '../scene/marks.js';
import type { Insets, PaintRegistry } from '../scene/style.js';
import { titleBoxMark, titlePadding } from './title-box.js';
import { resolveFont } from '../scene/style.js';
import { LINE_HEIGHT, measureText, verticalMetrics } from '../text/measure.js';
import type { TickLabelLayout } from '../layout/tick-labels.js';
import { layoutTickLabels } from '../layout/tick-labels.js';
import type { Box } from '../layout/label-placement.js';

/** Which side of the plot an axis is drawn on. */
export type Side = 'top' | 'right' | 'bottom' | 'left';

/** Measured axis. */
export interface AxisMeasure {
  side: Side;
  /** Thickness reserved outside the plot (px). */
  size: number;
  labels: TickLabelLayout;
  /** Combined title text (title + display units). */
  title?: string;
  labelFont: SceneFont;
  labelColor: string;
  titleFont: SceneFont;
  titleColor: string;
  /** Title style (box fill/border/corner radius) and its padding. */
  titleStyle?: TitleSpec['style'];
  titlePad: Insets;
  tickLength: number;
  labelOffset: number;
  showLabels: boolean;
}

const TICK_LEN = 5;

/** Text of a title spec. */
export function titleText(t: TitleSpec | string | undefined): string | undefined {
  if (t === undefined) return undefined;
  if (typeof t === 'string') return t || undefined;
  return t.visible === false || !t.text ? undefined : t.text;
}

function titleStyle(t: TitleSpec | string | undefined): TitleSpec['style'] {
  return typeof t === 'object' ? t.style : undefined;
}

/** Measures an axis for its side given its current scale. */
export function measureAxis(
  scale: AxisScale,
  spec: AxisSpec,
  side: Side,
  theme: ChartTheme,
  family: string,
  hideLabels = false,
): AxisMeasure {
  const lab = resolveFont(spec.labels?.style?.font, { family, size: theme.fonts.tick, weight: theme.fonts.weight, color: theme.colors.textMuted });
  const tit = resolveFont(titleStyle(spec.title)?.font, {
    family,
    size: theme.fonts.axisTitle,
    weight: 500,
    color: theme.colors.textMuted,
  });
  const showLabels = !hideLabels && spec.labels?.visible !== false && spec.labels?.position !== 'none';
  const horizontal = side === 'top' || side === 'bottom';
  const labels = showLabels
    ? layoutTickLabels(scale.ticks, lab.font, {
        orientation: horizontal ? 'horizontal' : 'vertical',
        overlap: spec.labels?.overlap ?? 'auto',
        rotation: spec.labels?.rotation ?? 'auto',
        interval: spec.labels?.interval ?? 'auto',
        allowWrap: scale.kind === 'category',
      })
    : { rotation: 0, interval: 1, stagger: false, lines: [], depth: 0, overhangStart: 0, overhangEnd: 0 };
  const tickLength = (spec.majorTickMark ?? 'none') === 'outside' || spec.majorTickMark === 'cross' ? TICK_LEN : 0;
  const labelOffset = spec.labels?.offset ?? 6;
  const baseTitle = titleText(spec.title);
  const title = baseTitle && scale.unitsLabel ? `${baseTitle} (${scale.unitsLabel})` : (baseTitle ?? scale.unitsLabel);
  const tStyle = titleStyle(spec.title);
  const titlePad = titlePadding(tStyle);
  const titleSize = title ? tit.font.size * LINE_HEIGHT + 6 + titlePad.top + titlePad.bottom : 0;
  const size = tickLength + (showLabels ? labelOffset + labels.depth : 0) + titleSize;
  return {
    side,
    size: Math.ceil(size),
    labels,
    ...(title ? { title } : {}),
    labelFont: lab.font,
    labelColor: lab.color,
    titleFont: tit.font,
    titleColor: tit.color,
    ...(tStyle ? { titleStyle: tStyle } : {}),
    titlePad,
    tickLength,
    labelOffset,
    showLabels,
  };
}

function gridSpec(g: boolean | GridlineSpec | undefined, dflt: boolean): GridlineSpec | undefined {
  if (g === undefined) return dflt ? {} : undefined;
  if (typeof g === 'boolean') return g ? {} : undefined;
  return g.visible === false ? undefined : g;
}

/** Gridline marks (minor first, then major) for one axis. */
export function gridlineMarks(
  scale: AxisScale,
  spec: AxisSpec,
  plot: Box,
  defaultMajor: boolean,
  theme: ChartTheme,
  paints: PaintRegistry,
  ids: IdFactory,
): SceneNode[] {
  const out: SceneNode[] = [];
  const along = scale.orientation === 'horizontal';
  const emit = (positions: number[], g: GridlineSpec | undefined, kind: 'major' | 'minor'): void => {
    if (!g) return;
    const stroke = paints.stroke(g.style, {
      color: kind === 'major' ? theme.colors.grid : theme.colors.gridMinor,
      width: theme.marks.gridWidth,
    });
    if (!stroke) return;
    positions.forEach((p, i) => {
      const px = crisp(p, stroke.width);
      const inside = along ? px >= plot.x - 0.5 && px <= plot.x + plot.width + 0.5 : px >= plot.y - 0.5 && px <= plot.y + plot.height + 0.5;
      if (!inside) return;
      out.push({
        kind: 'line',
        id: ids.id('grid', scale.axis, kind, i),
        role: 'gridline',
        ...(along
          ? { x1: px, y1: round(plot.y), x2: px, y2: round(plot.y + plot.height) }
          : { x1: round(plot.x), y1: px, x2: round(plot.x + plot.width), y2: px }),
        stroke,
        aria: { hidden: true },
      });
    });
  };
  emit(scale.minorPositions, gridSpec(spec.gridlines?.minor, false), 'minor');
  emit(scale.majorPositions, gridSpec(spec.gridlines?.major, defaultMajor), 'major');
  return out;
}

/** Snaps a coordinate to the pixel grid so odd-width hairlines are crisp. */
export function crisp(v: number, width: number): number {
  const w = Math.round(width);
  return w % 2 === 1 ? Math.round(v - 0.5) + 0.5 : Math.round(v);
}

/** Inputs of {@link axisMarks}. */
export interface AxisMarkInput {
  scale: AxisScale;
  spec: AxisSpec;
  measure: AxisMeasure;
  plot: Box;
  /** Position of the axis line across the plot (px on the perpendicular axis), from the other scale's baseline. */
  linePosition: number;
  /** Draw tick marks and labels at the axis line instead of the plot edge (labels "next to axis"). */
  followLine?: boolean;
  /** Draw the axis line by default (category axes: yes, value axes: no — Excel 2013+). */
  defaultLine: boolean;
  theme: ChartTheme;
  paints: PaintRegistry;
  ids: IdFactory;
}

/** Axis line, tick marks, tick labels and title. */
export function axisMarks(input: AxisMarkInput): SceneNode {
  const { scale, spec, measure, plot, theme, paints, ids } = input;
  const side = measure.side;
  const horizontal = side === 'top' || side === 'bottom';
  const children: SceneNode[] = [];
  const outward = side === 'bottom' || side === 'right' ? 1 : -1;
  // Edge of the plot on this side (or the axis line, when ticks and labels follow it).
  const plotEdge = side === 'bottom' ? plot.y + plot.height : side === 'top' ? plot.y : side === 'left' ? plot.x : plot.x + plot.width;
  const edge = input.followLine ? input.linePosition : plotEdge;

  const lineStroke = input.defaultLine || spec.line
    ? paints.stroke(spec.line, { color: theme.colors.axis, width: theme.marks.axisWidth })
    : undefined;
  if (lineStroke) {
    const lp = crisp(input.linePosition, lineStroke.width);
    children.push({
      kind: 'line',
      id: ids.id('axis', scale.axis, 'line'),
      role: 'axis-line',
      ...(horizontal
        ? { x1: round(plot.x), y1: lp, x2: round(plot.x + plot.width), y2: lp }
        : { x1: lp, y1: round(plot.y), x2: lp, y2: round(plot.y + plot.height) }),
      stroke: lineStroke,
      aria: { hidden: true },
    });
  }

  const tickStroke = { paint: theme.colors.axis, width: theme.marks.axisWidth };
  const tickMarks = (positions: number[], type: AxisSpec['majorTickMark'], len: number, kind: string): void => {
    if (!type || type === 'none') return;
    const a = type === 'inside' ? -len : type === 'cross' ? -len : 0;
    const b = type === 'inside' ? 0 : len;
    positions.forEach((p, i) => {
      const px = crisp(p, 1);
      const e0 = edge + outward * a;
      const e1 = edge + outward * b;
      children.push({
        kind: 'line',
        id: ids.id('axis', scale.axis, kind, i),
        role: 'axis-tick',
        ...(horizontal ? { x1: px, y1: round(e0), x2: px, y2: round(e1) } : { x1: round(e0), y1: px, x2: round(e1), y2: px }),
        stroke: tickStroke,
        aria: { hidden: true },
      });
    });
  };
  tickMarks(scale.majorPositions, spec.majorTickMark, TICK_LEN, 'tick');
  tickMarks(scale.minorPositions, spec.minorTickMark, TICK_LEN / 2, 'minortick');

  // Tick labels.
  if (measure.showLabels) {
    const L = measure.labels;
    const font = measure.labelFont;
    const vm = verticalMetrics(font);
    const lh = font.size * LINE_HEIGHT;
    const start = edge + outward * (measure.tickLength + measure.labelOffset);
    scale.ticks.forEach((t, i) => {
      if (i % L.interval !== 0) return;
      const lines = L.lines[i] ?? [t.label];
      const id = ids.id('axis', scale.axis, 'label', i);
      if (!horizontal) {
        const x = start;
        const y = t.pos + vm.capHeight / 2;
        children.push(textMark(id, 'axis-label', lines, x, y, font, measure.labelColor, side === 'left' ? 'end' : 'start'));
        return;
      }
      if (L.rotation === 0) {
        const row = L.stagger && (i / L.interval) % 2 === 1 ? 1 : 0;
        const y =
          side === 'bottom'
            ? start + vm.ascent + row * lh * lines.length + (lh - vm.ascent - vm.descent) / 2
            : start - (lines.length - 1) * lh - vm.descent - row * lh * lines.length;
        children.push(textMark(id, 'axis-label', lines, t.pos, y, font, measure.labelColor, 'middle'));
        return;
      }
      const theta = (Math.abs(L.rotation) * Math.PI) / 180;
      const half = vm.capHeight / 2;
      const x = t.pos + half * Math.sin(theta);
      const y = start + outward * half * Math.cos(theta) + (side === 'bottom' ? 0 : 0);
      children.push(
        textMark(id, 'axis-label', lines, x, side === 'bottom' ? y : y, font, measure.labelColor, side === 'bottom' ? 'end' : 'start', {
          rotate: L.rotation,
        }),
      );
    });
  }

  // Title (+ display units).
  if (measure.title) {
    const f = measure.titleFont;
    const vm = verticalMetrics(f);
    const outer = plotEdge + outward * measure.size;
    const id = ids.id('axis', scale.axis, 'title');
    const tp = measure.titlePad;
    const textW = measureText(measure.title, f);
    if (horizontal) {
      const y = side === 'bottom' ? outer - vm.descent - 1 - tp.bottom : outer + vm.ascent + 1 + tp.top;
      const cx = plot.x + plot.width / 2;
      const bg = titleBoxMark(`${id}-box`, 'axis-title', { x: cx - textW / 2 - tp.left, y: y - vm.ascent - tp.top, width: textW + tp.left + tp.right, height: vm.ascent + vm.descent + tp.top + tp.bottom }, measure.titleStyle, paints, theme.colors.border);
      if (bg) children.push(bg);
      children.push(textMark(id, 'axis-title', measure.title, cx, y, f, measure.titleColor, 'middle'));
    } else {
      // Rotated text: the glyphs' ascent points away from the plot on the left (−90°) and towards it on the right (90°).
      const x = side === 'left' ? outer + vm.ascent + 1 + tp.top : outer - vm.ascent - 1 - tp.top;
      const rotate = side === 'left' ? -90 : 90;
      const cy = plot.y + plot.height / 2;
      const across = side === 'left' ? { from: x - vm.ascent - tp.top, to: x + vm.descent + tp.bottom } : { from: x - vm.descent - tp.bottom, to: x + vm.ascent + tp.top };
      const along = side === 'left' ? { from: cy - textW / 2 - tp.right, to: cy + textW / 2 + tp.left } : { from: cy - textW / 2 - tp.left, to: cy + textW / 2 + tp.right };
      const bg = titleBoxMark(`${id}-box`, 'axis-title', { x: across.from, y: along.from, width: across.to - across.from, height: along.to - along.from }, measure.titleStyle, paints, theme.colors.border);
      if (bg) children.push(bg);
      children.push(textMark(id, 'axis-title', measure.title, x, cy, f, measure.titleColor, 'middle', { rotate }));
    }
  }

  return { kind: 'group', id: ids.id('axis', scale.axis), role: 'axis', children, aria: { label: `${scale.axis} axis` } };
}
