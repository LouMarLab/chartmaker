/**
 * Bodies of saved definitions: charts, templates, dashboards, report layouts, team-master edits,
 * preferences, themes, styles and scenarios.
 *
 * @packageDocumentation
 */
import type { Id } from '../common/primitives';
import type { CanonicalTableName, DatasetKind } from '../data/source';
import type { TeamClass } from '../data/facts';
import type { FilterClause, FilterSetDefinition } from '../query/filter';
import type {
  GroupBySpec,
  MeasureSpec,
  PivotSpec,
  QuerySortSpec,
  TopNSpec,
  WindowSpec,
} from '../query/query';
import type { CheckId } from '../checks/check';
import type { CheckSeverity } from '../checks/severity';
import type { ChartSpecRef, ScenarioInputsRef, StyleRef, ThemeRef } from './refs';

/** Reference to another stored definition by id (instead of embedding its body). */
export interface DefinitionRef {
  /** Referenced definition id (`builtin:pva.shadedGap.weekly` for built-ins). */
  ref: Id;
}

// ── Chart ───────────────────────────────────────────────────────────────────────────────────────

/** Body of a `chart` definition: the chart spec plus what it needs from a dataset. */
export interface ChartDefinitionBody {
  /** Chart spec (placeholder until the chart contracts merge). */
  spec: ChartSpecRef;
  /** Dataset kinds the chart was built for (used by the template gallery). */
  datasetKinds?: DatasetKind[];
  /** Semantic fields the spec binds (checked by the field resolver on reload). */
  requiredFields?: string[];
  /** Filters pinned to this chart. */
  pinnedFilters?: FilterClause[];
  /** How pinned filters combine with global ones (default `merge`). */
  pinnedMode?: 'merge' | 'override';
  /** Built-in preset it was created from (e.g. `pva.shadedGap.cumulative`). */
  presetId?: string;
  /** Style definition applied on top of the theme. */
  style?: DefinitionRef;
}

// ── Shared visual specs (dashboards and reports) ────────────────────────────────────────────────

/** Number format pattern (Excel-like: `#,##0`, `0.0%`, `0.00`). */
export type NumberFormat = string;

/** KPI tile: one headline value with an optional delta and sparkline. */
export interface KpiSpec {
  /** Table to aggregate. */
  table: CanonicalTableName;
  /** Headline measure. */
  measure: MeasureSpec;
  /** Label. */
  label: string;
  /** Number format. */
  format?: NumberFormat;
  /** Extra clauses for this tile. */
  filters?: FilterClause[];
  /** Delta against a comparison. */
  comparison?: {
    /** `previousPeriod` = same measure one week/report earlier; `target` = fixed value; `measure` = another measure. */
    kind: 'previousPeriod' | 'target' | 'measure';
    /** Target value for `target`. */
    target?: number;
    /** Comparison measure for `measure`. */
    measure?: MeasureSpec;
    /** Whether a higher value is good (colours the delta). */
    higherIsBetter?: boolean;
  };
  /** Show a sparkline over this week field (e.g. `isoWeek`). */
  sparklineField?: string;
}

/** Conditional formatting rule for a table column. */
export interface ConditionalFormat {
  /** Column (output name). */
  column: string;
  /** Kind. */
  kind: 'colorScale' | 'dataBar' | 'iconSet' | 'rule';
  /** Colour stops for `colorScale` (theme tokens or hex). */
  colors?: string[];
  /** Icon set name for `iconSet` (`arrows3`, `traffic3`, `ratingDots`). */
  iconSet?: string;
  /** Rule for `rule`: comparison and value. */
  rule?: {
    op: '<' | '<=' | '>' | '>=' | '=' | '!=';
    value: number | string;
    fill?: string;
    color?: string;
  };
}

/** Table / pivot visual. */
export interface TableVisualSpec {
  /** Table to query. */
  table: CanonicalTableName;
  /** Group-by fields. */
  groupBy: GroupBySpec[];
  /** Measures. */
  measures: MeasureSpec[];
  /** Windows. */
  windows?: WindowSpec[];
  /** Pivot. */
  pivot?: PivotSpec;
  /** Sort. */
  sort?: QuerySortSpec[];
  /** Top N. */
  topN?: TopNSpec;
  /** Row limit. */
  limit?: number;
  /** Extra clauses for this table. */
  filters?: FilterClause[];
  /** Totals / subtotals. */
  totals?: 'none' | 'grand' | 'subtotals';
  /** Conditional formats. */
  conditionalFormats?: ConditionalFormat[];
  /** Per-column number formats. */
  formats?: Record<string, NumberFormat>;
  /** Sparkline columns: measure → week field. */
  sparklines?: Record<string, string>;
  /** Freeze the header row. */
  frozenHeader?: boolean;
}

