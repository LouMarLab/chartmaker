/**
 * Style resolution: merges `ElementStyle`s from theme → chart → element → series → point and converts fills,
 * strokes, fonts and shadows to scene primitives (registering gradient/pattern/shadow defs as needed).
 *
 * @packageDocumentation
 */
import type {
  DashSpec,
  ElementStyle,
  FillSpec,
  FontSpec,
  GradientDef,
  PatternDef,
  SceneDef,
  SceneFont,
  SceneNode,
  ScenePaint,
  SceneStroke,
  ShadowSpec,
  SpacingSpec,
  StrokeSpec,
} from '@chartmaker/contracts';
import { deferredPattern, isEmbeddedPicture, texturePattern } from './fills.js';
import type { BarPlacement, DeferredFill, FillBox } from './fills.js';
import { finishNodes } from './finish.js';
import { escapeIdPart } from './ids.js';
import { excelPatternTile, isExcelPattern } from './patterns.js';
import type { PerspectiveShadow } from './shadows.js';

/** Merges styles; later arguments override earlier ones property by property (font/stroke/marker deep). */
export function mergeStyles(...styles: (ElementStyle | undefined)[]): ElementStyle {
  const out: ElementStyle = {};
  for (const s of styles) {
    if (!s) continue;
    for (const [k, v] of Object.entries(s) as [keyof ElementStyle, unknown][]) {
      if (v === undefined) continue;
      if ((k === 'font' || k === 'stroke' || k === 'shadow') && typeof v === 'object' && v !== null) {
        (out as Record<string, unknown>)[k] = { ...((out[k] as object | undefined) ?? {}), ...(v as object) };
      } else if (k === 'marker' && typeof v === 'object' && v !== null) {
        const prev = out.marker ?? {};
        const next = v as NonNullable<ElementStyle['marker']>;
        out.marker = {
          ...prev,
          ...next,
          ...(prev.stroke || next.stroke ? { stroke: { ...prev.stroke, ...next.stroke } } : {}),
        };
      } else (out as Record<string, unknown>)[k] = v;
    }
  }
  return out;
}

/** Dash array in px for a dash preset (OOXML semantics: multiples of the line width). */
export function dashArray(dash: DashSpec | undefined, width: number): number[] | undefined {
  if (dash === undefined || dash === 'solid') return undefined;
  if (Array.isArray(dash)) return dash.length ? dash : undefined;
  const w = Math.max(1, width);
  switch (dash) {
    case 'dot':
      return [w, w];
    case 'dash':
      return [4 * w, 3 * w];
    case 'dashDot':
      return [4 * w, 3 * w, w, 3 * w];
    case 'longDash':
      return [8 * w, 3 * w];
    default:
      return [8 * w, 3 * w, w, 3 * w];
  }
}

/** Resolved padding. */
export interface Insets {
  top: number;
  right: number;
  bottom: number;
  left: number;
}

/** Resolves a spacing spec. */
export function insets(spec: SpacingSpec | undefined, fallback = 0): Insets {
  if (spec === undefined) return { top: fallback, right: fallback, bottom: fallback, left: fallback };
  if (typeof spec === 'number') return { top: spec, right: spec, bottom: spec, left: spec };
  return {
    top: spec.top ?? fallback,
    right: spec.right ?? fallback,
    bottom: spec.bottom ?? fallback,
    left: spec.left ?? fallback,
  };
}

function weightOf(w: FontSpec['weight']): number | undefined {
  if (w === undefined) return undefined;
  if (w === 'normal') return 400;
  if (w === 'bold') return 700;
  return w;
}

/** Resolves a font spec against defaults. Returns the scene font and its colour. */
export function resolveFont(
  spec: FontSpec | undefined,
  defaults: { family: string; size: number; weight: number; color: string },
): { font: SceneFont; color: string } {
  return {
    font: {
      family: spec?.family ?? defaults.family,
      size: spec?.size ?? defaults.size,
      weight: weightOf(spec?.weight) ?? defaults.weight,
      style: spec?.style ?? 'normal',
      ...(spec?.tabularNumbers ? { tabularNumbers: true } : {}),
    },
    color: spec?.color ?? defaults.color,
  };
}

