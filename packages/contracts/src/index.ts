/**
 * `@chartmaker/contracts` – shared types, constants and JSON Schemas. No runtime logic except
 * definition validation (`validateDefinition`, `looksLikeRowData`).
 *
 * The `chart/` (chart spec, scene graph, theme, DataTable) and `rebalance/` (scenario inputs/results)
 * folders are owned by other streams; add their `export *` lines here when they merge.
 *
 * @packageDocumentation
 */
export * from './common';
export * from './data';
export * from './query';
export * from './checks';
export * from './definitions';
export * from './validation';
export * from './rebalance/index';
export * from './engine';
