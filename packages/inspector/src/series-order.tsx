/**
 * Series order (EL-96, Excel "Select Data → move up / move down"): moving a series writes `spec.seriesOrder`, which
 * sets the plot, cluster, stack and default legend order. Pure helpers plus the small control the inspector shows for
 * a selected series.
 *
 * @packageDocumentation
 */
import type { ReactElement } from 'react';
import type { ChartSpec, Scene, SceneNode } from '@chartmaker/contracts';

const asList = (v: string | string[] | undefined): string[] => (v === undefined ? [] : Array.isArray(v) ? v : [v]);

/**
 * The series keys of a chart in their current plot order: the scene's data marks when a scene is given (covers
 * series split by a field), else the spec's measures and series settings; `seriesOrder` first.
 */
export function seriesKeysOf(spec: ChartSpec, scene?: Scene): string[] {
  const found: string[] = [];
  const visit = (n: SceneNode): void => {
    const k = n.datum?.seriesKey;
    if (k !== undefined && !found.includes(k)) found.push(k);
    if (n.kind === 'group') n.children.forEach(visit);
  };
  if (scene) visit(scene.root);
  const fromSpec = [...asList(spec.encodings.y), ...asList(spec.encodings.y2), ...(spec.series ?? []).map((s) => s.key)];
  const keys = [...new Set([...found, ...(found.length ? [] : fromSpec)])];
  const order = spec.seriesOrder ?? [];
  return [...order.filter((k) => keys.includes(k)), ...keys.filter((k) => !order.includes(k))];
}

/** Moves `key` by `delta` places (−1 = up / earlier) and returns the spec with the full new `seriesOrder`. */
export function moveSeries(spec: ChartSpec, keys: readonly string[], key: string, delta: number): ChartSpec {
  const order = [...keys];
  const i = order.indexOf(key);
  const j = i + delta;
  if (i < 0 || j < 0 || j >= order.length) return spec;
  order.splice(i, 1);
  order.splice(j, 0, key);
  return { ...spec, seriesOrder: order };
}

/** Props of {@link SeriesOrderControl}. */
export interface SeriesOrderControlProps {
  spec: ChartSpec;
  seriesKey: string;
  /** Current plot order (see {@link seriesKeysOf}). */
  keys: readonly string[];
  onChange(next: ChartSpec, description: string): void;
}

/** "Series order: 2 of 3 — Move up / Move down" for the selected series. */
export function SeriesOrderControl({ spec, seriesKey, keys, onChange }: SeriesOrderControlProps): ReactElement | null {
  const i = keys.indexOf(seriesKey);
  if (i < 0 || keys.length < 2) return null;
  return (
    <fieldset className="chartmaker-inspector-group">
      <legend>Series order</legend>
      <p style={{ margin: '2px 0' }}>
        Plotted {i + 1} of {keys.length} (sets the drawing, stacking and legend order)
      </p>
      <button type="button" disabled={i === 0} onClick={() => onChange(moveSeries(spec, keys, seriesKey, -1), `Series ${seriesKey}: move up`)}>
        Move up
      </button>{' '}
      <button type="button" disabled={i === keys.length - 1} onClick={() => onChange(moveSeries(spec, keys, seriesKey, 1), `Series ${seriesKey}: move down`)}>
        Move down
      </button>{' '}
      {spec.seriesOrder ? (
        <button
          type="button"
          onClick={() => {
            const { seriesOrder: _o, ...rest } = spec;
            onChange(rest as ChartSpec, 'Series order: reset');
          }}
        >
          Reset order
        </button>
      ) : null}
    </fieldset>
  );
}
