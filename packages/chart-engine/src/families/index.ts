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
import { stockPlugin } from './stock.js';
import { boxWhiskerPlugin, histogramPlugin, paretoPlugin } from './distribution.js';
import { funnelPlugin, waterfallPlugin } from './waterfall-funnel.js';
import { sunburstPlugin, treemapPlugin } from './hierarchy.js';
import { sankeyPlugin } from './sankey.js';
import { marimekkoPlugin } from './marimekko.js';
import { bulletPlugin, capacityDemandPlugin, dumbbellPlugin, lollipopPlugin, sCurvePlugin, slopePlugin, variancePlugin } from './planning.js';
import { controlChartPlugin } from './control.js';
import { ganttPlugin } from './gantt.js';
import { kpiPlugin, sparklinePlugin } from './compact.js';
import { pivotPlugin, tablePlugin } from './table.js';
import { gapColumnsPlugin } from './gap-columns.js';

export * from './shared.js';
export * from './pie.js';
export * from './bubble-radar.js';
export * from './heatmap.js';
export * from './stock.js';
export * from './distribution.js';
export * from './waterfall-funnel.js';
export * from './hierarchy.js';
export * from './sankey.js';
export * from './marimekko.js';
export * from './planning.js';
export * from './control.js';
export * from './gantt.js';
export * from './compact.js';
export * from './table.js';
export * from './facet.js';
export * from './gap-columns.js';
export * from './presets.js';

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
  stockPlugin,
  histogramPlugin,
  paretoPlugin,
  boxWhiskerPlugin,
  waterfallPlugin,
  funnelPlugin,
  treemapPlugin,
  sunburstPlugin,
  sankeyPlugin,
  marimekkoPlugin,
  sCurvePlugin,
  variancePlugin,
  dumbbellPlugin,
  lollipopPlugin,
  bulletPlugin,
  capacityDemandPlugin,
  slopePlugin,
  controlChartPlugin,
  ganttPlugin,
  sparklinePlugin,
  kpiPlugin,
  tablePlugin,
  pivotPlugin,
  gapColumnsPlugin,
];
