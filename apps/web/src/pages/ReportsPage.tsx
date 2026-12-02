/**
 * Report builder: page size (Letter, A4, A3, 11×17) and orientation, margins, layout grid, headers/footers with
 * `{dataDate} {reportWeek} {page} {pages} {datasetName} {filters} {appVersion}`, items (charts, KPIs, text, findings,
 * check summary, section titles, filter summary), page breaks (flow mode) and a preview that is what prints.
 */
import { useEffect, useMemo, useState, type CSSProperties, type ReactElement } from 'react';
import type { ChartDefinitionBody, PageOrientation, PageSize, ReportItem, ReportItemKind, ReportLayoutBody } from '@chartmaker/contracts';
import { useReport, useTemplateOrigin } from '../templates/openStore';
import { newReport, paginate, PAGE_SIZES_MM, renderTokens, reportWeekFor, type TokenContext } from '../reports/model';
import { effectiveFooter, gridBox, pageGeometry, PT_PER_MM, PX_PER_PT } from '@chartmaker/export';
import { DefinitionBar } from '../components/DefinitionBar';
import { ChartTile, InsightsTile, KpiTile } from '../components/ChartTile';
import { InspectorContent } from '../shell/Inspector';
import { Icon } from '../components/Icon';
import { Menu, Segmented } from '../components/ui';
import { useFilterStore } from '../filters/filterStore';
import { describeClause, mergedClauses } from '../filters/model';
import { useActiveDataset, useSession, tableForKind } from '../state/sessionStore';
import { useBuilder } from '../explore/builderStore';
import { toChartSpec } from '../integration/charts';
import { APP_VERSION, exportReportPdf, exportReportPptx, makeMeta, toReportExport, type ReportContent } from '../integration/exporters';
import { sceneRegistry } from '../integration/charts';
import { kpiRegistry } from '../components/ChartTile';
import { toast } from '../state/toastStore';
import { ReportTable, tableRegistry } from '../reports/ReportTable';
import { toQuerySpec, type BuilderSpec } from '../explore/model';
import type { FieldDef, TableVisualSpec } from '@chartmaker/contracts';

/** A table item showing the current Explore chart's aggregated rows (m7). */
function tableSpecOf(b: BuilderSpec, fields: readonly FieldDef[]): TableVisualSpec {
  const q = toQuerySpec(b, fields, [], []);
  return { table: q.table, groupBy: q.groupBy, measures: q.measures, ...(q.sort ? { sort: q.sort } : {}), limit: 200 };
}
import { listDefinitions, useDefinitions } from '../definitions/definitionsStore';
import type { DefinitionRecord } from '../definitions/types';
import { LIGHT } from '../theme/tokens';
import { uid, plural } from '../lib/format';
import { RichText } from '../components/RichText';
import { ChartSchemeContext } from '../theme/chartScheme';
import { TemplateBanner } from '../templates/TemplateBanner';

export { useReport };

/** Light-theme CSS variables so the printed page looks the same in either app theme. */
const LIGHT_VARS: CSSProperties = Object.fromEntries(
  Object.entries(LIGHT).map(([k, v]) => [`--c-${k.replace(/[A-Z0-9]/g, (m) => `-${m.toLowerCase()}`)}`, v]),
) as CSSProperties;

const ITEM_LABELS: Partial<Record<ReportItemKind, string>> = {
  chart: 'Chart',
  kpi: 'KPI',
  text: 'Text',
  insights: 'Top findings',
  checks: 'Check summary',
  table: 'Table',
  sectionTitle: 'Section title',
  filtersSummary: 'Filters applied',
  pageBreak: 'Page break',
};

/** Item padding (px, `.rp-item`) and the height of an item's title line in the preview. */
const ITEM_PAD = 4;
const TITLE_LINE = 16;

/**
 * Draws a chart at its printed size (the item box in points × {@link PX_PER_PT}, as the PDF/PowerPoint exporters
 * compile it) and scales it down into the preview box (CM-25). Drawn at the preview's own pixel size instead, a chart
 * with many categories (a pie of pie with 80 teams) gave the whole box to its legend and showed an empty plot, and the
 * export reused that cramped scene.
 */
