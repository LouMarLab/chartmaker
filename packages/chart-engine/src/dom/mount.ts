/**
 * Thin DOM glue (browser only): mounts a Scene as inline SVG or a Canvas (auto by mark count), forwards pointer,
 * wheel and keyboard input to an {@link InteractionController}, redraws the interaction overlay and animates
 * scene updates unless `prefers-reduced-motion` is set. All logic lives in the framework-agnostic modules.
 *
 * Two layers: the base scene is rendered once per scene change; crosshair, brush and hover/focus rings go to a
 * separate overlay layer (a small SVG stacked on the SVG or Canvas base) that is redrawn at most once per
 * animation frame, so pointer moves never re-serialise the whole scene (M2).
 *
 * The mouse wheel zooms only when zoom is enabled, the pointer is inside the plot and the chart has keyboard focus
 * or Ctrl/⌘ is held; otherwise the page scrolls as usual.
 *
 * @packageDocumentation
 */
import type { GroupMark, Scene } from '@chartmaker/contracts';
import { InteractionController } from '../interaction/controller.js';
import type { InteractionEvent, InteractionOptions } from '../interaction/controller.js';
import { interpolateScene } from '../interaction/transition.js';
import { chooseRenderer, renderToCanvas, sceneImageHrefs } from '../render/canvas.js';
import { canvasPatternFactory, decodeDataUrl } from '../render/canvas-patterns.js';
import type { PatternContext, TileSurfaceFactory } from '../render/canvas-patterns.js';
import { renderOverlaySvgString, renderSvgString } from '../render/svg.js';
import { accessibleMarkList, markListHtml } from '../a11y/mark-list.js';

/** Mount options. */
export interface MountOptions {
  renderer?: 'auto' | 'svg' | 'canvas';
  pixelRatio?: number;
  /** Defaults to the `prefers-reduced-motion` media query. */
  reducedMotion?: boolean;
  interaction?: Omit<InteractionOptions, 'reducedMotion'>;
  /** Receives every interaction event. */
  onEvent?: (e: InteractionEvent) => void;
  /** Overlay colours (theme focus/brush tokens). */
  overlayColors?: { focus: string; brush: string };
  /**
   * When the wheel zooms: `focus-or-modifier` (default) = only while the chart has focus or Ctrl/⌘ is held;
   * `always` = whenever the pointer is in the plot; `never` = the wheel never zooms.
   */
  wheelZoom?: 'focus-or-modifier' | 'always' | 'never';
}

/** A mounted chart. */
export interface ChartView {
  controller: InteractionController;
  /** Replaces the scene (animated unless reduced motion). */
  update(scene: Scene): void;
  /** The element that receives focus and input (chart coordinates are relative to its top-left corner). */
  readonly element: HTMLElement;
  /** Removes listeners and DOM nodes. */
  destroy(): void;
}

const EVENT_TYPES: InteractionEvent['type'][] = ['hover', 'crosshair', 'zoom', 'brush', 'select', 'clearSelection', 'legendToggle', 'focus'];

