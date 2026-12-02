/**
 * The declarative property schema: for every element type, groups of properties with the control that edits
 * them and the spec path they write. Chart-family options are derived from the chart-spec JSON Schema
 * (`chartSpecSchema.properties.options`) filtered by the plugin's `supportedOptions`, so every family option is
 * editable without hand-written forms.
 *
 * @packageDocumentation
 */
import type { ChartSpec, JsonSchema } from '@chartmaker/contracts';
import { chartSpecSchema } from '@chartmaker/contracts';
import type { PluginRegistry } from '@chartmaker/chart-engine';
import { coreRegistry } from '@chartmaker/chart-engine';
import type { Path } from './paths.js';
import type { ElementSelection } from './selection.js';

/** Editor control kinds. */
export type ControlKind =
  | 'text'
  | 'number'
  | 'boolean'
  | 'select'
  | 'multiSelect'
  | 'color'
  | 'fill'
  | 'stroke'
  | 'marker'
  | 'font'
  | 'shadow'
  | 'glow'
  | 'spacing'
  | 'opacity'
  | 'axisValue'
  | 'numberList'
  | 'stringList'
  | 'palette'
  | 'json'
  | 'fontEffects'
  | 'textOptions'
  | 'layout'
  | 'layoutOffsets'
  | 'runs'
  | 'linkedFormat';

/** One select option. */
export interface ControlOption {
  value: string;
  label: string;
}

/** One editable property. `path` is absolute (from the spec root). */
export interface PropertyDef {
  id: string;
  label: string;
  path: Path;
  control: ControlKind;
  options?: ControlOption[];
  min?: number;
  max?: number;
  step?: number;
  unit?: string;
  placeholder?: string;
  help?: string;
}

/** A titled group of properties (rendered as a fieldset). */
export interface PropertyGroup {
  id: string;
  label: string;
  properties: PropertyDef[];
}

const opts = (...values: (string | [string, string])[]): ControlOption[] =>
  values.map((v) => (Array.isArray(v) ? { value: v[0], label: v[1] } : { value: v, label: humanize(v) }));

/** `holeSize` → "Hole size". */
export function humanize(key: string): string {
  const s = key.replace(/([a-z0-9])([A-Z])/g, '$1 $2').replace(/_/g, ' ').toLowerCase();
  return s.charAt(0).toUpperCase() + s.slice(1);
}

function prop(base: Path, key: string | Path, label: string, control: ControlKind, extra: Partial<PropertyDef> = {}): PropertyDef {
  const rel = typeof key === 'string' ? [key] : key;
  return { id: [...base, ...rel].join('.'), label, path: [...base, ...rel], control, ...extra };
}

/** Which style slots a style group exposes. */
export interface StyleSlots {
  fill?: boolean;
  stroke?: boolean;
  marker?: boolean;
  font?: boolean;
  opacity?: boolean;
  cornerRadius?: boolean;
  shadow?: boolean;
  glow?: boolean;
  softEdge?: boolean;
  padding?: boolean;
  margin?: boolean;
  visible?: boolean;
  /** Font effects and text options (FO-63…69, EL-79). */
  text?: boolean;
}

/** Properties of an `ElementStyle` at `base` (CU-02..09). */
export function styleProperties(base: Path, slots: StyleSlots): PropertyDef[] {
  const out: PropertyDef[] = [];
  if (slots.visible) out.push(prop(base, 'visible', 'Visible', 'boolean'));
  if (slots.fill) out.push(prop(base, 'fill', 'Fill', 'fill'));
  if (slots.stroke) out.push(prop(base, 'stroke', 'Line / border', 'stroke'));
  if (slots.marker) out.push(prop(base, 'marker', 'Marker', 'marker'));
  if (slots.font) out.push(prop(base, 'font', 'Font', 'font'));
  if (slots.opacity) out.push(prop(base, 'opacity', 'Opacity', 'opacity', { min: 0, max: 1, step: 0.05 }));
  if (slots.cornerRadius) out.push(prop(base, 'cornerRadius', 'Corner radius', 'number', { min: 0, max: 40, step: 1, unit: 'px' }));
  if (slots.shadow) out.push(prop(base, 'shadow', 'Shadow', 'shadow'));
  if (slots.glow) out.push(prop(base, 'glow', 'Glow', 'glow'));
  if (slots.softEdge) out.push(prop(base, 'softEdge', 'Soft edges', 'number', { min: 0, max: 40, step: 1, unit: 'px' }));
  if (slots.padding) out.push(prop(base, 'padding', 'Padding', 'spacing'));
  if (slots.margin) out.push(prop(base, 'margin', 'Margin', 'spacing'));
  if (slots.text) out.push(prop(base, 'font', 'Font effects', 'fontEffects'), prop(base, 'text', 'Text options', 'textOptions'));
  return out;
}

