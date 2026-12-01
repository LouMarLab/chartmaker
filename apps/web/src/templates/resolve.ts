/**
 * Template ↔ data binding: resolves every chart of an instantiated template with the chart engine's field resolver
 * (`resolveFields`) against the fields its source offers (the active dataset's semantic fields for table sources,
 * the static model schemas for model sources), collects the missing fields with ranked suggestions (type match and
 * name similarity) and applies the user's remap to charts, pinned/shared filters and KPI measures.
 */
import { builderTags } from '../explore/chartSpec';
import type { CanonicalTableName, ChartDefinitionBody, DataField, DashboardItem, FieldDef, FilterClause, FieldType, KpiSpec, MeasureSpec } from '@chartmaker/contracts';
import { applyRemap, resolveFields, suggestFields, type FieldSuggestion } from '@chartmaker/chart-engine';
import { dataSourceOf, type DataSourceSpec } from './dataSource';
import { MODEL_SCHEMAS } from './modelTables';
import { chartsOf, type Instance } from './instantiate';

/** Data fields of a semantic field definition list on one table. */
export function dataFieldsOf(defs: readonly FieldDef[], table: CanonicalTableName): DataField[] {
  const type = (t: FieldDef['type']): FieldType => (t === 'number' ? 'number' : t === 'boolean' ? 'boolean' : t === 'date' ? 'date' : 'string');
  return defs.filter((d) => d.tables.includes(table)).map((d) => ({ name: d.name, type: type(d.type), semantic: d.name, label: d.label }));
}

/** The source of a chart body: its data source, else the table tag of an Explore spec (`"<type>|<table>"`). */
export function sourceOfChart(body: ChartDefinitionBody): DataSourceSpec {
  const ds = dataSourceOf(body.spec);
  if (ds) return ds;
  const tag = builderTags(body.spec).table as CanonicalTableName | undefined;
  return { table: tag || 'fact_weekly' };
}

/** Fields offered by a source; `null` when the source is not loaded (nothing to check against yet). */
export type FieldsFor = (ds: DataSourceSpec) => DataField[] | null;

/** Builds a `FieldsFor` from the session's per-table semantic fields. */
export function fieldsForSession(tableFields: (table: CanonicalTableName) => readonly FieldDef[] | null): FieldsFor {
  return (ds) => {
    if ('model' in ds) return MODEL_SCHEMAS[ds.model];
    const defs = tableFields(ds.table);
    return defs ? dataFieldsOf(defs, ds.table) : null;
  };
}

/** One missing field across the template. */
export interface MissingTemplateField {
  ref: string;
  types: FieldType[];
  /** Charts (or tiles) that use it. */
  where: string[];
  /** Ranked replacements (best first). */
  suggestions: FieldSuggestion[];
  /** Source it is missing from. */
  source: DataSourceSpec;
}

/** Result of resolving a template instance. */
export interface TemplateResolution {
  ok: boolean;
  missing: MissingTemplateField[];
  /** Sources with nothing loaded (charts that will show an empty state). */
  unloaded: DataSourceSpec[];
  charts: number;
}

function kpiFields(k: KpiSpec): string[] {
  const of = (m: MeasureSpec): string[] => {
    const list: (string | undefined)[] = m.agg === 'ratio' ? [m.numerator.field, m.denominator.field] : m.agg === 'share-of-total' ? [m.of.field] : [m.field];
    return list.filter((x): x is string => !!x);
  };
  return [...of(k.measure), ...clauseFields(k.filters)];
}

function clauseFields(cs: readonly FilterClause[] | undefined): string[] {
  return (cs ?? []).flatMap((c) => ('field' in c && typeof c.field === 'string' ? [c.field] : []));
}

