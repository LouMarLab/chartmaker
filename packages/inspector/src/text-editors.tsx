/**
 * Editors for the Excel-parity text features (stream H1): font effects (FO-63/64/67), text options (text fill and
 * outline, effects, text box: FO-65/66/68/69, EL-79), manual layout (position and size with lock aspect, EL-05,
 * EL-106, FO-75) and rich-text runs (EL-03). Every label is unique within an element's inspector, so the controls
 * stay addressable by their accessible names.
 *
 * @packageDocumentation
 */
import type { ReactElement } from 'react';
import type { FillSpec, FontSpec, ManualLayoutSpec, TextOptionsSpec, TextRunSpec, UnderlineStyle } from '@chartmaker/contracts';
import { BooleanField, ColorField, NumberField, OpacityField, PropertyEditor, SelectField, TextField } from './editors.js';
import type { EditorProps } from './editors.js';
import type { ControlOption, PropertyDef } from './schema.js';

const o = (...values: (string | [string, string])[]): ControlOption[] => values.map((v) => (Array.isArray(v) ? { value: v[0], label: v[1] } : { value: v, label: v }));

/** Excel's underline styles (FO-63). */
export const UNDERLINE_OPTIONS: ControlOption[] = o(
  ['none', 'None'],
  ['single', 'Single'],
  ['words', 'Words only'],
  ['double', 'Double'],
  ['heavy', 'Heavy'],
  ['dotted', 'Dotted'],
  ['dottedHeavy', 'Dotted heavy'],
  ['dash', 'Dash'],
  ['dashHeavy', 'Dash heavy'],
  ['dashLong', 'Long dash'],
  ['dashLongHeavy', 'Long dash heavy'],
  ['dotDash', 'Dot dash'],
  ['dotDashHeavy', 'Dot dash heavy'],
  ['dotDotDash', 'Dot dot dash'],
  ['dotDotDashHeavy', 'Dot dot dash heavy'],
  ['wavy', 'Wavy'],
  ['wavyHeavy', 'Wavy heavy'],
  ['wavyDouble', 'Wavy double'],
);

function patch<T extends object>(value: T | undefined, key: keyof T, v: unknown): T | undefined {
  const next = { ...(value ?? {}) } as Record<string, unknown>;
  if (v === undefined) delete next[key as string];
  else next[key as string] = v;
  return Object.keys(next).length ? (next as T) : undefined;
}

/** Font effects (FO-63, FO-64, FO-67): underline, strikethrough, super/subscript, caps, character spacing. */
export function FontEffectsFields({ value, onChange }: { value: FontSpec | undefined; onChange(next: FontSpec | undefined): void }): ReactElement {
  const set = (k: keyof FontSpec, v: unknown): void => onChange(patch(value, k, v));
  const shift = value?.baselineShift;
  const preset = shift === undefined || shift === 0 ? 'none' : shift > 0 ? 'superscript' : 'subscript';
  return (
    <>
      <SelectField label="Underline" value={value?.underline} options={UNDERLINE_OPTIONS} onChange={(u) => set('underline', u as UnderlineStyle | undefined)} />
      {value?.underline && value.underline !== 'none' ? <ColorField label="Underline colour" value={value.underlineColor} onChange={(c) => set('underlineColor', c)} /> : null}
      <SelectField label="Strikethrough" value={value?.strike} options={o(['none', 'None'], ['single', 'Strikethrough'], ['double', 'Double strikethrough'])} onChange={(v) => set('strike', v)} />
      <SelectField
        label="Superscript / subscript"
        value={preset === 'none' ? undefined : preset}
        options={o(['superscript', 'Superscript (+30 %)'], ['subscript', 'Subscript (−25 %)'])}
        onChange={(v) => set('baselineShift', v === 'superscript' ? 30 : v === 'subscript' ? -25 : undefined)}
      />
      {preset !== 'none' ? <NumberField label="Offset" unit="%" min={-100} max={100} value={shift} onChange={(v) => set('baselineShift', v)} /> : null}
      <SelectField label="Caps" value={value?.caps} options={o(['none', 'None'], ['small', 'Small caps'], ['all', 'All caps'])} onChange={(v) => set('caps', v)} />
      <NumberField label="Character spacing" unit="px" min={-20} max={100} step={0.1} value={value?.letterSpacing} placeholder="Normal" onChange={(v) => set('letterSpacing', v)} />
      <NumberField label="Kerning for fonts from" unit="px" min={0} max={96} value={value?.kerningMin} placeholder="Off" onChange={(v) => set('kerningMin', v)} />
    </>
  );
}

