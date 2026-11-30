/**
 * Thin DOM glue (browser only): mounts a Scene as inline SVG or a Canvas (auto by mark count), forwards pointer,
 * wheel and keyboard input to an {@link InteractionController}, redraws the interaction overlay and animates
 * scene updates unless `prefers-reduced-motion` is set. All logic lives in the framework-agnostic modules.
 *
 * @packageDocumentation
 */
import type { GroupMark, Scene } from '@chartmaker/contracts';
import { InteractionController } from '../interaction/controller.js';
import type { InteractionEvent, InteractionOptions } from '../interaction/controller.js';
import { interpolateScene } from '../interaction/transition.js';
import type { Canvas2DLike } from '../render/canvas.js';
import { chooseRenderer, renderToCanvas } from '../render/canvas.js';
import { renderSvgString } from '../render/svg.js';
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
}

/** A mounted chart. */
export interface ChartView {
  controller: InteractionController;
  /** Replaces the scene (animated unless reduced motion). */
  update(scene: Scene): void;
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
  let canvas: HTMLCanvasElement | null = null;
  let a11y: HTMLElement | null = null;
  let a11yScene: Scene | null = null;
  let frame = 0;

  const draw = (s: Scene, overlay: GroupMark | null): void => {
    const mode = chooseRenderer(s, opts.renderer ?? s.meta.renderer);
    if (mode === 'canvas') {
      const dpr = opts.pixelRatio ?? win?.devicePixelRatio ?? 1;
      if (!canvas) {
        host.innerHTML = '';
        a11yScene = null;
        canvas = doc.createElement('canvas');
        host.appendChild(canvas);
      }
      canvas.width = Math.round(s.width * dpr);
      canvas.height = Math.round(s.height * dpr);
      canvas.style.width = `${s.width}px`;
      canvas.style.height = `${s.height}px`;
      const ctx = canvas.getContext('2d') as unknown as Canvas2DLike | null;
      if (ctx) renderToCanvas(ctx, s, { pixelRatio: dpr, overlay });
      // Canvas has no per-mark DOM: a visually hidden list carries the accessible names (IA-10).
      if (a11yScene !== s) {
        a11yScene = s;
        a11y?.remove();
        const box = doc.createElement('div');
        box.innerHTML = markListHtml(accessibleMarkList(s));
        a11y = box.firstElementChild as HTMLElement | null;
        if (a11y) host.appendChild(a11y);
      }
    } else {
      canvas = null;
      a11y = null;
      a11yScene = null;
      host.innerHTML = renderSvgString(s, { overlay });
    }
  };
  const redraw = (): void => draw(scene, controller.overlay(opts.overlayColors));

  const unsubs = EVENT_TYPES.map((t) =>
    controller.on(t, (e: InteractionEvent) => {
      opts.onEvent?.(e);
      if (e.type === 'focus' && canvas) {
        if (e.markId) host.setAttribute('aria-activedescendant', `${e.markId}-a11y`);
        else host.removeAttribute('aria-activedescendant');
      }
      if (e.type !== 'select' && e.type !== 'clearSelection' && e.type !== 'zoom' && e.type !== 'legendToggle') redraw();
    }),
  );
  const local = (e: { clientX: number; clientY: number }): [number, number] => {
    const r = host.getBoundingClientRect();
    return [e.clientX - r.left, e.clientY - r.top];
  };
  const listeners: [string, (e: Event) => void][] = [
    ['pointermove', (e) => controller.pointerMove(...local(e as PointerEvent))],
    ['pointerleave', () => controller.pointerLeave()],
    ['pointerdown', (e) => controller.pointerDown(...local(e as PointerEvent), { shift: (e as PointerEvent).shiftKey })],
    ['pointerup', (e) => controller.pointerUp(...local(e as PointerEvent))],
    ['click', (e) => controller.click(...local(e as MouseEvent), { additive: (e as MouseEvent).ctrlKey || (e as MouseEvent).metaKey })],
    [
      'wheel',
      (e) => {
        const w = e as WheelEvent;
        e.preventDefault();
        controller.wheel(...local(w), w.deltaY);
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
  redraw();

  return {
    controller,
    update(next: Scene): void {
      const from = scene;
      scene = next;
      controller.setScene(next);
      const duration = controller.transitionDuration();
      if (!duration || !win?.requestAnimationFrame) {
        redraw();
        return;
      }
      const start = win.performance.now();
      if (frame) win.cancelAnimationFrame(frame);
      const step = (now: number): void => {
        const t = Math.min(1, (now - start) / duration);
        const eased = t < 0.5 ? 2 * t * t : 1 - (-2 * t + 2) ** 2 / 2;
        draw(interpolateScene(from, next, eased), t >= 1 ? controller.overlay(opts.overlayColors) : null);
        if (t < 1) frame = win.requestAnimationFrame(step);
      };
      frame = win.requestAnimationFrame(step);
    },
    destroy(): void {
      if (frame && win) win.cancelAnimationFrame(frame);
      unsubs.forEach((u) => u());
      for (const [type, fn] of listeners) host.removeEventListener(type, fn);
      host.remove();
      host = doc.createElement('div');
    },
  };
}
