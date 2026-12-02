/**
 * Scene → native, editable PowerPoint shapes (PptxGenJS): rectangles / rounded rectangles, lines, ellipses, text
 * boxes and free-form `custGeom` paths (M/L/C/Q/Z, arcs already converted to cubics) with solid fills and
 * transparency. Pure: produces a list of shape operations that {@link applyNativeOps} adds to a slide, so the
 * mapping is testable without PptxGenJS.
 *
 * Unsupported natively (PptxGenJS fills are solid only): gradients, patterns, and marks that rely on clipping
 * (geometry outside their clip rectangle). {@link nativeSupport} reports these so the exporter falls back to a
 * high-resolution image for that chart and records why. Drop shadows are omitted (noted, not a fallback).
 *
 * @packageDocumentation
 */
import type { Scene, SceneNode, ScenePaint, SceneStroke, TextMark } from '@chartmaker/contracts';
import { LINE_HEIGHT, parsePath, verticalMetrics } from '@chartmaker/chart-engine';
import type PptxGenJS from 'pptxgenjs';
import { sceneFeatures } from '../scene/scene-utils.js';
import { parseColor, toHex } from '../util.js';

/** 2-D affine matrix [a, b, c, d, e, f]: x' = a·x + c·y + e, y' = b·x + d·y + f. */
export type Matrix = [number, number, number, number, number, number];

const IDENTITY: Matrix = [1, 0, 0, 1, 0, 0];

/** m1 · m2 (apply m2 first). */
export function multiply(m1: Matrix, m2: Matrix): Matrix {
  const [a1, b1, c1, d1, e1, f1] = m1;
  const [a2, b2, c2, d2, e2, f2] = m2;
  return [a1 * a2 + c1 * b2, b1 * a2 + d1 * b2, a1 * c2 + c1 * d2, b1 * c2 + d1 * d2, a1 * e2 + c1 * f2 + e1, b1 * e2 + d1 * f2 + f1];
}

/** Applies a matrix to a point. */
export function apply(m: Matrix, x: number, y: number): [number, number] {
  return [m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]];
}

const scaleOf = (m: Matrix): number => Math.sqrt(Math.abs(m[0] * m[3] - m[1] * m[2]));
const rotationOf = (m: Matrix): number => (Math.atan2(m[1], m[0]) * 180) / Math.PI;
const axisAligned = (m: Matrix): boolean => Math.abs(m[1]) < 1e-9 && Math.abs(m[2]) < 1e-9 && m[0] > 0 && m[3] > 0;

/** Solid colour for PPTX (`RRGGBB`) plus transparency 0–100. */
export interface PptxColor {
  color: string;
  transparency: number;
}

/** A line style. */
export interface NativeLine {
  color: string;
  transparency: number;
  /** Width in pt. */
  width: number;
  dashType: 'solid' | 'dash' | 'dashDot' | 'lgDash' | 'sysDash' | 'sysDot';
}

/** Free-form path point (inches, relative to the shape's top-left). */
export type NativePoint =
  | { x: number; y: number; moveTo?: boolean }
  | { x: number; y: number; curve: { type: 'cubic'; x1: number; y1: number; x2: number; y2: number } }
  | { x: number; y: number; curve: { type: 'quadratic'; x1: number; y1: number } }
  | { close: true };

/** One native shape operation (all geometry in inches, slide coordinates). */
export type NativeOp =
  | { op: 'rect'; x: number; y: number; w: number; h: number; radius?: number; fill?: PptxColor; line?: NativeLine; name: string }
  | { op: 'ellipse'; x: number; y: number; w: number; h: number; fill?: PptxColor; line?: NativeLine; name: string }
  | { op: 'line'; x: number; y: number; w: number; h: number; flipH: boolean; flipV: boolean; line: NativeLine; name: string }
  | { op: 'custGeom'; x: number; y: number; w: number; h: number; points: NativePoint[]; fill?: PptxColor; line?: NativeLine; name: string }
  | {
      op: 'text';
      text: string;
      x: number;
      y: number;
      w: number;
      h: number;
      rotate: number;
      fontSize: number;
      bold: boolean;
      italic: boolean;
      color: string;
      transparency: number;
      align: 'left' | 'center' | 'right';
      lineSpacing?: number;
      /** Character spacing in pt (FO-67). */
      charSpacing?: number;
      /** Glyph outline (FO-65). */
      outline?: { color: string; size: number };
      name: string;
    }
  | { op: 'image'; x: number; y: number; w: number; h: number; data: string; name: string };

