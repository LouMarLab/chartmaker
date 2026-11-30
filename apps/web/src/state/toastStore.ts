/** Toast notifications (announced through an ARIA live region by the Toaster). */
import { create } from 'zustand';

export type ToastKind = 'info' | 'success' | 'warning' | 'error';

export interface Toast {
  id: number;
  kind: ToastKind;
  title: string;
  body?: string;
  /** Optional action button. */
  action?: { label: string; run: () => void };
  /** Auto-dismiss after ms (0 = stays until closed). */
  timeoutMs: number;
}

interface ToastState {
  toasts: Toast[];
  push(t: Omit<Toast, 'id' | 'timeoutMs'> & { timeoutMs?: number }): number;
  dismiss(id: number): void;
}

let nextId = 1;

export const useToasts = create<ToastState>((set, get) => ({
  toasts: [],
  push(t) {
    const id = nextId++;
    const toast: Toast = { timeoutMs: t.kind === 'error' ? 0 : 6000, ...t, id };
    set({ toasts: [...get().toasts.slice(-4), toast] });
    return id;
  },
  dismiss(id) {
    set({ toasts: get().toasts.filter((t) => t.id !== id) });
  },
}));

/** Shorthand. */
export function toast(kind: ToastKind, title: string, body?: string): number {
  return useToasts.getState().push(body === undefined ? { kind, title } : { kind, title, body });
}
