/** Rebalancing lever controls (sliders with a number input, selects, project table, lists). */
import { useId, useState, type ReactElement } from 'react';
import {
  CAPACITY_BASIS_LABELS,
  CURVE_SHAPE_LABELS,
  DEMAND_BASIS_LABELS,
  MARGIN_APPLY_TO_LABELS,
  MARGIN_METHOD_LABELS,
  type CapacityBasis,
  type CurveShape,
  type DemandBasis,
  type MarginApplyTo,
  type MarginMethod,
  type ScenarioInputs,
} from '@chartmaker/contracts';
import { LEVER_BOUNDS, type LeverIssue, type LeverKey } from '@chartmaker/rebalance';
import { Segmented, Slider } from '../components/ui';

type Apply = (label: string, fn: (i: ScenarioInputs) => ScenarioInputs, mergeKey?: string) => void;

/** DOM id of a lever's number input (the page focuses it from the "Out of range" banner). */
export function leverInputId(key: LeverKey): string {
  return `lever-${key.replace(/\./g, '-')}`;
}

/** DOM id of a hull's Priority select (the page focuses it when priorities clash). */
export function priorityInputId(index: number): string {
  return `lever-priority-${index}`;
}

/**
 * Slider + number input for one numeric lever, bounded by `LEVER_BOUNDS` (min/max/step). An out-of-range value is
 * kept as typed but flagged inline (`aria-invalid`), and the page does not run the model on it (CM-11).
 */
export function NumberLever({ lever, value, onChange, hint, issue }: { lever: LeverKey; value: number; onChange(v: number): void; hint?: string; issue?: LeverIssue | undefined }): ReactElement {
  const { label, min, max, step, scale, unit } = LEVER_BOUNDS[lever];
  const id = leverInputId(lever);
  const msgId = useId();
  const shown = Math.round(value * scale * 1000) / 1000;
  // The text being typed: an empty or partial number ("-", "") is kept here instead of being stored as 0.
  const [draft, setDraft] = useState<string | null>(null);
  const fmt = (v: number): string => `${Math.round(v * scale * 100) / 100}${unit === '%' ? '%' : unit ? ` ${unit}` : ''}`;
  const invalid = issue?.level === 'error';
  return (
    <div className="lever" data-invalid={invalid ? 'true' : undefined}>
      <div className="lever-head">
        <label htmlFor={id}>{label}</label>
        <span className="row" style={{ gap: 4, flexWrap: 'nowrap' }}>
          <input
            id={id}
            className="input sm num"
            type="number"
            style={{ width: 96 }}
            min={min * scale}
            max={max * scale}
            step={step * scale}
            inputMode="decimal"
            aria-invalid={invalid ? true : undefined}
            aria-describedby={issue ? msgId : undefined}
            value={draft ?? shown}
            onChange={(e) => {
              const text = e.target.value;
              setDraft(text);
              const v = Number(text);
              if (text.trim() !== '' && Number.isFinite(v)) onChange(v / scale);
            }}
            onBlur={() => setDraft(null)}
          />
          {unit ? <span className="xs muted">{unit}</span> : null}
        </span>
      </div>
      <Slider label={label} value={[Math.min(max, Math.max(min, value))]} min={min} max={max} step={step} onValueChange={(v) => v[0] !== undefined && onChange(v[0])} format={fmt} />
      <span className="xs muted">
        {fmt(min)} – {fmt(max)}
        {hint ? ` · ${hint}` : ''}
      </span>
      {issue ? (
        <span id={msgId} className={`lever-msg ${issue.level}`}>
          {invalid ? 'Out of range – ' : ''}
          {issue.message}
        </span>
      ) : null}
    </div>
  );
}

function listText(list: string[]): string {
  return list.join(', ');
}

function parseList(text: string): string[] {
  return text
    .split(/[,;\n]/)
    .map((s) => s.trim())
    .filter(Boolean);
}

