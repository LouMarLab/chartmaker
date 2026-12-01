/**
 * The always-visible filter panel: hull/project (aliases, copy flags), organisation tree, ISO week range with brush
 * and presets, report week, WBS tree, status/location/resource/role/class lists, measures, data-confidence rating,
 * "only flagged", numeric ranges, chips, saved filter sets and the "this chart / all charts" scope. Every value
 * shows its faceted count; values with High/Review findings carry a red/amber dot.
 */
import { useCallback, useEffect, useMemo, useState, type ReactElement, type ReactNode } from 'react';
import { useShallow } from 'zustand/react/shallow';
import {
  DATA_CONFIDENCE_RATINGS,
  type CanonicalTableName,
  type DataConfidenceRating,
  type FilterClause,
  type FilterSetDefinition,
  type RangeClause,
  type RatingClause,
  type Scalar,
  type TreeClause,
  type TreeSelection,
  type WeekRangeClause,
} from '@chartmaker/contracts';
import { useFilterStore } from './filterStore';
import { clauseId, describeClause, groupOf, mergedClauses, valuesClauseOf } from './model';
import { FacetList } from './FacetList';
import { TreeView, treeKey, type TreeMark, type TreeNode } from './TreeView';
import { WeekRange } from './WeekRange';
import { useFacets } from './useFacets';
import { tableForKind, useActiveDataset, useSession } from '../state/sessionStore';
import { facetsFor, getEngine } from '../integration/engineClient';
import { Icon } from '../components/Icon';
import { Dialog, IconButton, Segmented } from '../components/ui';
import { definitions, listDefinitions, useDefinitions } from '../definitions/definitionsStore';
import type { DefinitionRecord } from '../definitions/types';
import { toast } from '../state/toastStore';

const LIST_FIELDS: { field: string; label: string }[] = [
  { field: 'status', label: 'Status' },
  { field: 'location', label: 'Location' },
  { field: 'resource', label: 'Resource' },
  { field: 'role', label: 'Role' },
  { field: 'class', label: 'Class' },
  { field: 'projectGroup', label: 'Project group' },
];

const MEASURES = [
  { name: 'planned', label: 'Planned' },
  { name: 'actual', label: 'Actual' },
  { name: 'gap', label: 'Gap' },
  { name: 'ratio', label: 'Ratio' },
];

const NUMERIC_FIELDS = ['planned', 'actual', 'gap', 'budget', 'actualHrs', 'remaining', 'eac', 'growthPct', 'floatWeeks', 'reportWeek'];

/** Collapsible panel section. */
function Section({ id, title, count, children, defaultOpen = true }: { id: string; title: string; count?: number; children: ReactNode; defaultOpen?: boolean }): ReactElement {
  const [open, setOpen] = useState(defaultOpen);
  return (
    <section className="filter-section" aria-labelledby={`fs-${id}`}>
      <h3>
        <button type="button" id={`fs-${id}`} className="filter-section-toggle" aria-expanded={open} aria-controls={`fsb-${id}`} onClick={() => setOpen(!open)}>
          <Icon name={open ? 'chevronDown' : 'chevronRight'} size="sm" />
          {title}
          {count ? <span className="badge accent count">{count}</span> : null}
        </button>
      </h3>
      {open ? (
        <div id={`fsb-${id}`} className="filter-section-body">
          {children}
        </div>
      ) : null}
    </section>
  );
}

/** Cycles a tree path none → include → exclude → none. */
export function cycleTreeSelection(selections: readonly TreeSelection[], path: string[]): TreeSelection[] {
  const k = treeKey(path);
  const cur = selections.find((s) => treeKey(s.path) === k);
  const rest = selections.filter((s) => treeKey(s.path) !== k);
  if (!cur) return [...rest, { path, mode: 'include' }];
  if (cur.mode !== 'exclude') return [...rest, { path, mode: 'exclude' }];
  return rest;
}

