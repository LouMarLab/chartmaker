/**
 * Dashboards: responsive grid of chart, KPI, text and findings tiles with drag/resize (pointer and keyboard),
 * shared filters, cross-filtering, saved as `dashboard` definitions.
 */
import { useEffect, useMemo, useRef, useState, type KeyboardEvent, type PointerEvent, type ReactElement } from 'react';
import type { ChartDefinitionBody, DashboardBody, DashboardItem, DefinitionRef, Scalar } from '@chartmaker/contracts';
import { useDashboard, useTemplateOrigin } from '../templates/openStore';
import { addTile, moveTile, newDashboard, removeTile, resizeTile, responsiveGrid, type TilePlacement } from '../dashboards/layout';
import { useElementWidth } from '../lib/useElementWidth';
import { DefinitionBar } from '../components/DefinitionBar';
import { ChartTile, InsightsTile, KpiTile } from '../components/ChartTile';
import { InspectorContent } from '../shell/Inspector';
import { IconButton, Menu, EmptyState } from '../components/ui';
import { Icon } from '../components/Icon';
import { useFilterStore } from '../filters/filterStore';
import { describeClause, mergedClauses } from '../filters/model';
import { useBuilder } from '../explore/builderStore';
import { pasteStyle } from '@chartmaker/inspector';
import { toChartSpec } from '../integration/charts';
import { definitions, listDefinitions, useDefinitions } from '../definitions/definitionsStore';
import { toast } from '../state/toastStore';
import { emptyFilterState } from '../filters/model';
import { ShareLinkDialog, copyChartLink, linkFilters } from '../explore/ShareLink';
import type { DefinitionRecord } from '../definitions/types';
import { tableForKind, useActiveDataset } from '../state/sessionStore';
import { uid } from '../lib/format';
import { RichText } from '../components/RichText';
import { TemplateBanner } from '../templates/TemplateBanner';
import { BoardExportMenu, ChartExportMenu, dashboardToReport } from '../exports/ChartExportMenu';
import { ChartFindingsBadge } from '../components/ChartFindings';
import { dataSourceOf } from '../templates/dataSource';
import { builderTags } from '../explore/chartSpec';
import type { CanonicalTableName } from '@chartmaker/contracts';

/** The canonical table a chart tile reads (template data source, else the builder's table, else weekly PvA). */
function tileTable(item: DashboardItem): CanonicalTableName {
  const spec = item.chart && 'spec' in item.chart ? item.chart.spec : undefined;
  const ds = spec ? dataSourceOf(spec) : null;
  if (ds && 'table' in ds) return ds.table;
  return ((spec ? builderTags(spec).table : undefined) as CanonicalTableName | undefined) ?? 'fact_weekly';
}

export { useDashboard };

/**
 * "Copy link to this chart" on a chart tile (QA improvement 8): the tile's chart (inline or saved) as an Explore
 * link with the dashboard's filters and the tile's pinned ones. Template charts read a model or template data
 * source that Explore does not open, so they get a message instead.
 */
async function copyTileLink(item: DashboardItem, ignoreShared?: boolean): Promise<void> {
  try {
    const chart = item.chart;
    if (!chart) return;
    const body: ChartDefinitionBody = 'spec' in chart ? chart : (await definitions().get<ChartDefinitionBody>(chart.ref)).body;
    if (dataSourceOf(body.spec)) {
      toast('info', 'This tile is a template chart', 'Template charts cannot be opened in Explore from a link; share the dashboard instead.');
      return;
    }
    const state = ignoreShared ? { ...emptyFilterState() } : useFilterStore.getState().state;
    const pinned = body.pinnedFilters?.length ? { clauses: body.pinnedFilters, mode: body.pinnedMode ?? 'merge' } : undefined;
    await copyChartLink(body.spec, body.datasetKinds ?? [], linkFilters(state, pinned));
  } catch (e) {
    toast('error', 'Could not make the link', e instanceof Error ? e.message : String(e));
  }
}