/** Resolves every chart, KPI and filter of an instance. */
export function resolveInstance(inst: Instance, fieldsFor: FieldsFor): TemplateResolution {
  const missing = new Map<string, MissingTemplateField>();
  const unloaded: DataSourceSpec[] = [];
  const note = (ds: DataSourceSpec, ref: string, types: FieldType[], where: string, fields: DataField[]): void => {
    const key = `${JSON.stringify(ds)}|${ref}`;
    const cur = missing.get(key);
    if (cur) {
      if (!cur.where.includes(where)) cur.where.push(where);
      return;
    }
    missing.set(key, { ref, types, where: [where], suggestions: suggestFields(ref, types, fields), source: ds });
  };
  const charts = chartsOf(inst);
  for (const { where, body } of charts) {
    const ds = sourceOfChart(body);
    const fields = fieldsFor(ds);
    if (!fields) {
      if (!unloaded.some((u) => JSON.stringify(u) === JSON.stringify(ds))) unloaded.push(ds);
      continue;
    }
    const res = resolveFields(body.spec, fields);
    for (const m of res.missing) note(ds, m.ref, m.types, where, fields);
    for (const f of clauseFields(body.pinnedFilters)) if (!fields.some((x) => x.name === f || x.semantic === f)) note(ds, f, [], where, fields);
  }
  if (inst.kind === 'dashboard') {
    const kpis = inst.body.items.filter((i): i is DashboardItem & { kpi: KpiSpec } => i.kind === 'kpi' && !!i.kpi);
    for (const i of kpis) {
      const ds: DataSourceSpec = { table: i.kpi.table };
      const fields = fieldsFor(ds);
      if (!fields) continue;
      for (const f of kpiFields(i.kpi)) if (!fields.some((x) => x.name === f)) note(ds, f, ['number'], i.title ?? i.id, fields);
    }
    const shared = fieldsFor({ table: 'fact_weekly' });
    if (shared) for (const f of clauseFields(inst.body.sharedFilters)) if (!shared.some((x) => x.name === f)) note({ table: 'fact_weekly' }, f, [], 'Shared filters', shared);
  }
  return { ok: missing.size === 0, missing: [...missing.values()], unloaded, charts: charts.length };
}

function remapClauses(cs: FilterClause[] | undefined, remap: Record<string, string>): FilterClause[] | undefined {
  return cs?.map((c) => ('field' in c && typeof c.field === 'string' && remap[c.field] ? ({ ...c, field: remap[c.field] } as FilterClause) : c));
}

function remapChart(body: ChartDefinitionBody, remap: Record<string, string>): ChartDefinitionBody {
  const out: ChartDefinitionBody = { ...body, spec: applyRemap(body.spec, remap) };
  const pinned = remapClauses(body.pinnedFilters, remap);
  if (pinned) out.pinnedFilters = pinned;
  if (body.requiredFields) out.requiredFields = body.requiredFields.map((f) => remap[f] ?? f);
  return out;
}

function remapMeasure(m: MeasureSpec, remap: Record<string, string>): MeasureSpec {
  const r = (s: string | undefined): string | undefined => (s === undefined ? s : (remap[s] ?? s));
  if (m.agg === 'ratio') return { ...m, numerator: { ...m.numerator, ...(m.numerator.field ? { field: r(m.numerator.field)! } : {}) }, denominator: { ...m.denominator, ...(m.denominator.field ? { field: r(m.denominator.field)! } : {}) } };
  if (m.agg === 'share-of-total') return { ...m, of: { ...m.of, ...(m.of.field ? { field: r(m.of.field)! } : {}) } };
  return { ...m, ...(m.field ? { field: r(m.field)! } : {}) };
}

/** Applies a remap (old semantic name → field of the active data) to every chart, KPI and filter of an instance. */
export function remapInstance(inst: Instance, remap: Record<string, string>): Instance {
  const keys = Object.keys(remap).filter((k) => remap[k] && remap[k] !== k);
  if (!keys.length) return inst;
  const r = Object.fromEntries(keys.map((k) => [k, remap[k]!]));
  if (inst.kind === 'chart') return { ...inst, body: remapChart(inst.body, r) };
  if (inst.kind === 'dashboard') {
    return {
      ...inst,
      body: {
        ...inst.body,
        sharedFilters: remapClauses(inst.body.sharedFilters, r) ?? [],
        items: inst.body.items.map((i) => ({
          ...i,
          ...(i.chart && 'spec' in i.chart ? { chart: remapChart(i.chart, r) } : {}),
          ...(i.kpi ? { kpi: { ...i.kpi, measure: remapMeasure(i.kpi.measure, r), ...(i.kpi.filters ? { filters: remapClauses(i.kpi.filters, r)! } : {}) } } : {}),
        })),
      },
    };
  }
  return {
    ...inst,
    body: {
      ...inst.body,
      ...(inst.body.filters ? { filters: remapClauses(inst.body.filters, r)! } : {}),
      pages: inst.body.pages.map((p) => ({ ...p, items: p.items.map((i) => ({ ...i, ...(i.chart && 'spec' in i.chart ? { chart: remapChart(i.chart, r) } : {}), ...(i.kpi ? { kpi: { ...i.kpi, measure: remapMeasure(i.kpi.measure, r) } } : {}) })) })),
    },
  };
}
