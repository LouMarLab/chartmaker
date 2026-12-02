/**
 * The core plugin registry (column, bar, line, area, scatter, shaded gap). Stream-3 chart families register
 * into the same registry (or a copy made with {@link createCoreRegistry}).
 *
 * @packageDocumentation
 */
import { barPlugin, columnPlugin } from './plugins/column.js';
import { areaPlugin, linePlugin, scatterPlugin } from './plugins/line-area-scatter.js';
import { shadedGapPlugin } from './plugins/shaded-gap.js';
import { PluginRegistry } from './plugins/types.js';
import { familyPlugins } from './families/index.js';
import { threeDPlugins } from './families/three-d.js';

/** Creates a new registry with all core chart types and every stream-3 family registered. */
export function createCoreRegistry(): PluginRegistry {
  const registry = new PluginRegistry()
    .register(columnPlugin)
    .register(barPlugin)
    .register(linePlugin)
    .register(areaPlugin)
    .register(scatterPlugin)
    .register(shadedGapPlugin);
  for (const p of familyPlugins) registry.register(p);
  for (const p of threeDPlugins) registry.register(p);
  return registry;
}

/** The shared default registry used by `compileChart` when no registry is passed. */
export const coreRegistry: PluginRegistry = createCoreRegistry();
