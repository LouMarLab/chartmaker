# Research C – Manhour Rebalancing workbook (exact model)

Source: `sample-data/Manhour_Rebalancing_S040-S042_QUARTERLY_milestones.xlsx` (read-only).
Reference implementation: `tools/research/C/rebalance_ref.py` (reads only `P6_Data`, `P6_History` and the
`Inputs` values; recomputes everything; compares with the workbook's cached values).
Golden values: `docs/research/golden/rebalance.json` (written by `rebalance_ref.py --write-golden`).
Helpers: `tools/research/C/dump_sheet.py` (formula + cached value dump of any sheet),
`tools/research/C/charts_inventory.py` (chart XML inventory), `tools/research/C/experiments.py`
(spreading test, greedy vs LP, curve modes).

```
python3 -I tools/research/C/rebalance_ref.py --lp            # from the repo root
...
Summary by sheet (pass / fail):
  Inputs             11 / 0
  Capacity          869 / 0
  600 Rebalance     481 / 0
  Results            70 / 0
  Trades           1082 / 0
  Bottlenecks       160 / 0
TOTAL: 2673 passed, 0 failed of 2673 comparisons
LP (scipy HiGHS) optimum = 8286019.8876; greedy objective = 8286019.8876; difference = 0.000000
```

**Result: every formula output of the six model sheets (2,673 cells, including every generated sentence) is
reproduced from the raw rows to ≤ 0.01 h (ratios to 1e-9; text exactly).** The worst absolute differences are
~1e-8 h (floating-point summation order).

---

## 0. Workbook structure

| Sheet | Role | Hidden? |
|---|---|---|
| Inputs | the only edited sheet (B1:N57) | visible |
| Results | status, summary, by project, capacity scenarios, trade check, data checks, 2 charts | visible |
| Bottlenecks | top-8 bottleneck table, 2 charts, teams to watch, causes table, chart data | visible |
| 600 Rebalance | tracking table + Solver model + greedy cross-check + scenarios + workings | visible |
| Trades | trade-family check (table rows 6–15, workings A–G rows 29–117) | visible |
| Capacity | weekly history, rolling averages, family and team windows, 1 chart | visible |
| P6_Data | Query A table (`ExternalData_1`, A1:AB18561, 18,560 rows) | visible |
| P6_History | Query B table (A1:H27496, 27,495 rows) | visible |
| P6_Queries | SQL text + field documentation | visible |
| Directions | how-to text (transcribed in §12) | visible |

No hidden sheets, rows or columns. No helper sheets. All logic is in the sheets above plus workbook-level
defined names:

| Name | Refers to | Name | Refers to |
|---|---|---|---|
| ProjList | Inputs!$B$6:$B$8 | PrioList | Inputs!$C$6:$C$8 |
| PrioCheck | Inputs!$D$9 | MarginMode600 | Inputs!$C$12 |
| Custom600 | Inputs!$C$13 | MarginFloor | Inputs!$C$14 |
| MarginCap | Inputs!$C$15 | ApplyTo | Inputs!$C$16 |
| ApplyAll | Inputs!$D$16 | Hist600 | Inputs!$D$17 |
| Margin600 | Inputs!$D$18 | CapBasis | Inputs!$C$21 |
| Manual600 | Inputs!$C$22 | CapFactor | Inputs!$C$23 |
| Reserve600 | Inputs!$C$24 | StdHrsWk | Inputs!$C$25 |
| Cap600 | Inputs!$D$26 | DemandBasis | Inputs!$C$29 |
| CurveType | Inputs!$C$30 | CurveNo | Inputs!$D$30 |
| BellSigma | Inputs!$C$31 | BellLo / BellHi | Inputs!$D$32 / $D$33 |
| TargetDate | Inputs!$C$36 | ChartFam | Inputs!$C$37 |
| DataDate | Inputs!$D$38 | PlanStart | Inputs!$D$39 |
| TargetIdx | Inputs!$D$40 | FamCodes / FamNames / FamTxt | Inputs!$B$44:$B$53 / $C$44:$C$53 / $D$44:$D$53 |
| IncludeList | Inputs!$H$44:$H$57 | ExclTeams / ExclTxt | Inputs!$J$44:$J$49 / $K$44:$K$49 |
| WatchTxt | Inputs!$N$44:$N$55 | HistEnd | Capacity!$C$9 |
| d_Proj, d_Status, d_Team, d_Budget, d_Actual, d_Rem, d_Start, d_Fin, d_Float, d_DataDate | P6_Data columns A, F, I, N, O, P, U (Remaining Start), V (Remaining Finish), Z, AB, each `$X$2:INDEX($X:$X,MAX(2,COUNTA(P6_Data!$A:$A)))` | | |
| h_Proj, h_Start, h_Team, h_Hrs | P6_History columns A, D (Period Start), F, G (same dynamic form, counting column A) | | |

Sheet-scoped names on `600 Rebalance` hold the stored **Solver model**: objective `$C$24` (min, `solver_typ=2`),
changing cells `$E$17:$Q$19`, constraints `$E$20:$P$20 <= $E$13:$P$13`, `$E$30:$P$32 <= $E$27:$P$29`,
`$R$17:$R$19 = $S$17:$S$19`; Simplex LP (`solver_eng=2`), non-negative (`solver_neg=1`), precision 1e-6.

Data validations on Inputs: C6:C8 list `1,2,3`; C12 `Historical,Custom,Blend`; C16
`All remaining work,Not-started work only`; C21 `Best 13-week average,Recent 26-week average,Manual`;
C29 `P6 dates,Curve`; C30 `Flat,Front-loaded,Back-loaded,Bell`.

### Excel semantics the app must copy
* Dates are Excel serials (epoch 1899-12-30). A **blank date cell is 0** in arithmetic. `INT()` floors (drops
  the time of day). Some rows hold raw serial numbers instead of date-typed cells (32 P6_Data rows, 672
  P6_History rows) – parse both.
* `LEFT(d_Team&"",1)="6"` = team code text starts with "6" (includes the 4-digit roll-ups 6100…6900, 35 rows in
  P6_Data). `SUMIFS(...,h_Team,"6*")` and `$A26&"*"` are text wildcards (team codes are text in both tables).
* `=` string comparison, `MATCH`, `COUNTIF(S)` and `SUMIFS` are **case-insensitive**.
* `SUMIFS(..., h_Proj, IncludeList)` wrapped in `SUMPRODUCT` = sum over each listed hull; blank list cells match
  nothing.
* `TEXT(x,"#,##0")`, `"0%"`, `"0.0"`, `ROUND` round half away from zero; `ROUNDUP(x,0)` rounds away from zero.
* `NORMSDIST` = standard normal CDF Φ.

---

## 1. Inputs (the scenario definition)

| # | Lever | Cell / name | Value in file | Notes |
|---|---|---|---|---|
| 1 | Projects (P6 short names) | B6:B8 ProjList | S.040, S.041, S.042 | exactly 3 rows; "Codes must match P6 exactly." |
| 1 | Priority | C6:C8 PrioList | 1, 2, 3 | D9 `=IF(AND(COUNTIF(PrioList,1)=1,COUNTIF(PrioList,2)=1,COUNTIF(PrioList,3)=1),"OK","Use each of 1, 2, 3 once")` |
| 1 | Milestone finish month | D6:D8 | 2027-03-31, 2027-09-30, 2028-02-29 | only month/year used (`EOMONTH(...,0)`); blank = no cap |
| 2 | Margin method | C12 MarginMode600 | Blend | Historical / Custom / Blend |
| 2 | Custom margin | C13 | 0.15 | |
| 2 | Historical floor / cap | C14 / C15 | 0 / 0.40 | |
| 2 | Apply margin to | C16 ApplyTo → D16 ApplyAll | All remaining work → 1 | `=IF(ApplyTo="All remaining work",1,0)` |
| 2 | Historical overrun | D17 Hist600 | **0.16516613427259985** | see §2.1 |
| 2 | Margin in use | D18 Margin600 | **0.15758306713629994** | see §2.1 |
| 3 | Capacity basis | C21 | Best 13-week average | |
| 3 | Manual capacity | C22 Manual600 | (blank) | |
| 3 | Capacity factor | C23 | 1 | |
| 3 | Reserved for other hulls | C24 | 4000 | 600s pool only |
| 3 | Std hours / person / week | C25 | 40 | |
| 3 | Capacity in use | D26 `=Capacity!J6` | **76,379.83769230769** | |
| 4 | Demand basis | C29 | P6 dates | P6 dates / Curve |
| 4 | Curve | C30 → D30 CurveNo | Bell → 4 | `=MATCH(CurveType,{"Flat","Front-loaded","Back-loaded","Bell"},0)` |
| 4 | Bell sigma | C31 | 0.2 | D32 `=NORMSDIST(-0.5/BellSigma)` = 0.006209665325776133; D33 `=NORMSDIST(0.5/BellSigma)` = 0.9937903346742238 |
| 5 | Target completion date | C36 | 2028-04-30 | typed value (not computed) |
| 5 | Trade family in detail chart | C37 | '67' | text |
| – | P6 data date | D38 `=MAX(d_DataDate)` | 2026-11-15 (46341) | |
| – | Plan starts | D39 `=DataDate+1` | 2026-11-16 (46342) | |
| – | Target quarter # | D40 `=MAX(1,MIN(12,(YEAR(TargetDate)-YEAR(PlanStart))*4+ROUNDUP(MONTH(TargetDate)/3,0)-ROUNDUP(MONTH(PlanStart)/3,0)+1))` | 7 (Q2 2028) | |
| 6 | Trade families | B44:C53 (D = `B&""`) | 60 Production general, 61 Outfitting, 62 Engine room, 63 Prefab, 64 Section assembly, 65 Hull erection, 66 Shop outfitting, 67 Paint, 68 Test & commissioning, 69 Field support | 10 rows |
| 6 | Hulls counted in capacity history | H44:H57 IncludeList | S.033, S.034, S.035, S.036, S.037, S.038, S.040, S.041, S.042, ST02, T.120, T.121 (H56:H57 blank) | 14 slots; **no S.039, no ST01** |
| 6 | Teams excluded from margin history | J44:J49 (K = `IF(J="","~",J&"")`) | 607, 655 | 6 slots |
| 6 | Teams to watch | M44:M55 (N = `M&""`) | 671, 672, 673, 651, 653, 654, 617, 646, 618, 698, 697, 645 | 12 slots |

Notes on Inputs text (verbatim, useful for help): E7 "P6 milestone finish for each project (from the P6
Milestones). Only the month and year matter. Hours P6 dates after the milestone month are pulled back into it, so
each project must finish by its milestone. Blank = no cap (uses the latest assignment finish in the P6 pull)." E24
"Assumption: other hulls booked about 4,100 hrs/week of 600s time in the last 8 weeks (Capacity sheet, "Other
hulls now"). Set to 0 when they finish." (the live Capacity!K6 now reads 3,469.57). E13 "Assumption: rounded
from the 16.5% historical overrun on completed 600s work."

