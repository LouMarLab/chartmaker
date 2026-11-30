/**
 * Property editors: small, labelled, keyboard-operable controls for every `ControlKind` (fill, stroke, marker,
 * font, shadow, glow, spacing, opacity, colours, numbers, selects, lists, JSON). Each editor is controlled:
 * `value` in, `onChange(next)` out (`undefined` = reset to the inherited/default value).
 *
 * @packageDocumentation
 */
import { useId, useState } from 'react';
import type { ReactElement } from 'react';
import type {
  ArrowSpec,
  DashSpec,
  FillSpec,
  FontSpec,
  GlowSpec,
  GradientStop,
  MarkerSpec,
  PatternName,
  ShadowSpec,
  SpacingSpec,
  StrokeSpec,
} from '@chartmaker/contracts';
import { EXCEL_PATTERNS } from '@chartmaker/chart-engine';
import type { ControlOption, PropertyDef } from './schema.js';
import { PaletteEditor } from './palette.js';

/** Props shared by every editor. */
export interface EditorProps<T> {
  label: string;
  value: T | undefined;
  onChange(next: T | undefined): void;
}

const row = { display: 'flex', gap: 6, alignItems: 'center', flexWrap: 'wrap' as const, margin: '2px 0' };

/** Text input. */
export function TextField({ label, value, onChange, placeholder }: EditorProps<string> & { placeholder?: string }): ReactElement {
  const id = useId();
  return (
    <div style={row}>
      <label htmlFor={id}>{label}</label>
      <input id={id} type="text" value={value ?? ''} placeholder={placeholder} onChange={(e) => onChange(e.target.value === '' ? undefined : e.target.value)} />
    </div>
  );
}

/** Number input (empty = default). */
export function NumberField({ label, value, onChange, min, max, step, unit, placeholder }: EditorProps<number> & { min?: number; max?: number; step?: number; unit?: string; placeholder?: string }): ReactElement {
  const id = useId();
  return (
    <div style={row}>
      <label htmlFor={id}>{label}</label>
      <input
        id={id}
        type="number"
        value={value ?? ''}
        min={min}
        max={max}
        step={step ?? 'any'}
        placeholder={placeholder}
        onChange={(e) => {
          const v = e.target.value;
          if (v === '') return onChange(undefined);
          const n = Number(v);
          if (Number.isFinite(n)) onChange(n);
        }}
      />
      {unit ? <span aria-hidden="true">{unit}</span> : null}
    </div>
  );
}

/** Axis value (number, category, ISO date/week, `min`/`max`). */
export function AxisValueField({ label, value, onChange, placeholder }: EditorProps<string | number> & { placeholder?: string }): ReactElement {
  const id = useId();
  return (
    <div style={row}>
      <label htmlFor={id}>{label}</label>
      <input
        id={id}
        type="text"
        value={value === undefined || value === null ? '' : String(value)}
        placeholder={placeholder}
        onChange={(e) => {
          const v = e.target.value.trim();
          if (v === '') return onChange(undefined);
          onChange(/^-?\d+(\.\d+)?(e-?\d+)?$/i.test(v) ? Number(v) : v);
        }}
      />
    </div>
  );
}

/** Checkbox. */
export function BooleanField({ label, value, onChange }: EditorProps<boolean>): ReactElement {
  const id = useId();
  return (
    <div style={row}>
      <input id={id} type="checkbox" checked={value === true} onChange={(e) => onChange(e.target.checked)} />
      <label htmlFor={id}>{label}</label>
    </div>
  );
}

/** Select with a "Default" entry that resets the value. */
export function SelectField({ label, value, onChange, options, allowDefault = true }: EditorProps<string> & { options: ControlOption[]; allowDefault?: boolean }): ReactElement {
  const id = useId();
  return (
    <div style={row}>
      <label htmlFor={id}>{label}</label>
      <select id={id} value={value ?? ''} onChange={(e) => onChange(e.target.value === '' ? undefined : e.target.value)}>
        {allowDefault ? <option value="">Default</option> : null}
        {options.map((o) => (
          <option key={o.value} value={o.value}>
            {o.label}
          </option>
        ))}
      </select>
    </div>
  );
}

