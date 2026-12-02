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
 * - **Data-table view** (R-7.6.9): the engine's accessible description (`scene.meta.description`: a plain-language
 *   summary and the plotted values as a table) is rendered under every chart – visually hidden but read by screen
 *   readers, and shown on screen with the "View as table" toggle.
 * - **Gantt** (BX-32): clicking (or Enter on) a WBS summary row collapses / expands it, per chart
 *   (`state/ganttCollapse.ts`); "Collapse all" / "Expand all" in the toolbar. With more than
 *   {@link GANTT_VIRTUAL_MIN} activities the chart is laid out at {@link GANTT_ROW} px per row inside a scrolling
 *   frame and only the rows in view are put on screen (`cullScene`); exports and print get every row.
 */
import { memo, useCallback, useDeferredValue, useEffect, useId, useMemo, useRef, useState, type CSSProperties, type ReactElement, type ReactNode } from 'react';
import type { AccessibleDescription, ChartSpec, DataTable, DatumRef, Scalar, Scene, TableSortSpec } from '@chartmaker/contracts';
import { compileChart, cullScene, ganttSummaryGroup, mountChart, nextTableSort, tableColumnFields, tableRows, toggleCollapsedGroup, type ChartView as MountedChart, type CompileResult, type InteractionEvent, type TooltipModel } from '@chartmaker/chart-engine';
import { useGanttCollapse } from '../state/ganttCollapse';
import { hasMissingPicture } from '../state/tabPictures';
import { shownTables } from '../exports/tableRegistry';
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
  /** Render the accessible data-table view and its "View as table" toggle (default true). */
  dataTable?: boolean;
  /** Title token values (EL-03: `{dataset}`, `{team}`, `{hull}`, `{dataDate}`, `{filter:<field>}`). */
  textTokens?: Record<string, string>;
  /** Extra layer over the chart in chart coordinates (Explore's drag / resize handles, EL-05). */
  overlay?(scene: Scene): ReactNode;
  /**
   * Table visuals: the user changed the in-visual sort (header click or the "Sort table" select). When given, the
   * sort is the caller's (Explore keeps it in the chart, so it is saved and shared); otherwise it is kept here for
   * the view (dashboard tiles, template views).
   */
  onTableSort?(sort: TableSortSpec | undefined): void;
}

/** A spec with the table visual's sort replaced (undefined = the data's order). */
export function withTableSort(spec: ChartSpec, sort: TableSortSpec | undefined): ChartSpec {
  const table = { ...(spec.options?.table ?? {}) };
  if (sort) table.sort = sort;
  else delete table.sort;
  return { ...spec, options: { ...(spec.options ?? {}), table } };
}

/**
 * The accessible data-table view of a chart: the engine's summary and table. Collapsed it is visually hidden (screen
 * readers still read it); expanded it is shown under the chart.
 */
