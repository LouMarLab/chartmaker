/**
 * Templates: the built-in templates (definitions shipped with the app, `templates/builtin/*.json`) and the user's
 * saved templates. Applying a template instantiates it with its parameters (e.g. the team sheet), re-binds every
 * chart with the chart engine's field resolver against the active data, opens the remap dialog when fields are
 * missing, and opens the result in Dashboards, Reports or Explore – where it redraws from the semantic fields on
 * every new upload.
 */
import { useEffect, useMemo, useState, type ReactElement } from 'react';
import type { CanonicalTableName, DataField, DatasetKind, FieldDef, TemplateBody } from '@chartmaker/contracts';
import { definitions, listDefinitions, useDefinitions } from '../definitions/definitionsStore';
import type { DefinitionRecord } from '../definitions/types';
import { useRouter } from '../router/router';
import { useBuilder, EXPLORE_CHART_ID } from '../explore/builderStore';
import { fromChartSpec } from '../integration/charts';
import { useFilterStore } from '../filters/filterStore';
import { KIND_LABELS, useSession } from '../state/sessionStore';
import { Dialog, EmptyState, Skeleton } from '../components/ui';
import { Icon } from '../components/Icon';
import { toast } from '../state/toastStore';
import { facetsFor } from '../integration/engineClient';
import { BUILTIN_TEMPLATES } from '../templates/registry';
import { chartsOf, defaultParams, instantiate, type Instance, type TemplateParams } from '../templates/instantiate';
import { fieldsForSession, remapInstance, resolveInstance, type FieldsFor, type MissingTemplateField, type TemplateResolution } from '../templates/resolve';
import { datasetFor, clearModelCaches } from '../templates/useTemplateData';
import { describeSource, type DataSourceSpec } from '../templates/dataSource';
import { MODEL_SCHEMAS } from '../templates/modelTables';
import { RemapDialog } from '../templates/RemapDialog';
import { useDashboard, useReport, useTemplateOrigin } from '../templates/openStore';
import { plural } from '../lib/format';

/** A template as listed (built-in or saved). */
interface Listed {
  id: string;
  name: string;
  description?: string;
  body: TemplateBody;
  builtin: boolean;
  record?: DefinitionRecord<TemplateBody>;
}

/** Required fields of a template missing from a field list (kept for callers that only have names). */
export function missingFields(t: TemplateBody, available: string[]): string[] {
  return t.requiredFields.filter((f) => !f.optional && !available.includes(f.name)).map((f) => f.name);
}

/** The session's field lookup for template resolution. */
function useFieldsFor(): FieldsFor {
  const datasets = useSession((s) => s.datasets);
  const activeId = useSession((s) => s.activeDatasetId);
  const fieldsMap = useSession((s) => s.fields);
  return useMemo(
    () =>
      fieldsForSession((table: CanonicalTableName): readonly FieldDef[] | null => {
        const d = datasetFor(table, datasets, activeId);
        return d ? (fieldsMap[d.id] ?? null) : null;
      }),
    [datasets, activeId, fieldsMap],
  );
}

/** Opens an instance in its page. */
function openInstance(inst: Instance, t: Listed, remap: Record<string, string>, navigate: (p: string, params?: Record<string, string | undefined>) => void): void {
  clearModelCaches();
  const origin = { templateId: t.id, templateName: t.name, name: inst.name, remap };
  if (inst.kind === 'dashboard') {
    useDashboard.getState().load(structuredClone(inst.body));
    useTemplateOrigin.getState().set('dashboard', origin);
    navigate('/dashboards', { open: undefined });
  } else if (inst.kind === 'report') {
    useReport.getState().load(structuredClone(inst.body));
    useTemplateOrigin.getState().set('report', origin);
    navigate('/reports', { open: undefined });
  } else {
    const spec = fromChartSpec(inst.body.spec);
    if (!spec) {
      toast('warning', 'This template has no chart to open');
      return;
    }
    useBuilder.getState().load(spec);
    if (inst.body.pinnedFilters?.length) useFilterStore.getState().pinToChart(EXPLORE_CHART_ID, inst.body.pinnedFilters, inst.body.pinnedMode ?? 'merge');
    navigate('/explore');
  }
  toast('success', `Opened “${inst.name}”`, Object.keys(remap).length ? `Remapped ${plural(Object.keys(remap).length, 'field')}.` : 'Every field resolved against the active data.');
}

