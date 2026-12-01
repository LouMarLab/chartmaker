/**
 * Help sections generated from the app itself: every check with its logic, thresholds and severity rules (from the
 * check library's catalogue, so the text cannot drift from the code), the keyboard shortcuts, the built-in
 * templates, and export notes and limitations.
 */
import type { ReactElement } from 'react';
import type { CheckGroup, ThresholdValue } from '@chartmaker/contracts';
import { CHECK_DEFINITIONS } from '@chartmaker/checks';
import { SHORTCUTS } from '../shell/shortcuts';
import { BUILTIN_TEMPLATES } from '../templates/registry';

const GROUPS: { id: CheckGroup; name: string }[] = [
  { id: 'PVA', name: 'Planned vs Actual / PSR (PVA)' },
  { id: 'P6', name: 'P6 assignments (P6)' },
  { id: 'H', name: 'P6 history (H)' },
  { id: 'RB', name: 'Rebalancing data checks (RB)' },
  { id: 'X', name: 'Cross-dataset (X)' },
];

function fmtThreshold(v: ThresholdValue, unit: string): string {
  if (Array.isArray(v)) return v.join(', ') || '(none)';
  if (typeof v === 'number' && (unit === 'fraction' || unit === 'percent')) return `${Math.round(v * 1000) / 10}%`;
  return `${v}${typeof v === 'number' && unit && !['ratio', 'count', 'fraction', 'text'].includes(unit) ? ` ${unit}` : ''}`;
}

/** Every check with its thresholds. */
export function ChecksReference(): ReactElement {
  return (
    <>
      <p>Default thresholds are shown; your threshold profile (Settings → Threshold profiles) may change them. Severity rules are tested top-down.</p>
      {GROUPS.map((g) => {
        const defs = CHECK_DEFINITIONS.filter((d) => d.group === g.id);
        return (
          <details key={g.id} className="help-details">
            <summary>
              <strong>{g.name}</strong> <span className="muted small">– {defs.length} checks</span>
            </summary>
            <dl>
              {defs.map((d) => (
                <div key={d.id}>
                  <dt>
                    {d.id} {d.name}
                    {d.disabledByDefault ? <span className="badge neutral"> off by default</span> : null}
                  </dt>
                  <dd>
                    <p style={{ margin: '0 0 4px' }}>{d.logic}</p>
                    {d.thresholds.length ? (
                      <p className="small" style={{ margin: '0 0 4px' }}>
                        <strong>Thresholds:</strong> {d.thresholds.map((t) => `${t.label} = ${fmtThreshold(t.default, t.unit)}`).join('; ')}
                      </p>
                    ) : null}
                    <p className="small" style={{ margin: 0 }}>
                      <strong>Severity:</strong> {d.severityRules.map((r) => `${r.severity} when ${r.when}`).join('; ')}
                    </p>
                  </dd>
                </div>
              ))}
            </dl>
          </details>
        );
      })}
    </>
  );
}

/** Keyboard shortcuts table. */
export function ShortcutsReference(): ReactElement {
  return (
    <table className="table">
      <caption className="sr-only">Keyboard shortcuts</caption>
      <thead>
        <tr>
          <th scope="col">Keys</th>
          <th scope="col">Action</th>
          <th scope="col">Group</th>
        </tr>
      </thead>
      <tbody>
        {SHORTCUTS.map((s) => (
          <tr key={s.keys}>
            <td className="nowrap">
              <kbd>{s.keys}</kbd>
            </td>
            <td>{s.description}</td>
            <td className="muted">{s.group}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

/** Built-in templates. */
export function TemplatesReference(): ReactElement {
  return (
    <dl>
      {BUILTIN_TEMPLATES.map((t) => (
        <div key={t.id}>
          <dt>{t.name}</dt>
          <dd>{t.description}</dd>
        </div>
      ))}
    </dl>
  );
}