---

## 2. Calculation – exact rules

Notation: `six` = P6_Data rows whose Team text starts with "6"; `inModel` = Project ∈ ProjList
(case-insensitive); `rem`, `budget`, `actual`, `start` (= Remaining Start), `fin` (= Remaining Finish), `float`
(= Total Float Hrs); blank → 0.

### 2.1 Historical overrun and margin
```
Hist600 = Σ actual / Σ budget − 1    over rows with Status = "Completed" AND team starts "6"
                                       AND team ∉ ExclTxt {607, 655}          (no project filter)
          (0 if Σ budget = 0)
clamped = MIN(MarginCap, MAX(MarginFloor, Hist600))
Margin600 = Historical → clamped ; Custom → Custom600 ; Blend → (clamped + Custom600)/2
```
Golden: Hist600 **0.16516613427259985 (16.517 %)**, Margin600 **0.15758306713629994 (15.758 %)** – confirmed.

**Margin factor per assignment** (everywhere the margin is applied):
`mf = 1 + Margin600 × (ApplyAll + (1 − ApplyAll) × (Status = "Not Started"))`.
"All remaining work" → every row × (1+m). "Not-started work only" → only Not Started rows get the margin;
In Progress (and Completed) rows keep P6 remaining hours. Exception: the "hours dated in the first week" columns
(Trades P, Teams-to-watch D) always multiply by `(1 + Margin600)` regardless of ApplyTo (workbook inconsistency;
reproduce it).

### 2.2 Dates and quarters (`600 Rebalance` rows 3–7)
```
DataDate  = MAX(Data Date column)                     46341 = Sun 15-Nov-2026
PlanStart = DataDate + 1                              46342 = Mon 16-Nov-2026
Q1 start  = DATE(YEAR(PlanStart), INT((MONTH(PlanStart)-1)/3)*3+1, 1)   = 1-Oct-2026 (calendar quarter)
Qk start  = EDATE(Q(k−1) start, 3)                    k = 2..12
label     = "Q" & ROUNDUP(MONTH(start)/3,0) & " " & YEAR(start)
next(k)   = EDATE(start,3); for k = 12: DATE(9999,12,31) = 2958465   ← quarter 12 is open-ended
weeks(k)  = NETWORKDAYS(MAX(start, PlanStart), EDATE(start,3) − 1) / 5   (Mon–Fri, no holiday list)
```
Golden working weeks: **6.8, 12.8, 13.0, 13.2, 13.2, 13.0, 13.0, 13.0, 13.0, 13.0, 13.0, 13.0** (Q4 2026 … Q3 2029).
Quarterly capacity `capq(k) = Cap600 × weeks(k)`: 519,382.8963 (Q4 2026), 977,661.9225, 992,937.89,
1,008,213.8575, 1,008,213.8575, then 992,937.89 ×7. Confirmed (spec: Q4 2026 = 519,382.90).

### 2.3 Capacity (Capacity sheet)
History anchor: `HistEnd = MAX(Period Start)` = **Mon 7-Dec-2026** (46363) – the latest history period, which
is **3 weeks after the data date** (periods 16-Nov, 23-Nov, 30-Nov, 7-Dec-2026 exist; see corrections).

**600s weekly series** (row 13), 104 columns, week i = 1..104 starting `HistEnd − 7×(104 − i)`
(16-Dec-2024 … 7-Dec-2026):
`weekly(d) = Σ Actual Hrs where Period Start = d (exact match), team text starts "6", Project ∈ IncludeList`.
Negative rows are netted in. Missing periods are simply 0 (four zero weeks: 23-Dec-2024, 24-Mar-2025,
19-Jan-2026, 6-Jul-2026). Negative weeks: 12-May-2025 −28,675.74; 10-Aug-2026 −3,554.50; 2-Nov-2026 −300.
* **Recent 26-week** `C6 = AVERAGE(weeks 79..104)` = **36,461.577307653846** (weeks 15-Jun-2026 … 7-Dec-2026,
  includes the 4 post-data-date weeks).
