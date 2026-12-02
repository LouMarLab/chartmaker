/**
 * The rows each on-screen chart shows, per chart instance id (BX-55 "Export table"): a table visual's columns in its
 * current in-visual sort, or a chart's plotted data table. Filled by the chart views as they render and read by the
 * export menus. In memory only (like the scene registry), never stored.
 */
import type { TableRows } from '@chartmaker/chart-engine';

/** Rows as shown, per chart instance id. */
export const tableRegistry = new Map<string, TableRows & { title?: string }>();
