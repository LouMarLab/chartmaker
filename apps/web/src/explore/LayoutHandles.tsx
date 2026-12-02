/**
 * Drag and resize handles on the Explore canvas (EL-05, EL-106, FO-75): when the chart title, subtitle, an axis
 * title, the legend or the plot area is selected, a dashed frame around it can be dragged to move it and, except
 * for axis titles, resized from its bottom-right corner. Arrow keys move it by 1 % of the chart (Shift + arrows
 * resize). Releasing writes a manual layout (fractions of the chart area) through the normal undoable edit; the
 * chart then reflows around it.
 *
 * @packageDocumentation
 */
import { useEffect, useRef, useState } from 'react';
import type { KeyboardEvent, PointerEvent, ReactElement } from 'react';
import type { AxisId, ChartSpec, ManualLayoutSpec, Scene } from '@chartmaker/contracts';
import { elementBounds } from '@chartmaker/chart-engine';
import { getIn, type ElementSelection } from '@chartmaker/inspector';

/** Elements with handles. */
export type LayoutTarget = { kind: 'title' | 'subtitle' | 'legend' | 'plotArea' } | { kind: 'axisTitle'; axis: AxisId };

/** The handle target of a selection, if it has handles. */
export function layoutTarget(sel: ElementSelection): LayoutTarget | undefined {
  if (sel.element === 'title' || sel.element === 'subtitle' || sel.element === 'legend' || sel.element === 'plotArea') return { kind: sel.element };
  if (sel.element === 'axisTitle') return { kind: 'axisTitle', axis: sel.axis ?? 'x' };
  return undefined;
}

/** Spec path of a target's manual layout. */
export function layoutPath(t: LayoutTarget): (string | number)[] {
  switch (t.kind) {
    case 'plotArea':
      return ['style', 'plotAreaLayout'];
    case 'axisTitle':
      return ['axes', t.axis, 'title', 'layout'];
    default:
      return [t.kind, 'layout'];
  }
}

type Box = { x: number; y: number; width: number; height: number };

/** Current box of a target in chart px (scene coordinates), or undefined when it is not drawn. */
export function targetBox(scene: Scene, t: LayoutTarget): Box | undefined {
  if (t.kind === 'plotArea') return scene.meta.plotArea;
  const prefix = scene.root.id.replace(/-root$/, '');
  const id = t.kind === 'axisTitle' ? `${prefix}-axis-${t.axis}-title` : `${prefix}-${t.kind}`;
  return elementBounds(scene, id);
}

const r4 = (v: number): number => Math.round(v * 10000) / 10000;

/**
 * Manual layout for a box (chart px): x/y always, w/h when the element was resized (or already had a size, or is the
 * plot area). Axis titles only move. A locked aspect keeps w : h of the current layout.
 */
export function layoutForBox(t: LayoutTarget, box: Box, size: { width: number; height: number }, current: ManualLayoutSpec | undefined, resized: boolean): ManualLayoutSpec {
  const out: ManualLayoutSpec = { ...current, x: r4(box.x / size.width), y: r4(box.y / size.height) };
  if (t.kind !== 'axisTitle' && (resized || t.kind === 'plotArea' || current?.w !== undefined || current?.h !== undefined)) {
    out.w = r4(box.width / size.width);
    out.h = r4(box.height / size.height);
    if (current?.lockAspect && current.w && current.h) out.h = r4(out.w * (current.h / current.w));
  }
  return out;
}

/** Props of {@link LayoutHandles}. */
export interface LayoutHandlesProps {
  scene: Scene;
  spec: ChartSpec;
  selection: ElementSelection;
  /** Writes the new layout (an undoable edit). */
  onCommit(path: (string | number)[], layout: ManualLayoutSpec, description: string): void;
}

const LABELS: Record<LayoutTarget['kind'], string> = { title: 'chart title', subtitle: 'subtitle', legend: 'legend', plotArea: 'plot area', axisTitle: 'axis title' };