function statusOf(res: TemplateResolution, kinds: DatasetKind[], loadedKinds: Set<DatasetKind>): { label: string; tone: 'ok' | 'review' | 'neutral' } {
  if (kinds.length && !kinds.some((k) => loadedKinds.has(k))) return { label: `Needs ${kinds.map((k) => KIND_LABELS[k]).slice(0, 2).join(' or ')}`, tone: 'neutral' };
  if (res.missing.length) return { label: `${plural(res.missing.length, 'field')} to map`, tone: 'review' };
  if (res.unloaded.length) return { label: 'Partly loaded', tone: 'neutral' };
  return { label: 'Ready', tone: 'ok' };
}

/** Parameter picker (values from the active data, else the default). */
function ParamPicker({ t, params, onChange }: { t: Listed; params: TemplateParams; onChange(p: TemplateParams): void }): ReactElement | null {
  const datasets = useSession((s) => s.datasets);
  const activeId = useSession((s) => s.activeDatasetId);
  const [options, setOptions] = useState<Record<string, string[]>>({});
  const list = t.body.parameters ?? [];
  useEffect(() => {
    const d = datasetFor('fact_weekly', datasets, activeId);
    if (!d || !list.length) return;
    let cancel = false;
    void facetsFor({ datasetIds: [d.id], table: 'fact_weekly', fields: list.map((p) => p.field), filters: [], maxValues: 200 })
      .then((res) => !cancel && setOptions(Object.fromEntries(res.map((f) => [f.field, f.values.map((v) => String(v.value)).filter((v) => v !== 'null')]))))
      .catch(() => undefined);
    return () => {
      cancel = true;
    };
  }, [datasets, activeId, t.id]);
  if (!list.length) return null;
  return (
    <>
      {list.map((p) => {
        const vals = options[p.field]?.length ? options[p.field]! : p.default ? [p.default] : [];
        const id = `param-${t.id}-${p.name}`.replace(/[^a-z0-9-]/gi, '-');
        return (
          <div key={p.name} className="row" style={{ gap: 6 }}>
            <label htmlFor={id} className="small muted">
              {p.label}
            </label>
            <select id={id} className="select sm" value={params[p.name] ?? p.default ?? ''} onChange={(e) => onChange({ ...params, [p.name]: e.target.value })}>
              {vals.map((v) => (
                <option key={v} value={v}>
                  {v}
                </option>
              ))}
            </select>
          </div>
        );
      })}
    </>
  );
}

function sourceList(inst: Instance): DataSourceSpec[] {
  const out: DataSourceSpec[] = [];
  for (const c of chartsOf(inst)) {
    const ds = (c.body.spec.options?.['dataSource'] as DataSourceSpec | undefined) ?? { table: 'fact_weekly' as const };
    if (!out.some((o) => JSON.stringify(o) === JSON.stringify(ds))) out.push(ds);
  }
  return out;
}