* **Rolling 13-week** row 16: `R16..DE16 = AVERAGE(13 weeks ending at week k)`, k = 13..104 (92 windows, **every
  week**). **Best 13-week** `D6 = MAX(0, MAX(R16:DE16))` = **80,379.83769230769**, window = weeks starting
  6-Oct-2025 … 29-Dec-2025 (week # 43–55).
* `G6 = MAX(0, C6×CapFactor − Reserve600)` = 32,461.577307653846; `H6 = MAX(0, D6×CapFactor − Reserve600)` =
  **76,379.83769230769**; `I6 = N(Manual600)`.
* `J6` capacity in use `=IF(AND(CapBasis="Manual",I6>0),I6,IF(CapBasis="Recent 26-week average",G6,H6))` –
  **Manual uses the typed figure as is (no factor, no reservation)**; Manual with no positive figure falls back to
  Best (A8 text then appends " (no manual figure entered – Best 13-week is used)").
* `L6 = J6/StdHrsWk` = 1,909.495942307692 people.
* `K6` "Other hulls now (last 8 weeks)" `=AVERAGE(weeks 97..104) − Σ(h_Hrs: start > HistEnd−56, team "6*",
  Project ∈ ProjList)/8` = 3,469.5687499999985 (informational only; Reserve600 is typed).
* Row 19 = J6 repeated (chart series "Capacity in use").
* A8 `="Basis selected on Inputs: "&CapBasis&...` → "Basis selected on Inputs: Best 13-week average".

**Trade-family capacity** (rows 26–35, family code `c` text):
```
recent(c) = Σ h_Hrs[start > HistEnd−182, team LIKE c&"*", Project ∈ IncludeList] / 26
window_k  = Σ h_Hrs[HistEnd−28k − 91 < start ≤ HistEnd−28k, same filters] / 13,   k = 0..22  (columns F..AB)
best(c)   = MAX(0, MAX(window_0..window_22))
```
i.e. 13-week windows **ending every 4 weeks** (7-Dec-2026, 9-Nov-2026, …, 31-Mar-2025; earliest window covers
6-Jan-2025). Range criteria (not exact dates). **Teams to watch** (rows 40–51) use the same formulas with exact
team match (`h_Team = "671"`) and a family name `INDEX(FamNames, MATCH(LEFT(team,2), FamTxt, 0))`.

Golden family capacity (recent / best): 60 64.96 / 7,289.81; 61 7,964.23 / 10,147.58; 62 991.17 / 1,268.25;
63 8,598.14 / 20,079.22; 64 4,967.39 / 12,705.31; 65 5,355.67 / 7,112.73; 66 3,134.57 / 11,145.08;
67 2,717.48 / 6,884.10; 68 474.57 / 2,880.48; 69 2,193.39 / 8,627.93 (all windows in the JSON).

### 2.4 Planned demand – "P6 dates" basis (`600 Rebalance` rows 48–50, then 9–11)
For project j with milestone cap `cap_j = EOMONTH(milestone_j,0)` (or 2958465 when blank; Q48:Q50) and each
`six` row of that project:
```
s   = INT(MIN(start, cap_j))          f = INT(MIN(fin, cap_j))          dur = f + 1 − s   (calendar days, inclusive)
share(k) = MAX(0, MIN(f+1, next(k)) − MAX(s, start(k))) / dur
grid[j][k] = Σ rem × mf × share(k)
```
(The formula writes MIN/MAX as `(a+b−ABS(a−b))/2` and `(a+b+ABS(a−b))/2`.) **Spreading is by calendar day**,
including weekends, on whole days (time of day dropped; the finish day counts in full). Verified: calendar-day
spreading reproduces every grid cell exactly; working-day spreading does not (S.040 Q4 2026 would be
227,693.48 instead of 226,415.88).
**Milestone handling is clipping, not "moving to the milestone month"**: an assignment that runs past the
milestone month end has its window cut at `cap_j` and its hours re-spread evenly over the shortened window
`[start, cap_j]`; an assignment starting after `cap_j` is put entirely on day `cap_j`. (S.040: 105,596 P6 h sit on
rows finishing after Mar 2027; S.041 3,165 h; S.042 0.)
Hours dated after quarter 12 start fall into quarter 12 (open-ended `next(12)`); hours before Q1 start would be lost
(none: all remaining starts are ≥ 16-Nov-2026).

`C48 = Σ grid` (total required), `B48` first quarter with > 0.5 h (`13 − MAX((grid>0.5)×(13−k))`, 1 if total < 0.5),
`D48` last quarter with > 0.5 h (1 if total < 0.5).
Weights row 51–53 (P6 dates): `w(k) = grid(k)/C48`; demand `E9 = C9 × w(k)` (so P6-dates demand = grid).

### 2.5 Planned demand – "Curve" basis (exact)
With `B = first quarter`, `D = last quarter` of the P6-dates grid (so the curve spans whole quarters, by quarter
index – not dates), `n = D − B + 1`:
```
x1 = MIN(1, MAX(0, (k − B + 1)/n))        x0 = MIN(1, MAX(0, (k − B)/n))
weight(k) = F(x1) − F(x0)
F_Flat(x)  = x
F_Front(x) = 1 − (1 − x)^2         (more hours early)
F_Back(x)  = x^2                   (more hours late)
F_Bell(x)  = (Φ((x − 0.5)/σ) − BellLo) / (BellHi − BellLo),   BellLo = Φ(−0.5/σ), BellHi = Φ(0.5/σ)
demand[j][k] = C48 × weight(k)
```
Weights are 0 outside [B, D] and sum to 1. The curve keeps each project's total and its first/last quarter.
(The saved file uses P6 dates, so curve outputs have no cached cells; they are computed from these formulas in the
golden file under `derived_not_in_workbook`.)

`D9` P6 finish (date) `=IF(C9<0.5,"",IF(N(milestone)>0,EOMONTH(milestone,0),MAX(fin of the project's six rows
with rem>0)))` – **with a milestone set, "P6 finish" is the milestone month end, not the P6 dates.**

Golden demand (hrs, Q4 2026 → …): S.040 226,415.88 / 88,860.75; S.041 401,437.36 / 329,917.54 / 93,446.07 /
35,039.57; S.042 99,729.19 / 500,746.14 / 451,655.51 / 208,078.70 / 62,230.98 / 7,280.07. Totals 315,276.63,
859,840.53, 1,329,720.58 = **2,504,837.73** from **2,163,851.39** P6 remaining. Confirmed.

### 2.6 Rebalanced plan
**Solver LP (rows 17–19, objective C24):**
```
min Σ_j Σ_k (4 − priority_j) × k × x[j][k] + 1000 × Σ_j u_j          ("4" is hard-coded = n+1 for 3 projects)
s.t. Σ_j x[j][k] ≤ capq(k)                                   (E20:P20 ≤ E13:P13)
     Σ_{i≤k} x[j][i] ≤ Σ_{i≤k} demand[j][i]   ∀ j,k          (E30:P32 ≤ E27:P29)
     Σ_k x[j][k] + u_j = Σ_k demand[j][k]                    (R17:R19 = S17:S19; u = column Q "Not scheduled within {NM} quarters")
     x, u ≥ 0
```
**Greedy cross-check (rows 39–46), the engine to implement:** rows in priority order 1,2,3 (`MATCH(prio,PrioList,0)`).
For k = 1..12: `left = MAX(0, capq(k))`; for each hull in priority order
`x = MIN(left_remaining, backlog_prev + demand(k))`, `backlog = backlog_prev + demand(k) − x`
(the formula is `MIN(MAX(0, capq − x of higher priorities), backlog_prev + demand)`). Unscheduled = backlog after Q12.
Cross-check objective C25 uses the same expression on the greedy rows (+1000×P42:P44).

Golden plan (Q4 2026 → Q1 2028): S.040 226,415.88 / 88,860.75; S.041 292,967.02 / 438,387.87 / 93,446.07 /
35,039.57; S.042 0 / 450,413.30 / 601,717.54 / 208,078.70 / 62,230.98 / 7,280.07. **Objective
8,286,019.887585462 (Solver) = 8,286,019.887585457 (greedy)**; independent LP (scipy HiGHS) = 8,286,019.8876.
Solver stored values = greedy values to 1e-9.

**Greedy = LP optimum only when every hour fits within the 12 quarters.** Proven by exchange argument and tested on
178 random fully-scheduled instances (max relative gap 2.6e-16). When hours are left unscheduled, the LP objective
is perverse: since unscheduled hours cost 1000 regardless of hull but a priority-1 hour in quarter 12 costs 36 vs 12
for priority 3, the LP leaves **priority-1** hours unscheduled (e.g. capacity = ½ × Recent: LP leaves 70,219 h of
S.040 unscheduled, greedy leaves the same 70,219 h on S.042; objective gap up to 2.2 % on random instances). The app
should use the greedy plan, report "plan is current and optimal" when nothing is unscheduled, and when hours are
unscheduled say so explicitly instead of claiming LP optimality (record in ASSUMPTIONS).

Plan status `600 Rebalance!B2` (array formula):
```
IF(AND(MIN(E21:P21)>=-5, MAX(E30:P32−E27:P29)<=5, MAX(|R17−S17|,|R18−S18|,|R19−S19|)<=5, MIN(E17:Q19)>=-5),
   IF(ABS(C24−C25) <= 0.00001×C25 + 10, "OK – plan is current and optimal",
      "RE-SOLVE – inputs changed and a better plan exists (Data > Solver > Solve)"),
   "RE-SOLVE – the plan no longer fits the inputs (Data > Solver > Solve)")
```
Results E17:E19, G11, C23:E23 show "Run Solver" when B2 does not start with "OK". Note: E21:P21 (capacity −
rebalanced) is ≥ 0 by construction, so the first test only fails with a stale plan.

### 2.7 Derived results
* **Backlog** row 22: `cumPlanned(k) − cumScheduled(k)` over all hulls (rows 33/34). Golden 208,199.52 (Q4 2026),
  150,062.03 (Q1 2027), 0 after. Peak = Results H11 = **208,199.52323258028**.
* **Lag behind P6** row 35, per quarter, on the all-hull totals:
  `IF(demandTotal(k) > 0.5, COUNTIF(cumScheduled(1..12), "<" & (cumPlanned(k) − 1)) + 1 − k, 0)` = (first quarter
  whose cumulative scheduled reaches cumulative planned − 1 h) − k; 13 − k if never reached. Golden 1, 1, 0 … ;
  longest lag (I11) = 1.
* **Rebalanced finish** T17:T19 = 13 if unscheduled > 0.5, 0 if total < 0.5, else last quarter with > 0.5 h;
  D17 label = "After Q3 2029" if 13, "" if 0, else quarter label. Golden S.040 **Q1 2027**, S.041 **Q3 2027**,
  S.042 **Q1 2028**. Results G11 = label of the max over hulls = Q1 2028.
* **P6 finish** Results F11 = quarter of MAX(D9:D11) = Q1 2028; per project D17:D19 = Q1 2027, Q3 2027, Q1 2028.
* **Change (quarters)** F17 `=IF(OR(E17 starts "Run", starts "After", N(D9)=0, N(T17)=0),"n/a", T17 − quarterIndex(D9))`
  with quarterIndex(d) = (YEAR(d)−YEAR(Q1start))×4 + ROUNDUP(MONTH(d)/3) − ROUNDUP(MONTH(Q1start)/3) + 1. Golden 0,0,0.
* **Capacity needed for target** row 36: for k ≤ TargetIdx, `need(k) = Σ_{i=k..T} demandTotal(i) / Σ_{i=k..T} weeks(i)`,
  0 for k > T; J11 = MAX = **29,468.679218389763** (k = 1, T = 7). Hours P6 places after the target quarter are
  excluded (they are reported separately).
* **Gap to target (people)** K11 `=MAX(0, J11 − Cap600)/StdHrsWk` (not rounded) = 0.
* **P6 hours after target** C37 `=IF(TargetIdx>=12,0,SUM(demandTotal(T+1..12)))` = 0.
* Results B11 remaining (P6) `=Σ rem (six, inModel)` = **2,163,851.394060001**; C11 margin applied
  `=D11/B11 − 1` = 0.15758306713629788; D11 = C12 = 2,504,837.73356313; E11 = Cap600.

### 2.8 Capacity scenarios (formula, no Solver) – `600 Rebalance` §6/§7, Results rows 23–25
Same greedy with `capq(k) = MAX(0, Capacity!G6 × weeks(k))` (Recent) or `Capacity!H6 × weeks(k)` (Best), same
demand (current demand basis and margin). Finish per hull (D57:D59 / D68:D70), longest lag (MAX rows 64/75), peak
backlog `MAX_k Σ_j backlog[j][k]`.

| Scenario | Capacity | S.040 | S.041 | S.042 | Longest lag | Peak backlog |
|---|---|---|---|---|---|---|
| Capacity in use (Solver plan) | 76,379.84 | Q1 2027 | Q3 2027 | Q1 2028 | 1 | 208,199.52 |
| Recent 26-week average | 32,461.58 | Q1 2027 | Q3 2027 | **Q2 2028** | **3** (row 2,3,3,3,2,1,0…) | **1,133,961.00** |
| Best 13-week average | 76,379.84 | Q1 2027 | Q3 2027 | Q1 2028 | 1 | 208,199.52 |

---

## 3. Trade check (Trades sheet) – every column

One row per family (rows 6–15 = Inputs rows 44–53), pool "600s". All three hulls pooled; **P6_Data is not
filtered by ProjList** (all rows of the pull); team filter `LEFT(team,2) = code`. Quarters/weeks from
`600 Rebalance` rows 3–7.

| Col | Header | Exact formula |
|---|---|---|
| A, B, C | Code, Trade family, Pool | Inputs D, C; "600s" if code ≠ "" |
| (A) rows 30–39 | Workings A – P6 planned hours incl. margin | `Σ rem × mf × share(k)` with calendar-day spreading **without milestone cap and always on P6 dates (Curve basis ignored)** |
| D | Remaining incl. margin | `SUM(A row)` |
| E | Recent 26-week average | Capacity!C(26+i) |
| F | Best 13-week average | Capacity!D(26+i) |
| G | Capacity used | `IF(CapBasis="Recent 26-week average", E, F) × CapFactor` (Manual basis → F; **no reservation**) |
| (B) rows 43–52 | Hours worked at capacity | `MIN(G × weeks(k), backlog(k−1) + A(k))` |
| (C) rows 56–65 | Backlog at quarter end | `backlog(k−1) + A(k) − B(k)` |
| (D) 69–78, (E) 82–91 | cumulative planned / worked | running sums of A / B |
| (F) 95–104 | Lag | `IF(A(k) > 0.5, COUNTIF(cumWorked, "<" & (cumPlanned(k) − 1)) + 1 − k, 0)` |
| (G) 108–117 | Rate needed | D col = last quarter with A > 0.5 (0 if D < 0.5); `need(k) = IF(k > last, 0, Σ_{k..last} A / Σ_{k..last} weeks)` |
| H | P6 finish | label of last quarter with A > 0.5 ("" if D < 0.5) |
| I | Finish at capacity | "" if D<0.5; "After Q3 2029" if Z > 12; else label(Z) |
| J | Longest lag | MAX(F row) |
| K | Peak backlog | MAX(C row) |
| L | Result | "" if D<0.5; "No capacity history" if G ≤ 0; "Cannot finish within 12 quarters" if backlog(12) > 0.5; "Runs N quarter(s) behind P6" (`"Runs "&J&" quarter"&IF(J>1,"s","")&" behind P6"`) if J ≥ 1; else "OK" |
| M | Rate needed to hold P6 | MAX(G row) |
| N | Needed ÷ capacity | M / G ("" if D<0.5 or G≤0) |
| O | Peak quarter ÷ capacity | `MAX_k A(k) / (G × weeks(k))` over all 12 quarters |
| P | Hours dated in the first week | `Σ rem [fin < PlanStart + 7] × (1 + Margin600)` (always full margin; 0 if code blank) |
| Q | Completed work vs budget | "" if Σ budget(Completed) < 5000, else Σ actual / Σ budget − 1 (Completed; back-charge teams **not** excluded) |
| R | In-progress work vs budget | "" if Σ budget(In Progress) < 5000, else Σ (actual + rem) / Σ budget − 1 (In Progress) |
| S | Crew now vs proven rate | E / F ("" if D<0.5 or F≤0) |
| T | Share of recent hours on other hulls | `MAX(0, 1 − Σ h_Hrs[start > HistEnd−182, team LIKE code*, Project ∈ ProjList] / 26 / E)` ("" if E ≤ 0) |
| U | Average float (weeks) | `Σ rem × float / Σ rem / StdHrsWk` (float in hours ÷ 40) |
| V | Share of hours with no float | `Σ rem [float ≤ 0] / Σ rem` (blank float counts as 0) |
| W | Rank score | `IF(D<0.5,0, IF(G<=0,1e9, IF(AND(J=0, N(O)<=1),0, J×10^7 + K + IF(backlog(12)>0.5, 5×10^8, 0) + ROW()/1000)))` |
| X | Severity | "" if D<0.5; "None" if W ≤ 0; "High" if G ≤ 0 OR backlog(12) > 0.5 OR J ≥ 2; "Medium" if J ≥ 1; else "Low" (J = 0 but O > 1) |
| Y | Primary cause | "" if D<0.5; "No capacity history" if G ≤ 0; "No bottleneck" if W ≤ 0; "Not enough capacity" if N > 1; "Overdue work dated on the data date" if P ≥ 0.5 × K; else "Peak overload (timing)" |
| Z | Finish quarter # | 0 if D<0.5; 13 if backlog(12) > 0.5; else last quarter with B > 0.5 |
| D16, G16 | Totals | SUM(D6:D15) = 2,504,837.73; SUM(G6:G15) = 88,140.47 |

Definitions in words:
* **First week** = assignments whose **Remaining Finish < PlanStart + 7 days** (before Mon 23-Nov-2026 00:00), i.e.
  the whole remaining window lies in the first 7 days – overdue / zero-duration work stacked on the data date.
* **Share of recent hours on other hulls** = 1 − (family's last-26-week hours on the three modelled hulls ÷ 26) ÷
  family recent 26-week average on all counted hulls. "Other hulls" = counted hulls other than ProjList (S.033–S.038,
  ST02, T.120, T.121); copies/snapshots are in neither number.
* **Rank-score tiers**: lag J sets the 10^7 tier, peak backlog breaks ties inside a tier, +5×10^8 when the family
  cannot finish in 12 quarters, 10^9 (top) for no capacity history; `ROW()/1000` (0.006…0.015) makes scores unique –
  on an exact tie the **later** family row ranks higher.

Golden trade table (D, G, H, I, J, K, L, M, N, O, P, Q, R, S, T, U, V, W, X, Y, Z; full precision in JSON):

| Fam | D | G | H | I | J | K | L | M | N | O | P | Q | R | S | T | U | V | W | X | Y | Z |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| 60 | 141,915.38 | 7,289.81 | Q1 2028 | Q1 2028 | 0 | 0 | OK | 1,971.05 | 0.2704 | 0.6219 | 0 | 3.4609 | −0.0143 | 0.0089 | 0.4799 | 22.26 | 0.5508 | 0 | None | No bottleneck | 6 |
| 61 | 347,529.32 | 10,147.58 | Q1 2028 | Q1 2028 | 1 | 55,871.05 | Runs 1 quarter behind P6 | 4,826.80 | 0.4757 | 1.8097 | 66,850.11 | 0.9646 | 0.0975 | 0.7848 | 0.4307 | 34.05 | 0.0420 | 10,055,871.0575 | Medium | Overdue work dated on the data date | 6 |
| 62 | 42,481.59 | 1,268.25 | Q1 2028 | Q1 2028 | 1 | 1,699.05 | Runs 1 quarter behind P6 | 590.02 | 0.4652 | 1.1970 | 2,891.90 | 0.3103 | −0.2401 | 0.7815 | 0.0836 | 27.72 | 0.0000 | 10,001,699.0574 | Medium | Overdue work dated on the data date | 6 |
| 63 | 314,663.02 | 20,079.22 | Q3 2027 | Q3 2027 | 0 | 0 | OK | 6,870.37 | 0.3422 | 0.8822 | 12,628.11 | 0.0776 | 0.0038 | 0.4282 | 0.0004 | 43.35 | 0.0079 | 0 | None | No bottleneck | 4 |
| 64 | 322,368.84 | 12,705.31 | Q3 2027 | Q3 2027 | 1 | 523.20 | Runs 1 quarter behind P6 | 7,038.62 | 0.5540 | 1.0032 | 7,577.51 | 0.1931 | −0.0650 | 0.3910 | 0.0006 | 37.36 | 0.0000 | 10,000,523.2069 | Medium | Overdue work dated on the data date | 4 |
| 65 | 351,217.71 | 7,112.73 | Q4 2027 | Q4 2027 | 1 | 54,632.22 | Runs 1 quarter behind P6 | 5,952.84 | 0.8369 | 2.1295 | 48,562.99 | 0.2006 | 0.2199 | 0.7530 | 0.0637 | 25.74 | 0.0040 | 10,054,632.2275 | Medium | Overdue work dated on the data date | 5 |
| 66 | 88,862.72 | 11,145.08 | Q4 2027 | Q4 2027 | 0 | 0 | OK | 1,506.15 | 0.1351 | 0.4725 | 16,677.31 | 0.0265 | 0.1052 | 0.2813 | 0.0000 | 40.74 | 0.0166 | 0 | None | No bottleneck | 5 |
| 67 | 444,338.05 | 6,884.10 | Q4 2027 | Q1 2028 | 2 | 156,197.31 | Runs 2 quarters behind P6 | **7,531.15** | 1.0940 | **2.3570** | 13,068.97 | 0.0590 | 0.0066 | **0.3947** | 0.3071 | 35.05 | 0.0064 | 20,156,197.3239 | High | Not enough capacity | 6 |
| 68 | 88,096.81 | 2,880.48 | Q2 2028 | Q2 2028 | 1 | 15,084.76 | Runs 1 quarter behind P6 | 1,036.43 | 0.3598 | 1.7701 | 0 | "" | "" | 0.1648 | 0.6919 | 45.11 | 0.0016 | 10,015,084.7767 | Medium | Peak overload (timing) | 7 |
| 69 | 363,364.30 | 8,627.93 | Q1 2028 | Q1 2028 | 1 | 44,131.68 | Runs 1 quarter behind P6 | 5,046.73 | 0.5849 | 1.3733 | 4,202.40 | 0.1779 | −0.0456 | 0.2542 | 0.0623 | 22.74 | 0.2925 | 10,044,131.6992 | Medium | Peak overload (timing) | 6 |

Results trade-check block: B31 `=COUNTIF(L,"Runs*")+COUNTIF(L,"Cannot*")+COUNTIF(L,"No cap*")` = **7**;
B32 furthest behind = first family with MAX(J): `name & " – " & J & " quarter" & IF(J>1,"s","")` (or "None") =
**"Paint – 2 quarters"**; B33 latest trade finish = label of MAX(Z) ("After …" if > 12) = **"Q2 2028"**.

---

## 4. Bottlenecks sheet

### 4.1 Top table (rows 6–13, ranks 1–8 only)
`J(r) = IF(LARGE(W,rank) > 0, MATCH(LARGE(W,rank), W, 0), 0)`; rows with J = 0 are blank. B `code & " – " & name`,
C severity, D lag J, E primary cause, F evidence, G what to do.
Golden order: 1 **67 Paint** (High, lag 2, Not enough capacity), 2 61 Outfitting (Medium, 1, Overdue),
3 65 Hull erection (Medium, 1, Overdue), 4 69 Field support (Medium, 1, Peak overload), 5 68 Test & commissioning
(Medium, 1, Peak overload), 6 62 Engine room (Medium, 1, Overdue), 7 64 Section assembly (Medium, 1, Overdue);
rank 8 empty. (Sorted by W: lag tier, then peak backlog.)

### 4.2 Evidence template (column F) – verbatim
Placeholders: `{M}` rate needed, `{G}` capacity used, `{N}` needed ÷ capacity, `{O}` peak ratio, `{P}` first-week
hours, `{J}` lag, `{K}` peak backlog, `{Q}`,`{R}`,`{S}`,`{T}`,`{V}` as in §3. Formats: `#,##0` → thousands
separators, 0 dp; `0%`; `0.0`. `\n` = CHAR(10).
* If cause = "No capacity history":
  `No hours were booked by this trade on counted hulls in the last two years, so its capacity cannot be measured.`
* Otherwise:
  `Needs {M:#,##0} hrs/week to hold its P6 finish; proven capacity is {G:#,##0} ({N:0%} of capacity). The peak quarter asks for {O:0.0} times capacity. {P:#,##0} hrs are dated in the first week. Work runs up to {J} quarter(s) behind P6; peak backlog {K:#,##0} hrs.\nAlso: ` + also-text
* also-text = concatenation, in this order, of each fragment whose rule holds (each ends with a space); if none
  holds: `no other factors identified.`
  1. `N(Q) >= 0.15` → `Completed work ran {Q:0%} over budget. `
  2. `N(R) >= 0.15` → `In-progress work is running {R:0%} over budget. `
  3. `ISNUMBER(S) AND S < 0.6` → `The crew is at {S:0%} of its proven rate. `
  4. `N(T) >= 0.3` → `{T:0%} of its recent hours went to other hulls. `
  5. `N(V) >= 0.3` → `{V:0%} of its hours have no float. `
  (`N("")` = 0, so blank Q/R/T never trigger.)

### 4.3 What-to-do template (column G) – verbatim
* "Not enough capacity": `Add about {ROUNDUP((M−G)/StdHrsWk,0)} people ({M−G:#,##0} hrs/week) until {H} to hold P6, or plan for this trade to finish in {I}. It is booking {E:#,##0} hrs/week today.`
* "Overdue work dated on the data date": `Ask the scheduler to re-status and re-date the {P:#,##0} hrs dated in the first week (about {MAX(1,ROUND(P/G,0))}{" week" if ROUND(P/G,0) <= 1 else " weeks"} of this trade's capacity). The rest of its plan fits within capacity.`
* "Peak overload (timing)": `Total hours fit within capacity. Level the peak: about {K:#,##0} hrs move later by up to {J} quarter(s). Average float is {U:0} weeks.`
* anything else (No capacity history): `Enter a manual capacity for this trade, or confirm its hours are booked under another Team code.`

Golden sentences (exact, all 7 in JSON), e.g. Paint:
F = "Needs 7,531 hrs/week to hold its P6 finish; proven capacity is 6,884 (109% of capacity). The peak quarter asks
for 2.4 times capacity. 13,069 hrs are dated in the first week. Work runs up to 2 quarter(s) behind P6; peak backlog
156,197 hrs.\nAlso: The crew is at 39% of its proven rate. 31% of its recent hours went to other hulls. "
G = "Add about 17 people (647 hrs/week) until Q4 2027 to hold P6, or plan for this trade to finish in Q1 2028. It is
booking 2,717 hrs/week today."
Outfitting G = "Ask the scheduler to re-status and re-date the 66,850 hrs dated in the first week (about 7 weeks of
this trade's capacity). The rest of its plan fits within capacity."
Field support G = "Total hours fit within capacity. Level the peak: about 44,132 hrs move later by up to 1 quarter(s).
Average float is 23 weeks."

### 4.4 Causes table (rows 54–61, verbatim; reuse for Insights next steps)
| Cause | How the workbook recognises it | How to confirm (what to collect) | Fix now, and prevent next time |
|---|---|---|---|
| Not enough capacity | The weekly rate needed to hold the P6 finish is higher than the best rate the trade has sustained for 13 weeks ("Needed ÷ capacity" above 100%). | Compare the current roster and approved hires for the trade with the "Rate needed" figure. Check subcontract and overtime options. | Fix: Add people, overtime or subcontract for the quarters shown; or accept the later finish and re-date successors in P6.\nPrevent: Size each crew from the remaining-hours curve at every update, and start hiring one lead time ahead of the peak. |
| Overdue work dated on the data date | At least half of the trade's peak backlog is hours that P6 dates in the first week: unfinished, out-of-sequence or zero-duration work stacked on the data date. | In P6, filter the trade for Remaining Finish within a week of the data date. List the not-started and zero-duration activities. | Fix: Re-status progress and give the work realistic remaining durations and dates.\nPrevent: Status every open activity at each update; never leave remaining hours on an activity with no remaining duration. |
| Peak overload (timing) | The total fits within capacity, but some quarters ask for more than the trade can deliver, and the excess is not overdue work. | Look at the trade's quarterly chart (section 2). Check float on the activities in the peak quarters. | Fix: Level within float, split long activities, or let the lower-priority hull wait.\nPrevent: Resource-level the P6 schedule against trade capacity before it is issued. |
| Hours growing beyond budget | Completed or in-progress work has used 15% or more above its budget, so the remaining hours are probably understated. | Compare budget and actual hours by activity; review rework and change codes (607, 655) and the reasons recorded. | Fix: Re-estimate the remaining work for the trade, or raise its margin on Inputs.\nPrevent: Feed actual hours per activity back into the estimate for the next hull. |
| Crew below its proven rate | The trade is booking less than 60% of the best rate it has sustained. | Compare today's headcount with the headcount in its best quarter (Capacity sheet shows when that was). | Fix: Rebuild or transfer in the crew before the peak quarter.\nPrevent: Keep a staffing plan by trade that follows the demand curve. |
| Shared with other hulls | 30% or more of the trade's recent hours went to hulls outside these three. | Review the remaining work for this trade on the other hulls. | Fix: Agree priorities across hulls and adjust "Reserved for other hulls" on Inputs.\nPrevent: Plan trade capacity yard-wide rather than hull by hull. |
| No float | 30% or more of the trade's remaining hours are on activities with zero or negative total float. | List the trade's zero-float activities in P6 and confirm the logic driving them. | Fix: Protect these activities first when capacity is short.\nPrevent: Review float trends by trade at each update. |

Headings: A1 "Bottlenecks – why they happen and what to do"; A2 "Each trade family is tested on its own measured
capacity. The cause is worked out from the P6 data by the rules in section 4; numbers come from the Trades sheet.";
A4 "1. Top bottlenecks – cause, evidence and fix"; A15 "2. Charts"; A37 "3. Teams to watch (the list is set on Inputs,
section 6) – a family can look fine while one team inside it is short"; A53 "4. Causes – how each is recognised,
confirmed, fixed and prevented".

### 4.5 Chart data
Rows 66–73 (rank 1–8): family name, recent (E), "proven capacity" = **G (capacity used)**, rate needed (M); 0 when
empty. Trade in detail rows 78–89 for `ChartFam` (B76 = MATCH(ChartFam, Trades!A6:A15) = 8): quarter label, A (P6
planned incl. margin), B (worked at capacity), capacity = G × weeks(k), C (backlog). Title F15
`="Trade in detail: "&ChartFam&" – "&IFERROR(INDEX(FamNames,MATCH(ChartFam&"",FamTxt,0)),"not found – check the code on Inputs")`
= "Trade in detail: 67 – Paint". Golden Paint: planned 110,334.07 / 145,843.07 / 124,441.71 / 62,660.17 /
1,059.03; worked 46,811.85 / 88,116.43 / 89,493.25 / 90,870.07 / 90,870.07 / 38,176.37; backlog 63,522.21 /
121,248.85 / 156,197.31 / 127,987.42 / 38,176.37 / 0.

---

## 5. Teams to watch (Bottlenecks rows 39–50)

For each team code t (exact text match on Team; all projects in P6_Data):
```
C remaining incl. margin = Σ rem × mf
D first-week hours       = Σ rem [fin < PlanStart+7] × (1 + Margin600)
E average rate needed    = C / MAX(1, (MAX(fin of the team's rows with rem > 0) − PlanStart) / 7)   ("" if C < 0.5)
                           (calendar weeks to the team's last Remaining Finish – no milestone cap, no quarters)
recent, best             = Capacity!C/D rows 40–51 (team's own 26-week average and best 13-week window)
```
**Reading** (F), first rule that holds – verbatim:
1. team blank → ""
2. C < 0.5 → `No remaining hours.`
3. best ≤ 0 → `No capacity history for this team.`
4. D ≥ 0.5 × C → `Overdue work: {D:#,##0} hrs ({D/C:0%} of its hours) are dated in the first week – re-status and re-date in P6.`
5. E > best → `Not enough capacity: needs {E:#,##0} hrs/week on average against {best:#,##0} proven – about {ROUNDUP((E−best)/StdHrsWk,0)} more people.`
6. D ≥ 0.25 × C → (same Overdue sentence as 4)
7. E > recent → `Crew must grow: booking {recent:#,##0} hrs/week now, needs {E:#,##0} on average.`
8. else → `Keeping pace at its current rate.`

**Measured** (G): `Recent {recent:#,##0} hrs/week; proven {best:#,##0} hrs/week. ` + one of
`No completed work yet.` (Σ completed budget = 0) |
`Completed work came in on budget ({CB:#,##0} budget hrs).` (|Σact/Σbud − 1| < 0.005) |
`Completed work ran {|ratio|:0%} over|under budget ({CB:#,##0} budget hrs).` (over if Σact ≥ Σbud).
(Completed rows of that team, all projects, no exclusion list.)

Golden rows (team, family, recent, best, C, D, E, reading):

| Team | Family | Recent | Best | Remaining incl. margin | First week | Rate needed | Reading |
|---|---|---|---|---|---|---|---|
| 671 | Paint | 693.62 | 3,169.44 | 180,767.59 | 3,939.41 | 5,303.23 | Not enough capacity: needs 5,303 hrs/week on average against 3,169 proven – about 54 more people. |
| 672 | Paint | 499.15 | 1,090.31 | 79,651.75 | 2,095.85 | 1,766.65 | Not enough capacity: needs 1,767 … against 1,090 proven – about 17 more people. |
| 673 | Paint | 570.35 | 1,213.15 | 74,778.42 | 2,360.41 | 1,648.12 | Not enough capacity: … 1,648 … 1,213 … about 11 more people. |
| 651 | Hull erection | 792.78 | 965.16 | 97,366.83 | 1,420.77 | 2,656.11 | Not enough capacity: … 2,656 … 965 … about 43 more people. |
| 653 | Hull erection | 2,242.59 | 2,795.20 | 117,081.80 | 17,503.79 | 2,223.45 | Keeping pace at its current rate. |
| 654 | Hull erection | 1,597.78 | 2,483.69 | 99,009.20 | 11,613.02 | 1,880.24 | Crew must grow: booking 1,598 hrs/week now, needs 1,880 on average. |
| 617 | Outfitting | 465.55 | 729.48 | 42,805.11 | 4,445.12 | 866.99 | Not enough capacity: … 867 … 729 … about 4 more people. |
| 646 | Section assembly | 303.12 | 1,183.10 | 71,862.65 | 1,998.46 | 2,162.64 | Not enough capacity: … 2,163 … 1,183 … about 25 more people. |
| 618 | Outfitting | 1,339.17 | 3,885.85 | 77,726.21 | 19,026.92 | 1,571.21 | Crew must grow: booking 1,339 hrs/week now, needs 1,571 on average. |
| 698 | Field support | 1,953.73 | 6,542.79 | 158,287.22 | 4,028.76 | 4,592.79 | Crew must grow: booking 1,954 hrs/week now, needs 4,593 on average. |
| 697 | Field support | 11.42 | 2,393.37 | 105,018.10 | 173.64 | 1,653.44 | Crew must grow: booking 11 hrs/week now, needs 1,653 on average. |
| 645 | Section assembly | 384.83 | 1,171.44 | 75,300.77 | 995.51 | 2,237.25 | Not enough capacity: … 2,237 … 1,171 … about 27 more people. |

(Full sentences and the "Measured" texts are in the JSON.)

---

## 6. Results "Data checks" block (A36:C48) and status

Status colours (conditional formats): text starting "OK" → green (font 006100 / fill C6EFCE); starting "Info" →
amber (9C5700 / FFEB9C); any other non-empty text → red (9C0006 / FFC7CE). So the three classes are **OK / Info /
action text** (there is no literal "Fix" word except "Fix on Inputs").

| # | Check (A, verbatim) | Value (B) formula | Status (C) formula | Golden value → status |
|---|---|---|---|---|
| 1 | P6_Data rows loaded | `COUNT(d_Rem)` (numeric Remaining cells) | `IF(B>0,"OK","Refresh the P6 queries")` | 18,560 → OK |
| 2 | P6_History rows loaded | `COUNT(h_Hrs)` | `IF(B>0,"OK","Refresh the P6 queries")` | 27,495 → OK |
| 3 | Team codes stored as text | `IF(ISTEXT(P6_Data!I2),"Text","Number")` (first data row only) | `IF(B="Text","OK","Set the Team column to text in the query")` | Text → OK |
| 4 | Remaining 600s hours on projects not listed on Inputs | `Σ rem [team "6…", Project ∉ ProjList]` | `IF(B<1,"OK","Add the project on Inputs")` | 0 → OK |
| 5 | Remaining 600s hours in trade families not listed on Inputs | `Σ rem [team "6…", LEFT(team,2) ∉ FamTxt]` | `IF(B<1,"OK","Add the family on Inputs")` | 0 → OK |
| 6 | Hours in the quarterly grid minus P6 remaining with margin | `C12 − Σ rem × mf [six, inModel]` | `IF(ABS(B)<1,"OK","Check P6 dates")` | −6.66e-08 → OK |
| 7 | Priorities 1, 2, 3 each used once | `=PrioCheck` | `IF(B="OK","OK","Fix on Inputs")` | OK → OK |
| 8 | Hours not scheduled within 12 quarters | `SUM('600 Rebalance'!Q17:Q19)` | `IF(B<1,"OK","Capacity too low – review Inputs")` | 0 → OK |
| 9 | Share of 600s hours dated in the first week (overdue work) | `Σ rem [six, inModel, fin < PlanStart+7] / Σ rem [six, inModel]` (0 if denominator 0; **no margin**) | `IF(B<=0.1,"OK","Info – ask the scheduler to re-date overdue work in P6")` | 0.06885048879002126 → OK |
| 10 | History weeks dated after the P6 data date | `COUNTIF(Capacity!F12:DE12,">"&DataDate)` (weeks of the 104-week grid only) | `IF(B=0,"OK","Info – confirm the period calendar with the P6 administrator")` | 4 → Info |
| 11 | 600s history rows with negative hours (P6 corrections) | `COUNTIFS(h_Hrs,"<0",h_Team,"6*")` (all projects, all dates) | `IF(B=0,"OK","Info – corrections are netted into the weekly totals")` | 179 → Info |
| 12 | 600s history hours (last 26 weeks) on hulls not counted | `SUMIFS(h_Hrs,h_Start,">"&(HistEnd−182),h_Team,"6*") − Σ same over IncludeList` | `IF(B<1,"OK","Info – copies/snapshots are expected here; add any real hull on Inputs")` | 699,378.43 → Info |

Summary B6: if every status starts "OK" or "Info": `"OK – " & nInfo & " item(s) for information below"` (or "OK"
when nInfo = 0); else `(12 − nOK − nInfo) & " check(s) need attention – see Data checks below"`. Golden:
**"OK – 3 item(s) for information below"**. B5 = plan status. Header A2:
`"P6 data date 15-Nov-2026   |   plan starts 16-Nov-2026   |   capacity basis: Best 13-week average   |   demand basis: P6 dates"`
(`TEXT(date,"dd-mmm-yyyy")`, three spaces either side of each `|`).

Other conditional formats: Results F17:F19 > 0 red; I11 ≥ 1 amber; K11 > 0.05 red; Bottlenecks C6:C13 High red /
Medium amber / Low green; 600 Rebalance E14:P14 and E21:P21 < −0.5 red; Trades L6:L15 OK green / other red.

---

## 7. Golden values – quick reference (all in `golden/rebalance.json`)

| Item | Value | Cell |
|---|---|---|
| Historical overrun / margin in use | 0.16516613427259985 / 0.15758306713629994 | Inputs!D17/D18 |
| Data date / plan start | 2026-11-15 / 2026-11-16 | Inputs!D38/D39 |
| Target quarter # | 7 (Q2 2028) | Inputs!D40 |
| History end (latest period) | 2026-12-07 | Capacity!C9 |
| Recent 26-week / Best 13-week | 36,461.577307653846 / 80,379.83769230769 | Capacity!C6/D6 |
| Capacity if Recent / if Best / in use | 32,461.577307653846 / 76,379.83769230769 / 76,379.83769230769 | Capacity!G6/H6/J6 |
| Capacity in use (people) | 1,909.495942307692 | Capacity!L6 |
| Other hulls now (8 wk) | 3,469.5687499999985 | Capacity!K6 |
| Working weeks | 6.8, 12.8, 13, 13.2, 13.2, 13×7 | 600 Rebalance!E6:P6 |
| Quarterly capacity Q4 2026 | 519,382.8963076923 | E13 |
| P6 remaining (600s, 3 hulls) | 2,163,851.394060001 | Results!B11 |
| Remaining incl. margin | 2,504,837.73356313 | C12 / Results!D11 |
| Objective | 8,286,019.887585462 (Solver), 8,286,019.887585457 (greedy) | C24 / C25 |
| Peak backlog | 208,199.52323258028 (Q4 2026) | Results!H11 |
| Lag row | 1, 1, 0 … ; longest 1 | E35:P35, Results!I11 |
| Finish | S.040 Q1 2027, S.041 Q3 2027, S.042 Q1 2028 | D17:D19 |
| Capacity needed for target | 29,468.679218389763 | Results!J11 |
| Gap (people) / P6 hours after target | 0 / 0 | Results!K11/L11 |
| Recent scenario | S.042 Q2 2028, longest lag 3, peak backlog 1,133,961.0008349307 | Results!E24:G24 |
| Paint rate needed / proven / peak ratio / crew ratio | 7,531.153332366066 / 6,884.096153846154 / 2.356968573953169 / 0.39474792791635127 | Trades!M13/G13/O13/S13 |
| Trades behind / furthest / latest | 7 / "Paint – 2 quarters" / "Q2 2028" | Results!B31:B33 |

---

## 8. Charts (xl/charts, inventoried with `charts_inventory.py`)

All five: chart style 2, `roundedCorners=0`, `dispBlanksAs=gap`, legend at bottom, no data labels, theme colours
(Office 2023+ theme: accent1 **#156082**, accent2 **#E97132**, accent3 **#196B24**; text tx1; fonts Aptos /
Aptos Display; title 14 pt, axis 9 pt, legend 9–10 pt), value-axis number format `#,##0`, major gridlines on the
value axis, category axis without title. Lines are 2.25 pt (`w=28575`), round caps, no markers, not smoothed. Bars:
clustered, overlap −10. All anchored with `oneCellAnchor` at column A.

| # | Sheet / position / size | Title | Type | Series (name ← cell; values; colour) | Axes |
|---|---|---|---|---|---|
| chart1 | Results A51, 30 × 9.5 cm | "600s Production – planned demand, rebalanced plan and available capacity" | combo: clustered column (gap 80) + line | col "Total Demand Row" ('600 Rebalance'!A12; E12:P12; accent1); col "Total rebalanced hours" (A20; E20:P20; accent2); line "Available Capacity Row" (A13; E13:P13; accent3) | cat = E3:P3 quarter labels; val title "Hours per quarter" |
| chart2 | Results A72, 30 × 9.5 cm | "Backlog – hours behind the P6 plan at each quarter end" | line | "600s Production" (literal; E22:P22; accent1) | cat E3:P3; val title "Hours" |
| chart3 | Bottlenecks A16, 16.8 × 9.5 cm | "Top bottlenecks – recent rate, proven capacity and rate needed" | clustered column (gap 100) | "Recent 26-week average (hrs/week)" (C65; C66:C73; accent1); "Proven capacity (hrs/week)" (D65; D66:D73; accent2); "Rate needed to hold P6 (hrs/week)" (E65; E66:E73; accent3) | cat B66:B73 family names; val title "Hours per week" |
| chart4 | Bottlenecks F16, 23.5 × 9.5 cm | "Trade in detail – P6 planned hours, hours worked at capacity, and capacity" | combo: clustered column (gap 80) + line | col "P6 planned hours incl. margin" (C77; C78:C89; accent1); col "Hours worked at capacity" (D77; D78:D89; accent2); line "Capacity" (E77; E78:E89; accent3) | cat B78:B89; val title "Hours per quarter" |
| chart5 | Capacity A54, 30 × 9 cm | "600s Production – weekly hours delivered and capacity in use" | line ×3 | "Weekly actual hours – 600s, counted hulls" (F13:DE13; accent1); "Rolling 13-week average" (F16:DE16; accent2; blank for weeks 1–12); "Capacity in use" (F19:DE19; accent3) | **date axis** F12:DE12, format `mmm yyyy`, gridlines colour #D5DCE5; val title "Hours per week" |

Note: chart1 shows the all-hull totals (not per hull); the backlog column F of the trade detail is not charted.

---

## 9. Other sheet text worth keeping
Results headings: A1 "Results – S040 / S041 / S042 manhour rebalancing (600s Production, direct labor)", A9
"Summary", A15 "By project", A21 "Capacity scenarios (formula results – no Solver needed)", A30 "Trade check (causes
and fixes on the Bottlenecks sheet)", A35 "Data checks". Trades A1 "Trades – can each trade family keep pace with the
P6 plan at its own demonstrated capacity?", A2 "The Rebalance sheets treat each labor pool as one crew. This sheet
checks each trade family on its own: all three hulls together, at that family's measured capacity." Capacity A1
"Capacity – what the shop has actually delivered (P6 weekly actuals, counted hulls only)", A2 "Feeds "Capacity in
use" on Inputs. Hulls counted are listed on Inputs, section 6. History runs to the latest weekly period in P6.", A22
"Trade families – measured capacity (13-week windows, checked every 4 weeks)", A36 "Teams to watch – measured
capacity (same method)".

