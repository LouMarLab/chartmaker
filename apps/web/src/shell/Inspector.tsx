/**
 * Right-hand inspector panel. Pages render `<InspectorContent title="…">…</InspectorContent>`, which is portalled
 * into the panel. The full element inspector (fills, strokes, markers, fonts, per-series/per-point overrides) is built
 * by another stream and mounts into `#element-inspector-mount` on the Explore page (see ExplorePage).
 */
import { useEffect, type ReactElement, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { create } from 'zustand';

interface InspectorSlot {
  el: HTMLElement | null;
  title: string | null;
  setEl(el: HTMLElement | null): void;
  setTitle(t: string | null): void;
}

export const useInspectorSlot = create<InspectorSlot>((set) => ({
  el: null,
  title: null,
  setEl: (el) => set({ el }),
  setTitle: (title) => set({ title }),
}));

/** Content for the inspector panel (rendered by the page that owns it). */
export function InspectorContent({ title, children }: { title: string; children: ReactNode }): ReactElement | null {
  const el = useInspectorSlot((s) => s.el);
  const setTitle = useInspectorSlot((s) => s.setTitle);
  useEffect(() => {
    setTitle(title);
    return () => setTitle(null);
  }, [title, setTitle]);
  return el ? createPortal(children, el) : null;
}