/** Outline preview of a template instance. */
function PreviewDialog({ t, inst, res, open, onOpenChange, onApply }: { t: Listed; inst: Instance | null; res: TemplateResolution | null; open: boolean; onOpenChange(o: boolean): void; onApply(): void }): ReactElement {
  const outline: { title: string; items: string[] }[] = !inst
    ? []
    : inst.kind === 'dashboard'
      ? [{ title: `Dashboard “${inst.name}” – ${plural(inst.body.items.length, 'tile')} on a ${inst.body.layout.columns}-column grid`, items: inst.body.items.map((i) => `${i.title ?? i.id} (${i.kind === 'chart' && i.chart && 'spec' in i.chart ? i.chart.spec.type : i.kind})`) }]
      : inst.kind === 'report'
        ? inst.body.pages.map((p, i) => ({ title: `Page ${i + 1}: ${p.name ?? ''} (${inst.body.page.size} ${inst.body.page.orientation})`, items: p.items.filter((x) => x.kind !== 'sectionTitle').map((x) => `${x.title ?? x.text?.text?.split('\n')[0]?.replace(/\*\*/g, '') ?? x.kind} (${x.kind === 'chart' && x.chart && 'spec' in x.chart ? x.chart.spec.type : x.kind})`) }))
        : [{ title: inst.name, items: [] }];
  return (
    <Dialog
      open={open}
      onOpenChange={onOpenChange}
      title={t.name}
      description={t.description}
      size="wide"
      footer={
        <>
          <button type="button" className="btn" onClick={() => onOpenChange(false)}>
            Close
          </button>
          <button type="button" className="btn primary" onClick={onApply}>
            Apply
          </button>
        </>
      }
    >
      <div className="stack" style={{ gap: 12 }}>
        <p className="small" style={{ margin: 0 }}>
          For: {t.body.datasetKinds.map((k) => KIND_LABELS[k]).join(', ')} · Data from {inst ? sourceList(inst).map(describeSource).join('; ') : '–'}
        </p>
        <p className="small" style={{ margin: 0 }}>
          Fields: {t.body.requiredFields.map((f) => f.name).join(', ')}
        </p>
        {res?.missing.length ? <p className="callout warning small">Not in the active data: {res.missing.map((m) => m.ref).join(', ')} – you can map them when you apply.</p> : null}
        <div className="template-outline">
          {outline.map((o) => (
            <section key={o.title}>
              <h3 className="section-label">{o.title}</h3>
              <ul className="small">
                {o.items.map((x, i) => (
                  <li key={i}>{x}</li>
                ))}
              </ul>
            </section>
          ))}
        </div>
      </div>
    </Dialog>
  );
}

function TemplateCard({ t, fieldsFor, loadedKinds }: { t: Listed; fieldsFor: FieldsFor; loadedKinds: Set<DatasetKind> }): ReactElement {
  const navigate = useRouter((s) => s.navigate);
  const [params, setParams] = useState<TemplateParams>(() => defaultParams(t.body));
  const [preview, setPreview] = useState(false);
  const [remapOpen, setRemapOpen] = useState(false);
  const inst = useMemo(() => instantiate(t.body, params), [t.body, params]);
  const res = useMemo(() => (inst ? resolveInstance(inst, fieldsFor) : null), [inst, fieldsFor]);
  const status = res ? statusOf(res, t.body.datasetKinds, loadedKinds) : { label: 'Empty template', tone: 'neutral' as const };
  const apply = (): void => {
    setPreview(false);
    if (!inst || !res) {
      toast('warning', 'This template has nothing to open');
      return;
    }
    if (res.missing.length) setRemapOpen(true);
    else openInstance(inst, t, {}, navigate);
  };
  const allFields = (m: MissingTemplateField): readonly DataField[] => ('model' in m.source ? MODEL_SCHEMAS[m.source.model] : (fieldsFor(m.source) ?? []));
  return (
    <article className="card template-card" aria-labelledby={`tpl-${t.id}`}>
      <div className="row between" style={{ alignItems: 'flex-start' }}>
        <h3 id={`tpl-${t.id}`}>{t.name}</h3>
        <span className={`badge ${status.tone}`}>{status.label}</span>
      </div>
      {t.description ? <p className="small muted clamp-3">{t.description}</p> : null}
      <p className="xs muted">
        {inst ? (inst.kind === 'dashboard' ? 'Dashboard' : inst.kind === 'report' ? 'Report' : 'Chart') : '–'} · For {t.body.datasetKinds.map((k) => KIND_LABELS[k]).join(', ')}
      </p>
      <div className="row wrap" style={{ gap: 8, marginTop: 'auto' }}>
        <ParamPicker t={t} params={params} onChange={setParams} />
        <span className="grow" />
        <button type="button" className="btn sm" onClick={() => setPreview(true)} aria-label={`Preview ${t.name}`}>
          Preview
        </button>
        <button type="button" className="btn sm primary" onClick={apply} aria-label={`Apply ${t.name}`}>
          Apply
        </button>
        {t.record ? (
          <button type="button" className="btn sm" onClick={() => void definitions().duplicate(t.record!.id).then(() => useDefinitions.getState().touch())}>
            Duplicate
          </button>
        ) : null}
      </div>
      <PreviewDialog t={t} inst={inst} res={res} open={preview} onOpenChange={setPreview} onApply={apply} />
      {res?.missing.length ? (
        <RemapDialog
          open={remapOpen}
          onOpenChange={setRemapOpen}
          name={t.name}
          missing={res.missing}
          fieldsFor={allFields}
          onApply={(remap) => {
            setRemapOpen(false);
            if (inst) openInstance(remapInstance(inst, remap), t, remap, navigate);
          }}
        />
      ) : null}
    </article>
  );
}