/** Help text of title text fields: the tokens resolved at render time (EL-03). */
export const TITLE_TOKENS_HELP = 'Tokens: {measure}, {dataset}, {team}, {hull}, {weekRange}, {dataDate}, {filter:<field>}';

const SHAPE = { fill: true, stroke: true, opacity: true, cornerRadius: true, shadow: true, glow: true, softEdge: true };
const AXIS_TYPES = opts('auto', 'linear', 'log', 'date', 'category', 'band');
const TICKS = opts('none', 'inside', 'outside', 'cross');
const DISPLAY_UNITS = opts('none', 'hundreds', 'thousands', 'tenThousands', 'hundredThousands', 'millions', 'tenMillions', 'hundredMillions', 'billions', 'trillions');
const LEGEND_POS = opts('top', 'bottom', 'left', 'right', 'topLeft', 'topRight', 'bottomLeft', 'bottomRight', 'insideTopLeft', 'insideTopRight', 'insideBottomLeft', 'insideBottomRight', 'custom');
const LABEL_CONTENTS = opts('value', 'seriesName', 'categoryName', 'xValue', 'percentage', 'field', 'bubbleSize');
const LABEL_POS = opts('auto', 'center', 'insideEnd', 'insideBase', 'outsideEnd', 'above', 'below', 'left', 'right');
const CURVES = opts('linear', 'smooth', 'monotone', 'step', 'stepBefore', 'stepAfter', 'stepMiddle');

/** Title-like element (chart title, subtitle, axis title). */
function titleGroups(base: Path, withLayout: boolean): PropertyGroup[] {
  return [
    {
      id: 'text',
      label: 'Text',
      properties: [
        prop(base, 'text', 'Text', 'text', { help: TITLE_TOKENS_HELP }),
        prop(base, 'visible', 'Visible', 'boolean'),
        ...(withLayout ? [prop(base, 'align', 'Alignment', 'select', { options: opts('start', 'center', 'end') }), prop(base, 'overlay', 'Overlay on plot', 'boolean')] : []),
        prop(base, 'runs', 'Rich text', 'runs'),
      ],
    },
    { id: 'format', label: 'Format', properties: styleProperties([...base, 'style'], { font: true, fill: true, stroke: true, padding: true, cornerRadius: true, text: true }) },
    { id: 'layout', label: 'Size and position', properties: [prop(base, 'layout', 'Manual layout', 'layout')] },
  ];
}

