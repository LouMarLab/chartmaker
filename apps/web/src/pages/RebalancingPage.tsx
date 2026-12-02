/**
 * Manhour rebalancing: live levers with instant recalculation, results, capacity scenarios, bottlenecks, capacity
 * history, data checks, saved scenarios (save / duplicate / rename / delete) and side-by-side comparison of 2–4
 * scenarios. A capacity check, not a schedule: the model never starts work before its P6 date.
 */
import { useEffect, useMemo, useState, type ReactElement } from 'react';
import { rebalancingResultsByHull } from '@chartmaker/chart-engine';
import {
  defaultScenarioInputs,
  type ScenarioComparison,
  type ScenarioDefinitionBody,
  type ScenarioResult,
} from '@chartmaker/contracts';
import { useScenario } from '../rebalancing/scenarioStore';
import { DefinitionBar } from '../components/DefinitionBar';
import { Levers, leverInputId, priorityInputId } from '../rebalancing/levers';
import { capacityWarnings, duplicateHullPairs } from '../rebalancing/capacityFindings';
import { CapacityWarnings, ScopeNote, StatusBanner } from '../rebalancing/status';
import { leverIssues, type LeverIssue } from '@chartmaker/rebalance';
import { compareOn, loadSyntheticInputs, runOn, type RebalanceSource } from '../integration/rebalance';
import { getEngine } from '../integration/engineClient';
import { SeriesChart } from '../integration/charts';
import { SceneView } from '../components/SceneView';
import { rebalanceTable } from '../templates/modelTables';
import { useSession } from '../state/sessionStore';
import { unitOf } from '../worker/sources';
import { listDefinitions, useDefinitions } from '../definitions/definitionsStore';
import type { DefinitionRecord } from '../definitions/types';
import { EmptyState, Skeleton, Tabs } from '../components/ui';
import { fmt1, fmt2, fmtDelta, fmtInt, fmtPct, plural } from '../lib/format';
import { toast } from '../state/toastStore';
import { exportRowsXlsx, makeMeta } from '../integration/exporters';

export { useScenario };

function Kpi({ label, value, hint }: { label: string; value: string; hint?: string }): ReactElement {
  return (
    <div className="kpi">
      <div className="kpi-label">{label}</div>
      <div className="kpi-v">{value}</div>
      {hint ? <div className="xs muted">{hint}</div> : null}
    </div>
  );
}

/** Per-hull Results chart (R-9.4.4): chart1 as small multiples, one panel per hull. */
function HullResults({ r }: { r: ScenarioResult }): ReactElement {
  const data = useMemo(() => rebalanceTable('rebalance.projectQuarters', r), [r]);
  const spec = useMemo(() => rebalancingResultsByHull({ id: 'rb-results-hulls', title: 'By hull – planned demand, rebalanced plan and available capacity' }), []);
  const rows = Math.max(1, Math.ceil(r.demand.byProject.length / 3));
  return (
    <figure className="chart-frame" style={{ margin: 0, minHeight: 0 }} data-testid="hull-results">
      <SceneView spec={spec} data={data} height={120 + rows * 240} instanceId="rb-results-hulls" />
    </figure>
  );
}

