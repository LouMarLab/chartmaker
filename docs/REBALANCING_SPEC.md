# Rebalancing model – specification as implemented

Package: `packages/rebalance` (pure TypeScript, no DOM, runs in the worker). Contracts:
`packages/contracts/src/rebalance` (`RebalanceAssignmentRow`, `RebalanceHistoryRow`, `RebalanceData`,
`ScenarioInputs` + JSON Schema `scenarioInputsSchema`, `ScenarioResult`, `ScenarioComparison`).

Source of truth: `docs/research/C-rebalancing.md` (research C; workbook-verified), the Python reference
`tools/research/C/rebalance_ref.py` (reproduces all 2,673 formula cells of the workbook) and the golden values
`docs/research/golden/rebalance.json`. Where SPEC.md §8.5/§9 differ, research C wins – the differences are listed in
§12. Every formula below is implemented in the file named in brackets.

```ts
import { runScenario, compareScenarios } from '@chartmaker/rebalance';
const result = runScenario(inputs, { assignments, history });            // ~60 ms on the real data
const cmp = compareScenarios([{ name: 'Base', result }, { name: 'Recent', result: other }]);
```

---

## 1. What the model is and is not (for Help)

**What it is.** A capacity check of the remaining 600s production hours of the selected hulls. It takes the
remaining P6 hours, adds a margin for growth, spreads them over 12 quarters as P6 dates them, and compares them
quarter by quarter with the hours the shop has actually proven it can deliver (measured from P6 weekly actuals).
Hours that do not fit are moved to later quarters, in priority order, so that work finishes as early as capacity
allows. It then shows the finish quarter per hull, the backlog and lag behind P6, the capacity needed for a target
date, and which trade families and teams cannot keep pace on their own measured capacity – with the likely cause
and a suggested action.

**What it is not.**
- **Not a new schedule.** It does not re-run P6 logic. If a late trade delays its successors, P6 must be
  re-scheduled to show it. Treat the finish quarters as the earliest possible and use the lag as the warning sign.
- **It never starts work before its P6 date.** Cumulative scheduled hours never exceed cumulative P6-planned hours.
- **It never changes hours already worked.** Only remaining hours are moved.
- **One crew for all 600s labour** on the main plan: hours are interchangeable between trades. The trade check
  shows where that is not true.
- **Capacity is measured, not assumed**: P6 holds no usable resource limits, so capacity comes from hours booked
  (default: the best 13-week rate of the last two years, less an allowance for other hulls).
- Not included: team codes not starting with 6, remaining work on hulls not listed, activity hours without a
  resource assignment.

How to read the results (from the workbook's Directions sheet): **P6 finish** – the quarter of the last P6 hour (the
milestone month when one is set); **Rebalanced finish** – the quarter of the last hour once capacity is respected;
**Backlog** – hours P6 planned to be done by a quarter end that the plan has not reached; **Lag behind P6** – how many
quarters later the plan reaches the cumulative hours P6 planned (shows how far the bulk of the work runs behind even
when the last activity finishes on time); **Capacity needed for target** – the constant weekly hours needed to finish
by the target date without working ahead of P6 (hours P6 itself dates after the target are reported separately and
cannot be brought forward); **Capacity scenarios** – the same plan for the Recent and Best capacity bases.

---

## 2. Input data and Excel semantics

`RebalanceAssignmentRow` (Query A / `P6_Data`): project, status, team, budgetHrs, actualHrs, remainingHrs,
remainingStart, remainingFinish, totalFloatHrs, dataDate, optional teamStoredAsText. `RebalanceHistoryRow`
(Query B / `P6_History`): project, periodStart, team, actualHrs.

- **Dates are Excel serial numbers** (1900 system, epoch 1899-12-30; 46342 = Mon 16-Nov-2026) **with their time
  fraction** (Remaining Start is typically .25 = 06:00, Remaining Finish .604 = 14:30). Some comparisons use the raw
  serial (first-week test `finish < planStart + 7`), spreading floors to calendar days (`INT`). Scenario definitions
  use ISO date strings. [`excel.ts`]