/** Pattern tile geometry for built-in patterns (unit tile `size`); Excel presets are 8 × 8 bitmaps. */
function patternChildren(def: Extract<FillSpec, { type: 'pattern' }>, id: string): PatternDef {
  if (isExcelPattern(def.pattern)) {
    const tile = excelPatternTile(def.pattern, def.foreground, id, (def.size ?? 8) / 8);
    return { kind: 'pattern', id, size: tile.size, ...(def.background ? { background: def.background } : {}), children: tile.children };
  }
  const size = def.size ?? 8;
  const sw = def.strokeWidth ?? 1;
  const stroke: SceneStroke = { paint: def.foreground, width: sw, cap: 'square' };
  const lines: [number, number, number, number][] = [];
  switch (def.pattern) {
    case 'diagonal':
      lines.push([0, size, size, 0], [-size / 2, size / 2, size / 2, -size / 2], [size / 2, size * 1.5, size * 1.5, size / 2]);
      break;
    case 'diagonalReverse':
      lines.push([0, 0, size, size], [-size / 2, size / 2, size / 2, size * 1.5], [size / 2, -size / 2, size * 1.5, size / 2]);
      break;
    case 'crosshatch':
      lines.push([0, size, size, 0], [0, 0, size, size]);
      break;
    case 'horizontal':
      lines.push([0, size / 2, size, size / 2]);
      break;
    case 'vertical':
      lines.push([size / 2, 0, size / 2, size]);
      break;
    case 'grid':
      lines.push([0, size / 2, size, size / 2], [size / 2, 0, size / 2, size]);
      break;
    default:
      break;
  }
  const children: PatternDef['children'] = lines.map(([x1, y1, x2, y2], i) => ({
    kind: 'line',
    id: `${id}-l${i}`,
    role: 'pattern',
    x1,
    y1,
    x2,
    y2,
    stroke,
  }));
  if (def.pattern === 'dots') {
    children.push({ kind: 'circle', id: `${id}-d`, role: 'pattern', cx: size / 2, cy: size / 2, r: Math.max(0.75, sw), fill: def.foreground });
  }
  return { kind: 'pattern', id, size, ...(def.background ? { background: def.background } : {}), children };
}

/** Registry of scene defs (deduplicated by content) and converter from style specs to scene paints. */
export class PaintRegistry {
  readonly defs: SceneDef[] = [];
  private readonly byKey = new Map<string, string>();
  private readonly prefix: string;
  private readonly deferredKeys = new Map<string, string>();
  private readonly deferredFills = new Map<string, DeferredFill>();
  private readonly placements = new Map<string, BarPlacement>();
  private readonly perspectives = new Map<string, PerspectiveShadow>();

  constructor(specId: string) {
    this.prefix = `c-${escapeIdPart(specId)}-def`;
  }

  private register(key: string, make: (id: string) => SceneDef): string {
    const hit = this.byKey.get(key);
    if (hit) return hit;
    const id = `${this.prefix}${this.byKey.size}`;
    this.byKey.set(key, id);
    this.defs.push(make(id));
    return id;
  }

  /** Converts a fill spec to a scene paint. `none` → undefined. */
  paint(fill: FillSpec | undefined): ScenePaint | undefined {
    if (fill === undefined) return undefined;
    if (typeof fill === 'string') return fill === 'none' || fill === 'transparent' ? undefined : fill;
    switch (fill.type) {
      case 'none':
        return undefined;
      case 'solid':
        return fill.opacity !== undefined && fill.opacity < 1 ? withAlpha(fill.color, fill.opacity) : fill.color;
      case 'linear': {
        const a = ((fill.angle ?? 90) * Math.PI) / 180;
        const dx = Math.cos(a) / 2;
        const dy = Math.sin(a) / 2;
        const id = this.register(JSON.stringify(fill), (gid) => {
          const def: GradientDef = {
            kind: 'linearGradient',
            id: gid,
            x1: round(0.5 - dx),
            y1: round(0.5 - dy),
            x2: round(0.5 + dx),
            y2: round(0.5 + dy),
            stops: fill.stops.map((s) => ({ ...s })),
          };
          return def;
        });
        return { ref: id };
      }
      case 'radial': {
        const id = this.register(JSON.stringify(fill), (gid) => ({
          kind: 'radialGradient',
          id: gid,
          cx: fill.cx ?? 0.5,
          cy: fill.cy ?? 0.5,
          r: fill.r ?? 0.5,
          stops: fill.stops.map((s) => ({ ...s })),
        }));
        return { ref: id };
      }
      case 'pattern': {
        const id = this.register(JSON.stringify(fill), (pid) => patternChildren(fill, pid));
        return { ref: id };
      }
      case 'texture': {
        const id = this.register(JSON.stringify(fill), (pid) => texturePattern(fill, pid));
        return { ref: id };
      }
      case 'picture':
        // Only embedded pictures are drawn; anything else (a URL) is never fetched and falls back to grey.
        if (!isEmbeddedPicture(fill.src)) return '#a5a5a5';
        return { ref: this.defer(fill) };
      default:
        return { ref: this.defer(fill) };
    }
  }

