/**
 * Framework-agnostic interaction controller (IA-01..19). Hosts feed it pointer/wheel/keyboard input in chart
 * coordinates; it hit-tests the Scene and emits typed events (hover + tooltip model, crosshair, zoom/pan
 * viewport, brush range, cross-filter selection, legend toggles, keyboard focus). It never touches the DOM.
 * `overlay()` returns marks (crosshair, brush, focus ring) that both renderers draw on top of the scene.
 *
 * Zoom/pan works on the x axis (and y when enabled) by emitting a viewport the host passes back to
 * `compileChart({ viewport })`, then `setScene(newScene)`.
 *
 * @packageDocumentation
 */
import type {
  CellValue,
  DatumRef,
  DatumSourceRef,
  GroupMark,
  InteractionSpec,
  Scene,
  SceneNode,
  SceneScaleInfo,
} from '@chartmaker/contracts';
import { buildHitIndex } from './hit-test.js';
import type { HitIndex, HitMark } from './hit-test.js';

/** Tooltip view model. */
export interface TooltipModel {
  title: string;
  rows: { seriesKey: string; label: string; value: string; active: boolean }[];
  /** Extra configured fields. */
  fields: { label: string; value: string }[];
  sourceRef?: DatumSourceRef;
  showSource: boolean;
  /** Anchor in chart coordinates. */
  x: number;
  y: number;
}

/** Events emitted by the controller. */
export type InteractionEvent =
  | { type: 'hover'; markId: string | null; datum: DatumRef | null; tooltip: TooltipModel | null }
  | { type: 'crosshair'; visible: boolean; x: number; y: number; labels: { axis: string; label: string }[] }
  | { type: 'zoom'; viewport: { x?: [number, number]; y?: [number, number] } | null }
  | { type: 'brush'; range: { field?: string; start: number | string; end: number | string; pixels: [number, number] } | null }
  | { type: 'select'; datum: DatumRef; filter: Record<string, CellValue>; additive: boolean; selection: Record<string, CellValue>[] }
  | { type: 'clearSelection' }
  | { type: 'legendToggle'; seriesKey: string; hidden: boolean; hiddenSeries: string[] }
  | { type: 'focus'; markId: string | null; datum: DatumRef | null; label: string };

/** Controller options. */
export interface InteractionOptions {
  /** The spec's interaction settings. */
  spec?: InteractionSpec;
  /** `prefers-reduced-motion: reduce` → no transitions. */
  reducedMotion?: boolean;
  /** Drag gesture: pan the zoomed view, brush an x range, or rubber-band zoom. */
  dragMode?: 'pan' | 'brush' | 'zoom';
  /** Initially hidden series (legend state). */
  hiddenSeries?: string[];
  /** Field names of x and series (for cross-filter payloads). */
  fields?: { x?: string; series?: string };
}

/** Controller state (read-only snapshot). */
export interface InteractionState {
  hoverId: string | null;
  focusId: string | null;
  viewport: { x?: [number, number]; y?: [number, number] } | null;
  hiddenSeries: string[];
  selection: Record<string, CellValue>[];
  brush: [number, number] | null;
  crosshair: { x: number; y: number } | null;
}

type Listener = (e: InteractionEvent) => void;

const DATA_ROLES = new Set(['marker', 'series-mark', 'band']);

function invert(info: SceneScaleInfo, px: number): number {
  const [r0, r1] = info.range;
  const t = (px - r0) / (r1 - r0 || 1);
  if (info.type === 'category') {
    const n = info.domain.length;
    const step = info.step ?? Math.abs(r1 - r0) / Math.max(1, n);
    const onTicks = Math.abs(Math.abs(r1 - r0) - step * n) > 1;
    return onTicks ? t * (n - 1) : (Math.abs(px - r0) / step) - 0.5;
  }
  const [d0, d1] = info.domain as number[];
  if (info.type === 'log') return Math.exp(Math.log(d0 as number) + t * (Math.log(d1 as number) - Math.log(d0 as number)));
  return (d0 as number) + t * ((d1 as number) - (d0 as number));
}

