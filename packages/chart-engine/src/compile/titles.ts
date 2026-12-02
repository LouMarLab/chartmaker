/**
 * Chart title and subtitle with the Excel-parity text features (EL-03 rich text, EL-05 / FO-75 manual size and
 * position, FO-63…FO-69 font effects and text options). Titles that use none of them keep the compiler's original
 * code path (byte-identical scenes); this module handles the rest.
 *
 * Manual layout: `layout.x` / `layout.y` place the title box's top-left corner (fractions of the chart area) and
 * take it out of the flow, so the legend and plot area reflow into the space it used. `layout.w` / `layout.h` fix
 * the box size: text wraps to the width and is aligned vertically in the height (`style.text.verticalAlign`).
 *
 * @packageDocumentation
 */
import type { ChartTheme, FontSpec, SceneNode, TitleSpec } from '@chartmaker/contracts';
import type { Box } from '../layout/label-placement.js';
import type { IdFactory } from '../scene/ids.js';
import type { Insets, PaintRegistry } from '../scene/style.js';
import { resolveFont } from '../scene/style.js';
import { rotatedSize } from '../text/measure.js';
import type { StyledBlock, StyledRun, TextStyle } from '../text/styled.js';
import { centredBlockNode, directionRotation, resolveTextEffects, resolveTextStyle, richBlock, styleHasTextOptions, styledBlock, styledTextNode } from '../text/styled.js';
import { titleBoxMark, titlePadding } from './title-box.js';

/** True when a title uses rich text, manual layout, font effects or text options (the styled path). */
export function needsStyledTitle(t: TitleSpec | undefined, chartFont?: FontSpec): boolean {
  if (!t) return false;
  return !!t.runs?.length || t.layout !== undefined || styleHasTextOptions(t.style, chartFont);
}

/** True when a manual layout fixes the position (the element leaves the automatic flow). */
export function isManualPosition(l: TitleSpec['layout']): boolean {
  return !!l && (l.x !== undefined || l.y !== undefined);
}

/** Padding of a title box: the text options' margins replace the style's padding. */
export function textBoxPadding(style: TitleSpec['style']): Insets {
  const margins = style?.text?.margins;
  return titlePadding(margins !== undefined ? { ...style, padding: margins } : style);
}

/** Resolved style of a title and of its runs. */
export function titleTextStyles(
  t: TitleSpec,
  chartFont: FontSpec | undefined,
  defaults: { family: string; size: number; weight: number; color: string },
  paints: PaintRegistry,
): { style: TextStyle; runs?: StyledRun[] } {
  const fontSpec = t.style?.font ?? chartFont;
  const base = resolveFont(fontSpec, defaults);
  const style = resolveTextStyle(fontSpec, t.style?.text, base, paints);
  if (!t.runs?.length) return { style };
  const runs = t.runs.map((r) => {
    const merged: FontSpec = { ...fontSpec, ...r.font };
    const rb = resolveFont(merged, defaults);
    // A run's own colour wins over the element's text fill.
    const opts = r.font?.color !== undefined && t.style?.text ? { ...t.style.text, fill: undefined } : t.style?.text;
    return { text: r.text, style: resolveTextStyle(merged, opts, rb, paints) };
  });
  return { style, runs };
}

/** Inputs of {@link styledTitleMarks}. */
export interface StyledTitleInput {
  which: 'title' | 'subtitle';
  spec: TitleSpec;
  /** Plain text (tokens resolved) – the accessible name. */
  text: string;
  chartFont?: FontSpec;
  /** Box the automatic layout places the title in. */
  inner: Box;
  /** Chart area (manual layout fractions). */
  chart: Box;
  theme: ChartTheme;
  family: string;
  paints: PaintRegistry;
  ids: IdFactory;
  headingLevel: number;
}

