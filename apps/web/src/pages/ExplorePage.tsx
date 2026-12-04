/**
 * Explore: the chart builder. Guided gallery (recommendations for the fields in the wells, shaded-gap preset first
 * for PvA data), drag-and-drop field wells with a keyboard alternative, aggregation and window options, undo/redo,
 * copy/paste style, format painter, save as chart or template, and exports.
 */
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type DragEvent, type ReactElement, type ReactNode } from 'react';
import type { ChartDefinitionBody, ChartSpec, FieldDef, FilterClause, Scalar, Scene, TemplateBody, TimeBin } from '@chartmaker/contracts';
import { useShallow } from 'zustand/react/shallow';
import { useBuilder, EXPLORE_CHART_ID } from '../explore/builderStore';
import { Inspector, selectionFromMark, selectionLabel, setIn, type ElementSelection } from '@chartmaker/inspector';
import { autoSecondaryAxis, axisSourceFormats, overridesFor } from '../explore/chartSpec';
import { useThemeStore } from '../theme/themeStore';
import {
  AUTO_TOP_N,
  CHART_TYPES,
  DEPT_CODE_CLAUSE,
  WELLS,
  addToWell,
  allowedAggregations,
  chartTypeGroups,
  deriveTitle,
  effectiveHideEmpty,
  effectiveTopN,
  excludesDeptCodes,
  isRatioMeasure,
  plotsTeamsOnP6,
  mixedUnits,
  moveInWell,
  recommendChartTypes,
  removeFromWell,
  timeAxisField,
  typeUnavailableReason,
  UNAVAILABLE_TYPES,
  unitGroupLabel,
  wellsShortfall,
  type BuilderAggregation,
  type BuilderSpec,
  type ChartTypeId,
  type WellId,
} from '../explore/model';
import { useChartQuery } from '../explore/useChartQuery';
import { ChartView, CHART_PRESETS, fromChartSpec, presetMissingFields, presetSpec, toChartSpec } from '../integration/charts';
import { TITLE_TOKEN_HELP, titleTokens } from '../explore/titleTokens';
import { LayoutHandles, layoutTarget } from '../explore/LayoutHandles';
import { ShowMePanel } from '../checks/ShowMePanel';
import { exportChart, exportChartsPptx, exportRowsXlsx, makeMeta } from '../integration/exporters';
import { getEngine } from '../integration/engineClient';
import { useFilterStore } from '../filters/filterStore';
import { describeClause, mergedClauses } from '../filters/model';
import { applyMeasureSelection, describeMeasureSelection, measureSelectionFor } from '../filters/measures';
import { tableForKind, useActiveDataset, useSession } from '../state/sessionStore';
import { useRouter } from '../router/router';
import { useCommandShortcuts, usePanePriority } from '../shell/shortcuts';
import { InspectorContent } from '../shell/Inspector';
import { Icon } from '../components/Icon';
import { Dialog, EmptyState, IconButton, Menu, Segmented } from '../components/ui';
import { definitions, useDefinitions } from '../definitions/definitionsStore';
import { toast } from '../state/toastStore';
import { useUnsavedWork } from '../state/unsavedWork';
import { DefinitionsError } from '../definitions/types';
import { useExportPrefs, type ExportOptions } from '../exports/exportPrefs';
import { withTable } from '../exports/ChartExportMenu';
import { ChartFindingsBadge } from '../components/ChartFindings';
import { ChartScope } from '../components/ChartScope';
import { ChartStyleMenu } from '../explore/ChartStyleMenu';
import { SHARE_PARAM, ShareLinkError, builderSpecOf, decodeSharedChart, sharedChartOf } from '../explore/shareLinkCodec';
import { ShareLinkDialog, SharedChartWaiting, compatibleDataset, copyChartLink, linkFilters, restoredToast, useShareLink } from '../explore/ShareLink';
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

const AGG_LABELS: Record<BuilderAggregation, string> = { sum: 'Sum', avg: 'Average', min: 'Minimum', max: 'Maximum', count: 'Count' };

/**
 * Aggregations the Y well allows (CM-01): the intersection over its non-ratio measures. Ratio measures (Growth vs
 * budget %, Planned / Worked …) are always Σ numerator ÷ Σ denominator, so they offer none.
 */