/** Text block (plain text with light markup: `**bold**`, `_italic_`, bullet lines; header/footer tokens allowed). */
export interface TextBlockSpec {
  /**
   * Text.
   *
   * @maxLength 20000
   */
  text: string;
  /** Alignment. */
  align?: 'left' | 'center' | 'right';
  /** Typographic role. */
  variant?: 'body' | 'heading' | 'subheading' | 'caption';
}

/** Check-register visual. */
export interface ChecksVisualSpec {
  /** Restrict to these checks (omit = all). */
  checkIds?: CheckId[];
  /** Minimum severity shown. */
  minSeverity?: CheckSeverity;
  /** Maximum rows. */
  maxRows?: number;
  /** Show the source-reference column. */
  showSourceRefs?: boolean;
}

/** Insights ("Top findings") visual. */
export interface InsightsVisualSpec {
  /** Maximum insights shown (default 5). */
  max?: number;
  /** Minimum severity. */
  minSeverity?: CheckSeverity;
  /** Show the rule id and thresholds under each sentence. */
  showRule?: boolean;
}

// ── Dashboard ───────────────────────────────────────────────────────────────────────────────────

/** Kind of a dashboard tile. */
export type DashboardItemKind = 'chart' | 'kpi' | 'text' | 'table' | 'checks' | 'insights';

/** One tile on the responsive dashboard grid (grid units). */
export interface DashboardItem {
  /** Tile id (stable; cross-filter targets). */
  id: Id;
  /** Kind. */
  kind: DashboardItemKind;
  /**
   * Column (0-based).
   *
   * @minimum 0
   */
  x: number;
  /**
   * Row (0-based).
   *
   * @minimum 0
   */
  y: number;
  /**
   * Width in columns.
   *
   * @minimum 1
   */
  w: number;
  /**
   * Height in rows.
   *
   * @minimum 1
   */
  h: number;
  /** Tile title (charts carry their own title too). */
  title?: string;
  /** Chart (inline or by reference) for `chart`. */
  chart?: ChartDefinitionBody | DefinitionRef;
  /** KPI for `kpi`. */
  kpi?: KpiSpec;
  /** Text for `text`. */
  text?: TextBlockSpec;
  /** Table for `table`. */
  table?: TableVisualSpec;
  /** Check register for `checks`. */
  checks?: ChecksVisualSpec;
  /** Insights for `insights`. */
  insights?: InsightsVisualSpec;
  /** This tile ignores dashboard/global filters. */
  ignoreSharedFilters?: boolean;
}

/** Body of a `dashboard` definition. */
export interface DashboardBody {
  /** Grid layout. */
  layout: {
    /**
     * Number of columns (12 by default).
     *
     * @minimum 1
     * @maximum 48
     */
    columns: number;
    /** Row height in CSS px. */
    rowHeight: number;
    /** Gap in CSS px. */
    gap?: number;
    /** Column counts at narrower widths (`{ "768": 6, "480": 1 }`). */
    breakpoints?: Record<string, number>;
  };
  /** Tiles. */
  items: DashboardItem[];
  /** Filters shared by all tiles (ANDed with the global filters unless `filterScope = 'dashboard'`). */
  sharedFilters: FilterClause[];
  /** `global` = shared filters add to the global panel; `dashboard` = the dashboard ignores global filters. */
  filterScope?: 'global' | 'dashboard';
  /** Clicking a mark cross-filters the other tiles. */
  crossFilter?: boolean;
  /** Small-multiples helper: repeat the tiles for each value of this field (TEMP Dashboard grid). */
  repeatBy?: { field: string; values?: string[]; direction: 'rows' | 'columns' };
}

// ── Report layout ───────────────────────────────────────────────────────────────────────────────

/** Page size. `Tabloid` = 11 × 17 in. */
export type PageSize = 'Letter' | 'A4' | 'A3' | 'Tabloid';

/** Page orientation. */
export type PageOrientation = 'portrait' | 'landscape';

/**
 * Fields allowed in report headers/footers and text blocks, substituted at render/export time.
 */
export const HEADER_FOOTER_FIELDS: readonly string[] = [
  '{dataDate}',
  '{reportWeek}',
  '{page}',
  '{pages}',
  '{datasetName}',
  '{filters}',
  '{appVersion}',
];