/** A group of checkboxes (e.g. data label contents). */
export function MultiSelectField({ label, value, onChange, options }: EditorProps<string[]> & { options: ControlOption[] }): ReactElement {
  const current = value ?? [];
  return (
    <fieldset style={{ border: 'none', padding: 0, margin: '2px 0' }}>
      <legend>{label}</legend>
      {options.map((o) => (
        <BooleanField
          key={o.value}
          label={o.label}
          value={current.includes(o.value)}
          onChange={(on) => {
            const next = on ? [...current.filter((v) => v !== o.value), o.value] : current.filter((v) => v !== o.value);
            onChange(next.length ? next : undefined);
          }}
        />
      ))}
    </fieldset>
  );
}

/** Colour: native picker plus a text field for any CSS colour; a reset button. */
export function ColorField({ label, value, onChange }: EditorProps<string>): ReactElement {
  const id = useId();
  const hex = value && /^#[0-9a-f]{6}$/i.test(value) ? value : '#000000';
  return (
    <div style={row}>
      <label htmlFor={id}>{label}</label>
      <input id={id} type="color" value={hex} onChange={(e) => onChange(e.target.value)} />
      <input aria-label={`${label} (CSS colour)`} type="text" size={9} value={value ?? ''} onChange={(e) => onChange(e.target.value === '' ? undefined : e.target.value)} />
      {value !== undefined ? (
        <button type="button" aria-label={`Reset ${label}`} onClick={() => onChange(undefined)}>
          Reset
        </button>
      ) : null}
    </div>
  );
}

/** Opacity slider 0..1. */
export function OpacityField({ label, value, onChange }: EditorProps<number>): ReactElement {
  const id = useId();
  return (
    <div style={row}>
      <label htmlFor={id}>{label}</label>
      <input id={id} type="range" min={0} max={1} step={0.05} value={value ?? 1} onChange={(e) => onChange(Number(e.target.value))} aria-valuetext={`${Math.round((value ?? 1) * 100)} %`} />
      <output htmlFor={id}>{Math.round((value ?? 1) * 100)} %</output>
    </div>
  );
}

const PATTERNS: PatternName[] = ['diagonal', 'diagonalReverse', 'crosshatch', 'horizontal', 'vertical', 'grid', 'dots', ...(Object.keys(EXCEL_PATTERNS) as PatternName[])];

