/**
 * Where a template chart's rows come from. Built-in template charts are plain chart-engine `ChartSpec`s bound to
 * semantic field names; `spec.options.dataSource` (an app-level plugin key the engine ignores) says which table
 * feeds them:
 *
 * - `{ table: 'fact_weekly' }` – a canonical table of the active dataset, queried in the worker (filters → group by
 *   the spec's dimensions → aggregate its measures), then shaped by the spec's own transforms;
 * - `{ model: 'review.workstreams' }` – a model output table built in the app from the checks library's live Review,
 *   the rebalancing model result or the check run (see `modelTables.ts`).
 *
 * Specs without a data source are Explore-builder specs (`spec.app = { builderType, table }`) and keep the builder path.
 */
import type { CanonicalTableName, ChartSpec, DatasetKind } from '@chartmaker/contracts';

/** Model output tables available to templates. */
export const MODEL_TABLE_IDS = [
  'review.headline',
  'review.sheets',
  'review.hulls',
  'review.workstreams',
  'review.weekly',
  'review.register',
  'review.ratings',
  'rebalance.summary',
  'rebalance.quarters',
  'rebalance.projects',
  'rebalance.projectQuarters',
  'rebalance.scenarios',
  'rebalance.bottlenecks',
  'rebalance.bottleneckChart',
  'rebalance.tradeDetail',
  'rebalance.capacityWeekly',
  'rebalance.families',
  'rebalance.teamsToWatch',
  'rebalance.dataChecks',
  'quality.checks',
  'quality.severity',
  'quality.ratings',
  'quality.datasets',
  'quality.findings',
] as const;

/** A model output table id. */
export type ModelTableId = (typeof MODEL_TABLE_IDS)[number];

/** A chart's data source. */
export type DataSourceSpec = { table: CanonicalTableName } | { model: ModelTableId };

/** The model family of a model table (`review`, `rebalance`, `quality`). */
export type ModelFamily = 'review' | 'rebalance' | 'quality';

/** Reads `spec.options.dataSource` (null for builder specs). */
export function dataSourceOf(spec: ChartSpec | undefined | null): DataSourceSpec | null {
  const ds = spec?.options?.['dataSource'] as Partial<{ table: string; model: string }> | undefined;
  if (!ds || typeof ds !== 'object') return null;
  if (typeof ds.model === 'string' && (MODEL_TABLE_IDS as readonly string[]).includes(ds.model)) return { model: ds.model as ModelTableId };
  if (typeof ds.table === 'string') return { table: ds.table as CanonicalTableName };
  return null;
}

/** Returns a copy of `spec` bound to a data source. */
export function withDataSource(spec: ChartSpec, ds: DataSourceSpec): ChartSpec {
  return { ...spec, options: { ...(spec.options ?? {}), dataSource: ds } };
}

/** Model family of a model table id. */
export function modelFamily(id: ModelTableId): ModelFamily {
  return id.split('.')[0] as ModelFamily;
}

/** Human description of a data source. */
export function describeSource(ds: DataSourceSpec): string {
  if ('table' in ds) return `the ${ds.table.replace('fact_', '').replace('_', ' ')} table`;
  switch (modelFamily(ds.model)) {
    case 'review':
      return 'the live 610–690 Review (checks library)';
    case 'rebalance':
      return 'the rebalancing model result';
    default:
      return 'the check run and parse reports';
  }
}

/** Dataset kinds that carry a canonical table. */
export const KINDS_BY_TABLE: Partial<Record<CanonicalTableName, DatasetKind[]>> = {
  fact_weekly: ['pva-workbook', 'psr-raw'],
  fact_psr: ['pva-workbook', 'psr-raw'],
  fact_assignment: ['p6-assignments', 'rebalancing-workbook'],
  fact_history: ['p6-history', 'rebalancing-workbook'],
};