/** The filter panel body. */
export function FilterPanel({ search }: { search: string }): ReactElement {
  const dataset = useActiveDataset();
  const teams = useSession((s) => s.teams);
  const projects = useSession((s) => s.projects);
  const fieldsMap = useSession((s) => s.fields);
  const badges = useSession((s) => s.checks?.badges);
  const store = useFilterStore();
  const { state, scope } = store;
  const table = tableForKind(dataset?.kind);
  const fields = useMemo(() => (dataset ? (fieldsMap[dataset.id] ?? []) : []), [dataset, fieldsMap]);
  const has = useCallback((f: string) => fields.some((x) => x.name === f), [fields]);
  const labelOf = useCallback((f: string) => fields.find((x) => x.name === f)?.label ?? f, [fields]);
  const group = groupOf(state, scope);
  const clauses = group.clauses;
  const merged = useMemo(() => mergedClauses(state, scope.kind === 'chart' ? scope.chartId : undefined), [state, scope]);

  const facetFields = useMemo(
    () => ['hull', 'project', 'team', 'isoWeek', 'reportWeek', 'wbsL1', ...LIST_FIELDS.map((l) => l.field)].filter(has),
    [has],
  );
  const { facets } = useFacets(dataset?.id ?? null, table, facetFields, merged, Object.keys(badges ?? {}).length);
  const subTeams = useSubTeams(dataset?.id ?? null, table, has('subTeam'), merged);

  if (!dataset) {
    return (
      <div className="stack">
        <p className="small muted">Upload a workbook (or load the synthetic demo on Home) to filter. Filters you set in the address bar are kept.</p>
        <Chips labelOf={labelOf} />
      </div>
    );
  }

  const valuesSection = (field: string, label: string, extra?: Partial<Parameters<typeof FacetList>[0]>): ReactElement => (
    <FacetList
      field={field}
      label={label}
      facet={facets[field]}
      clause={valuesClauseOf(clauses, field)}
      onToggle={(v) => store.toggleValue(field, v)}
      onMode={(m) => store.setValuesMode(field, m)}
      onClear={() => store.removeClause(clauseId.values(field))}
      globalSearch={search}
      {...extra}
    />
  );

  // Hull / project with aliases and copy flags.
  const projectByKey = new Map(projects.map((p) => [p.key, p]));
  const hullAliases = (hull: Scalar): string => {
    const aliases = projects.filter((p) => p.canonical === hull && !p.isCopy).flatMap((p) => p.aliases);
    return [...new Set(aliases)].join(', ');
  };
  const copyBadge = (v: Scalar): ReactNode => {
    const p = projectByKey.get(String(v));
    return p?.isCopy ? <span className="badge review" title={p.copyOf ? `Copy of ${p.copyOf}` : 'Copy'}>copy</span> : null;
  };

  // Organisation tree from the team master + team facet counts.
  const teamCounts = new Map((facets.team?.values ?? []).map((v) => [String(v.value), v.count]));
  const orgTree = buildOrgTree(teams, teamCounts, badges ?? {}, subTeams);
  const orgClause = clauses.find((c) => c.id === clauseId.orgTree) as TreeClause | undefined;
  const orgMarks = new Map<string, TreeMark>((orgClause?.selections ?? []).map((s) => [treeKey(s.path), s.mode ?? 'include']));
  const cycleTree = (id: string, tree: 'org' | 'wbs', path: string[]): void => {
    const cur = clauses.find((c) => c.id === id) as TreeClause | undefined;
    const selections = cycleTreeSelection(cur?.selections ?? [], path);
    if (selections.length === 0) store.removeClause(id);
    else store.setClause({ id, kind: 'tree', tree, selections });
  };

  const weekClause = clauses.find((c) => c.id === clauseId.week) as WeekRangeClause | undefined;
  const reportClause = clauses.find((c) => c.id === clauseId.reportWeek);
  const ratingClause = clauses.find((c) => c.id === clauseId.rating) as RatingClause | undefined;
  const flagged = clauses.find((c) => c.id === clauseId.flagged);
  const reportWeeks = (facets.reportWeek?.values ?? []).map((v) => Number(v.value)).filter(Number.isFinite);
  const rwMin = reportWeeks.length ? Math.min(...reportWeeks) : 1;
  const rwMax = reportWeeks.length ? Math.max(...reportWeeks) : 1;
  const measures = state.global.measures?.measures ?? ['planned', 'actual'];
  const cumulative = !!state.global.measures?.cumulative;
  const countOf = (ids: string[]): number => clauses.filter((c) => ids.includes(c.id)).length;

  return (
    <div className="stack" style={{ gap: 0 }}>
      <ScopeBar />
      <Chips labelOf={labelOf} />
      <SavedSets />

      {has('hull') || has('project') ? (
        <Section id="hull" title="Hull / project" count={countOf([clauseId.values('hull'), clauseId.values('project'), clauseId.values('isCopy')])}>
          {has('hull')
            ? valuesSection('hull', 'Hull', {
                renderLabel: (v) => (
                  <>
                    {String(v)} <span className="xs muted">{hullAliases(v)}</span>
                  </>
                ),
                textOf: (v) => `${String(v)} ${hullAliases(v)}`,
              })
            : null}
          {has('project') ? (
            <>
              <span className="section-label" style={{ marginTop: 8 }}>
                Project as found (aliases &amp; copies)
              </span>
              {valuesSection('project', 'Project', { annotate: copyBadge })}
            </>
          ) : null}
        </Section>
      ) : null}

      {has('team') ? (
        <Section id="org" title="Department → family → team" count={countOf([clauseId.orgTree])}>
          <TreeView label="Organisation" nodes={orgTree} marks={orgMarks} onCycle={(p) => cycleTree(clauseId.orgTree, 'org', p)} search={search} />
          <p className="xs muted" style={{ margin: 0 }}>
            Click or press Space to include, again to exclude, a third time to clear.
          </p>
        </Section>
      ) : null}

      {has('isoWeek') ? (
        <Section id="weeks" title="ISO weeks" count={countOf([clauseId.week])}>
          <WeekRange
            weeks={facets.isoWeek?.values ?? []}
            clause={weekClause}
            latestWeek={dataset.isoWeekRange?.last}
            onChange={(c) => (c ? store.setClause(c) : store.removeClause(clauseId.week))}
          />
        </Section>
      ) : null}

      {has('reportWeek') ? (
        <Section id="report" title="Report week" count={countOf([clauseId.reportWeek])} defaultOpen={false}>
          <div className="field-row">
            <div className="field">
              <label htmlFor="rw-from">From report</label>
              <input
                id="rw-from"
                className="input sm"
                type="number"
                min={rwMin}
                max={rwMax}
                value={reportClause?.kind === 'reportWeekRange' ? reportClause.from : rwMin}
                onChange={(e) => store.setClause({ id: clauseId.reportWeek, kind: 'reportWeekRange', from: Number(e.target.value), to: reportClause?.kind === 'reportWeekRange' ? reportClause.to : rwMax })}
              />
            </div>
            <div className="field">
              <label htmlFor="rw-to">To report</label>
              <input
                id="rw-to"
                className="input sm"
                type="number"
                min={rwMin}
                max={rwMax}
                value={reportClause?.kind === 'reportWeekRange' ? reportClause.to : rwMax}
                onChange={(e) => store.setClause({ id: clauseId.reportWeek, kind: 'reportWeekRange', from: reportClause?.kind === 'reportWeekRange' ? reportClause.from : rwMin, to: Number(e.target.value) })}
              />
            </div>
          </div>
        </Section>
      ) : null}

      {has('planned') || has('actual') ? (
        <Section id="measures" title="Measures">
          <fieldset className="row" style={{ gap: 12 }}>
            <legend className="sr-only">Measures shown</legend>
            {MEASURES.filter((m) => has(m.name)).map((m) => (
              <label key={m.name} className="check">
                <input
                  type="checkbox"
                  checked={measures.includes(m.name)}
                  onChange={(e) => {
                    const next = e.target.checked ? [...measures, m.name] : measures.filter((x) => x !== m.name);
                    store.setMeasures({ measures: next, ...(cumulative ? { cumulative } : {}) });
                  }}
                />
                {m.label}
              </label>
            ))}
            <label className="check">
              <input type="checkbox" checked={cumulative} onChange={(e) => store.setMeasures({ measures, cumulative: e.target.checked })} />
              Cumulative
            </label>
          </fieldset>
        </Section>
      ) : null}

      {has('workstream') ? (
        <Section id="rating" title="Data confidence" count={countOf([clauseId.rating])} defaultOpen={false}>
          <fieldset className="stack" style={{ gap: 4 }}>
            <legend className="sr-only">Data-confidence rating</legend>
            {DATA_CONFIDENCE_RATINGS.map((r) => (
              <label key={r} className="check">
                <input
                  type="checkbox"
                  checked={!!ratingClause?.ratings.includes(r)}
                  onChange={(e) => {
                    const cur = ratingClause?.ratings ?? [];
                    const next: DataConfidenceRating[] = e.target.checked ? [...cur, r] : cur.filter((x) => x !== r);
                    if (next.length) store.setClause({ id: clauseId.rating, kind: 'rating', ratings: next });
                    else store.removeClause(clauseId.rating);
                  }}
                />
                {r}
              </label>
            ))}
          </fieldset>
        </Section>
      ) : null}

      <Section id="flagged" title="Check findings" count={countOf([clauseId.flagged])} defaultOpen={false}>
        <label className="check">
          <input
            type="checkbox"
            checked={!!flagged}
            onChange={(e) => (e.target.checked ? store.setClause({ id: clauseId.flagged, kind: 'flagged', minSeverity: 'review' }) : store.removeClause(clauseId.flagged))}
          />
          Only flagged (Review or High)
        </label>
        {flagged?.kind === 'flagged' ? (
          <Segmented
            label="Minimum severity"
            hideLabel={false}
            value={flagged.minSeverity ?? 'info'}
            options={[
              { value: 'info', label: 'Info+' },
              { value: 'review', label: 'Review+' },
              { value: 'high', label: 'High' },
            ]}
            onChange={(v) => store.setClause({ ...flagged, minSeverity: v })}
          />
        ) : null}
      </Section>

      {LIST_FIELDS.filter((l) => has(l.field)).map((l) => (
        <Section key={l.field} id={l.field} title={l.label} count={countOf([clauseId.values(l.field)])} defaultOpen={l.field === 'status'}>
          {valuesSection(l.field, l.label)}
        </Section>
      ))}

      {has('wbsL1') ? (
        <Section id="wbs" title="WBS" count={countOf([clauseId.wbsTree])} defaultOpen={false}>
          <WbsTree datasetId={dataset.id} table={table} filters={merged} level1={facets.wbsL1?.values.map((v) => ({ value: String(v.value), count: v.count })) ?? []} clauses={clauses} onCycle={(p) => cycleTree(clauseId.wbsTree, 'wbs', p)} search={search} />
        </Section>
      ) : null}

      <Section id="ranges" title="Numeric ranges" count={clauses.filter((c) => c.kind === 'range').length} defaultOpen={false}>
        <NumericRanges fields={NUMERIC_FIELDS.filter(has)} labelOf={labelOf} clauses={clauses} />
      </Section>
    </div>
  );
}

