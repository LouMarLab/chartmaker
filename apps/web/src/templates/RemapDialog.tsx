/**
 * Remap dialog: shown when a template (or a saved chart template) refers to fields the active data does not have.
 * Each missing field lists the charts that use it and offers the fields of its source, ranked by type match and
 * name similarity (chart-engine `suggestFields`); the best suggestion is preselected when it is a good match.
 */
import { useEffect, useState, type ReactElement } from 'react';
import type { DataField } from '@chartmaker/contracts';
import { Dialog } from '../components/ui';
import { describeSource } from './dataSource';
import type { MissingTemplateField } from './resolve';

/** Score from which the top suggestion is preselected. */
export const PRESELECT_SCORE = 0.75;

export interface RemapDialogProps {
  open: boolean;
  onOpenChange(open: boolean): void;
  /** Template name (dialog title). */
  name: string;
  missing: readonly MissingTemplateField[];
  /** All fields of each missing field's source (the full choice list). */
  fieldsFor(m: MissingTemplateField): readonly DataField[];
  /** Apply with the chosen remap (old → new; unmapped fields are left out). */
  onApply(remap: Record<string, string>): void;
}

const keyOf = (m: MissingTemplateField): string => `${JSON.stringify(m.source)}|${m.ref}`;

/** The remap dialog. */
export function RemapDialog({ open, onOpenChange, name, missing, fieldsFor, onApply }: RemapDialogProps): ReactElement {
  const [choice, setChoice] = useState<Record<string, string>>({});
  useEffect(() => {
    if (!open) return;
    const init: Record<string, string> = {};
    for (const m of missing) {
      const best = m.suggestions[0];
      if (best && best.score >= PRESELECT_SCORE) init[keyOf(m)] = best.field;
    }
    setChoice(init);
  }, [open, missing]);
  const mapped = missing.filter((m) => choice[keyOf(m)]).length;
  const apply = (): void => {
    const remap: Record<string, string> = {};
    for (const m of missing) {
      const c = choice[keyOf(m)];
      if (c) remap[m.ref] = c;
    }
    onApply(remap);
  };
  return (
    <Dialog
      open={open}
      onOpenChange={onOpenChange}
      title={`Map fields for “${name}”`}
      description="The active data does not have every field this template uses. Pick the field to use instead – suggestions come first, ranked by type and name similarity. Unmapped fields leave their charts empty."
      size="wide"
      footer={
        <>
          <span className="xs muted grow" role="status">
            {mapped} of {missing.length} mapped
          </span>
          <button type="button" className="btn" onClick={() => onOpenChange(false)}>
            Cancel
          </button>
          <button type="button" className="btn primary" onClick={apply}>
            Apply template
          </button>
        </>
      }
    >
      <div className="table-wrap" tabIndex={0} style={{ maxHeight: 420 }}>
        <table className="table">
          <thead>
            <tr>
              <th scope="col">Template field</th>
              <th scope="col">Used by</th>
              <th scope="col">Use this field</th>
            </tr>
          </thead>
          <tbody>
            {missing.map((m) => {
              const k = keyOf(m);
              const id = `remap-${k.replace(/[^a-z0-9]+/gi, '-')}`;
              const all = fieldsFor(m);
              const suggested = new Set(m.suggestions.map((s) => s.field));
              const rest = all.filter((f) => !suggested.has(f.semantic ?? f.name));
              return (
                <tr key={k}>
                  <th scope="row">
                    <label htmlFor={id}>
                      <code>{m.ref}</code>
                    </label>
                    <div className="xs muted">in {describeSource(m.source)}</div>
                  </th>
                  <td className="small">{m.where.slice(0, 3).join(', ') + (m.where.length > 3 ? ` +${m.where.length - 3} more` : '')}</td>
                  <td>
                    <select id={id} className="select sm" value={choice[k] ?? ''} onChange={(e) => setChoice((c) => ({ ...c, [k]: e.target.value }))}>
                      <option value="">Leave unmapped</option>
                      {m.suggestions.length ? (
                        <optgroup label="Suggested">
                          {m.suggestions.map((s) => (
                            <option key={s.field} value={s.field} title={s.reason}>
                              {s.field} ({Math.round(s.score * 100)}%)
                            </option>
                          ))}
                        </optgroup>
                      ) : null}
                      {rest.length ? (
                        <optgroup label="All fields">
                          {rest.map((f) => (
                            <option key={f.name} value={f.semantic ?? f.name}>
                              {f.label ? `${f.label} (${f.semantic ?? f.name})` : f.name}
                            </option>
                          ))}
                        </optgroup>
                      ) : null}
                    </select>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </Dialog>
  );
}
