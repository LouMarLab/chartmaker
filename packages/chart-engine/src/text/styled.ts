/**
 * Styled and rich text (EL-03, EL-14, EL-79, FO-63…FO-69): Excel's font effects (underline styles, single/double
 * strikethrough, superscript/subscript, small caps / all caps, character spacing) and text options (text fill and
 * outline, shadow / glow / soft edges, direction, custom angle) turned into ordinary scene marks.
 *
 * Decorations are geometry (lines and paths), runs are separate text marks placed with the bundled metrics, so the
 * SVG and Canvas renderers and every exporter draw them without special support. The scene's text marks only gain
 * two optional properties, `letterSpacing` and `stroke`.
 *
 * **Byte-identical default:** when an element sets none of these options, {@link styledTextNode} returns exactly
 * the plain `textMark` the compiler produced before (same id, attributes and rounding).
 *
 * @packageDocumentation
 */
import type {
  DatumRef,
  ElementStyle,
  FontSpec,
  MarkAria,
  SceneFont,
  SceneNode,
  ScenePaint,
  SceneStroke,
  TextMark,
  TextOptionsSpec,
  UnderlineStyle,
} from '@chartmaker/contracts';
import { fmt } from '../geometry/curves.js';
import { round, textMark } from '../scene/marks.js';
import type { PaintRegistry } from '../scene/style.js';
import { LINE_HEIGHT, baselineOffset, measureBlock, measureText, verticalMetrics } from './measure.js';

/** Size factor of superscript / subscript text (Excel draws shifted text at about two thirds of its size). */
export const SHIFTED_SIZE = 2 / 3;
/** Size factor of the lowercase letters in small caps. */
export const SMALL_CAPS_SIZE = 0.8;

/** A resolved text style: the scene font and fill plus the decorations that need the styled path. */
export interface TextStyle {
  /** Font drawn (reduced for superscript / subscript). */
  font: SceneFont;
  /** Font of the line box (unreduced). */
  lineFont: SceneFont;
  fill: ScenePaint;
  /** Plain colour of the text (decorations default to it). */
  color: string;
  caps?: 'small' | 'all';
  letterSpacing?: number;
  /** Baseline shift in px (positive = up). */
  shift?: number;
  underline?: Exclude<UnderlineStyle, 'none'>;
  underlineColor?: string;
  strike?: 'single' | 'double';
  outline?: SceneStroke;
}

/** Element-level text effects (applied to the whole text block). */
export interface TextEffects {
  /** Shadow / glow / soft-edge def id. */
  effect?: string;
  /** Reflection opacity and distance. */
  reflection?: { opacity: number; distance: number };
}

/** True when the style draws like a plain `textMark` (no decorations, spacing, shift, caps or outline). */
export function isPlainStyle(st: TextStyle): boolean {
  return (
    st.caps === undefined &&
    st.letterSpacing === undefined &&
    st.shift === undefined &&
    st.underline === undefined &&
    st.strike === undefined &&
    st.outline === undefined &&
    typeof st.fill === 'string' &&
    st.font === st.lineFont
  );
}

/**
 * Resolves a font spec's decorations and an element's text options over an already resolved font and colour
 * (`resolveFont`). Without any of the new options the result is plain ({@link isPlainStyle}).
 */
export function resolveTextStyle(font: FontSpec | undefined, text: TextOptionsSpec | undefined, base: { font: SceneFont; color: string }, paints: PaintRegistry): TextStyle {
  const st: TextStyle = { font: base.font, lineFont: base.font, fill: base.color, color: base.color };
  if (font?.caps === 'small' || font?.caps === 'all') st.caps = font.caps;
  if (font?.letterSpacing !== undefined && font.letterSpacing !== 0) st.letterSpacing = font.letterSpacing;
  if (font?.baselineShift !== undefined && font.baselineShift !== 0) {
    st.font = { ...base.font, size: round(base.font.size * SHIFTED_SIZE) };
    st.shift = (font.baselineShift / 100) * base.font.size;
  }
  if (font?.underline !== undefined && font.underline !== 'none') st.underline = font.underline;
  if (font?.underlineColor !== undefined) st.underlineColor = font.underlineColor;
  if (font?.strike === 'single' || font?.strike === 'double') st.strike = font.strike;
  const fill = text?.fill;
  if (fill !== undefined) {
    // Patterns have no meaning on glyphs here: they draw in their foreground colour.
    const p = typeof fill === 'object' && fill.type === 'pattern' ? fill.foreground : paints.paint(fill);
    if (p !== undefined) {
      st.fill = p;
      if (typeof p === 'string') st.color = p;
    }
  }
  const outline = text?.outline ? paints.stroke(text.outline, { color: st.color, width: 0.75 }) : undefined;
  if (outline) st.outline = outline;
  return st;
}