---

## 10. Corrections to the spec (§9, §8.5)

1. **Best 13-week (600s pool) is checked every week, not every 4 weeks.** It is the max of 92 rolling 13-week
   averages over the 104 weekly totals ending at the latest history period (HistEnd = 7-Dec-2026); best window =
   periods 6-Oct-2025 … 29-Dec-2025 = 80,379.84. Only the **trade-family and team** best rates use 13-week windows
   ending every 4 weeks (23 windows: HistEnd − 28k days, k = 0..22).
2. **History anchor is the latest period start in P6_History, not the data date.** Four periods after the data date
   (16-Nov … 7-Dec-2026: 39,005.70; 60,164.92; 51,978.93; 11.00 h) are inside both the Recent 26-week average
   (36,461.58; it would be 37,878.11 if cut at the data date) and the family/team windows. Data check 10 flags them as
   Info only.
3. **Negatives and gaps**: negative history rows are netted into the week; missing periods count as 0-hour weeks
   (4 such weeks in the 104); `MAX(0, …)` only clamps the final best value. Counted-hull filter = IncludeList (12 hulls:
   S.033–S.038, S.040–S.042, ST02, T.120, T.121; no S.039 exists, ST01 is not counted). Team filter "6*" also takes
   the 6x00 department roll-up codes (3,239 h in the last 26 weeks).