/** Marks of a styled title and the height it takes from the automatic flow (0 when manual or overlaid). */
export function styledTitleMarks(input: StyledTitleInput): { marks: SceneNode[]; used: number } {
  const { which, spec: t, inner, chart, theme, paints, ids } = input;
  const isTitle = which === 'title';
  const defaults = {
    family: input.family,
    size: isTitle ? theme.fonts.title : theme.fonts.subtitle,
    weight: isTitle ? theme.fonts.titleWeight : theme.fonts.weight,
    color: isTitle ? theme.colors.text : theme.colors.textMuted,
  };
  const { style, runs } = titleTextStyles(t, input.chartFont, defaults, paints);
  const opts = t.style?.text;
  const fx = resolveTextEffects(opts, style.color, paints);
  const pad = textBoxPadding(t.style);
  const L = t.layout;
  const manual = isManualPosition(L);
  const rot = directionRotation(opts);
  const stacked = opts?.direction === 'stacked';
  const fixedW = L?.w !== undefined ? L.w * chart.width : undefined;
  const fixedH = L?.h !== undefined ? L.h * chart.height : undefined;
  const quarter = Math.abs(Math.abs(rot) - 90) < 1e-9;
  // Width available to the lines before rotation.
  const along = quarter ? (fixedH ?? inner.height) - pad.top - pad.bottom : (fixedW ?? inner.width) - pad.left - pad.right;
  const maxLines = fixedH !== undefined && !quarter ? Infinity : 2;
  const block: StyledBlock = runs ? richBlock(runs, Math.max(1, along), maxLines) : styledBlock(input.text, style, stacked ? Infinity : Math.max(1, along), maxLines, stacked);
  const rs = rot ? rotatedSize(block.width, block.height, rot) : { width: block.width, height: block.height };
  const boxW = fixedW ?? rs.width + pad.left + pad.right;
  const boxH = fixedH ?? rs.height + pad.top + pad.bottom;
  const align = t.align ?? 'start';
  const boxX = manual ? (L?.x ?? 0) * chart.width : align === 'start' ? inner.x : align === 'end' ? inner.x + inner.width - boxW : inner.x + (inner.width - boxW) / 2;
  const boxY = manual ? (L?.y ?? 0) * chart.height : inner.y;
  const box: Box = { x: boxX, y: boxY, width: boxW, height: boxH };
  const marks: SceneNode[] = [];
  const bg = titleBoxMark(ids.id(which, 'box'), which, box, t.style, paints, theme.colors.border);
  if (bg) marks.push(bg);
  // Content area and vertical alignment (FO-68).
  const cx0 = box.x + pad.left;
  const cw = Math.max(0, boxW - pad.left - pad.right);
  const cy0 = box.y + pad.top;
  const ch = Math.max(0, boxH - pad.top - pad.bottom);
  const va = opts?.verticalAlign ?? 'top';
  const vPos = va.startsWith('middle') ? 'middle' : va.startsWith('bottom') ? 'bottom' : 'top';
  const top = vPos === 'middle' ? cy0 + (ch - rs.height) / 2 : vPos === 'bottom' ? cy0 + ch - rs.height : cy0;
  const centred = va.endsWith('Centered');
  const plainText = runs ? runs.map((r) => r.text).join('') : input.text;
  const aria = isTitle ? { role: 'heading', level: input.headingLevel, label: plainText } : { label: plainText };
  const id = ids.id(which);
  if (rot || stacked || centred) {
    const cx = centred || rot || stacked ? cx0 + cw / 2 : cx0;
    marks.push(centredBlockNode(block, cx, top + rs.height / 2, rot, { id, role: which, aria }, fx));
  } else {
    const anchor = align === 'start' ? 'start' : align === 'end' ? 'end' : 'middle';
    const x = anchor === 'start' ? cx0 : anchor === 'end' ? cx0 + cw : cx0 + cw / 2;
    marks.push(styledTextNode(block, { id, role: which, x, y: top + block.baseline, anchor, aria }, fx));
  }
  const used = manual || t.overlay ? 0 : boxH + (isTitle ? 4 : 0);
  return { marks, used };
}