  /** Registers a fill that is resolved per mark by {@link PaintRegistry.finish}. */
  private defer(fill: DeferredFill): string {
    const key = JSON.stringify(fill);
    const hit = this.deferredKeys.get(key);
    if (hit) return hit;
    const id = `${this.prefix}t${this.deferredKeys.size}`;
    this.deferredKeys.set(key, id);
    this.deferredFills.set(id, fill);
    return id;
  }

  /** True when `paint` is a per-mark fill (picture, rectangular or path gradient) still to be resolved. */
  isDeferred(paint: ScenePaint | undefined): boolean {
    return paint !== undefined && typeof paint !== 'string' && this.deferredFills.has(paint.ref);
  }

  /** The deferred fill behind a paint, if any. */
  deferredFill(paint: ScenePaint | undefined): DeferredFill | undefined {
    return paint !== undefined && typeof paint !== 'string' ? this.deferredFills.get(paint.ref) : undefined;
  }

  /**
   * Records where a bar starts and the px length of one value unit, for stacked pictures (CO-06). Called by the
   * column/bar plugin for marks with a deferred fill.
   */
  placeBar(markId: string, place: BarPlacement): void {
    this.placements.set(markId, place);
  }

  /** Resolves a deferred fill for one mark with box `box` (registers the per-mark pattern def). */
  resolveDeferred(paint: { ref: string }, mark: SceneNode, box: FillBox): ScenePaint | undefined {
    const fill = this.deferredFills.get(paint.ref);
    if (!fill) return paint;
    if (!(box.width > 0) || !(box.height > 0)) return undefined;
    const place = this.placements.get(mark.id);
    // Path gradients depend on the outline itself, so they are keyed by mark; the rest by box and placement.
    const shape = fill.type === 'path' && mark.kind !== 'rect' ? mark.id : '';
    const key = `deferred:${paint.ref}:${shape}:${box.x},${box.y},${box.width},${box.height}:${place ? JSON.stringify(place) : ''}`;
    return { ref: this.register(key, (id) => deferredPattern(fill, mark, box, place, id)) };
  }

  /** Registers a blurred-silhouette ("knockout") shadow def: only the blurred shadow of the mark is drawn. */
  knockout(blur: number, color: string, opacity: number): string {
    const s = { dx: 0, dy: 0, blur, color, opacity, knockout: true };
    return this.register(`shadow:${JSON.stringify(s)}`, (id) => ({ kind: 'shadow', id, ...s }));
  }

  /** The perspective shadow behind an effect id returned by {@link PaintRegistry.effect}, if it is one. */
  perspectiveOf(id: string | undefined): PerspectiveShadow | undefined {
    return id === undefined ? undefined : this.perspectives.get(id);
  }

  /**
   * Finishes marks before the scene is returned: resolves per-mark fills (pictures, rectangular / path gradients),
   * expands compound strokes into parallel strokes and adds perspective-shadow silhouettes (see `finish.ts`).
   */
  finish(nodes: SceneNode[]): SceneNode[] {
    return finishNodes(nodes, this);
  }