4. **Spreading is by calendar day** (whole days, finish day inclusive, time of day dropped), not working day.
5. **Milestone handling clips the window** at the milestone month end and re-spreads the hours evenly over
   [Remaining Start, milestone month end]; work starting after it lands on the milestone month's last day. It does not
   move "the hours dated after the month" into that month. With a milestone set, "P6 finish" (Results) is the
   milestone month, not the P6 dates.
6. **Curves are quarter-based**: weights by quarter index between the first and last quarter with > 0.5 h of the
   P6-dates grid (`x = (k − B + 1)/(D − B + 1)`), not over the P6 window dates. Front-loaded `F(x) = 1 − (1 − x)²`,
   Back-loaded `F(x) = x²`, Flat `F(x) = x`, Bell as in the spec with x the quarter fraction.
7. **Margin "Not-started only"** applies the margin to Not Started rows only (In Progress unchanged, as spec says),
   but the first-week hour figures (Trades P, team D) always use the full margin.
8. **Manual capacity basis** uses the typed hrs/week as is – no capacity factor, no reservation (and falls back to
   Best when blank/0). Recent/Best = MAX(0, basis × factor − reserve).
9. **Objective** is `Σ (4 − priority) × quarter# × hours + 1000 × Σ not scheduled` (4 hard-coded for 3 hulls).
   **Greedy = LP optimum only when every hour fits in 12 quarters**; with unscheduled hours the stored LP prefers to
   leave the priority-1 hull unscheduled (perverse). Recommend: greedy is the engine; the LP check asserts equality
   only for fully scheduled cases; report unscheduled hours explicitly.