export function ChartTableView({ id, description, open }: { id: string; description: AccessibleDescription; open: boolean }): ReactElement {
  const { summary, table } = description;
  return (
    <div id={id} className={open ? 'chart-table-view' : 'sr-only'} data-testid="chart-table-view" data-open={open || undefined}>
      <p className="small">{summary}</p>
      <div className={open ? 'table-wrap' : undefined} tabIndex={open ? 0 : undefined} style={open ? { maxHeight: 280 } : undefined}>
        <table className="table">
          <caption className={open ? 'small muted' : undefined} style={{ captionSide: 'top', textAlign: 'left' }}>
            {table.caption}
          </caption>
          <thead>
            <tr>
              {table.columns.map((c, i) => (
                <th key={i} scope="col" className={i ? 'num' : undefined}>
                  {c}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {table.rows.map((r, ri) => (
              <tr key={ri}>
                {r.map((v, ci) =>
                  ci === 0 ? (
                    <th key={ci} scope="row">
                      {v}
                    </th>
                  ) : (
                    <td key={ci} className="num">
                      {v}
                    </td>
                  ),
                )}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

/** The table view re-renders only when its description or toggle changes. */
const MemoTableView = memo(ChartTableView);

const WEEK = /^\d{4}-W\d{2}$/;

/** Gantt charts with more activities than this are virtualised on screen (BX-32). */
export const GANTT_VIRTUAL_MIN = 150;
/** Row height (px) of a virtualised Gantt. */
export const GANTT_ROW = 20;
/** Rows drawn above and below the visible band (px), so fast scrolling does not show gaps. */
const OVERSCAN = 600;
/** The band snaps to this step (px), so small scrolls do not redraw. */
const BAND_STEP = 200;

/** Gantt layout facts of a spec + data: the group values and how many rows a virtualised chart has. */
function ganttInfo(spec: ChartSpec, data: DataTable, collapsed: readonly string[]): { groups: string[]; rows: number; virtual: boolean } | null {
  if (spec.type !== 'gantt') return null;
  const x = typeof spec.encodings.x === 'string' ? spec.encodings.x : undefined;
  const n = x ? (data.columns[x]?.length ?? 0) : (Object.values(data.columns)[0]?.length ?? 0);
  const g = spec.options?.gantt?.group;
  const col = g ? data.columns[g] : undefined;
  const groups: string[] = [];
  let rows = n;
  if (col) {
    const seen = new Map<string, number>();
    for (let i = 0; i < col.length; i++) {
      const v = col[i];
      const k = v === null || v === undefined || v === '' ? '(no group)' : String(v);
      if (!seen.has(k)) groups.push(k);
      seen.set(k, (seen.get(k) ?? 0) + 1);
    }
    const hidden = groups.filter((k) => collapsed.includes(k)).reduce((s, k) => s + (seen.get(k) ?? 0), 0);
    rows = n - hidden + groups.length;
  }
  return { groups, rows, virtual: n > GANTT_VIRTUAL_MIN };
}

/** True when the scene has a zoomable x scale (cartesian charts). */
function zoomable(scene: Scene | null, spec: ChartSpec): boolean {
  return !!scene && spec.interaction?.zoom?.enabled !== false && scene.meta.scales.some((s) => s.axis === 'x');
}

/** A mounted, interactive engine chart that follows the container width. */
export function InteractiveChart(props: InteractiveChartProps): ReactElement {
  const { data, height, instanceId, theme, headingLevel, textTokens } = props;
  const isTable = props.spec.type === 'table';
  // In-visual sort of a table (BX-55): the caller's (in the spec) or this view's own.
  const [localSort, setLocalSort] = useState<TableSortSpec | undefined>(props.spec.options?.table?.sort);
  useEffect(() => setLocalSort(props.spec.options?.table?.sort), [props.spec.id, JSON.stringify(props.spec.options?.table?.sort ?? null)]);
  const controlled = !!props.onTableSort;
  const tableSort = controlled ? props.spec.options?.table?.sort : localSort;
  const spec = useMemo(() => (isTable && !controlled && tableSort !== props.spec.options?.table?.sort ? withTableSort(props.spec, tableSort) : props.spec), [props.spec, isTable, controlled, tableSort]);
  const latestSort = useRef(props.onTableSort);
  latestSort.current = props.onTableSort;
  const setSort = useCallback((next: TableSortSpec | undefined) => {
    const cb = latestSort.current;
    if (cb) cb(next);
    else setLocalSort(next);
  }, []);
  const host = useRef<HTMLDivElement>(null);
  const wrap = useRef<HTMLDivElement>(null);
  const mounted = useRef<MountedChart | null>(null);
  const latest = useRef(props);
  latest.current = props;
  const tooltipId = useId();
  const tableViewId = useId();
  const [tableOpen, setTableOpen] = useState(false);
  const withTable = props.dataTable !== false;
  const [width, setWidth] = useState(0);
  const [viewport, setViewport] = useState<Viewport | null>(null);
  const [hidden, setHidden] = useState<string[]>([]);
  const [tip, setTip] = useState<{ model: TooltipModel; datum: DatumRef | null } | null>(null);
  const [source, setSource] = useState<{ subject: string; datum: DatumRef } | null>(null);
  const hideTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const overTip = useRef(false);
  const wheelZoom = useChartPrefs((s) => s.wheelZoom);
  // Gantt (BX-32): collapsed groups of this chart, else the ones saved with the spec.
  const storedCollapse = useGanttCollapse((s) => s.byChart[instanceId]);
  const collapsed = useMemo(() => (spec.type === 'gantt' ? (storedCollapse ?? spec.options?.gantt?.collapsedGroups ?? []) : []), [spec, storedCollapse]);
  const effSpec = useMemo((): ChartSpec => (spec.type === 'gantt' && storedCollapse ? { ...spec, options: { ...spec.options, gantt: { ...spec.options?.gantt, collapsedGroups: storedCollapse } } } : spec), [spec, storedCollapse]);
  const gantt = useMemo(() => ganttInfo(spec, data, collapsed), [spec, data, collapsed]);
  const virtual = !!gantt?.virtual;
  const compileHeight = virtual && gantt ? Math.max(height, gantt.rows * GANTT_ROW + 120) : height;
  const scroller = useRef<HTMLDivElement>(null);
  const [band, setBand] = useState<[number, number]>([0, height + OVERSCAN]);
  const [printing, setPrinting] = useState(false);
  // App-wide "don't rely on colour alone" (IA-15); a chart's own setting wins.
  const distinctPatterns = useChartPrefs((s) => s.distinctPatterns);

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
      return compileChart(effSpec, data, {
        width,
        height: compileHeight,
        ...(theme ? { theme } : {}),
        instanceId,
        ...(headingLevel ? { headingLevel } : {}),
        ...(viewport ? { viewport } : {}),
        ...(hidden.length ? { hiddenSeries: hidden } : {}),
        ...(textTokens ? { textTokens } : {}),
        ...(distinctPatterns ? { distinctPatterns } : {}),
      });
    } catch (e) {
      return e instanceof Error ? e : new Error(String(e));
    }
  }, [effSpec, data, width, compileHeight, theme, instanceId, headingLevel, viewport, hidden, textTokens, distinctPatterns]);
  const scene = compiled && !(compiled instanceof Error) ? compiled.scene : null;
  const sceneRef = useRef(scene);
  sceneRef.current = scene;
  // Row virtualisation: the screen gets only the marks near the visible band; exports (onScene) and print get all.
  const shown = useMemo(() => (scene && virtual && !printing ? cullScene(scene, band[0], band[1]) : scene), [scene, virtual, printing, band]);
  useEffect(() => {
    if (!virtual) return;
    const before = (): void => setPrinting(true);
    const after = (): void => setPrinting(false);
    window.addEventListener('beforeprint', before);
    window.addEventListener('afterprint', after);
    return () => {
      window.removeEventListener('beforeprint', before);
      window.removeEventListener('afterprint', after);
    };
  }, [virtual]);
  const raf = useRef<number | null>(null);
  const onScroll = (): void => {
    if (raf.current !== null) return;
    const run = (): void => {
      raf.current = null;
      const el = scroller.current;
      if (!el) return;
      const top = el.scrollTop - (host.current ? host.current.offsetTop - el.offsetTop : 0);
      const view = el.clientHeight || height;
      const next: [number, number] = [Math.floor((top - OVERSCAN) / BAND_STEP) * BAND_STEP, Math.ceil((top + view + OVERSCAN) / BAND_STEP) * BAND_STEP];
      setBand((b) => (b[0] === next[0] && b[1] === next[1] ? b : next));
    };
    raf.current = typeof requestAnimationFrame === 'function' ? requestAnimationFrame(run) : (run(), null);
  };
  useEffect(() => () => void (raf.current !== null && typeof cancelAnimationFrame === 'function' && cancelAnimationFrame(raf.current)), []);
  const setCollapsed = (groups: string[]): void => useGanttCollapse.getState().set(instanceId, groups);
  // The accessible table follows the scene after the next frame, so a filter change redraws the chart first
  // (SPEC §5 filter-change budget); it is hidden on screen meanwhile and screen readers get it a frame later.
  const [deferredDescription, setDeferredDescription] = useState<AccessibleDescription | null>(null);
  const nextDescription = useDeferredValue(scene?.meta.description ?? null);
  useEffect(() => {
    let t: ReturnType<typeof setTimeout> | undefined;
    const apply = (): void => {
      t = setTimeout(() => setDeferredDescription(nextDescription), 0);
    };
    const raf = typeof requestAnimationFrame === 'function' ? requestAnimationFrame(apply) : undefined;
    if (raf === undefined) apply();
    return () => {
      if (raf !== undefined && typeof cancelAnimationFrame === 'function') cancelAnimationFrame(raf);
      if (t) clearTimeout(t);
    };
  }, [nextDescription]);

  useEffect(() => {
    latest.current.onScene?.(scene);
    latest.current.onCompiled?.(compiled);
  }, [scene, compiled]);

  // The rows as shown, for "Export table" (BX-55): a table visual in its sort, any other chart's plotted data.
  useEffect(() => {
    shownTables.set(instanceId, () => tableRows(spec, data));
  }, [instanceId, spec, data]);
  useEffect(() => () => void shownTables.delete(instanceId), [instanceId]);
  const sortFields = useMemo(() => (isTable ? tableColumnFields(spec, data.fields) : []), [isTable, spec, data]);
  const fieldLabelOf = (f: string): string => spec.options?.table?.columns?.find((c) => c.field === f)?.label ?? data.fields.find((d) => d.name === f)?.label ?? f;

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
          // Gantt: a summary row collapses / expands its group instead of cross-filtering (BX-32).
          if (p.spec.type === 'gantt' && typeof p.spec.encodings.x === 'string') {
            const group = ganttSummaryGroup(sceneRef.current, e.datum, p.spec.encodings.x);
            if (group !== null) {
              const cur = useGanttCollapse.getState().byChart[p.instanceId] ?? p.spec.options?.gantt?.collapsedGroups ?? [];
              useGanttCollapse.getState().set(p.instanceId, toggleCollapsedGroup(cur, group));
              mounted.current?.controller.clearSelection();
              return;
            }
          }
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
    if (!el || !shown) return;
    if (!mounted.current) mountNow(el, shown);
    else mounted.current.update(shown);
  }, [shown]);
  // A different spec or wheel preference remounts (the controller keeps the spec's interaction settings).
  useEffect(() => {
    if (!mounted.current || !shown || !host.current) return;
    mounted.current.destroy();
    mountNow(host.current, shown);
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

  const canZoom = zoomable(scene, spec) && !virtual;
  const groupTools = !!gantt && gantt.groups.length > 1;
  const fieldLabel = (f: string): string => data.fields.find((d) => d.name === f || d.semantic === f)?.label ?? f;
  const missingPicture = useMemo(() => hasMissingPicture(spec), [spec]);
  const problems = compiled instanceof Error ? [compiled.message] : (compiled?.diagnostics ?? []).filter((d) => d.level === 'error').map((d) => d.message);

  // Tooltip placement: right/below the anchor, flipped near the right/bottom edges.
  const tipStyle = (m: TooltipModel): CSSProperties => {
    const flipX = m.x > width * 0.6;
    const flipY = m.y > height * 0.55;
    // A virtualised Gantt scrolls inside its frame: the scene's y is offset by the scroll.
    const dy = virtual ? (scroller.current?.scrollTop ?? 0) : 0;
    return {
      left: m.x + (flipX ? -12 : 12),
      top: m.y - dy + (flipY ? -12 : 12),
      transform: `translate(${flipX ? '-100%' : '0'}, ${flipY ? '-100%' : '0'})`,
    };
  };

  return (
    <div style={{ margin: 0, minWidth: 0 }}>
      {problems.length ? <p className="callout warning small">{problems.join(' ')}</p> : null}
      {missingPicture ? (
        <p className="callout info small" data-testid="picture-not-kept">
          A picture fill is shown in grey: pictures stay in the browser tab that chose them and are not saved with the chart. Choose the picture again in the chart's
          fill settings.
        </p>
      ) : null}
      {canZoom || groupTools || (withTable && scene) ? (
        <div className="row chart-zoom" role="toolbar" aria-label={canZoom ? 'Chart zoom' : 'Chart tools'} style={{ justifyContent: 'flex-end', gap: 2 }}>
          {groupTools && gantt ? (
            <>
              <span className="xs muted gantt-hint">Click a group row to collapse or expand it</span>
              <button type="button" className="btn sm ghost" onClick={() => setCollapsed(gantt.groups)} disabled={collapsed.length >= gantt.groups.length}>
                Collapse all
              </button>
              <button type="button" className="btn sm ghost" onClick={() => setCollapsed([])} disabled={collapsed.length === 0}>
                Expand all
              </button>
            </>
          ) : null}
          {isTable && scene && sortFields.length ? (
            // Keyboard alternative to clicking a column header (BX-55).
            <select
              className="select sm"
              aria-label="Sort table"
              value={tableSort ? `${tableSort.field}:${tableSort.direction}` : ''}
              onChange={(e) => {
                const [f, d] = e.target.value.split(':');
                setSort(f && (d === 'asc' || d === 'desc') ? { field: f, direction: d } : undefined);
              }}
              style={{ width: 'auto', maxWidth: 220 }}
            >
              <option value="">Data order</option>
              {sortFields.flatMap((f) => [
                <option key={`${f}:asc`} value={`${f}:asc`}>
                  {fieldLabelOf(f)} ▲ ascending
                </option>,
                <option key={`${f}:desc`} value={`${f}:desc`}>
                  {fieldLabelOf(f)} ▼ descending
                </option>,
              ])}
            </select>
          ) : null}
          {withTable && scene ? (
            <IconButton icon="table" size="sm" label="View as table" aria-expanded={tableOpen} aria-controls={tableViewId} onClick={() => setTableOpen((o) => !o)} />
          ) : null}
          {!canZoom ? null : hidden.length ? (
            <button type="button" className="btn sm ghost" onClick={() => setHidden([])}>
              Show all series
            </button>
          ) : null}
          {canZoom ? (
            <>
              <IconButton icon="plus" size="sm" label="Zoom in" shortcut="+" onClick={() => mounted.current?.controller.zoomIn()} />
              <IconButton icon="minus" size="sm" label="Zoom out" shortcut="−" onClick={() => mounted.current?.controller.zoomOut()} />
              <IconButton icon="zoomReset" size="sm" label="Reset zoom" shortcut="0" disabled={!viewport} onClick={() => mounted.current?.controller.resetZoom()} />
            </>
          ) : null}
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
          // A table header click cycles that column's sort: ascending, descending, none (BX-55).
          const header = isTable && el ? /-table-header-(\d+)$/.exec(el.id) : null;
          const field = header ? sortFields[Number(header[1])] : undefined;
          if (field) {
            setSort(nextTableSort(tableSort, field));
            return;
          }
          if (el && props.onMarkClick) props.onMarkClick(el.id);
        }}
      >
        {/* One stable host (the mount stays bound to it); the wrapper scrolls only for a virtualised Gantt. */}
        <div
          ref={scroller}
          onScroll={virtual ? onScroll : undefined}
          {...(virtual && compileHeight > height ? { className: 'chart-vscroll', 'data-testid': 'gantt-scroll', tabIndex: 0, role: 'region', 'aria-label': `Activities (${gantt?.rows ?? 0} rows, scrolls)`, style: { maxHeight: height, overflowY: 'auto' as const } } : {})}
        >
          <div ref={host} className="engine-chart" data-testid="engine-chart" {...(virtual ? { 'data-virtual': 'true' } : {})} style={{ minHeight: virtual ? compileHeight : height }} />
        </div>
        {scene && props.overlay ? props.overlay(scene) : null}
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
      {withTable && deferredDescription ? <MemoTableView id={tableViewId} description={deferredDescription} open={tableOpen} /> : null}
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
