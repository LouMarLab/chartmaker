/**
 * The documents the Dashboards and Reports pages edit (shared so a template can be opened into them without loading
 * those pages first), plus where the open document came from.
 */
import { create } from 'zustand';
import type { DashboardBody, ReportLayoutBody } from '@chartmaker/contracts';
import { createUndoableDoc } from '../state/undoableDoc';
import { trackDirty } from '../state/unsavedWork';
import { newDashboard } from '../dashboards/layout';
import { newReport } from '../reports/model';

/** The dashboard being edited. */
export const useDashboard = createUndoableDoc<DashboardBody>(newDashboard);

/** The report layout being edited. */
export const useReport = createUndoableDoc<ReportLayoutBody>(newReport);

// Unsaved-work flags follow the stores, not the mounted pages (m9).
trackDirty({ dashboard: useDashboard, report: useReport });

/** Template a document was opened from (suggested save name and the banner on the page). */
export interface TemplateOrigin {
  templateId: string;
  templateName: string;
  /** Name of the instance (e.g. `Team sheet 640`). */
  name: string;
  /** Remapped fields (old → new), shown in the banner. */
  remap: Record<string, string>;
}

export const useTemplateOrigin = create<{ dashboard: TemplateOrigin | null; report: TemplateOrigin | null; set(kind: 'dashboard' | 'report', o: TemplateOrigin | null): void }>((set) => ({
  dashboard: null,
  report: null,
  set: (kind, o) => set({ [kind]: o }),
}));
