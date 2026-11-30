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
  ScenePaint,
  SceneStroke,
  ShadowSpec,
  SpacingSpec,
  StrokeSpec,
} from '@chartmaker/contracts';
import { escapeIdPart } from './ids.js';
import { excelPatternTile, isExcelPattern } from './patterns.js';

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
      default: {
        const id = this.register(JSON.stringify(fill), (pid) => patternChildren(fill, pid));
        return { ref: id };
      }
    }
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
    return {
      paint: spec?.color ?? defaults.color,
      width,
      ...(dash ? { dash } : {}),
      ...(cap ? { cap } : {}),
      ...(join ? { join } : {}),
      ...(opacity !== undefined && opacity < 1 ? { opacity } : {}),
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
    if (style.shadow) return this.shadow(style.shadow);
    if (style.glow) {
      const g = style.glow;
      return this.shadow({ dx: 0, dy: 0, blur: g.size ?? 8, color: g.color ?? elementColor ?? '#ffc000', opacity: g.opacity ?? 0.6 });
    }
    if (style.softEdge && style.softEdge > 0) return this.shadow({ dx: 0, dy: 0, blur: style.softEdge, color: elementColor ?? '#000000', opacity: 0.8 });
    return undefined;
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