/** The interaction controller. */
export class InteractionController {
  private scene: Scene;
  private index: HitIndex;
  private readonly listeners = new Map<InteractionEvent['type'], Set<Listener>>();
  private readonly opts: InteractionOptions;
  private st: InteractionState;
  private drag: { x: number; y: number; mode: 'pan' | 'brush' | 'zoom'; viewport: InteractionState['viewport'] } | null = null;
  /** Full x domain captured when the first zoom starts (the zoomed scene's scale only knows the viewport). */
  private fullX: [number, number] | null = null;

  constructor(scene: Scene, opts: InteractionOptions = {}) {
    this.scene = scene;
    this.opts = opts;
    this.index = buildHitIndex(scene);
    this.st = {
      hoverId: null,
      focusId: null,
      viewport: null,
      hiddenSeries: [...(opts.hiddenSeries ?? [])],
      selection: [],
      brush: null,
      crosshair: null,
    };
  }

  /** Current state snapshot. */
  get state(): InteractionState {
    return { ...this.st, hiddenSeries: [...this.st.hiddenSeries], selection: [...this.st.selection] };
  }

  /** Replaces the scene after a re-render (keeps zoom, legend and selection state). */
  setScene(scene: Scene): void {
    this.scene = scene;
    this.index = buildHitIndex(scene);
    if (this.st.focusId && !this.index.marks.some((m) => m.id === this.st.focusId)) this.st.focusId = null;
  }

  /** Subscribes to an event type. Returns an unsubscribe function. */
  on<T extends InteractionEvent['type']>(type: T, fn: (e: Extract<InteractionEvent, { type: T }>) => void): () => void {
    const set = this.listeners.get(type) ?? new Set<Listener>();
    set.add(fn as Listener);
    this.listeners.set(type, set);
    return () => set.delete(fn as Listener);
  }

  private emit(e: InteractionEvent): void {
    for (const fn of this.listeners.get(e.type) ?? []) fn(e);
  }

  /** Transition duration in ms (0 when reduced motion is requested). */
  transitionDuration(): number {
    return this.opts.reducedMotion ? 0 : 250;
  }

  private get spec(): InteractionSpec {
    return this.opts.spec ?? {};
  }

  private xScale(): SceneScaleInfo | undefined {
    return this.scene.meta.scales.find((s) => s.axis === 'x');
  }

  private yScale(): SceneScaleInfo | undefined {
    return this.scene.meta.scales.find((s) => s.axis === 'y');
  }

  private inPlot(x: number, y: number): boolean {
    const p = this.scene.meta.plotArea;
    return x >= p.x && x <= p.x + p.width && y >= p.y && y <= p.y + p.height;
  }

  private dataMark = (m: HitMark): boolean => DATA_ROLES.has(m.role);

  /** Builds the tooltip for a hovered mark (shared tooltips list every series at that x). */
  tooltipFor(mark: HitMark): TooltipModel {
    const tip = this.spec.tooltip ?? {};
    const d = mark.datum;
    const shared = tip.shared === true;
    const peers = shared ? this.index.marks.filter((m) => this.dataMark(m) && m.datum.index === d.index && m.role === mark.role) : [mark];
    const seen = new Set<string>();
    const rows = peers
      .filter((m) => (seen.has(m.datum.seriesKey) ? false : (seen.add(m.datum.seriesKey), true)))
      .map((m) => ({
        seriesKey: m.datum.seriesKey,
        label: m.datum.display?.series ?? m.datum.seriesKey,
        value: m.datum.display?.value ?? '',
        active: m.id === mark.id,
      }));
    const fields = (tip.fields ?? []).map((f) => ({ label: f, value: d.values[f] === null || d.values[f] === undefined ? '' : String(d.values[f]) }));
    return {
      title: d.display?.x ?? String(d.index),
      rows,
      fields,
      ...(d.sourceRef ? { sourceRef: d.sourceRef } : {}),
      showSource: tip.showSource === true && d.sourceRef !== undefined,
      x: mark.anchor[0],
      y: mark.anchor[1],
    };
  }