/** Result of {@link nativeSupport}. */
export interface NativeSupport {
  ok: boolean;
  /** Why the scene cannot be drawn with native shapes (empty when ok). */
  reasons: string[];
  /** Approximations that do not force a fallback (e.g. shadows omitted). */
  notes: string[];
}

/** Checks whether a scene can be exported as native shapes. */
export function nativeSupport(scene: Scene): NativeSupport {
  const f = sceneFeatures(scene);
  const reasons: string[] = [];
  const notes: string[] = [];
  if (f.gradients) reasons.push(`${f.gradients} gradient fill(s)`);
  if (f.patterns) reasons.push(`${f.patterns} pattern fill(s)`);
  if (f.clippedOverflow) reasons.push(`${f.clippedOverflow} mark(s) that need clipping`);
  if (f.mirrored) reasons.push(`${f.mirrored} mirrored text reflection(s)`);
  if (f.shadows) notes.push(`${f.shadows} drop shadow(s) omitted`);
  return { ok: reasons.length === 0, reasons, notes };
}

function color(p: ScenePaint | undefined, opacity: number): PptxColor | undefined {
  if (p === undefined || typeof p !== 'string') return undefined;
  const c = parseColor(p);
  if (!c) return undefined;
  const a = c.a * opacity;
  if (a <= 0.001) return undefined;
  return { color: toHex(c).slice(1).toUpperCase(), transparency: Math.round((1 - Math.min(1, a)) * 100) };
}

function dashType(s: SceneStroke): NativeLine['dashType'] {
  const d = s.dash?.filter((v) => v > 0) ?? [];
  if (d.length < 2) return 'solid';
  const ratio = (d[0] as number) / Math.max(0.1, s.width);
  if (d.length >= 4) return 'dashDot';
  if (ratio <= 1.5) return 'sysDot';
  if (ratio <= 3.5) return 'sysDash';
  if (ratio <= 6) return 'dash';
  return 'lgDash';
}

function line(s: SceneStroke | undefined, opacity: number, scale: number): NativeLine | undefined {
  if (!s || s.width <= 0) return undefined;
  const c = color(s.paint, opacity * (s.opacity ?? 1));
  if (!c) return undefined;
  return { ...c, width: Math.max(0.25, s.width * scale * 72), dashType: dashType(s) };
}

/** Free-form points (inches, absolute) of path data under a matrix. */
function pathPoints(d: string, m: Matrix): NativePoint[] {
  const out: NativePoint[] = [];
  for (const c of parsePath(d)) {
    if (c.type === 'Z') out.push({ close: true });
    else if (c.type === 'M' || c.type === 'L') {
      const [x, y] = apply(m, c.x, c.y);
      out.push(c.type === 'M' ? { x, y, moveTo: true } : { x, y });
    } else if (c.type === 'C') {
      const [x1, y1] = apply(m, c.x1, c.y1);
      const [x2, y2] = apply(m, c.x2, c.y2);
      const [x, y] = apply(m, c.x, c.y);
      out.push({ x, y, curve: { type: 'cubic', x1, y1, x2, y2 } });
    } else {
      const [x1, y1] = apply(m, c.x1, c.y1);
      const [x, y] = apply(m, c.x, c.y);
      out.push({ x, y, curve: { type: 'quadratic', x1, y1 } });
    }
  }
  return out;
}

const MIN = 0.001;