function Tile({ item, d, selected, onSelect, filters, place }: { item: DashboardItem; d: DashboardBody; selected: boolean; onSelect(): void; filters: ReturnType<typeof mergedClauses>; place: TilePlacement }): ReactElement {
  const apply = useDashboard((s) => s.apply);
  const crossFilter = useFilterStore((s) => s.crossFilter);
  const painter = useBuilder((s) => s.painterActive);
  const [drag, setDrag] = useState<{ mode: 'move' | 'resize'; x0: number; y0: number; dx: number; dy: number } | null>(null);
  const ref = useRef<HTMLDivElement>(null);
  const unit = (): { cw: number; rh: number } => {
    const grid = ref.current?.parentElement;
    const gap = d.layout.gap ?? 12;
    const width = grid?.clientWidth ?? 1200;
    return { cw: (width + gap) / d.layout.columns, rh: d.layout.rowHeight + gap };
  };
  const start = (mode: 'move' | 'resize') => (e: PointerEvent<HTMLElement>) => {
    if (e.button !== 0) return;
    if ((e.target as HTMLElement).closest('button') && mode === 'move') return;
    e.preventDefault();
    (e.currentTarget as Element).setPointerCapture?.(e.pointerId);
    setDrag({ mode, x0: e.clientX, y0: e.clientY, dx: 0, dy: 0 });
  };
  const onMove = (e: PointerEvent<HTMLElement>): void => {
    if (drag) setDrag({ ...drag, dx: e.clientX - drag.x0, dy: e.clientY - drag.y0 });
  };
  const onUp = (): void => {
    if (!drag) return;
    const { cw, rh } = unit();
    const gx = Math.round(drag.dx / cw);
    const gy = Math.round(drag.dy / rh);
    if (gx || gy) apply(drag.mode === 'move' ? 'Move tile' : 'Resize tile', (doc) => (drag.mode === 'move' ? moveTile(doc, item.id, gx, gy) : resizeTile(doc, item.id, gx, gy)));
    setDrag(null);
  };
  const onKey = (e: KeyboardEvent<HTMLDivElement>): void => {
    if (e.target !== e.currentTarget) return;
    const dirs: Record<string, [number, number]> = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] };
    const v = dirs[e.key];
    if (v) {
      e.preventDefault();
      apply(e.shiftKey ? 'Resize tile' : 'Move tile', (doc) => (e.shiftKey ? resizeTile(doc, item.id, v[0], v[1]) : moveTile(doc, item.id, v[0], v[1])), `${e.shiftKey ? 'resize' : 'move'}:${item.id}`);
    } else if (e.key === 'Delete') {
      e.preventDefault();
      apply('Remove tile', (doc) => removeTile(doc, item.id));
    } else if (e.key === 'Enter') onSelect();
  };
  const onCross = d.crossFilter ? (field: string, value: Scalar) => crossFilter({ id: `cross:${field}`, kind: 'values', field, mode: 'include', values: [value] }) : undefined;
  const style = drag
    ? { transform: drag.mode === 'move' ? `translate(${drag.dx}px, ${drag.dy}px)` : undefined, zIndex: 5 }
    : undefined;
  const sizeStyle = drag?.mode === 'resize' ? { width: `calc(100% + ${drag.dx}px)`, height: `calc(100% + ${drag.dy}px)` } : undefined;
  return (
    <div
      ref={ref}
      className="dash-tile"
      tabIndex={0}
      role="group"
      aria-label={`${item.title ?? item.kind} tile, column ${item.x + 1}, row ${item.y + 1}, ${item.w} by ${item.h}. Arrow keys move, Shift+arrows resize, Delete removes.`}
      aria-current={selected ? 'true' : undefined}
      data-dragging={!!drag}
      style={{
        gridColumn: place.colStart ? `${place.colStart} / span ${place.colSpan}` : `span ${place.colSpan}`,
        gridRow: place.rowStart ? `${place.rowStart} / span ${place.rowSpan}` : `span ${place.rowSpan}`,
        ...style,
        ...sizeStyle,
        outline: selected ? '2px solid var(--c-accent)' : undefined,
      }}
      onKeyDown={onKey}
      onFocus={onSelect}
      onClick={() => {
        onSelect();
        if (painter && item.kind === 'chart') {
          const paint = useBuilder.getState().takePaint();
          if (paint && item.chart && 'spec' in item.chart) {
            const chart = item.chart;
            apply('Format painter', (doc) => ({ ...doc, items: doc.items.map((i) => (i.id === item.id ? { ...i, chart: { ...chart, spec: pasteStyle(chart.spec, { element: paint.element }, paint) } } : i)) }));
          }
        }
      }}
    >
      <div className="dash-tile-head" onPointerDown={start('move')} onPointerMove={onMove} onPointerUp={onUp}>
        <Icon name="drag" size="sm" />
        <h3 title={item.title ?? item.kind}>{item.title ?? item.kind}</h3>
        {item.kind === 'chart' ? <ChartFindingsBadge table={tileTable(item)} filters={item.ignoreSharedFilters ? [] : filters} title={item.title ?? 'Chart'} compact /> : null}
        {item.kind === 'chart' ? <ChartExportMenu instanceId={item.id} title={item.title ?? 'Chart'} extraItems={[{ label: 'Copy link to this chart', icon: 'copy', onSelect: () => void copyTileLink(item, item.ignoreSharedFilters) }]} /> : null}
        <IconButton icon="x" size="sm" label={`Remove ${item.title ?? 'tile'}`} onClick={() => apply('Remove tile', (doc) => removeTile(doc, item.id))} />
      </div>
      <div className={`dash-tile-body${item.kind === 'kpi' ? ' kpi-body' : ''}`} {...(item.kind === 'insights' || item.kind === 'text' ? { tabIndex: 0, role: 'region', 'aria-label': item.title ?? item.kind } : {})}>
        {/* The tile header shows the title, so the chart does not draw it a second time (CM-20). */}
        {item.kind === 'chart' ? <ChartTile instanceId={item.id} chart={item.chart} filters={item.ignoreSharedFilters ? [] : filters} height={Math.max(120, item.h * d.layout.rowHeight - 70)} hideTitle {...(onCross ? { onCrossFilter: onCross } : {})} /> : null}
        {item.kind === 'kpi' && item.kpi ? <KpiTile kpi={item.kpi} filters={item.ignoreSharedFilters ? [] : filters} instanceId={item.id} /> : null}
        {item.kind === 'text' ? <RichText text={item.text?.text ?? ''} className="small" /> : null}
        {item.kind === 'insights' ? <InsightsTile max={item.insights?.max ?? 5} /> : null}
      </div>
      <button
        type="button"
        className="dash-resize"
        aria-label={`Resize ${item.title ?? 'tile'} (or Shift+arrow keys)`}
        tabIndex={-1}
        onPointerDown={start('resize')}
        onPointerMove={onMove}
        onPointerUp={onUp}
      />
    </div>
  );
}

