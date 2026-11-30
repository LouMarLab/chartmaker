/**
 * Palette editor (research D CU-23): pick a named palette (colour-blind-safe defaults first) or edit a custom
 * list – add, remove, reorder, import a hex list – with live warnings for low contrast against the background and
 * adjacent colours that collapse under colour-vision-deficiency simulation; theme picker generating the light and
 * dark variants together (CU-21).
 *
 * @packageDocumentation
 */
import { useId, useState } from 'react';
import type { ReactElement } from 'react';
import { PALETTES, createThemePair, resolvePalette } from '@chartmaker/chart-engine';
import { contrastRatio, paletteIssues, parseColorList, simulateCvd } from './color.js';

/** Props of {@link PaletteEditor}. */
export interface PaletteEditorProps {
  label: string;
  /** Palette id or explicit colours (`style.palette`). */
  value: string | string[] | undefined;
  onChange(next: string | string[] | undefined): void;
  /** Background the colours are checked against. */
  background: string;
}

function Swatch({ color, label }: { color: string; label: string }): ReactElement {
  return <span role="img" aria-label={label} title={label} style={{ display: 'inline-block', width: 16, height: 16, background: color, border: '1px solid rgba(0,0,0,.2)', marginRight: 2 }} />;
}

/** Palette editor. */
export function PaletteEditor({ label, value, onChange, background }: PaletteEditorProps): ReactElement {
  const id = useId();
  const [importText, setImportText] = useState('');
  const custom = Array.isArray(value);
  const colors = custom ? value : resolvePalette(value, 'light');
  const issues = paletteIssues(colors, background);
  const set = (next: string[]): void => onChange(next.length ? next : undefined);
  return (
    <fieldset>
      <legend>{label}</legend>
      <div>
        <label htmlFor={`${id}-preset`}>Palette</label>{' '}
        <select id={`${id}-preset`} value={custom ? 'custom' : (value ?? '')} onChange={(e) => onChange(e.target.value === '' ? undefined : e.target.value === 'custom' ? [...colors] : e.target.value)}>
          <option value="">Theme default</option>
          {Object.values(PALETTES).map((p) => (
            <option key={p.id} value={p.id}>
              {p.name}
            </option>
          ))}
          <option value="custom">Custom…</option>
        </select>
      </div>
      <div aria-label="Palette preview">
        {colors.map((c, i) => (
          <Swatch key={`${c}-${i}`} color={c} label={`Colour ${i + 1}: ${c}`} />
        ))}
      </div>
      <div aria-label="Deuteranopia preview">
        {colors.map((c, i) => (
          <Swatch key={`d-${c}-${i}`} color={simulateCvd(c, 'deuteranopia')} label={`Colour ${i + 1} with deuteranopia`} />
        ))}
      </div>
      {custom ? (
        <>
          <ol aria-label="Palette colours">
            {value.map((c, i) => (
              <li key={i}>
                <input aria-label={`Colour ${i + 1}`} type="color" value={/^#[0-9a-f]{6}$/i.test(c) ? c : '#000000'} onChange={(e) => set(value.map((x, j) => (j === i ? e.target.value : x)))} />
                <input aria-label={`Colour ${i + 1} hex`} type="text" size={8} value={c} onChange={(e) => set(value.map((x, j) => (j === i ? e.target.value : x)))} />
                <button type="button" aria-label={`Move colour ${i + 1} up`} disabled={i === 0} onClick={() => set(value.map((x, j) => (j === i - 1 ? (value[i] as string) : j === i ? (value[i - 1] as string) : x)))}>
                  ↑
                </button>
                <button type="button" aria-label={`Move colour ${i + 1} down`} disabled={i === value.length - 1} onClick={() => set(value.map((x, j) => (j === i + 1 ? (value[i] as string) : j === i ? (value[i + 1] as string) : x)))}>
                  ↓
                </button>
                <button type="button" aria-label={`Remove colour ${i + 1}`} onClick={() => set(value.filter((_, j) => j !== i))}>
                  ×
                </button>
              </li>
            ))}
          </ol>
          <button type="button" onClick={() => set([...value, '#7f7f7f'])}>
            Add colour
          </button>
          <div>
            <label htmlFor={`${id}-import`}>Import hex list</label>
            <textarea id={`${id}-import`} rows={2} value={importText} onChange={(e) => setImportText(e.target.value)} />
            <button
              type="button"
              onClick={() => {
                const list = parseColorList(importText);
                if (list.length) set(list);
              }}
            >
              Import
            </button>
          </div>
        </>
      ) : null}
      <div role="status" aria-live="polite">
        {issues.length === 0 ? (
          <p>No contrast or colour-blindness issues.</p>
        ) : (
          <ul aria-label="Palette warnings">
            {issues.map((i, k) => (
              <li key={k}>{i.message}</li>
            ))}
          </ul>
        )}
      </div>
    </fieldset>
  );
}

/** Props of {@link ThemePicker}. */
export interface ThemePickerProps {
  /** Current `style.theme` (`auto`, `light`, `dark`). */
  theme: string | undefined;
  palette: string | string[] | undefined;
  onChange(next: { theme?: string; palette?: string | string[] }, description: string): void;
}

/** Theme picker: light and dark variants generated together from one palette, previewed side by side. */
export function ThemePicker({ theme, palette, onChange }: ThemePickerProps): ReactElement {
  const id = useId();
  const pair = createThemePair(palette !== undefined ? { palette } : {});
  return (
    <fieldset>
      <legend>Theme</legend>
      <label htmlFor={id}>Mode</label>{' '}
      <select id={id} value={theme ?? 'auto'} onChange={(e) => onChange({ theme: e.target.value, ...(palette !== undefined ? { palette } : {}) }, `Theme: ${e.target.value}`)}>
        <option value="auto">Follow the app (light / dark)</option>
        <option value="light">Light</option>
        <option value="dark">Dark</option>
      </select>
      <div style={{ display: 'flex', gap: 8, marginTop: 6 }}>
        {(['light', 'dark'] as const).map((m) => {
          const t = pair[m];
          const cr = contrastRatio(t.colors.text, t.colors.background);
          return (
            <figure key={m} aria-label={`${m} variant`} style={{ margin: 0, padding: 6, background: t.colors.background, color: t.colors.text, border: `1px solid ${t.colors.border}` }}>
              <figcaption>
                {m === 'light' ? 'Light' : 'Dark'} · text {cr.toFixed(1)}:1
              </figcaption>
              {t.palettes.categorical.map((c, i) => (
                <Swatch key={i} color={c} label={`${m} colour ${i + 1}`} />
              ))}
            </figure>
          );
        })}
      </div>
    </fieldset>
  );
}