/** Element-level effects of the text options (shadow, else glow, else soft edges; reflection). */
export function resolveTextEffects(text: TextOptionsSpec | undefined, color: string, paints: PaintRegistry): TextEffects | undefined {
  if (!text) return undefined;
  const fx: TextEffects = {};
  const effect = paints.effect({ ...(text.shadow ? { shadow: text.shadow } : {}), ...(text.glow ? { glow: text.glow } : {}), ...(text.softEdge ? { softEdge: text.softEdge } : {}) } as ElementStyle, color);
  if (effect) fx.effect = effect;
  if (text.reflection) fx.reflection = { opacity: text.reflection.opacity ?? 0.5, distance: text.reflection.distance ?? 0 };
  return fx.effect || fx.reflection ? fx : undefined;
}

/** Applies the caps transform of a style to a string (`all` → upper case; `small` keeps case for measuring). */
export function capsText(text: string, st: TextStyle): string {
  return st.caps === 'all' ? text.toUpperCase() : text;
}

/** One piece of a line drawn with a single font. */
export interface StyledSegment {
  text: string;
  style: TextStyle;
  /** Drawn font (small-caps lowercase letters are smaller). */
  font: SceneFont;
  width: number;
}

/** One line of styled text. */
export interface StyledLine {
  segments: StyledSegment[];
  width: number;
  /** Plain text of the line. */
  text: string;
}

/** A measured block of styled text. */
export interface StyledBlock {
  lines: StyledLine[];
  width: number;
  height: number;
  lineHeight: number;
  /** Offset from the block top to the first baseline. */
  baseline: number;
  /** True when every segment is plain and shares one style (drawn as one `textMark`). */
  plain: boolean;
}

const isLower = (ch: string): boolean => ch !== ch.toUpperCase() && ch === ch.toLowerCase();

/** Splits one string of one style into drawable segments (small caps: lowercase runs become smaller capitals). */
export function segmentsOf(text: string, st: TextStyle): StyledSegment[] {
  const t = capsText(text, st);
  if (st.caps !== 'small') return t ? [{ text: t, style: st, font: st.font, width: segWidth(t, st.font, st.letterSpacing) }] : [];
  const small: SceneFont = { ...st.font, size: round(st.font.size * SMALL_CAPS_SIZE) };
  const out: StyledSegment[] = [];
  let cur = '';
  let curSmall = false;
  const flush = (): void => {
    if (!cur) return;
    const f = curSmall ? small : st.font;
    const s = curSmall ? cur.toUpperCase() : cur;
    out.push({ text: s, style: st, font: f, width: segWidth(s, f, st.letterSpacing) });
    cur = '';
  };
  for (const ch of Array.from(t)) {
    const l = isLower(ch);
    if (cur && l !== curSmall) flush();
    curSmall = l;
    cur += ch;
  }
  flush();
  return out;
}

function segWidth(text: string, font: SceneFont, letterSpacing: number | undefined): number {
  return measureText(text, font) + (letterSpacing ? Array.from(text).length * letterSpacing : 0);
}

/** Width of one line of text drawn in a style. */
export function styledWidth(text: string, st: TextStyle): number {
  if (isPlainStyle(st)) return measureText(text, st.font);
  return segmentsOf(text, st).reduce((s, g) => s + g.width, 0);
}

/** A width measurer bound to a style (for wrapping and truncation). */
export function styledMeasure(st: TextStyle): (text: string) => number {
  return (t) => styledWidth(t, st);
}

/** Greedy word wrap with a custom measurer (explicit `\n` breaks; long words truncated). */
export function wrapWith(text: string, measure: (s: string) => number, maxWidth: number, maxLines = Infinity): string[] {
  const lines: string[] = [];
  for (const paragraph of text.split('\n')) {
    let current = '';
    for (const word of paragraph.split(/\s+/).filter(Boolean)) {
      const candidate = current ? `${current} ${word}` : word;
      if (measure(candidate) <= maxWidth || !current) current = candidate;
      else {
        lines.push(current);
        current = word;
      }
    }
    lines.push(current);
  }
  const fit = (l: string): string => (measure(l) <= maxWidth ? l : truncateWith(l, measure, maxWidth));
  const fitted = lines.map(fit);
  if (fitted.length <= maxLines) return fitted;
  const kept = fitted.slice(0, Math.max(1, maxLines));
  const last = kept.length - 1;
  kept[last] = truncateWith(`${kept[last] ?? ''}…`, measure, maxWidth);
  return kept;
}

