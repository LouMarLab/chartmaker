/**
 * Canvas2D renderer. Draws the same Scene as the SVG renderer onto any context implementing
 * {@link Canvas2DLike} (a browser `CanvasRenderingContext2D`, an OffscreenCanvas context, or a test recorder).
 * Paths are parsed and drawn with moveTo/lineTo/bezierCurveTo so no `Path2D` is required.
 *
 * @packageDocumentation
 */
import type { GroupMark, Scene, SceneDef, SceneNode, ScenePaint, SceneStroke, TextMark } from '@chartmaker/contracts';
import { parsePath, pathBounds } from '../geometry/path.js';
import { isInvisible, fontStack } from './svg.js';
import { measureText } from '../text/measure.js';

/** Gradient handle. */
export interface CanvasGradientLike {
  addColorStop(offset: number, color: string): void;
}

/** The subset of CanvasRenderingContext2D the renderer uses. */
export interface Canvas2DLike {
  save(): void;
  restore(): void;
  translate(x: number, y: number): void;
  rotate(angle: number): void;
  scale(x: number, y: number): void;
  beginPath(): void;
  closePath(): void;
  moveTo(x: number, y: number): void;
  lineTo(x: number, y: number): void;
  bezierCurveTo(cp1x: number, cp1y: number, cp2x: number, cp2y: number, x: number, y: number): void;
  quadraticCurveTo(cpx: number, cpy: number, x: number, y: number): void;
  arc(x: number, y: number, r: number, start: number, end: number): void;
  rect(x: number, y: number, w: number, h: number): void;
  fill(rule?: 'nonzero' | 'evenodd'): void;
  stroke(): void;
  clip(): void;
  fillText(text: string, x: number, y: number): void;
  setLineDash(segments: number[]): void;
  createLinearGradient(x0: number, y0: number, x1: number, y1: number): CanvasGradientLike;
  createRadialGradient(x0: number, y0: number, r0: number, x1: number, y1: number, r1: number): CanvasGradientLike;
  fillStyle: unknown;
  strokeStyle: unknown;
  lineWidth: number;
  lineCap: string;
  lineJoin: string;
  globalAlpha: number;
  font: string;
  textAlign: string;
  textBaseline: string;
  shadowBlur: number;
  shadowColor: string;
  shadowOffsetX: number;
  shadowOffsetY: number;
  /** Set to `none` (when supported) so widths match the measured advance sums. */
  fontKerning?: string;
  /** Set to `optimizeSpeed` to disable Inter's contextual alternates. */
  textRendering?: string;
  /** Character spacing (`"2px"`), where supported; otherwise text with spacing is drawn character by character. */
  letterSpacing?: string;
  /** Glyph outlines (text outline, FO-65); skipped when the context has no `strokeText`. */
  strokeText?(text: string, x: number, y: number): void;
  /** Draws a decoded image (pictures in picture fills); images are skipped when absent. */
  drawImage?(image: unknown, x: number, y: number, w: number, h: number): void;
  /** CSS filter (blurred perspective-shadow silhouettes); drawn sharp when absent. */
  filter?: string;
}

/** Canvas rendering options. */
export interface CanvasOptions {
  /** Device pixel ratio (default `globalThis.devicePixelRatio` or 1). The canvas must be sized accordingly. */
  pixelRatio?: number;
  /** Extra marks drawn on top (interaction overlay). */
  overlay?: GroupMark | null;
  /** Clear with the scene background first (default true). */
  clear?: boolean;
  /**
   * Creates a pattern for a pattern def (browser: draw the tile on an OffscreenCanvas and `createPattern`).
   * Without it, patterns fall back to their foreground colour.
   */
  createPattern?: (def: Extract<SceneDef, { kind: 'pattern' }>) => unknown;
  /**
   * Decoded image for an image mark's `href` (picture fills). Decoding is asynchronous in browsers, so hosts decode
   * first (see `sceneImageHrefs`) and pass a lookup; images without a decoded source are skipped.
   */
  images?: (href: string) => unknown;
}

/** Every distinct image `href` used by a scene (marks and pattern tiles), for hosts that decode before drawing. */
export function sceneImageHrefs(scene: Pick<Scene, 'root' | 'defs'>): string[] {
  const out = new Set<string>();
  const visit = (n: SceneNode): void => {
    if (n.kind === 'image') out.add(n.href);
    else if (n.kind === 'group') n.children.forEach(visit);
  };
  visit(scene.root);
  for (const d of scene.defs) if (d.kind === 'pattern') d.children.forEach(visit);
  return [...out];
}

type Bounds = { x: number; y: number; width: number; height: number };

