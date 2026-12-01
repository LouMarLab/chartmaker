/**
 * A faceted value list: multi-select listbox with counts, flagged dots, search, include/exclude mode and roving
 * focus (↑/↓/Home/End move, Space/Enter toggle).
 */
import { useMemo, useRef, useState, type KeyboardEvent, type ReactElement, type ReactNode } from 'react';
import type { FacetCounts, Scalar, ValuesClause } from '@chartmaker/contracts';
import { fmtInt } from '../lib/format';
import { Segmented } from '../components/ui';

export interface FacetListProps {
  field: string;
  label: string;
  facet: FacetCounts | undefined;
  clause: ValuesClause | undefined;
  onToggle(value: Scalar): void;
  onMode(mode: 'include' | 'exclude'): void;
  onClear(): void;
  /** Value label (aliases, team names …). */
  renderLabel?(value: Scalar): ReactNode;
  /** Plain-text label used for search. */
  textOf?(value: Scalar): string;
  /** Extra per-value annotation (e.g. a "copy" badge). */
  annotate?(value: Scalar): ReactNode;
  /** Search text from the panel's global search. */
  globalSearch?: string;
  /** Show the in-list search box when there are more values than this. */
  searchThreshold?: number;
}

const SEV_TEXT = { high: 'High finding', review: 'Review finding', info: 'Info finding' } as const;

/** Faceted list. */
export function FacetList({ field, label, facet, clause, onToggle, onMode, onClear, renderLabel, textOf, annotate, globalSearch = '', searchThreshold = 8 }: FacetListProps): ReactElement {
  const [search, setSearch] = useState('');
  const [active, setActive] = useState(0);
  const listRef = useRef<HTMLUListElement>(null);
  const selected = useMemo(() => new Set((clause?.values ?? []).map((v) => String(v))), [clause]);
  const q = (search || globalSearch).trim().toLowerCase();
  const values = useMemo(() => {
    const all = facet?.values ?? [];
    if (!q) return all;
    return all.filter((v) => (textOf ? textOf(v.value) : `${String(v.value ?? '(blank)')} ${v.label ?? ''}`).toLowerCase().includes(q));
  }, [facet, q, textOf]);
  const mode = clause?.mode ?? 'include';
  const listId = `facet-${field}`;

  const focusItem = (i: number): void => {
    const n = Math.max(0, Math.min(values.length - 1, i));
    setActive(n);
    const el = listRef.current?.querySelectorAll<HTMLElement>('[role="option"]')[n];
    el?.focus();
  };

  const onKey = (e: KeyboardEvent<HTMLLIElement>, i: number, value: Scalar): void => {
    switch (e.key) {
      case 'ArrowDown':
        e.preventDefault();
        focusItem(i + 1);
        break;
      case 'ArrowUp':
        e.preventDefault();
        focusItem(i - 1);
        break;
      case 'Home':
        e.preventDefault();
        focusItem(0);
        break;
      case 'End':
        e.preventDefault();
        focusItem(values.length - 1);
        break;
      case ' ':
      case 'Enter':
        e.preventDefault();
        onToggle(value);
        break;
    }
  };

  if (!facet) return <div className="skeleton" role="status" style={{ height: 60 }} aria-label={`Loading ${label}`} />;

  return (
    <div className="stack" style={{ gap: 6 }}>
      <div className="row between">
        <Segmented
          label={`${label}: include or exclude selected values`}
          value={mode}
          options={[
            { value: 'include', label: 'Include' },
            { value: 'exclude', label: 'Exclude' },
          ]}
          onChange={(m) => onMode(m)}
        />
        {clause ? (
          <button type="button" className="btn sm ghost" onClick={onClear}>
            Clear
          </button>
        ) : null}
      </div>
      {(facet.values.length > searchThreshold || search) && (
        <input
          className="input sm"
          type="search"
          placeholder={`Search ${label.toLowerCase()}`}
          aria-label={`Search ${label}`}
          value={search}
          onChange={(e) => setSearch(e.target.value)}
        />
      )}
      {values.length === 0 ? (
        <p className="xs muted" style={{ margin: 0 }}>
          No values{q ? ` match “${q}”` : ''}.
        </p>
      ) : (
        <ul ref={listRef} id={listId} className="facet-list" role="listbox" aria-multiselectable="true" aria-label={label}>
          {values.map((v, i) => {
            const isSel = selected.has(String(v.value));
            return (
              <li
                key={String(v.value)}
                role="option"
                aria-selected={isSel}
                data-exclude={mode === 'exclude'}
                data-zero={v.count === 0}
                className="facet-item"
                tabIndex={i === Math.min(active, values.length - 1) ? 0 : -1}
                onClick={() => {
                  setActive(i);
                  onToggle(v.value);
                }}
                onKeyDown={(e) => onKey(e, i, v.value)}
                onFocus={() => setActive(i)}
              >
                <span className="facet-box" aria-hidden="true">
                  {isSel ? (mode === 'exclude' ? '−' : '✓') : ''}
                </span>
                <span className="facet-label">{renderLabel ? renderLabel(v.value) : v.value === null ? '(blank)' : (v.label ?? String(v.value))}</span>
                {v.rating ? <span className="badge">{v.rating}</span> : null}
                {annotate?.(v.value)}
                {v.flagged && v.flagged !== 'info' ? (
                  <span className={`dot ${v.flagged}`} title={SEV_TEXT[v.flagged]}>
                    <span className="sr-only">{SEV_TEXT[v.flagged]}</span>
                  </span>
                ) : null}
                <span className="facet-count">
                  {fmtInt(v.count)}
                  <span className="sr-only"> rows</span>
                </span>
              </li>
            );
          })}
        </ul>
      )}
      {facet.truncated ? <p className="xs muted">Showing the first {facet.values.length} values – search to narrow.</p> : null}
    </div>
  );
}
