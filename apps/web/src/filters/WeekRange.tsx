/**
 * ISO week range filter: presets (all, YTD, last 4/13/26/52 weeks, quarter, custom), a brush over the weekly row
 * counts, and from/to selects as the keyboard alternative to the brush.
 */
import { useMemo, useRef, useState, type PointerEvent, type ReactElement } from 'react';
import type { FacetValue, WeekRangeClause } from '@chartmaker/contracts';
import { clauseId, resolveWeekRange, weekInRange } from './model';
import { describeWeek, quarterOfWeek } from '../lib/isoWeek';

export interface WeekRangeProps {
  weeks: FacetValue[];
  clause: WeekRangeClause | undefined;
  latestWeek: string | undefined;
  onChange(clause: WeekRangeClause | null): void;
}

const PRESETS: { label: string; make(): Omit<WeekRangeClause, 'id' | 'kind'> }[] = [
  { label: 'All', make: () => ({ preset: 'all' }) },
  { label: 'YTD', make: () => ({ preset: 'ytd' }) },
  { label: '4 wk', make: () => ({ preset: 'lastNWeeks', n: 4 }) },
  { label: '13 wk', make: () => ({ preset: 'lastNWeeks', n: 13 }) },
  { label: '26 wk', make: () => ({ preset: 'lastNWeeks', n: 26 }) },
  { label: '52 wk', make: () => ({ preset: 'lastNWeeks', n: 52 }) },
];

function samePreset(c: WeekRangeClause | undefined, p: Omit<WeekRangeClause, 'id' | 'kind'>): boolean {
  if (!c) return p.preset === 'all';
  return c.preset === p.preset && (p.preset !== 'lastNWeeks' || c.n === p.n);
}

/** Week range filter. */
export function WeekRange({ weeks, clause, latestWeek, onChange }: WeekRangeProps): ReactElement {
  const sorted = useMemo(() => [...weeks].filter((w) => typeof w.value === 'string').sort((a, b) => String(a.value).localeCompare(String(b.value))), [weeks]);
  const keys = sorted.map((w) => String(w.value));
  const range = clause ? resolveWeekRange(clause, latestWeek) : null;
  const quarters = useMemo(() => [...new Set(keys.map(quarterOfWeek))], [keys]);
  const svgRef = useRef<SVGSVGElement>(null);
  const [drag, setDrag] = useState<{ a: number; b: number } | null>(null);
  const max = Math.max(1, ...sorted.map((w) => w.count));
  const n = keys.length;

  const set = (p: Omit<WeekRangeClause, 'id' | 'kind'>): void => {
    if (p.preset === 'all') onChange(null);
    else onChange({ id: clauseId.week, kind: 'weekRange', ...p });
  };

  const indexAt = (e: PointerEvent<SVGSVGElement>): number => {
    const r = svgRef.current?.getBoundingClientRect();
    if (!r || r.width === 0) return 0;
    return Math.max(0, Math.min(n - 1, Math.floor(((e.clientX - r.left) / r.width) * n)));
  };

  const commitDrag = (d: { a: number; b: number }): void => {
    const lo = Math.min(d.a, d.b);
    const hi = Math.max(d.a, d.b);
    const from = keys[lo];
    const to = keys[hi];
    if (from && to) set({ preset: 'custom', from, to });
  };

  const sel = drag ? { lo: Math.min(drag.a, drag.b), hi: Math.max(drag.a, drag.b) } : null;

  return (
    <div className="stack" style={{ gap: 8 }}>
      <div className="row" role="group" aria-label="Week range presets" style={{ gap: 4 }}>
        {PRESETS.map((p) => {
          const made = p.make();
          return (
            <button key={p.label} type="button" className="btn sm" aria-pressed={samePreset(clause, made)} onClick={() => set(made)}>
              {p.label}
            </button>
          );
        })}
        <select
          className="select sm"
          aria-label="Quarter"
          value={clause?.preset === 'quarter' ? (clause.quarter ?? '') : ''}
          onChange={(e) => (e.target.value ? set({ preset: 'quarter', quarter: e.target.value }) : set({ preset: 'all' }))}
        >
          <option value="">Quarter…</option>
          {quarters.map((q) => (
            <option key={q} value={q}>
              {q}
            </option>
          ))}
        </select>
      </div>
      {n > 0 ? (
        <svg
          ref={svgRef}
          className="week-brush"
          viewBox={`0 0 ${n * 10} 56`}
          preserveAspectRatio="none"
          aria-hidden="true"
          onPointerDown={(e) => {
            (e.currentTarget as Element).setPointerCapture?.(e.pointerId);
            const i = indexAt(e);
            setDrag({ a: i, b: i });
          }}
          onPointerMove={(e) => {
            if (drag) setDrag({ ...drag, b: indexAt(e) });
          }}
          onPointerUp={() => {
            if (drag) commitDrag(drag);
            setDrag(null);
          }}
        >
          {sel ? <rect className="sel" x={sel.lo * 10} y={0} width={(sel.hi - sel.lo + 1) * 10} height={56} /> : null}
          {sorted.map((w, i) => {
            const h = Math.max(2, (w.count / max) * 50);
            const inRange = sel ? i >= sel.lo && i <= sel.hi : weekInRange(String(w.value), range);
            return <rect key={String(w.value)} className={`bar${inRange ? ' in' : ''}`} x={i * 10 + 1} y={56 - h} width={8} height={h} />;
          })}
        </svg>
      ) : null}
      <div className="field-row">
        <div className="field">
          <label htmlFor="week-from">From week</label>
          <select
            id="week-from"
            className="select sm"
            value={range?.from && keys.includes(range.from) ? range.from : ''}
            onChange={(e) => set({ preset: 'custom', from: e.target.value || keys[0]!, to: range?.to && keys.includes(range.to) ? range.to : keys[n - 1]! })}
          >
            <option value="">First</option>
            {keys.map((k) => (
              <option key={k} value={k} title={describeWeek(k)}>
                {k}
              </option>
            ))}
          </select>
        </div>
        <div className="field">
          <label htmlFor="week-to">To week</label>
          <select
            id="week-to"
            className="select sm"
            value={range?.to && keys.includes(range.to) ? range.to : ''}
            onChange={(e) => set({ preset: 'custom', from: range?.from && keys.includes(range.from) ? range.from : keys[0]!, to: e.target.value || keys[n - 1]! })}
          >
            <option value="">Last</option>
            {keys.map((k) => (
              <option key={k} value={k}>
                {k}
              </option>
            ))}
          </select>
        </div>
      </div>
      {range ? (
        <p className="xs muted" style={{ margin: 0 }}>
          {describeWeek(range.from)} → {describeWeek(range.to)}. ISO weeks run Monday–Sunday.
        </p>
      ) : (
        <p className="xs muted" style={{ margin: 0 }}>All weeks. Drag across the bars to pick a range.</p>
      )}
    </div>
  );
}