/** Turns absolute points into a custGeom op (points relative to the bounding box). */
function custGeom(points: NativePoint[], name: string, fill: PptxColor | undefined, ln: NativeLine | undefined): NativeOp | null {
  const xs: number[] = [];
  const ys: number[] = [];
  for (const p of points) {
    if ('close' in p) continue;
    xs.push(p.x);
    ys.push(p.y);
    if ('curve' in p) {
      xs.push(p.curve.x1);
      ys.push(p.curve.y1);
      if (p.curve.type === 'cubic') {
        xs.push(p.curve.x2);
        ys.push(p.curve.y2);
      }
    }
  }
  if (xs.length < 2) return null;
  const x0 = Math.min(...xs);
  const y0 = Math.min(...ys);
  const w = Math.max(MIN, Math.max(...xs) - x0);
  const h = Math.max(MIN, Math.max(...ys) - y0);
  const rel = points.map((p): NativePoint => {
    if ('close' in p) return p;
    if ('curve' in p) {
      if (p.curve.type === 'cubic') {
        return { x: p.x - x0, y: p.y - y0, curve: { type: 'cubic', x1: p.curve.x1 - x0, y1: p.curve.y1 - y0, x2: p.curve.x2 - x0, y2: p.curve.y2 - y0 } };
      }
      return { x: p.x - x0, y: p.y - y0, curve: { type: 'quadratic', x1: p.curve.x1 - x0, y1: p.curve.y1 - y0 } };
    }
    return p.moveTo ? { x: p.x - x0, y: p.y - y0, moveTo: true } : { x: p.x - x0, y: p.y - y0 };
  });
  return { op: 'custGeom', x: x0, y: y0, w, h, points: rel, ...(fill ? { fill } : {}), ...(ln ? { line: ln } : {}), name };
}

function textOp(t: TextMark, m: Matrix, opacity: number, scale: number): NativeOp | null {
  const lines = t.lines ?? [t.text];
  if (!lines.some((l) => l.trim())) return null;
  const c = color(t.fill, opacity);
  if (!c) return null;
  const oc = t.stroke ? color(t.stroke.paint, opacity) : undefined;
  const outline = t.stroke && oc ? { color: oc.color, size: Math.round(t.stroke.width * scale * 72 * 100) / 100 } : undefined;
  const vm = verticalMetrics(t.font);
  const lh = t.lineHeight ?? t.font.size * LINE_HEIGHT;
  // Text box in scene px around the anchor (x, baseline y), before rotation. Slack so PowerPoint never wraps.
  const w = t.width * 1.08 + t.font.size * 0.5;
  const h = vm.ascent + vm.descent + lh * (lines.length - 1);
  const left = t.anchor === 'middle' ? t.x - w / 2 : t.anchor === 'end' ? t.x - w : t.x;
  const top = t.y - vm.ascent;
  // Rotation is about (x, y) in the scene; PowerPoint rotates about the box centre.
  const rot = (t.rotate ?? 0) * (Math.PI / 180);
  const cx0 = left + w / 2 - t.x;
  const cy0 = top + h / 2 - t.y;
  const cx = t.x + cx0 * Math.cos(rot) - cy0 * Math.sin(rot);
  const cy = t.y + cx0 * Math.sin(rot) + cy0 * Math.cos(rot);
  const [px, py] = apply(m, cx, cy);
  const W = w * scale;
  const H = h * scale;
  return {
    op: 'text',
    text: lines.join('\n'),
    x: px - W / 2,
    y: py - H / 2,
    w: W,
    h: H,
    rotate: (t.rotate ?? 0) + rotationOf(m),
    fontSize: t.font.size * scale * 72,
    bold: t.font.weight >= 600,
    italic: t.font.style === 'italic',
    color: c.color,
    transparency: c.transparency,
    align: t.anchor === 'middle' ? 'center' : t.anchor === 'end' ? 'right' : 'left',
    ...(lines.length > 1 ? { lineSpacing: lh * scale * 72 } : {}),
    ...(t.letterSpacing !== undefined ? { charSpacing: Math.round(t.letterSpacing * scale * 72 * 100) / 100 } : {}),
    ...(outline ? { outline } : {}),
    name: t.id,
  };
}