  /** Resolves a stroke spec merged over defaults. `visible: false` or width 0 → undefined. */
  stroke(spec: StrokeSpec | undefined, defaults: { color: string; width: number } & Partial<SceneStroke>): SceneStroke | undefined {
    if (spec?.visible === false) return undefined;
    const width = spec?.width ?? defaults.width;
    if (!(width > 0)) return undefined;
    const dash = spec?.dash !== undefined ? dashArray(spec.dash, width) : defaults.dash;
    const cap = spec?.cap ?? defaults.cap;
    const join = spec?.join ?? defaults.join;
    const opacity = spec?.opacity ?? defaults.opacity;
    const compound = spec?.compound !== undefined && spec.compound !== 'simple' ? spec.compound : undefined;
    return {
      paint: spec?.color ?? defaults.color,
      width,
      ...(dash ? { dash } : {}),
      ...(cap ? { cap } : {}),
      ...(join ? { join } : {}),
      ...(opacity !== undefined && opacity < 1 ? { opacity } : {}),
      ...(compound ? { compound } : {}),
    };
  }

  /** Registers a drop shadow and returns its def id. */
  shadow(spec: ShadowSpec | undefined): string | undefined {
    if (!spec) return undefined;
    const s = { dx: spec.dx ?? 0, dy: spec.dy ?? 2, blur: spec.blur ?? 4, color: spec.color ?? '#000000', opacity: spec.opacity ?? 0.25 };
    return this.register(`shadow:${JSON.stringify(s)}`, (id) => ({ kind: 'shadow', id, ...s }));
  }

  /**
   * Effect def of an element style: drop shadow (FO-40/43), else glow (FO-44, approximated by a centred blurred
   * shadow in the glow colour), else soft edges (FO-45, approximated by a centred feather in the element colour).
   */
  effect(style: ElementStyle | undefined, elementColor?: string): string | undefined {
    if (!style) return undefined;
    if (style.shadow?.type === 'inner') return this.innerShadow(style.shadow);
    if (style.shadow?.type === 'perspective') return this.perspective(style.shadow);
    if (style.shadow) return this.shadow(style.shadow);
    if (style.glow) {
      const g = style.glow;
      return this.shadow({ dx: 0, dy: 0, blur: g.size ?? 8, color: g.color ?? elementColor ?? '#ffc000', opacity: g.opacity ?? 0.6 });
    }
    if (style.softEdge && style.softEdge > 0) return this.shadow({ dx: 0, dy: 0, blur: style.softEdge, color: elementColor ?? '#000000', opacity: 0.8 });
    return undefined;
  }

  /** Registers an inner shadow (FO-41) and returns its def id. */
  innerShadow(spec: ShadowSpec): string {
    const s = { dx: spec.dx ?? 0, dy: spec.dy ?? 0, blur: spec.blur ?? 6.67, color: spec.color ?? '#000000', opacity: spec.opacity ?? 0.5, inset: true };
    return this.register(`shadow:${JSON.stringify(s)}`, (id) => ({ kind: 'shadow', id, ...s }));
  }

  /**
   * Registers a perspective shadow (FO-42). Its id is not a def: {@link PaintRegistry.finish} replaces it with a
   * transformed, blurred silhouette drawn behind the mark.
   */
  perspective(spec: ShadowSpec): string {
    const s: PerspectiveShadow = {
      color: spec.color ?? '#000000',
      opacity: spec.opacity ?? 0.2,
      blur: spec.blur ?? 6,
      dx: spec.dx ?? 0,
      dy: spec.dy ?? 0,
      scaleY: spec.scaleY ?? 0.6,
      skewX: spec.skewX ?? 45,
    };
    const key = JSON.stringify(s);
    for (const [id, v] of this.perspectives) if (JSON.stringify(v) === key) return id;
    const id = `${this.prefix}p${this.perspectives.size}`;
    this.perspectives.set(id, s);
    return id;
  }

  /** Registers a rectangular clip path. */
  clip(key: string, x: number, y: number, width: number, height: number): string {
    return this.register(`clip:${key}:${x},${y},${width},${height}`, (id) => ({ kind: 'clipPath', id, x, y, width, height }));
  }
}

function round(v: number): number {
  return Math.round(v * 1e4) / 1e4;
}

/** Applies an alpha to a hex/rgb colour (returns `rgba(...)`). */
export function withAlpha(color: string, alpha: number): string {
  const m = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(color);
  if (!m) return color;
  const hex = (m[1] as string).length === 3 ? (m[1] as string).replace(/./g, (c) => c + c) : (m[1] as string);
  const r = parseInt(hex.slice(0, 2), 16);
  const g = parseInt(hex.slice(2, 4), 16);
  const b = parseInt(hex.slice(4, 6), 16);
  return `rgba(${r},${g},${b},${round(alpha)})`;
}