/** Fill editor (CU-02, FO-01..09): none, solid, linear or radial gradient with stops, pattern. */
export function FillEditor({ label, value, onChange }: EditorProps<FillSpec>): ReactElement {
  const kind = value === undefined ? '' : typeof value === 'string' ? (value === 'none' ? 'none' : 'solid') : value.type;
  const solidColor = typeof value === 'string' ? value : value && value.type === 'solid' ? value.color : '#4472C4';
  const stops: GradientStop[] = value && typeof value === 'object' && (value.type === 'linear' || value.type === 'radial') ? value.stops : [{ offset: 0, color: solidColor }, { offset: 1, color: '#ffffff' }];
  const setKind = (k: string | undefined): void => {
    switch (k) {
      case 'none':
        return onChange({ type: 'none' });
      case 'solid':
        return onChange({ type: 'solid', color: solidColor });
      case 'linear':
        return onChange({ type: 'linear', angle: 90, stops });
      case 'radial':
        return onChange({ type: 'radial', stops });
      case 'pattern':
        return onChange({ type: 'pattern', pattern: 'diagonal', foreground: solidColor, background: '#ffffff' });
      default:
        return onChange(undefined);
    }
  };
  const obj = typeof value === 'object' ? value : undefined;
  return (
    <fieldset>
      <legend>{label}</legend>
      <SelectField label="Fill type" value={kind || undefined} onChange={setKind} options={[{ value: 'none', label: 'No fill' }, { value: 'solid', label: 'Solid' }, { value: 'linear', label: 'Linear gradient' }, { value: 'radial', label: 'Radial gradient' }, { value: 'pattern', label: 'Pattern' }]} />
      {kind === 'solid' ? (
        <>
          <ColorField label="Colour" value={solidColor} onChange={(c) => onChange(c === undefined ? undefined : { type: 'solid', color: c, ...(obj?.type === 'solid' && obj.opacity !== undefined ? { opacity: obj.opacity } : {}) })} />
          <OpacityField label="Fill opacity" value={obj?.type === 'solid' ? obj.opacity : undefined} onChange={(o) => onChange({ type: 'solid', color: solidColor, ...(o !== undefined ? { opacity: o } : {}) })} />
        </>
      ) : null}
      {obj && (obj.type === 'linear' || obj.type === 'radial') ? (
        <>
          {obj.type === 'linear' ? <NumberField label="Angle" unit="°" min={0} max={360} value={obj.angle} onChange={(a) => onChange({ ...obj, ...(a !== undefined ? { angle: a } : {}) })} /> : null}
          {obj.type === 'radial' ? (
            <>
              <NumberField label="Centre x" min={0} max={1} step={0.05} value={obj.cx} onChange={(v) => onChange({ ...obj, cx: v ?? 0.5 })} />
              <NumberField label="Centre y" min={0} max={1} step={0.05} value={obj.cy} onChange={(v) => onChange({ ...obj, cy: v ?? 0.5 })} />
              <NumberField label="Radius" min={0} max={1} step={0.05} value={obj.r} onChange={(v) => onChange({ ...obj, r: v ?? 0.5 })} />
            </>
          ) : null}
          <ol aria-label="Gradient stops">
            {obj.stops.map((st, i) => (
              <li key={i}>
                <ColorField label={`Stop ${i + 1} colour`} value={st.color} onChange={(c) => onChange({ ...obj, stops: obj.stops.map((x, j) => (j === i ? { ...x, color: c ?? x.color } : x)) })} />
                <NumberField label={`Stop ${i + 1} position`} min={0} max={1} step={0.05} value={st.offset} onChange={(o) => onChange({ ...obj, stops: obj.stops.map((x, j) => (j === i ? { ...x, offset: o ?? 0 } : x)) })} />
                {obj.stops.length > 2 ? (
                  <button type="button" onClick={() => onChange({ ...obj, stops: obj.stops.filter((_, j) => j !== i) })}>
                    Remove stop {i + 1}
                  </button>
                ) : null}
              </li>
            ))}
          </ol>
          {obj.stops.length < 10 ? (
            <button type="button" onClick={() => onChange({ ...obj, stops: [...obj.stops, { offset: 1, color: obj.stops[obj.stops.length - 1]?.color ?? '#ffffff' }] })}>
              Add stop
            </button>
          ) : null}
        </>
      ) : null}
      {obj?.type === 'pattern' ? (
        <>
          <SelectField label="Pattern" allowDefault={false} value={obj.pattern} options={PATTERNS.map((p) => ({ value: p, label: p }))} onChange={(p) => onChange({ ...obj, pattern: (p ?? 'diagonal') as PatternName })} />
          <ColorField label="Foreground" value={obj.foreground} onChange={(c) => onChange({ ...obj, foreground: c ?? '#000000' })} />
          <ColorField label="Background" value={obj.background} onChange={(c) => onChange(c === undefined ? (({ background: _b, ...rest }) => rest)(obj) : { ...obj, background: c })} />
          <NumberField label="Tile size" unit="px" min={4} max={64} value={obj.size} onChange={(v) => onChange(v === undefined ? (({ size: _s, ...rest }) => rest)(obj) : { ...obj, size: v })} />
        </>
      ) : null}
    </fieldset>
  );
}

const DASHES: ControlOption[] = ['solid', 'dot', 'dash', 'dashDot', 'longDash', 'longDashDot'].map((d) => ({ value: d, label: d }));
const ARROWS: ControlOption[] = ['none', 'arrow', 'open', 'stealth', 'diamond', 'oval'].map((d) => ({ value: d, label: d }));

function patch<T extends object>(value: T | undefined, key: keyof T, v: unknown): T | undefined {
  const next = { ...(value ?? {}) } as Record<string, unknown>;
  if (v === undefined) delete next[key as string];
  else next[key as string] = v;
  return Object.keys(next).length ? (next as T) : undefined;
}

