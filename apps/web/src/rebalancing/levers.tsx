/** Rebalancing lever controls (sliders with a number input, selects, project table, lists). */
import { useId, type ReactElement } from 'react';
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
import { Segmented, Slider } from '../components/ui';

type Apply = (label: string, fn: (i: ScenarioInputs) => ScenarioInputs, mergeKey?: string) => void;

/** Slider + number input. `scale` converts the stored value to the displayed one (100 for percentages). */
export function NumberLever({ label, value, min, max, step, scale = 1, unit, onChange, hint }: { label: string; value: number; min: number; max: number; step: number; scale?: number; unit?: string; onChange(v: number): void; hint?: string }): ReactElement {
  const id = useId();
  const shown = Math.round(value * scale * 1000) / 1000;
  return (
    <div className="lever">
      <div className="lever-head">
        <label htmlFor={id}>{label}</label>
        <span className="row" style={{ gap: 4 }}>
          <input
            id={id}
            className="input sm num"
            type="number"
            style={{ width: 96 }}
            min={min * scale}
            max={max * scale}
            step={step * scale}
            value={shown}
            onChange={(e) => {
              const v = Number(e.target.value);
              if (Number.isFinite(v)) onChange(v / scale);
            }}
          />
          {unit ? <span className="xs muted">{unit}</span> : null}
        </span>
      </div>
      <Slider label={label} value={[value]} min={min} max={max} step={step} onValueChange={(v) => v[0] !== undefined && onChange(v[0])} format={(v) => `${Math.round(v * scale * 100) / 100}${unit ? ` ${unit}` : ''}`} />
      {hint ? <span className="xs muted">{hint}</span> : null}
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

/** All levers of a scenario. */
export function Levers({ inputs, apply }: { inputs: ScenarioInputs; apply: Apply }): ReactElement {
  const n = inputs.projects.length;
  return (
    <div className="stack" style={{ gap: 20 }}>
      <fieldset className="stack" style={{ gap: 8 }}>
        <legend className="section-label">1. Projects and priority</legend>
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
                    className="select sm"
                    aria-label={`Priority of ${p.code}`}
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
                    aria-label={`Milestone month of ${p.code}`}
                    value={p.milestone ? p.milestone.slice(0, 7) : ''}
                    onChange={(e) => apply(`Milestone of ${p.code}`, (x) => ({ ...x, projects: x.projects.map((q, k) => (k === i ? { ...q, milestone: e.target.value || null } : q)) }))}
                  />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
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
        <NumberLever label="Custom margin" value={inputs.margin.custom} min={0} max={0.6} step={0.005} scale={100} unit="%" onChange={(v) => apply('Custom margin', (x) => ({ ...x, margin: { ...x.margin, custom: v } }), 'margin.custom')} />
        <div className="field-row">
          <NumberLever label="Historical floor" value={inputs.margin.historicalFloor} min={0} max={0.5} step={0.01} scale={100} unit="%" onChange={(v) => apply('Historical floor', (x) => ({ ...x, margin: { ...x.margin, historicalFloor: v } }), 'margin.floor')} />
          <NumberLever label="Historical cap" value={inputs.margin.historicalCap} min={0} max={1} step={0.01} scale={100} unit="%" onChange={(v) => apply('Historical cap', (x) => ({ ...x, margin: { ...x.margin, historicalCap: v } }), 'margin.cap')} />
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
          <NumberLever label="Manual capacity" value={inputs.capacity.manualHrsPerWeek ?? 0} min={0} max={150000} step={100} unit="hrs/wk" onChange={(v) => apply('Manual capacity', (x) => ({ ...x, capacity: { ...x.capacity, manualHrsPerWeek: v } }), 'cap.manual')} hint="Used as typed – no factor, no reservation." />
        ) : null}
        <NumberLever label="Capacity factor" value={inputs.capacity.factor} min={0.5} max={2} step={0.01} scale={100} unit="%" onChange={(v) => apply('Capacity factor', (x) => ({ ...x, capacity: { ...x.capacity, factor: v } }), 'cap.factor')} hint="110% = 10% more than measured." />
        <NumberLever label="Reserved for other hulls" value={inputs.capacity.reservedForOtherHulls} min={0} max={20000} step={100} unit="hrs/wk" onChange={(v) => apply('Reserved for other hulls', (x) => ({ ...x, capacity: { ...x.capacity, reservedForOtherHulls: v } }), 'cap.reserved')} />
        <NumberLever label="Standard hours per person" value={inputs.capacity.stdHoursPerPersonWeek} min={20} max={60} step={1} unit="hrs/wk" onChange={(v) => apply('Standard hours', (x) => ({ ...x, capacity: { ...x.capacity, stdHoursPerPersonWeek: v } }), 'cap.std')} />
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
            {inputs.demand.curve === 'bell' ? <NumberLever label="Bell sigma" value={inputs.demand.bellSigma} min={0.05} max={1} step={0.01} onChange={(v) => apply('Bell sigma', (x) => ({ ...x, demand: { ...x.demand, bellSigma: v } }), 'bell')} hint="Fraction of each project's P6 window." /> : null}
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