  /** Pointer moved to (x, y) in chart coordinates. */
  pointerMove(x: number, y: number): void {
    if (this.drag) {
      this.dragTo(this.drag, x);
      return;
    }
    const mark = this.index.hit(x, y) ?? (this.inPlot(x, y) ? this.index.nearest(x, y, 16, this.dataMark) : undefined);
    const hovered = mark && this.dataMark(mark) ? mark : undefined;
    const id = hovered?.id ?? null;
    if (id !== this.st.hoverId) {
      this.st.hoverId = id;
      const tooltipOn = this.spec.tooltip?.enabled !== false;
      this.emit({ type: 'hover', markId: id, datum: hovered?.datum ?? null, tooltip: hovered && tooltipOn ? this.tooltipFor(hovered) : null });
    }
    const ch = this.spec.crosshair;
    if (ch) {
      if (this.inPlot(x, y)) {
        const snap = this.index.atX(x, this.dataMark)[0];
        const cx = snap ? snap.anchor[0] : x;
        this.st.crosshair = { x: cx, y };
        const labels: { axis: string; label: string }[] = [];
        if (snap?.datum.display) labels.push({ axis: 'x', label: snap.datum.display.x });
        const ys = this.yScale();
        if (ys && (ch === 'y' || ch === 'xy')) labels.push({ axis: 'y', label: String(Math.round(invert(ys, y) * 100) / 100) });
        this.emit({ type: 'crosshair', visible: true, x: cx, y, labels });
      } else if (this.st.crosshair) {
        this.st.crosshair = null;
        this.emit({ type: 'crosshair', visible: false, x, y, labels: [] });
      }
    }
  }

  /** Pointer left the chart. */
  pointerLeave(): void {
    this.drag = null;
    if (this.st.hoverId !== null) {
      this.st.hoverId = null;
      this.emit({ type: 'hover', markId: null, datum: null, tooltip: null });
    }
    if (this.st.crosshair) {
      this.st.crosshair = null;
      this.emit({ type: 'crosshair', visible: false, x: 0, y: 0, labels: [] });
    }
  }

  /** Pointer pressed (starts pan / brush / rubber-band zoom inside the plot). */
  pointerDown(x: number, y: number, mods: { shift?: boolean } = {}): void {
    if (!this.inPlot(x, y)) return;
    const brushOn = this.spec.brush?.enabled === true;
    const mode = mods.shift && brushOn ? 'brush' : (this.opts.dragMode ?? (brushOn ? 'brush' : 'pan'));
    if (mode === 'pan' && (this.spec.zoom?.enabled === false || this.spec.zoom?.drag === false)) return;
    this.drag = { x, y, mode, viewport: this.st.viewport };
    this.st.brush = null;
  }

  private dragTo(d: NonNullable<InteractionController['drag']>, x: number): void {
    if (d.mode === 'pan') {
      const xs = this.xScale();
      if (!xs || !d.viewport?.x) return;
      const delta = invert(xs, d.x) - invert(xs, x);
      this.setViewport({ ...d.viewport, x: [d.viewport.x[0] + delta, d.viewport.x[1] + delta] });
      return;
    }
    const p = this.scene.meta.plotArea;
    const cx = Math.max(p.x, Math.min(p.x + p.width, x));
    this.st.brush = [Math.min(d.x, cx), Math.max(d.x, cx)];
  }

  /** Pointer released: finishes a brush (emits range) or rubber-band zoom. */
  pointerUp(x: number, _y: number): void {
    const d = this.drag;
    this.drag = null;
    if (!d) return;
    if (d.mode === 'pan') return;
    this.dragTo(d, x);
    const b = this.st.brush;
    if (!b || b[1] - b[0] < 3) {
      this.st.brush = null;
      if (d.mode === 'brush') this.emit({ type: 'brush', range: null });
      return;
    }
    const xs = this.xScale();
    if (!xs) return;
    const v0 = invert(xs, b[0]);
    const v1 = invert(xs, b[1]);
    if (d.mode === 'zoom') {
      this.st.brush = null;
      this.setViewport({ ...this.st.viewport, x: [Math.min(v0, v1), Math.max(v0, v1)] });
      return;
    }
    const value = (v: number): number | string => {
      if (xs.type !== 'category') return v;
      const i = Math.max(0, Math.min(xs.domain.length - 1, Math.round(v)));
      return xs.domain[i] as string;
    };
    const lo = Math.min(v0, v1);
    const hi = Math.max(v0, v1);
    this.emit({
      type: 'brush',
      range: {
        ...(xs.field ? { field: xs.field } : {}),
        start: value(xs.type === 'category' ? Math.ceil(lo - 1e-9) : lo),
        end: value(xs.type === 'category' ? Math.floor(hi + 1e-9) : hi),
        pixels: b,
      },
    });
  }