- Blank cells are `null` and count as **0** in arithmetic (a blank date is serial 0).
- Team and project codes are **strings**; `=`, MATCH and SUMIFS comparisons are **case-insensitive**
  (`"s.040" = "S.040"`). "600s" = team text starting with `"6"` (includes 4-digit roll-ups 6100…6900).
- `TEXT(x,"#,##0")`, `"0%"`, `"0.0"` and `ROUND` round half away from zero; `ROUNDUP(x,0)` away from zero;
  `NORMSDIST` = Φ (Cody's erfc, ~1e-16). `EDATE`, `EOMONTH`, `NETWORKDAYS` (Mon–Fri, no holidays) are our own code.

## 3. Scenario inputs (`ScenarioInputs`, saved definition type "scenario")

| Lever | Field | Workbook default |
|---|---|---|
| Projects, priority 1..n each once, milestone month (blank = no cap) | `projects[]` | S.040 1 2027-03-31; S.041 2 2027-09-30; S.042 3 2028-02-29 |
| Margin method Historical / Custom / Blend | `margin.method` | `blend` |
| Custom margin, historical floor / cap | `margin.custom`, `historicalFloor`, `historicalCap` | 0.15, 0, 0.40 |
| Apply margin to all remaining / not-started only | `margin.applyTo` | `allRemaining` |
| Capacity basis Best 13-week / Recent 26-week / Manual | `capacity.basis` | `best13` |
| Manual capacity (hrs/week) | `capacity.manualHrsPerWeek` | null |
| Capacity factor, reserved for other hulls, std hrs/person/week | `factor`, `reservedForOtherHulls`, `stdHoursPerPersonWeek` | 1, 4,000, 40 |
| Demand basis P6 dates / Curve; curve Flat / Front / Back / Bell; Bell σ | `demand.basis`, `curve`, `bellSigma` | `p6Dates`, `bell`, 0.2 |
| Target completion date (null = latest P6 finish – app extension) | `targetDate` | 2028-04-30 |
| Trade family in the detail chart | `chartFamily` | "67" |
| Trade families (code, name); counted hulls; margin-excluded teams; teams to watch | `lists.*` | 60–69; S.033–S.038, S.040–S.042, ST02, T.120, T.121; 607, 655; 671 672 673 651 653 654 617 646 618 698 697 645 |

Blank list entries are ignored. `DEFAULT_SCENARIO_INPUTS` / `defaultScenarioInputs()` hold the workbook values;
`validateScenarioInputs()` checks a definition against the JSON Schema (ajv).

**Lever bounds** (`LEVER_BOUNDS`, `leverIssues()` in [`levers.ts`]; QA CM-11, ASSUMPTIONS A-73). The page runs the model
only when every numeric lever is inside its range; an out-of-range value stays as typed, is flagged next to the lever
("Out of range – …") and in the status banner, and the results are hidden until it is fixed. The JSON Schema stays
wider so stored definitions still load.

| Lever | Allowed (shown units) | Step | Why |
|---|---|---|---|
| Custom margin, historical floor, historical cap | 0 – 100 % | 0.5 % / 1 % | a negative margin removes demand; > 100 % more than doubles it |
| Capacity factor | 10 – 300 % | 1 % | ≤ 0 gives no capacity at all (QA: −100 % silently gave 0); the old slider ran 50–200 % |
| Reserved for other hulls | 0 – 100,000 hrs/wk | 100 | above the largest measured 13-week rate (80,380) |
| Manual capacity (Manual basis only) | 0 – 500,000 hrs/wk | 100 | 0 = no figure (Best 13-week is used, §6) |
| Standard hours per person-week | 10 – 80 | 0.5 | 0 divides by zero (people "–") |
| Bell σ (Bell curve only) | 0.05 – 1 | 0.01 | the slider range; σ ≤ 0 is rejected by the schema |

A historical floor above the cap is a warning only (the cap wins, §4). Duplicate priorities are not a lever-range
error: the model still runs and reports the plan as blocked (§8).

## 4. Margin [`margin.ts`]

```
hist      = Σ actual / Σ budget − 1   over Completed rows, team starts "6", team ∉ excluded list, ALL projects
            (0 when Σ budget = 0)
clamped   = MIN(cap, MAX(floor, hist))            (floor > cap → cap)
margin    = Historical: clamped | Custom: custom | Blend: (clamped + custom) / 2
mf(row)   = 1 + margin × (applyAll OR status = "Not Started")
```
Golden: hist 0.16516613427259985, margin 0.15758306713629994; "not-started only" total 2,468,592.95 (14.08 %).
Exception kept from the workbook: **first-week hours** (Trades P, team D) always use `(1 + margin)`.

## 5. Dates and quarters [`quarters.ts`]

```
dataDate  = MAX(Data Date) over all assignment rows      planStart = dataDate + 1
Q1 start  = first day of the calendar quarter containing planStart;  Qk = EDATE(Q(k−1), 3), k = 2..12
next(k)   = EDATE(start(k), 3); next(12) = 31-Dec-9999 (quarter 12 is open-ended)
weeks(k)  = NETWORKDAYS(MAX(start(k), planStart), next(k) − 1) / 5
capq(k)   = capacityInUse × weeks(k)
targetIdx = clamp((Y(t) − Y(ps))×4 + ROUNDUP(M(t)/3) − ROUNDUP(M(ps)/3) + 1, 1, 12)
```
Golden weeks 6.8, 12.8, 13, 13.2, 13.2, 13 ×7; capq Q4 2026 = 519,382.90; targetIdx 7.

## 6. Capacity [`capacity.ts`]

```
histEnd    = MAX(Period Start) of the history (the anchor – NOT the data date)
week i     = histEnd − 7 × (104 − i), i = 1..104
weekly(i)  = Σ hrs where Period Start = week i exactly, team starts "6", project ∈ counted hulls
             (negatives netted in; missing periods = 0; non-Monday periods are not on the grid)
recent     = AVERAGE(weekly 79..104)
rolling(k) = AVERAGE(weekly k−12..k), k = 13..104 (every week, 92 windows);  best = MAX(0, MAX rolling)
ifRecent   = MAX(0, recent × factor − reserved);   ifBest = MAX(0, best × factor − reserved)
inUse      = Manual with figure > 0 → the figure AS TYPED (no factor, no reservation);
             Recent → ifRecent; otherwise (Best, or Manual without a figure) → ifBest
people     = inUse / stdHours
otherHullsNow = AVERAGE(weekly 97..104) − Σ hrs(start > histEnd − 56, "6*", project ∈ modelled hulls)/8   (info only)
```
Family `c` / team `t` (range criteria, so non-Monday periods count):
```
recent(c)   = Σ hrs[start > histEnd − 182, team LIKE c* (team = t for teams), counted hulls] / 26
window_k(c) = Σ hrs[histEnd − 28k − 91 < start ≤ histEnd − 28k, same filters] / 13,  k = 0..22 (every 4 weeks)
best(c)     = MAX(0, MAX window_k)
```
Golden: histEnd 7-Dec-2026, recent 36,461.58, best 80,379.84 (window 6-Oct … 29-Dec-2025), in use 76,379.84.

## 7. Planned demand [`demand.ts`, `run.ts`]

**P6 dates** (per hull j, 600s rows of that hull):
```
cap_j  = EOMONTH(milestone_j) or 31-Dec-9999
s = INT(MIN(start, cap_j));  f = INT(MIN(finish, cap_j));  dur = f + 1 − s     (calendar days, inclusive)
share(k) = MAX(0, MIN(f + 1, next(k)) − MAX(s, start(k))) / dur
grid[j][k] = Σ rem × mf × share(k)
```
Spreading is by **calendar day** (weekends included). A milestone **clips** the window at the milestone month end and
re-spreads evenly over `[start, cap]`; work starting after it lands on the month's last day. Hours dated after Q12
start fall in Q12. `first(j)` = first quarter with > 0.5 h (1 if total < 0.5; 13 if no single quarter > 0.5),
`last(j)` = last quarter with > 0.5 h (1 if total < 0.5; 0 if none). Weights `w(k) = grid(k)/total`;
`demand(k) = total × w(k)`.

**Curve** (by quarter index between `B = first`, `D = last`, `n = D − B + 1`):
```
x1 = clamp((k − B + 1)/n), x0 = clamp((k − B)/n);  w(k) = F(x1) − F(x0)
F_Flat = x;  F_Front = 1 − (1 − x)²;  F_Back = x²;
F_Bell = (Φ((x − 0.5)/σ) − Φ(−0.5/σ)) / (Φ(0.5/σ) − Φ(−0.5/σ))
```
**P6 finish** per hull = milestone month end when set, else the latest Remaining Finish of its 600s rows with rem > 0
(none when total < 0.5). Results "P6 finish" = quarter of the latest one.

## 8. Rebalanced plan [`plan.ts`, `lp.ts`, `run.ts`]

Engine = **priority-order greedy** (the workbook's cross-check block): for k = 1..12, `left = MAX(0, capq(k))`; for each
hull in priority order `x = MIN(left, backlog(k−1) + demand(k))`, `backlog(k) = backlog(k−1) + demand(k) − x`,
`left −= x`. Not scheduled = backlog after Q12.

Objective (workbook Solver model): `Σ_j Σ_k (n + 1 − priority_j) × k × x[j][k] + 1000 × Σ_j unscheduled_j`
(n = 3 gives the workbook's hard-coded 4). LP: per-quarter capacity, cumulative scheduled ≤ cumulative planned per
hull, row sum + unscheduled = total, x ≥ 0. `lpCheck` solves it with our dense two-phase simplex (Bland's rule).

**Plan status:**
- every hour scheduled → `"OK – plan is current and optimal"`; with `lpCheck` (default on) the LP optimum is
  confirmed within `1e-5 × objective + 10` (property-tested: greedy = LP whenever everything fits);
- hours left after Q12 → `"Capacity too low – N hrs cannot be scheduled within the 12 quarters (to Q3 2029). Every
  other hour is scheduled as early as capacity allows, in priority order."` – no optimality claim, because the
  stored LP then perversely leaves the **priority-1** hull unscheduled (correction 9);
- priorities not each used once → `blocked`, `plan = null`, no scenarios (the workbook would double-count hull 1);
  text `Priorities clash – use each priority 1, 2, 3 once; the plan is blocked until every hull has its own priority`
  (the levers are on the Rebalancing page, so the app text does not say "on Inputs"; data check 7 keeps the workbook's
  "Fix on Inputs" and the page shows it as "Fix the priorities under Levers" with a button to the select);
- LP disagrees (never observed) → `lpMismatch` with both objectives.

Derived results:
```
backlog(k)  = cumPlanned(k) − cumScheduled(k)           (all hulls);  peak = MAX
lag(k)      = demandTotal(k) > 0.5 ? COUNT(cumScheduled(1..12) < cumPlanned(k) − 1) + 1 − k : 0;  longest = MAX
finish(j)   = 13 if unscheduled > 0.5; 0 if row total < 0.5; else last quarter with > 0.5 h
              label "After Q3 2029" for 13, "" for 0
change(j)   = finish(j) − quarter#(P6 finish(j))      ("n/a" = null when no P6 finish, finish 0 or 13)
need(k)     = k ≤ T ? Σ demandTotal(k..T) / Σ weeks(k..T) : 0;  capacityNeeded = MAX
gapPeople   = MAX(0, capacityNeeded − capacityInUse) / stdHours    (not rounded)
p6AfterTarget = T ≥ 12 ? 0 : Σ demandTotal(T+1..12)
remainingP6 = Σ rem (600s, modelled hulls); marginApplied = Σ demand / remainingP6 − 1
scope       = { remainingAllRows: Σ rem (every row), remainingOtherTeams: Σ rem (team not "6*"),
                otherTeamPrefixes: first characters of those teams, remainingUnmodelledProjects: check 4 }
```
`summary.scope` explains the gap to the all-team "Remaining hours" shown elsewhere (QA CM-21): golden 2,478,918.89 =
2,163,851.39 (model) + 315,067.50 (7xx teams) + 0; the page shows "600-series teams only · excludes 315,068 h in 7xx
teams".
**Capacity scenarios**: the same greedy with `MAX(0, ifRecent × weeks)` and `MAX(0, ifBest × weeks)` plus the plan in
use: finish per hull, lag row, longest lag, peak backlog `MAX_k Σ_j backlog[j][k]`. Golden Recent: S.042 Q2 2028,
lag 3, peak 1,133,961.00. Every row also carries `people = capacity / std` and `rebalancedFinish` (label of the latest
finish over all hulls).

**Sensitivity row "Excluding duplicate hulls"** (app extension, QA CM-02; ASSUMPTIONS A-70): `runScenario(…,
{ duplicateHulls })` takes the pairs check H-08 reports (`duplicate` copies `original`). `duplicateHullsToExclude`
walks them in order and drops the duplicate while it and its original are both still in the counted list
(case-insensitive). When at least one hull is dropped and the capacity is not Manual, the pool is re-measured without
them, the basis in use (Recent or Best, × factor − reservation, ≥ 0) is re-applied and the same greedy runs on it.
Key `excludingDuplicates`, label `Excluding duplicate hulls (T.120, T.121)`, `excludedHulls`. The main plan keeps the
counted list as entered (workbook parity). Real data: H-08 pairs T.120 → S.040 and T.121 → ST02 are both counted, so
T.120 and T.121 are dropped: Best 13-week 59,861.74 → **55,861.74 hrs/week** in use (1,396.54 people, −26.9 %), finish
S.040 Q1 2027 / S.041 Q3 2027 / S.042 Q1 2028 (unchanged), longest lag 1, peak backlog **552,216.73** (vs 208,199.52);
identical to the Python reference run with T.120/T.121 removed from the counted list.

## 9. Trade check [`trades.ts`, `texts.ts`]

All P6 rows of the family (`LEFT(team,2) = code`, **no project filter**), **no milestone cap, always P6 dates**,
factor applied, **no reservation**.

| Col | Field | Rule |
|---|---|---|
| A | `workings.planned` | `Σ rem × mf × share(k)` (cap = 31-Dec-9999) |
| D | `remainingInclMargin` | Σ A |
| E / F | `recent26` / `best13` | family capacity (§6) |
| G | `capacityUsed` | (Recent basis → E, else F) × factor |
| B / C | `worked` / `backlog` | `MIN(G × weeks(k), backlog(k−1) + A(k))`; carried backlog |
| F-row | `workings.lag` | lag rule of §8 on A and B |
| G-row | `workings.rateNeeded` | `k ≤ last ? Σ A(k..last)/Σ weeks(k..last) : 0`, last = last quarter A > 0.5 |
| H / I | `p6Finish` / `finishAtCapacity` | label(last); label(Z) ("After …" for 13) |
| J / K | `longestLag` / `peakBacklog` | MAX lag; MAX backlog |
| L | `result` | No capacity history (G ≤ 0) / Cannot finish within 12 quarters (C12 > 0.5) / Runs N quarter(s) behind P6 / OK |
| M / N / O | rate needed / needed ÷ G / peak quarter ÷ capacity | MAX G-row; M/G; MAX_k A(k)/(G × weeks(k)) |
| P | `firstWeekHours` | Σ rem[finish < planStart + 7] × (1 + margin) |
| Q / R | completed / in-progress vs budget | only if Σ budget ≥ 5,000: Σact/Σbud − 1; Σ(act+rem)/Σbud − 1 (no team exclusion) |
| S | `crewVsProven` | E / F |
| T | `shareRecentOnOtherHulls` | MAX(0, 1 − Σ hrs[last 26 wk, family, modelled hulls]/26/E) |
| U / V | average float (weeks) / share with no float | Σ rem×float/Σ rem/stdHours; Σ rem[float ≤ 0]/Σ rem |
| W | `rankScore` | G ≤ 0 → 1e9; J = 0 and O ≤ 1 → 0; else J×10⁷ + K + 5×10⁸ (if unfinished) + ROW/1000 |
| X | `severity` | None (W ≤ 0) / High (G ≤ 0, unfinished or J ≥ 2) / Medium (J = 1) / Low |
| Y | `primaryCause` | No capacity history / No bottleneck (W ≤ 0) / Not enough capacity (N > 1) / Overdue work dated on the data date (P ≥ 0.5 × K) / Peak overload (timing) |
| Z | `finishQuarterIndex` | 13 if unfinished, else last quarter with B > 0.5 |

Columns H–Z are blank (null/"") when D < 0.5. `ROW` is the family's row in the Inputs list (blank rows counted), so
on an exact tie the **later** family ranks first. Results summary: families behind = count of L starting "Runs",
"Cannot", "No cap"; furthest behind = first family with MAX J, `"Paint – 2 quarters"` or "None"; latest trade finish
= label of MAX Z.

**Bottlenecks**: the top 8 families with W > 0, by W. Sentences (verbatim templates; numbers `#,##0`, `0%`, `0.0`):
- Evidence: `Needs {M} hrs/week to hold its P6 finish; proven capacity is {G} ({N:0%} of capacity). The peak quarter
  asks for {O:0.0} times capacity. {P} hrs are dated in the first week. Work runs up to {J} quarter(s) behind P6; peak
  backlog {K} hrs.\nAlso: ` + fragments (Completed ≥ 15 % over budget; In-progress ≥ 15 %; crew < 60 % of proven;
  ≥ 30 % of recent hours on other hulls; ≥ 30 % of hours with no float) or `no other factors identified.`; for no
  capacity history: `No hours were booked by this trade on counted hulls in the last two years, so its capacity cannot
  be measured.`
- What to do: Not enough capacity → `Add about {ROUNDUP((M−G)/std)} people ({M−G} hrs/week) until {H} to hold P6, or
  plan for this trade to finish in {I}. It is booking {E} hrs/week today.`; Overdue → `Ask the scheduler to re-status
  and re-date the {P} hrs dated in the first week (about {MAX(1,ROUND(P/G))} week(s) of this trade's capacity). The
  rest of its plan fits within capacity.` ("week" when ROUND ≤ 1); Peak overload → `Total hours fit within capacity.
  Level the peak: about {K} hrs move later by up to {J} quarter(s). Average float is {U:0} weeks.`; otherwise `Enter a
  manual capacity for this trade, or confirm its hours are booked under another Team code.`
- Chart data: name, recent (E), proven (= G), rate needed (M). Trade in detail: planned A, worked B, capacity
  G × weeks, backlog C; title `Trade in detail: {code} – {name}` (or `not found – check the code on Inputs`).

## 10. Teams to watch [`teams.ts`, `texts.ts`]

Exact team match, all projects. `C = Σ rem × mf`; `D = Σ rem[finish < planStart + 7] × (1 + margin)`;
`E = C / MAX(1, (latest finish of rows with rem > 0 − planStart)/7)` (null when C < 0.5); recent/best = team capacity.
Reading, first rule that holds: no remaining hours (C < 0.5) → no capacity history (best ≤ 0) → Overdue (D ≥ 50 % of C)
→ Not enough capacity (E > best; `about ROUNDUP((E−best)/std) more people`) → Overdue (D ≥ 25 %) → Crew must grow
(E > recent) → `Keeping pace at its current rate.` Measured: `Recent {r} hrs/week; proven {b} hrs/week. ` + `No
completed work yet.` | `Completed work came in on budget ({CB} budget hrs).` (|ratio| < 0.5 %) | `Completed work ran
{|ratio|:0%} over|under budget ({CB} budget hrs).`

## 11. Data checks [`checks.ts`]

Exactly 12, in workbook order, status `OK` (green), `Info – …` (amber) or an action sentence (red):

| # | Check | Value | Status if not OK |
|---|---|---|---|
| 1 | P6_Data rows loaded | count of numeric Remaining cells | Refresh the P6 queries |
| 2 | P6_History rows loaded | count of numeric Actual Hrs | Refresh the P6 queries |
| 3 | Team codes stored as text | first row "Text"/"Number" | Set the Team column to text in the query |
| 4 | Remaining 600s hours on projects not listed on Inputs | Σ rem | Add the project on Inputs (≥ 1) |
| 5 | Remaining 600s hours in trade families not listed on Inputs | Σ rem | Add the family on Inputs (≥ 1) |
| 6 | Hours in the quarterly grid minus P6 remaining with margin | Σ demand − Σ rem × mf | Check P6 dates (\|x\| ≥ 1) |
| 7 | Priorities 1, 2, 3 each used once | OK / "Use each of 1, 2, 3 once" | Fix on Inputs |
| 8 | Hours not scheduled within 12 quarters | Σ unscheduled | Capacity too low – review Inputs (≥ 1) |
| 9 | Share of 600s hours dated in the first week (overdue work) | no margin | Info – ask the scheduler to re-date overdue work in P6 (> 0.1) |
| 10 | History weeks dated after the P6 data date | weeks of the 104-week grid | Info – confirm the period calendar with the P6 administrator |
| 11 | 600s history rows with negative hours (P6 corrections) | count, all projects | Info – corrections are netted into the weekly totals |
| 12 | 600s history hours (last 26 weeks) on hulls not counted | hours | Info – copies/snapshots are expected here; add any real hull on Inputs (≥ 1) |

Summary: `OK` / `OK – n item(s) for information below` / `n check(s) need attention – see Data checks below`. Header:
`P6 data date 15-Nov-2026   |   plan starts 16-Nov-2026   |   capacity basis: … |   demand basis: …` (three spaces
around each `|`). With n hulls, checks 7's label and value list 1..n.

## 12. Corrections to SPEC.md §8.5 / §9 (data wins)

1. Best 13-week (600s pool) is checked **every week** (92 windows); only family/team windows end every 4 weeks.
2. The history anchor is the **latest Period Start**, not the data date (4 later periods are included).
3. Negative weeks are netted, missing periods are 0-hour weeks; counted hulls = the list (T.120/T.121 duplicate
   other hulls' history – see research B; the model reproduces the workbook list as is).
4. Spreading is by **calendar day** (whole days, finish inclusive), not working day.
5. Milestones **clip** the window and re-spread; with a milestone, "P6 finish" is the milestone month.
6. Curves are **quarter-based** (first/last quarter with > 0.5 h); Front `1 − (1 − x)²`, Back `x²`.
7. "Not-started only" margin leaves In-progress rows unchanged, but first-week hours always use the full margin.
8. Manual capacity is used **as typed** (no factor, no reservation); blank falls back to Best.
9. Greedy = LP optimum **only when every hour fits**; otherwise the status says hours are unscheduled.
10. Capacity needed for target excludes demand after the target quarter; the people gap is not rounded.
11. Lag uses the all-hull totals with a 1-hour tolerance and counts only quarters with > 0.5 h of demand.
12. The trade check pools all P6 rows, ignores milestones and the Curve setting, applies no reservation;
    "Not enough capacity" = rate needed ÷ capacity **used** > 1 (with the Recent basis "proven" is the recent rate).
13. Severity/rank exactly as §9 above; at most 8 bottlenecks shown.
14. "Overdue" compares first-week hours with **half of the peak backlog**.
15. Teams-to-watch rate = remaining ÷ calendar weeks to the team's last Remaining Finish (≥ 1 week); 8-step order.
16. Data-check statuses are OK / Info / action text (no literal "Fix" class); exactly 12; first-week share has no
    margin; "weeks after data date" counts the 104-week grid only.

## 13. Edge-case behaviour

| Case | Behaviour | Test |
|---|---|---|
| Blank milestone | no clip; P6 finish = latest Remaining Finish (rem > 0); change still computed | `run.test.ts` |
| Duplicate / missing priorities | plan **blocked** (`plan = null`), status "Priorities clash – …", check 7 "Fix on Inputs" (app decision; the workbook would double-count hull 1) | `run.test.ts` |
| Lever out of range (e.g. margin −50 %, factor −100 %) | `leverIssues` error; the page does not run the model and says "Out of range" | `sensitivity.test.ts`, `rebalancing.test.tsx` |
| Duplicate hull pairs | "Excluding duplicate hulls" row only when both hulls of a pair are counted and the basis is not Manual | `sensitivity.test.ts`, `rebalanceSensitivity.test.ts` |
| n ≠ 3 hulls | weight n + 1 − priority; check text lists 1..n (extension) | `run.test.ts` |
| Hours beyond Q12 | dated hours fall into Q12; unscheduled backlog → finish "After Q3 2029", check 8 red, change n/a, trade "Cannot finish…" +5×10⁸ High | `demand.test.ts`, synthetic `tight` |
| Hours before Q1 start / blank dates with rem > 0 | dropped as in the workbook and **flagged** by check 6 ("Check P6 dates") | `run.test.ts` |
| Finish before start | treated as zero duration on the start day (never divides by ≤ 0) | `demand.test.ts` |
| Zero-duration rows | all hours on that day | `demand.test.ts` |
| Mixed date encodings | the data-engine passes serials; the golden loader handles Date and number cells | `golden.test.ts` |
| Data date differs by project | MAX is used | `run.test.ts` |
| Non-Monday history periods | dropped from the 600s weekly grid, counted in family/team windows | `capacity.test.ts` |
| Quarter with 0 working weeks | capacity 0; peak-ratio skips that quarter; rate-needed uses one working day (0.2 week) when the week sum is 0 | `run.test.ts` |
| Target before plan start / after Q12 | clamped to 1 / 12; P6 hours after target = 0 at 12 | `quarters.test.ts`, synthetic `manual`/`tight` |
| Capacity ≤ 0 after reservation | MAX(0, …); every hour unscheduled | `run.test.ts` |
| Family with no history | G = 0 → "No capacity history", W = 10⁹, High, fallback sentences | `run.test.ts` |
| Family with D ≥ 0.5 but no quarter > 0.5 h | P6 finish "" (the workbook shows #VALUE!) | `run.test.ts` |
| Project with no quarter > 0.5 h in Curve mode | the P6-dates weights are kept (empty curve window) | `demand.test.ts` |
| Exact score ties / > 8 families | later row first / 8 shown | `run.test.ts` |
| Blank list rows | skipped (families keep their list row for the ROW tie-break) | synthetic fixture |
| Case-insensitive codes | projects, hulls, teams, statuses | `run.test.ts`, `capacity.test.ts` |
| Team stored as a number | check 3 "Number" → "Set the Team column to text in the query" | `run.test.ts` |
| Margin floor > cap | the cap wins | `margin.test.ts` |
| Bell σ ≤ 0 | rejected by the schema; the engine clamps to 1e-6 | `demand.test.ts` |

## 14. Verification

- `test/golden.test.ts` – reads the real workbook (ExcelJS, test-only) from `$CHARTMAKER_SAMPLE_DATA` (default: the
  nearest `sample-data/` above the test) and asserts **every value in `golden/rebalance.json`** (≈ 3,000 values:
  ±0.01 h, ratios ±1e-6, text exact), the 4 curve variants and "not-started only", the LP agreement, and run time
  < 200 ms. Skips with a message when the workbook is absent.
- `test/synthetic.test.ts` – always runs: `fixtures/rebalance/synthetic-data.json` (generated, no company data) with
  three scenario variants (`base`, `tight` with unscheduled hours, `manual`), expected values computed by the Python
  reference. Regenerate with `python3 -I fixtures/rebalance/gen/generate.py` (imports
  `tools/research/C/rebalance_ref.py`; deterministic seed).
- Unit tests per module (`src/*.test.ts`) for every formula and edge case above; property tests (fast-check):
  greedy = LP optimum when everything fits, scheduled ≤ planned cumulatively, ≤ capacity per quarter, hours conserved.

## 15. Comparison (`compareScenarios`)

2–4 named results; the first is the baseline. Per scenario: plan status, capacity in use, remaining incl. margin,
finish per project, rebalanced finish, longest lag, peak backlog, capacity needed, people gap, unscheduled hours.
Per project: finish labels, indices and quarters later than the baseline (calendar-quarter aligned). Per quarter
(aligned by quarter start date): demand, capacity, scheduled, backlog and deltas against the baseline. A warning is
added when the scenarios use different data dates. `runAndCompare(scenarios, data)` runs and compares in one call.