/** Stroke editor (CU-03, FO-20..28): colour, width, dash, cap, join, opacity, arrow heads. */
export function StrokeEditor({ label, value, onChange }: EditorProps<StrokeSpec>): ReactElement {
  const set = (k: keyof StrokeSpec, v: unknown): void => onChange(patch(value, k, v));
  const custom = Array.isArray(value?.dash);
  return (
    <fieldset>
      <legend>{label}</legend>
      <BooleanField label="Show line" value={value?.visible !== false} onChange={(on) => set('visible', on ? undefined : false)} />
      <ColorField label="Line colour" value={value?.color} onChange={(c) => set('color', c)} />
      <NumberField label="Width" unit="px" min={0} max={20} step={0.25} value={value?.width} onChange={(w) => set('width', w)} />
      <SelectField label="Dash" value={custom ? 'custom' : (value?.dash as string | undefined)} options={[...DASHES, { value: 'custom', label: 'custom' }]} onChange={(d) => set('dash', d === 'custom' ? [6, 3] : (d as DashSpec | undefined))} />
      {custom ? <ListField label="Dash pattern (px)" numeric value={value?.dash as number[]} onChange={(d) => set('dash', d)} /> : null}
      <SelectField label="Cap" value={value?.cap} options={['butt', 'round', 'square'].map((c) => ({ value: c, label: c }))} onChange={(c) => set('cap', c)} />
      <SelectField label="Join" value={value?.join} options={['miter', 'round', 'bevel'].map((c) => ({ value: c, label: c }))} onChange={(c) => set('join', c)} />
      <OpacityField label="Line opacity" value={value?.opacity} onChange={(o) => set('opacity', o)} />
      <SelectField label="Begin arrow" value={value?.startArrow?.type} options={ARROWS} onChange={(t) => set('startArrow', t ? ({ ...value?.startArrow, type: t } as ArrowSpec) : undefined)} />
      <SelectField label="End arrow" value={value?.endArrow?.type} options={ARROWS} onChange={(t) => set('endArrow', t ? ({ ...value?.endArrow, type: t } as ArrowSpec) : undefined)} />
    </fieldset>
  );
}

const SHAPES: ControlOption[] = ['none', 'auto', 'circle', 'square', 'diamond', 'triangle', 'triangleDown', 'x', 'plus', 'star', 'dash'].map((s) => ({ value: s, label: s }));

/** Marker editor (CU-04): shape, size, fill, outline. */
export function MarkerEditor({ label, value, onChange }: EditorProps<MarkerSpec>): ReactElement {
  const set = (k: keyof MarkerSpec, v: unknown): void => onChange(patch(value, k, v));
  return (
    <fieldset>
      <legend>{label}</legend>
      <SelectField label="Shape" value={value?.shape} options={SHAPES} onChange={(s) => set('shape', s)} />
      <NumberField label="Size" unit="px" min={2} max={72} value={value?.size} onChange={(s) => set('size', s)} />
      <ColorField label="Marker fill" value={typeof value?.fill === 'string' ? value.fill : undefined} onChange={(c) => set('fill', c)} />
      <ColorField label="Marker outline" value={value?.stroke?.color} onChange={(c) => set('stroke', patch(value?.stroke, 'color', c))} />
      <NumberField label="Outline width" unit="px" min={0} max={10} step={0.25} value={value?.stroke?.width} onChange={(w) => set('stroke', patch(value?.stroke, 'width', w))} />
    </fieldset>
  );
}

/** Bundled font families (Inter is bundled and measured; the others fall back to Inter metrics). */
export const FONT_FAMILIES = ['Inter', 'system-ui', 'Arial', 'Calibri', 'Aptos'];