/** The Templates page. */
export default function TemplatesPage(): ReactElement {
  const client = useDefinitions((s) => s.client);
  const revision = useDefinitions((s) => s.revision);
  const datasets = useSession((s) => s.datasets);
  const fieldsFor = useFieldsFor();
  const [mine, setMine] = useState<DefinitionRecord<TemplateBody>[] | null>(null);
  useEffect(() => {
    if (!client) return;
    void listDefinitions('template')
      .then((d) => setMine(d as DefinitionRecord<TemplateBody>[]))
      .catch(() => setMine([]));
  }, [client, revision]);
  const loadedKinds = useMemo(() => new Set(datasets.map((d) => d.kind)), [datasets]);
  const builtins: Listed[] = BUILTIN_TEMPLATES.map((t) => ({ id: t.id, name: t.name, ...(t.description ? { description: t.description } : {}), body: t.body, builtin: true }));
  const categories = [...new Set(builtins.map((t) => t.body.category ?? 'Other'))];
  return (
    <div className="stack" style={{ gap: 20 }}>
      <div className="page-header">
        <div className="grow">
          <h1>Templates</h1>
          <p>Reusable dashboards, reports and charts bound to semantic fields. Apply one to open it on the active data; it redraws from the same fields after every new upload.</p>
        </div>
      </div>
      {datasets.length === 0 ? (
        <p className="callout small">
          <Icon name="info" size="sm" /> No data loaded yet. Templates open without data and fill in as soon as you upload the workbooks on the Home page.
        </p>
      ) : null}
      {categories.map((c) => (
        <section key={c} aria-labelledby={`cat-${c}`}>
          <h2 id={`cat-${c}`} className="section-label">
            Built-in · {c}
          </h2>
          <div className="grid grid-3">
            {builtins
              .filter((t) => (t.body.category ?? 'Other') === c)
              .map((t) => (
                <TemplateCard key={t.id} t={t} fieldsFor={fieldsFor} loadedKinds={loadedKinds} />
              ))}
          </div>
        </section>
      ))}
      <section aria-labelledby="mine-h">
        <h2 id="mine-h" className="section-label">
          My templates
        </h2>
        {mine === null ? (
          <Skeleton count={2} />
        ) : mine.length === 0 ? (
          <EmptyState icon="layers" title="No saved templates">
            Use “Save as template” on the Explore page to keep a chart with its fields; it is listed here and re-binds to any upload with the same fields.
          </EmptyState>
        ) : (
          <div className="grid grid-3">
            {mine.map((r) => (
              <TemplateCard key={r.id} t={{ id: r.id, name: r.name, ...(r.description ? { description: r.description } : {}), body: r.body, builtin: false, record: r }} fieldsFor={fieldsFor} loadedKinds={loadedKinds} />
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
