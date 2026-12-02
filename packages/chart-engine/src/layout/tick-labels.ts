/**
 * Tick-label collision handling. For horizontal axes the automatic strategy follows Excel (EL-42/EL-26):
 * horizontal → wrap (category axes, ≤ 2 lines) → rotate −45° → rotate −90° → skip labels (smallest interval
 * without collisions). `stagger`, `hide`, `rotate` and `none` modes restrict the strategy. Vertical axes only
 * skip labels.
 *
 * @packageDocumentation
 */
import type { LabelOverlapMode, SceneFont } from '@chartmaker/contracts';
import { LINE_HEIGHT, measureText, verticalMetrics, wrapText } from '../text/measure.js';

/** Input label. */
export interface TickLabelInput {
  pos: number;
  label: string;
}

/** Layout decision. */
export interface TickLabelLayout {
  /** Rotation in degrees (0 or negative = counter-clockwise, Excel style). */
  rotation: number;
  /** Show every n-th label. */
  interval: number;
  /** Alternate labels between two rows. */
  stagger: boolean;
  /** Lines per label (wrapped), aligned with the input. */
  lines: string[][];
  /** Extent perpendicular to the axis (px), excluding offset. */
  depth: number;
  /** How far labels overhang the first / last tick along the axis (px). */
  overhangStart: number;
  overhangEnd: number;
}

/** Options. */
export interface TickLabelOptions {
  orientation: 'horizontal' | 'vertical';
  overlap?: LabelOverlapMode;
  rotation?: number | 'auto';
  interval?: number | 'auto';
  /** Allow wrapping into 2 lines (category axes). */
  allowWrap?: boolean;
  /** Minimum gap between labels (px). */
  gap?: number;
  /** Width of a label (default: `measureText` with `font`); styled labels pass their own (FO-64, FO-67). */
  measure?: (text: string) => number;
}

function fits(widths: number[], positions: number[], interval: number, gap: number, stagger: boolean): boolean {
  const step = stagger ? 2 : 1;
  for (let i = 0; i + interval * step < positions.length; i += interval) {
    const j = i + interval * step;
    const need = ((widths[i] as number) + (widths[j] as number)) / 2 + gap;
    if (Math.abs((positions[j] as number) - (positions[i] as number)) < need) return false;
  }
  return true;
}

function rotatedFits(positions: number[], interval: number, lineHeight: number, angle: number): boolean {
  const s = Math.sin((Math.abs(angle) * Math.PI) / 180);
  for (let i = 0; i + interval < positions.length; i += interval) {
    if (Math.abs((positions[i + interval] as number) - (positions[i] as number)) * s < lineHeight * 0.95) return false;
  }
  return true;
}

function smallestInterval(test: (interval: number) => boolean, n: number): number {
  for (let k = 1; k < Math.max(2, n); k++) if (test(k)) return k;
  return Math.max(1, n);
}

/** Decides rotation / interval / wrapping for tick labels. */
export function layoutTickLabels(ticks: readonly TickLabelInput[], font: SceneFont, opts: TickLabelOptions): TickLabelLayout {
  const gap = opts.gap ?? 6;
  const measure = opts.measure ?? ((t: string): number => measureText(t, font));
  const lh = font.size * LINE_HEIGHT;
  const cap = verticalMetrics(font).capHeight;
  const positions = ticks.map((t) => t.pos);
  const widths = ticks.map((t) => measure(t.label));
  const single = ticks.map((t) => [t.label]);
  const maxW = Math.max(0, ...widths);
  const n = ticks.length;
  const fixedInterval = typeof opts.interval === 'number' ? Math.max(1, Math.round(opts.interval)) : undefined;
  const mode = opts.overlap ?? 'auto';

  const horizontalResult = (interval: number, stagger: boolean, lines = single): TickLabelLayout => {
    const lineCount = Math.max(1, ...lines.map((l) => l.length));
    const lineWidths = lines.map((l) => Math.max(0, ...l.map((s) => measure(s))));
    return {
      rotation: 0,
      interval,
      stagger,
      lines,
      depth: lh * lineCount * (stagger ? 2 : 1),
      overhangStart: (lineWidths[0] ?? 0) / 2,
      overhangEnd: (lineWidths[n - 1] ?? 0) / 2,
    };
  };
  const rotatedResult = (angle: number, interval: number): TickLabelLayout => {
    const r = (Math.abs(angle) * Math.PI) / 180;
    return {
      rotation: -Math.abs(angle),
      interval,
      stagger: false,
      lines: single,
      depth: maxW * Math.sin(r) + cap * Math.cos(r) + 2,
      overhangStart: (widths[0] ?? 0) * Math.cos(r),
      overhangEnd: cap * Math.sin(r),
    };
  };

  if (opts.orientation === 'vertical') {
    const interval = fixedInterval ?? (mode === 'none' ? 1 : smallestInterval((k) => rotatedFits(positions, k, lh, 90), n));
    return { rotation: 0, interval, stagger: false, lines: single, depth: maxW, overhangStart: lh / 2, overhangEnd: lh / 2 };
  }

  if (typeof opts.rotation === 'number' && opts.rotation !== 0) {
    const interval = fixedInterval ?? (mode === 'none' ? 1 : smallestInterval((k) => rotatedFits(positions, k, lh, opts.rotation as number), n));
    return rotatedResult(opts.rotation, interval);
  }
  const zeroOnly = opts.rotation === 0;
  if (fixedInterval !== undefined) return horizontalResult(fixedInterval, mode === 'stagger');
  if (mode === 'none' || fits(widths, positions, 1, gap, false)) return horizontalResult(1, false);
  if (mode === 'stagger') {
    if (fits(widths, positions, 1, gap, true)) return horizontalResult(1, true);
    return horizontalResult(smallestInterval((k) => fits(widths, positions, k, gap, true), n), true);
  }
  if (mode === 'hide' || zeroOnly) return horizontalResult(smallestInterval((k) => fits(widths, positions, k, gap, false), n), false);
  if ((mode === 'auto' || mode === 'wrap') && opts.allowWrap && n > 1) {
    const step = Math.abs((positions[1] as number) - (positions[0] as number));
    const wrapped = ticks.map((t) => wrapText(t.label, font, Math.max(8, step - gap), 2));
    const wrappedWidths = wrapped.map((l) => Math.max(0, ...l.map((s) => measure(s))));
    // Lossless = every word kept whole (truncation to '' or '…' means the step is too narrow to wrap into).
    const lossless = wrapped.every((l, i) => l.join(' ') === (ticks[i]?.label ?? '').split(/\s+/).filter(Boolean).join(' ') || !!ticks[i]?.label.includes('…'));
    if (lossless && fits(wrappedWidths, positions, 1, gap, false)) return horizontalResult(1, false, wrapped);
    if (mode === 'wrap') return horizontalResult(1, false, wrapped);
  }
  for (const angle of [45, 90]) {
    if (rotatedFits(positions, 1, lh, angle)) return rotatedResult(angle, 1);
  }
  return rotatedResult(90, smallestInterval((k) => rotatedFits(positions, k, lh, 90), n));
}