/**
 * Builds department → family → team → sub-team nodes (m1). Sub-teams come from the data's `subTeam` field
 * (team → sub-team values with row counts); a team without sub-teams is a leaf. None of the current source files has
 * a split finer than the team code, so today every team is a leaf (see docs/ASSUMPTIONS.md).
 */
export function buildOrgTree(
  teams: { code: string; name: string; family: string | null; familyName?: string; department: string | null }[],
  counts: Map<string, number>,
  badges: Record<string, 'info' | 'review' | 'high'>,
  subTeams: Map<string, { value: string; count: number }[]> = new Map(),
): TreeNode[] {
  const depts = new Map<string, Map<string, TreeNode[]>>();
  for (const t of teams) {
    const d = t.department ?? '(none)';
    const f = t.family ?? '(none)';
    if (!depts.has(d)) depts.set(d, new Map());
    const fam = depts.get(d)!;
    if (!fam.has(f)) fam.set(f, []);
    const node: TreeNode = { path: [d, f, t.code], label: `${t.code} – ${t.name}`, count: counts.get(t.code) ?? 0 };
    const subs = subTeams.get(t.code);
    if (subs?.length) node.children = [...subs].sort((a, b) => a.value.localeCompare(b.value)).map((s) => ({ path: [d, f, t.code, s.value], label: s.value, count: s.count }));
    const flag = badges[`team:${t.code}`];
    if (flag) node.flagged = flag;
    fam.get(f)!.push(node);
  }
  const familyName = new Map(teams.map((t) => [t.family ?? '', t.familyName ?? '']));
  const sevRank = { info: 1, review: 2, high: 3 } as const;
  const worst = (nodes: TreeNode[]): TreeNode['flagged'] =>
    nodes.reduce<TreeNode['flagged']>((a, n) => (n.flagged && (!a || sevRank[n.flagged] > sevRank[a]) ? n.flagged : a), undefined);
  return [...depts.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([d, fams]) => {
      const children = [...fams.entries()]
        .sort(([a], [b]) => a.localeCompare(b))
        .map(([f, ts]) => {
          const n: TreeNode = { path: [d, f], label: `${f}${familyName.get(f) ? ` ${familyName.get(f)}` : ''}`, count: ts.reduce((a, t) => a + (t.count ?? 0), 0), children: ts.sort((a, b) => a.label.localeCompare(b.label)) };
          const w = worst(ts);
          if (w) n.flagged = w;
          return n;
        });
      const n: TreeNode = { path: [d], label: `Dept ${d}`, count: children.reduce((a, c) => a + (c.count ?? 0), 0), children };
      const w = worst(children);
      if (w) n.flagged = w;
      return n;
    });
}