/** Truncates with an ellipsis using a custom measurer. */
export function truncateWith(text: string, measure: (s: string) => number, maxWidth: number): string {
  if (measure(text) <= maxWidth) return text;
  const ell = '…';
  if (measure(ell) > maxWidth) return '';
  const chars = Array.from(text);
  let lo = 0;
  let hi = chars.length;
  while (lo < hi) {
    const mid = Math.ceil((lo + hi) / 2);
    if (measure(chars.slice(0, mid).join('').trimEnd() + ell) <= maxWidth) lo = mid;
    else hi = mid - 1;
  }
  return chars.slice(0, lo).join('').trimEnd() + ell;
}

function blockOf(lines: StyledLine[], lineFont: SceneFont, plain: boolean): StyledBlock {
  const lineHeight = lineFont.size * LINE_HEIGHT;
  return {
    lines,
    width: Math.max(0, ...lines.map((l) => l.width)),
    height: lines.length * lineHeight,
    lineHeight,
    baseline: baselineOffset(lineFont, lineHeight),
    plain,
  };
}

/**
 * Measures (and optionally wraps) one string in one style. Plain styles wrap exactly like `measureBlock`
 * (`truncateText` / `wrapText` semantics); `stacked` puts every character on its own line (FO-69).
 */
export function styledBlock(text: string, st: TextStyle, maxWidth = Infinity, maxLines = Infinity, stacked = false): StyledBlock {
  const plain = isPlainStyle(st);
  const measure = plain ? (s: string): number => measureText(s, st.font) : styledMeasure(st);
  let raw: string[];
  if (stacked) raw = Array.from(text.replace(/\s+/g, ' ').trim());
  else if (plain) raw = measureBlock(text, st.font, maxWidth, maxLines).lines;
  else if (Number.isFinite(maxWidth)) raw = wrapWith(text, measure, maxWidth, maxLines);
  else raw = text.split('\n');
  return blockFromLines(raw, st);
}

/** A styled block from already broken lines (tick labels, legend labels). */
export function blockFromLines(lines: readonly string[], st: TextStyle): StyledBlock {
  const plain = isPlainStyle(st);
  const out: StyledLine[] = lines.map((l) => {
    const segments = plain ? (l ? [{ text: l, style: st, font: st.font, width: measureText(l, st.font) }] : []) : segmentsOf(l, st);
    return { segments, width: segments.reduce((s, g) => s + g.width, 0), text: capsText(l, st) };
  });
  return blockOf(out, st.lineFont, plain);
}

/** True when a font spec sets any font effect handled by the styled path (FO-63, FO-64, FO-67). */
export function fontHasEffects(f: FontSpec | undefined): boolean {
  if (!f) return false;
  return (
    (f.underline !== undefined && f.underline !== 'none') ||
    (f.strike !== undefined && f.strike !== 'none') ||
    (f.baselineShift !== undefined && f.baselineShift !== 0) ||
    (f.caps !== undefined && f.caps !== 'none') ||
    (f.letterSpacing !== undefined && f.letterSpacing !== 0)
  );
}

/** True when an element style needs the styled text path (font effects or text options). */
export function styleHasTextOptions(style: ElementStyle | undefined, chartFont?: FontSpec): boolean {
  return fontHasEffects(style?.font ?? chartFont) || (style?.text !== undefined && Object.keys(style.text).length > 0);
}

/**
 * Node of a block whose (unrotated) box is centred on (cx, cy) and rotated by `rotate` degrees about that centre;
 * lines are centred. Used for rotated titles, axis titles and data labels.
 */
export function centredBlockNode(block: StyledBlock, cx: number, cy: number, rotate: number, at: Omit<StyledPlacement, 'x' | 'y' | 'anchor' | 'rotate'>, fx?: TextEffects): SceneNode {
  const c = block.height / 2 - block.baseline;
  const r = (rotate * Math.PI) / 180;
  const x = cx + c * Math.sin(r);
  const y = cy - c * Math.cos(r);
  return styledTextNode(block, { ...at, x, y, anchor: 'middle', ...(rotate ? { rotate } : {}) }, fx);
}