/** Font editor (CU-05, FO-60..62). */
export function FontEditor({ label, value, onChange }: EditorProps<FontSpec>): ReactElement {
  const set = (k: keyof FontSpec, v: unknown): void => onChange(patch(value, k, v));
  return (
    <fieldset>
      <legend>{label}</legend>
      <SelectField label="Family" value={value?.family} options={FONT_FAMILIES.map((f) => ({ value: f, label: f }))} onChange={(f) => set('family', f)} />
      <NumberField label="Size" unit="px" min={4} max={96} step={0.5} value={value?.size} onChange={(s) => set('size', s)} />
      <SelectField label="Weight" value={value?.weight === undefined ? undefined : String(value.weight)} options={['300', '400', '500', '600', '700', '800'].map((w) => ({ value: w, label: w }))} onChange={(w) => set('weight', w === undefined ? undefined : Number(w))} />
      <ColorField label="Text colour" value={value?.color} onChange={(c) => set('color', c)} />
      <BooleanField label="Italic" value={value?.style === 'italic'} onChange={(on) => set('style', on ? 'italic' : undefined)} />
      <BooleanField label="Tabular figures" value={value?.tabularNumbers} onChange={(on) => set('tabularNumbers', on || undefined)} />
    </fieldset>
  );
}

/** Drop-shadow editor (CU-08). */
export function ShadowEditor({ label, value, onChange }: EditorProps<ShadowSpec>): ReactElement {
  const set = (k: keyof ShadowSpec, v: unknown): void => onChange(patch(value ?? {}, k, v) ?? {});
  return (
    <fieldset>
      <legend>{label}</legend>
      <BooleanField label={`Enable ${label.toLowerCase()}`} value={value !== undefined} onChange={(on) => onChange(on ? { dx: 0, dy: 2, blur: 4, opacity: 0.25 } : undefined)} />
      {value ? (
        <>
          <ColorField label="Shadow colour" value={value.color} onChange={(c) => set('color', c)} />
          <NumberField label="Offset x" unit="px" value={value.dx} onChange={(v) => set('dx', v)} />
          <NumberField label="Offset y" unit="px" value={value.dy} onChange={(v) => set('dy', v)} />
          <NumberField label="Blur" unit="px" min={0} value={value.blur} onChange={(v) => set('blur', v)} />
          <OpacityField label="Shadow opacity" value={value.opacity} onChange={(v) => set('opacity', v)} />
        </>
      ) : null}
    </fieldset>
  );
}

/** Glow editor (FO-44 approximation). */
export function GlowEditor({ label, value, onChange }: EditorProps<GlowSpec>): ReactElement {
  const set = (k: keyof GlowSpec, v: unknown): void => onChange(patch(value ?? {}, k, v) ?? {});
  return (
    <fieldset>
      <legend>{label}</legend>
      <BooleanField label={`Enable ${label.toLowerCase()}`} value={value !== undefined} onChange={(on) => onChange(on ? { size: 6, opacity: 0.6 } : undefined)} />
      {value ? (
        <>
          <ColorField label="Glow colour" value={value.color} onChange={(c) => set('color', c)} />
          <NumberField label="Glow size" unit="px" min={0} max={40} value={value.size} onChange={(v) => set('size', v)} />
          <OpacityField label="Glow opacity" value={value.opacity} onChange={(v) => set('opacity', v)} />
        </>
      ) : null}
    </fieldset>
  );
}

/** Padding / margin editor (CU-09): one value or per side. */
export function SpacingEditor({ label, value, onChange }: EditorProps<SpacingSpec>): ReactElement {
  const perSide = typeof value === 'object';
  const sides = ['top', 'right', 'bottom', 'left'] as const;
  return (
    <fieldset>
      <legend>{label}</legend>
      <BooleanField label="Per side" value={perSide} onChange={(on) => onChange(on ? { top: typeof value === 'number' ? value : 0, right: typeof value === 'number' ? value : 0, bottom: typeof value === 'number' ? value : 0, left: typeof value === 'number' ? value : 0 } : typeof value === 'object' ? value.top : value)} />
      {perSide
        ? sides.map((s) => <NumberField key={s} label={`${label} ${s}`} unit="px" min={0} value={(value as Exclude<SpacingSpec, number>)[s]} onChange={(v) => onChange({ ...(value as object), [s]: v })} />)
        : <NumberField label={`${label} (all sides)`} unit="px" min={0} value={value as number | undefined} onChange={(v) => onChange(v)} />}
    </fieldset>
  );
}

