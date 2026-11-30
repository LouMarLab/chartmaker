/**
 * Placeholders for types owned by other contract folders that are being written in parallel:
 * `contracts/src/chart/**` (ChartSpec, theme, style – chart-engine stream) and
 * `contracts/src/rebalance/**` (ScenarioInputs – rebalance stream).
 *
 * TODO(integration): replace each alias below with the real type (`ChartSpec`, `ChartTheme`,
 * `ChartStyleSpec` from `chart/`; `ScenarioInputs` from `rebalance/`) once those folders are merged, then re-run
 * `pnpm --filter @chartmaker/contracts gen:schemas`. The generator is glob-driven, so the real types flow into
 * `chart.schema.json`, `theme.schema.json`, `style.schema.json` and `scenario.schema.json` without touching
 * the script. (Those folders also ship hand-written schemas in `schema.ts`; if ts-json-schema-generator cannot
 * express one of their types, point the alias at a structural type and keep their validator as the source of truth.)
 *
 * @packageDocumentation
 */
import type { ScenarioInputs } from '../rebalance/inputs';
import type { ChartSpec, ChartStyleSpec, ChartTheme } from '../chart/index';

/**
 * Placeholder for the chart-engine `ChartSpec` (declarative, versioned chart spec bound to semantic
 * field names). Only `specVersion` is required here.
 */
export type ChartSpecRef = ChartSpec;

/** Placeholder for the chart-engine theme (design tokens, light/dark variants, palettes). */
export type ThemeRef = ChartTheme;

/** Placeholder for a reusable chart style (element formatting copied between charts). */
export type StyleRef = ChartStyleSpec;

/** The rebalance contracts' `ScenarioInputs` (every lever of research C §1), saved as a "scenario" definition. */
export type ScenarioInputsRef = ScenarioInputs;
