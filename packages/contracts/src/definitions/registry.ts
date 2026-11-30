/**
 * Body type per {@link DefinitionType}. Each alias carries a `@schemaFile <type>` tag: the schema
 * generator (`scripts/gen-schemas.ts`) scans every source file under `src/` for that tag and writes
 * `schemas/<type>.schema.json`, the file the C# backend validates bodies with.
 *
 * @packageDocumentation
 */
import type { FilterSetDefinition } from '../query/filter';
import type { ThresholdProfileBody } from '../checks/profile';
import type {
  ChartDefinitionBody,
  DashboardBody,
  PreferencesBody,
  ReportLayoutBody,
  ScenarioDefinitionBody,
  StyleDefinitionBody,
  TeamMasterBody,
  TemplateBody,
  ThemeDefinitionBody,
} from './bodies';
import type { DefinitionEnvelope, DefinitionType, StoredDefinition } from './envelope';

/**
 * Body of a `chart` definition.
 *
 * @schemaFile chart
 */
export type ChartBody = ChartDefinitionBody;

/**
 * Body of a `template` definition.
 *
 * @schemaFile template
 */
export type TemplateDefinitionBody = TemplateBody;

/**
 * Body of a `dashboard` definition.
 *
 * @schemaFile dashboard
 */
export type DashboardDefinitionBody = DashboardBody;

/**
 * Body of a `report` definition.
 *
 * @schemaFile report
 */
export type ReportDefinitionBody = ReportLayoutBody;

/**
 * Body of a `filterSet` definition.
 *
 * @schemaFile filterSet
 */
export type FilterSetBody = FilterSetDefinition;

/**
 * Body of a `checkProfile` definition.
 *
 * @schemaFile checkProfile
 */
export type CheckProfileBody = ThresholdProfileBody;

/**
 * Body of a `scenario` definition.
 *
 * @schemaFile scenario
 */
export type ScenarioBody = ScenarioDefinitionBody;

/**
 * Body of a `teamMaster` definition.
 *
 * @schemaFile teamMaster
 */
export type TeamMasterDefinitionBody = TeamMasterBody;

/**
 * Body of a `preferences` definition.
 *
 * @schemaFile preferences
 */
export type PreferencesDefinitionBody = PreferencesBody;

/**
 * Body of a `theme` definition.
 *
 * @schemaFile theme
 */
export type ThemeBody = ThemeDefinitionBody;

/**
 * Body of a `style` definition.
 *
 * @schemaFile style
 */
export type StyleBody = StyleDefinitionBody;

/** Maps every definition type to its body type. */
export interface DefinitionBodyMap {
  /** Chart. */
  chart: ChartBody;
  /** Template. */
  template: TemplateDefinitionBody;
  /** Dashboard. */
  dashboard: DashboardDefinitionBody;
  /** Report layout. */
  report: ReportDefinitionBody;
  /** Filter set. */
  filterSet: FilterSetBody;
  /** Threshold profile. */
  checkProfile: CheckProfileBody;
  /** Rebalancing scenario. */
  scenario: ScenarioBody;
  /** Team-master edits. */
  teamMaster: TeamMasterDefinitionBody;
  /** User preferences. */
  preferences: PreferencesDefinitionBody;
  /** Theme. */
  theme: ThemeBody;
  /** Style. */
  style: StyleBody;
}

/** Envelope whose `type` and `body` agree. */
export type TypedDefinitionEnvelope<T extends DefinitionType> = DefinitionEnvelope<
  DefinitionBodyMap[T]
> & { type: T };

/** Stored definition whose `type` and `body` agree. */
export type TypedStoredDefinition<T extends DefinitionType> = StoredDefinition<
  DefinitionBodyMap[T]
> & { type: T };