/** The Dashboards page. */
export default function DashboardsPage(): ReactElement {
  const dash = useDashboard();
  const d = dash.doc;
  const filterState = useFilterStore((s) => s.state);
  const dataset = useActiveDataset();
  const builderSpec = useBuilder((s) => s.spec);
  const client = useDefinitions((s) => s.client);
  const revision = useDefinitions((s) => s.revision);
  const [charts, setCharts] = useState<DefinitionRecord<ChartDefinitionBody>[]>([]);
  const [selected, setSelected] = useState<string | null>(null);
  useEffect(() => {
    void listDefinitions('chart')
      .then((c) => setCharts(c as DefinitionRecord<ChartDefinitionBody>[]))
      .catch(() => undefined);
  }, [client, revision]);
  const filters = useMemo(() => {
    const shared = d.sharedFilters.filter((c) => c.enabled !== false);
    return d.filterScope === 'dashboard' ? [...shared, ...(filterState.crossFilter ?? [])] : [...mergedClauses(filterState), ...shared];
  }, [d, filterState]);
  const table = tableForKind(dataset?.kind);
  const add = (item: Omit<DashboardItem, 'x' | 'y' | 'id'>): void => {
    const id = uid('tile');
    dash.apply(`Add ${item.kind} tile`, (doc) => addTile(doc, { ...item, id }));
    setSelected(id);
  };
  const sel = d.items.find((i) => i.id === selected);
  const origin = useTemplateOrigin((s) => s.dashboard);
  // Breakpoints follow the grid's own width, not the window's (CM-17).
  const [gridRef, gridWidth] = useElementWidth<HTMLDivElement>();
  const grid = useMemo(() => responsiveGrid(d.items, d.layout.columns, gridWidth, d.layout.gap ?? 12), [d.items, d.layout.columns, d.layout.gap, gridWidth]);
  const byId = useMemo(() => new Map(d.items.map((i) => [i.id, i])), [d.items]);

  return (
    <div className="stack" style={{ gap: 16 }}>
      <div className="page-header">
        <div className="grow">
          <h1>Dashboards</h1>
          <p>Arrange charts, KPIs, text and findings on a grid. Drag a tile by its title bar, resize from the corner, or use the arrow keys.</p>
        </div>
        <ShareLinkDialog />
        <DefinitionBar type="dashboard" noun="dashboard" store={useDashboard} newDoc={newDashboard} toBody={(x) => x} fromBody={(b: DashboardBody) => b} defaultName={origin?.name ?? 'Dashboard'} />
      </div>
      {origin && !dash.saved ? <TemplateBanner origin={origin} onDismiss={() => useTemplateOrigin.getState().set('dashboard', null)} /> : null}
      <div className="row" role="toolbar" aria-label="Add tiles">
        <Menu
          label="Add chart tile"
          align="start"
          trigger={
            <button type="button" className="btn">
              <Icon name="chart" size="sm" /> Add chart
            </button>
          }
          items={[
            { label: `Current Explore chart (“${builderSpec.title}”)`, onSelect: () => add({ kind: 'chart', w: 6, h: 4, title: builderSpec.title, chart: { spec: toChartSpec(builderSpec) } }) },
            ...(charts.length ? (['separator', { heading: 'Saved charts' }] as const) : []),
            ...charts.map((c) => ({ label: c.name, onSelect: () => add({ kind: 'chart', w: 6, h: 4, title: c.name, chart: { ref: c.id } as DefinitionRef }) })),
          ]}
        />
        <button
          type="button"
          className="btn"
          onClick={() =>
            add({ kind: 'kpi', w: 3, h: 2, title: 'KPI', kpi: { table, label: table === 'fact_weekly' ? 'Actual hours' : 'Remaining hours', measure: { as: 'v', agg: 'sum', field: table === 'fact_weekly' ? 'actual' : 'remaining' }, format: '#,##0' } })
          }
        >
          <Icon name="plus" size="sm" /> KPI
        </button>
        <button type="button" className="btn" onClick={() => add({ kind: 'text', w: 4, h: 2, title: 'Note', text: { text: 'Write a note…' } })}>
          <Icon name="plus" size="sm" /> Text
        </button>
        <button type="button" className="btn" onClick={() => add({ kind: 'insights', w: 6, h: 3, title: 'Top findings', insights: { max: 5 } })}>
          <Icon name="lightbulb" size="sm" /> Findings
        </button>
        <span className="header-spacer" />
        {d.items.length ? (
          <BoardExportMenu
            label="Export dashboard"
            title={dash.saved?.name ?? origin?.name ?? 'Dashboard'}
            layout={() => dashboardToReport(useDashboard.getState().doc)}
            charts={() => useDashboard.getState().doc.items.filter((i) => i.kind === 'chart').map((i) => ({ id: i.id, title: i.title ?? 'Chart' }))}
          />
        ) : null}
      </div>
      {d.items.length === 0 ? (
        <EmptyState
          icon="grid"
          title="An empty dashboard"
          action={
            <a className="btn sm" href="#/templates">
              Start from a template
            </a>
          }
        >
          Add a chart, KPI, text block or the top findings – or start from a built-in template such as the per-team Planned vs Actual dashboard. Filters in the left panel apply to every tile; tiles can cross-filter each other.
        </EmptyState>
      ) : (
        <div
          ref={gridRef}
          className="dash-grid"
          data-layout={grid.mode}
          style={{ ['--cols' as string]: d.layout.columns, ['--row-h' as string]: `${d.layout.rowHeight}px`, ['--gap' as string]: `${d.layout.gap ?? 12}px` }}
          aria-label="Dashboard grid"
          role="region"
        >
          {grid.order.map((id) => {
            const i = byId.get(id)!;
            return <Tile key={i.id} item={i} d={d} selected={i.id === selected} onSelect={() => setSelected(i.id)} filters={filters} place={grid.placements.get(id)!} />;
          })}
        </div>
      )}
      <InspectorContent title={sel ? `Tile: ${sel.title ?? sel.kind}` : 'Dashboard'}>
        <div className="stack">
          {sel ? (
            <>
              <div className="field">
                <label htmlFor="tile-title">Title</label>
                <input id="tile-title" className="input" value={sel.title ?? ''} onChange={(e) => dash.apply('Rename tile', (doc) => ({ ...doc, items: doc.items.map((i) => (i.id === sel.id ? { ...i, title: e.target.value } : i)) }), `title:${sel.id}`)} />
              </div>
              {sel.kind === 'text' ? (
                <div className="field">
                  <label htmlFor="tile-text">Text</label>
                  <textarea id="tile-text" className="textarea" value={sel.text?.text ?? ''} onChange={(e) => dash.apply('Edit text', (doc) => ({ ...doc, items: doc.items.map((i) => (i.id === sel.id ? { ...i, text: { ...i.text, text: e.target.value } } : i)) }), `text:${sel.id}`)} />
                </div>
              ) : null}
              {sel.kind === 'kpi' && sel.kpi ? (
                <div className="field">
                  <label htmlFor="tile-kpi-label">KPI label</label>
                  <input id="tile-kpi-label" className="input" value={sel.kpi.label} onChange={(e) => dash.apply('Edit KPI', (doc) => ({ ...doc, items: doc.items.map((i) => (i.id === sel.id && i.kpi ? { ...i, kpi: { ...i.kpi, label: e.target.value } } : i)) }), `kpi:${sel.id}`)} />
                </div>
              ) : null}
              <label className="check">
                <input type="checkbox" checked={!!sel.ignoreSharedFilters} onChange={(e) => dash.apply('Toggle filters', (doc) => ({ ...doc, items: doc.items.map((i) => (i.id === sel.id ? { ...i, ignoreSharedFilters: e.target.checked } : i)) }))} />
                Ignore dashboard filters
              </label>
              <p className="xs muted">
                Position: column {sel.x + 1}, row {sel.y + 1}, size {sel.w} × {sel.h}.
              </p>
              <hr />
            </>
          ) : null}
          <h3 className="section-label">Shared filters</h3>
          {d.sharedFilters.length ? (
            <ul className="small" style={{ margin: 0, paddingLeft: 18 }}>
              {d.sharedFilters.map((c) => (
                <li key={c.id}>{describeClause(c)}</li>
              ))}
            </ul>
          ) : (
            <p className="xs muted">None – tiles follow the global filter panel.</p>
          )}
          <div className="row">
            <button type="button" className="btn sm" onClick={() => dash.apply('Set shared filters', (doc) => ({ ...doc, sharedFilters: filterState.global.clauses }))} disabled={filterState.global.clauses.length === 0}>
              Use current filters
            </button>
            <button type="button" className="btn sm" onClick={() => dash.apply('Clear shared filters', (doc) => ({ ...doc, sharedFilters: [] }))} disabled={d.sharedFilters.length === 0}>
              Clear
            </button>
          </div>
          <label className="check">
            <input type="checkbox" checked={d.filterScope === 'dashboard'} onChange={(e) => dash.apply('Filter scope', (doc) => ({ ...doc, filterScope: e.target.checked ? 'dashboard' : 'global' }))} />
            Ignore the global filter panel
          </label>
          <label className="check">
            <input type="checkbox" checked={!!d.crossFilter} onChange={(e) => dash.apply('Cross-filter', (doc) => ({ ...doc, crossFilter: e.target.checked }))} />
            Clicking a mark cross-filters the other tiles
          </label>
        </div>
      </InspectorContent>
    </div>
  );
}