/** Header or footer: three slots of text with `{field}` tokens. */
export interface HeaderFooterSpec {
  /** Left slot. */
  left?: string;
  /** Centre slot. */
  center?: string;
  /** Right slot. */
  right?: string;
  /** Height in mm. */
  heightMm?: number;
  /** Show on the first page (default true). */
  showOnFirstPage?: boolean;
}

/** Kind of a report item. `pageBreak` forces a new page in flow mode. */
export type ReportItemKind =
  | 'chart'
  | 'kpi'
  | 'text'
  | 'table'
  | 'checks'
  | 'insights'
  | 'image'
  | 'sectionTitle'
  | 'filtersSummary'
  | 'pageBreak';

/** One positioned item on a report page (grid units of `ReportLayoutBody.grid`). */
export interface ReportItem {
  /** Item id. */
  id: Id;
  /** Kind. */
  kind: ReportItemKind;
  /**
   * Column (0-based).
   *
   * @minimum 0
   */
  x: number;
  /**
   * Row (0-based).
   *
   * @minimum 0
   */
  y: number;
  /**
   * Width in columns.
   *
   * @minimum 0
   */
  w: number;
  /**
   * Height in rows.
   *
   * @minimum 0
   */
  h: number;
  /** Title. */
  title?: string;
  /** Chart for `chart`. */
  chart?: ChartDefinitionBody | DefinitionRef;
  /** KPI for `kpi`. */
  kpi?: KpiSpec;
  /** Text for `text` and `sectionTitle`. */
  text?: TextBlockSpec;
  /** Table for `table`. */
  table?: TableVisualSpec;
  /** Checks for `checks`. */
  checks?: ChecksVisualSpec;
  /** Insights for `insights`. */
  insights?: InsightsVisualSpec;
  /** Image asset reference for `image` (bundled asset name; no data URIs – size limits apply). */
  imageAsset?: string;
}

/** One page. */
export interface ReportPage {
  /** Page id. */
  id: Id;
  /** Optional page name (outline/bookmarks). */
  name?: string;
  /** Items. */
  items: ReportItem[];
  /** Page-specific orientation override. */
  orientation?: PageOrientation;
}

/** Body of a `report` definition (preview = export). */
export interface ReportLayoutBody {
  /** Page setup. */
  page: {
    /** Size. */
    size: PageSize;
    /** Orientation. */
    orientation: PageOrientation;
    /** Margins in mm. */
    marginsMm: { top: number; right: number; bottom: number; left: number };
  };
  /** Layout grid inside the margins. */
  grid: {
    /**
     * Columns.
     *
     * @minimum 1
     */
    columns: number;
    /**
     * Rows.
     *
     * @minimum 1
     */
    rows: number;
    /** Gutter in mm. */
    gutterMm: number;
    /** Snap items to the grid while editing. */
    snap?: boolean;
  };
  /** `fixed` = items positioned per page; `flow` = items flow onto pages, `pageBreak` items force a break. */
  layoutMode?: 'fixed' | 'flow';
  /** Header. */
  header?: HeaderFooterSpec;
  /** Footer. */
  footer?: HeaderFooterSpec;
  /** Pages. */
  pages: ReportPage[];
  /** Filters applied to every item. */
  filters?: FilterClause[];
  /** Theme for export (default: light). */
  theme?: DefinitionRef;
}

// ── Template ────────────────────────────────────────────────────────────────────────────────────

/** A field a template needs; the resolver reports missing ones and offers a remap. */
export interface RequiredField {
  /** Semantic field name. */
  name: string;
  /** Tables it must exist on. */
  tables?: CanonicalTableName[];
  /** Missing optional fields only hide the items that use them. */
  optional?: boolean;
}

/** A user-choosable template parameter (e.g. which team sheet a per-team dashboard shows). */
export interface TemplateParameter {
  /** Name used as `{{name}}` inside the template's filters and titles. */
  name: string;
  /** Label. */
  label: string;
  /** Field whose values are offered. */
  field: string;
  /** Default value. */
  default?: string;
  /** Allow several values. */
  multiple?: boolean;
}

/** A named member of a template (chart, dashboard or report). */
export interface TemplateMember<TBody> {
  /** Key unique within the template. */
  key: string;
  /** Name. */
  name: string;
  /** Inline body. */
  body: TBody;
}