10. **Capacity needed for target** = max over q ≤ T of (Σ demand q..T) ÷ (Σ working weeks q..T) – demand after the
    target quarter is excluded (it is the separate "P6 hours after target"), so it is not "total − cumulative before q"
    unless nothing lies after T. Gap in people is not rounded.
11. **Lag** is computed on the all-hull totals with a 1-hour tolerance (`COUNTIF(cumScheduled < cumPlanned − 1)`), not
    per hull; it counts only quarters with > 0.5 h of planned demand.
12. **Trade check** pools all P6_Data rows (no project filter), ignores milestone caps and the Curve setting (always P6
    dates), applies factor but **no reservation**, and the "Not enough capacity" test is `rate needed ÷ capacity used > 1`
    where capacity used = (Recent or Best per the basis) × factor – with the Recent basis the "proven capacity" in the
    sentences is actually the recent rate. Completed/in-progress budget ratios do not exclude the back-charge teams.
    Average float = Σ(rem × float hrs)/Σ rem ÷ StdHrsWk (40), not ÷ calendar hrs/week.
13. **Severity / rank (exact)**: W = 0 (no bottleneck when lag 0 and peak ratio ≤ 1), 10^9 (no capacity history), else
    lag × 10^7 + peak backlog + 5×10^8 (cannot finish in 12 quarters) + ROW/1000. Severity High = no capacity, or
    unfinished in 12 quarters, or lag ≥ 2; Medium = lag 1; Low = lag 0 with a quarter over capacity; None otherwise.
    The top table shows at most 8 families.