function groupMatrix(n: Extract<SceneNode, { kind: 'group' }>): Matrix {
  let m = IDENTITY;
  const t = n.transform;
  if (!t) return m;
  if (t.translate) m = multiply(m, [1, 0, 0, 1, t.translate[0], t.translate[1]]);
  if (t.rotate) {
    const r = (t.rotate * Math.PI) / 180;
    m = multiply(m, [Math.cos(r), Math.sin(r), -Math.sin(r), Math.cos(r), 0, 0]);
  }
  if (t.scale !== undefined && t.scale !== 1) m = multiply(m, [t.scale, 0, 0, t.scale, 0, 0]);
  if (t.scaleY !== undefined && t.scaleY !== 1) m = multiply(m, [1, 0, 0, t.scaleY, 0, 0]);
  return m;
}

function invisible(n: SceneNode): boolean {
  switch (n.kind) {
    case 'circle':
      return n.r <= 0 || (n.fill === undefined && n.stroke === undefined);
    case 'rect':
    case 'path':
    case 'polyline':
      return n.fill === undefined && n.stroke === undefined;
    default:
      return false;
  }
}

/**
 * Converts a scene into native shape operations placed in `box` (inches). The scene is scaled uniformly to fit
 * the box and centred. Call {@link nativeSupport} first: gradient/pattern paints are skipped here.
 */
export function sceneToNativeOps(scene: Scene, box: { x: number; y: number; w: number; h: number }): NativeOp[] {
  const k = Math.min(box.w / scene.width, box.h / scene.height);
  const ox = box.x + (box.w - scene.width * k) / 2;
  const oy = box.y + (box.h - scene.height * k) / 2;
  const base: Matrix = [k, 0, 0, k, ox, oy];
  const ops: NativeOp[] = [];
  const visit = (n: SceneNode, m: Matrix, inherited: number): void => {
    const o = inherited * (n.opacity !== undefined ? Math.max(0, Math.min(1, n.opacity)) : 1);
    if (o <= 0.001) return;
    const s = scaleOf(m);
    if (n.kind === 'group') {
      const gm = multiply(m, groupMatrix(n));
      for (const c of n.children) visit(c, gm, o);
      return;
    }
    if (invisible(n)) return;
    switch (n.kind) {
      case 'rect': {
        const fill = color(n.fill, o);
        const ln = line(n.stroke, o, s);
        if (!fill && !ln) return;
        if (axisAligned(m)) {
          const [x, y] = apply(m, Math.min(n.x, n.x + n.width), Math.min(n.y, n.y + n.height));
          const w = Math.abs(n.width) * m[0];
          const h = Math.abs(n.height) * m[3];
          ops.push({ op: 'rect', x, y, w: Math.max(MIN, w), h: Math.max(MIN, h), ...(n.rx ? { radius: Math.min(n.rx * m[0], w / 2, h / 2) } : {}), ...(fill ? { fill } : {}), ...(ln ? { line: ln } : {}), name: n.id });
        } else {
          const d = `M${n.x},${n.y}L${n.x + n.width},${n.y}L${n.x + n.width},${n.y + n.height}L${n.x},${n.y + n.height}Z`;
          const op = custGeom(pathPoints(d, m), n.id, fill, ln);
          if (op) ops.push(op);
        }
        return;
      }
      case 'circle': {
        const fill = color(n.fill, o);
        const ln = line(n.stroke, o, s);
        if (!fill && !ln) return;
        const [cx, cy] = apply(m, n.cx, n.cy);
        const r = n.r * s;
        ops.push({ op: 'ellipse', x: cx - r, y: cy - r, w: 2 * r, h: 2 * r, ...(fill ? { fill } : {}), ...(ln ? { line: ln } : {}), name: n.id });
        return;
      }
      case 'line': {
        const ln = line(n.stroke, o, s);
        if (!ln) return;
        const [x1, y1] = apply(m, n.x1, n.y1);
        const [x2, y2] = apply(m, n.x2, n.y2);
        ops.push({ op: 'line', x: Math.min(x1, x2), y: Math.min(y1, y2), w: Math.abs(x2 - x1), h: Math.abs(y2 - y1), flipH: x2 < x1, flipV: y2 < y1, line: ln, name: n.id });
        return;
      }
      case 'polyline': {
        if (n.points.length < 2) return;
        const d = n.points.map(([x, y], i) => `${i ? 'L' : 'M'}${x},${y}`).join('') + (n.closed ? 'Z' : '');
        const op = custGeom(pathPoints(d, m), n.id, n.closed ? color(n.fill, o) : undefined, line(n.stroke, o, s));
        if (op && (('fill' in op && op.fill) || ('line' in op && op.line))) ops.push(op);
        return;
      }
      case 'path': {
        if (!n.d) return;
        const op = custGeom(pathPoints(n.d, m), n.id, color(n.fill, o), line(n.stroke, o, s));
        if (op && (('fill' in op && op.fill) || ('line' in op && op.line))) ops.push(op);
        return;
      }
      case 'text': {
        const op = textOp(n, m, o, s);
        if (op) ops.push(op);
        return;
      }
      default: {
        const [x, y] = apply(m, n.x, n.y);
        ops.push({ op: 'image', x, y, w: n.width * s, h: n.height * s, data: n.href, name: n.id });
      }
    }
  };
  visit(scene.root, base, 1);
  return ops;
}