function boundsOf(n: SceneNode): Bounds {
  switch (n.kind) {
    case 'rect':
    case 'image':
      return { x: n.x, y: n.y, width: n.width, height: n.height };
    case 'circle':
      return { x: n.cx - n.r, y: n.cy - n.r, width: 2 * n.r, height: 2 * n.r };
    case 'path':
      return pathBounds(n.d);
    case 'polyline': {
      const xs = n.points.map((p) => p[0]);
      const ys = n.points.map((p) => p[1]);
      return { x: Math.min(...xs), y: Math.min(...ys), width: Math.max(...xs) - Math.min(...xs), height: Math.max(...ys) - Math.min(...ys) };
    }
    case 'line':
      return { x: Math.min(n.x1, n.x2), y: Math.min(n.y1, n.y2), width: Math.abs(n.x2 - n.x1), height: Math.abs(n.y2 - n.y1) };
    case 'text': {
      // Local box of the (unrotated) text: gradients are drawn in the text's own coordinates (see drawText).
      const lines = n.lines?.length ?? 1;
      const left = n.anchor === 'middle' ? -n.width / 2 : n.anchor === 'end' ? -n.width : 0;
      return { x: left, y: -n.font.size * 0.8, width: n.width, height: n.font.size * (0.8 + 0.25) + (lines - 1) * (n.lineHeight ?? n.font.size * 1.25) };
    }
    default:
      return { x: 0, y: 0, width: 0, height: 0 };
  }
}

/** Picks the renderer for a scene (`auto` → Canvas above `threshold` marks). */
export function chooseRenderer(scene: Scene, override: 'auto' | 'svg' | 'canvas' = 'auto', threshold = 5000): 'svg' | 'canvas' {
  if (override !== 'auto') return override;
  return scene.meta.markCount > threshold ? 'canvas' : 'svg';
}