/** Comma-separated list of numbers or strings. */
export function ListField({ label, value, onChange, numeric }: EditorProps<(number | string)[]> & { numeric?: boolean }): ReactElement {
  const id = useId();
  const [text, setText] = useState((value ?? []).join(', '));
  return (
    <div style={row}>
      <label htmlFor={id}>{label}</label>
      <input
        id={id}
        type="text"
        value={text}
        onChange={(e) => {
          setText(e.target.value);
          const items = e.target.value.split(',').map((x) => x.trim()).filter(Boolean);
          const parsed = numeric ? items.map(Number).filter(Number.isFinite) : items;
          onChange(parsed.length ? parsed : undefined);
        }}
      />
    </div>
  );
}

/** Raw JSON editor for complex options; applied when valid. */
export function JsonField({ label, value, onChange }: EditorProps<unknown>): ReactElement {
  const id = useId();
  const [text, setText] = useState(value === undefined ? '' : JSON.stringify(value));
  const [error, setError] = useState<string | null>(null);
  return (
    <div style={row}>
      <label htmlFor={id}>{label}</label>
      <textarea
        id={id}
        rows={2}
        value={text}
        aria-invalid={error !== null}
        aria-describedby={error ? `${id}-err` : undefined}
        onChange={(e) => {
          setText(e.target.value);
          if (e.target.value.trim() === '') {
            setError(null);
            return onChange(undefined);
          }
          try {
            onChange(JSON.parse(e.target.value));
            setError(null);
          } catch {
            setError('Not valid JSON');
          }
        }}
      />
      {error ? (
        <span id={`${id}-err`} role="alert">
          {error}
        </span>
      ) : null}
    </div>
  );
}

/** Renders the editor for a property definition. */
export function PropertyEditor({ def, value, onChange, background }: { def: PropertyDef; value: unknown; onChange(next: unknown): void; background: string }): ReactElement {
  const common = { label: def.label };
  switch (def.control) {
    case 'text':
      return <TextField {...common} value={value as string | undefined} onChange={onChange} {...(def.placeholder ? { placeholder: def.placeholder } : {})} />;
    case 'number':
      return <NumberField {...common} value={typeof value === 'number' ? value : undefined} onChange={onChange} min={def.min} max={def.max} step={def.step} unit={def.unit} placeholder={def.placeholder} />;
    case 'boolean':
      return <BooleanField {...common} value={value as boolean | undefined} onChange={onChange} />;
    case 'select':
      return <SelectField {...common} value={value === undefined ? undefined : String(value)} options={def.options ?? []} onChange={onChange} />;
    case 'multiSelect':
      return <MultiSelectField {...common} value={value as string[] | undefined} options={def.options ?? []} onChange={onChange} />;
    case 'color':
      return <ColorField {...common} value={value as string | undefined} onChange={onChange} />;
    case 'opacity':
      return <OpacityField {...common} value={value as number | undefined} onChange={onChange} />;
    case 'fill':
      return <FillEditor {...common} value={value as FillSpec | undefined} onChange={onChange} />;
    case 'stroke':
      return <StrokeEditor {...common} value={value as StrokeSpec | undefined} onChange={onChange} />;
    case 'marker':
      return <MarkerEditor {...common} value={value as MarkerSpec | undefined} onChange={onChange} />;
    case 'font':
      return <FontEditor {...common} value={value as FontSpec | undefined} onChange={onChange} />;
    case 'shadow':
      return <ShadowEditor {...common} value={value as ShadowSpec | undefined} onChange={onChange} />;
    case 'glow':
      return <GlowEditor {...common} value={value as GlowSpec | undefined} onChange={onChange} />;
    case 'spacing':
      return <SpacingEditor {...common} value={value as SpacingSpec | undefined} onChange={onChange} />;
    case 'axisValue':
      return <AxisValueField {...common} value={value as string | number | undefined} onChange={onChange} placeholder={def.placeholder} />;
    case 'numberList':
      return <ListField {...common} numeric value={value as number[] | undefined} onChange={onChange} />;
    case 'stringList':
      return <ListField {...common} value={value as string[] | undefined} onChange={onChange} />;
    case 'palette':
      return <PaletteEditor {...common} value={value as string | string[] | undefined} onChange={onChange} background={background} />;
    default:
      return <JsonField {...common} value={value} onChange={onChange} />;
  }
}