/** Body of a `template` definition: a set of charts/dashboards/report plus what data it needs. */
export interface TemplateBody {
  /** Built-in (shipped) or user-made. */
  templateKind: 'builtin' | 'user';
  /** Gallery category (`Planned vs Actual`, `Rebalancing`, `Data quality`). */
  category?: string;
  /** Dataset kinds the template is for. */
  datasetKinds: DatasetKind[];
  /** Fields it needs. */
  requiredFields: RequiredField[];
  /** Parameters. */
  parameters?: TemplateParameter[];
  /** Charts. */
  charts?: TemplateMember<ChartDefinitionBody>[];
  /** Dashboards. */
  dashboards?: TemplateMember<DashboardBody>[];
  /** Report layout. */
  report?: TemplateMember<ReportLayoutBody>;
  /** Filter set applied when the template opens. */
  filterSet?: FilterSetDefinition;
  /** Threshold profile to use (else the team default). */
  checkProfile?: DefinitionRef;
}

// ── Team master ─────────────────────────────────────────────────────────────────────────────────

/** User edit of one team-master row (only changed fields are stored). */
export interface TeamMasterEdit {
  /** Team code (text). */
  code: string;
  /** Name override. */
  name?: string;
  /** Family override. */
  family?: string;
  /** Department override. */
  department?: string;
  /** Class override. */
  class?: TeamClass;
  /** Supervisor flag override. */
  isSupervisor?: boolean;
  /** Comparable-for-productivity override. */
  comparableForProductivity?: boolean;
  /** Note. */
  note?: string;
}

/** User override of a project-code classification (which codes are copies, aliases, counted). */
export interface ProjectOverride {
  /** Raw project code as found (`ST01`, `S.040aa-1`). */
  sourceProject: string;
  /** Canonical hull to map to. */
  canonical?: string;
  /** Copy flag. */
  isCopy?: boolean;
  /** Canonical hull it copies. */
  copyOf?: string;
  /** Counted in capacity history. */
  isCountedHull?: boolean;
  /** Note. */
  note?: string;
}

/** Body of a `teamMaster` definition. */
export interface TeamMasterBody {
  /** Team edits. */
  edits: TeamMasterEdit[];
  /** Project-code overrides. */
  projectOverrides?: ProjectOverride[];
  /** Trade family names (`61` → `Outfitting`). */
  familyNames?: Record<string, string>;
}

// ── Preferences ─────────────────────────────────────────────────────────────────────────────────

/** Body of a `preferences` definition (one per user). */
export interface PreferencesBody {
  /** Colour scheme (`system` follows the OS on first visit). */
  theme: 'light' | 'dark' | 'system';
  /** Custom theme definition. */
  themeRef?: DefinitionRef;
  /** UI density. */
  density?: 'comfortable' | 'compact';
  /** Renderer preference (auto = SVG under ~5,000 marks, Canvas above). */
  renderer?: 'auto' | 'svg' | 'canvas';
  /** Motion preference (`system` respects prefers-reduced-motion). */
  motion?: 'system' | 'reduce' | 'full';
  /** Locale for number/date formatting (`en-US`). */
  locale?: string;
  /** Threshold profile to use (else the team default). */
  checkProfile?: DefinitionRef;
  /** Default report page size. */
  defaultPageSize?: PageSize;
  /** Default PNG export scale. */
  defaultExportScale?: 1 | 2 | 3;
  /** Filter panel collapsed. */
  filterPanelCollapsed?: boolean;
  /** Recently opened definition ids (most recent first, max 20). */
  recentDefinitionIds?: Id[];
  /** Show keyboard-shortcut hints. */
  showShortcutHints?: boolean;
}

// ── Theme, style, scenario ──────────────────────────────────────────────────────────────────────

/** Body of a `theme` definition (opaque until the chart contracts merge). */
export interface ThemeDefinitionBody {
  /** Theme (design tokens, light and dark variants). */
  theme: ThemeRef;
}

/** Body of a `style` definition (opaque until the chart contracts merge). */
export interface StyleDefinitionBody {
  /** Style. */
  style: StyleRef;
  /** Chart families the style applies to (`line`, `bar` …; omit = all). */
  appliesTo?: string[];
  /**
   * Element formatting of a named chart style (CU-35): a deep patch over a chart spec – title / subtitle / axis /
   * legend / data-label / data-table / line formats, family options, and `series` formats in drawing order – with
   * every data binding removed (no fields, text, filters, per-point overrides or values). Configuration only.
   */
  formatting?: Record<string, unknown>;
}

/** Body of a `scenario` definition (rebalancing levers; opaque until the rebalance contracts merge). */
export interface ScenarioDefinitionBody {
  /** Scenario inputs. */
  inputs: ScenarioInputsRef;
  /** Scenario this one was duplicated from. */
  basedOn?: Id;
  /** Notes. */
  notes?: string;
}
