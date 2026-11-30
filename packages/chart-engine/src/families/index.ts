/**
 * Stream-3 chart families. `familyPlugins` lists every family plugin in gallery order; `createCoreRegistry`
 * registers them after the core types.
 *
 * @packageDocumentation
 */
import type { ChartTypePlugin } from '../plugins/types.js';
import { barOfPiePlugin, doughnutPlugin, pieOfPiePlugin, piePlugin } from './pie.js';
import { bubblePlugin, radarPlugin } from './bubble-radar.js';
import { calendarHeatmapPlugin, contourPlugin, heatmapPlugin, severityHeatmapPlugin } from './heatmap.js';

export * from './shared.js';
export * from './pie.js';
export * from './bubble-radar.js';
export * from './heatmap.js';

/** Every family plugin, in gallery order. */
export const familyPlugins: readonly ChartTypePlugin[] = [
  piePlugin,
  doughnutPlugin,
  pieOfPiePlugin,
  barOfPiePlugin,
  bubblePlugin,
  radarPlugin,
  heatmapPlugin,
  severityHeatmapPlugin,
  contourPlugin,
  calendarHeatmapPlugin,
];
