/**
 * Turning a template definition into something the app opens: parameter substitution (`{{name}}` in titles, text
 * and filter values), the choice of member for a parameter value (a dashboard member keyed `param=value`, e.g.
 * `teamSheet=700`, wins over `default`), and the expansion of `repeatBy` small-multiple rows (TEMP Dashboard grid).
 */
import type { ChartDefinitionBody, DashboardBody, DashboardItem, FilterClause, ReportLayoutBody, TemplateBody, TemplateMember } from '@chartmaker/contracts';

/** Parameter values by name. */
export type TemplateParams = Record<string, string>;

/** Value of a repeat row meaning "all values of the field" (the clause is dropped). */
export const REPEAT_ALL = '*';

/** Default parameter values of a template. */
export function defaultParams(t: TemplateBody): TemplateParams {
  const out: TemplateParams = {};
  for (const p of t.parameters ?? []) if (p.default !== undefined) out[p.name] = p.default;
  return out;
}

/** Replaces `{{name}}` tokens in every string of a JSON value. */
export function substitute<T>(value: T, params: TemplateParams): T {
  const walk = (v: unknown): unknown => {
    if (typeof v === 'string') return v.replace(/\{\{(\w+)\}\}/g, (m, k: string) => params[k] ?? m);
    if (Array.isArray(v)) return v.map(walk);
    if (v && typeof v === 'object') return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, walk(x)]));
    return v;
  };
  return walk(value) as T;
}

/** Picks the member for the parameter values: `name=value` keys first, else `default`, else the first. */
export function pickMember<B>(members: readonly TemplateMember<B>[] | undefined, params: TemplateParams): TemplateMember<B> | undefined {
  if (!members?.length) return undefined;
  const keyed = members.find((m) => {
    const [k, v] = m.key.split('=');
    return v !== undefined && params[k ?? ''] === v;
  });
  return keyed ?? members.find((m) => m.key === 'default') ?? members[0];
}

/** Drops clauses whose values became the "all" marker. */
function dropAllClauses(clauses: FilterClause[] | undefined): FilterClause[] | undefined {
  if (!clauses) return clauses;
  return clauses.filter((c) => !(c.kind === 'values' && c.values.length === 1 && c.values[0] === REPEAT_ALL));
}

function cleanItem(item: DashboardItem): DashboardItem {
  const chart = item.chart && 'spec' in item.chart ? item.chart : null;
  if (!chart?.pinnedFilters) return item;
  const pinned = dropAllClauses(chart.pinnedFilters) ?? [];
  const next: ChartDefinitionBody = { ...chart, pinnedFilters: pinned };
  if (!pinned.length) delete next.pinnedFilters;
  return { ...item, chart: next };
}

/**
 * Expands `repeatBy` (rows): the tiles are repeated once per value, each band below the previous one, with
 * `{{repeat}}` replaced by the value (`*` = every value: its clauses are dropped and titles read "All").
 */
export function expandRepeat(d: DashboardBody): DashboardBody {
  const rb = d.repeatBy;
  if (!rb || rb.direction !== 'rows' || !rb.values?.length) return d;
  const band = d.items.reduce((a, i) => Math.max(a, i.y + i.h), 0);
  const items: DashboardItem[] = [];
  rb.values.forEach((v, r) => {
    const label = v === REPEAT_ALL ? 'All' : v;
    for (const it of d.items) {
      const titled = substitute(it, { repeat: v });
      const withLabel = { ...titled, ...(it.title ? { title: it.title.replace(/\{\{repeat\}\}/g, label) } : {}) };
      items.push(cleanItem({ ...withLabel, id: `${it.id}-r${r}`, y: it.y + r * band }));
    }
  });
  const { repeatBy: _r, ...rest } = d;
  return { ...rest, items };
}

/** What applying a template opens. */
export type Instance =
  | { kind: 'dashboard'; name: string; body: DashboardBody }
  | { kind: 'report'; name: string; body: ReportLayoutBody }
  | { kind: 'chart'; name: string; body: ChartDefinitionBody };

/** Instantiates a template with parameter values (dashboard first, then report, then the first chart). */
export function instantiate(t: TemplateBody, params: TemplateParams = defaultParams(t)): Instance | null {
  const p = { ...defaultParams(t), ...params };
  const dash = pickMember(t.dashboards, p);
  if (dash) {
    const body = expandRepeat(substitute(dash.body, p));
    return { kind: 'dashboard', name: substitute(dash.name, p), body: { ...body, sharedFilters: dropAllClauses(body.sharedFilters) ?? [] } };
  }
  if (t.report) return { kind: 'report', name: substitute(t.report.name, p), body: substitute(t.report.body, p) };
  const c = t.charts?.[0];
  if (c) return { kind: 'chart', name: substitute(c.name, p), body: substitute(c.body, p) };
  return null;
}

/** Every chart body of an instance (inline charts only), with a location label. */
export function chartsOf(inst: Instance): { where: string; body: ChartDefinitionBody }[] {
  if (inst.kind === 'chart') return [{ where: inst.name, body: inst.body }];
  if (inst.kind === 'dashboard') return inst.body.items.flatMap((i) => (i.chart && 'spec' in i.chart ? [{ where: i.title ?? i.id, body: i.chart }] : []));
  return inst.body.pages.flatMap((p) => p.items.flatMap((i) => (i.chart && 'spec' in i.chart ? [{ where: `${p.name ?? p.id} · ${i.title ?? i.id}`, body: i.chart }] : [])));
}
