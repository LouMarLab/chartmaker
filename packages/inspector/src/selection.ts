/**
 * Element selections: which chart element the inspector edits, and how to get one from a clicked scene mark.
 *
 * @packageDocumentation
 */
import type { AxisId, AxisValue, Scene, SceneNode } from '@chartmaker/contracts';

/** Every inspectable element type (research D CU-01). */
export type ElementType =
  | 'chart'
  | 'chartArea'
  | 'plotArea'
  | 'title'
  | 'subtitle'
  | 'legend'
  | 'axis'
  | 'axisTitle'
  | 'gridlines'
  | 'series'
  | 'point'
  | 'dataLabels'
  | 'dataTable'
  | 'trendline'
  | 'errorBars'
  | 'upDownBars'
  | 'highLowLines'
  | 'dropLines'
  | 'seriesLines'
  | 'referenceLine'
  | 'referenceBand'
  | 'annotation'
  | 'theme'
  | 'legendEntry';

/** The selected element. Only the fields relevant to the element type are used. */
export interface ElementSelection {
  element: ElementType;
  axis?: AxisId;
  /** Series key (series, point, per-series data labels, trendline, error bars). */
  seriesKey?: string;
  /** Point match (point, per-point data label): x value preferred (survives re-binding), else index. */
  point?: { x?: AxisValue; index?: number };
  /** Index of a trendline, reference line or reference band. */
  index?: number;
  /** Annotation id. */
  id?: string;
  /** Gridlines: major or minor. */
  which?: 'major' | 'minor';
  /** Error-bar direction. */
  direction?: 'x' | 'y';
}

/** Human label of a selection ("Series Planned", "Y axis" …). */
export function selectionLabel(sel: ElementSelection): string {
  const axis = sel.axis ? `${sel.axis === 'x' ? 'Horizontal' : sel.axis === 'y' ? 'Vertical' : sel.axis === 'x2' ? 'Secondary horizontal' : 'Secondary vertical'} axis` : 'Axis';
  const point = sel.point ? (sel.point.x !== undefined ? String(sel.point.x) : `#${(sel.point.index ?? 0) + 1}`) : '';
  switch (sel.element) {
    case 'chart':
      return 'Chart type';
    case 'chartArea':
      return 'Chart area';
    case 'plotArea':
      return 'Plot area';
    case 'title':
      return 'Chart title';
    case 'subtitle':
      return 'Subtitle';
    case 'legend':
      return 'Legend';
    case 'axis':
      return axis;
    case 'axisTitle':
      return `${axis} title`;
    case 'gridlines':
      return `${axis} ${sel.which ?? 'major'} gridlines`;
    case 'series':
      return `Series ${sel.seriesKey ?? ''}`.trim();
    case 'point':
      return `Point ${point} of ${sel.seriesKey ?? ''}`.trim();
    case 'dataLabels':
      return sel.point ? `Data label ${point}` : sel.seriesKey ? `Data labels of ${sel.seriesKey}` : 'Data labels';
    case 'dataTable':
      return 'Data table';
    case 'trendline':
      return `Trendline ${(sel.index ?? 0) + 1} of ${sel.seriesKey ?? ''}`.trim();
    case 'errorBars':
      return `${(sel.direction ?? 'y').toUpperCase()} error bars of ${sel.seriesKey ?? ''}`.trim();
    case 'upDownBars':
      return 'Up/down bars';
    case 'highLowLines':
      return 'High-low lines';
    case 'dropLines':
      return 'Drop lines';
    case 'seriesLines':
      return 'Series lines';
    case 'referenceLine':
      return `Reference line ${(sel.index ?? 0) + 1}`;
    case 'referenceBand':
      return `Reference band ${(sel.index ?? 0) + 1}`;
    case 'annotation':
      return `Annotation ${sel.id ?? ''}`.trim();
    case 'legendEntry':
      return `Legend entry ${sel.seriesKey ?? ''}`.trim();
    default:
      return 'Theme and palette';
  }
}

/** Decodes one id part escaped by the chart engine (`_<hex>` per non-alphanumeric character). */
export function unescapeIdPart(part: string): string {
  return part.replace(/_([0-9a-f]{2,5})/g, (m, hex: string) => {
    // Prefer the shortest code that is printable (ids escape ASCII punctuation most of the time).
    for (let len = 2; len <= hex.length; len++) {
      const code = parseInt(hex.slice(0, len), 16);
      if (code >= 0x20 && code !== 0x7f) return String.fromCodePoint(code) + hex.slice(len);
    }
    return m;
  });
}