/** Team → sub-team values with row counts under the current filters (empty when the data has no sub-teams). */
function useSubTeams(datasetId: string | null, table: CanonicalTableName, available: boolean, filters: FilterClause[]): Map<string, { value: string; count: number }[]> {
  const [map, setMap] = useState(new Map<string, { value: string; count: number }[]>());
  const key = JSON.stringify([datasetId, table, available, filters]);
  useEffect(() => {
    if (!datasetId || !available) {
      setMap(new Map());
      return;
    }
    let cancel = false;
    void getEngine()
      .query({ datasetIds: [datasetId], table, filters, groupBy: [{ field: 'team' }, { field: 'subTeam' }], measures: [{ as: 'n', agg: 'count' }], limit: 5000 })
      .then((r) => {
        if (cancel) return;
        const out = new Map<string, { value: string; count: number }[]>();
        const col = (name: string): ArrayLike<unknown> | undefined => r.columns[r.fields.findIndex((f) => f.name === name)] as ArrayLike<unknown> | undefined;
        const [teamCol, subCol, nCol] = [col('team'), col('subTeam'), col('n')];
        if (!subCol) {
          setMap(new Map());
          return;
        }
        for (let i = 0; i < r.rowCount; i++) {
          const sub = subCol?.[i];
          if (sub === null || sub === undefined || sub === '') continue;
          const team = String(teamCol?.[i]);
          const list = out.get(team) ?? [];
          list.push({ value: String(sub), count: Number(nCol?.[i] ?? 0) });
          out.set(team, list);
        }
        setMap(out);
      })
      .catch(() => !cancel && setMap(new Map()));
    return () => {
      cancel = true;
    };
  }, [key]);
  return map;
}