/** A rich-text run with its resolved style. */
export interface StyledRun {
  text: string;
  style: TextStyle;
}

/**
 * Lays out rich-text runs (EL-03) into lines: words keep their run's style, lines break between words at
 * `maxWidth` (and at `\n`), at most `maxLines` lines (the rest is dropped and the last line ends in "…").
 */
export function richBlock(runs: readonly StyledRun[], maxWidth = Infinity, maxLines = Infinity): StyledBlock {
  type Word = { segs: StyledSegment[]; width: number; space: number; text: string };
  const paragraphs: Word[][] = [[]];
  let glue = false;
  for (const run of runs) {
    const parts = run.text.split('\n');
    parts.forEach((part, pi) => {
      if (pi > 0) {
        paragraphs.push([]);
        glue = false;
      }
      const tokens = part.split(/(\s+)/);
      for (const tok of tokens) {
        if (!tok) continue;
        const para = paragraphs[paragraphs.length - 1] as Word[];
        if (/^\s+$/.test(tok)) {
          glue = false;
          const last = para[para.length - 1];
          if (last) last.space = styledWidth(' ', run.style);
          continue;
        }
        const segs = segmentsOf(tok, run.style);
        const width = segs.reduce((s, g) => s + g.width, 0);
        const prev = para[para.length - 1];
        // A word continuing across a run boundary (no space between runs) is glued to the previous word.
        if (glue && prev && prev.space === 0) {
          prev.segs.push(...segs);
          prev.width += width;
          prev.text += capsText(tok, run.style);
        } else para.push({ segs, width, space: 0, text: capsText(tok, run.style) });
        glue = true;
      }
    });
  }
  const lines: StyledLine[] = [];
  for (const para of paragraphs) {
    let cur: Word[] = [];
    let w = 0;
    const flush = (): void => {
      const segs: StyledSegment[] = [];
      cur.forEach((word, i) => {
        segs.push(...word.segs);
        const sp = i < cur.length - 1 ? word.space : 0;
        if (sp > 0) segs.push({ text: ' ', style: word.segs[word.segs.length - 1]?.style ?? (word.segs[0] as StyledSegment).style, font: (word.segs[word.segs.length - 1] as StyledSegment).font, width: sp });
      });
      lines.push({ segments: mergeSpaces(segs), width: w, text: cur.map((x) => x.text).join(' ') });
      cur = [];
      w = 0;
    };
    for (const word of para) {
      const add = (cur.length ? (cur[cur.length - 1] as Word).space : 0) + word.width;
      if (cur.length && w + add > maxWidth) flush();
      w += cur.length ? (cur[cur.length - 1] as Word).space + word.width : word.width;
      cur.push(word);
    }
    flush();
  }
  let out = lines;
  if (out.length > maxLines) {
    out = out.slice(0, Math.max(1, maxLines));
    const last = out[out.length - 1] as StyledLine;
    const tail = last.segments[last.segments.length - 1];
    if (tail) {
      const ell = '…';
      tail.text = `${tail.text}${ell}`;
      const extra = segWidth(ell, tail.font, tail.style.letterSpacing);
      tail.width += extra;
      last.width += extra;
      last.text += ell;
    }
  }
  const lineFont = runs.reduce<SceneFont | undefined>((m, r) => (!m || r.style.lineFont.size > m.size ? r.style.lineFont : m), undefined) ?? { family: 'Inter', size: 12, weight: 400, style: 'normal' };
  return blockOf(out, lineFont, false);
}

/** Joins a trailing space segment into the previous segment of the same style (fewer marks). */
function mergeSpaces(segs: StyledSegment[]): StyledSegment[] {
  const out: StyledSegment[] = [];
  for (const s of segs) {
    const prev = out[out.length - 1];
    if (prev && prev.style === s.style && prev.font === s.font) {
      prev.text += s.text;
      prev.width += s.width;
    } else out.push({ ...s });
  }
  return out;
}

/** Placement of a styled block. */
export interface StyledPlacement {
  id: string;
  role: string;
  /** Anchor point: x at the anchor, y = baseline of the first line. */
  x: number;
  y: number;
  anchor: TextMark['anchor'];
  /** Rotation in degrees around (x, y). */
  rotate?: number;
  aria?: MarkAria;
  datum?: DatumRef;
  opacity?: number;
}