function textFillKind(f: FillSpec | undefined): string | undefined {
  if (f === undefined) return undefined;
  if (typeof f === 'string') return f === 'none' ? 'none' : 'solid';
  return f.type === 'linear' || f.type === 'radial' ? 'gradient' : f.type === 'none' ? 'none' : 'solid';
}

function solidColor(f: FillSpec | undefined): string | undefined {
  if (typeof f === 'string') return f;
  if (f?.type === 'solid') return f.color;
  if (f?.type === 'linear' || f?.type === 'radial') return f.stops[0]?.color;
  return undefined;
}

/** Text options editor (FO-65…FO-69, EL-79). */
export function TextOptionsEditor({ label, value, onChange }: EditorProps<TextOptionsSpec>): ReactElement {
  const set = (k: keyof TextOptionsSpec, v: unknown): void => onChange(patch(value, k, v));
  const fill = value?.fill;
  const kind = textFillKind(fill);
  const grad = fill && typeof fill === 'object' && fill.type === 'linear' ? fill : undefined;
  return (
    <fieldset>
      <legend>{label}</legend>
      <SelectField
        label="Text fill"
        value={kind}
        options={o(['none', 'No fill'], ['solid', 'Solid'], ['gradient', 'Gradient'])}
        onChange={(k) => {
          const c = solidColor(fill) ?? '#1F4E79';
          set('fill', k === 'none' ? { type: 'none' } : k === 'solid' ? { type: 'solid', color: c } : k === 'gradient' ? { type: 'linear', angle: 0, stops: [{ offset: 0, color: c }, { offset: 1, color: '#C00000' }] } : undefined);
        }}
      />
      {kind === 'solid' ? <ColorField label="Text fill colour" value={solidColor(fill)} onChange={(c) => set('fill', c === undefined ? undefined : { type: 'solid', color: c })} /> : null}
      {grad ? (
        <>
          <ColorField label="Gradient start colour" value={grad.stops[0]?.color} onChange={(c) => set('fill', { ...grad, stops: [{ offset: 0, color: c ?? '#000000' }, ...grad.stops.slice(1)] })} />
          <ColorField label="Gradient end colour" value={grad.stops[grad.stops.length - 1]?.color} onChange={(c) => set('fill', { ...grad, stops: [...grad.stops.slice(0, -1), { offset: 1, color: c ?? '#000000' }] })} />
          <NumberField label="Gradient angle" unit="°" min={0} max={360} value={grad.angle} onChange={(a) => set('fill', { ...grad, ...(a !== undefined ? { angle: a } : {}) })} />
        </>
      ) : null}
      <BooleanField label="Text outline" value={value?.outline !== undefined} onChange={(on) => set('outline', on ? { color: '#000000', width: 0.75 } : undefined)} />
      {value?.outline ? (
        <>
          <ColorField label="Outline colour" value={value.outline.color} onChange={(c) => set('outline', { ...value.outline, ...(c ? { color: c } : {}) })} />
          <NumberField label="Outline width" unit="px" min={0} max={10} step={0.25} value={value.outline.width} onChange={(w) => set('outline', { ...value.outline, ...(w !== undefined ? { width: w } : {}) })} />
        </>
      ) : null}
      <BooleanField label="Text shadow" value={value?.shadow !== undefined} onChange={(on) => set('shadow', on ? { dx: 1, dy: 1, blur: 2, opacity: 0.35 } : undefined)} />
      {value?.shadow ? (
        <>
          <ColorField label="Text shadow colour" value={value.shadow.color} onChange={(c) => set('shadow', patch(value.shadow, 'color', c) ?? {})} />
          <NumberField label="Text shadow blur" unit="px" min={0} value={value.shadow.blur} onChange={(v) => set('shadow', patch(value.shadow, 'blur', v) ?? {})} />
        </>
      ) : null}
      <BooleanField label="Text glow" value={value?.glow !== undefined} onChange={(on) => set('glow', on ? { size: 4, opacity: 0.6 } : undefined)} />
      {value?.glow ? (
        <>
          <ColorField label="Text glow colour" value={value.glow.color} onChange={(c) => set('glow', patch(value.glow, 'color', c) ?? {})} />
          <NumberField label="Text glow size" unit="px" min={0} max={40} value={value.glow.size} onChange={(v) => set('glow', patch(value.glow, 'size', v) ?? {})} />
        </>
      ) : null}
      <NumberField label="Text soft edges" unit="px" min={0} max={20} value={value?.softEdge} onChange={(v) => set('softEdge', v)} />
      <BooleanField label="Reflection" value={value?.reflection !== undefined} onChange={(on) => set('reflection', on ? { opacity: 0.4 } : undefined)} />
      {value?.reflection ? <OpacityField label="Reflection opacity" value={value.reflection.opacity} onChange={(v) => set('reflection', patch(value.reflection, 'opacity', v) ?? {})} /> : null}
      <SelectField
        label="Vertical alignment"
        value={value?.verticalAlign}
        options={o(['top', 'Top'], ['middle', 'Middle'], ['bottom', 'Bottom'], ['topCentered', 'Top centered'], ['middleCentered', 'Middle centered'], ['bottomCentered', 'Bottom centered'])}
        onChange={(v) => set('verticalAlign', v)}
      />
      <SelectField label="Text direction" value={value?.direction} options={o(['horizontal', 'Horizontal'], ['rotate90', 'Rotate all text 90°'], ['rotate270', 'Rotate all text 270°'], ['stacked', 'Stacked'])} onChange={(v) => set('direction', v)} />
      <NumberField label="Custom angle" unit="°" min={-90} max={90} value={value?.angle} onChange={(v) => set('angle', v)} />
      <BooleanField label="Wrap text in shape" value={value?.wrap} onChange={(on) => set('wrap', on || undefined)} />
      <NumberField label="Internal margin" unit="px" min={0} max={40} value={typeof value?.margins === 'number' ? value.margins : undefined} onChange={(v) => set('margins', v)} />
    </fieldset>
  );
}

