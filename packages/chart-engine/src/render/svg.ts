/**
 * SVG renderer: Scene → SVG markup string. Pure (works in Node for tests and exports) and deterministic:
 * attributes in fixed order, numbers rounded to 2 decimals. Invisible hit-only marks are omitted.
 *
 * @packageDocumentation
 */
import type {
  GroupMark,
  MarkBase,
  Scene,
  SceneDef,
  SceneNode,
  ScenePaint,
  SceneStroke,
  SceneTransform,
  TextMark,
} from '@chartmaker/contracts';
import { fmt } from '../geometry/curves.js';
import { BUNDLED_FONT_FAMILY, DEFAULT_FONT_STACK } from '../text/measure.js';

/** SVG rendering options. */
export interface SvgOptions {
  /** Prepend `<?xml …?>` (standalone files). Default false. */
  xmlDeclaration?: boolean;
  /** Extra marks drawn on top (interaction overlay). */
  overlay?: GroupMark | null;
  /** CSS injected into a `<style>` element (e.g. `@font-face` with an embedded font for exports). */
  css?: string;
  /** Include `<title>`/`<desc>` (default true). */
  accessibility?: boolean;
}

/** Escapes text for XML content and attribute values. */
export function escapeXml(s: string): string {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

/** CSS font-family value for a scene font family. */
export function fontStack(family: string): string {
  return family === BUNDLED_FONT_FAMILY ? DEFAULT_FONT_STACK : `${family}, ${DEFAULT_FONT_STACK}`;
}

function paint(p: ScenePaint | undefined): string {
  if (p === undefined) return 'none';
  return typeof p === 'string' ? p : `url(#${p.ref})`;
}

function attrs(list: [string, string | number | undefined][]): string {
  return list
    .filter(([, v]) => v !== undefined && v !== '')
    .map(([k, v]) => ` ${k}="${typeof v === 'number' ? fmt(v) : escapeXml(v as string)}"`)
    .join('');
}

function strokeAttrs(s: SceneStroke | undefined): [string, string | number | undefined][] {
  if (!s) return [];
  return [
    ['stroke', paint(s.paint)],
    ['stroke-width', s.width],
    ['stroke-dasharray', s.dash?.map(fmt).join(' ')],
    ['stroke-linecap', s.cap],
    ['stroke-linejoin', s.join],
    ['stroke-opacity', s.opacity],
  ];
}

function transformAttr(t: SceneTransform | undefined): string | undefined {
  if (!t) return undefined;
  const parts: string[] = [];
  if (t.translate) parts.push(`translate(${fmt(t.translate[0])},${fmt(t.translate[1])})`);
  if (t.rotate) parts.push(`rotate(${fmt(t.rotate)})`);
  if (t.scale !== undefined && t.scale !== 1) parts.push(`scale(${fmt(t.scale)})`);
  if (t.scaleY !== undefined && t.scaleY !== 1) parts.push(`scale(1,${fmt(t.scaleY)})`);
  return parts.join(' ') || undefined;
}

/**
 * ARIA role of a mark: the explicit one, else `group` for labelled groups and `img` for other labelled marks
 * (`aria-label` is not allowed on generic SVG elements without a role).
 */
export function markRole(m: MarkBase & { kind?: string }): string | undefined {
  if (m.aria?.role) return m.aria.role;
  if (m.aria?.hidden || !m.aria?.label) return undefined;
  return m.kind === 'group' ? 'group' : 'img';
}

function common(m: MarkBase & { kind?: string }): [string, string | number | undefined][] {
  return [
    ['id', m.id],
    ['data-role', m.role],
    ['opacity', m.opacity !== undefined && m.opacity < 1 ? m.opacity : undefined],
    ['clip-path', m.clipPath ? `url(#${m.clipPath})` : undefined],
    ['filter', m.shadow ? `url(#${m.shadow})` : undefined],
    ['role', markRole(m)],
    ['aria-level', m.aria?.role === 'heading' ? Math.min(6, Math.max(1, Math.round(m.aria.level ?? 3))) : undefined],
    ['aria-sort', m.aria?.role === 'columnheader' && m.aria.sort ? m.aria.sort : undefined],
    ['aria-label', m.aria?.hidden ? undefined : m.aria?.label],
    ['aria-hidden', m.aria?.hidden ? 'true' : undefined],
  ];
}

/** True for marks that are hit targets only (no visible output). */
export function isInvisible(n: SceneNode): boolean {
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

/** A word space between wrapped lines that has no advance width (so text anchors are unaffected). */
const WORD_SPACER = '<tspan font-size="0"> </tspan>';

function textNode(t: TextMark): string {
  const lines = t.lines ?? [t.text];
  const lh = t.lineHeight ?? t.font.size * 1.25;
  const a = attrs([
    ...common(t),
    ['x', t.x],
    ['y', t.y],
    ['font-family', fontStack(t.font.family)],
    ['font-size', t.font.size],
    ['font-weight', t.font.weight !== 400 ? t.font.weight : undefined],
    ['font-style', t.font.style === 'italic' ? 'italic' : undefined],
    ['font-variant-numeric', t.font.tabularNumbers ? 'tabular-nums' : undefined],
    ['fill', paint(t.fill)],
    ['text-anchor', t.anchor !== 'start' ? t.anchor : undefined],
    ['transform', t.rotate ? `rotate(${fmt(t.rotate)},${fmt(t.x)},${fmt(t.y)})` : undefined],
    ['letter-spacing', t.letterSpacing],
    ...strokeAttrs(t.stroke),
  ]);
  if (lines.length === 1) return `<text${a}>${escapeXml(lines[0] ?? '')}</text>`;
  // Wrapped lines are joined by a zero-size space, so the element's text content keeps word breaks ("plan and", not
  // "planand") for copy, search and assistive technology, without widening a centred line (QA CM-19).
  const spans = lines.map((l, i) => `<tspan x="${fmt(t.x)}"${i ? ` dy="${fmt(lh)}"` : ''}>${escapeXml(l)}</tspan>`).join(WORD_SPACER);
  return `<text${a}>${spans}</text>`;
}

/** Renders one node (recursively). */
export function renderNode(n: SceneNode): string {
  switch (n.kind) {
    case 'group': {
      const inner = n.children.map(renderNode).join('');
      return `<g${attrs([...common(n), ['transform', transformAttr(n.transform)]])}>${inner}</g>`;
    }
    case 'rect':
      if (isInvisible(n)) return '';
      return `<rect${attrs([...common(n), ['x', n.x], ['y', n.y], ['width', Math.max(0, n.width)], ['height', Math.max(0, n.height)], ['rx', n.rx], ['fill', paint(n.fill)], ...strokeAttrs(n.stroke)])}/>`;
    case 'path':
      if (isInvisible(n) || !n.d) return '';
      return `<path${attrs([...common(n), ['d', n.d], ['fill', paint(n.fill)], ['fill-rule', n.fillRule], ...strokeAttrs(n.stroke)])}/>`;
    case 'line':
      return `<line${attrs([...common(n), ['x1', n.x1], ['y1', n.y1], ['x2', n.x2], ['y2', n.y2], ...strokeAttrs(n.stroke)])}/>`;
    case 'polyline': {
      if (isInvisible(n) || n.points.length === 0) return '';
      const pts = n.points.map(([x, y]) => `${fmt(x)},${fmt(y)}`).join(' ');
      const tag = n.closed ? 'polygon' : 'polyline';
      return `<${tag}${attrs([...common(n), ['points', pts], ['fill', paint(n.fill)], ...strokeAttrs(n.stroke)])}/>`;
    }
    case 'circle':
      if (isInvisible(n)) return '';
      return `<circle${attrs([...common(n), ['cx', n.cx], ['cy', n.cy], ['r', n.r], ['fill', paint(n.fill)], ...strokeAttrs(n.stroke)])}/>`;
    case 'text':
      return textNode(n);
    default:
      return `<image${attrs([
        ...common(n),
        ['x', n.x],
        ['y', n.y],
        ['width', n.width],
        ['height', n.height],
        ['preserveAspectRatio', n.stretch ? 'none' : undefined],
        ['transform', imageFlip(n)],
        ['href', n.href],
      ])}/>`;
  }
}

/** Mirror transform of a flipped image about its own box (picture-fill tiles). */
export function imageFlip(n: { x: number; y: number; width: number; height: number; flip?: 'x' | 'y' | 'xy' }): string | undefined {
  if (!n.flip) return undefined;
  const fx = n.flip !== 'y';
  const fy = n.flip !== 'x';
  return `matrix(${fx ? -1 : 1},0,0,${fy ? -1 : 1},${fmt(fx ? 2 * n.x + n.width : 0)},${fmt(fy ? 2 * n.y + n.height : 0)})`;
}

/** SVG filter primitives of a shadow def: drop shadow, inner shadow (FO-41) or a blurred silhouette (FO-42). */
function shadowFilter(d: Extract<SceneDef, { kind: 'shadow' }>): string {
  const flood = attrs([
    ['flood-color', d.color],
    ['flood-opacity', d.opacity],
  ]);
  if (d.inset) {
    return (
      `<feComponentTransfer in="SourceAlpha"><feFuncA type="table" tableValues="1 0"/></feComponentTransfer>` +
      `<feOffset${attrs([['dx', d.dx], ['dy', d.dy]])}/><feGaussianBlur${attrs([['stdDeviation', d.blur / 2]])} result="b"/>` +
      `<feFlood${flood}/><feComposite in2="b" operator="in"/><feComposite in2="SourceAlpha" operator="in" result="s"/>` +
      `<feMerge><feMergeNode in="SourceGraphic"/><feMergeNode in="s"/></feMerge>`
    );
  }
  if (d.knockout) {
    // The silhouette's own alpha is normalised to 1 first, so the shadow opacity applies once.
    return `<feComponentTransfer in="SourceAlpha"><feFuncA type="linear" slope="1000"/></feComponentTransfer><feGaussianBlur${attrs([['stdDeviation', d.blur / 2]])}/><feOffset${attrs([['dx', d.dx], ['dy', d.dy]])} result="b"/><feFlood${flood}/><feComposite in2="b" operator="in"/>`;
  }
  return `<feDropShadow${attrs([['dx', d.dx], ['dy', d.dy], ['stdDeviation', d.blur / 2], ['flood-color', d.color], ['flood-opacity', d.opacity]])}/>`;
}

/** Renders one def. */
export function renderDef(d: SceneDef): string {
  const stops = (list: { offset: number; color: string; opacity?: number }[]): string =>
    list.map((s) => `<stop${attrs([['offset', s.offset], ['stop-color', s.color], ['stop-opacity', s.opacity]])}/>`).join('');
  switch (d.kind) {
    case 'linearGradient':
      return `<linearGradient${attrs([['id', d.id], ['x1', d.x1], ['y1', d.y1], ['x2', d.x2], ['y2', d.y2]])}>${stops(d.stops)}</linearGradient>`;
    case 'radialGradient':
      return `<radialGradient${attrs([['id', d.id], ['cx', d.cx], ['cy', d.cy], ['r', d.r]])}>${stops(d.stops)}</radialGradient>`;
    case 'pattern': {
      const w = d.width ?? d.size;
      const h = d.height ?? d.size;
      const bg = d.background ? `<rect width="${fmt(w)}" height="${fmt(h)}" fill="${escapeXml(d.background)}"/>` : '';
      return `<pattern${attrs([['id', d.id], ['patternUnits', 'userSpaceOnUse'], ['x', d.x || undefined], ['y', d.y || undefined], ['width', w], ['height', h]])}>${bg}${d.children.map(renderNode).join('')}</pattern>`;
    }
    case 'clipPath':
      return `<clipPath id="${escapeXml(d.id)}"><rect${attrs([['x', d.x], ['y', d.y], ['width', d.width], ['height', d.height]])}/></clipPath>`;
    default:
      return `<filter${attrs([['id', d.id], ['x', '-20%'], ['y', '-20%'], ['width', '140%'], ['height', '140%']])}>${shadowFilter(d)}</filter>`;
  }
}

/** Renders a scene to an SVG document string. */
export function renderSvgString(scene: Scene, opts: SvgOptions = {}): string {
  const a11y = opts.accessibility !== false;
  const titleId = `${scene.root.id}-title`;
  const descId = `${scene.root.id}-desc`;
  const head = attrs([
    ['xmlns', 'http://www.w3.org/2000/svg'],
    ['width', scene.width],
    ['height', scene.height],
    ['viewBox', `0 0 ${fmt(scene.width)} ${fmt(scene.height)}`],
    ['role', 'img'],
    ['aria-labelledby', a11y ? `${titleId} ${descId}` : undefined],
  ]);
  const parts: string[] = [];
  if (opts.xmlDeclaration) parts.push('<?xml version="1.0" encoding="UTF-8"?>');
  parts.push(`<svg${head}>`);
  if (a11y) {
    parts.push(`<title id="${escapeXml(titleId)}">${escapeXml(scene.meta.description.title || scene.meta.title || 'Chart')}</title>`);
    parts.push(`<desc id="${escapeXml(descId)}">${escapeXml(scene.meta.description.summary)}</desc>`);
  }
  // Kerning/ligatures off so rendered widths equal the measured advance sums (research E §7).
  parts.push(`<style>${opts.css ?? ''}text{font-kerning:none;font-variant-ligatures:none}</style>`);
  if (scene.defs.length) parts.push(`<defs>${scene.defs.map(renderDef).join('')}</defs>`);
  parts.push(renderNode(scene.root));
  if (opts.overlay) parts.push(renderNode(opts.overlay));
  parts.push('</svg>');
  return parts.join('');
}

/**
 * Renders only an interaction overlay (crosshair, brush, hover/focus rings) as a decorative SVG sized like the
 * scene, for stacking over the base layer. The overlay never carries defs, text or accessible content.
 */
export function renderOverlaySvgString(scene: Scene, overlay: GroupMark): string {
  const head = attrs([
    ['xmlns', 'http://www.w3.org/2000/svg'],
    ['width', scene.width],
    ['height', scene.height],
    ['viewBox', `0 0 ${fmt(scene.width)} ${fmt(scene.height)}`],
    ['aria-hidden', 'true'],
    ['focusable', 'false'],
  ]);
  return `<svg${head}>${renderNode(overlay)}</svg>`;
}