/** "All charts" vs "This chart" scope (shown when a chart is open). */
function ScopeBar(): ReactElement | null {
  const { scope, setScope, pinTarget } = useFilterStore(useShallow((s) => ({ scope: s.scope, setScope: s.setScope, pinTarget: s.pinTarget })));
  if (!pinTarget) return null;
  return (
    <div className="stack" style={{ gap: 4, paddingBottom: 8 }}>
      <Segmented
        label="Filters apply to"
        hideLabel={false}
        value={scope.kind === 'chart' ? 'chart' : 'global'}
        options={[
          { value: 'global', label: 'All charts' },
          { value: 'chart', label: 'Pin to this chart' },
        ]}
        onChange={(v) => setScope(v === 'chart' ? { kind: 'chart', chartId: pinTarget } : { kind: 'global' })}
      />
    </div>
  );
}

/** Active filter chips (global, pinned to the current chart, cross-filter). */
export function Chips({ labelOf }: { labelOf(field: string): string }): ReactElement | null {
  const { state, scope, pinTarget } = useFilterStore(useShallow((s) => ({ state: s.state, scope: s.scope, pinTarget: s.pinTarget })));
  const removeClause = useFilterStore((s) => s.removeClause);
  const toggleEnabled = useFilterStore((s) => s.toggleEnabled);
  const clearCross = useFilterStore((s) => s.clearCrossFilter);
  const clear = useFilterStore((s) => s.clear);
  const pinned = pinTarget ? (state.pinned[pinTarget]?.clauses ?? []) : [];
  const groups: { title: string; clauses: FilterClause[]; scopeArg: Parameters<typeof removeClause>[1] }[] = [
    { title: 'All charts', clauses: state.global.clauses, scopeArg: { kind: 'global' } },
  ];
  if (pinTarget && pinned.length) groups.push({ title: 'This chart', clauses: pinned, scopeArg: { kind: 'chart', chartId: pinTarget } });
  const cross = state.crossFilter ?? [];
  const total = groups.reduce((a, g) => a + g.clauses.length, 0) + cross.length;
  if (total === 0) return <p className="xs muted" style={{ margin: '0 0 8px' }}>No filters – showing everything.</p>;
  return (
    <div className="stack" style={{ gap: 6, paddingBottom: 8 }} aria-label="Active filters" role="region">
      {groups
        .filter((g) => g.clauses.length)
        .map((g) => (
          <div key={g.title} className="stack" style={{ gap: 4 }}>
            <span className="section-label" style={{ margin: 0 }}>
              {g.title}
            </span>
            <ul className="chips" style={{ listStyle: 'none', margin: 0, padding: 0 }}>
              {g.clauses.map((c) => (
                <li key={c.id} className="chip" data-disabled={c.enabled === false} data-mode={c.kind === 'values' ? c.mode : undefined}>
                  <button type="button" className="chip-label" title="Click to switch this filter on or off" aria-pressed={c.enabled !== false} onClick={() => toggleEnabled(c.id, g.scopeArg)}>
                    {describeClause(c, labelOf)}
                  </button>
                  <button type="button" className="chip-x" aria-label={`Remove filter ${describeClause(c, labelOf)}`} onClick={() => removeClause(c.id, g.scopeArg)}>
                    <Icon name="x" size="sm" />
                  </button>
                </li>
              ))}
            </ul>
          </div>
        ))}
      {cross.length ? (
        <div className="stack" style={{ gap: 4 }}>
          <span className="section-label" style={{ margin: 0 }}>
            Cross-filter (from a chart)
          </span>
          <ul className="chips" style={{ listStyle: 'none', margin: 0, padding: 0 }}>
            {cross.map((c) => (
              <li key={c.id} className="chip">
                <span className="chip-label">{describeClause(c, labelOf)}</span>
              </li>
            ))}
            <li>
              <button type="button" className="btn sm ghost" onClick={clearCross}>
                Clear cross-filter
              </button>
            </li>
          </ul>
        </div>
      ) : null}
      <div>
        <button type="button" className="btn sm ghost" onClick={() => clear(scope.kind === 'chart' ? scope : undefined)}>
          Clear {scope.kind === 'chart' ? 'chart filters' : 'all filters'}
        </button>
      </div>
    </div>
  );
}