const pct = (v: number | undefined): number | undefined => (v === undefined ? undefined : Math.round(v * 10000) / 100);
const frac = (v: number | undefined): number | undefined => (v === undefined ? undefined : Math.round(v * 100) / 10000);

/**
 * Next manual layout after editing one value: with `lockAspect`, changing the width scales the height (and vice
 * versa) by the same factor.
 */
export function nextLayout(value: ManualLayoutSpec | undefined, key: keyof ManualLayoutSpec, v: number | boolean | undefined): ManualLayoutSpec | undefined {
  let next = patch(value, key, v);
  if (value?.lockAspect && next && typeof v === 'number') {
    if (key === 'w' && value.w && value.h !== undefined) next = { ...next, h: Math.round(value.h * (v / value.w) * 10000) / 10000 };
    if (key === 'h' && value.h && value.w !== undefined) next = { ...next, w: Math.round(value.w * (v / value.h) * 10000) / 10000 };
  }
  return next;
}

/** Manual layout editor (EL-05, EL-106, FO-75): position and size in % of the chart area, lock aspect ratio. */
export function LayoutEditor({ label, value, onChange, offsets }: EditorProps<ManualLayoutSpec> & { offsets?: boolean }): ReactElement {
  const num = (key: 'x' | 'y' | 'w' | 'h', text: string): ReactElement => (
    <NumberField label={text} unit="%" min={offsets && (key === 'x' || key === 'y') ? -100 : 0} max={100} step={0.5} value={pct(value?.[key])} placeholder="Auto" onChange={(v) => onChange(nextLayout(value, key, frac(v)))} />
  );
  return (
    <fieldset>
      <legend>{label}</legend>
      {num('x', offsets ? 'Move right' : 'Left')}
      {num('y', offsets ? 'Move down' : 'Top')}
      {num('w', 'Width (% of chart)')}
      {num('h', 'Height (% of chart)')}
      <BooleanField label="Lock aspect ratio" value={value?.lockAspect} onChange={(on) => onChange(nextLayout(value, 'lockAspect', on || undefined))} />
      {value ? (
        <button type="button" onClick={() => onChange(undefined)}>
          Automatic layout
        </button>
      ) : null}
    </fieldset>
  );
}

