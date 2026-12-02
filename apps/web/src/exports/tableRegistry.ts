/**
 * The rows each on-screen chart shows, per chart instance id (BX-55 "Export table"): a table visual's columns in its
 * current in-visual sort, or a chart's plotted data table. The chart views register a function that builds the rows
 * on demand (nothing is computed while charts redraw); the export menus call it. In memory only, never stored.
 */
import type { TableRows } from '@chartmaker/chart-engine';

/** Rows as shown, per chart instance id (built when an export asks). */
export const shownTables = new Map<string, () => TableRows>();