/** Underline geometry per style: [stroke width factor, dash pattern in multiples of the thickness, double, wavy]. */
const UNDERLINES: Record<Exclude<UnderlineStyle, 'none'>, [number, number[] | undefined, boolean, boolean]> = {
  single: [1, undefined, false, false],
  words: [1, undefined, false, false],
  double: [0.75, undefined, true, false],
  heavy: [2, undefined, false, false],
  dotted: [1, [1, 1.5], false, false],
  dottedHeavy: [2, [1, 1.5], false, false],
  dash: [1, [4, 2], false, false],
  dashHeavy: [2, [4, 2], false, false],
  dashLong: [1, [8, 3], false, false],
  dashLongHeavy: [2, [8, 3], false, false],
  dotDash: [1, [4, 2, 1, 2], false, false],
  dotDashHeavy: [2, [4, 2, 1, 2], false, false],
  dotDotDash: [1, [4, 2, 1, 2, 1, 2], false, false],
  dotDotDashHeavy: [2, [4, 2, 1, 2, 1, 2], false, false],
  wavy: [1, undefined, false, true],
  wavyHeavy: [2, undefined, false, true],
  wavyDouble: [0.75, undefined, true, true],
};

/** Thickness of an underline / strikethrough for a font size (px). */
export function decorationThickness(size: number): number {
  return Math.max(0.75, size / 16);
}

/** A horizontal wave path from x0 to x1 at y (amplitude `a`, wavelength `4a`). */
export function wavePath(x0: number, x1: number, y: number, a: number): string {
  const step = Math.max(1, a * 2);
  let d = `M${fmt(x0)},${fmt(y)}`;
  let up = true;
  for (let x = x0; x < x1 - 1e-6; x += step) {
    const nx = Math.min(x1, x + step);
    d += `Q${fmt((x + nx) / 2)},${fmt(y + (up ? -a : a))} ${fmt(nx)},${fmt(y)}`;
    up = !up;
  }
  return d;
}

/**
 * Builds the scene node of a styled block. A plain block with no effects is exactly the `textMark` the compiler
 * drew before; otherwise a group (same id, role and accessible name) holds one text mark per segment and the
 * decoration lines, translated (and rotated) to the anchor.
 */
export function styledTextNode(block: StyledBlock, at: StyledPlacement, fx?: TextEffects): SceneNode {
  const first = block.lines[0]?.segments[0];
  if (block.plain && !fx) {
    const st = first?.style;
    const font = st?.font ?? { family: 'Inter', size: 12, weight: 400, style: 'normal' as const };
    return textMark(at.id, at.role, block.lines.length > 1 ? block.lines.map((l) => l.text) : (block.lines[0]?.text ?? ''), at.x, at.y, font, st?.fill ?? '#000', at.anchor, {
      ...(at.rotate ? { rotate: at.rotate } : {}),
      ...(at.aria ? { aria: at.aria } : {}),
      ...(at.datum ? { datum: at.datum } : {}),
      ...(at.opacity !== undefined ? { opacity: at.opacity } : {}),
    });
  }
  const children: SceneNode[] = [];
  const lh = block.lineHeight;
  block.lines.forEach((line, li) => {
    const base = li * lh;
    let x = at.anchor === 'middle' ? -line.width / 2 : at.anchor === 'end' ? -line.width : 0;
    line.segments.forEach((seg, si) => {
      const st = seg.style;
      const y = base - (st.shift ?? 0);
      if (seg.text.trim()) {
        const mark: TextMark = {
          kind: 'text',
          id: `${at.id}-s${li}-${si}`,
          role: at.role,
          x: round(x),
          y: round(y),
          text: seg.text,
          font: seg.font,
          fill: st.fill,
          anchor: 'start',
          width: round(seg.width),
          ...(st.letterSpacing !== undefined ? { letterSpacing: st.letterSpacing } : {}),
          ...(st.outline ? { stroke: st.outline } : {}),
          ...(at.datum && li === 0 && si === 0 ? { datum: at.datum } : {}),
        };
        children.push(mark);
      }
      children.push(...decorations(`${at.id}-d${li}-${si}`, seg, x, y));
      x += seg.width;
    });
  });
  if (fx?.reflection) children.push(...reflection(at.id, block, children, fx.reflection));
  const label = at.aria?.label ?? block.lines.map((l) => l.text).join(' ');
  return {
    kind: 'group',
    id: at.id,
    role: at.role,
    transform: { translate: [round(at.x), round(at.y)], ...(at.rotate ? { rotate: at.rotate } : {}) },
    children,
    aria: at.aria ? { ...at.aria, label } : { label },
    ...(fx?.effect ? { shadow: fx.effect } : {}),
    ...(at.opacity !== undefined && at.opacity < 1 ? { opacity: at.opacity } : {}),
  };
}