/** Rich-text runs editor (EL-03): each run with its text, bold, italic, colour and underline. */
export function RunsEditor({ label, value, onChange }: EditorProps<TextRunSpec[]>): ReactElement {
  const runs = value ?? [];
  const setRun = (i: number, run: TextRunSpec): void => onChange(runs.map((r, j) => (j === i ? run : r)));
  const setFont = (i: number, k: keyof FontSpec, v: unknown): void => {
    const r = runs[i] as TextRunSpec;
    const font = patch(r.font, k, v);
    setRun(i, font ? { ...r, font } : { text: r.text });
  };
  return (
    <fieldset>
      <legend>{label}</legend>
      {runs.length === 0 ? <p>Plain text. Add runs to format parts of the text differently.</p> : null}
      <ol aria-label="Text runs">
        {runs.map((r, i) => (
          <li key={i}>
            <TextField label={`Run ${i + 1} text`} value={r.text} onChange={(t) => setRun(i, { ...r, text: t ?? '' })} />
            <BooleanField label={`Run ${i + 1} bold`} value={r.font?.weight === 700 || r.font?.weight === 'bold'} onChange={(on) => setFont(i, 'weight', on ? 700 : undefined)} />
            <BooleanField label={`Run ${i + 1} italic`} value={r.font?.style === 'italic'} onChange={(on) => setFont(i, 'style', on ? 'italic' : undefined)} />
            <ColorField label={`Run ${i + 1} colour`} value={r.font?.color} onChange={(c) => setFont(i, 'color', c)} />
            <SelectField label={`Run ${i + 1} underline`} value={r.font?.underline} options={UNDERLINE_OPTIONS} onChange={(u) => setFont(i, 'underline', u)} />
            <button type="button" onClick={() => onChange(runs.length > 1 ? runs.filter((_, j) => j !== i) : undefined)}>
              Remove run {i + 1}
            </button>
          </li>
        ))}
      </ol>
      <button type="button" onClick={() => onChange([...runs, { text: runs.length ? ' ' : '' }])}>
        Add run
      </button>
    </fieldset>
  );
}

/**
 * `PropertyEditor` extended with the text controls of this module (`fontEffects`, `textOptions`, `layout`,
 * `layoutOffsets`, `runs`, `linkedFormat`); every other control is drawn by `PropertyEditor`.
 */
export function ExtendedPropertyEditor(props: { def: PropertyDef; value: unknown; onChange(next: unknown): void; background: string }): ReactElement {
  const { def, value, onChange } = props;
  switch (def.control) {
    case 'fontEffects':
      return (
        <fieldset>
          <legend>{def.label}</legend>
          <FontEffectsFields value={value as FontSpec | undefined} onChange={onChange} />
        </fieldset>
      );
    case 'textOptions':
      return <TextOptionsEditor label={def.label} value={value as TextOptionsSpec | undefined} onChange={onChange} />;
    case 'layout':
    case 'layoutOffsets':
      return <LayoutEditor label={def.label} value={value as ManualLayoutSpec | undefined} onChange={onChange} offsets={def.control === 'layoutOffsets'} />;
    case 'runs':
      return <RunsEditor label={def.label} value={value as TextRunSpec[] | undefined} onChange={onChange} />;
    case 'linkedFormat':
      return <BooleanField label={def.label} value={value === true} onChange={(on) => onChange(on || false)} />;
    default:
      return <PropertyEditor {...props} />;
  }
}