/** The draggable frame of the selected element. */
export function LayoutHandles({ scene, spec, selection, onCommit }: LayoutHandlesProps): ReactElement | null {
  const target = layoutTarget(selection);
  const base = target ? targetBox(scene, target) : undefined;
  const [draft, setDraft] = useState<Box | null>(null);
  const drag = useRef<{ mode: 'move' | 'resize'; x: number; y: number; start: Box } | null>(null);
  useEffect(() => setDraft(null), [scene]);
  if (!target || !base || base.width <= 0 || base.height <= 0) return null;
  const box = draft ?? base;
  const path = layoutPath(target);
  const current = getIn(spec, path) as ManualLayoutSpec | undefined;
  const size = { width: scene.width, height: scene.height };
  const name = LABELS[target.kind];
  const commit = (b: Box, resized: boolean): void => onCommit(path, layoutForBox(target, b, size, current, resized), `${resized ? 'Resize' : 'Move'} ${name}`);
  const clamp = (b: Box): Box => ({ ...b, x: Math.max(0, Math.min(size.width - 4, b.x)), y: Math.max(0, Math.min(size.height - 4, b.y)), width: Math.max(8, b.width), height: Math.max(8, b.height) });

  const down = (mode: 'move' | 'resize') => (e: PointerEvent<HTMLDivElement>): void => {
    e.stopPropagation();
    e.preventDefault();
    (e.currentTarget as HTMLElement).setPointerCapture?.(e.pointerId);
    drag.current = { mode, x: e.clientX, y: e.clientY, start: box };
  };
  const move = (e: PointerEvent<HTMLDivElement>): void => {
    const d = drag.current;
    if (!d) return;
    const dx = e.clientX - d.x;
    const dy = e.clientY - d.y;
    setDraft(clamp(d.mode === 'move' ? { ...d.start, x: d.start.x + dx, y: d.start.y + dy } : { ...d.start, width: d.start.width + dx, height: d.start.height + dy }));
  };
  const up = (e: PointerEvent<HTMLDivElement>): void => {
    const d = drag.current;
    drag.current = null;
    if (!d) return;
    e.stopPropagation();
    if (draft && (draft.x !== d.start.x || draft.y !== d.start.y || draft.width !== d.start.width || draft.height !== d.start.height)) commit(draft, d.mode === 'resize');
  };
  const key = (e: KeyboardEvent<HTMLDivElement>): void => {
    const step = { x: size.width / 100, y: size.height / 100 };
    const dirs: Record<string, [number, number]> = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] };
    const dir = dirs[e.key];
    if (!dir) return;
    e.preventDefault();
    e.stopPropagation();
    const resize = e.shiftKey && target.kind !== 'axisTitle';
    const next = clamp(resize ? { ...box, width: box.width + dir[0] * step.x, height: box.height + dir[1] * step.y } : { ...box, x: box.x + dir[0] * step.x, y: box.y + dir[1] * step.y });
    commit(next, resize);
  };
  return (
    <div
      className="layout-handles"
      data-testid="layout-handles"
      role="group"
      tabIndex={0}
      aria-label={`Move ${name}: drag, or arrow keys${target.kind !== 'axisTitle' ? '; resize: drag the corner, or Shift + arrow keys' : ''}`}
      onPointerDown={down('move')}
      onPointerMove={move}
      onPointerUp={up}
      onClick={(e) => e.stopPropagation()}
      onKeyDown={key}
      style={{ position: 'absolute', left: box.x - 2, top: box.y - 2, width: box.width + 4, height: box.height + 4, border: '1px dashed var(--accent, #1f6feb)', cursor: 'move', boxSizing: 'border-box', touchAction: 'none', userSelect: 'none' }}
    >
      {target.kind !== 'axisTitle' ? (
        <div
          data-testid="layout-resize"
          aria-hidden="true"
          onPointerDown={down('resize')}
          onPointerMove={move}
          onPointerUp={up}
          style={{ position: 'absolute', right: -5, bottom: -5, width: 10, height: 10, background: 'var(--accent, #1f6feb)', cursor: 'nwse-resize', borderRadius: 2 }}
        />
      ) : null}
    </div>
  );
}
