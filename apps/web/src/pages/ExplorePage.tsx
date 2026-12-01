/**
 * Explore: the chart builder. Guided gallery (recommendations for the fields in the wells, shaded-gap preset first
 * for PvA data), drag-and-drop field wells with a keyboard alternative, aggregation and window options, undo/redo,
 * copy/paste style, format painter, save as chart or template, and exports.
 */
import { useCallback, useEffect, useMemo, useRef, useState, type DragEvent, type ReactElement } from 'react';
import type { ChartDefinitionBody, ChartSpec, FieldDef, Scalar, Scene, TemplateBody, TimeBin } from '@chartmaker/contracts';
import { useShallow } from 'zustand/react/shallow';
import { useBuilder, EXPLORE_CHART_ID } from '../explore/builderStore';
import { Inspector, selectionFromMark, selectionLabel, type ElementSelection } from '@chartmaker/inspector';
import { overridesFor } from '../explore/chartSpec';
import { useThemeStore } from '../theme/themeStore';
import {
  CHART_TYPES,
  WELLS,
  addToWell,
  moveInWell,
  recommendChartTypes,
  removeFromWell,
  type BuilderAggregation,
  type BuilderSpec,
  type ChartTypeId,
  type WellId,
} from '../explore/model';
import { useChartQuery } from '../explore/useChartQuery';
import { ChartView, CHART_PRESETS, fromChartSpec, presetSpec, toChartSpec } from '../integration/charts';
import { ShowMePanel } from '../checks/ShowMePanel';
import { exportChart, exportChartsPptx, exportRowsXlsx, makeMeta } from '../integration/exporters';
import { getEngine } from '../integration/engineClient';
import { useFilterStore } from '../filters/filterStore';
import { describeClause, mergedClauses } from '../filters/model';
import { applyMeasureSelection, describeMeasureSelection, measureSelectionFor } from '../filters/measures';
import { tableForKind, useActiveDataset, useSession } from '../state/sessionStore';
import { useRouter } from '../router/router';
import { useCommandShortcuts } from '../shell/shortcuts';
import { InspectorContent } from '../shell/Inspector';
import { Icon } from '../components/Icon';
import { Dialog, EmptyState, IconButton, Menu, Segmented } from '../components/ui';
import { definitions, useDefinitions } from '../definitions/definitionsStore';
import { toast } from '../state/toastStore';
import { useUnsavedWork } from '../state/unsavedWork';
import { DefinitionsError } from '../definitions/types';
import { useExportPrefs, type ExportOptions } from '../exports/exportPrefs';
import { ChartFindingsBadge } from '../components/ChartFindings';
import { loadScenario, rebalanceSourceOf } from '../templates/useTemplateData';

const DND_TYPE = 'application/x-chartmaker-field';

/** Stable key of an element selection (picker value). */
function elementKey(sel: ElementSelection): string {
  return [sel.element, sel.axis ?? '', sel.seriesKey ?? ''].join(':');
}

/** Elements offered by the inspector's element picker for a spec. */
export function elementOptions(spec: ChartSpec): { key: string; label: string; selection: ElementSelection }[] {
  const ys = spec.encodings.y === undefined ? [] : Array.isArray(spec.encodings.y) ? spec.encodings.y : [spec.encodings.y];
  const keys = [...new Set([...(spec.series ?? []).map((s) => s.key), ...ys])];
  const sels: ElementSelection[] = [
    { element: 'chart' },
    { element: 'chartArea' },
    { element: 'plotArea' },
    { element: 'title' },
    { element: 'legend' },
    { element: 'axis', axis: 'x' },
    { element: 'axis', axis: 'y' },
    { element: 'gridlines', axis: 'y' },
    { element: 'dataLabels' },
    ...keys.map((k): ElementSelection => ({ element: 'series', seriesKey: k })),
  ];
  return sels.map((s) => ({ key: elementKey(s), label: s.element === 'chart' ? 'Chart (type and chart options)' : selectionLabel(s), selection: s }));
}