function ResultsTab({ r }: { r: ScenarioResult }): ReactElement {
  const labels = r.quarters.map((q) => q.label);
  const s = r.summary;
  return (
    <div className="stack" style={{ gap: 16 }}>
      <ScopeNote r={r} />
      <div className="kpis">
        <Kpi label="Remaining in P6" value={fmtInt(s.remainingP6)} hint="hours · 600-series teams" />
        <Kpi label="Margin applied" value={fmtPct(s.marginApplied)} hint={`historical overrun ${fmtPct(r.margin.historicalOverrun, 3)}`} />
        <Kpi label="Remaining incl. margin" value={fmtInt(s.remainingInclMargin)} hint="hours" />
        <Kpi label="Capacity in use" value={fmtInt(s.capacityInUse)} hint={`hrs/week · ${fmt1(r.capacity.inUsePeople)} people`} />
        <Kpi label="P6 finish" value={s.p6Finish || '–'} />
        <Kpi label="Rebalanced finish" value={s.rebalancedFinish || '–'} />
        <Kpi label="Peak backlog" value={fmtInt(s.peakBacklog)} hint="hours behind P6" />
        <Kpi label="Longest lag" value={s.longestLag === null ? '–' : `${s.longestLag} qtr`} />
        <Kpi label="Capacity needed for target" value={fmtInt(s.capacityNeededForTarget)} hint={`hrs/week · gap ${fmt1(s.gapToTargetPeople)} people`} />
        <Kpi label="P6 hours after target" value={fmtInt(s.p6HoursAfterTarget)} hint="capacity cannot bring these forward" />
      </div>
      <SeriesChart
        chartType="combo"
        title="Planned demand, rebalanced plan and available capacity"
        xLabel="Quarter"
        categories={labels}
        series={[
          { name: 'Total demand', values: r.demand.totalByQuarter },
          { name: 'Rebalanced hours', values: r.plan?.totalByQuarter ?? labels.map(() => null) },
          { name: 'Available capacity', values: r.quarters.map((q) => q.capacityHours) },
        ]}
      />
      <HullResults r={r} />
      <SeriesChart chartType="line" title="Backlog – hours behind the P6 plan at each quarter end" xLabel="Quarter" categories={labels} series={[{ name: 'Backlog', values: r.plan?.backlog ?? labels.map(() => null) }]} height={220} />
      <section aria-labelledby="by-project-h">
        <h3 id="by-project-h" className="section-label">
          By project
        </h3>
        <div className="table-wrap" tabIndex={0}>
          <table className="table">
            <thead>
              <tr>
                <th scope="col">Hull</th>
                <th scope="col" className="num">Priority</th>
                <th scope="col" className="num">Required incl. margin</th>
                <th scope="col">P6 finish</th>
                <th scope="col">Rebalanced finish</th>
                <th scope="col" className="num">Change (qtr)</th>
                <th scope="col" className="num">Not scheduled</th>
              </tr>
            </thead>
            <tbody>
              {r.demand.byProject.map((p, i) => {
                const pl = r.plan?.byProject[i];
                return (
                  <tr key={p.project}>
                    <td>{p.project}</td>
                    <td className="num">{p.priority}</td>
                    <td className="num">{fmtInt(p.totalRequired)}</td>
                    <td>{p.p6FinishLabel || '–'}</td>
                    <td>{pl?.finishLabel || '–'}</td>
                    <td className="num">{pl?.changeQuarters ?? 'n/a'}</td>
                    <td className="num">{fmtInt(pl?.notScheduled ?? 0)}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </section>
      <section aria-labelledby="by-quarter-h">
        <h3 id="by-quarter-h" className="section-label">
          By quarter
        </h3>
        <div className="table-wrap" tabIndex={0}>
          <table className="table">
            <thead>
              <tr>
                <th scope="col">Quarter</th>
                <th scope="col" className="num">Working weeks</th>
                <th scope="col" className="num">Capacity</th>
                <th scope="col" className="num">Demand</th>
                <th scope="col" className="num">Rebalanced</th>
                <th scope="col" className="num">Variance</th>
                <th scope="col" className="num">Backlog</th>
                <th scope="col" className="num">Lag (qtr)</th>
              </tr>
            </thead>
            <tbody>
              {r.quarters.map((q, i) => (
                <tr key={q.index}>
                  <td>{q.label}</td>
                  <td className="num">{fmt1(q.workingWeeks)}</td>
                  <td className="num">{fmtInt(q.capacityHours)}</td>
                  <td className="num">{fmtInt(r.demand.totalByQuarter[i])}</td>
                  <td className="num">{fmtInt(r.plan?.totalByQuarter[i])}</td>
                  <td className={`num ${(r.demand.varianceByQuarter[i] ?? 0) < 0 ? 'delta-pos' : ''}`}>{fmtInt(r.demand.varianceByQuarter[i])}</td>
                  <td className="num">{fmtInt(r.plan?.backlog[i])}</td>
                  <td className="num">{r.plan?.lag[i] ?? '–'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}

/** Why the "Excluding duplicate hulls" row is missing (or null when it is shown). */
export type DuplicateRowNote = 'no-checks' | 'no-duplicates' | 'manual' | null;

function ScenariosTab({ r, duplicateNote }: { r: ScenarioResult; duplicateNote: DuplicateRowNote }): ReactElement {
  if (!r.scenarios.length) return <p className="callout warning">The plan is blocked – fix the priorities first.</p>;
  const projects = r.demand.byProject.map((p) => p.project);
  const inUse = r.scenarios.find((s) => s.key === 'inUse');
  const excl = r.scenarios.find((s) => s.key === 'excludingDuplicates');
  const recent = r.scenarios.find((s) => s.key === 'recent26');
  const best = r.scenarios.find((s) => s.key === 'best13');
  const std = r.capacity.inUse > 0 && r.capacity.inUsePeople > 0 ? r.capacity.inUse / r.capacity.inUsePeople : null;
  const vsInUse = (c: number): string => (inUse && inUse.capacity > 0 ? ` (${fmtPct(c / inUse.capacity - 1)} vs capacity in use)` : '');
  return (
    <div className="stack">
      <p className="small muted">The same plan worked out for each capacity basis, so the range is always visible. Sensitivity rows re-run the model with that capacity.</p>
      <div className="table-wrap" tabIndex={0}>
        <table className="table rb-scenarios-table" data-testid="rb-scenarios">
          <caption className="sr-only">Capacity scenarios and sensitivity rows</caption>
          <thead>
            <tr>
              <th scope="col">Scenario</th>
              <th scope="col" className="num">Capacity (hrs/wk)</th>
              <th scope="col" className="num">People-equivalent</th>
              {projects.map((p) => (
                <th key={p} scope="col">
                  {p} finish
                </th>
              ))}
              <th scope="col">Rebalanced finish</th>
              <th scope="col" className="num">Longest lag</th>
              <th scope="col" className="num">Peak backlog</th>
              <th scope="col" className="num">Not scheduled</th>
            </tr>
          </thead>
          <tbody>
            {r.scenarios.map((s) => (
              <tr key={s.key} data-key={s.key}>
                <th scope="row" className="rb-row-head">
                  {s.label}
                  {s.key === 'excludingDuplicates' ? <span className="badge review"> sensitivity</span> : null}
                </th>
                <td className="num">{fmtInt(s.capacity)}</td>
                <td className="num">{std ? fmt1(s.people) : '–'}</td>
                {s.finish.map((f, i) => (
                  <td key={i}>{f || '–'}</td>
                ))}
                <td>{s.rebalancedFinish || '–'}</td>
                <td className="num">{s.longestLag}</td>
                <td className="num">{fmtInt(s.peakBacklog)}</td>
                <td className="num">{fmtInt(s.notScheduled)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <ul className="small rb-notes">
        {excl ? (
          <li data-testid="rb-excl-note">
            <strong>Excluding duplicate hulls:</strong> {r.capacity.basisUsed === 'recent26' ? 'the Recent 26-week average' : 'the Best 13-week average'} re-measured without {excl.excludedHulls?.join(', ')}, whose capacity history duplicates another counted hull (check H-08) – {fmtInt(excl.capacity)} hrs/week{vsInUse(excl.capacity)}, peak backlog {fmtInt(excl.peakBacklog)} h, rebalanced finish {excl.rebalancedFinish || '–'}.
          </li>
        ) : (
          <li className="muted" data-testid="rb-excl-note">
            {duplicateNote === 'no-checks'
              ? 'Excluding duplicate hulls: run the data checks on the uploaded P6 history to find counted hulls that duplicate each other (check H-08).'
              : duplicateNote === 'manual'
                ? 'Excluding duplicate hulls: not shown – a manual capacity is used as typed, so the counted hulls do not change it.'
                : 'Excluding duplicate hulls: no counted hull duplicates another counted hull (check H-08), so no capacity is double counted.'}
          </li>
        )}
        {recent && best ? (
          <li>
            <strong>Recent 26-week vs best 13-week:</strong> the recent rate gives {fmtInt(recent.capacity)} hrs/week against {fmtInt(best.capacity)} ({best.capacity > 0 ? fmtPct(recent.capacity / best.capacity - 1) : '–'}), rebalanced finish {recent.rebalancedFinish || '–'} vs {best.rebalancedFinish || '–'}, peak backlog {fmtInt(recent.peakBacklog)} vs {fmtInt(best.peakBacklog)} h.
          </li>
        ) : null}
      </ul>
    </div>
  );
}

function BottlenecksTab({ r }: { r: ScenarioResult }): ReactElement {
  const b = r.bottlenecks;
  return (
    <div className="stack" style={{ gap: 16 }}>
      <p className="small muted">Each trade family is tested on its own measured capacity. The cause is worked out from the P6 data by named rules.</p>
      {b.top.length === 0 ? (
        <p className="callout success">No bottleneck trades.</p>
      ) : (
        <div className="table-wrap" tabIndex={0}>
          <table className="table">
            <thead>
              <tr>
                <th scope="col" className="num">Rank</th>
                <th scope="col">Trade family</th>
                <th scope="col">Severity</th>
                <th scope="col" className="num">Lag</th>
                <th scope="col">Primary cause</th>
                <th scope="col">Evidence</th>
                <th scope="col">What to do</th>
              </tr>
            </thead>
            <tbody>
              {b.top.map((t) => (
                <tr key={t.rank}>
                  <td className="num">{t.rank}</td>
                  <td>{t.family}</td>
                  <td>
                    <span className={`badge ${t.severity === 'High' ? 'high' : t.severity === 'Medium' ? 'review' : 'info'}`}>{t.severity}</span>
                  </td>
                  <td className="num">{t.lag}</td>
                  <td>{t.cause}</td>
                  <td style={{ whiteSpace: 'pre-line', minWidth: 260 }}>{t.evidence}</td>
                  <td style={{ minWidth: 220 }}>{t.action}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <SeriesChart
        chartType="column"
        title="Top bottlenecks – recent rate, proven capacity and rate needed"
        xLabel="Trade family"
        categories={b.chart.map((c) => c.name)}
        series={[
          { name: 'Recent 26-week average (hrs/week)', values: b.chart.map((c) => c.recent26) },
          { name: 'Proven capacity (hrs/week)', values: b.chart.map((c) => c.proven) },
          { name: 'Rate needed to hold P6 (hrs/week)', values: b.chart.map((c) => c.rateNeeded) },
        ]}
      />
      <SeriesChart
        chartType="combo"
        title={b.detail.title}
        xLabel="Quarter"
        categories={b.detail.rows.map((d) => d.label)}
        series={[
          { name: 'P6 planned hours incl. margin', values: b.detail.rows.map((d) => d.planned) },
          { name: 'Hours worked at capacity', values: b.detail.rows.map((d) => d.worked) },
          { name: 'Capacity', values: b.detail.rows.map((d) => d.capacity) },
        ]}
      />
      <section aria-labelledby="ttw-h">
        <h3 id="ttw-h" className="section-label">
          Teams to watch
        </h3>
        <div className="table-wrap" tabIndex={0}>
          <table className="table">
            <thead>
              <tr>
                <th scope="col">Team</th>
                <th scope="col">Family</th>
                <th scope="col" className="num">Recent 26 wk</th>
                <th scope="col" className="num">Best 13 wk</th>
                <th scope="col" className="num">Remaining incl. margin</th>
                <th scope="col" className="num">Rate needed</th>
                <th scope="col">Reading</th>
              </tr>
            </thead>
            <tbody>
              {r.teamsToWatch.map((t) => (
                <tr key={t.team}>
                  <td>{t.team}</td>
                  <td>{t.family}</td>
                  <td className="num">{fmtInt(t.recent26)}</td>
                  <td className="num">{fmtInt(t.best13)}</td>
                  <td className="num">{fmtInt(t.remainingInclMargin)}</td>
                  <td className="num">{fmtInt(t.rateNeeded)}</td>
                  <td>{t.reading}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}

function CapacityTab({ r }: { r: ScenarioResult }): ReactElement {
  const w = r.capacity.weekly;
  return (
    <div className="stack" style={{ gap: 16 }}>
      <div className="kpis">
        <Kpi label="Recent 26-week average" value={fmtInt(r.capacity.recent26)} hint="hrs/week" />
        <Kpi label="Best 13-week average" value={fmtInt(r.capacity.best13)} hint={`${r.capacity.best13Window.firstWeekIso} – ${r.capacity.best13Window.lastWeekIso}`} />
        <Kpi label="Capacity in use" value={fmtInt(r.capacity.inUse)} hint={r.capacity.basisText} />
      </div>
      <SeriesChart
        chartType="line"
        title="Weekly hours delivered and capacity in use"
        xLabel="Week"
        categories={w.map((x) => x.startIso)}
        series={[
          { name: 'Weekly actual hours (counted hulls)', values: w.map((x) => x.hours) },
          { name: 'Rolling 13-week average', values: w.map((x) => x.rolling13) },
          { name: 'Capacity in use', values: w.map(() => r.capacity.inUse) },
        ]}
      />
      <div className="table-wrap" tabIndex={0}>
        <table className="table">
          <caption className="sr-only">Measured capacity per trade family</caption>
          <thead>
            <tr>
              <th scope="col">Family</th>
              <th scope="col" className="num">Recent 26 wk</th>
              <th scope="col" className="num">Best 13 wk</th>
            </tr>
          </thead>
          <tbody>
            {r.capacity.families.map((f) => (
              <tr key={f.code}>
                <td>
                  {f.code} – {f.name}
                </td>
                <td className="num">{fmtInt(f.recent26)}</td>
                <td className="num">{fmtInt(f.best13)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <CapacityWindows r={r} />
    </div>
  );
}

/** The 23 rolling 13-week windows (oldest first) of a family or team, with the best one marked (m13). */
export function windowSeries(c: { windows: number[]; best13: number }, endsIso: string[]): { categories: string[]; values: number[]; best: (number | null)[]; bestIndex: number } {
  const n = c.windows.length;
  const categories = endsIso.slice(0, n).reverse();
  const values = [...c.windows].reverse();
  let bestIndex = 0;
  values.forEach((v, i) => {
    if (v > (values[bestIndex] ?? -Infinity)) bestIndex = i;
  });
  return { categories, values, best: values.map((v, i) => (i === bestIndex ? v : null)), bestIndex };
}

/** Trade-family and team capacity-window charts (rolling 13-week averages ending every 4 weeks). */
function CapacityWindows({ r }: { r: ScenarioResult }): ReactElement | null {
  const fams = r.capacity.families;
  const teams = r.capacity.teams;
  const [team, setTeam] = useState(teams[0]?.code ?? '');
  const ends = r.capacity.windowEndsIso;
  if (!fams.length && !teams.length) return null;
  const famCats = ends.slice(0, Math.max(0, ...fams.map((f) => f.windows.length))).reverse();
  const t = teams.find((x) => x.code === team) ?? teams[0];
  const ts = t ? windowSeries(t, ends) : null;
  return (
    <div className="stack" style={{ gap: 12 }}>
      {fams.length ? (
        <SeriesChart
          chartType="line"
          title="Trade-family capacity windows (13-week average, hrs/week)"
          xLabel="Window ending"
          categories={famCats}
          series={fams.map((f) => ({ name: `${f.code} ${f.name}`.trim(), values: windowSeries(f, ends).values }))}
          height={260}
        />
      ) : null}
      {t && ts ? (
        <div className="stack" style={{ gap: 4 }}>
          <div className="row">
            <label htmlFor="cap-team" className="small muted">
              Team capacity windows
            </label>
            <select id="cap-team" className="select sm" value={t.code} onChange={(e) => setTeam(e.target.value)}>
              {teams.map((x) => (
                <option key={x.code} value={x.code}>
                  {x.code}
                  {x.name ? ` – ${x.name}` : ''}
                </option>
              ))}
            </select>
            <span className="xs muted">
              Best window ends {ts.categories[ts.bestIndex] ?? '–'}: {fmtInt(t.best13)} hrs/week
            </span>
          </div>
          <SeriesChart
            chartType="stackedColumn"
            title={`Team ${t.code} capacity windows`}
            xLabel="Window ending"
            categories={ts.categories}
            series={[
              { name: '13-week average', values: ts.values },
              { name: 'Best window', values: ts.best },
            ]}
            height={240}
          />
        </div>
      ) : null}
    </div>
  );
}

function DataChecksTab({ r, onFixPriorities }: { r: ScenarioResult; onFixPriorities(): void }): ReactElement {
  return (
    <div className="table-wrap" tabIndex={0}>
      <table className="table">
        <thead>
          <tr>
            <th scope="col" className="num">#</th>
            <th scope="col">Check</th>
            <th scope="col">Value</th>
            <th scope="col">Status</th>
          </tr>
        </thead>
        <tbody>
          {r.dataChecks.map((c) => (
            <tr key={c.id}>
              <td className="num">{c.id}</td>
              <td>{c.check}</td>
              <td>{typeof c.value === 'number' ? (Math.abs(c.value) < 1 && c.value !== 0 ? fmtPct(c.value) : fmtInt(c.value)) : c.value}</td>
              <td>
                {c.id === 7 && c.level !== 'ok' ? (
                  // The workbook says "Fix on Inputs"; here the priorities are the Levers on this page.
                  <span className="row" style={{ gap: 6 }}>
                    <span className="badge high">Fix the priorities under Levers</span>
                    <button type="button" className="btn sm" onClick={onFixPriorities}>
                      Go to priorities
                    </button>
                  </span>
                ) : (
                  <span className={`badge ${c.level === 'ok' ? 'ok' : c.level === 'info' ? 'review' : 'high'}`}>{c.status}</span>
                )}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function CompareTab({ source, current }: { source: RebalanceSource; current: ScenarioDefinitionBody }): ReactElement {
  const client = useDefinitions((s) => s.client);
  const revision = useDefinitions((s) => s.revision);
  const [saved, setSaved] = useState<DefinitionRecord<ScenarioDefinitionBody>[]>([]);
  const [chosen, setChosen] = useState<string[]>(['current']);
  const [cmp, setCmp] = useState<ScenarioComparison | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    void listDefinitions('scenario')
      .then((d) => setSaved(d as DefinitionRecord<ScenarioDefinitionBody>[]))
      .catch(() => undefined);
  }, [client, revision]);
  const options = [{ id: 'current', name: 'Current levers (unsaved)', inputs: current.inputs }, ...saved.map((s) => ({ id: s.id, name: s.name, inputs: s.body.inputs }))];
  const toggle = (id: string): void => setChosen((c) => (c.includes(id) ? c.filter((x) => x !== id) : c.length >= 4 ? c : [...c, id]));
  const run = async (): Promise<void> => {
    try {
      const entries = chosen.map((id) => options.find((o) => o.id === id)!).filter(Boolean).map((o) => ({ name: o.name, inputs: o.inputs }));
      setCmp(await compareOn(source, entries));
      setError(null);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  };
  return (
    <div className="stack" style={{ gap: 16 }}>
      <fieldset className="stack" style={{ gap: 6 }}>
        <legend className="section-label">Choose 2–4 scenarios (the first is the baseline)</legend>
        {options.map((o) => (
          <label key={o.id} className="check">
            <input type="checkbox" checked={chosen.includes(o.id)} onChange={() => toggle(o.id)} disabled={!chosen.includes(o.id) && chosen.length >= 4} />
            {o.name}
            {chosen.indexOf(o.id) === 0 ? <span className="badge accent">baseline</span> : null}
          </label>
        ))}
        {saved.length === 0 ? <span className="xs muted">Save or duplicate scenarios (e.g. capacity factor 110%) to compare them with the current levers.</span> : null}
      </fieldset>
      <div>
        <button type="button" className="btn primary" disabled={chosen.length < 2} onClick={() => void run()}>
          Compare {chosen.length} scenarios
        </button>
      </div>
      {error ? <p className="callout danger">{error}</p> : null}
      {cmp ? (
        <>
          {cmp.warnings.map((w) => (
            <p key={w} className="callout warning">
              {w}
            </p>
          ))}
          <div className="table-wrap" tabIndex={0}>
            <table className="table">
              <caption className="sr-only">Scenario comparison</caption>
              <thead>
                <tr>
                  <th scope="col">Measure</th>
                  {cmp.scenarios.map((s) => (
                    <th key={s.name} scope="col" className="num">
                      {s.name}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                <tr>
                  <th scope="row">Plan status</th>
                  {cmp.scenarios.map((s) => (
                    <td key={s.name} className="num">
                      {s.planStatus}
                    </td>
                  ))}
                </tr>
                <tr>
                  <th scope="row">Capacity in use (hrs/wk)</th>
                  {cmp.scenarios.map((s) => (
                    <td key={s.name} className="num">
                      {fmtInt(s.capacityInUse)}
                    </td>
                  ))}
                </tr>
                <tr>
                  <th scope="row">Remaining incl. margin</th>
                  {cmp.scenarios.map((s) => (
                    <td key={s.name} className="num">
                      {fmtInt(s.remainingInclMargin)}
                    </td>
                  ))}
                </tr>
                <tr>
                  <th scope="row">Rebalanced finish</th>
                  {cmp.scenarios.map((s) => (
                    <td key={s.name} className="num">
                      {s.rebalancedFinish || '–'}
                    </td>
                  ))}
                </tr>
                <tr>
                  <th scope="row">Longest lag (qtr)</th>
                  {cmp.scenarios.map((s) => (
                    <td key={s.name} className="num">
                      {s.longestLag ?? '–'}
                    </td>
                  ))}
                </tr>
                <tr>
                  <th scope="row">Peak backlog</th>
                  {cmp.scenarios.map((s) => (
                    <td key={s.name} className="num">
                      {fmtInt(s.peakBacklog)}
                    </td>
                  ))}
                </tr>
                <tr>
                  <th scope="row">People gap to target</th>
                  {cmp.scenarios.map((s) => (
                    <td key={s.name} className="num">
                      {fmt1(s.gapToTargetPeople)}
                    </td>
                  ))}
                </tr>
                {cmp.projects.map((p) => (
                  <tr key={p.project}>
                    <th scope="row">{p.project} finish</th>
                    {p.labels.map((l, i) => (
                      <td key={i} className="num">
                        {l || '–'}
                        {i > 0 && p.deltaQuarters[i] ? <span className={p.deltaQuarters[i]! > 0 ? 'delta-pos' : 'delta-neg'}> ({p.deltaQuarters[i]! > 0 ? '+' : ''}{p.deltaQuarters[i]} q)</span> : null}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <h3 className="section-label">Quarter by quarter (difference to the baseline)</h3>
          <div className="table-wrap" tabIndex={0}>
            <table className="table">
              <thead>
                <tr>
                  <th scope="col">Quarter</th>
                  {cmp.scenarios.map((s) => (
                    <th key={s.name} scope="col" className="num">
                      {s.name}: scheduled
                    </th>
                  ))}
                  {cmp.scenarios.slice(1).map((s) => (
                    <th key={`d-${s.name}`} scope="col" className="num">
                      Δ backlog {s.name}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {cmp.quarters.map((q) => (
                  <tr key={q.startIso}>
                    <td>{q.label}</td>
                    {q.scheduled.map((v, i) => (
                      <td key={i} className="num">
                        {fmtInt(v)}
                      </td>
                    ))}
                    {q.deltaBacklog.slice(1).map((v, i) => (
                      <td key={`d${i}`} className={`num ${v !== null && v > 0.5 ? 'delta-pos' : v !== null && v < -0.5 ? 'delta-neg' : ''}`}>
                        {fmtDelta(v)}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="grid grid-2">
            <SeriesChart chartType="line" title="Backlog by scenario" xLabel="Quarter" categories={cmp.quarters.map((q) => q.label)} series={cmp.scenarios.map((s, i) => ({ name: s.name, values: cmp.quarters.map((q) => q.backlog[i] ?? null) }))} height={240} />
            <SeriesChart chartType="column" title="Scheduled hours by scenario" xLabel="Quarter" categories={cmp.quarters.map((q) => q.label)} series={cmp.scenarios.map((s, i) => ({ name: s.name, values: cmp.quarters.map((q) => q.scheduled[i] ?? null) }))} height={240} />
          </div>
        </>
      ) : null}
    </div>
  );
}

/** The Rebalancing page. */
export default function RebalancingPage(): ReactElement {
  const scenario = useScenario();
  const inputs = scenario.doc.inputs;
  const engineInfo = useSession((s) => s.engineInfo);
  const datasets = useSession((s) => s.datasets);
  const activeP6 = useSession((s) => s.activeSources.p6);
  const p6Unit = datasets.find((d) => d.id === activeP6);
  // The active P6 upload (Rebalancing workbook, or the assignments half of a Queries export).
  const p6 = datasets.find((d) => (d.kind === 'rebalancing-workbook' || d.kind === 'p6-assignments') && (!p6Unit || unitOf(d) === unitOf(p6Unit)));
  const useEngine = !!engineInfo?.dataEngine && engineInfo.rebalance && !!p6;
  const source: RebalanceSource = useEngine && p6 ? { kind: 'engine', datasetId: p6.id } : { kind: 'synthetic' };
  const [engineResult, setEngineResult] = useState<{ key: string; result: ScenarioResult } | null>(null);
  const [fromWorkbook, setFromWorkbook] = useState<string | null>(null);
  const [runError, setRunError] = useState<string | null>(null);
  const [tab, setTab] = useState('results');

  // CM-11: lever values outside LEVER_BOUNDS are flagged and the model is not run on them.
  const issues = useMemo(() => leverIssues(inputs), [inputs]);
  const blocked = issues.some((i) => i.level === 'error');
  // A scenario with an out-of-range lever cannot be saved (QA 2026-12-02 not-done 10; A-110). One loaded with such
  // values still opens, flagged, so it can be fixed and saved again.
  const errorCount = issues.filter((i) => i.level === 'error').length;
  const saveBlocked = errorCount ? `${plural(errorCount, 'lever value')} out of range – fix ${errorCount === 1 ? 'it' : 'them'} to save the scenario.` : null;
  // CM-02: capacity-relevant findings of the session's check run on the upload the model uses (read-only).
  const checks = useSession((s) => s.checks);
  const unitIds = useMemo(() => (source.kind === 'engine' && p6 ? datasets.filter((d) => unitOf(d) === unitOf(p6)).map((d) => d.id) : []), [source.kind, p6, datasets]);
  const warnings = useMemo(() => (source.kind === 'engine' ? capacityWarnings(checks, unitIds) : []), [source.kind, checks, unitIds]);
  const pairs = useMemo(() => (source.kind === 'engine' ? duplicateHullPairs(checks, unitIds) : []), [source.kind, checks, unitIds]);
  const h08Ran = !!checks?.results.some((x) => x.checkId === 'H-08' && x.status !== 'not-enough-data' && x.datasetIds.some((d) => unitIds.includes(d)));
  const focusById = (id: string): void => {
    const el = document.getElementById(id);
    el?.scrollIntoView?.({ block: 'center', behavior: 'smooth' });
    el?.focus();
  };
  const focusLever = (i: LeverIssue): void => focusById(leverInputId(i.lever));
  const fixPriorities = (): void => {
    const seen = new Map<number, number>();
    for (const p of inputs.projects) seen.set(p.priority, (seen.get(p.priority) ?? 0) + 1);
    const i = Math.max(0, inputs.projects.findIndex((p) => (seen.get(p.priority) ?? 0) > 1 || p.priority < 1 || p.priority > inputs.projects.length));
    focusById(priorityInputId(i));
  };

  // Synthetic data: the first time, start from its base scenario.
  useEffect(() => {
    if (source.kind !== 'synthetic') return;
    let cancel = false;
    void loadSyntheticInputs().then((base) => {
      if (cancel) return;
      const st = useScenario.getState();
      if (!st.saved && !st.dirty) st.load({ inputs: structuredClone(base) });
    });
    return () => {
      cancel = true;
    };
  }, [source.kind]);

  // Uploaded P6 data: start from the uploaded Rebalancing workbook's own Inputs sheet when it has one (m3), else the
  // workbook defaults – unless the user already edited or opened a scenario.
  const datasetKey = source.kind === 'engine' ? source.datasetId : '';
  useEffect(() => {
    if (source.kind !== 'engine') return;
    const st = useScenario.getState();
    if (st.saved || st.dirty) return;
    let cancel = false;
    void getEngine()
      .workbookScenarioInputs(source.datasetId)
      .catch(() => null)
      .then((wb) => {
        if (cancel) return;
        const now = useScenario.getState();
        if (now.saved || now.dirty) return;
        now.load({ inputs: wb ?? defaultScenarioInputs() });
        setFromWorkbook(wb ? (p6?.name ?? 'the uploaded workbook') : null);
      });
    return () => {
      cancel = true;
    };
  }, [source.kind, datasetKey]);

  // Recalculation in the worker (m4): a quick run without the LP check shortly after a lever moves (debounced),
  // then the LP-verified run once the levers settle ("plan is current and optimal").
  const inputsKey = JSON.stringify([source, inputs, pairs]);
  useEffect(() => {
    if (blocked) return;
    let cancel = false;
    const quick = setTimeout(() => {
      void runOn(source, inputs, false, pairs)
        .then((r) => {
          if (cancel) return;
          setRunError(null);
          setEngineResult((cur) => (cur?.key === inputsKey ? cur : { key: inputsKey, result: r }));
        })
        .catch((e: unknown) => !cancel && setRunError(e instanceof Error ? e.message : String(e)));
    }, 120);
    const settled = setTimeout(() => {
      void runOn(source, inputs, true, pairs)
        .then((r) => !cancel && setEngineResult({ key: inputsKey, result: r }))
        .catch(() => undefined);
    }, 450);
    return () => {
      cancel = true;
      clearTimeout(quick);
      clearTimeout(settled);
    };
  }, [inputsKey, blocked]);

  // The header can point the model at a P6 upload the checks do not cover: say so instead of implying "no warnings".
  const checksOnOtherUpload = source.kind === 'engine' && !!checks?.scope && !checks.scope.datasetIds.some((id) => unitIds.includes(id));
  const result: ScenarioResult | null = blocked ? null : (engineResult?.result ?? null);
  const duplicateNote = source.kind !== 'engine' || !h08Ran ? 'no-checks' : result?.capacity.basisUsed === 'manual' ? 'manual' : 'no-duplicates';
  const apply = (label: string, fn: (i: typeof inputs) => typeof inputs, mergeKey?: string): void => scenario.apply(label, (d) => ({ ...d, inputs: fn(d.inputs) }), mergeKey);

  return (
    <div className="stack rb-page" style={{ gap: 16 }}>
      <div className="page-header">
        <div className="grow">
          <h1>Rebalancing</h1>
          <p>Remaining P6 hours plus a margin, spread into quarters and rebalanced against the shop's measured capacity.</p>
        </div>
        <DefinitionBar
          type="scenario"
          noun="scenario"
          store={useScenario}
          newDoc={() => ({ inputs: structuredClone(useScenario.getState().doc.inputs) })}
          toBody={(d) => d}
          fromBody={(b: ScenarioDefinitionBody) => b}
          defaultName="Scenario"
          saveBlocked={saveBlocked}
        />
      </div>
      <p className="callout">
        <strong>A capacity check, not a schedule.</strong> The model never starts work before its P6 date and does not re-run P6 logic; treat finish dates as the earliest possible and use the lag as the warning sign.
      </p>
      {source.kind === 'synthetic' ? (
        <p className="callout warning small">No P6 upload: running on the committed synthetic P6 data (no company data). Upload a Rebalancing workbook or the P6 query export to use your data.</p>
      ) : null}
      {source.kind === 'engine' && fromWorkbook && !scenario.saved ? (
        <p className="callout small" data-testid="levers-from-workbook">
          The levers start from the Inputs sheet of {fromWorkbook}.{' '}
          <button
            type="button"
            className="btn sm"
            onClick={() => {
              scenario.apply('Reset levers to defaults', (d) => ({ ...d, inputs: defaultScenarioInputs() }));
              setFromWorkbook(null);
            }}
          >
            Reset levers to the defaults
          </button>
        </p>
      ) : null}
      {/* The verdict sits above the levers and results so it stays in view however narrow the page is (CM-17). */}
      <section className="rb-summary stack" aria-label="Plan status" style={{ gap: 12 }}>
        {runError ? <p className="callout danger">{runError}</p> : null}
        {blocked ? (
          <div className="callout danger" data-testid="rb-out-of-range">
            <StatusBanner result={null} issues={issues} warnings={warnings} onFocusLever={focusLever} onFixPriorities={fixPriorities} />
          </div>
        ) : result ? (
          <>
            <div className="rb-status-row">
              <StatusBanner result={result} issues={issues} warnings={warnings} onFocusLever={focusLever} onFixPriorities={fixPriorities} />
              <button
                type="button"
                className="btn sm rb-export"
                onClick={() =>
                  void exportRowsXlsx(
                    {
                      columns: ['Quarter', 'Working weeks', 'Capacity', 'Demand', 'Rebalanced', 'Backlog'],
                      rows: result.quarters.map((q, i) => [q.label, q.workingWeeks, q.capacityHours, result.demand.totalByQuarter[i] ?? null, result.plan?.totalByQuarter[i] ?? null, result.plan?.backlog[i] ?? null]),
                    },
                    makeMeta({ datasetName: source.kind === 'engine' ? p6?.name : 'Synthetic P6 data', dataDate: result.dates.dataDateIso, filters: [], title: scenario.saved?.name ?? 'Rebalancing scenario' }),
                    { scenario: result },
                  ).catch((e: unknown) => toast('error', 'Export failed', e instanceof Error ? e.message : String(e)))
                }
              >
                Export tables (Excel)
              </button>
            </div>
            <CapacityWarnings groups={warnings} result={result} onShowSensitivity={() => setTab('scenarios')} />
            {checksOnOtherUpload ? (
              <p className="callout small" data-testid="rb-checks-other-upload">
                The data checks cover a different P6 upload, so warnings about this upload ({p6?.fileName}) are not shown here. To check it, choose it on the Checks page under “What this register covers”.
              </p>
            ) : null}
          </>
        ) : null}
      </section>
      <div className="rb-layout">
        <section className="card rb-levers" aria-labelledby="levers-h">
          <div className="card-title">
            <h2 id="levers-h">Levers</h2>
            <span className="xs muted">recalculates instantly</span>
          </div>
          <Levers inputs={inputs} apply={apply} issues={issues} />
        </section>
        <section className="stack rb-results" aria-labelledby="results-h" style={{ minWidth: 0 }}>
          <h2 id="results-h" className="sr-only">
            Results
          </h2>
          {blocked ? (
            <p className="small muted">Results are hidden until every lever is back in range.</p>
          ) : !result ? (
            <Skeleton count={6} height={32} />
          ) : (
            <Tabs
              label="Rebalancing results"
              value={tab}
              onValueChange={setTab}
              tabs={[
                { value: 'results', label: 'Results', content: <ResultsTab r={result} /> },
                { value: 'scenarios', label: 'Capacity scenarios', content: <ScenariosTab r={result} duplicateNote={duplicateNote} /> },
                { value: 'bottlenecks', label: 'Bottlenecks', content: <BottlenecksTab r={result} /> },
                { value: 'capacity', label: 'Capacity history', content: <CapacityTab r={result} /> },
                { value: 'checks', label: 'Data checks', content: <DataChecksTab r={result} onFixPriorities={fixPriorities} /> },
                { value: 'compare', label: 'Compare scenarios', content: <CompareTab source={source} current={scenario.doc} /> },
              ]}
            />
          )}
          {!blocked && !result && source.kind === 'engine' && !engineResult ? <EmptyState title="Waiting for the engine">Running the model on {p6?.name}…</EmptyState> : null}
          {result ? <p className="xs muted">Capacity needed for target {fmt2(result.summary.capacityNeededForTarget)} hrs/week; plan start {result.dates.planStartIso}; target {result.dates.targetIso}.</p> : null}
        </section>
      </div>
    </div>
  );
}