/** Axis options (SPEC §7.3, research D EL-20..44). */
function axisGroups(base: Path): PropertyGroup[] {
  return [
    {
      id: 'options',
      label: 'Axis options',
      properties: [
        prop(base, 'visible', 'Visible', 'boolean'),
        prop(base, 'type', 'Axis type', 'select', { options: AXIS_TYPES }),
        prop(base, 'logBase', 'Log base', 'number', { min: 2, max: 1000, step: 1 }),
        prop(base, 'baseUnit', 'Base unit', 'select', { options: opts('day', 'week', 'month', 'quarter', 'year') }),
        prop(base, 'reverse', 'Values / categories in reverse order', 'boolean'),
        prop(base, 'min', 'Minimum', 'axisValue', { placeholder: 'Auto' }),
        prop(base, 'max', 'Maximum', 'axisValue', { placeholder: 'Auto' }),
        prop(base, 'majorUnit', 'Major unit', 'number', { min: 0, placeholder: 'Auto' }),
        prop(base, 'minorUnit', 'Minor unit', 'number', { min: 0, placeholder: 'Auto' }),
        prop(base, 'crossesAt', 'Crosses at', 'axisValue', { placeholder: 'Auto', help: 'Value axis: a value, or "min" / "max". Category axis: the category number the value axis crosses at, or "max" (maximum category)' }),
        prop(base, 'categoryPosition', 'Axis position', 'select', { options: opts(['between', 'Between tick marks'], ['onTicks', 'On tick marks']) }),
        prop(base, 'tickMarkInterval', 'Interval between tick marks', 'number', { min: 1, step: 1, placeholder: '1', help: 'Category axis: a major tick mark and gridline every n categories' }),
      ],
    },
    {
      id: 'number',
      label: 'Number',
      properties: [
        prop(base, 'numberFormat', 'Number format', 'text', { placeholder: '#,##0', help: 'Excel format code or d3: specifier' }),
        prop(base, 'numberFormatLinked', 'Linked to source', 'linkedFormat', { help: 'Use the format of the field on the axis; unlinking keeps that format code' }),
        prop(base, 'displayUnits', 'Display units', 'select', { options: DISPLAY_UNITS }),
        prop(base, 'showDisplayUnitsLabel', 'Show display units label', 'boolean'),
        prop(base, 'displayUnitsLabel', 'Display units label', 'text'),
      ],
    },
    {
      id: 'labels',
      label: 'Labels and tick marks',
      properties: [
        prop(base, ['labels', 'visible'], 'Show labels', 'boolean'),
        prop(base, ['labels', 'rotation'], 'Label rotation', 'number', { min: -90, max: 90, step: 5, unit: '°' }),
        prop(base, ['labels', 'interval'], 'Label interval', 'number', { min: 1, step: 1, placeholder: 'Auto' }),
        prop(base, ['labels', 'overlap'], 'When labels collide', 'select', { options: opts('auto', 'rotate', 'stagger', 'wrap', 'hide', 'none') }),
        prop(base, ['labels', 'position'], 'Label position', 'select', { options: opts(['nextTo', 'Next to axis'], 'high', 'low', 'none') }),
        prop(base, ['labels', 'offset'], 'Distance from axis', 'number', { min: 0, max: 100, unit: 'px' }),
        prop(base, ['labels', 'style', 'font'], 'Label font', 'font'),
        prop(base, 'majorTickMark', 'Major tick marks', 'select', { options: TICKS }),
        prop(base, 'minorTickMark', 'Minor tick marks', 'select', { options: TICKS }),
        prop(base, ['labels', 'style', 'font'], 'Label font effects', 'fontEffects'),
        prop(base, ['labels', 'style', 'text'], 'Label text options', 'textOptions'),
      ],
    },
    { id: 'line', label: 'Axis line', properties: [prop(base, 'line', 'Axis line', 'stroke')] },
  ];
}

function seriesGroups(base: Path, registry: PluginRegistry): PropertyGroup[] {
  return [
    {
      id: 'series',
      label: 'Series options',
      properties: [
        prop(base, 'label', 'Name', 'text'),
        prop(base, 'type', 'Chart type (combo)', 'select', { options: registry.list().map((p) => ({ value: p.id, label: p.label })) }),
        prop(base, 'yAxis', 'Plot on', 'select', { options: opts(['primary', 'Primary axis'], ['secondary', 'Secondary axis']) }),
        prop(base, 'xAxis', 'Horizontal axis', 'select', { options: opts(['primary', 'Primary axis'], ['secondary', 'Secondary axis']) }),
        prop(base, 'hidden', 'Hidden', 'boolean'),
        prop(base, 'curve', 'Line shape', 'select', { options: CURVES }),
        prop(base, 'markers', 'Show markers', 'boolean'),
      ],
    },
    { id: 'format', label: 'Fill, line and marker', properties: styleProperties([...base, 'style'], { ...SHAPE, marker: true }) },
  ];
}