function findNode(n: SceneNode, id: string, ancestors: SceneNode[]): SceneNode[] | undefined {
  if (n.id === id) return [...ancestors, n];
  if (n.kind !== 'group') return undefined;
  for (const c of n.children) {
    const hit = findNode(c, id, [...ancestors, n]);
    if (hit) return hit;
  }
  return undefined;
}

const AXES = new Set(['x', 'y', 'x2', 'y2']);

/**
 * Opens the inspector on a clicked mark: maps a scene mark id (`c-<spec>-<parts>`) to the element it belongs to.
 * With the `scene`, datum keys are used (exact series keys); without, the id parts are decoded.
 */
export function selectionFromMark(sceneMarkId: string, scene?: Scene): ElementSelection {
  const parts = sceneMarkId.split('-').slice(2).map(unescapeIdPart);
  const chain = scene ? findNode(scene.root, sceneMarkId, []) : undefined;
  const node = chain?.[chain.length - 1];
  const datumKey = node?.datum?.seriesKey ?? chain?.map((n) => n.datum?.seriesKey).filter(Boolean).pop();
  const [head, a, b, c] = parts;
  const num = (v: string | undefined): number | undefined => (v !== undefined && /^\d+$/.test(v) ? Number(v) : undefined);
  switch (head) {
    case 'chart-area':
      return { element: 'chartArea' };
    case 'plot-area':
      return { element: 'plotArea' };
    case 'title':
      return { element: 'title' };
    case 'subtitle':
      return { element: 'subtitle' };
    case 'legend':
      // The entry's text formats that legend entry (EL-14); its swatch and hit area open the series.
      if (a === 'item' && b && c === 'label') return { element: 'legendEntry', seriesKey: b };
      if (a === 'item' && b && !b.includes(':')) return { element: 'series', seriesKey: datumKey ?? b };
      return { element: 'legend' };
    case 'axis':
      if (a && AXES.has(a)) return b === 'title' ? { element: 'axisTitle', axis: a as AxisId } : { element: 'axis', axis: a as AxisId };
      return { element: 'axis', axis: 'x' };
    case 'grid':
      return { element: 'gridlines', axis: (a && AXES.has(a) ? a : 'y') as AxisId, which: b === 'minor' ? 'minor' : 'major' };
    case 'gridlines':
      return { element: 'gridlines', axis: 'y', which: 'major' };
    case 'series': {
      const key = datumKey ?? a ?? '';
      if (b === 'point' && num(c) !== undefined) {
        const x = node?.datum && scene ? pointX(node) : undefined;
        return { element: 'point', seriesKey: key, point: x !== undefined ? { x } : { index: num(c) as number } };
      }
      return { element: 'series', seriesKey: key };
    }
    case 'label':
      return { element: 'dataLabels', seriesKey: datumKey ?? a ?? '', ...(num(b) !== undefined ? { point: { index: num(b) as number } } : {}) };
    case 'data-labels':
      return { element: 'dataLabels' };
    case 'trend':
      return { element: 'trendline', seriesKey: datumKey ?? a ?? '', index: num(b) ?? 0 };
    case 'errorbar':
      return { element: 'errorBars', seriesKey: datumKey ?? a ?? '', direction: b === 'x' ? 'x' : 'y' };
    case 'updown':
      return { element: 'upDownBars' };
    case 'highlow':
      return { element: 'highLowLines' };
    case 'drop':
      return { element: 'dropLines' };
    case 'seriesline':
      return { element: 'seriesLines' };
    case 'refline':
      return { element: 'referenceLine', ...(num(a) !== undefined ? { index: num(a) as number } : { id: a ?? '' }) };
    case 'refband':
      return { element: 'referenceBand', ...(num(a) !== undefined ? { index: num(a) as number } : { id: a ?? '' }) };
    case 'annotation':
      return { element: 'annotation', id: a ?? '' };
    case 'datatable':
      return { element: 'dataTable' };
    default:
      return datumKey ? { element: 'series', seriesKey: datumKey } : { element: 'chartArea' };
  }
}

function pointX(node: SceneNode): AxisValue | undefined {
  const values = node.datum?.values ?? {};
  const display = node.datum?.display?.x;
  for (const v of Object.values(values)) {
    if ((typeof v === 'string' || typeof v === 'number') && String(v) === display) return v;
  }
  return undefined;
}