function PrintScaled({ widthPx, heightPx, scale, children }: { widthPx: number; heightPx: number; scale: number; children: (size: { width: number; height: number }) => ReactElement }): ReactElement {
  const width = Math.max(40, widthPx / scale);
  const height = Math.max(40, heightPx / scale);
  return (
    // The chart's tool buttons are scaled back to their normal size (24-px targets, axe target-size).
    <div className="print-scaled" style={{ width: widthPx, height: heightPx, overflow: 'hidden', ['--unscale' as string]: 1 / scale }}>
      <div style={{ width, height, transform: `scale(${scale})`, transformOrigin: '0 0' }}>{children({ width, height })}</div>
    </div>
  );
}

function ItemContent({ item, ctx, widthPx, heightPx, scale, filters }: { item: ReportItem; ctx: TokenContext; widthPx: number; heightPx: number; scale: number; filters: ReturnType<typeof mergedClauses> }): ReactElement {
  const checks = useSession((s) => s.checks);
  switch (item.kind) {
    case 'chart': {
      // The item title is drawn above the chart (and in exports), so the chart does not repeat it; KPI specs keep
      // their own label instead of a title line.
      const showItemTitle = !!item.title && !(item.chart && 'spec' in item.chart && item.chart.spec.type === 'kpi');
      return (
        <>
          {showItemTitle ? <div style={{ fontWeight: 600, fontSize: 11, lineHeight: `${TITLE_LINE}px`, height: TITLE_LINE, overflow: 'hidden' }}>{item.title}</div> : null}
          <PrintScaled widthPx={widthPx - 2 * ITEM_PAD - 2} heightPx={heightPx - 2 * ITEM_PAD - 2 - (showItemTitle ? TITLE_LINE : 0)} scale={scale}>
            {({ height }) => <ChartTile instanceId={item.id} chart={item.chart} filters={filters} height={Math.max(60, height - 4)} dense {...(showItemTitle ? { hideTitle: true } : {})} />}
          </PrintScaled>
        </>
      );
    }
    case 'kpi':
      return item.kpi ? <KpiTile kpi={item.kpi} filters={filters} instanceId={item.id} /> : <span />;
    case 'text':
      return <RichText text={renderTokens(item.text?.text ?? '', ctx)} className="report-text" />;
    case 'sectionTitle':
      return <div style={{ fontSize: 14, fontWeight: 650, lineHeight: 1.2 }}>{renderTokens(item.text?.text ?? item.title ?? '', ctx)}</div>;
    case 'insights':
      return (
        <div style={{ fontSize: 10 }}>
          <div style={{ fontWeight: 600 }}>{item.title ?? 'Top findings'}</div>
          <InsightsTile max={item.insights?.max ?? 5} />
        </div>
      );
    case 'checks': {
      const findings = checks?.results.flatMap((r) => r.findings) ?? [];
      return (
        <div style={{ fontSize: 10 }}>
          <div style={{ fontWeight: 600 }}>{item.title ?? 'Checks'}</div>
          {plural(findings.filter((f) => f.severity === 'high').length, 'high finding')}, {plural(findings.filter((f) => f.severity === 'review').length, 'review finding')}.
        </div>
      );
    }
    case 'filtersSummary':
      return <div style={{ fontSize: 10 }}>Filters: {ctx.filters || 'none'}</div>;
    case 'table':
      return item.table ? (
        <>
          {item.title ? <div style={{ fontWeight: 600, fontSize: 11 }}>{item.title}</div> : null}
          <ReportTable id={item.id} spec={item.table} filters={filters} title={item.title} />
        </>
      ) : (
        <span />
      );
    default:
      return <span />;
  }
}