/** Underline / strikethrough marks of one segment drawn at (x, y) (baseline). */
function decorations(id: string, seg: StyledSegment, x: number, y: number): SceneNode[] {
  const st = seg.style;
  const out: SceneNode[] = [];
  if (!st.underline && !st.strike) return out;
  const t = decorationThickness(st.lineFont.size);
  const color = st.underlineColor ?? st.color;
  const strokeOf = (w: number, dash?: number[]): SceneStroke => ({ paint: color, width: round(w), ...(dash ? { dash: dash.map((d) => round(d * w)) } : {}) });
  const line = (sid: string, x0: number, x1: number, yy: number, s: SceneStroke): SceneNode => ({
    kind: 'line',
    id: sid,
    role: 'text-decoration',
    x1: round(x0),
    y1: round(yy),
    x2: round(x1),
    y2: round(yy),
    stroke: s,
    aria: { hidden: true },
  });
  if (st.underline) {
    const [wf, dash, double, wavy] = UNDERLINES[st.underline];
    const w = t * wf;
    const uy = y + Math.max(1.5, seg.font.size * 0.12) + w / 2;
    // "Words only": one line per word, spaces skipped.
    const spans: [number, number][] = [];
    if (st.underline === 'words') {
      let cx = x;
      for (const part of seg.text.split(/(\s+)/)) {
        if (!part) continue;
        const pw = segWidth(part, seg.font, st.letterSpacing);
        if (part.trim()) spans.push([cx, cx + pw - (st.letterSpacing ?? 0)]);
        cx += pw;
      }
    } else spans.push([x, x + seg.width - (st.letterSpacing ?? 0)]);
    spans.forEach(([a, b], i) => {
      const ys = double ? [uy, uy + w * 2.5] : [uy];
      ys.forEach((yy, k) => {
        const sid = `${id}-u${i}${k ? `-${k}` : ''}`;
        if (wavy) out.push({ kind: 'path', id: sid, role: 'text-decoration', d: wavePath(a, b, yy, Math.max(0.75, w)), stroke: strokeOf(w), aria: { hidden: true } });
        else out.push(line(sid, a, b, yy, strokeOf(w, dash)));
      });
    });
  }
  if (st.strike) {
    const sy = y - verticalMetrics(seg.font).xHeight / 2;
    const end = x + seg.width - (st.letterSpacing ?? 0);
    if (st.strike === 'double') {
      out.push(line(`${id}-x0`, x, end, sy - t, strokeOf(t * 0.75)), line(`${id}-x1`, x, end, sy + t, strokeOf(t * 0.75)));
    } else out.push(line(`${id}-x`, x, end, sy, strokeOf(t)));
  }
  return out;
}

/** Reflection: the text marks mirrored below the block (approximation: drawn upside down, faded). */
function reflection(id: string, block: StyledBlock, marks: SceneNode[], r: { opacity: number; distance: number }): SceneNode[] {
  const lineFont = block.lines[0]?.segments[0]?.style.lineFont;
  const descent = lineFont ? verticalMetrics(lineFont).descent : 0;
  // Mirror axis: just below the last line's descent.
  const axis = (block.lines.length - 1) * block.lineHeight + descent + r.distance / 2;
  const texts = marks.filter((m): m is TextMark => m.kind === 'text');
  if (!texts.length) return [];
  return [
    {
      kind: 'group',
      id: `${id}-reflection`,
      role: 'text-reflection',
      transform: { translate: [0, round(2 * axis)], scaleY: -1 },
      opacity: round(Math.max(0, Math.min(1, r.opacity))),
      aria: { hidden: true },
      children: texts.map((t) => ({ ...t, id: `${t.id}-r` })),
    },
  ];
}

/** Rotation in degrees of a text direction / custom angle (FO-69): rotate 90° = −90 (reads bottom-up) etc. */
export function directionRotation(text: TextOptionsSpec | undefined, fallback = 0): number {
  switch (text?.direction) {
    case 'rotate90':
      return 90;
    case 'rotate270':
      return -90;
    case 'stacked':
      return 0;
    case 'horizontal':
      return text.angle ?? 0;
    default:
      return text?.angle ?? fallback;
  }
}
