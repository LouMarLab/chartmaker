/**
 * The one place the app mounts a chart-engine scene with its interaction controller (Explore, dashboards, template
 * views and reports all go through it):
 *
 * - **Tooltip** (B1): a positioned `role="tooltip"` panel for the hovered or keyboard-focused mark, listing the
 *   series values and the spec's configured tooltip fields, with a **Show source** button that opens the
 *   workbook cells (file · sheet!cell) behind the mark. Keyboard: arrow keys move between marks (the tooltip
 *   follows), `S` opens the source, Tab reaches the tooltip's button, Escape closes it.
 * - **Zoom / pan / legend** (M1): the controller's viewport and hidden series are kept here and fed back into
 *   `compileChart`, so the view really changes. Zoom in / out / reset buttons; the wheel zooms only while the chart
 *   has focus or Ctrl/⌘ is held (otherwise the page scrolls).
 * - **Brush** (M1): dragging across the x axis either sets the global ISO week range (week axes, default) or zooms
 *   to the brushed range (preference in Settings, and always on non-week axes).
 */
import { useCallback, useEffect, useId, useMemo, useRef, useState, type CSSProperties, type ReactElement } from 'react';
import type { ChartSpec, DataTable, DatumRef, Scalar, Scene } from '@chartmaker/contracts';
import { compileChart, mountChart, type ChartView as MountedChart, type CompileResult, type InteractionEvent, type TooltipModel } from '@chartmaker/chart-engine';
import { prefersReducedMotion } from '../theme/themeStore';
import { useChartPrefs } from '../state/chartPrefs';
import { useFilterStore } from '../filters/filterStore';
import { clauseId } from '../filters/model';
import { fmtValue } from '../lib/format';
import { IconButton } from './ui';
import { SourceDialog, cellsOf } from './SourceDialog';

type Viewport = { x?: [number, number]; y?: [number, number] };

export interface InteractiveChartProps {
  /** Compiled spec (colours already adapted to the scheme). */
  spec: ChartSpec;
  data: DataTable;
  height: number;
  /** Scopes mark ids; also the export registry key. */
  instanceId: string;
  theme: 'light' | 'dark' | Parameters<typeof compileChart>[2]['theme'];
  headingLevel?: number;
  /** Clicking a mark cross-filters on this field (default: the spec's x field). */
  crossFilterField?: string;
  onCrossFilter?(field: string, value: Scalar): void;
  /** Receives the compiled scene (exports use the scene on screen). */
  onScene?(scene: Scene | null): void;
  /** Receives the compile result (diagnostics). */
  onCompiled?(result: CompileResult | Error | null): void;
  /** Clicked scene mark id (element inspector). */
  onMarkClick?(markId: string): void;
  /** Minimum width before the first measurement (default 600). */
  initialWidth?: number;
}

const WEEK = /^\d{4}-W\d{2}$/;

/** True when the scene has a zoomable x scale (cartesian charts). */
function zoomable(scene: Scene | null, spec: ChartSpec): boolean {
  return !!scene && spec.interaction?.zoom?.enabled !== false && scene.meta.scales.some((s) => s.axis === 'x');
}

