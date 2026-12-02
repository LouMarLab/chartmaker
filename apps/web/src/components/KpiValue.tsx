/**
 * A KPI number that fits its box (CM-07): the font follows the box size, and compact notation (`2.48 M`) replaces
 * the full number when that would not fit even at the smallest size. The exact value is in the tooltip and the
 * accessible name; the box never scrolls.
 */
import { useLayoutEffect, useRef, useState, type ReactElement } from 'react';
import { fitKpi, KPI_FONT_MAX } from '../lib/kpiFit';

/** Fitted KPI value. `compact` is the short form (omit for text values). */
export function KpiValue({ full, compact, label }: { full: string; compact?: string | null; label?: string }): ReactElement {
  const box = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState<{ w: number; h: number } | null>(null);
  useLayoutEffect(() => {
    const el = box.current;
    if (!el) return;
    const measure = (): void => {
      const w = el.clientWidth;
      const h = el.clientHeight;
      if (w > 0 && h > 0) setSize((s) => (s && s.w === w && s.h === h ? s : { w, h }));
    };
    measure();
    if (typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  const fit = size ? fitKpi(full, compact ?? null, size.w, size.h) : { text: full, fontPx: KPI_FONT_MAX, compact: false };
  return (
    <div ref={box} className="kpi-fit">
      <span className="kpi-value" style={size ? { fontSize: fit.fontPx } : undefined} title={label ? `${label}: ${full}` : full} data-compact={fit.compact || undefined} aria-hidden={fit.compact || undefined}>
        {fit.text}
      </span>
      {fit.compact ? <span className="sr-only">{full}</span> : null}
    </div>
  );
}