function FieldPill({ f, onAdd }: { f: FieldDef; onAdd(well: WellId): void }): ReactElement {
  return (
    <li
      className="field-pill"
      data-role={f.role}
      draggable
      onDragStart={(e) => {
        e.dataTransfer.setData(DND_TYPE, f.name);
        e.dataTransfer.setData('text/plain', f.name);
        e.dataTransfer.effectAllowed = 'copy';
      }}
    >
      <span className="role-glyph" aria-hidden="true">
        {f.role === 'measure' ? '#' : 'Aa'}
      </span>
      <span className="grow" title={f.description ?? f.label}>
        {f.label}
      </span>
      <Menu
        label={`Add ${f.label} to a well`}
        align="start"
        trigger={
          <button type="button" className="icon-btn sm" aria-label={`Add ${f.label} to…`}>
            <Icon name="plus" size="sm" />
          </button>
        }
        items={WELLS.filter((w) => w.accepts === 'any' || w.accepts === f.role).map((w) => ({ label: w.label, onSelect: () => onAdd(w.id) }))}
      />
    </li>
  );
}

function Well({ id, label, fields, spec, labelOf }: { id: WellId; label: string; fields: string[]; spec: BuilderSpec; labelOf(f: string): string }): ReactElement {
  const apply = useBuilder((s) => s.apply);
  const [over, setOver] = useState(false);
  const onDrop = (e: DragEvent<HTMLDivElement>): void => {
    e.preventDefault();
    setOver(false);
    const name = e.dataTransfer.getData(DND_TYPE) || e.dataTransfer.getData('text/plain');
    if (name) apply(`Add ${labelOf(name)} to ${label}`, (s) => addToWell(s, id, name));
  };
  return (
    <div
      className="well"
      data-over={over}
      role="group"
      aria-label={`${label} well`}
      onDragOver={(e) => {
        e.preventDefault();
        setOver(true);
      }}
      onDragLeave={() => setOver(false)}
      onDrop={onDrop}
      data-testid={`well-${id}`}
    >
      <span className="well-title">{label}</span>
      {fields.length === 0 ? <span className="xs muted">Drop a field or use +</span> : null}
      <ul className="chips" style={{ listStyle: 'none', margin: 0, padding: 0 }}>
        {fields.map((f, i) => (
          <li key={f} className="chip">
            <span className="chip-label">{labelOf(f)}</span>
            {spec.wells[id].length > 1 ? (
              <>
                <button type="button" className="chip-x" aria-label={`Move ${labelOf(f)} up`} disabled={i === 0} onClick={() => apply('Reorder', (s) => moveInWell(s, id, f, -1))}>
                  ↑
                </button>
                <button type="button" className="chip-x" aria-label={`Move ${labelOf(f)} down`} disabled={i === fields.length - 1} onClick={() => apply('Reorder', (s) => moveInWell(s, id, f, 1))}>
                  ↓
                </button>
              </>
            ) : null}
            <button type="button" className="chip-x" aria-label={`Remove ${labelOf(f)} from ${label}`} onClick={() => apply(`Remove ${labelOf(f)}`, (s) => removeFromWell(s, id, f))}>
              <Icon name="x" size="sm" />
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}

function SaveDialog({ open, onOpenChange, asTemplate }: { open: boolean; onOpenChange(o: boolean): void; asTemplate: boolean }): ReactElement {
  const { spec, saved, markSaved } = useBuilder(useShallow((s) => ({ spec: s.spec, saved: s.saved, markSaved: s.markSaved })));
  const dataset = useActiveDataset();
  const pinned = useFilterStore((s) => s.state.pinned[EXPLORE_CHART_ID]);
  const touch = useDefinitions((s) => s.touch);
  const [name, setName] = useState('');
  const [saveAsNew, setSaveAsNew] = useState(false);
  useEffect(() => {
    if (open) {
      setName(asTemplate ? `${spec.title} template` : (saved?.name ?? spec.title));
      setSaveAsNew(false);
    }
  }, [open, asTemplate, spec.title, saved]);
  const required = [...new Set(Object.values(spec.wells).flat())];
  const chartBody: ChartDefinitionBody = {
    spec: toChartSpec(spec),
    requiredFields: required,
    ...(dataset ? { datasetKinds: [dataset.kind] } : {}),
    ...(pinned?.clauses.length ? { pinnedFilters: pinned.clauses, pinnedMode: pinned.mode } : {}),
    ...(spec.presetId ? { presetId: spec.presetId } : {}),
  };
  const save = async (): Promise<void> => {
    try {
      const client = definitions();
      if (asTemplate) {
        const body: TemplateBody = {
          templateKind: 'user',
          category: 'My templates',
          datasetKinds: dataset ? [dataset.kind] : [],
          requiredFields: required.map((n) => ({ name: n, tables: [spec.table] })),
          charts: [{ key: 'chart1', name: spec.title, body: chartBody }],
        };
        await client.create({ type: 'template', name, body, tags: ['chart'] });
        toast('success', 'Template saved', `“${name}” is listed on the Templates page.`);
      } else if (saved && !saveAsNew) {
        const rec = await client.update(saved.id, { type: 'chart', name, body: chartBody }, saved.version);
        markSaved({ id: rec.id, version: rec.version, name: rec.name });
        toast('success', 'Chart saved', `Version ${rec.version}.`);
      } else {
        const rec = await client.create({ type: 'chart', name, body: chartBody });
        markSaved({ id: rec.id, version: rec.version, name: rec.name });
        toast('success', 'Chart saved');
      }
      touch();
      onOpenChange(false);
    } catch (e) {
      const msg = e instanceof DefinitionsError && e.isConflict ? 'Someone saved a newer version. Save as a new chart, or reload it first.' : e instanceof Error ? e.message : String(e);
      toast('error', 'Could not save', msg);
    }
  };
  return (
    <Dialog
      open={open}
      onOpenChange={onOpenChange}
      size="narrow"
      title={asTemplate ? 'Save as template' : 'Save chart'}
      description="Only the definition is saved (fields, options, style, pinned filters) – never the data."
      footer={
        <>
          <button type="button" className="btn" onClick={() => onOpenChange(false)}>
            Cancel
          </button>
          <button type="button" className="btn primary" onClick={() => void save()} disabled={!name.trim()}>
            Save
          </button>
        </>
      }
    >
      <div className="stack">
        <div className="field">
          <label htmlFor="save-name">Name</label>
          <input id="save-name" className="input" value={name} onChange={(e) => setName(e.target.value)} />
        </div>
        {!asTemplate && saved ? (
          <label className="check">
            <input type="checkbox" checked={saveAsNew} onChange={(e) => setSaveAsNew(e.target.checked)} /> Save as a new chart (keep “{saved.name}”)
          </label>
        ) : null}
      </div>
    </Dialog>
  );
}

function ChartOptions({ spec, fields }: { spec: BuilderSpec; fields: FieldDef[] }): ReactElement {
  const apply = useBuilder((s) => s.apply);
  const measures = fields.filter((f) => f.role === 'measure');
  const win = spec.window;
  return (
    <div className="stack">
      <div className="field">
        <label htmlFor="opt-type">Chart type</label>
        <select id="opt-type" className="select" value={spec.chartType} onChange={(e) => apply('Change chart type', (s) => ({ ...s, chartType: e.target.value as ChartTypeId }))}>
          {CHART_TYPES.map((t) => (
            <option key={t.id} value={t.id}>
              {t.name}
            </option>
          ))}
        </select>
      </div>
      <div className="field">
        <label htmlFor="opt-agg">Aggregation</label>
        <select id="opt-agg" className="select" value={spec.aggregation} onChange={(e) => apply('Change aggregation', (s) => ({ ...s, aggregation: e.target.value as BuilderAggregation }))}>
          <option value="sum">Sum</option>
          <option value="avg">Average</option>
          <option value="min">Minimum</option>
          <option value="max">Maximum</option>
          <option value="count">Count</option>
        </select>
      </div>
      <div className="field">
        <label htmlFor="opt-window">Window / derived value</label>
        <select
          id="opt-window"
          className="select"
          value={win.kind}
          onChange={(e) => {
            const k = e.target.value;
            apply('Change window', (s) => ({
              ...s,
              window:
                k === 'rolling'
                  ? { kind: 'rolling', n: 4 }
                  : k === 'ratio'
                    ? { kind: 'ratio', numerator: measures[0]?.name ?? 'planned', denominator: measures[1]?.name ?? 'actual' }
                    : { kind: k as 'none' | 'cumulative' | 'shareOfTotal' },
            }));
          }}
        >
          <option value="none">None</option>
          <option value="cumulative">Cumulative</option>
          <option value="rolling">Rolling N</option>
          <option value="shareOfTotal">Share of total</option>
          <option value="ratio">Ratio of two measures</option>
        </select>
      </div>
      {win.kind === 'rolling' ? (
        <div className="field">
          <label htmlFor="opt-n">Rolling window (weeks)</label>
          <input id="opt-n" className="input" type="number" min={2} max={52} value={win.n} onChange={(e) => apply('Rolling N', (s) => ({ ...s, window: { kind: 'rolling', n: Math.max(2, Number(e.target.value) || 4) } }), 'rollingN')} />
        </div>
      ) : null}
      {win.kind === 'ratio' ? (
        <div className="field-row">
          <div className="field">
            <label htmlFor="opt-num">Numerator</label>
            <select id="opt-num" className="select" value={win.numerator} onChange={(e) => apply('Ratio numerator', (s) => ({ ...s, window: { ...win, numerator: e.target.value } }))}>
              {measures.map((m) => (
                <option key={m.name} value={m.name}>
                  {m.label}
                </option>
              ))}
            </select>
          </div>
          <div className="field">
            <label htmlFor="opt-den">Denominator</label>
            <select id="opt-den" className="select" value={win.denominator} onChange={(e) => apply('Ratio denominator', (s) => ({ ...s, window: { ...win, denominator: e.target.value } }))}>
              {measures.map((m) => (
                <option key={m.name} value={m.name}>
                  {m.label}
                </option>
              ))}
            </select>
          </div>
        </div>
      ) : null}
      <div className="field">
        <label htmlFor="opt-bin">Time grain</label>
        <select
          id="opt-bin"
          className="select"
          value={spec.timeBin ?? 'week'}
          onChange={(e) =>
            apply('Change time grain', (s) => {
              const v = e.target.value as TimeBin;
              const next = { ...s };
              if (v === 'week') delete next.timeBin;
              else next.timeBin = v;
              return next;
            })
          }
        >
          <option value="week">Week</option>
          <option value="month">Month</option>
          <option value="quarter">Quarter</option>
          <option value="year">Year</option>
        </select>
      </div>
      {spec.chartType === 'combo' ? (
        <label className="check small" style={{ minHeight: 26 }}>
          <input type="checkbox" checked={!spec.comboSameAxis} onChange={(e) => apply('Line axis', (s) => {
            const next: BuilderSpec = { ...s };
            if (e.target.checked) delete next.comboSameAxis;
            else next.comboSameAxis = true;
            return next;
          })} />{' '}
          Line on a secondary axis
        </label>
      ) : null}
      <fieldset className="field" style={{ border: 0, padding: 0, margin: 0 }}>
        <legend className="small" style={{ fontWeight: 600 }}>
          Tooltip fields
        </legend>
        <p className="xs muted" style={{ margin: '0 0 4px' }}>
          Extra measures listed when hovering a mark (Show source is always offered when the rows carry cells).
        </p>
        {measures.map((m) => {
          const on = spec.tooltipFields?.includes(m.name) ?? false;
          return (
            <label key={m.name} className="check small" style={{ display: 'flex', minHeight: 26 }}>
              <input
                type="checkbox"
                aria-label={`Tooltip field ${m.label}`}
                checked={on}
                onChange={() =>
                  apply(on ? `Remove ${m.label} from tooltip` : `Add ${m.label} to tooltip`, (s) => {
                    const list = (s.tooltipFields ?? []).filter((f) => f !== m.name);
                    const next: BuilderSpec = { ...s, tooltipFields: on ? list : [...list, m.name] };
                    if (!next.tooltipFields?.length) delete next.tooltipFields;
                    return next;
                  })
                }
              />{' '}
              {m.label}
            </label>
          );
        })}
      </fieldset>
    </div>
  );
}

/** The Explore page. */
export default function ExplorePage(): ReactElement {
  const dataset = useActiveDataset();
  const allFields = useSession((s) => s.fields);
  const b = useBuilder();
  const { spec } = b;
  const filterState = useFilterStore((s) => s.state);
  const setPinTarget = useFilterStore((s) => s.setPinTarget);
  const crossFilter = useFilterStore((s) => s.crossFilter);
  const params = useRouter((s) => s.params);
  const setParams = useRouter((s) => s.setParams);
  const [saveOpen, setSaveOpen] = useState<null | 'chart' | 'template'>(null);
  const [showMeReq, setShowMeReq] = useState<{ presetId: string; checkId?: string } | null>(null);
  const frameRef = useRef<HTMLDivElement>(null);
  const sceneRef = useRef<Scene | null>(null);
  const onScene = useCallback((sc: Scene | null) => {
    sceneRef.current = sc;
  }, []);
  const onMarkClick = useCallback((id: string) => {
    useBuilder.getState().setSelection(selectionFromMark(id, sceneRef.current ?? undefined));
  }, []);
  const scheme = useThemeStore((s) => s.scheme);
  const chartSpec = useMemo(() => toChartSpec(b.spec, EXPLORE_CHART_ID), [b.spec]);
  const table = tableForKind(dataset?.kind);
  const fields = useMemo(() => (dataset ? (allFields[dataset.id] ?? []) : []), [dataset, allFields]);
  const labelOf = (f: string): string => fields.find((x) => x.name === f)?.label ?? f;
  const filters = useMemo(() => mergedClauses(filterState, EXPLORE_CHART_ID), [filterState]);
  const datasetIds = useMemo(() => (dataset ? [dataset.id] : []), [dataset]);
  // The filter panel's Measure selection drives measure-agnostic charts (M3); the saved spec keeps its own fields.
  const measureSel = measureSelectionFor(filterState, EXPLORE_CHART_ID);
  const viewSpec = useMemo(() => applyMeasureSelection(spec, measureSel), [spec, measureSel]);
  const { result, error } = useChartQuery(viewSpec, fields, datasetIds, filters);
  useUnsavedWork('explore', b.dirty);

  useEffect(() => {
    setPinTarget(EXPLORE_CHART_ID);
    return () => setPinTarget(null);
  }, [setPinTarget]);

  // Deep links: ?preset=<id> (Show me) and ?open=<chart definition id>.
  useEffect(() => {
    if (params.preset) {
      setShowMeReq({ presetId: params.preset, ...(params.check ? { checkId: params.check } : {}) });
      setParams({ preset: undefined, check: undefined });
    } else if (params.open) {
      const id = params.open;
      setParams({ open: undefined });
      void definitions()
        .get<ChartDefinitionBody>(id)
        .then((rec) => {
          const s = fromChartSpec(rec.body.spec);
          if (s) b.load(s, { id: rec.id, version: rec.version, name: rec.name });
          if (rec.body.pinnedFilters?.length) useFilterStore.getState().pinToChart(EXPLORE_CHART_ID, rec.body.pinnedFilters, rec.body.pinnedMode ?? 'merge');
        })
        .catch((e: unknown) => toast('error', 'Could not open the chart', e instanceof Error ? e.message : String(e)));
    }
    // Only react to the deep-link parameters.
  }, [params.preset, params.open]);

  // Start PvA data on the shaded-gap preset; keep the spec's table in step with the dataset.
  useEffect(() => {
    if (!dataset) return;
    const st = useBuilder.getState();
    const empty = Object.values(st.spec.wells).every((w) => w.length === 0);
    if (st.spec.table !== table || (empty && !st.saved)) {
      const has = (n: string): boolean => fields.some((f) => f.name === n);
      if (table === 'fact_weekly' && has('planned') && has('actual')) st.load(presetSpec('pva.shadedGap.weekly'));
      else if (table === 'fact_assignment') st.load(presetSpec('p6.float.histogram'));
      else st.load({ ...st.spec, table });
    }
  }, [dataset, table, fields]);

  const handlers = useMemo(
    () => ({
      undo: () => useBuilder.getState().undo(),
      redo: () => useBuilder.getState().redo(),
      save: () => setSaveOpen('chart'),
      copyStyle: () => {
        useBuilder.getState().copyStyle();
        toast('info', 'Style copied');
      },
      pasteStyle: () => useBuilder.getState().pasteStyle(),
    }),
    [],
  );
  useCommandShortcuts(handlers);

  const recs = recommendChartTypes(spec, fields, dataset?.kind);
  const onCross = (field: string, value: Scalar): void =>
    crossFilter({ id: `cross:${field}`, kind: 'values', field, mode: 'include', values: [value], label: `${labelOf(field)} = ${String(value)}` });

  const xo = (): ExportOptions => useExportPrefs.getState().options;
  const exportMeta = (): ReturnType<typeof makeMeta> =>
    makeMeta({ datasetName: dataset?.name, dataDate: dataset?.dataDate, filters: filters.map((c) => describeClause(c, labelOf)), title: spec.title });
  const withScene = (fn: (scene: Scene) => Promise<void>) => () => {
    const scene = sceneRef.current;
    if (!scene) {
      toast('warning', 'This chart type is not exportable yet', 'Exports use the chart-engine scene.');
      return;
    }
    fn(scene).catch((e: unknown) => toast('error', 'Export failed', e instanceof Error ? e.message : String(e)));
  };

  if (!dataset) {
    return (
      <div className="stack">
        <div className="page-header">
          <div className="grow">
            <h1>Explore</h1>
            <p>Build a chart from the loaded data.</p>
          </div>
        </div>
        <EmptyState icon="chart" title="No data loaded" action={<a href="#/">Upload on Home</a>}>
          Load a Planned vs Actual workbook or a P6 export to build charts. The Planned vs Actual shaded-gap chart is the first suggestion.
        </EmptyState>
      </div>
    );
  }

  const tableFields = fields.filter((f) => f.tables.includes(table));
  const dims = tableFields.filter((f) => f.role === 'dimension');
  const measures = tableFields.filter((f) => f.role === 'measure');

  return (
    <div className="stack" style={{ gap: 16 }}>
      <div className="page-header">
        <div className="grow">
          <label htmlFor="chart-title" className="sr-only">
            Chart title
          </label>
          <input
            id="chart-title"
            className="input"
            style={{ fontSize: 'var(--font-xl)', fontWeight: 600, height: 40, width: '100%', maxWidth: 560 }}
            value={spec.title}
            onChange={(e) => b.apply('Rename chart', (s) => ({ ...s, title: e.target.value }), 'title')}
          />
          <p>
            {b.saved ? `Saved as “${b.saved.name}” (v${b.saved.version})` : 'Not saved yet'}
            {b.dirty ? ' · unsaved changes' : ''}
          </p>
        </div>
        <div className="row" role="toolbar" aria-label="Chart actions">
          <IconButton icon="undo" label={b.undoLabel ? `Undo ${b.undoLabel}` : 'Undo'} shortcut="Ctrl+Z" disabled={!b.canUndo} onClick={b.undo} />
          <IconButton icon="redo" label={b.redoLabel ? `Redo ${b.redoLabel}` : 'Redo'} shortcut="Ctrl+Shift+Z" disabled={!b.canRedo} onClick={b.redo} />
          <IconButton icon="copy" label="Copy style" shortcut="Ctrl+Alt+C" onClick={handlers.copyStyle} />
          <IconButton icon="paste" label="Paste style" shortcut="Ctrl+Alt+V" disabled={!b.styleClipboard} onClick={b.pasteStyle} />
          <IconButton icon="brush" label={b.painterActive ? 'Format painter armed – click a chart' : 'Format painter'} aria-pressed={b.painterActive} disabled={!b.styleClipboard} onClick={() => b.setPainter(!b.painterActive)} />
          <Menu
            label="Export"
            trigger={
              <button type="button" className="btn">
                <Icon name="download" size="sm" /> Export
              </button>
            }
            items={[
              { label: 'PNG (1×)', onSelect: withScene((sc) => exportChart(sc, 'png', exportMeta(), 1, xo().pngBackground)) },
              { label: 'PNG (2×)', onSelect: withScene((sc) => exportChart(sc, 'png', exportMeta(), 2, xo().pngBackground)) },
              { label: 'PNG (3×)', onSelect: withScene((sc) => exportChart(sc, 'png', exportMeta(), 3, xo().pngBackground)) },
              { label: 'SVG (fonts embedded)', onSelect: withScene((sc) => exportChart(sc, 'svg', exportMeta())) },
              { label: 'SVG (text outlined, for Office)', onSelect: withScene((sc) => exportChart(sc, 'svg-outlined', exportMeta())) },
              { label: 'PowerPoint slide', onSelect: withScene((sc) => exportChartsPptx([{ title: spec.title, scene: sc }], exportMeta(), xo().pptxMode)) },
              {
                label: 'Filtered data + check register (Excel)',
                onSelect: () =>
                  void (async () => {
                    const o = xo();
                    const rows = await getEngine().exportRows({ datasetIds, table, filters, groupBy: [], measures: [] });
                    const s = useSession.getState();
                    const scenario = o.xlsxScenario ? await loadScenario(rebalanceSourceOf(s.engineInfo, s.datasets, s.activeSources.p6).source).catch(() => undefined) : undefined;
                    await exportRowsXlsx(rows, exportMeta(), {
                      ...(o.xlsxChecks ? { checks: s.checks?.results ?? [] } : {}),
                      ...(o.xlsxPivot && result ? { pivots: [result] } : {}),
                      ...(scenario ? { scenario } : {}),
                    });
                  })().catch((e: unknown) => toast('error', 'Export failed', e instanceof Error ? e.message : String(e))),
              },
              'separator',
              { label: 'Export options…', onSelect: () => useExportPrefs.getState().setDialogOpen(true) },
            ]}
          />
          <button type="button" className="btn" onClick={() => setSaveOpen('template')}>
            Save as template
          </button>
          <button type="button" className="btn primary" onClick={() => setSaveOpen('chart')} aria-keyshortcuts="Control+S">
            <Icon name="save" size="sm" /> Save
          </button>
        </div>
      </div>

      {showMeReq ? (
        <ShowMePanel
          presetId={showMeReq.presetId}
          {...(showMeReq.checkId ? { checkId: showMeReq.checkId } : {})}
          filters={filters}
          onClose={() => setShowMeReq(null)}
          onEditInBuilder={(id) => {
            const next = presetSpec(id);
            if (next.table !== table) toast('info', 'Open the matching upload first', `This chart is built on the ${next.table} table; make an upload that carries it the active dataset.`);
            else b.load(next);
          }}
        />
      ) : null}

      <section className="card" aria-labelledby="gallery-h">
        <div className="card-title">
          <h2 id="gallery-h">Suggested charts</h2>
          <select
            className="select sm"
            aria-label="Open a preset"
            value=""
            onChange={(e) => {
              if (e.target.value) b.load(presetSpec(e.target.value));
            }}
          >
            <option value="">Presets…</option>
            {CHART_PRESETS.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </select>
        </div>
        <div className="gallery" role="group" aria-label="Recommended chart types">
          {recs.slice(0, 8).map((r) => {
            const info = CHART_TYPES.find((t) => t.id === r.chartType)!;
            return (
              <button
                key={r.chartType}
                type="button"
                className="gallery-item"
                aria-pressed={spec.chartType === r.chartType}
                onClick={() => (r.presetId && r.chartType === 'shadedGap' && spec.chartType !== 'shadedGap' ? b.apply('Apply preset', () => ({ ...presetSpec(r.presetId!), title: spec.title === 'Untitled chart' ? presetSpec(r.presetId!).title : spec.title })) : b.apply('Change chart type', (s) => ({ ...s, chartType: r.chartType })))}
              >
                <span className="gi-name">{info.name}</span>
                <span className="gi-why">{r.why}</span>
              </button>
            );
          })}
        </div>
      </section>

      <div className="builder">
        <section className="card" aria-labelledby="fields-h">
          <h2 id="fields-h" className="section-label">
            Fields
          </h2>
          <p className="xs muted" style={{ marginTop: 0 }}>
            Drag a field into a well, or use + to choose a well with the keyboard.
          </p>
          <h3 className="section-label">Measures</h3>
          <ul className="field-list" aria-label="Measures">
            {measures.map((f) => (
              <FieldPill key={f.name} f={f} onAdd={(w) => b.apply(`Add ${f.label}`, (s) => addToWell(s, w, f.name))} />
            ))}
          </ul>
          <h3 className="section-label" style={{ marginTop: 12 }}>
            Dimensions
          </h3>
          <ul className="field-list" aria-label="Dimensions">
            {dims.map((f) => (
              <FieldPill key={f.name} f={f} onAdd={(w) => b.apply(`Add ${f.label}`, (s) => addToWell(s, w, f.name))} />
            ))}
          </ul>
        </section>
        <div className="stack" style={{ minWidth: 0 }}>
          <div className="wells">
            {WELLS.map((w) => (
              <Well key={w.id} id={w.id} label={w.label} fields={spec.wells[w.id]} spec={spec} labelOf={labelOf} />
            ))}
          </div>
          <div className="row">
            <Segmented
              label="Aggregation"
              hideLabel={false}
              value={spec.aggregation}
              options={[
                { value: 'sum', label: 'Sum' },
                { value: 'avg', label: 'Avg' },
                { value: 'count', label: 'Count' },
              ]}
              onChange={(v) => b.apply('Change aggregation', (s) => ({ ...s, aggregation: v as BuilderAggregation }))}
            />
            <Segmented
              label="Window"
              hideLabel={false}
              value={spec.window.kind === 'rolling' ? 'rolling' : spec.window.kind === 'cumulative' ? 'cumulative' : spec.window.kind === 'shareOfTotal' ? 'shareOfTotal' : 'none'}
              options={[
                { value: 'none', label: 'Plain' },
                { value: 'cumulative', label: 'Cumulative' },
                { value: 'rolling', label: 'Rolling 4' },
                { value: 'shareOfTotal', label: 'Share' },
              ]}
              onChange={(v) => b.apply('Change window', (s) => ({ ...s, window: v === 'rolling' ? { kind: 'rolling', n: 4 } : { kind: v as 'none' | 'cumulative' | 'shareOfTotal' } }))}
            />
          </div>
          <div
            ref={frameRef}
            className="chart-frame"
            data-painter={b.painterActive}
            onClick={() => {
              // Format painter: the mark click (below) has already selected the target element.
              if (useBuilder.getState().takePaint()) useBuilder.getState().pasteStyle();
            }}
            data-testid="chart-canvas"
          >
            {error ? <p className="callout danger">{error}</p> : null}
            {result?.unresolvedFields?.length ? <p className="callout warning small">Not on this dataset: {result.unresolvedFields.map(labelOf).join(', ')}.</p> : null}
            {viewSpec !== spec && measureSel ? <p className="xs muted" style={{ margin: '0 0 4px' }} data-testid="measure-note">Measures from the filter panel: {describeMeasureSelection(measureSel)}.</p> : null}
            <ChartView spec={viewSpec} result={result} fields={fields} onCrossFilter={onCross} onScene={onScene} instanceId={EXPLORE_CHART_ID} onMarkClick={onMarkClick} />
            <ChartFindingsBadge table={spec.table} filters={filters} title={spec.title} />
            <p className="xs muted" style={{ margin: '8px 0 0' }}>
              Click an element to format it in the inspector; click a data mark to cross-filter.
              {result ? ` ${result.matchedRows.toLocaleString('en-US')} rows matched.` : ''}
            </p>
          </div>
        </div>
      </div>

      <InspectorContent title="Chart">
        <div className="stack">
          <ChartOptions spec={spec} fields={tableFields} />
          <hr />
          <div className="row between">
            <h3 className="section-label" style={{ margin: 0 }}>
              Format: {selectionLabel(b.selection)}
            </h3>
            {b.selection.element !== 'chartArea' ? (
              <button type="button" className="btn sm ghost" onClick={() => b.setSelection({ element: 'chartArea' })}>
                Chart area
              </button>
            ) : null}
          </div>
          {/* Element picker: every formattable element, including the whole chart (chart-type / family options such
              as the shaded-gap band colours) that has no mark of its own to click. */}
          <select
            className="select sm"
            aria-label="Element to format"
            value={elementKey(b.selection)}
            onChange={(e) => {
              const opt = elementOptions(chartSpec).find((o) => o.key === e.target.value);
              if (opt) b.setSelection(opt.selection);
            }}
          >
            {!elementOptions(chartSpec).some((o) => o.key === elementKey(b.selection)) ? <option value={elementKey(b.selection)}>{selectionLabel(b.selection)}</option> : null}
            {elementOptions(chartSpec).map((o) => (
              <option key={o.key} value={o.key}>
                {o.label}
              </option>
            ))}
          </select>
          <div id="element-inspector-mount" data-chart-id={EXPLORE_CHART_ID}>
            <Inspector
              spec={chartSpec}
              selection={b.selection}
              mode={scheme}
              headingLevel={4}
              onChange={(next, description) =>
                b.apply(description, (s) => {
                  const overrides = overridesFor(s, next);
                  const out = { ...s };
                  if (overrides) out.overrides = overrides;
                  else delete out.overrides;
                  return out;
                }, `inspector:${description.split(' → ')[0]}`)
              }
            />
          </div>
        </div>
      </InspectorContent>

      <SaveDialog open={saveOpen !== null} onOpenChange={(o) => !o && setSaveOpen(null)} asTemplate={saveOpen === 'template'} />
    </div>
  );
}