  /** Click: legend toggle or cross-filter selection (Ctrl/Cmd adds to the selection). */
  click(x: number, y: number, mods: { additive?: boolean } = {}): void {
    const mark = this.index.hit(x, y);
    if (mark && mark.role === 'legend-item') {
      if (this.spec.legendToggle !== false) this.toggleSeries(mark.datum.seriesKey);
      return;
    }
    const target = mark && this.dataMark(mark) ? mark : this.inPlot(x, y) ? this.index.nearest(x, y, 12, this.dataMark) : undefined;
    if (!target) {
      if (this.st.selection.length) this.clearSelection();
      return;
    }
    this.select(target, mods.additive === true);
  }

  private select(mark: HitMark, additive: boolean): void {
    if (this.spec.crossFilter?.enabled === false) return;
    const d = mark.datum;
    const fields = this.spec.crossFilter?.fields ?? [this.opts.fields?.x, this.opts.fields?.series].filter((f): f is string => !!f);
    const filter: Record<string, CellValue> = {};
    for (const f of fields.length ? fields : Object.keys(d.values).slice(0, 1)) {
      if (f in d.values) filter[f] = d.values[f] ?? null;
    }
    const key = JSON.stringify(filter);
    const exists = this.st.selection.some((s) => JSON.stringify(s) === key);
    if (additive) this.st.selection = exists ? this.st.selection.filter((s) => JSON.stringify(s) !== key) : [...this.st.selection, filter];
    else this.st.selection = exists && this.st.selection.length === 1 ? [] : [filter];
    if (this.st.selection.length === 0) this.emit({ type: 'clearSelection' });
    else this.emit({ type: 'select', datum: d, filter, additive, selection: [...this.st.selection] });
  }

  /** Clears the cross-filter selection. */
  clearSelection(): void {
    this.st.selection = [];
    this.emit({ type: 'clearSelection' });
  }

  /** Toggles a series' visibility (legend click). */
  toggleSeries(seriesKey: string): void {
    const hidden = this.st.hiddenSeries.includes(seriesKey);
    this.st.hiddenSeries = hidden ? this.st.hiddenSeries.filter((k) => k !== seriesKey) : [...this.st.hiddenSeries, seriesKey];
    this.emit({ type: 'legendToggle', seriesKey, hidden: !hidden, hiddenSeries: [...this.st.hiddenSeries] });
  }

  private setViewport(v: InteractionState['viewport']): void {
    const next = v && (v.x || v.y) ? v : null;
    if (!next) this.fullX = null;
    if (JSON.stringify(next) === JSON.stringify(this.st.viewport)) return;
    this.st.viewport = next;
    this.emit({ type: 'zoom', viewport: next });
  }

  /** True when zooming is allowed by the spec. */
  get zoomEnabled(): boolean {
    return this.spec.zoom?.enabled !== false && this.xScale() !== undefined;
  }

  /** Zooms around pixel `px` by `factor` (< 1 zooms in). Returns true when the view changed. */
  private zoomAround(px: number, factor: number): boolean {
    if (!this.zoomEnabled) return false;
    const xs = this.xScale();
    if (!xs) return false;
    const full = this.fullDomain(xs);
    const cur = this.st.viewport?.x ?? full;
    const p = invert(xs, px);
    let lo = p - (p - cur[0]) * factor;
    let hi = p + (cur[1] - p) * factor;
    if (hi - lo >= full[1] - full[0]) {
      const had = this.st.viewport !== null;
      this.resetZoom();
      return had;
    }
    if (lo < full[0]) [lo, hi] = [full[0], full[0] + (hi - lo)];
    if (hi > full[1]) [lo, hi] = [full[1] - (hi - lo), full[1]];
    this.setViewport({ ...this.st.viewport, x: [lo, hi] });
    return true;
  }