/** Font used for native text (PPTX cannot embed fonts; PowerPoint substitutes when Inter is not installed). */
export const NATIVE_FONT_FACE = 'Inter';

/** Adds native shape operations to a PptxGenJS slide. */
export function applyNativeOps(pptx: PptxGenJS, slide: PptxGenJS.Slide, ops: NativeOp[]): void {
  const lineProps = (l: NativeLine | undefined): PptxGenJS.ShapeLineProps =>
    l ? { color: l.color, transparency: l.transparency, width: l.width, dashType: l.dashType } : { type: 'none' };
  const fillProps = (f: PptxColor | undefined): PptxGenJS.ShapeFillProps => (f ? { color: f.color, transparency: f.transparency } : { type: 'none' });
  for (const o of ops) {
    switch (o.op) {
      case 'rect':
        slide.addShape(o.radius ? pptx.ShapeType.roundRect : pptx.ShapeType.rect, {
          x: o.x,
          y: o.y,
          w: o.w,
          h: o.h,
          ...(o.radius ? { rectRadius: o.radius } : {}),
          fill: fillProps(o.fill),
          line: lineProps(o.line),
          objectName: o.name,
        });
        break;
      case 'ellipse':
        slide.addShape(pptx.ShapeType.ellipse, { x: o.x, y: o.y, w: o.w, h: o.h, fill: fillProps(o.fill), line: lineProps(o.line), objectName: o.name });
        break;
      case 'line':
        slide.addShape(pptx.ShapeType.line, { x: o.x, y: o.y, w: o.w, h: o.h, flipH: o.flipH, flipV: o.flipV, line: lineProps(o.line), objectName: o.name });
        break;
      case 'custGeom':
        // `custGeom` exists at runtime (ShapeType.custGeom) but is missing from the 4.0.1 typings.
        slide.addShape('custGeom' as PptxGenJS.SHAPE_NAME, { x: o.x, y: o.y, w: o.w, h: o.h, points: o.points, fill: fillProps(o.fill), line: lineProps(o.line), objectName: o.name });
        break;
      case 'text':
        slide.addText(o.text, {
          x: o.x,
          y: o.y,
          w: o.w,
          h: o.h,
          rotate: o.rotate,
          fontFace: NATIVE_FONT_FACE,
          fontSize: Math.round(o.fontSize * 10) / 10,
          bold: o.bold,
          italic: o.italic,
          color: o.color,
          ...(o.transparency ? { transparency: o.transparency } : {}),
          align: o.align,
          valign: 'top',
          margin: 0,
          wrap: false,
          ...(o.lineSpacing ? { lineSpacing: o.lineSpacing } : {}),
          ...(o.charSpacing !== undefined ? { charSpacing: o.charSpacing } : {}),
          ...(o.outline ? { outline: o.outline } : {}),
          objectName: o.name,
        });
        break;
      default:
        slide.addImage({ data: o.data, x: o.x, y: o.y, w: o.w, h: o.h, objectName: o.name });
    }
  }
}