function dataLabelGroups(base: Path): PropertyGroup[] {
  return [
    {
      id: 'options',
      label: 'Label options',
      properties: [
        prop(base, 'visible', 'Show data labels', 'boolean'),
        prop(base, 'contents', 'Label contains', 'multiSelect', { options: LABEL_CONTENTS }),
        prop(base, 'field', 'Value from field', 'text'),
        prop(base, 'separator', 'Separator', 'select', { options: opts([', ', 'Comma'], ['; ', 'Semicolon'], ['. ', 'Period'], ['\n', 'New line'], [' ', 'Space']) }),
        prop(base, 'position', 'Position', 'select', { options: LABEL_POS }),
        prop(base, 'numberFormat', 'Number format', 'text', { placeholder: 'Linked to axis' }),
        prop(base, 'percentFormat', 'Percentage format', 'text', { placeholder: '0%' }),
        prop(base, 'leaderLines', 'Leader lines', 'boolean'),
        prop(base, 'overlap', 'When labels collide', 'select', { options: opts('hide', 'leader', 'allow') }),
        prop(base, 'only', 'Label', 'select', { options: opts(['all', 'All points'], ['first', 'First point'], ['last', 'Last point'], ['minMax', 'Min and max']) }),
        prop(base, 'shape', 'Label shape', 'select', { options: opts(['rect', 'Rectangle'], ['roundRect', 'Rounded rectangle'], 'ellipse', ['wedgeRect', 'Rectangular callout'], ['wedgeRoundRect', 'Rounded callout'], ['wedgeEllipse', 'Oval callout'], ['lineCallout', 'Line callout']) }),
        prop(base, 'showLegendKey', 'Legend key', 'boolean'),
      ],
    },
    { id: 'format', label: 'Format', properties: styleProperties([...base, 'style'], { font: true, fill: true, stroke: true, padding: true, cornerRadius: true, text: true }) },
    { id: 'layout', label: 'Size and position', properties: [prop(base, 'layout', 'Manual layout', 'layoutOffsets', { help: 'Move: offset from the automatic position; size: % of the chart' })] },
  ];
}

/** Chart-family option keys of a chart type (from the plugin's `supportedOptions`). */
export function familyOptionPaths(type: string, registry: PluginRegistry = coreRegistry): string[] {
  const p = registry.get(type);
  return (p?.supportedOptions ?? []).filter((o) => o.startsWith('options.'));
}

function schemaAt(path: readonly string[]): JsonSchema | undefined {
  let s: JsonSchema | undefined = chartSpecSchema;
  for (const k of path) {
    const props = s?.['properties'] as Record<string, JsonSchema> | undefined;
    s = props?.[k];
    if (!s) return undefined;
  }
  return s;
}

/** Derives a property definition from a JSON Schema node (enum → select, number → number, colour-like keys …). */
export function propertyFromSchema(path: readonly string[], schema: JsonSchema | undefined): PropertyDef {
  const key = path[path.length - 1] ?? '';
  // A schema `title` (e.g. the 3-D options' "X rotation (°)") wins over the humanized key.
  const label = typeof schema?.['title'] === 'string' ? schema['title'] : humanize(key);
  const id = path.join('.');
  const base = { id, label, path: [...path] };
  if (!schema) return { ...base, control: 'json' };
  if (Array.isArray(schema['enum'])) return { ...base, control: 'select', options: opts(...(schema['enum'] as string[])) };
  const t = schema['type'];
  // Number-or-text values (axis values, "constant or field") edit as an axis value.
  const scalar = (n: JsonSchema): boolean => n['type'] === 'number' || n['type'] === 'string' || n['type'] === 'integer' || Array.isArray(n['enum']);
  if (Array.isArray(t) && t.every((x) => x === 'number' || x === 'string')) return { ...base, control: 'axisValue' };
  if (Array.isArray(schema['anyOf']) && (schema['anyOf'] as JsonSchema[]).every(scalar)) return { ...base, control: 'axisValue' };
  if (t === 'boolean') return { ...base, control: 'boolean' };
  if (t === 'number' || t === 'integer') {
    const min = (schema['minimum'] ?? schema['exclusiveMinimum']) as number | undefined;
    const max = schema['maximum'] as number | undefined;
    return { ...base, control: key === 'opacity' || key.endsWith('Opacity') ? 'opacity' : 'number', ...(min !== undefined ? { min } : {}), ...(max !== undefined ? { max } : {}), ...(t === 'integer' ? { step: 1 } : {}) };
  }
  if (t === 'string') return { ...base, control: /color$/i.test(key) ? 'color' : 'text' };
  if (t === 'array') {
    const it = schema['items'] as JsonSchema | undefined;
    if (it?.['type'] === 'number') return { ...base, control: 'numberList' };
    if (it?.['type'] === 'string') return { ...base, control: /colors$/i.test(key) ? 'palette' : 'stringList' };
  }
  return { ...base, control: 'json' };
}