  private fullDomain(xs: SceneScaleInfo): [number, number] {
    if (this.fullX) return this.fullX;
    let full: [number, number];
    if (xs.type === 'category') full = [0, Math.max(0, xs.domain.length - 1)];
    else {
      const d = xs.domain as number[];
      full = [d[0] as number, d[d.length - 1] as number];
    }
    this.fullX = full;
    return full;
  }

  /**
   * Mouse wheel at (x, y): zoom in (deltaY < 0) or out around the pointer. Returns true when the view changed (the
   * host then prevents the page from scrolling; otherwise the wheel scrolls the page as usual).
   */
  wheel(x: number, y: number, deltaY: number): boolean {
    if (this.spec.zoom?.wheel === false || !this.inPlot(x, y)) return false;
    return this.zoomAround(x, Math.pow(1.2, deltaY / 100));
  }

  /** Toolbar zoom in / out around the plot centre. */
  zoomIn(): boolean {
    const p = this.scene.meta.plotArea;
    return this.zoomAround(p.x + p.width / 2, 1 / 1.5);
  }

  /** Toolbar zoom out around the plot centre. */
  zoomOut(): boolean {
    const p = this.scene.meta.plotArea;
    return this.zoomAround(p.x + p.width / 2, 1.5);
  }

  /** Zooms the x axis to the pixel range [a, b] of the current scene (brush → zoom). */
  zoomToPixels(a: number, b: number): boolean {
    if (!this.zoomEnabled || Math.abs(b - a) < 3) return false;
    const xs = this.xScale();
    if (!xs) return false;
    this.fullDomain(xs);
    const v0 = invert(xs, Math.min(a, b));
    const v1 = invert(xs, Math.max(a, b));
    const lo = xs.type === 'category' ? Math.round(v0) : v0;
    const hi = xs.type === 'category' ? Math.max(lo + 1, Math.round(v1)) : v1;
    this.st.brush = null;
    this.setViewport({ ...this.st.viewport, x: [lo, hi] });
    return true;
  }

  /** Resets zoom/pan. */
  resetZoom(): void {
    this.setViewport(null);
  }

  /** Clears the brush rectangle. */
  clearBrush(): void {
    this.st.brush = null;
  }

  /** Keyboard-navigable marks in order (series order, then index). */
  focusOrder(): HitMark[] {
    const marks = this.index.marks.filter((m) => m.aria?.focusable && this.dataMark(m));
    const seriesOrder: string[] = [];
    for (const m of marks) if (!seriesOrder.includes(m.datum.seriesKey)) seriesOrder.push(m.datum.seriesKey);
    return marks.sort((a, b) => seriesOrder.indexOf(a.datum.seriesKey) - seriesOrder.indexOf(b.datum.seriesKey) || a.datum.index - b.datum.index);
  }