export function aggregationChoices(spec: BuilderSpec, fields: readonly FieldDef[]): { options: BuilderAggregation[]; ratios: string[] } {
  const ys = spec.wells.y.filter((f) => fields.find((x) => x.name === f)?.role !== 'dimension');
  const ratios = ys.filter((f) => isRatioMeasure(f, fields));
  const plain = ys.filter((f) => !isRatioMeasure(f, fields));
  if (ys.length > 0 && plain.length === 0) return { options: [], ratios };
  const all: BuilderAggregation[] = ['sum', 'avg', 'min', 'max', 'count'];
  return { options: all.filter((a) => plain.every((f) => allowedAggregations(f, fields).includes(a))), ratios };
}

function ChartOptions({ spec, fields }: { spec: BuilderSpec; fields: FieldDef[] }): ReactElement {
  const apply = useBuilder((s) => s.apply);
  const measures = fields.filter((f) => f.role === 'measure');
  const win = spec.window;
  const aggs = aggregationChoices(spec, fields);
  const label = (n: string): string => fields.find((f) => f.name === n)?.label ?? n;
  const top = effectiveTopN(spec);
  const category = !timeAxisField(spec, fields) && spec.wells.x.length > 0;
  const p6Teams = (spec.table === 'fact_assignment' || spec.table === 'fact_history') && fields.some((f) => f.name === 'isDepartmentCode');
  return (
    <div className="stack">
      <div className="field">
        <label htmlFor="opt-type">Chart type</label>
        {/* Distinct values per type (CM-06: Pie and Donut used to share "pie"), grouped by purpose. */}
        <select id="opt-type" className="select" value={spec.chartType} onChange={(e) => apply('Change chart type', (s) => ({ ...s, chartType: e.target.value as ChartTypeId }))}>
          {chartTypeGroups([...CHART_TYPES, ...UNAVAILABLE_TYPES]).map((g) => (
            <optgroup key={g.label} label={g.label}>
              {g.types.map((t) => {
                // Types this dataset cannot draw whatever the wells are disabled with the reason (QA improvement 3).
                const why = typeUnavailableReason(t.id, fields);
                return (
                  <option key={t.id} value={t.id} disabled={why !== null && t.id !== spec.chartType} title={why ? `${t.name} ${why}` : t.blurb} data-needs={why ?? undefined}>
                    {why ? `${t.name} (${why})` : t.name}
                  </option>
                );
              })}
            </optgroup>
          ))}
        </select>
      </div>
      <div className="field">
        <label htmlFor="opt-agg">Aggregation</label>
        {aggs.options.length ? (
          <select
            id="opt-agg"
            className="select"
            value={aggs.options.includes(spec.aggregation) ? spec.aggregation : aggs.options[0]}
            onChange={(e) => apply('Change aggregation', (s) => ({ ...s, aggregation: e.target.value as BuilderAggregation }))}
          >
            {aggs.options.map((a) => (
              <option key={a} value={a}>
                {AGG_LABELS[a]}
              </option>
            ))}
          </select>
        ) : (
          <select id="opt-agg" className="select" disabled value="ratio" aria-describedby="opt-agg-note">
            <option value="ratio">Ratio of sums (Σ ÷ Σ)</option>
          </select>
        )}
        {aggs.ratios.length ? (
          <p id="opt-agg-note" className="xs muted" style={{ margin: '4px 0 0' }} data-testid="ratio-note">
            {aggs.ratios.map(label).join(', ')} {aggs.ratios.length === 1 ? 'is' : 'are'} always computed over the group as a ratio of sums (hours-weighted), never summed or averaged per row.
          </p>
        ) : null}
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
      {category || p6Teams ? (
        <fieldset className="field" style={{ border: 0, padding: 0, margin: 0 }} data-testid="category-options">
          <legend className="small" style={{ fontWeight: 600 }}>
            Categories
          </legend>
          {category ? (
            <>
              <label htmlFor="opt-topn" className="small">
                Top N + Other
              </label>
              <select
                id="opt-topn"
                className="select"
                value={spec.topN === undefined ? 'auto' : String(spec.topN)}
                onChange={(e) =>
                  apply('Top N', (s) => {
                    const next: BuilderSpec = { ...s };
                    if (e.target.value === 'auto') delete next.topN;
                    else next.topN = Number(e.target.value);
                    return next;
                  })
                }
              >
                <option value="auto">Automatic ({top.auto && top.n ? `top ${AUTO_TOP_N} + Other above 20 categories` : 'all categories'})</option>
                <option value="0">All categories</option>
                {[5, 10, 15, 20, 30].map((n) => (
                  <option key={n} value={n}>
                    Top {n} + Other
                  </option>
                ))}
              </select>
              <label className="check small" style={{ display: 'flex', minHeight: 26 }}>
                <input
                  type="checkbox"
                  checked={effectiveHideEmpty(spec, fields)}
                  onChange={(e) => apply(e.target.checked ? 'Hide empty categories' : 'Show empty categories', (s) => ({ ...s, hideEmpty: e.target.checked }))}
                />{' '}
                Hide zero or blank categories
              </label>
            </>
          ) : null}
          {p6Teams ? (
            <label className="check small" style={{ display: 'flex', minHeight: 26 }}>
              <input
                type="checkbox"
                checked={!spec.excludeDeptCodes}
                onChange={(e) =>
                  apply(e.target.checked ? 'Include department-level codes' : 'Leave out department-level codes', (s) => {
                    const next: BuilderSpec = { ...s };
                    if (e.target.checked) delete next.excludeDeptCodes;
                    else next.excludeDeptCodes = true;
                    return next;
                  })
                }
              />{' '}
              Include department-level codes (6100 … 6900)
            </label>
          ) : null}
        </fieldset>
      ) : null}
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

/**
 * Department-level codes on a team chart under the current filters (CM-15): the codes and their rows, whether the
 * chart includes them (default since 2026-12-02) or leaves them out.
 */
function useDeptCodeCount(spec: BuilderSpec, datasetIds: string[], filters: FilterClause[]): { codes: string[]; rows: number } | null {
  const [out, setOut] = useState<{ codes: string[]; rows: number } | null>(null);
  const active = plotsTeamsOnP6(spec) && datasetIds.length > 0;
  const key = active ? JSON.stringify([spec.table, datasetIds, filters]) : '';
  useEffect(() => {
    if (!active) {
      setOut(null);
      return;
    }
    let cancel = false;
    getEngine()
      .query({
        datasetIds,
        table: spec.table,
        filters: [...filters, { id: 'dept-codes', kind: 'values', field: 'isDepartmentCode', mode: 'include', values: [true] }],
        groupBy: [{ field: 'team' }],
        measures: [{ as: 'n', agg: 'count' }],
      })
      .then((r) => {
        if (cancel) return;
        const ti = r.fields.findIndex((f) => f.name === 'team');
        const col = (r.columns[ti] ?? []) as ArrayLike<Scalar>;
        setOut({ codes: Array.from({ length: r.rowCount }, (_, k) => String(col[k])), rows: r.matchedRows });
      })
      .catch(() => !cancel && setOut(null));
    return () => {
      cancel = true;
    };
    // `key` serialises the inputs.
  }, [key]);
  return out;
}

/** Notes and one-click fixes above the chart: mixed units on one axis (CM-22), excluded department codes (CM-15). */
function ChartAdvice({ spec, fields, datasetIds, filters }: { spec: BuilderSpec; fields: readonly FieldDef[]; datasetIds: string[]; filters: FilterClause[] }): ReactElement | null {
  const apply = useBuilder((s) => s.apply);
  const dept = useDeptCodeCount(spec, datasetIds, filters);
  const mixed = mixedUnits(spec, fields);
  const label = (n: string): string => fields.find((f) => f.name === n)?.label ?? n;
  // "Remaining hours (hours)" reads badly: the unit is named only when the label does not already carry it.
  const withUnit = (n: string, g: Parameters<typeof unitGroupLabel>[0]): string => {
    const l = label(n);
    const u = unitGroupLabel(g);
    return l.toLowerCase().includes(u.toLowerCase()) ? l : `${l} (${u})`;
  };
  const items: ReactElement[] = [];
  // The chart type needs more fields in the wells than they hold (QA improvement 3): say which, per well.
  const short = wellsShortfall(spec, fields);
  if (short) {
    const name = [...CHART_TYPES, ...UNAVAILABLE_TYPES].find((t) => t.id === spec.chartType)?.name ?? spec.chartType;
    items.push(
      <p key="needs" className="callout info small" role="status" style={{ margin: 0 }} data-testid="type-needs">
        {name} needs more fields: {short}.
      </p>,
    );
  }
  if (mixed) {
    const names = mixed.secondary.map((m) => withUnit(m.field, m.group)).join(', ');
    const first = withUnit(spec.wells.y[0]!, mixed.primary);
    if (autoSecondaryAxis(spec)) {
      items.push(
        <p key="mixed" className="xs muted" style={{ margin: 0 }} data-testid="mixed-units-note">
          {names} {mixed.secondary.length === 1 ? 'is' : 'are'} drawn on the secondary axis: the unit differs from {first}.
        </p>,
      );
    } else {
      items.push(
        <div key="mixed" className="callout warning small row" style={{ gap: 8, alignItems: 'center' }} role="status" data-testid="mixed-units-warning">
          <span className="grow">
            {first} and {names} share one value axis – the scales are not comparable.
          </span>
          <button
            type="button"
            className="btn sm"
            onClick={() =>
              apply('Move to secondary axis', (s) => {
                const next: BuilderSpec = { ...s, chartType: 'combo' };
                delete next.comboSameAxis;
                return next;
              })
            }
          >
            Move to secondary axis
          </button>
        </div>,
      );
    }
  }
  if (dept && dept.codes.length) {
    const what = `${dept.codes.length} department-level ${dept.codes.length === 1 ? 'code' : 'codes'} (${dept.codes.join(', ')}; ${dept.rows.toLocaleString('en-US')} rows)`;
    const left = excludesDeptCodes(spec);
    items.push(
      <p key="dept" className="xs muted row" style={{ margin: 0, gap: 6 }} data-testid="dept-codes-note">
        <span>{left ? `${what} left out – they are bookings on a department, not a team.` : `Includes ${what} – bookings on a department, not a team.`}</span>
        {left ? (
          <button
            type="button"
            className="btn sm ghost"
            onClick={() =>
              apply('Include department-level codes', (s) => {
                const next: BuilderSpec = { ...s };
                delete next.excludeDeptCodes;
                return next;
              })
            }
          >
            Include them
          </button>
        ) : (
          <button type="button" className="btn sm ghost" onClick={() => apply('Leave out department-level codes', (s) => ({ ...s, excludeDeptCodes: true }))}>
            Leave them out
          </button>
        )}
      </p>,
    );
  }
  return items.length ? <div className="stack" style={{ gap: 4, marginBottom: 6 }}>{items}</div> : null;
}

/** A title box that wraps and grows with its text (CM-20: long titles were clipped). */
function TitleInput({ value, onChange, auto, onReset }: { value: string; onChange(v: string): void; auto: boolean; onReset(): void }): ReactElement {
  const ref = useRef<HTMLTextAreaElement>(null);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    el.style.height = 'auto';
    // scrollHeight excludes the borders of a border-box textarea.
    if (el.scrollHeight) el.style.height = `${el.scrollHeight + el.offsetHeight - el.clientHeight}px`;
  }, [value]);
  return (
    <div className="row" style={{ gap: 6, alignItems: 'flex-start', flexWrap: 'nowrap' }}>
      <label htmlFor="chart-title" className="sr-only">
        Chart title
      </label>
      <textarea
        ref={ref}
        id="chart-title"
        title={TITLE_TOKEN_HELP}
        className="input"
        rows={1}
        style={{ fontSize: 'var(--font-xl)', fontWeight: 600, minHeight: 40, flex: '1 1 auto', minWidth: 0, width: '100%', resize: 'none', overflow: 'hidden', lineHeight: 1.3, paddingTop: 6, paddingBottom: 6 }}
        value={value}
        onChange={(e) => onChange(e.target.value.replace(/\n/g, ' '))}
        onKeyDown={(e) => {
          if (e.key === 'Enter') e.preventDefault();
        }}
      />
      {!auto ? (
        <IconButton icon="undo" label="Use the automatic title" onClick={onReset} />
      ) : null}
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
  // Series keys of the rendered chart (series split by a field), for the inspector's series-order control (EL-96);
  // kept as a joined string so a redraw with the same series does not re-render the page.
  const [plottedKeys, setPlottedKeys] = useState('');
  const onScene = useCallback((sc: Scene | null) => {
    sceneRef.current = sc;
    const keys: string[] = [];
    const visit = (n: Scene['root'] | Scene['root']['children'][number]): void => {
      const k = n.datum?.seriesKey;
      if (k !== undefined && !keys.includes(k)) keys.push(k);
      if (n.kind === 'group') n.children.forEach(visit);
    };
    if (sc) visit(sc.root);
    setPlottedKeys(keys.join('\u001f'));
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
  const teams = useSession((s) => s.teams);
  // Title tokens (EL-03): {dataset}, {dataDate}, {team}, {hull}, {filter:<field>} from the dataset and filters.
  const textTokens = useMemo(() => titleTokens({ dataset, filters, teams }), [dataset, filters, teams]);
  // Drag / resize handles of the selected title, legend or plot area (EL-05, EL-106, FO-75).
  const selection = b.selection;
  const layoutOverlay = useCallback(
    (scene: Scene): ReactNode =>
      layoutTarget(selection) ? (
        <LayoutHandles
          scene={scene}
          spec={toChartSpec(useBuilder.getState().spec, EXPLORE_CHART_ID)}
          selection={selection}
          onCommit={(path, layout, description) =>
            useBuilder.getState().apply(description, (s) => {
              const overrides = overridesFor(s, setIn(toChartSpec(s, EXPLORE_CHART_ID), path, layout));
              const out = { ...s };
              if (overrides) out.overrides = overrides;
              else delete out.overrides;
              return out;
            })
          }
        />
      ) : null,
    [selection],
  );
  // What the chart covers (QA improvement 5): the filters plus the department-code exclusion when chosen.
  const scopeFilters = useMemo(() => (excludesDeptCodes(viewSpec) ? [...filters, DEPT_CODE_CLAUSE] : filters), [viewSpec, filters]);
  useUnsavedWork('explore', b.dirty);

  useEffect(() => {
    setPinTarget(EXPLORE_CHART_ID);
    return () => setPinTarget(null);
  }, [setPinTarget]);

  // Share links (QA improvement 8): ?chart=<config> is decoded, checked and kept until a compatible dataset is
  // loaded; a damaged or unknown link is reported and changes nothing.
  const pendingShare = useShareLink((s) => s.pending);
  const shareError = useShareLink((s) => s.error);
  const allDatasets = useSession((s) => s.datasets);
  const activeId = useSession((s) => s.activeDatasetId);
  useEffect(() => {
    const p = params[SHARE_PARAM];
    if (!p) return;
    let cancel = false;
    decodeSharedChart(p)
      .then((c) => {
        if (!cancel) useShareLink.getState().setPending(c);
      })
      .catch((e: unknown) => {
        if (cancel) return;
        const msg = e instanceof ShareLinkError ? e.message : 'The chart link could not be read.';
        useShareLink.getState().setError(msg);
        useShareLink.getState().setPending(null);
        setParams({ [SHARE_PARAM]: undefined });
        toast('error', 'Could not open the chart link', msg);
      });
    return () => {
      cancel = true;
    };
  }, [params[SHARE_PARAM]]);
  useEffect(() => {
    if (!pendingShare) return;
    const target = compatibleDataset(pendingShare, allDatasets, activeId);
    if (!target) return;
    let cancel = false;
    void (async () => {
      if (target.id !== useSession.getState().activeDatasetId) await useSession.getState().setActive(target.id);
      if (cancel || useShareLink.getState().pending !== pendingShare) return;
      useBuilder.getState().load(builderSpecOf(pendingShare));
      useShareLink.getState().setPending(null);
      setParams({ [SHARE_PARAM]: undefined });
      restoredToast(pendingShare);
    })();
    return () => {
      cancel = true;
    };
  }, [pendingShare, allDatasets, activeId]);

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
      else if (table === 'fact_history') st.load(presetSpec('p6.history.weekly'));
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
  // Explore's chart settings live in the inspector: at mid widths it docks and the filter pane folds to its rail (A-114).
  usePanePriority('inspector');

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

  const shareErrorNote = shareError ? (
    <div className="callout danger small row" role="alert" style={{ gap: 8, alignItems: 'center' }} data-testid="share-error">
      <span className="grow">Could not open the chart link: {shareError} Nothing was changed.</span>
      <button type="button" className="btn sm ghost" onClick={() => useShareLink.getState().setError(null)}>
        Dismiss
      </button>
    </div>
  ) : null;
  if (!dataset || (pendingShare && !compatibleDataset(pendingShare, allDatasets, activeId))) {
    return (
      <div className="stack">
        <div className="page-header">
          <div className="grow">
            <h1>Explore</h1>
            <p>Build a chart from the loaded data.</p>
          </div>
        </div>
        {shareErrorNote}
        {pendingShare ? (
          <SharedChartWaiting chart={pendingShare} />
        ) : (
          <EmptyState icon="chart" title="No data loaded" action={<a href="#/">Upload on Home</a>}>
            Load a Planned vs Actual workbook or a P6 export to build charts. The Planned vs Actual shaded-gap chart is the first suggestion.
          </EmptyState>
        )}
      </div>
    );
  }

  const tableFields = fields.filter((f) => f.tables.includes(table));
  const dims = tableFields.filter((f) => f.role === 'dimension');
  const measures = tableFields.filter((f) => f.role === 'measure');
  const aggChoices = aggregationChoices(spec, tableFields);

  return (
    <div className="stack" style={{ gap: 16 }}>
      <div className="page-header">
        <div className="grow">
          <TitleInput
            value={spec.title}
            auto={!!spec.titleAuto}
            onChange={(v) => b.apply('Rename chart', (s) => ({ ...s, title: v, titleAuto: false }), 'title')}
            onReset={() => b.apply('Automatic title', (s) => ({ ...s, titleAuto: true, title: deriveTitle(s, fields) }))}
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
              // The chart's table as shown (a table visual in its sort), BX-55.
              { label: 'Table (CSV)', onSelect: withTable(EXPLORE_CHART_ID, 'csv', spec.title) },
              { label: 'Table (Excel)', onSelect: withTable(EXPLORE_CHART_ID, 'xlsx', spec.title) },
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
          <button
            type="button"
            className="btn"
            onClick={() => void copyChartLink(sharedChartOf(spec, dataset.kind).spec, [dataset.kind], linkFilters(useFilterStore.getState().state)).catch((e: unknown) => toast('error', 'Could not make the link', e instanceof Error ? e.message : String(e)))}
            title="Copy a link that opens this chart (type, fields, formatting, filters) – it holds no data"
          >
            <Icon name="copy" size="sm" /> Copy link
          </button>
          <ChartStyleMenu />
          <button type="button" className="btn" onClick={() => setSaveOpen('template')}>
            Save as template
          </button>
          <button type="button" className="btn primary" onClick={() => setSaveOpen('chart')} aria-keyshortcuts="Control+S">
            <Icon name="save" size="sm" /> Save
          </button>
        </div>
      </div>

      {shareErrorNote}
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
            {CHART_PRESETS.map((p) => {
              // Presets whose fields the active dataset lacks are greyed out with the reason (CM-13).
              const missing = presetMissingFields(p, fields);
              const why = missing.length ? `Not available for this dataset – needs ${missing.map(labelOf).join(', ')}` : p.description;
              return (
                <option key={p.id} value={p.id} disabled={missing.length > 0} title={why} data-missing={missing.join(',') || undefined}>
                  {missing.length ? `${p.name} (needs ${missing.map(labelOf).join(', ')})` : p.name}
                </option>
              );
            })}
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
            {aggChoices.options.some((a) => a === 'sum' || a === 'avg' || a === 'count') ? (
              <Segmented
                label="Aggregation"
                hideLabel={false}
                value={spec.aggregation}
                options={(['sum', 'avg', 'count'] as const).filter((a) => aggChoices.options.includes(a)).map((a) => ({ value: a, label: a === 'avg' ? 'Avg' : a === 'sum' ? 'Sum' : 'Count' }))}
                onChange={(v) => b.apply('Change aggregation', (s) => ({ ...s, aggregation: v as BuilderAggregation }))}
              />
            ) : aggChoices.ratios.length ? (
              <span className="small muted" data-testid="ratio-aggregation">
                Aggregation: ratio of sums
              </span>
            ) : null}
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
            <ChartAdvice spec={viewSpec} fields={tableFields} datasetIds={datasetIds} filters={filters} />
            <ChartView
              spec={viewSpec}
              result={result}
              fields={fields}
              onCrossFilter={onCross}
              onScene={onScene}
              instanceId={EXPLORE_CHART_ID}
              onMarkClick={onMarkClick}
              textTokens={textTokens}
              overlay={layoutOverlay}
              onTableSort={(sort) =>
                b.apply(sort ? `Sort table by ${labelOf(sort.field)} (${sort.direction === 'asc' ? 'ascending' : 'descending'})` : 'Table in data order', (s) => {
                  const next: BuilderSpec = { ...s };
                  if (sort) next.tableSort = sort;
                  else delete next.tableSort;
                  return next;
                })
              }
            />
            <ChartScope dataset={dataset} filters={scopeFilters} />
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
              sourceFormats={axisSourceFormats(chartSpec, fields)}
              {...(plottedKeys && sceneRef.current ? { scene: sceneRef.current } : {})}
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
      <ShareLinkDialog />
    </div>
  );
}
