/**
 * `<Inspector spec selection onChange />`: the schema-driven format pane for one chart element. Every edit yields
 * an immutable next spec plus a human description (for the app's undo/redo stack); live preview is the app's job.
 *
 * @packageDocumentation
 */
import { useId } from 'react';
import type { ReactElement } from 'react';
import type { ChartSpec, Scene } from '@chartmaker/contracts';
import { SeriesOrderControl, seriesKeysOf } from './series-order.js';
import type { PluginRegistry } from '@chartmaker/chart-engine';
import { coreRegistry, lightTheme, darkTheme } from '@chartmaker/chart-engine';
import { PropertyEditor } from './editors.js';
import { ChartStyleGallery, ThemePicker } from './palette.js';
import { ensureElement, getIn, setIn } from './paths.js';
import type { PropertyDef } from './schema.js';
import { propertySchemaFor } from './schema.js';
import type { ElementSelection } from './selection.js';
import { selectionLabel } from './selection.js';

/** Props of {@link Inspector}. */
export interface InspectorProps {
  spec: ChartSpec;
  selection: ElementSelection;
  /** Receives the next spec and a description such as "Series Planned: Line / border". */
  onChange(nextSpec: ChartSpec, description: string): void;
  /** Plugin registry (chart types and their options). Default: the core registry. */
  registry?: PluginRegistry;
  /** Theme mode the chart is shown in (palette contrast checks). */
  mode?: 'light' | 'dark';
  /** Optional heading level override (default h2). */
  headingLevel?: 2 | 3 | 4;
  /**
   * The rendered chart, if any: its series keys drive the series-order control (EL-96) when series come from a
   * field rather than the spec.
   */
  scene?: Scene;
}

function summarize(v: unknown): string {
  if (v === undefined) return 'default';
  if (typeof v === 'string' || typeof v === 'number' || typeof v === 'boolean') return String(v);
  return 'edited';
}

/** Applies one property edit: returns the next spec and its undo description. */
export function applyPropertyChange(spec: ChartSpec, selection: ElementSelection, def: PropertyDef, value: unknown): { spec: ChartSpec; description: string } {
  const { spec: ensured } = ensureElement(spec, selection);
  return { spec: setIn(ensured, def.path, value), description: `${selectionLabel(selection)}: ${def.label} → ${summarize(value)}` };
}

/** The inspector panel for the selected element. */
export function Inspector({ spec, selection, onChange, registry = coreRegistry, mode = 'light', headingLevel = 2, scene }: InspectorProps): ReactElement {
  const headingId = useId();
  const { spec: ensured, base } = ensureElement(spec, selection);
  const groups = propertySchemaFor(ensured, selection, base, registry);
  const background = (mode === 'dark' ? darkTheme : lightTheme).colors.background;
  const H = `h${headingLevel}` as 'h2';
  return (
    <section aria-labelledby={headingId} className="chartmaker-inspector">
      <H id={headingId}>{selectionLabel(selection)}</H>
      {selection.element === 'theme' ? (
        <ThemePicker
          theme={spec.style?.theme}
          palette={spec.style?.palette}
          onChange={(next, description) => {
            let s = setIn(spec, ['style', 'theme'], next.theme === 'auto' ? undefined : next.theme);
            if (next.palette !== undefined) s = setIn(s, ['style', 'palette'], next.palette);
            onChange(s, description);
          }}
        />
      ) : null}
      {selection.element === 'chart' ? <ChartStyleGallery spec={spec} onChange={onChange} /> : null}
      {selection.element === 'series' && selection.seriesKey !== undefined ? (
        <SeriesOrderControl spec={spec} seriesKey={selection.seriesKey} keys={seriesKeysOf(spec, scene)} onChange={onChange} />
      ) : null}
      {groups.map((g) => (
        <fieldset key={g.id} className="chartmaker-inspector-group">
          <legend>{g.label}</legend>
          {g.properties.map((def) => (
            <PropertyEditor
              key={def.id}
              def={def}
              value={getIn(ensured, def.path)}
              background={background}
              onChange={(v) => {
                const r = applyPropertyChange(spec, selection, def, v);
                onChange(r.spec, r.description);
              }}
            />
          ))}
        </fieldset>
      ))}
    </section>
  );
}
