/** The "Export options" dialog (M5): one place for every export option, used by every export menu. */
import type { ReactElement } from 'react';
import { Dialog } from '../components/ui';
import { useExportPrefs, type ExportOptions } from './exportPrefs';

function Radio<K extends keyof ExportOptions>({ name, legend, value, options, onChange }: { name: K; legend: string; value: ExportOptions[K]; options: { value: ExportOptions[K]; label: string }[]; onChange(v: ExportOptions[K]): void }): ReactElement {
  return (
    <fieldset className="stack" style={{ gap: 6, border: 0, padding: 0, margin: 0 }}>
      <legend className="section-label">{legend}</legend>
      {options.map((o) => (
        <label key={String(o.value)} className="check" style={{ minHeight: 26 }}>
          <input type="radio" name={`export-${String(name)}`} checked={value === o.value} onChange={() => onChange(o.value)} /> {o.label}
        </label>
      ))}
    </fieldset>
  );
}

/** Export options dialog (open state lives in the export prefs store). */
export function ExportOptionsDialog(): ReactElement {
  const { options: o, dialogOpen, set, setDialogOpen } = useExportPrefs();
  return (
    <Dialog open={dialogOpen} onOpenChange={setDialogOpen} title="Export options" description="Used by every export menu. Remembered in this browser." size="narrow">
      <div className="stack" style={{ gap: 14 }}>
        <Radio
          name="pngScale"
          legend="PNG size"
          value={o.pngScale}
          options={[
            { value: 1, label: '1× (screen size)' },
            { value: 2, label: '2× (sharp on high-DPI screens)' },
            { value: 3, label: '3× (print)' },
          ]}
          onChange={(v) => set({ pngScale: v })}
        />
        <Radio
          name="pngBackground"
          legend="PNG background"
          value={o.pngBackground}
          options={[
            { value: 'theme', label: 'Theme background' },
            { value: 'transparent', label: 'Transparent' },
          ]}
          onChange={(v) => set({ pngBackground: v })}
        />
        <Radio
          name="svgText"
          legend="SVG text"
          value={o.svgText}
          options={[
            { value: 'embed', label: 'Keep text, embed the font' },
            { value: 'outline', label: 'Outline text (for Office)' },
          ]}
          onChange={(v) => set({ svgText: v })}
        />
        <Radio
          name="pptxMode"
          legend="PowerPoint charts"
          value={o.pptxMode}
          options={[
            { value: 'image', label: 'Pictures' },
            { value: 'native', label: 'Native editable shapes' },
          ]}
          onChange={(v) => set({ pptxMode: v })}
        />
        <fieldset className="stack" style={{ gap: 6, border: 0, padding: 0, margin: 0 }}>
          <legend className="section-label">Excel sheets (besides the filtered data)</legend>
          <label className="check" style={{ minHeight: 26 }}>
            <input type="checkbox" checked={o.xlsxPivot} onChange={(e) => set({ xlsxPivot: e.target.checked })} /> Chart summary as shown (pivot)
          </label>
          <label className="check" style={{ minHeight: 26 }}>
            <input type="checkbox" checked={o.xlsxChecks} onChange={(e) => set({ xlsxChecks: e.target.checked })} /> Check register
          </label>
          <label className="check" style={{ minHeight: 26 }}>
            <input type="checkbox" checked={o.xlsxScenario} onChange={(e) => set({ xlsxScenario: e.target.checked })} /> Rebalancing scenario tables
          </label>
        </fieldset>
      </div>
    </Dialog>
  );
}
