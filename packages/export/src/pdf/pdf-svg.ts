/**
 * The PDF profile of the scene → SVG serialiser, written for svg2pdf.js 2.9 (research E §3.4). It differs from the
 * screen SVG only where svg2pdf is known to be wrong:
 *
 * - **no `stop-opacity`**: translucent gradient stops are pre-blended against the chart's backdrop colour;
 * - **no group opacity**: group opacity is multiplied down into each leaf's `fill-opacity` / `stroke-opacity`
 *   (svg2pdf applies `<g opacity>` per child, so overlaps would darken);
 * - **no `rgba()` / 8-digit hex**: colours become `#rrggbb` + explicit opacity attributes;
 * - **no `letter-spacing`, no `dominant-baseline`**, no `<style>`: text uses alphabetic baselines (as the scene
 *   already does), `font-family="Inter"` and weights snapped to the embedded static instances (400/500/600/700,
 *   italic 400/700);
 * - **no filters**: drop shadows are omitted.
 *
 * Geometry, ids and number rounding are the same as the screen renderer, so the PDF matches the preview.
 *
 * @packageDocumentation
 */
import type { MarkBase, Scene, SceneDef, SceneNode, ScenePaint, SceneStroke, SceneTransform, TextMark } from '@chartmaker/contracts';
import { LINE_HEIGHT, imageFlip, measureText } from '@chartmaker/chart-engine';
import { snapWeight } from '../fonts/assets.js';
import { backdropColor } from '../scene/scene-utils.js';
import { blend, num, parseColor, toHex, xmlEscape } from '../util.js';
import type { Rgba } from '../util.js';

/** Font family name registered with jsPDF. */
export const PDF_FONT_FAMILY = 'Inter';

type Attr = [string, string | number | undefined];

function attrs(list: Attr[]): string {
  return list
    .filter(([, v]) => v !== undefined && v !== '')
    .map(([k, v]) => ` ${k}="${typeof v === 'number' ? num(v) : xmlEscape(v as string)}"`)
    .join('');
}

interface Ctx {
  defs: Map<string, SceneDef>;
  backdrop: Rgba;
}

/** Paint → [svg paint, alpha]. */
function paint(p: ScenePaint | undefined): [string, number] {
  if (p === undefined) return ['none', 1];
  if (typeof p !== 'string') return [`url(#${p.ref})`, 1];
  const c = parseColor(p);
  if (!c) return [p, 1];
  return [toHex(c), c.a];
}

const opa = (a: number): number | undefined => (a < 0.999 ? Math.max(0, a) : undefined);

function fillAttrs(p: ScenePaint | undefined, opacity: number): Attr[] {
  const [v, a] = paint(p);
  return [['fill', v], ['fill-opacity', p === undefined ? undefined : opa(a * opacity)]];
}

function strokeAttrs(s: SceneStroke | undefined, opacity: number): Attr[] {
  if (!s) return [];
  const [v, a] = paint(s.paint);
  return [
    ['stroke', v],
    ['stroke-width', s.width],
    ['stroke-dasharray', s.dash?.map(num).join(' ')],
    ['stroke-linecap', s.cap],
    ['stroke-linejoin', s.join],
    ['stroke-opacity', opa(a * (s.opacity ?? 1) * opacity)],
  ];
}

function transformAttr(t: SceneTransform | undefined): string | undefined {
  if (!t) return undefined;
  const parts: string[] = [];
  if (t.translate) parts.push(`translate(${num(t.translate[0])},${num(t.translate[1])})`);
  if (t.rotate) parts.push(`rotate(${num(t.rotate)})`);
  if (t.scale !== undefined && t.scale !== 1) parts.push(`scale(${num(t.scale)})`);
  if (t.scaleY !== undefined && t.scaleY !== 1) parts.push(`scale(1,${num(t.scaleY)})`);
  return parts.join(' ') || undefined;
}