  /**
   * Keyboard input. Arrows move between points (left/right) and series (up/down), Home/End jump, Enter/Space
   * cross-filter, Escape clears, +/− zoom, 0 resets. Returns true when the key was handled.
   */
  keyDown(key: string, mods: { additive?: boolean } = {}): boolean {
    if (this.spec.keyboard === false) return false;
    const order = this.focusOrder();
    if (!order.length) return false;
    const cur = order.findIndex((m) => m.id === this.st.focusId);
    const current = order[cur];
    let next: HitMark | undefined;
    switch (key) {
      case 'ArrowRight':
      case 'ArrowLeft': {
        if (!current) next = order[0];
        else {
          const same = order.filter((m) => m.datum.seriesKey === current.datum.seriesKey);
          const i = same.indexOf(current) + (key === 'ArrowRight' ? 1 : -1);
          next = same[Math.max(0, Math.min(same.length - 1, i))];
        }
        break;
      }
      case 'ArrowUp':
      case 'ArrowDown': {
        if (!current) next = order[0];
        else {
          const series = [...new Set(order.map((m) => m.datum.seriesKey))];
          const si = series.indexOf(current.datum.seriesKey) + (key === 'ArrowDown' ? 1 : -1);
          const target = series[Math.max(0, Math.min(series.length - 1, si))];
          const cands = order.filter((m) => m.datum.seriesKey === target);
          next = cands.find((m) => m.datum.index === current.datum.index) ?? cands[0];
        }
        break;
      }
      case 'Home':
        next = current ? order.find((m) => m.datum.seriesKey === current.datum.seriesKey) : order[0];
        break;
      case 'End':
        next = current ? [...order].reverse().find((m) => m.datum.seriesKey === current.datum.seriesKey) : order[order.length - 1];
        break;
      case 'Enter':
      case ' ':
        if (current) this.select(current, mods.additive === true);
        return current !== undefined;
      case 'Escape':
        this.st.focusId = null;
        this.clearSelection();
        this.emit({ type: 'focus', markId: null, datum: null, label: '' });
        return true;
      case '+':
      case '=':
        this.zoomIn();
        return true;
      case '-':
        this.zoomOut();
        return true;
      case '0':
        this.resetZoom();
        return true;
      default:
        return false;
    }
    if (next) {
      this.st.focusId = next.id;
      this.emit({ type: 'focus', markId: next.id, datum: next.datum, label: next.aria?.label ?? '' });
      const tooltipOn = this.spec.tooltip?.enabled !== false;
      this.st.hoverId = next.id;
      this.emit({ type: 'hover', markId: next.id, datum: next.datum, tooltip: tooltipOn ? this.tooltipFor(next) : null });
    }
    return true;
  }

  /** Overlay marks for the current state (crosshair, brush, hover ring, focus ring), or null. */
  overlay(colors: { focus: string; brush: string; crosshair?: string } = { focus: '#257de0', brush: 'rgba(37,125,224,0.15)' }): GroupMark | null {
    const children: SceneNode[] = [];
    const p = this.scene.meta.plotArea;
    const id = (s: string): string => `${this.scene.root.id}-overlay-${s}`;
    if (this.st.brush) {
      children.push({ kind: 'rect', id: id('brush'), role: 'brush', x: this.st.brush[0], y: p.y, width: this.st.brush[1] - this.st.brush[0], height: p.height, fill: colors.brush, stroke: { paint: colors.focus, width: 1 } });
    }
    if (this.st.crosshair) {
      const stroke = { paint: colors.crosshair ?? colors.focus, width: 1, dash: [3, 3] };
      children.push({ kind: 'line', id: id('crosshair-x'), role: 'crosshair', x1: this.st.crosshair.x, y1: p.y, x2: this.st.crosshair.x, y2: p.y + p.height, stroke });
      const ch = this.spec.crosshair;
      if (ch === 'y' || ch === 'xy') children.push({ kind: 'line', id: id('crosshair-y'), role: 'crosshair', x1: p.x, y1: this.st.crosshair.y, x2: p.x + p.width, y2: this.st.crosshair.y, stroke });
    }
    for (const [key, mid] of [['hover', this.st.hoverId], ['focus', this.st.focusId]] as const) {
      const m = mid ? this.index.marks.find((mk) => mk.id === mid) : undefined;
      if (!m) continue;
      const b = m.bounds;
      if (m.role === 'marker') {
        const invisible = b.width < 1 && b.height < 1;
        const r = Math.max(b.width, b.height) / 2 + (key === 'focus' ? 4 : invisible ? 4 : 2);
        children.push({
          kind: 'circle',
          id: id(key),
          role: 'focus-ring',
          cx: m.anchor[0],
          cy: m.anchor[1],
          r,
          ...(key === 'hover' && invisible ? { fill: colors.focus } : {}),
          stroke: { paint: colors.focus, width: 2 },
        });
      } else if (key === 'focus') {
        children.push({ kind: 'rect', id: id(key), role: 'focus-ring', x: b.x - 2, y: b.y - 2, width: b.width + 4, height: b.height + 4, rx: 3, stroke: { paint: colors.focus, width: 2 } });
      }
    }
    return children.length ? { kind: 'group', id: id('root'), role: 'overlay', children, aria: { hidden: true } } : null;
  }
}