/** All levers of a scenario; `issues` (from `leverIssues`) are shown next to their lever. */
export function Levers({ inputs, apply, issues = [] }: { inputs: ScenarioInputs; apply: Apply; issues?: readonly LeverIssue[] }): ReactElement {
  const n = inputs.projects.length;
  const issue = (k: LeverKey): LeverIssue | undefined => issues.find((x) => x.lever === k && x.level === 'error') ?? issues.find((x) => x.lever === k);
  const uses = new Map<number, number>();
  for (const p of inputs.projects) uses.set(p.priority, (uses.get(p.priority) ?? 0) + 1);
  return (
    <div className="rb-lever-groups">
      <fieldset className="stack" style={{ gap: 8 }}>
        <legend className="section-label">1. Projects and priority</legend>
        <div className="table-wrap rb-projects">
        <table className="table">
          <caption className="sr-only">Projects, priority and milestone month</caption>
          <thead>
            <tr>
              <th scope="col">Hull</th>
              <th scope="col">Priority</th>
              <th scope="col">Milestone month</th>
            </tr>
          </thead>
          <tbody>
            {inputs.projects.map((p, i) => (
              <tr key={i}>
                <td>{p.code}</td>
                <td>
                  <select
                    id={priorityInputId(i)}
                    className="select sm"
                    aria-label={`Priority for ${p.code}`}
                    aria-invalid={(uses.get(p.priority) ?? 0) > 1 ? true : undefined}
                    value={p.priority}
                    onChange={(e) => apply(`Priority of ${p.code}`, (x) => ({ ...x, projects: x.projects.map((q, k) => (k === i ? { ...q, priority: Number(e.target.value) } : q)) }))}
                  >
                    {Array.from({ length: n }, (_, k) => (
                      <option key={k} value={k + 1}>
                        {k + 1}
                      </option>
                    ))}
                  </select>
                </td>
                <td>
                  <input
                    className="input sm"
                    type="month"
                    aria-label={`Milestone month for ${p.code}`}
                    value={p.milestone ? p.milestone.slice(0, 7) : ''}
                    onChange={(e) => apply(`Milestone of ${p.code}`, (x) => ({ ...x, projects: x.projects.map((q, k) => (k === i ? { ...q, milestone: e.target.value || null } : q)) }))}
                  />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        </div>
        <span className="xs muted">Priority 1 gets capacity first; each priority once. Blank milestone = no cap.</span>
      </fieldset>

      <fieldset className="stack" style={{ gap: 10 }}>
        <legend className="section-label">2. Margin</legend>
        <Segmented
          label="Margin method"
          hideLabel={false}
          value={inputs.margin.method}
          options={(Object.keys(MARGIN_METHOD_LABELS) as MarginMethod[]).map((m) => ({ value: m, label: MARGIN_METHOD_LABELS[m] }))}
          onChange={(v) => apply('Margin method', (x) => ({ ...x, margin: { ...x.margin, method: v } }))}
        />
        <NumberLever lever="margin.custom" issue={issue('margin.custom')} value={inputs.margin.custom} onChange={(v) => apply('Custom margin', (x) => ({ ...x, margin: { ...x.margin, custom: v } }), 'margin.custom')} />
        <div className="field-row">
          <NumberLever lever="margin.historicalFloor" issue={issue('margin.historicalFloor')} value={inputs.margin.historicalFloor} onChange={(v) => apply('Historical floor', (x) => ({ ...x, margin: { ...x.margin, historicalFloor: v } }), 'margin.floor')} />
          <NumberLever lever="margin.historicalCap" issue={issue('margin.historicalCap')} value={inputs.margin.historicalCap} onChange={(v) => apply('Historical cap', (x) => ({ ...x, margin: { ...x.margin, historicalCap: v } }), 'margin.cap')} />
        </div>
        <div className="field">
          <label htmlFor="margin-apply">Apply margin to</label>
          <select id="margin-apply" className="select" value={inputs.margin.applyTo} onChange={(e) => apply('Margin applies to', (x) => ({ ...x, margin: { ...x.margin, applyTo: e.target.value as MarginApplyTo } }))}>
            {(Object.keys(MARGIN_APPLY_TO_LABELS) as MarginApplyTo[]).map((k) => (
              <option key={k} value={k}>
                {MARGIN_APPLY_TO_LABELS[k]}
              </option>
            ))}
          </select>
        </div>
      </fieldset>

      <fieldset className="stack" style={{ gap: 10 }}>
        <legend className="section-label">3. Capacity</legend>
        <div className="field">
          <label htmlFor="cap-basis">Capacity basis</label>
          <select id="cap-basis" className="select" value={inputs.capacity.basis} onChange={(e) => apply('Capacity basis', (x) => ({ ...x, capacity: { ...x.capacity, basis: e.target.value as CapacityBasis } }))}>
            {(Object.keys(CAPACITY_BASIS_LABELS) as CapacityBasis[]).map((k) => (
              <option key={k} value={k}>
                {CAPACITY_BASIS_LABELS[k]}
              </option>
            ))}
          </select>
        </div>
        {inputs.capacity.basis === 'manual' ? (
          <NumberLever lever="capacity.manualHrsPerWeek" issue={issue('capacity.manualHrsPerWeek')} value={inputs.capacity.manualHrsPerWeek ?? 0} onChange={(v) => apply('Manual capacity', (x) => ({ ...x, capacity: { ...x.capacity, manualHrsPerWeek: v } }), 'cap.manual')} hint="Used as typed – no factor, no reservation; 0 = Best 13-week." />
        ) : null}
        <NumberLever lever="capacity.factor" issue={issue('capacity.factor')} value={inputs.capacity.factor} onChange={(v) => apply('Capacity factor', (x) => ({ ...x, capacity: { ...x.capacity, factor: v } }), 'cap.factor')} hint="110% = 10% more than measured." />
        <NumberLever lever="capacity.reservedForOtherHulls" issue={issue('capacity.reservedForOtherHulls')} value={inputs.capacity.reservedForOtherHulls} onChange={(v) => apply('Reserved for other hulls', (x) => ({ ...x, capacity: { ...x.capacity, reservedForOtherHulls: v } }), 'cap.reserved')} />
        <NumberLever lever="capacity.stdHoursPerPersonWeek" issue={issue('capacity.stdHoursPerPersonWeek')} value={inputs.capacity.stdHoursPerPersonWeek} onChange={(v) => apply('Standard hours', (x) => ({ ...x, capacity: { ...x.capacity, stdHoursPerPersonWeek: v } }), 'cap.std')} />
      </fieldset>

      <fieldset className="stack" style={{ gap: 10 }}>
        <legend className="section-label">4. Demand spreading</legend>
        <Segmented
          label="Spread by"
          hideLabel={false}
          value={inputs.demand.basis}
          options={(Object.keys(DEMAND_BASIS_LABELS) as DemandBasis[]).map((k) => ({ value: k, label: DEMAND_BASIS_LABELS[k] }))}
          onChange={(v) => apply('Demand basis', (x) => ({ ...x, demand: { ...x.demand, basis: v } }))}
        />
        {inputs.demand.basis === 'curve' ? (
          <>
            <div className="field">
              <label htmlFor="curve">Curve shape</label>
              <select id="curve" className="select" value={inputs.demand.curve} onChange={(e) => apply('Curve shape', (x) => ({ ...x, demand: { ...x.demand, curve: e.target.value as CurveShape } }))}>
                {(Object.keys(CURVE_SHAPE_LABELS) as CurveShape[]).map((k) => (
                  <option key={k} value={k}>
                    {CURVE_SHAPE_LABELS[k]}
                  </option>
                ))}
              </select>
            </div>
            {inputs.demand.curve === 'bell' ? <NumberLever lever="demand.bellSigma" issue={issue('demand.bellSigma')} value={inputs.demand.bellSigma} onChange={(v) => apply('Bell sigma', (x) => ({ ...x, demand: { ...x.demand, bellSigma: v } }), 'bell')} hint="Fraction of each project's P6 window." /> : null}
          </>
        ) : null}
      </fieldset>

      <fieldset className="stack" style={{ gap: 10 }}>
        <legend className="section-label">5. Target and detail</legend>
        <div className="field">
          <label htmlFor="target">Target completion date</label>
          <input id="target" className="input" type="date" value={inputs.targetDate ?? ''} onChange={(e) => apply('Target date', (x) => ({ ...x, targetDate: e.target.value || null }))} />
          <span className="hint">Blank = the latest P6 finish of the modelled hulls.</span>
        </div>
        <div className="field">
          <label htmlFor="chart-fam">Trade family in “Trade in detail”</label>
          <select id="chart-fam" className="select" value={inputs.chartFamily} onChange={(e) => apply('Detail family', (x) => ({ ...x, chartFamily: e.target.value }))}>
            {inputs.lists.tradeFamilies.map((f) => (
              <option key={f.code} value={f.code}>
                {f.code} – {f.name}
              </option>
            ))}
          </select>
        </div>
      </fieldset>

      <fieldset className="stack" style={{ gap: 10 }}>
        <legend className="section-label">6. Lists</legend>
        <ListField label="Teams to watch" value={listText(inputs.lists.teamsToWatch)} onChange={(v) => apply('Teams to watch', (x) => ({ ...x, lists: { ...x.lists, teamsToWatch: parseList(v) } }), 'teams')} />
        <ListField label="Hulls counted in capacity history" value={listText(inputs.lists.countedHulls)} onChange={(v) => apply('Counted hulls', (x) => ({ ...x, lists: { ...x.lists, countedHulls: parseList(v) } }), 'hulls')} />
        <ListField label="Teams excluded from margin history" value={listText(inputs.lists.marginExcludedTeams)} onChange={(v) => apply('Excluded teams', (x) => ({ ...x, lists: { ...x.lists, marginExcludedTeams: parseList(v) } }), 'excl')} />
      </fieldset>
    </div>
  );
}

function ListField({ label, value, onChange }: { label: string; value: string; onChange(v: string): void }): ReactElement {
  const id = useId();
  return (
    <div className="field">
      <label htmlFor={id}>{label}</label>
      <textarea key={value} id={id} className="textarea" rows={2} style={{ minHeight: 48 }} defaultValue={value} onBlur={(e) => e.target.value !== value && onChange(e.target.value)} />
      <span className="hint">Comma-separated; applied when you leave the field.</span>
    </div>
  );
}