/** Saved filter sets (filterSet definitions): apply, save current. */
function SavedSets(): ReactElement {
  const client = useDefinitions((s) => s.client);
  const revision = useDefinitions((s) => s.revision);
  const touch = useDefinitions((s) => s.touch);
  const state = useFilterStore((s) => s.state);
  const replace = useFilterStore((s) => s.replace);
  const [sets, setSets] = useState<DefinitionRecord<FilterSetDefinition>[]>([]);
  const [open, setOpen] = useState(false);
  const [name, setName] = useState('');
  useEffect(() => {
    let cancel = false;
    void listDefinitions('filterSet')
      .then((items) => {
        if (!cancel) setSets(items as DefinitionRecord<FilterSetDefinition>[]);
      })
      .catch(() => undefined);
    return () => {
      cancel = true;
    };
  }, [client, revision]);
  const save = async (): Promise<void> => {
    const body: FilterSetDefinition = { clauses: state.global.clauses, ...(state.global.measures ? { measures: state.global.measures } : {}) };
    try {
      await definitions().create({ type: 'filterSet', name: name.trim() || 'Filter set', body });
      touch();
      setOpen(false);
      setName('');
      toast('success', 'Filter set saved');
    } catch (e) {
      toast('error', 'Could not save the filter set', e instanceof Error ? e.message : String(e));
    }
  };
  return (
    <div className="row" style={{ paddingBottom: 8, gap: 6 }}>
      <select
        className="select sm"
        aria-label="Apply a saved filter set"
        value=""
        onChange={(e) => {
          const s = sets.find((x) => x.id === e.target.value);
          if (!s) return;
          const global = { clauses: s.body.clauses, ...(s.body.measures ? { measures: s.body.measures } : {}) };
          replace({ ...state, global });
          toast('info', `Applied “${s.name}”`);
        }}
        style={{ flex: 1 }}
      >
        <option value="">Saved filter sets…</option>
        {sets.map((s) => (
          <option key={s.id} value={s.id}>
            {s.name}
          </option>
        ))}
      </select>
      <IconButton icon="save" label="Save current filters as a set" size="sm" onClick={() => setOpen(true)} disabled={state.global.clauses.length === 0} />
      <Dialog
        open={open}
        onOpenChange={setOpen}
        size="narrow"
        title="Save filter set"
        description="Saves the global filters (not the data) as a reusable definition."
        footer={
          <>
            <button type="button" className="btn" onClick={() => setOpen(false)}>
              Cancel
            </button>
            <button type="button" className="btn primary" onClick={() => void save()}>
              Save
            </button>
          </>
        }
      >
        <div className="field">
          <label htmlFor="fs-name">Name</label>
          <input id="fs-name" className="input" value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Outfitting, last 13 weeks" />
        </div>
      </Dialog>
    </div>
  );
}

