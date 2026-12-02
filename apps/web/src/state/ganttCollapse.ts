/**
 * Collapsed WBS groups of each Gantt chart on screen (BX-32), keyed by the chart's instance id, so every chart keeps
 * its own state while the app is open. A chart without an entry uses the `options.gantt.collapsedGroups` saved in its
 * spec. Held in memory only: group names come from the uploaded data and are never written to browser storage.
 */
import { create } from 'zustand';

interface GanttCollapseState {
  /** Instance id → collapsed groups. */
  byChart: Record<string, string[]>;
  /** Sets the collapsed groups of a chart. */
  set(instanceId: string, groups: string[]): void;
}

export const useGanttCollapse = create<GanttCollapseState>((set) => ({
  byChart: {},
  set: (instanceId, groups) => set((s) => ({ byChart: { ...s.byChart, [instanceId]: [...groups].sort() } })),
}));
