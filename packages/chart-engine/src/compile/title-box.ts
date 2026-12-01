/**
 * Boxes behind chart, subtitle and axis titles (R-2.7.5, R-7.5.3, catalogue EL-05): when a title's style sets a fill
 * or a border, the engine reserves its padding (default 4 px) around the text and draws a rect with that fill,
 * border, corner radius, opacity and effect behind it. The rect is an ordinary scene node, so the SVG and Canvas
 * renderers and every exporter draw it.
 *
 * @packageDocumentation
 */
import type { ElementStyle, MarkRole, SceneNode } from '@chartmaker/contracts';
import type { Box } from '../layout/label-placement.js';
import { round } from '../scene/marks.js';
import type { Insets, PaintRegistry } from '../scene/style.js';
import { insets } from '../scene/style.js';

/** Default padding inside a title box (px). */
export const TITLE_BOX_PADDING = 4;

/** True when a title style asks for a box (a fill, or a visible border). */
export function hasTitleBox(style: ElementStyle | undefined): boolean {
  if (!style || style.visible === false) return false;
  const stroke = style.stroke;
  return style.fill !== undefined || (stroke !== undefined && stroke.visible !== false && (stroke.width ?? 1) > 0);
}

/** Padding around a title's text: the style's padding, else 4 px when it has a box, else none. */
export function titlePadding(style: ElementStyle | undefined): Insets {
  return insets(style?.padding, hasTitleBox(style) ? TITLE_BOX_PADDING : 0);
}

/** The background rect of a boxed title, or `null` when the style draws no box. */
export function titleBoxMark(id: string, role: MarkRole, box: Box, style: ElementStyle | undefined, paints: PaintRegistry, borderColor: string): SceneNode | null {
  if (!hasTitleBox(style) || !style) return null;
  const fill = paints.paint(style.fill);
  const stroke = paints.stroke(style.stroke, { color: borderColor, width: style.stroke ? 1 : 0 });
  const effect = paints.effect(style);
  if (fill === undefined && !stroke) return null;
  return {
    kind: 'rect',
    id,
    role,
    x: round(box.x),
    y: round(box.y),
    width: round(Math.max(0, box.width)),
    height: round(Math.max(0, box.height)),
    ...(style.cornerRadius !== undefined && style.cornerRadius > 0 ? { rx: style.cornerRadius } : {}),
    ...(fill !== undefined ? { fill } : {}),
    ...(stroke ? { stroke } : {}),
    ...(effect ? { shadow: effect } : {}),
    ...(style.opacity !== undefined && style.opacity < 1 ? { opacity: style.opacity } : {}),
  };
}