/** Lazy WBS tree: level 1 from the facet, deeper levels fetched per expanded node. */
function WbsTree({ datasetId, table, filters, level1, clauses, onCycle, search }: { datasetId: string; table: Parameters<typeof facetsFor>[0]['table']; filters: FilterClause[]; level1: { value: string; count: number }[]; clauses: FilterClause[]; onCycle(path: string[]): void; search: string }): ReactElement {
  const [children, setChildren] = useState<Record<string, TreeNode[]>>({});
  const own = filters.filter((c) => c.id !== clauseId.wbsTree);
  const build = (path: string[], count: number): TreeNode => {
    const k = treeKey(path);
    const n: TreeNode = { path, label: path[path.length - 1] ?? '', count };
    if (path.length < 6) {
      n.lazy = !children[k];
      if (children[k]) n.children = children[k];
    }
    return n;
  };
  const nodes = level1.map((v) => build([v.value], v.count));
  const expand = (node: TreeNode): void => {
    const level = node.path.length + 1;
    const pathClauses: FilterClause[] = node.path.map((p, i) => ({ id: `wbs-path-${i}`, kind: 'values', field: `wbsL${i + 1}`, mode: 'include', values: [p] }));
    void facetsFor({ datasetIds: [datasetId], table, fields: [`wbsL${level}`], filters: [...own, ...pathClauses] }).then(([f]) => {
      const kids = (f?.values ?? []).filter((v) => v.count > 0 && v.value !== null).map((v) => build([...node.path, String(v.value)], v.count));
      setChildren((c) => ({ ...c, [treeKey(node.path)]: kids }));
    });
  };
  // Re-materialise loaded children into the node objects.
  const attach = (list: TreeNode[]): TreeNode[] =>
    list.map((n) => {
      const kids = children[treeKey(n.path)];
      return kids ? { ...n, lazy: false, children: attach(kids) } : n;
    });
  const wbsClause = clauses.find((c) => c.id === clauseId.wbsTree) as TreeClause | undefined;
  const marks = new Map<string, TreeMark>((wbsClause?.selections ?? []).map((s) => [treeKey(s.path), s.mode ?? 'include']));
  return <TreeView label="WBS" nodes={attach(nodes)} marks={marks} onCycle={onCycle} onExpand={expand} search={search} />;
}