/** The Reports page. */
export default function ReportsPage(): ReactElement {
  const rep = useReport();
  const body = rep.doc;
  const dataset = useActiveDataset();
  const filterState = useFilterStore((s) => s.state);
  const builderSpec = useBuilder((s) => s.spec);
  const client = useDefinitions((s) => s.client);
  const revision = useDefinitions((s) => s.revision);
  const [charts, setCharts] = useState<DefinitionRecord<ChartDefinitionBody>[]>([]);
  const [pageIdx, setPageIdx] = useState(0);
  const [selected, setSelected] = useState<string | null>(null);
  const [zoom, setZoom] = useState(2.2);
  useEffect(() => {
    void listDefinitions('chart')
      .then((c) => setCharts(c as DefinitionRecord<ChartDefinitionBody>[]))
      .catch(() => undefined);
  }, [client, revision]);
  const filters = useMemo(() => [...mergedClauses(filterState), ...(body.filters ?? [])], [filterState, body.filters]);
  const pages = paginate(body);
  const filtersText = filters.map((c) => describeClause(c)).join('; ');
  const page = body.pages[Math.min(pageIdx, body.pages.length - 1)]!;
  const sel = page.items.find((i) => i.id === selected);
  const table = tableForKind(dataset?.kind);
  const origin = useTemplateOrigin((s) => s.report);
  // Report week: the PvA/PSR report index even when another upload is active, else the data week (CM-25).
  const allDatasets = useSession((s) => s.datasets);
  const reportWeek = reportWeekFor(dataset, allDatasets);

  const addItem = (kind: ReportItemKind, extra: Partial<ReportItem> = {}): void => {
    const id = uid('item');
    const y = page.items.reduce((a, i) => Math.max(a, i.y + i.h), 0);
    const h = kind === 'chart' || kind === 'table' ? 4 : kind === 'pageBreak' ? 0 : kind === 'sectionTitle' || kind === 'filtersSummary' ? 1 : 2;
    const item: ReportItem = { id, kind, x: 0, y: Math.min(y, body.grid.rows - Math.max(1, h)), w: kind === 'kpi' ? 3 : body.grid.columns, h, ...extra };
    rep.apply(`Add ${ITEM_LABELS[kind] ?? kind}`, (b) => ({ ...b, pages: b.pages.map((p) => (p.id === page.id ? { ...p, items: [...p.items, item] } : p)) }));
    setSelected(id);
  };
  const updateItem = (patch: Partial<ReportItem>, mergeKey?: string): void => {
    if (!sel) return;
    rep.apply('Edit item', (b) => ({ ...b, pages: b.pages.map((p) => ({ ...p, items: p.items.map((i) => (i.id === sel.id ? { ...i, ...patch } : i)) })) }), mergeKey);
  };
  const checks = useSession((s) => s.checks);
  const fieldsMap = useSession((s) => s.fields);
  const runExport = async (format: 'pdf' | 'pptx'): Promise<void> => {
    const findings = checks?.results.flatMap((r) => r.findings) ?? [];
    const content: ReportContent = {
      scenes: sceneRegistry,
      tables: tableRegistry,
      kpiValues: kpiRegistry,
      insights: (checks?.insights ?? []).map((i) => i.text),
      checksText: `${plural(findings.filter((f) => f.severity === 'high').length, 'high finding')}, ${plural(findings.filter((f) => f.severity === 'review').length, 'review finding')}.`,
      token: (page, pagesN) => ({ dataDate: dataset?.dataDate, reportWeek, page, pages: pagesN, datasetName: dataset?.name, filters: filtersText, appVersion: APP_VERSION }),
    };
    const title = rep.saved?.name ?? 'Report';
    const report = toReportExport(body, content, title);
    const meta = makeMeta({ datasetName: dataset?.name, dataDate: dataset?.dataDate, filters: filters.map((c) => describeClause(c)), title, reportWeek: reportWeek === undefined ? undefined : typeof reportWeek === 'number' ? `Report ${reportWeek}` : reportWeek });
    try {
      if (format === 'pdf') await exportReportPdf(report, meta);
      else await exportReportPptx(report, meta);
    } catch (e) {
      toast('error', 'Export failed', e instanceof Error ? e.message : String(e));
    }
  };
  const setPage = (patch: Partial<ReportLayoutBody['page']>): void => rep.apply('Page setup', (b) => ({ ...b, page: { ...b.page, ...patch } }));

  return (
    <div className="stack" style={{ gap: 16 }}>
      <div className="page-header no-print">
        <div className="grow">
          <h1>Reports</h1>
          <p>Lay out charts, KPIs, text and findings on printable pages. The preview is what prints and exports.</p>
        </div>
        <DefinitionBar type="report" noun="report" store={useReport} newDoc={newReport} toBody={(x) => x} fromBody={(b: ReportLayoutBody) => b} defaultName={origin?.name ?? 'Report'} />
      </div>
      {origin && !rep.saved ? <TemplateBanner origin={origin} onDismiss={() => useTemplateOrigin.getState().set('report', null)} /> : null}
      <div className="row no-print" role="toolbar" aria-label="Report items">
        <Menu
          label="Add chart"
          align="start"
          trigger={
            <button type="button" className="btn">
              <Icon name="chart" size="sm" /> Add chart
            </button>
          }
          items={[
            { label: `Current Explore chart (“${builderSpec.title}”)`, onSelect: () => addItem('chart', { title: builderSpec.title, chart: { spec: toChartSpec(builderSpec) } }) },
            ...charts.map((c) => ({ label: c.name, onSelect: () => addItem('chart', { title: c.name, chart: { ref: c.id } }) })),
          ]}
        />
        <button type="button" className="btn" onClick={() => addItem('kpi', { kpi: { table, label: 'Total', measure: { as: 'v', agg: 'sum', field: table === 'fact_weekly' ? 'actual' : 'remaining' } } })}>
          KPI
        </button>
        <button type="button" className="btn" onClick={() => addItem('text', { text: { text: 'Commentary for report week {reportWeek}…' } })}>
          Text
        </button>
        <button type="button" className="btn" onClick={() => addItem('sectionTitle', { text: { text: 'Section', variant: 'heading' } })}>
          Section title
        </button>
        <button type="button" className="btn" onClick={() => addItem('insights', { title: 'Top findings', insights: { max: 5 } })}>
          Findings
        </button>
        <button type="button" className="btn" onClick={() => addItem('table', { title: `${builderSpec.title} – table`, table: tableSpecOf(builderSpec, dataset ? (fieldsMap[dataset.id] ?? []) : []) })} disabled={!dataset}>
          Table
        </button>
        <button type="button" className="btn" onClick={() => addItem('checks', { title: 'Checks' })}>
          Check summary
        </button>
        <button type="button" className="btn" onClick={() => addItem('filtersSummary')}>
          Filters
        </button>
        <button type="button" className="btn" onClick={() => addItem('pageBreak')} disabled={body.layoutMode !== 'flow'} title="Page breaks apply in flow layout">
          Page break
        </button>
        <span className="header-spacer" />
        <button
          type="button"
          className="btn"
          onClick={() => {
            const id = uid('page');
            rep.apply('Add page', (b) => ({ ...b, pages: [...b.pages, { id, name: `Page ${b.pages.length + 1}`, items: [] }] }));
            setPageIdx(body.pages.length);
          }}
        >
          <Icon name="plus" size="sm" /> Page
        </button>
        <button type="button" className="btn" onClick={() => void runExport('pptx')}>
          PowerPoint
        </button>
        <button type="button" className="btn primary" onClick={() => void runExport('pdf')}>
          <Icon name="download" size="sm" /> PDF
        </button>
      </div>
      {body.pages.every((p) => p.items.length === 0) ? (
        <p className="callout small no-print">
          This report is empty. Add charts, KPIs and text with the buttons above, or <a href="#/templates">start from a template</a> such as the 610–690 Review or the
          Productivity Report.
        </p>
      ) : null}
      <div className="row no-print">
        <label htmlFor="page-pick" className="small muted">
          Editing
        </label>
        <select id="page-pick" className="select sm" value={pageIdx} onChange={(e) => setPageIdx(Number(e.target.value))}>
          {body.pages.map((p, i) => (
            <option key={p.id} value={i}>
              {p.name ?? `Page ${i + 1}`}
            </option>
          ))}
        </select>
        <label htmlFor="zoom" className="small muted">
          Zoom
        </label>
        <input id="zoom" type="range" min={1.2} max={3.5} step={0.1} value={zoom} onChange={(e) => setZoom(Number(e.target.value))} />
        <span className="xs muted">{plural(pages.length, 'page')} in the output</span>
      </div>
      <ChartSchemeContext.Provider value="light">
      <div className="report-pages" aria-label="Report preview" role="region">
        {pages.map((p, pi) => {
          const orientation: PageOrientation = p.orientation ?? body.page.orientation;
          // Same page geometry as the PDF exporter (pt), scaled to screen pixels.
          const g = pageGeometry({ ...body, pages }, pi, orientation);
          const k = zoom / PT_PER_MM;
          const ctx: TokenContext = { dataDate: dataset?.dataDate, reportWeek, page: pi + 1, pages: pages.length, datasetName: dataset?.name, filters: filtersText, appVersion: APP_VERSION };
          const band = (b: { x: number; y: number; width: number; height: number }): CSSProperties => ({ left: b.x * k, top: b.y * k, width: b.width * k, height: b.height * k, alignItems: 'center' });
          return (
            <div key={p.id} className="report-page" style={{ width: g.width * k, height: g.height * k, ...LIGHT_VARS }} aria-label={`Page ${pi + 1} of ${pages.length}`} role="group">
              {body.header && g.header.height > 0 ? (
                <div className="rp-header" style={band(g.header)}>
                  <span>{renderTokens(body.header.left ?? '', ctx)}</span>
                  <span>{renderTokens(body.header.center ?? '', ctx)}</span>
                  <span>{renderTokens(body.header.right ?? '', ctx)}</span>
                </div>
              ) : null}
              <div className="rp-grid no-print" style={{ left: g.grid.x * k, top: g.grid.y * k, width: g.grid.width * k, height: g.grid.height * k, backgroundSize: `${(g.columnWidth + g.gutter) * k}px ${(g.rowHeight + g.gutter) * k}px` }} />
              {p.items.map((it) => {
                const r = gridBox(g, { x: it.x, y: it.y, w: Math.max(1, it.w), h: Math.max(1, it.h) });
                return (
                  <div
                    key={it.id}
                    className="rp-item"
                    role="group"
                    tabIndex={0}
                    aria-label={`${ITEM_LABELS[it.kind] ?? it.kind}${it.title ? `: ${it.title}` : ''} – press Enter to edit`}
                    data-selected={it.id === selected}
                    style={{ left: r.x * k, top: r.y * k, width: r.width * k, height: r.height * k }}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' && e.target === e.currentTarget) setSelected(it.id);
                    }}
                    onClick={() => {
                      setSelected(it.id);
                      const idx = body.pages.findIndex((bp) => bp.items.some((x) => x.id === it.id));
                      if (idx >= 0) setPageIdx(idx);
                    }}
                  >
                    <ItemContent item={it} ctx={ctx} widthPx={r.width * k} heightPx={r.height * k} scale={k / PX_PER_PT} filters={filters} />
                  </div>
                );
              })}
              {g.footer.height > 0 ? (
                <div className="rp-footer" style={band(g.footer)}>
                  <span>{renderTokens(effectiveFooter(body).left ?? '', ctx)}</span>
                  <span>{renderTokens(effectiveFooter(body).center ?? '', ctx)}</span>
                  <span>{renderTokens(effectiveFooter(body).right ?? '', ctx)}</span>
                </div>
              ) : null}
            </div>
          );
        })}
      </div>
      </ChartSchemeContext.Provider>

      <InspectorContent title={sel ? `Item: ${ITEM_LABELS[sel.kind] ?? sel.kind}` : 'Page setup'}>
        {sel ? (
          <div className="stack">
            <div className="field">
              <label htmlFor="ri-title">Title</label>
              <input id="ri-title" className="input" value={sel.title ?? ''} onChange={(e) => updateItem({ title: e.target.value }, `t:${sel.id}`)} />
            </div>
            {sel.kind === 'text' || sel.kind === 'sectionTitle' ? (
              <div className="field">
                <label htmlFor="ri-text">Text (tokens allowed)</label>
                <textarea id="ri-text" className="textarea" value={sel.text?.text ?? ''} onChange={(e) => updateItem({ text: { ...sel.text, text: e.target.value } }, `x:${sel.id}`)} />
              </div>
            ) : null}
            <div className="field-row">
              {(['x', 'y', 'w', 'h'] as const).map((k) => (
                <div className="field" key={k}>
                  <label htmlFor={`ri-${k}`}>{{ x: 'Column', y: 'Row', w: 'Width', h: 'Height' }[k]}</label>
                  <input id={`ri-${k}`} className="input sm" type="number" min={k === 'w' || k === 'h' ? 1 : 0} max={k === 'x' || k === 'w' ? body.grid.columns : body.grid.rows} value={sel[k]} onChange={(e) => updateItem({ [k]: Math.max(0, Number(e.target.value) || 0) })} />
                </div>
              ))}
            </div>
            <button type="button" className="btn danger" onClick={() => (rep.apply('Remove item', (b) => ({ ...b, pages: b.pages.map((p) => ({ ...p, items: p.items.filter((i) => i.id !== sel.id) })) })), setSelected(null))}>
              Remove item
            </button>
            <button type="button" className="btn ghost" onClick={() => setSelected(null)}>
              Back to page setup
            </button>
          </div>
        ) : (
          <div className="stack">
            <div className="field">
              <label htmlFor="pg-size">Page size</label>
              <select id="pg-size" className="select" value={body.page.size} onChange={(e) => setPage({ size: e.target.value as PageSize })}>
                {(Object.keys(PAGE_SIZES_MM) as PageSize[]).map((s) => (
                  <option key={s} value={s}>
                    {PAGE_SIZES_MM[s].label}
                  </option>
                ))}
              </select>
            </div>
            <Segmented
              label="Orientation"
              hideLabel={false}
              value={body.page.orientation}
              options={[
                { value: 'portrait', label: 'Portrait' },
                { value: 'landscape', label: 'Landscape' },
              ]}
              onChange={(v) => setPage({ orientation: v })}
            />
            <Segmented
              label="Layout"
              hideLabel={false}
              value={body.layoutMode ?? 'fixed'}
              options={[
                { value: 'fixed', label: 'Fixed pages' },
                { value: 'flow', label: 'Flow + page breaks' },
              ]}
              onChange={(v) => rep.apply('Layout mode', (b) => ({ ...b, layoutMode: v }))}
            />
            <fieldset className="field-row">
              <legend className="section-label">Margins (mm)</legend>
              {(['top', 'right', 'bottom', 'left'] as const).map((k) => (
                <div className="field" key={k}>
                  <label htmlFor={`mg-${k}`}>{k}</label>
                  <input id={`mg-${k}`} className="input sm" type="number" min={0} max={60} value={body.page.marginsMm[k]} onChange={(e) => setPage({ marginsMm: { ...body.page.marginsMm, [k]: Math.max(0, Number(e.target.value) || 0) } })} />
                </div>
              ))}
            </fieldset>
            <fieldset className="field-row">
              <legend className="section-label">Grid</legend>
              <div className="field">
                <label htmlFor="gr-c">Columns</label>
                <input id="gr-c" className="input sm" type="number" min={1} max={24} value={body.grid.columns} onChange={(e) => rep.apply('Grid', (b) => ({ ...b, grid: { ...b.grid, columns: Math.max(1, Number(e.target.value) || 1) } }))} />
              </div>
              <div className="field">
                <label htmlFor="gr-r">Rows</label>
                <input id="gr-r" className="input sm" type="number" min={1} max={24} value={body.grid.rows} onChange={(e) => rep.apply('Grid', (b) => ({ ...b, grid: { ...b.grid, rows: Math.max(1, Number(e.target.value) || 1) } }))} />
              </div>
              <div className="field">
                <label htmlFor="gr-g">Gutter (mm)</label>
                <input id="gr-g" className="input sm" type="number" min={0} max={20} value={body.grid.gutterMm} onChange={(e) => rep.apply('Grid', (b) => ({ ...b, grid: { ...b.grid, gutterMm: Math.max(0, Number(e.target.value) || 0) } }))} />
              </div>
            </fieldset>
            {(['header', 'footer'] as const).map((hf) => (
              <fieldset key={hf} className="stack" style={{ gap: 6 }}>
                <legend className="section-label">{hf === 'header' ? 'Header' : 'Footer'}</legend>
                {(['left', 'center', 'right'] as const).map((slot) => (
                  <div className="field" key={slot}>
                    <label htmlFor={`${hf}-${slot}`}>{slot}</label>
                    <input id={`${hf}-${slot}`} className="input sm" value={body[hf]?.[slot] ?? ''} onChange={(e) => rep.apply(`Edit ${hf}`, (b) => ({ ...b, [hf]: { ...(b[hf] ?? {}), [slot]: e.target.value } }), `${hf}-${slot}`)} />
                  </div>
                ))}
              </fieldset>
            ))}
            <p className="xs muted">
              Tokens: <code>{'{dataDate}'}</code> <code>{'{reportWeek}'}</code> <code>{'{page}'}</code> <code>{'{pages}'}</code> <code>{'{datasetName}'}</code> <code>{'{filters}'}</code> <code>{'{appVersion}'}</code>
            </p>
          </div>
        )}
      </InspectorContent>
    </div>
  );
}
