/**
 * Choices of the Reconcile page (table, A, B, tolerance, filters, sort, page), kept while navigating in the app.
 * Light on purpose (no `@chartmaker/checks` import), so other pages can open the page on a pair (X-07 "Show me").
 */
import { create } from 'zustand';
import type { ReconcileTable } from '@chartmaker/checks';
import type { TableSort } from '../lib/tableRows';

/** What the differences table shows. */
export interface DiffFilters {
  /** `''` = every change; else `only in A`, `only in B` or `changed`. */
  change: '' | 'only in A' | 'only in B' | 'changed';
  /** `''` = any; else a compared field's label (`Remaining Hrs`): changed rows where it differs. */
  field: string;
  /** `''` = all teams. */
  team: string;
  /** `''` = all projects. */
  project: string;
  /** Free-text search over the shown cells. */
  query: string;
}

/** No filter. */
export const NO_FILTERS: DiffFilters = { change: '', field: '', team: '', project: '', query: '' };

/** The page state. */
export interface ReconcileUi {
  table: ReconcileTable | null;
  a: string | null;
  b: string | null;
  tolerance: number;
  filters: DiffFilters;
  sort: TableSort;
  page: number;
  set(patch: Partial<Omit<ReconcileUi, 'set'>>): void;
}

/** The page's choices, kept while navigating within the app (in memory only, never stored). */
export const useReconcileUi = create<ReconcileUi>((set) => ({
  table: null,
  a: null,
  b: null,
  tolerance: 0.01,
  filters: NO_FILTERS,
  sort: null,
  page: 0,
  set: (patch) => set(patch),
}));