/** Numeric range clauses: add, edit, remove. */
function NumericRanges({ fields, labelOf, clauses }: { fields: string[]; labelOf(f: string): string; clauses: FilterClause[] }): ReactElement {
  const setClause = useFilterStore((s) => s.setClause);
  const removeClause = useFilterStore((s) => s.removeClause);
  const ranges = clauses.filter((c): c is RangeClause => c.kind === 'range');
  const [field, setField] = useState('');
  const available = fields.filter((f) => !ranges.some((r) => r.field === f));
  const num = (v: string): number | undefined => (v.trim() === '' || !Number.isFinite(Number(v)) ? undefined : Number(v));
  return (
    <div className="stack" style={{ gap: 8 }}>
      {ranges.map((r) => (
        <div key={r.id} className="stack" style={{ gap: 4 }}>
          <div className="row between">
            <span className="small" style={{ fontWeight: 600 }}>
              {labelOf(r.field)}
            </span>
            <IconButton icon="x" size="sm" label={`Remove ${labelOf(r.field)} range`} onClick={() => removeClause(r.id)} />
          </div>
          <div className="field-row">
            <input
              className="input sm"
              type="number"
              aria-label={`${labelOf(r.field)} minimum`}
              placeholder="min"
              value={r.min ?? ''}
              onChange={(e) => {
                const next: RangeClause = { ...r };
                const v = num(e.target.value);
                if (v === undefined) delete next.min;
                else next.min = v;
                setClause(next);
              }}
            />
            <input
              className="input sm"
              type="number"
              aria-label={`${labelOf(r.field)} maximum`}
              placeholder="max"
              value={r.max ?? ''}
              onChange={(e) => {
                const next: RangeClause = { ...r };
                const v = num(e.target.value);
                if (v === undefined) delete next.max;
                else next.max = v;
                setClause(next);
              }}
            />
          </div>
        </div>
      ))}
      {available.length ? (
        <div className="row" style={{ gap: 6 }}>
          <select className="select sm" aria-label="Field for a numeric range" value={field} onChange={(e) => setField(e.target.value)} style={{ flex: 1 }}>
            <option value="">Add a range on…</option>
            {available.map((f) => (
              <option key={f} value={f}>
                {labelOf(f)}
              </option>
            ))}
          </select>
          <button
            type="button"
            className="btn sm"
            disabled={!field}
            onClick={() => {
              setClause({ id: clauseId.range(field), kind: 'range', field });
              setField('');
            }}
          >
            Add
          </button>
        </div>
      ) : null}
    </div>
  );
}