/** Mounts `scene` into `container`. */
export function mountChart(container: HTMLElement, initial: Scene, opts: MountOptions = {}): ChartView {
  const doc = container.ownerDocument;
  const win = doc.defaultView;
  const reduced = opts.reducedMotion ?? win?.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;
  const controller = new InteractionController(initial, { ...opts.interaction, reducedMotion: reduced });
  let scene = initial;
  let host: HTMLElement = doc.createElement('div');
  host.style.position = 'relative';
  host.tabIndex = 0;
  host.setAttribute('role', 'group');
  host.setAttribute('aria-label', initial.meta.description.title || 'Chart');
  container.appendChild(host);
  // Base layer (the scene) and overlay layer (interaction marks), stacked.
  const base = doc.createElement('div');
  host.appendChild(base);
  const overlayBox = doc.createElement('div');
  overlayBox.style.position = 'absolute';
  overlayBox.style.left = '0';
  overlayBox.style.top = '0';
  overlayBox.style.pointerEvents = 'none';
  overlayBox.setAttribute('aria-hidden', 'true');
  host.appendChild(overlayBox);
  let canvas: HTMLCanvasElement | null = null;
  let a11y: HTMLElement | null = null;
  let a11yScene: Scene | null = null;
  let mode: 'svg' | 'canvas' = 'svg';
  let frame = 0;
  let overlayFrame = 0;
  let baseDrawn: Scene | null = null;

  const dpr = (): number => opts.pixelRatio ?? win?.devicePixelRatio ?? 1;
  const decodedImages = new Map<string, unknown>();

  const drawBase = (s: Scene): void => {
    mode = chooseRenderer(s, opts.renderer ?? s.meta.renderer);
    baseDrawn = s;
    if (mode === 'canvas') {
      const ratio = dpr();
      if (!canvas) {
        base.innerHTML = '';
        a11yScene = null;
        canvas = doc.createElement('canvas');
        base.appendChild(canvas);
      }
      canvas.width = Math.round(s.width * ratio);
      canvas.height = Math.round(s.height * ratio);
      canvas.style.width = `${s.width}px`;
      canvas.style.height = `${s.height}px`;
      const ctx = canvas.getContext('2d') as unknown as PatternContext | null;
      if (ctx) {
        // Patterns (incl. textures and picture fills) are drawn from tiles; pictures once decoded (then redrawn).
        const images = (href: string): unknown => decodedImages.get(href);
        const tile: TileSurfaceFactory = (w, h) => {
          const c = doc.createElement('canvas');
          c.width = w;
          c.height = h;
          const tctx = c.getContext('2d') as unknown as PatternContext | null;
          return tctx ? { ctx: tctx, canvas: c } : null;
        };
        renderToCanvas(ctx, s, { pixelRatio: ratio, createPattern: canvasPatternFactory(ctx, tile, ratio, images), images });
        const pending = sceneImageHrefs(s).filter((h) => !decodedImages.has(h));
        if (pending.length) {
          for (const h of pending) decodedImages.set(h, undefined);
          void Promise.all(pending.map(async (h) => decodedImages.set(h, await decodeDataUrl(h)))).then(() => {
            if (baseDrawn === s && mode === 'canvas') {
              baseDrawn = null;
              drawBase(s);
            }
          });
        }
      }
      // Canvas has no per-mark DOM: a visually hidden list carries the accessible names (IA-10).
      if (a11yScene !== s) {
        a11yScene = s;
        a11y?.remove();
        const box = doc.createElement('div');
        box.innerHTML = markListHtml(accessibleMarkList(s));
        a11y = box.firstElementChild as HTMLElement | null;
        if (a11y) base.appendChild(a11y);
      }
    } else {
      canvas = null;
      a11y = null;
      a11yScene = null;
      base.innerHTML = renderSvgString(s);
    }
  };

  // The overlay is a handful of marks: a small SVG stacked on top serves both the SVG and the Canvas base layer.
  let overlayHtml = '';
  const drawOverlay = (s: Scene, overlay: GroupMark | null): void => {
    const html = overlay ? renderOverlaySvgString(s, overlay) : '';
    if (html === overlayHtml) return;
    overlayHtml = html;
    overlayBox.innerHTML = html;
  };

  const draw = (s: Scene, overlay: GroupMark | null): void => {
    if (baseDrawn !== s) drawBase(s);
    drawOverlay(s, overlay);
  };
  const redrawOverlay = (): void => {
    overlayFrame = 0;
    drawOverlay(scene, controller.overlay(opts.overlayColors));
  };
  /** Coalesces overlay redraws to one per animation frame. */
  const scheduleOverlay = (): void => {
    if (!win?.requestAnimationFrame) {
      redrawOverlay();
      return;
    }
    if (overlayFrame) return;
    overlayFrame = win.requestAnimationFrame(redrawOverlay);
  };

  const unsubs = EVENT_TYPES.map((t) =>
    controller.on(t, (e: InteractionEvent) => {
      opts.onEvent?.(e);
      if (e.type === 'focus' && canvas) {
        if (e.markId) host.setAttribute('aria-activedescendant', `${e.markId}-a11y`);
        else host.removeAttribute('aria-activedescendant');
      }
      if (e.type !== 'select' && e.type !== 'clearSelection' && e.type !== 'zoom' && e.type !== 'legendToggle') scheduleOverlay();
    }),
  );
  const local = (e: { clientX: number; clientY: number }): [number, number] => {
    const r = host.getBoundingClientRect();
    return [e.clientX - r.left, e.clientY - r.top];
  };
  const hasFocus = (): boolean => {
    const active = doc.activeElement ?? null;
    return active !== null && (active === host || (typeof host.contains === 'function' && host.contains(active)));
  };
  const listeners: [string, (e: Event) => void][] = [
    [
      'pointermove',
      (e) => {
        const [x, y] = local(e as PointerEvent);
        controller.pointerMove(x, y);
        // A drag (brush / pan) changes the overlay without emitting events.
        if ((e as PointerEvent).buttons) scheduleOverlay();
      },
    ],
    ['pointerleave', () => controller.pointerLeave()],
    ['pointerdown', (e) => controller.pointerDown(...local(e as PointerEvent), { shift: (e as PointerEvent).shiftKey })],
    [
      'pointerup',
      (e) => {
        controller.pointerUp(...local(e as PointerEvent));
        scheduleOverlay();
      },
    ],
    ['click', (e) => controller.click(...local(e as MouseEvent), { additive: (e as MouseEvent).ctrlKey || (e as MouseEvent).metaKey })],
    [
      'wheel',
      (e) => {
        const w = e as WheelEvent;
        const policy = opts.wheelZoom ?? 'focus-or-modifier';
        if (policy === 'never') return;
        if (policy === 'focus-or-modifier' && !(w.ctrlKey || w.metaKey || hasFocus())) return;
        // Only swallow the wheel when it actually zoomed; otherwise the page scrolls.
        if (controller.wheel(...local(w), w.deltaY)) e.preventDefault();
      },
    ],
    [
      'keydown',
      (e) => {
        const k = e as KeyboardEvent;
        if (controller.keyDown(k.key, { additive: k.ctrlKey || k.metaKey })) e.preventDefault();
      },
    ],
  ];
  for (const [type, fn] of listeners) host.addEventListener(type, fn);
  draw(scene, controller.overlay(opts.overlayColors));

  return {
    controller,
    get element(): HTMLElement {
      return host;
    },
    update(next: Scene): void {
      const from = scene;
      scene = next;
      controller.setScene(next);
      const duration = controller.transitionDuration();
      if (!duration || !win?.requestAnimationFrame) {
        draw(next, controller.overlay(opts.overlayColors));
        return;
      }
      const start = win.performance.now();
      if (frame) win.cancelAnimationFrame(frame);
      const step = (now: number): void => {
        const t = Math.min(1, (now - start) / duration);
        const eased = t < 0.5 ? 2 * t * t : 1 - (-2 * t + 2) ** 2 / 2;
        if (t >= 1) draw(next, controller.overlay(opts.overlayColors));
        else draw(interpolateScene(from, next, eased), null);
        if (t < 1) frame = win.requestAnimationFrame(step);
      };
      frame = win.requestAnimationFrame(step);
    },
    destroy(): void {
      if (frame && win) win.cancelAnimationFrame(frame);
      if (overlayFrame && win) win.cancelAnimationFrame(overlayFrame);
      unsubs.forEach((u) => u());
      for (const [type, fn] of listeners) host.removeEventListener(type, fn);
      host.remove();
      host = doc.createElement('div');
    },
  };
}