14. **Primary cause "Overdue"** compares first-week hours (incl. full margin) with **half of the peak backlog** (not "the
    backlog" in general).
15. **Teams to watch** rate needed = remaining incl. margin ÷ calendar weeks from plan start to the team's latest
    Remaining Finish (≥ 1 week); readings are checked in the 8-step order of §5 (overdue ≥ 50 % before capacity,
    overdue ≥ 25 % after it).
16. **§8.5 status values** are "OK", "Info – …" or an action sentence (red); exactly 12 checks; the "first week"
    share has no margin; "history weeks after data date" counts only weeks inside the 104-week grid.
17. Workbook text inconsistencies: Directions says sheet "Rebalance_600" (actual name "600 Rebalance"); the label
    `600 Rebalance!Q16` reads literally "Not scheduled within {NM} quarters" (unfilled placeholder); Inputs!E24 says
    other hulls booked "about 4,100 hrs/week" while Capacity!K6 now computes 3,469.57; causes table says "best rate
    sustained for 13 weeks" but the test uses capacity used.
18. Data facts: no P6_Data row has a blank Team (Directions' "about 20 hours" does not occur in this pull); 1,245
    600s assignments (130,952 h) have Remaining Start and Finish on the same day; 1,635 600s rows finish in the first
    week (6.9 % of hours).

---

## 11. Edge cases the app must handle

* **Blank milestone** → cap = 2958465 (no clip); P6 finish = latest Remaining Finish of that hull's 600s rows with
  rem > 0; Change(quarters) still computed.
* **Priority ties / gaps** → PrioCheck "Use each of 1, 2, 3 once" and data check 7 "Fix on Inputs". The workbook's
  greedy would then use MATCH's first hit and `IFERROR(...,1)` → demand row 1 counted twice. App: block the plan and
  show the check; never run with duplicate priorities. Generalise "1, 2, 3" and the hard-coded 4 to n hulls
  (weight n + 1 − priority) only if the user adds hulls (document as an extension).
* **Hours beyond 12 quarters**: P6 hours dated after Q12 start fall into Q12 (open-ended last quarter). Capacity
  shortfalls leave a backlog after Q12 = "Not scheduled within 12 quarters", finish "After Q3 2029" (index 13), data
  check 8 red, Change = "n/a"; Trades: "Cannot finish within 12 quarters", +5×10^8, High.
* **Hours before Q1 start** (Remaining Start before the first day of the plan quarter) are lost by the formula; hours
  between quarter start and plan start land in Q1 although Q1's weeks only count from plan start. Data check 6 would
  show the loss. App: clamp starts to plan start or flag.
* **Blank Remaining Start/Finish with rem > 0** → window [0, 0] → hours silently dropped (data check 6 ≠ 0). None in
  this file (blank dates only on completed rows with rem = 0).
* **Finish before start**: dur = f + 1 − s ≤ 0 → Excel #DIV/0! (dur 0) or negative shares. App: treat as zero-duration
  at the start (or flag via P6-11) – never divide by ≤ 0.
* **Zero-duration rows** (same day) put all hours on that day; first-week rule catches overdue ones.
* **Mixed date encodings**: P6_Data/P6_History hold some dates as raw serial numbers (32 / 672 rows).
* **Data Date differs by project** → MAX is used.
* **History periods not on the HistEnd − 7k grid** (non-Monday starts) are dropped from the 600s weekly grid (exact
  match) but counted in family/team windows (range match). **Missing periods** = 0-hour weeks; **negative weeks** netted;
  **periods after the data date** included.
* **Quarter with 0 working weeks** (e.g. plan start on the last weekend of a quarter): capacity 0, peak ratio O and
  needed-rate divisions by 0 → guard.
* **Target before plan start / after Q12** → TargetIdx clamped to 1 / 12; P6 hours after target = 0 at 12.
* **Capacity ≤ 0 after reservation** → MAX(0, …); every hour unscheduled.
* **Family with no history** → G = 0 → "No capacity history", W = 10^9, High, evidence/action fallback sentences.
* **Family with D ≥ 0.5 but no single quarter > 0.5 h** → `INDEX(row, 0)` → #VALUE! in H (P6 finish). App: show "".
* **Exact score ties** → later family row ranks first (ROW()/1000). More than 8 bottleneck families → only 8 shown.
* **Blank rows in lists** (families, counted hulls, excluded teams → "~", watch teams) are skipped; blank family rows
  give zeros/blank cells.
* **Case-insensitive** project matching ("s.040" = "S.040"); team codes must be text (numeric codes would be missed by
  the `"6*"` wildcard in history but caught by `LEFT(...&"")` in P6_Data) – data check 3 looks at the first row only.
* **Invalid curve name** → MATCH #N/A; margin floor > cap → MIN/MAX order gives the cap.
* **Margin on "Not-started only"**: golden alternative remaining incl. margin 2,468,592.95 (applied 14.08 %).
* **Unscheduled hours and the LP** – see correction 9.
* Rounding: sentence numbers use half-away-from-zero; "people" use ROUNDUP; week count in the overdue sentence uses
  ROUND with a minimum of 1 and singular "week" when ROUND ≤ 1.

---

## 12. Directions sheet (verbatim transcription, for the in-app Help rewrite)

**Directions: how to run this workbook**

**What this workbook does** – It takes the remaining 600s P6 hours for the three hulls, adds a margin, and compares
them quarter by quarter with the hours the shop can actually deliver. Excel Solver then moves the hours that do not
fit into later quarters, so that work finishes as early as capacity allows, in your priority order. Hours already
worked are never changed.

**The sheets**
- Inputs – The only sheet you edit: priority, margin, capacity, demand spreading, target date and three short lists.
- Results – The answers: status, summary, results by project, capacity scenarios, trade check, data checks and charts.
- Bottlenecks – The top bottleneck trades: what causes each one, the evidence, what to do, and a team-by-team view.
- Rebalance_600 – The tracking table and Solver model: planned demand, total demand, available capacity, variance, and the rebalanced plan that Solver fills in.
- Trades – Checks each trade family on its own measured capacity, to show which trades cannot keep pace with P6.
- Capacity – Weekly hours the shop has actually booked in P6, and the capacity measured from them.
- P6_Queries – The SQL behind the two P6 queries, what each column means, and how to rebuild a query.
- P6_Data / P6_History – The two P6 query tables. Never type in, sort columns of, or add columns to these sheets.

**One-time setup on each computer**
1. File > Options > Add-ins > Manage: Excel Add-ins > Go > tick "Solver Add-in" > OK. Solver then appears at the right-hand end of the Data tab.
2. If Windows marks the file as downloaded: right-click the file > Properties > tick Unblock. When Excel shows a yellow bar, click Enable Content so the P6 queries can run.

**Every update (about five minutes)**
1. Refresh – On a computer with P6 database access: Data > Refresh All. Wait for the queries to finish. The P6 data date on Results will change.
2. Check – Open Results. Read the Status block and the Data checks at the bottom. "OK" and "Info" are fine; anything else tells you what to fix.
3. Solve – After a refresh the plan will read RE-SOLVE. Go to Rebalance_600 > Data > Solver > Solve > keep "Keep Solver Solution" selected > OK. The status should then read "OK – plan is current and optimal".
4. Read – Return to Results for the finish dates, backlog, lag, capacity needed for the target date, scenarios and charts. Then open Bottlenecks for the causes and fixes.
5. Save – Save the workbook. The solved plan is stored in the shaded cells and stays with the file.

**Changing inputs** – Change any shaded cell on Inputs. The planned demand, capacity, scenarios and trade check update immediately. The plan status tells you if Solver needs to be run again (step 3). Nothing else needs doing.

**Solver settings (already stored on Rebalance_600 – re-enter only if they are ever lost)**
- Set Objective: $C$24     To: Min
- By Changing Variable Cells: $E$17:$Q$19     (the shaded cells: 3 projects × 12 quarters, plus "Not scheduled within 12 quarters")
- Constraint 1: $E$20:$P$20 <= $E$13:$P$13     each quarter's total hours stay within Available Capacity
- Constraint 2: $E$30:$P$32 <= $E$27:$P$29     work is never scheduled ahead of the P6 plan (cumulative scheduled <= cumulative planned)
- Constraint 3: $R$17:$R$19 = $S$17:$S$19     every project receives all of its required hours
- Options: Tick "Make Unconstrained Variables Non-Negative". Select a Solving Method: Simplex LP.
- Size: 39 changing cells and 51 constraint cells: well inside the standard Solver limits (200 and 100).

**How to read the results**
- P6 finish – The quarter in which P6 schedules the last remaining hour (the exact date is on the Rebalance sheets).
- Rebalanced finish – The quarter in which the last hour is worked once capacity is respected.
- Backlog – Hours that P6 planned to have done by a quarter end but that the shop has not yet reached. Peak backlog is its highest value.
- Lag behind P6 – How many quarters later the rebalanced plan reaches the cumulative hours that P6 planned. It shows how far the bulk of the work runs behind, even when the last activity still finishes on its P6 date.
- Capacity needed for target – The constant weekly hours needed to finish everything by the target date without working ahead of P6. "P6 hours after target" is work that P6 itself schedules after that date; capacity cannot bring it forward.
- Capacity scenarios – The same plan worked out by formula for the Recent and Best 13-week capacity bases, so the range is always visible.
- Trade check – The Rebalance_600 sheet treats all 600s labor as one crew. The trade check shows which trade families cannot keep pace on their own measured capacity; these are the crews to grow or relieve.

**How to read the Bottlenecks sheet**
- Primary cause – Each trade family is tested in order. "Not enough capacity": the weekly rate needed to hold its P6 finish is above the best rate it has sustained. "Overdue work dated on the data date": at least half of its backlog is work P6 dates in the first week. "Peak overload (timing)": the total fits, but some quarters are overloaded.
- Also contributing – Flags that make a bottleneck worse: hours running 15% or more over budget, a crew working below 60% of its proven rate, 30% or more of recent hours going to other hulls, or 30% or more of hours with no float.
- What to do – A specific action with numbers: people to add and until when, hours to re-date in P6, or hours to level and by how many quarters.
- Teams to watch – The same reading for individual three-digit Team codes. Change the list on Inputs, section 6.
- Trade in detail chart – Shows one trade family quarter by quarter. Choose the family on Inputs, section 5.

**How the method maps to the "Manhour Rebalancing in Excel" document**
- Step 1 – Tracking table: Rebalance_600: quarters across, projects down, Total Demand Row, Available Capacity Row, Variance Row.
- Step 2 – Distribution curves: Planned hours = total required × period weight. Weights come from the P6 dates or, if you choose "Curve" on Inputs, from a Flat, Front-loaded, Back-loaded or Bell (normal distribution) curve.
- Step 3 – Solver: Changing cells are the scheduled hours per period; each period total <= Available Capacity; each row sum = total required hours. The objective finishes work as early as possible in priority order.
- Step 4 – Visuals: Negative variance turns red; the Results charts show planned and rebalanced hours as columns and capacity as a line.

**What to say when presenting the results**
- Capacity is measured, not assumed – P6 holds no usable production capacity (resource limits are zero or placeholders), so capacity comes from hours actually booked. The default is the best rate sustained for 13 weeks in the last two years, less an allowance for other hulls.
- It is a capacity check, not a new schedule – The model never starts work before its P6 date and does not re-run P6 logic. If a late trade delays its successors, P6 must be re-scheduled to show it. Treat finish dates as the earliest possible and use the lag as the warning sign.
- One crew for all 600s labor – On Rebalance_600, hours are treated as interchangeable between trades. The Trades sheet shows where that is not true.
- Quarter 1 is overloaded by P6 data – P6 dates overdue and out-of-sequence work on the data date, so quarter 1 carries far more hours than can be worked. The rebalanced plan spreads it; the lasting fix is to re-date that work in P6.
- Not included – Team codes that do not start with 6 (the queries return them; the model ignores them), assignments with no Team code (about 20 hours), activity hours with no resource assignment (about 2,400 hours on S.042), and remaining work on other hulls. All units on 600s assignments are treated as labor hours.

**If something goes wrong**
- Solver is not on the Data tab – Do the one-time setup above.
- "Solver could not find a feasible solution" – Check that the settings match the table above, especially Constraint 3 (=) and the Non-Negative tick box.
- A plan stays on RE-SOLVE after solving – Make sure you chose "Keep Solver Solution". If Inputs has a priority used twice, fix it first.
- Hours "Not scheduled within 12 quarters" – Capacity is too low to finish inside the 12-quarter (3-year) window. Review the capacity inputs.
- A P6 query fails or is missing – See the P6_Queries sheet. The formulas only need the query results to start in cell A1 of P6_Data and P6_History with the same column order.

For the app's help: drop the Solver/setup/refresh/Excel-specific parts (the app solves instantly with the greedy and
reports optimality), keep "What this workbook does", "How to read the results", "How to read the Bottlenecks sheet",
"What to say when presenting", and the causes table (§4.4).