function common(m: MarkBase): Attr[] {
  return [
    ['id', m.id],
    ['clip-path', m.clipPath ? `url(#${m.clipPath})` : undefined],
  ];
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

/** First stop colour of a gradient def (svg2pdf cannot fill glyphs with a gradient). */
function solidPaint(p: ScenePaint, ctx: Ctx): ScenePaint {
  if (typeof p === 'string') return p;
  const d = ctx.defs.get(p.ref);
  return d && (d.kind === 'linearGradient' || d.kind === 'radialGradient') ? (d.stops[0]?.color ?? '#000000') : p;
}

function text(t: TextMark, opacity: number, ctx: Ctx): string {
  const lines = t.lines ?? [t.text];
  const lh = t.lineHeight ?? t.font.size * LINE_HEIGHT;
  const italic = t.font.style === 'italic';
  const weight = snapWeight(t.font.weight, italic);
  const a = attrs([
    ...common(t),
    ['x', t.x],
    ['y', t.y],
    ['font-family', PDF_FONT_FAMILY],
    ['font-size', t.font.size],
    ['font-weight', weight !== 400 ? weight : undefined],
    ['font-style', italic ? 'italic' : undefined],
    ...fillAttrs(solidPaint(t.fill, ctx), opacity),
    ['text-anchor', t.anchor !== 'start' ? t.anchor : undefined],
    ['transform', t.rotate ? `rotate(${num(t.rotate)},${num(t.x)},${num(t.y)})` : undefined],
    ...strokeAttrs(t.stroke, opacity),
  ]);
  const ls = t.letterSpacing;
  if (ls !== undefined) {
    // svg2pdf has no letter-spacing: every character becomes a tspan at its measured x (same as the screen).
    const spans = lines
      .map((l, i) => {
        const w = measureText(l, t.font) + Array.from(l).length * ls;
        let x = t.x - (t.anchor === 'middle' ? w / 2 : t.anchor === 'end' ? w : 0);
        return Array.from(l)
          .map((ch, k) => {
            const s = `<tspan x="${num(x)}"${k === 0 && i ? ` y="${num(t.y + i * lh)}"` : ''}>${xmlEscape(ch)}</tspan>`;
            x += measureText(ch, t.font) + ls;
            return s;
          })
          .join('');
      })
      .join('');
    return `<text${a.replace(/ text-anchor="[^"]*"/, '')}>${spans}</text>`;
  }
  if (lines.length === 1) return `<text${a}>${xmlEscape(lines[0] ?? '')}</text>`;
  const spans = lines.map((l, i) => `<tspan x="${num(t.x)}"${i ? ` dy="${num(lh)}"` : ''}>${xmlEscape(l)}</tspan>`).join('');
  return `<text${a}>${spans}</text>`;
}

function node(n: SceneNode, inherited: number, ctx: Ctx): string {
  const o = inherited * (n.opacity !== undefined && n.opacity < 1 ? Math.max(0, n.opacity) : 1);
  switch (n.kind) {
    case 'group': {
      const inner = n.children.map((c) => node(c, o, ctx)).join('');
      return `<g${attrs([...common(n), ['transform', transformAttr(n.transform)]])}>${inner}</g>`;
    }
    case 'rect':
      if (invisible(n)) return '';
      return `<rect${attrs([...common(n), ['x', n.x], ['y', n.y], ['width', Math.max(0, n.width)], ['height', Math.max(0, n.height)], ['rx', n.rx], ...fillAttrs(n.fill, o), ...strokeAttrs(n.stroke, o)])}/>`;
    case 'path':
      if (invisible(n) || !n.d) return '';
      return `<path${attrs([...common(n), ['d', n.d], ...fillAttrs(n.fill, o), ['fill-rule', n.fillRule], ...strokeAttrs(n.stroke, o)])}/>`;
    case 'line':
      return `<line${attrs([...common(n), ['x1', n.x1], ['y1', n.y1], ['x2', n.x2], ['y2', n.y2], ...strokeAttrs(n.stroke, o)])}/>`;
    case 'polyline': {
      if (invisible(n) || n.points.length === 0) return '';
      const pts = n.points.map(([x, y]) => `${num(x)},${num(y)}`).join(' ');
      const tag = n.closed ? 'polygon' : 'polyline';
      return `<${tag}${attrs([...common(n), ['points', pts], ...fillAttrs(n.fill, o), ...strokeAttrs(n.stroke, o)])}/>`;
    }
    case 'circle':
      if (invisible(n)) return '';
      return `<circle${attrs([...common(n), ['cx', n.cx], ['cy', n.cy], ['r', n.r], ...fillAttrs(n.fill, o), ...strokeAttrs(n.stroke, o)])}/>`;
    case 'text':
      return text(n, o, ctx);
    default:
      return `<image${attrs([
        ...common(n),
        ['x', n.x],
        ['y', n.y],
        ['width', n.width],
        ['height', n.height],
        ['preserveAspectRatio', n.stretch ? 'none' : undefined],
        ['transform', imageFlip(n)],
        ['opacity', opa(o)],
        ['xlink:href', n.href],
      ])}/>`;
  }
}

function def(d: SceneDef, ctx: Ctx): string {
  switch (d.kind) {
    case 'linearGradient':
    case 'radialGradient': {
      const stops = d.stops
        .map((s) => {
          const c = parseColor(s.color);
          const color = c ? toHex(blend(c, ctx.backdrop, s.opacity ?? 1)) : s.color;
          return `<stop${attrs([['offset', s.offset], ['stop-color', color]])}/>`;
        })
        .join('');
      return d.kind === 'linearGradient'
        ? `<linearGradient${attrs([['id', d.id], ['x1', d.x1], ['y1', d.y1], ['x2', d.x2], ['y2', d.y2]])}>${stops}</linearGradient>`
        : `<radialGradient${attrs([['id', d.id], ['cx', d.cx], ['cy', d.cy], ['r', d.r]])}>${stops}</radialGradient>`;
    }
    case 'pattern': {
      // Non-square tiles and tile origins: textures, picture fills, rectangular / path gradients (FO-04, FO-08).
      const w = d.width ?? d.size;
      const h = d.height ?? d.size;
      const bg = d.background ? `<rect width="${num(w)}" height="${num(h)}"${attrs(fillAttrs(d.background, 1))}/>` : '';
      return `<pattern${attrs([['id', d.id], ['patternUnits', 'userSpaceOnUse'], ['x', d.x || undefined], ['y', d.y || undefined], ['width', w], ['height', h]])}>${bg}${d.children.map((c) => node(c, 1, ctx)).join('')}</pattern>`;
    }
    case 'clipPath':
      return `<clipPath id="${xmlEscape(d.id)}"><rect${attrs([['x', d.x], ['y', d.y], ['width', d.width], ['height', d.height]])}/></clipPath>`;
    default:
      return ''; // shadows: not supported by svg2pdf → omitted
  }
}

/** Serialises `scene` as an SVG document string in the PDF-safe profile. */
export function pdfSafeSvg(scene: Scene): string {
  const backdrop = parseColor(backdropColor(scene)) ?? { r: 255, g: 255, b: 255, a: 1 };
  const ctx: Ctx = { defs: new Map(scene.defs.map((d) => [d.id, d])), backdrop: { ...backdrop, a: 1 } };
  const head = attrs([
    ['xmlns', 'http://www.w3.org/2000/svg'],
    ['xmlns:xlink', 'http://www.w3.org/1999/xlink'],
    ['width', scene.width],
    ['height', scene.height],
    ['viewBox', `0 0 ${num(scene.width)} ${num(scene.height)}`],
  ]);
  const defs = scene.defs.map((d) => def(d, ctx)).join('');
  return `<svg${head}>${defs ? `<defs>${defs}</defs>` : ''}${node(scene.root, 1, ctx)}</svg>`;
}