/** Draws `scene` (and an optional overlay) on a 2-D context. */
export function renderToCanvas(ctx: Canvas2DLike, scene: Scene, opts: CanvasOptions = {}): void {
  const dpr = opts.pixelRatio ?? (typeof globalThis.devicePixelRatio === 'number' ? globalThis.devicePixelRatio : 1);
  const defs = new Map(scene.defs.map((d) => [d.id, d]));
  const clips = new Map(scene.defs.filter((d) => d.kind === 'clipPath').map((d) => [d.id, d]));

  const resolvePaint = (p: ScenePaint | undefined, n: SceneNode): unknown => {
    if (p === undefined) return undefined;
    if (typeof p === 'string') return p;
    const def = defs.get(p.ref);
    if (!def) return undefined;
    if (def.kind === 'linearGradient' || def.kind === 'radialGradient') {
      const b = boundsOf(n);
      const g =
        def.kind === 'linearGradient'
          ? ctx.createLinearGradient(b.x + (def.x1 ?? 0) * b.width, b.y + (def.y1 ?? 0) * b.height, b.x + (def.x2 ?? 1) * b.width, b.y + (def.y2 ?? 0) * b.height)
          : ctx.createRadialGradient(
              b.x + (def.cx ?? 0.5) * b.width,
              b.y + (def.cy ?? 0.5) * b.height,
              0,
              b.x + (def.cx ?? 0.5) * b.width,
              b.y + (def.cy ?? 0.5) * b.height,
              (def.r ?? 0.5) * Math.max(b.width, b.height),
            );
      for (const s of def.stops) g.addColorStop(s.offset, s.opacity !== undefined && s.opacity < 1 ? rgba(s.color, s.opacity) : s.color);
      return g;
    }
    if (def.kind === 'pattern') {
      if (opts.createPattern) return opts.createPattern(def);
      const first = def.children[0];
      if (first && first.kind === 'line' && typeof first.stroke.paint === 'string') return first.stroke.paint;
      if (first && first.kind === 'circle' && typeof first.fill === 'string') return first.fill;
      return def.background;
    }
    return undefined;
  };

  const applyStroke = (s: SceneStroke | undefined, n: SceneNode): boolean => {
    if (!s) return false;
    ctx.strokeStyle = resolvePaint(s.paint, n);
    ctx.lineWidth = s.width;
    ctx.lineCap = s.cap ?? 'butt';
    ctx.lineJoin = s.join ?? 'miter';
    ctx.setLineDash(s.dash ?? []);
    return true;
  };

  const strokeWithOpacity = (s: SceneStroke): void => {
    if (s.opacity !== undefined && s.opacity < 1) {
      const prev = ctx.globalAlpha;
      ctx.globalAlpha = prev * s.opacity;
      ctx.stroke();
      ctx.globalAlpha = prev;
    } else ctx.stroke();
  };

  const tracePath = (d: string): void => {
    for (const c of parsePath(d)) {
      if (c.type === 'M') ctx.moveTo(c.x, c.y);
      else if (c.type === 'L') ctx.lineTo(c.x, c.y);
      else if (c.type === 'C') ctx.bezierCurveTo(c.x1, c.y1, c.x2, c.y2, c.x, c.y);
      else if (c.type === 'Q') ctx.quadraticCurveTo(c.x1, c.y1, c.x, c.y);
      else ctx.closePath();
    }
  };

  const drawText = (t: TextMark): void => {
    ctx.save();
    ctx.font = `${t.font.style === 'italic' ? 'italic ' : ''}${t.font.weight} ${t.font.size}px ${fontStack(t.font.family)}`;
    ctx.textAlign = t.anchor === 'middle' ? 'center' : t.anchor === 'end' ? 'right' : 'left';
    ctx.textBaseline = 'alphabetic';
    ctx.fillStyle = resolvePaint(t.fill, t);
    ctx.translate(t.x, t.y);
    if (t.rotate) ctx.rotate((t.rotate * Math.PI) / 180);
    const lines = t.lines ?? [t.text];
    const lh = t.lineHeight ?? t.font.size * 1.25;
    const ls = t.letterSpacing;
    const native = ls !== undefined && 'letterSpacing' in ctx;
    if (native) ctx.letterSpacing = `${ls}px`;
    if (t.stroke) applyStroke(t.stroke, t);
    const paintLine = (l: string, y: number): void => {
      ctx.fillText(l, 0, y);
      if (t.stroke && ctx.strokeText) ctx.strokeText(l, 0, y);
    };
    lines.forEach((l, i) => {
      if (ls === undefined || native) return paintLine(l, i * lh);
      // No canvas letterSpacing: draw each character at its measured position (deterministic fallback).
      const width = measureText(l, t.font) + Array.from(l).length * ls;
      let x = t.anchor === 'middle' ? -width / 2 : t.anchor === 'end' ? -width : 0;
      ctx.textAlign = 'left';
      for (const ch of Array.from(l)) {
        ctx.fillText(ch, x, i * lh);
        if (t.stroke && ctx.strokeText) ctx.strokeText(ch, x, i * lh);
        x += measureText(ch, t.font) + ls;
      }
    });
    ctx.restore();
  };

  const draw = (n: SceneNode): void => {
    if (n.kind !== 'group' && n.kind !== 'text' && n.kind !== 'line' && n.kind !== 'image' && isInvisible(n)) return;
    ctx.save();
    if (n.opacity !== undefined && n.opacity < 1) ctx.globalAlpha *= n.opacity;
    if (n.clipPath) {
      const c = clips.get(n.clipPath);
      if (c && c.kind === 'clipPath') {
        ctx.beginPath();
        ctx.rect(c.x, c.y, c.width, c.height);
        ctx.clip();
      }
    }
    const sh = n.shadow ? defs.get(n.shadow) : undefined;
    const shadowDef = sh && sh.kind === 'shadow' ? sh : undefined;
    if (shadowDef && shadowDef.knockout) {
      // Blurred silhouette (perspective shadow): the mark is already filled in the shadow colour.
      if (typeof ctx.filter === 'string') ctx.filter = `blur(${(shadowDef.blur / 2) * dpr}px)`;
    } else if (shadowDef && !shadowDef.inset) {
      ctx.shadowBlur = shadowDef.blur;
      ctx.shadowColor = rgba(shadowDef.color, shadowDef.opacity);
      ctx.shadowOffsetX = shadowDef.dx * dpr;
      ctx.shadowOffsetY = shadowDef.dy * dpr;
    }
    switch (n.kind) {
      case 'group':
        if (n.transform?.translate) ctx.translate(n.transform.translate[0], n.transform.translate[1]);
        if (n.transform?.rotate) ctx.rotate((n.transform.rotate * Math.PI) / 180);
        if (n.transform?.scale !== undefined) ctx.scale(n.transform.scale, n.transform.scale);
        if (n.transform?.scaleY !== undefined) ctx.scale(1, n.transform.scaleY);
        n.children.forEach(draw);
        break;
      case 'rect':
        ctx.beginPath();
        if (n.rx) tracePath(roundedRectPath(n.x, n.y, n.width, n.height, n.rx));
        else ctx.rect(n.x, n.y, n.width, n.height);
        if (n.fill !== undefined) {
          ctx.fillStyle = resolvePaint(n.fill, n);
          ctx.fill();
        }
        if (applyStroke(n.stroke, n) && n.stroke) strokeWithOpacity(n.stroke);
        break;
      case 'path':
        ctx.beginPath();
        tracePath(n.d);
        if (n.fill !== undefined) {
          ctx.fillStyle = resolvePaint(n.fill, n);
          ctx.fill(n.fillRule ?? 'nonzero');
        }
        if (applyStroke(n.stroke, n) && n.stroke) strokeWithOpacity(n.stroke);
        break;
      case 'line':
        ctx.beginPath();
        ctx.moveTo(n.x1, n.y1);
        ctx.lineTo(n.x2, n.y2);
        if (applyStroke(n.stroke, n)) strokeWithOpacity(n.stroke);
        break;
      case 'polyline':
        ctx.beginPath();
        n.points.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
        if (n.closed) ctx.closePath();
        if (n.fill !== undefined) {
          ctx.fillStyle = resolvePaint(n.fill, n);
          ctx.fill();
        }
        if (applyStroke(n.stroke, n) && n.stroke) strokeWithOpacity(n.stroke);
        break;
      case 'circle':
        ctx.beginPath();
        ctx.arc(n.cx, n.cy, n.r, 0, Math.PI * 2);
        if (n.fill !== undefined) {
          ctx.fillStyle = resolvePaint(n.fill, n);
          ctx.fill();
        }
        if (applyStroke(n.stroke, n) && n.stroke) strokeWithOpacity(n.stroke);
        break;
      case 'text':
        drawText(n);
        break;
      default: {
        // Images need decoded bitmaps: drawn when the host provides them (`images`), skipped otherwise.
        const src = opts.images?.(n.href);
        if (src !== undefined && src !== null && ctx.drawImage) {
          if (n.flip) {
            const fx = n.flip !== 'y';
            const fy = n.flip !== 'x';
            ctx.translate(fx ? 2 * n.x + n.width : 0, fy ? 2 * n.y + n.height : 0);
            ctx.scale(fx ? -1 : 1, fy ? -1 : 1);
          }
          ctx.drawImage(src, n.x, n.y, n.width, n.height);
        }
        break;
      }
    }
    if (shadowDef?.inset && n.kind !== 'group' && n.kind !== 'text' && n.kind !== 'image' && n.kind !== 'line') {
      // Inner shadow (FO-41): inside a clip to the shape, fill a frame around it; only the frame's shadow shows.
      const b = boundsOf(n);
      const m = shadowDef.blur + Math.abs(shadowDef.dx) + Math.abs(shadowDef.dy) + 4;
      ctx.save();
      traceShape(n);
      ctx.clip();
      ctx.shadowBlur = shadowDef.blur;
      ctx.shadowColor = rgba(shadowDef.color, shadowDef.opacity);
      ctx.shadowOffsetX = shadowDef.dx * dpr;
      ctx.shadowOffsetY = shadowDef.dy * dpr;
      traceShape(n);
      ctx.rect(b.x - m, b.y - m, b.width + 2 * m, b.height + 2 * m);
      ctx.fillStyle = '#000000';
      ctx.fill('evenodd');
      ctx.restore();
    }
    ctx.restore();
  };

  /** Starts a path with the outline of a filled shape. */
  function traceShape(n: Exclude<SceneNode, { kind: 'group' | 'text' | 'image' | 'line' }>): void {
    ctx.beginPath();
    switch (n.kind) {
      case 'rect':
        if (n.rx) tracePath(roundedRectPath(n.x, n.y, n.width, n.height, n.rx));
        else ctx.rect(n.x, n.y, n.width, n.height);
        break;
      case 'path':
        tracePath(n.d);
        break;
      case 'polyline':
        n.points.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
        ctx.closePath();
        break;
      default:
        ctx.arc(n.cx, n.cy, n.r, 0, Math.PI * 2);
    }
  }

  ctx.save();
  ctx.scale(dpr, dpr);
  ctx.fontKerning = 'none';
  ctx.textRendering = 'optimizeSpeed';
  if (opts.clear !== false && scene.background !== undefined) {
    ctx.fillStyle = resolvePaint(scene.background, scene.root);
    ctx.beginPath();
    ctx.rect(0, 0, scene.width, scene.height);
    ctx.fill();
  }
  draw(scene.root);
  if (opts.overlay) draw(opts.overlay);
  ctx.restore();
}

function roundedRectPath(x: number, y: number, w: number, h: number, r: number): string {
  const rr = Math.min(r, w / 2, h / 2);
  return `M${x + rr},${y}L${x + w - rr},${y}A${rr},${rr} 0 0 1 ${x + w},${y + rr}L${x + w},${y + h - rr}A${rr},${rr} 0 0 1 ${x + w - rr},${y + h}L${x + rr},${y + h}A${rr},${rr} 0 0 1 ${x},${y + h - rr}L${x},${y + rr}A${rr},${rr} 0 0 1 ${x + rr},${y}Z`;
}

function rgba(color: string, alpha: number): string {
  const m = /^#([0-9a-f]{6})$/i.exec(color);
  if (!m) return color;
  const h = m[1] as string;
  return `rgba(${parseInt(h.slice(0, 2), 16)},${parseInt(h.slice(2, 4), 16)},${parseInt(h.slice(4, 6), 16)},${alpha})`;
}