/** A mounted, interactive engine chart that follows the container width. */
export function InteractiveChart(props: InteractiveChartProps): ReactElement {
  const { spec, data, height, instanceId, theme, headingLevel } = props;
  const host = useRef<HTMLDivElement>(null);
  const wrap = useRef<HTMLDivElement>(null);
  const mounted = useRef<MountedChart | null>(null);
  const latest = useRef(props);
  latest.current = props;
  const tooltipId = useId();
  const [width, setWidth] = useState(0);
  const [viewport, setViewport] = useState<Viewport | null>(null);
  const [hidden, setHidden] = useState<string[]>([]);
  const [tip, setTip] = useState<{ model: TooltipModel; datum: DatumRef | null } | null>(null);
  const [source, setSource] = useState<{ subject: string; datum: DatumRef } | null>(null);
  const hideTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const overTip = useRef(false);
  const wheelZoom = useChartPrefs((s) => s.wheelZoom);

  useEffect(() => {
    const el = host.current;
    if (!el) return;
    setWidth(Math.round(el.getBoundingClientRect().width) || props.initialWidth || 600);
    if (typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver((entries) => {
      const w = Math.round(entries[0]?.contentRect.width ?? 0);
      if (w > 50) setWidth(w);
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  // A new spec starts unzoomed with every series visible; new data keeps hidden series but resets the zoom.
  useEffect(() => {
    setViewport(null);
    setHidden([]);
    mounted.current?.controller.resetZoom();
  }, [spec.id, spec.type, instanceId]);
  useEffect(() => {
    setViewport(null);
    mounted.current?.controller.resetZoom();
  }, [data]);

  const compiled = useMemo(() => {
    if (width < 50) return null;
    try {
      return compileChart(spec, data, {
        width,
        height,
        ...(theme ? { theme } : {}),
        instanceId,
        ...(headingLevel ? { headingLevel } : {}),
        ...(viewport ? { viewport } : {}),
        ...(hidden.length ? { hiddenSeries: hidden } : {}),
      });
    } catch (e) {
      return e instanceof Error ? e : new Error(String(e));
    }
  }, [spec, data, width, height, theme, instanceId, headingLevel, viewport, hidden]);
  const scene = compiled && !(compiled instanceof Error) ? compiled.scene : null;

  useEffect(() => {
    latest.current.onScene?.(scene);
    latest.current.onCompiled?.(compiled);
  }, [scene, compiled]);

  const hideSoon = useCallback(() => {
    if (hideTimer.current) clearTimeout(hideTimer.current);
    hideTimer.current = setTimeout(() => {
      if (!overTip.current) setTip(null);
    }, 300);
  }, []);
  const keepTip = (): void => {
    if (hideTimer.current) clearTimeout(hideTimer.current);
    hideTimer.current = null;
  };
  useEffect(() => () => void (hideTimer.current && clearTimeout(hideTimer.current)), []);

  const onEvent = useCallback(
    (e: InteractionEvent) => {
      const p = latest.current;
      switch (e.type) {
        case 'hover':
          if (e.tooltip) {
            keepTip();
            setTip({ model: e.tooltip, datum: e.datum });
          } else hideSoon();
          return;
        case 'focus':
          if (!e.markId) setTip(null);
          return;
        case 'zoom':
          setViewport(e.viewport);
          return;
        case 'legendToggle':
          setHidden(e.hiddenSeries);
          return;
        case 'brush': {
          const r = e.range;
          if (!r) return;
          const view = mounted.current;
          const weeks = typeof r.start === 'string' && typeof r.end === 'string' && WEEK.test(r.start) && WEEK.test(r.end);
          if (weeks && useChartPrefs.getState().brushAction === 'filter') {
            view?.controller.clearBrush();
            const [from, to] = [r.start as string, r.end as string].sort();
            useFilterStore.getState().setClause({ id: clauseId.week, kind: 'weekRange', preset: 'custom', from: from!, to: to! }, { kind: 'global' });
          } else view?.controller.zoomToPixels(r.pixels[0], r.pixels[1]);
          return;
        }
        case 'select': {
          // Read the spec through the ref: the mount outlives spec changes (m10).
          const x = p.crossFilterField ?? (typeof p.spec.encodings.x === 'string' ? p.spec.encodings.x : undefined);
          const key = x && x in e.filter ? x : Object.keys(e.filter)[0];
          if (key !== undefined) p.onCrossFilter?.(key, (e.filter[key] ?? null) as Scalar);
          return;
        }
        default:
      }
    },
    [hideSoon],
  );

  const mountNow = (el: HTMLElement, sc: Scene): void => {
    el.innerHTML = '';
    const s = latest.current.spec;
    const ispec = s.interaction ?? {};
    const view = mountChart(el, sc, {
      reducedMotion: prefersReducedMotion(),
      wheelZoom,
      interaction: {
        // Brushing is on for every cartesian chart: plain drag brushes when unzoomed, pans when zoomed; Shift+drag always brushes.
        spec: { ...ispec, tooltip: { showSource: true, ...ispec.tooltip }, brush: { enabled: true, ...ispec.brush } },
        fields: { ...(typeof s.encodings.x === 'string' ? { x: s.encodings.x } : {}), ...(typeof s.encodings.series === 'string' ? { series: s.encodings.series } : {}) },
      },
      onEvent,
    });
    view.element.setAttribute('aria-roledescription', 'interactive chart');
    view.element.setAttribute('aria-keyshortcuts', 'ArrowLeft ArrowRight ArrowUp ArrowDown Enter Escape + - 0 S');
    mounted.current = view;
  };
  useEffect(() => {
    const el = host.current;
    if (!el || !scene) return;
    if (!mounted.current) mountNow(el, scene);
    else mounted.current.update(scene);
  }, [scene]);
  // A different spec or wheel preference remounts (the controller keeps the spec's interaction settings).
  useEffect(() => {
    if (!mounted.current || !scene || !host.current) return;
    mounted.current.destroy();
    mountNow(host.current, scene);
  }, [wheelZoom, JSON.stringify(spec.interaction ?? null)]);
  useEffect(
    () => () => {
      mounted.current?.destroy();
      mounted.current = null;
    },
    [],
  );

  // Keep the chart's accessible description pointing at the visible tooltip.
  useEffect(() => {
    const el = mounted.current?.element;
    if (!el) return;
    if (tip) el.setAttribute('aria-describedby', tooltipId);
    else el.removeAttribute('aria-describedby');
  }, [tip, tooltipId]);

  const openSource = (): void => {
    if (!tip?.datum) return;
    setSource({ subject: `${tip.model.title}${tip.model.rows.find((r) => r.active)?.label ? ` · ${tip.model.rows.find((r) => r.active)?.label}` : ''}`, datum: tip.datum });
  };

  const canZoom = zoomable(scene, spec);
  const fieldLabel = (f: string): string => data.fields.find((d) => d.name === f || d.semantic === f)?.label ?? f;
  const problems = compiled instanceof Error ? [compiled.message] : (compiled?.diagnostics ?? []).filter((d) => d.level === 'error').map((d) => d.message);

  // Tooltip placement: right/below the anchor, flipped near the right/bottom edges.
  const tipStyle = (m: TooltipModel): CSSProperties => {
    const flipX = m.x > width * 0.6;
    const flipY = m.y > height * 0.55;
    return {
      left: m.x + (flipX ? -12 : 12),
      top: m.y + (flipY ? -12 : 12),
      transform: `translate(${flipX ? '-100%' : '0'}, ${flipY ? '-100%' : '0'})`,
    };
  };

  return (
    <div style={{ margin: 0, minWidth: 0 }}>
      {problems.length ? <p className="callout warning small">{problems.join(' ')}</p> : null}
      {canZoom ? (
        <div className="row chart-zoom" role="toolbar" aria-label="Chart zoom" style={{ justifyContent: 'flex-end', gap: 2 }}>
          {hidden.length ? (
            <button type="button" className="btn sm ghost" onClick={() => setHidden([])}>
              Show all series
            </button>
          ) : null}
          <IconButton icon="plus" size="sm" label="Zoom in" shortcut="+" onClick={() => mounted.current?.controller.zoomIn()} />
          <IconButton icon="minus" size="sm" label="Zoom out" shortcut="−" onClick={() => mounted.current?.controller.zoomOut()} />
          <IconButton icon="zoomReset" size="sm" label="Reset zoom" shortcut="0" disabled={!viewport} onClick={() => mounted.current?.controller.resetZoom()} />
        </div>
      ) : null}
      <div
        ref={wrap}
        style={{ position: 'relative' }}
        onKeyDown={(e) => {
          if ((e.key === 's' || e.key === 'S') && !e.ctrlKey && !e.metaKey && !e.altKey && tip?.model.showSource) {
            e.preventDefault();
            openSource();
          } else if (e.key === 'Escape' && tip) {
            setTip(null);
            mounted.current?.element.focus();
          }
        }}
        onClick={(e) => {
          const el = (e.target as Element).closest?.('[id^="c-"]');
          if (el && props.onMarkClick) props.onMarkClick(el.id);
        }}
      >
        <div ref={host} className="engine-chart" data-testid="engine-chart" style={{ minHeight: height }} />
        {tip ? (
          <div
            id={tooltipId}
            role="tooltip"
            className="chart-tooltip"
            data-testid="chart-tooltip"
            style={tipStyle(tip.model)}
            onPointerEnter={() => {
              overTip.current = true;
              keepTip();
            }}
            onPointerLeave={() => {
              overTip.current = false;
              hideSoon();
            }}
          >
            <div className="tt-title">{tip.model.title}</div>
            {tip.model.rows.length ? (
              <table className="tt-rows">
                <tbody>
                  {tip.model.rows.map((r) => (
                    <tr key={r.seriesKey} data-active={r.active || undefined}>
                      <th scope="row">{r.label}</th>
                      <td className="num">{r.value}</td>
                    </tr>
                  ))}
                  {(spec.interaction?.tooltip?.fields ?? []).map((f) => (
                    <tr key={`f-${f}`} className="tt-field">
                      <th scope="row">{fieldLabel(f)}</th>
                      <td className="num">{fmtValue(tip.datum?.values[f] ?? null)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            ) : null}
            {tip.model.showSource ? (
              <button type="button" className="btn sm" onClick={openSource} aria-keyshortcuts="S">
                Show source
              </button>
            ) : null}
          </div>
        ) : null}
      </div>
      {source ? (
        <SourceDialog
          open
          onOpenChange={(o) => {
            if (!o) {
              setSource(null);
              mounted.current?.element.focus();
            }
          }}
          subject={source.subject}
          cells={cellsOf(source.datum.sourceRef)}
          {...(source.datum.sourceRef?.truncated ? { truncated: true } : {})}
        />
      ) : null}
    </div>
  );
}