function familyGroups(spec: ChartSpec, registry: PluginRegistry): PropertyGroup[] {
  const byKey = new Map<string, PropertyDef[]>();
  for (const p of familyOptionPaths(spec.type, registry)) {
    const parts = p.split('.');
    const key = parts[1] as string;
    const list = byKey.get(key) ?? [];
    if (parts.length === 2) {
      // Whole option object listed: expand every property of its schema.
      const s = schemaAt(['options', key]);
      for (const k of Object.keys((s?.['properties'] as Record<string, JsonSchema> | undefined) ?? {})) list.push(propertyFromSchema(['options', key, k], schemaAt(['options', key, k])));
    } else list.push(propertyFromSchema(parts, schemaAt(parts)));
    byKey.set(key, list);
  }
  return [...byKey.entries()].map(([key, properties]) => {
    const title = schemaAt(['options', key])?.['title'];
    return { id: `options.${key}`, label: typeof title === 'string' ? title : `${humanize(key)} options`, properties };
  });
}

/** The property groups of a selection (CU-01: every element has an inspector). */
export function propertySchemaFor(spec: ChartSpec, sel: ElementSelection, base: Path, registry: PluginRegistry = coreRegistry): PropertyGroup[] {
  switch (sel.element) {
    case 'chart': {
      const plugin = registry.get(spec.type);
      return [
        {
          id: 'type',
          label: 'Chart type',
          properties: [
            prop([], 'type', 'Chart type', 'select', { options: registry.list().map((p) => ({ value: p.id, label: p.label })) }),
            ...(plugin?.stackable ? [prop([], 'variant', 'Variant', 'select', { options: opts('standard', 'clustered', 'stacked', ['stacked100', '100 % stacked']) })] : []),
            prop([], 'emptyCells', 'Show empty cells as', 'select', { options: opts('gap', 'zero', ['connect', 'Connect data points with line']) }),
            prop([], 'switchRowColumn', 'Switch row/column', 'boolean'),
            prop([], ['sort', 'by'], 'Sort categories by', 'select', { options: opts('x', 'value', 'label') }),
            prop([], ['sort', 'order'], 'Sort order', 'select', { options: opts('ascending', 'descending') }),
            prop([], 'renderer', 'Renderer', 'select', { options: opts('auto', 'svg', 'canvas') }),
            prop([], 'sparkline', 'Compact (sparkline) mode', 'boolean'),
          ],
        },
        ...familyGroups(spec, registry),
        {
          id: 'a11y',
          label: 'Accessibility',
          properties: [
            prop(['accessibility'], 'title', 'Alt text title', 'text'),
            prop(['accessibility'], 'description', 'Alt text description', 'text'),
            prop(['accessibility'], 'distinctPatterns', "Don't rely on colour alone (patterns, dashes, marker shapes)", 'boolean', {
              help: 'Unset follows the app setting',
            }),
          ],
        },
      ];
    }
    case 'chartArea':
      return [
        { id: 'format', label: 'Chart area', properties: styleProperties(base, { fill: true, stroke: true, cornerRadius: true, shadow: true, glow: true, padding: true }) },
        { id: 'text', label: 'Text (all chart text)', properties: [prop(['style'], 'font', 'Font', 'font')] },
      ];
    case 'plotArea':
      return [
        { id: 'format', label: 'Plot area', properties: styleProperties(base, { fill: true, stroke: true, cornerRadius: true, shadow: true }) },
        { id: 'layout', label: 'Size and position', properties: [prop(['style'], 'plotAreaLayout', 'Inner plot area', 'layout', { help: 'The plot rectangle inside the axes, % of the chart area' })] },
      ];
    case 'theme':
      return [
        {
          id: 'theme',
          label: 'Theme',
          properties: [
            prop(base, 'theme', 'Theme', 'select', { options: opts('auto', 'light', 'dark') }),
            prop(base, 'palette', 'Palette', 'palette'),
            prop(base, 'font', 'Default font', 'font'),
          ],
        },
        { id: 'series', label: 'Defaults for every series', properties: styleProperties([...base, 'series'], { ...SHAPE, marker: true }) },
      ];
    case 'title':
    case 'subtitle':
      return titleGroups(base, true);
    case 'axisTitle':
      return titleGroups(base, false);
    case 'legend':
      return [
        {
          id: 'options',
          label: 'Legend options',
          properties: [
            prop(base, 'visible', 'Show legend', 'boolean'),
            prop(base, 'position', 'Position', 'select', { options: LEGEND_POS }),
            prop(base, 'x', 'Custom x', 'number', { min: 0, max: 1, step: 0.01, help: 'Fraction of the chart width' }),
            prop(base, 'y', 'Custom y', 'number', { min: 0, max: 1, step: 0.01 }),
            prop(base, 'overlay', 'Overlay on plot', 'boolean'),
            prop(base, 'reverse', 'Reverse order', 'boolean'),
            prop(base, 'title', 'Legend title', 'text'),
            prop(base, 'order', 'Entry order (keys)', 'stringList'),
            prop(base, 'hidden', 'Hidden entries (keys)', 'stringList'),
          ],
        },
        { id: 'format', label: 'Format', properties: styleProperties([...base, 'style'], { font: true, fill: true, stroke: true, cornerRadius: true, shadow: true, padding: true, text: true }) },
        { id: 'layout', label: 'Size and position', properties: [prop(base, 'layout', 'Manual layout', 'layout')] },
      ];
    case 'legendEntry':
      return [{ id: 'format', label: 'Legend entry text', properties: styleProperties(base, { font: true, text: true }) }];
    case 'axis':
      return axisGroups(base);
    case 'gridlines':
      return [{ id: 'gridlines', label: 'Gridlines', properties: [prop(base, 'visible', 'Show gridlines', 'boolean'), prop(base, 'style', 'Line', 'stroke')] }];
    case 'series':
      return seriesGroups(base, registry);
    case 'point':
      return [
        { id: 'format', label: 'Point format', properties: styleProperties([...base, 'style'], { ...SHAPE, marker: true }) },
        {
          id: 'point',
          label: 'Point options',
          properties: [
            prop(base, 'explosion', 'Point explosion', 'number', { min: 0, max: 400, unit: '%' }),
            prop(base, 'secondPlot', 'In second plot (pie of pie)', 'boolean'),
            prop(base, 'total', 'Set as total (waterfall)', 'boolean'),
          ],
        },
      ];
    case 'dataLabels':
      return dataLabelGroups(base);
    case 'dataTable':
      return [
        {
          id: 'options',
          label: 'Data table options',
          properties: [
            prop(base, 'visible', 'Show data table', 'boolean'),
            prop(base, 'showLegendKeys', 'Show legend keys', 'boolean'),
            prop(base, 'horizontalBorders', 'Horizontal borders', 'boolean'),
            prop(base, 'verticalBorders', 'Vertical borders', 'boolean'),
            prop(base, 'outline', 'Outline', 'boolean'),
            prop(base, 'numberFormat', 'Number format', 'text'),
          ],
        },
        { id: 'format', label: 'Format', properties: styleProperties([...base, 'style'], { font: true, fill: true, stroke: true }) },
      ];
    case 'trendline':
      return [
        {
          id: 'options',
          label: 'Trendline options',
          properties: [
            prop(base, 'type', 'Type', 'select', { options: opts('linear', 'exponential', 'logarithmic', 'polynomial', 'power', ['movingAverage', 'Moving average']) }),
            prop(base, 'order', 'Order', 'number', { min: 2, max: 6, step: 1 }),
            prop(base, 'period', 'Period', 'number', { min: 2, step: 1 }),
            prop(base, 'forward', 'Forecast forward', 'number', { min: 0 }),
            prop(base, 'backward', 'Forecast backward', 'number', { min: 0 }),
            prop(base, 'intercept', 'Set intercept', 'number'),
            prop(base, 'showEquation', 'Display equation', 'boolean'),
            prop(base, 'showRSquared', 'Display R²', 'boolean'),
            prop(base, 'name', 'Name', 'text'),
            prop(base, 'legend', 'Show in legend', 'boolean'),
          ],
        },
        { id: 'format', label: 'Format', properties: styleProperties([...base, 'style'], { stroke: true, font: true }) },
      ];
    case 'errorBars':
      return [
        {
          id: 'options',
          label: 'Error bar options',
          properties: [
            prop(base, 'type', 'Amount', 'select', { options: opts(['fixed', 'Fixed value'], 'percentage', ['stdev', 'Standard deviation'], ['stderr', 'Standard error'], 'custom') }),
            prop(base, 'value', 'Value', 'number', { min: 0 }),
            prop(base, 'plusField', 'Plus field (custom)', 'text'),
            prop(base, 'minusField', 'Minus field (custom)', 'text'),
            prop(base, 'direction', 'Direction', 'select', { options: opts('both', 'plus', 'minus') }),
            prop(base, 'endStyle', 'End style', 'select', { options: opts('cap', ['noCap', 'No cap']) }),
            prop(base, 'capWidth', 'Cap width', 'number', { min: 0, unit: 'px' }),
            prop(base, 'center', 'Standard deviation centred on', 'select', { options: opts(['mean', 'Series mean (Excel)'], ['point', 'Each point']) }),
          ],
        },
        { id: 'format', label: 'Format', properties: styleProperties([...base, 'style'], { stroke: true }) },
      ];
    case 'upDownBars':
      return [
        {
          id: 'options',
          label: 'Up/down bars',
          properties: [prop(base, 'visible', 'Show up/down bars', 'boolean'), prop(base, 'gapWidth', 'Gap width', 'number', { min: 0, max: 500, unit: '%' })],
        },
        { id: 'up', label: 'Up bars', properties: styleProperties([...base, 'up'], { fill: true, stroke: true }) },
        { id: 'down', label: 'Down bars', properties: styleProperties([...base, 'down'], { fill: true, stroke: true }) },
      ];
    case 'highLowLines':
    case 'dropLines':
    case 'seriesLines':
      return [{ id: 'lines', label: selLabel(sel.element), properties: [prop(base, 'visible', 'Visible', 'boolean'), prop(base, 'style', 'Line', 'stroke')] }];
    case 'referenceLine':
      return [
        {
          id: 'options',
          label: 'Reference line',
          properties: [
            prop(base, 'axis', 'Axis', 'select', { options: opts('x', 'y', 'x2', 'y2') }),
            prop(base, 'value', 'Value', 'axisValue', { help: 'Number, category, ISO date or ISO week' }),
            prop(base, ['label', 'text'], 'Label', 'text'),
            prop(base, ['label', 'position'], 'Label position', 'select', { options: opts('start', 'center', 'end') }),
            prop(base, 'layer', 'Layer', 'select', { options: opts('above', 'below') }),
          ],
        },
        { id: 'format', label: 'Format', properties: styleProperties([...base, 'style'], { stroke: true, font: true }) },
      ];
    case 'referenceBand':
      return [
        {
          id: 'options',
          label: 'Reference band',
          properties: [
            prop(base, 'axis', 'Axis', 'select', { options: opts('x', 'y', 'x2', 'y2') }),
            prop(base, 'from', 'From', 'axisValue'),
            prop(base, 'to', 'To', 'axisValue'),
            prop(base, ['label', 'text'], 'Label', 'text'),
            prop(base, 'layer', 'Layer', 'select', { options: opts('above', 'below') }),
          ],
        },
        { id: 'format', label: 'Format', properties: styleProperties([...base, 'style'], { fill: true, stroke: true, opacity: true }) },
      ];
    case 'annotation':
      return [
        {
          id: 'options',
          label: 'Annotation',
          properties: [
            prop(base, 'kind', 'Kind', 'select', { options: opts('text', 'callout', 'arrow', 'marker') }),
            prop(base, 'text', 'Text', 'text'),
            prop(base, 'dx', 'Offset x', 'number', { unit: 'px' }),
            prop(base, 'dy', 'Offset y', 'number', { unit: 'px' }),
          ],
        },
        { id: 'format', label: 'Format', properties: styleProperties([...base, 'style'], { font: true, fill: true, stroke: true, marker: true, cornerRadius: true, padding: true }) },
      ];
  }
}

function selLabel(e: string): string {
  return e === 'highLowLines' ? 'High-low lines' : e === 'dropLines' ? 'Drop lines' : 'Series lines';
}

/** Every element type with at least one property (used by the "every element has an inspector" test). */
export const INSPECTABLE_ELEMENTS: readonly ElementSelection['element'][] = [
  'chart',
  'chartArea',
  'plotArea',
  'title',
  'subtitle',
  'legend',
  'axis',
  'axisTitle',
  'gridlines',
  'series',
  'point',
  'dataLabels',
  'dataTable',
  'trendline',
  'errorBars',
  'upDownBars',
  'highLowLines',
  'dropLines',
  'seriesLines',
  'referenceLine',
  'referenceBand',
  'annotation',
  'theme',
  'legendEntry',
];
