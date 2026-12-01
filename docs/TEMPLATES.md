# Built-in templates

The built-in templates are **definitions**, shipped as `template` envelopes in
`apps/web/src/templates/builtin/*.json` (13 files, validated by `validateDefinition` in
`apps/web/src/templates/builtin.test.ts`). They are generated from `apps/web/src/templates/authoring.ts`
(`pnpm --filter @chartmaker/web templates:build`); the test fails when the JSON drifts from the source.

Templates carry **no data**. Every chart is a chart-engine `ChartSpec` (mostly the workbook presets of
`packages/chart-engine/src/families/presets.ts`: colours, gaps, titles and axis formats from research A §8 and research C
§8) bound to **semantic field names**, plus `options.dataSource` naming what feeds it:

| Source | Meaning |
|---|---|
| `{ table: 'fact_weekly' }` | the canonical table of the active dataset that carries it; the worker groups by the spec's dimensions and aggregates its measures (ratio fields as ratio of sums), the spec's transforms (cumulative, facet, sort) do the rest |
| `{ model: 'review.*' }` | the live 610–690 Review, built in the worker by the checks library (`pvaReviews`, the same model PVA-03…PVA-13 use) with the active threshold profile and the filter panel as scope (`apps/web/src/worker/reviewData.ts`) |
| `{ model: 'rebalance.*' }` | the scenario result of the active P6 upload (Rebalancing workbook or Queries export) with the levers of the Rebalancing page; the committed synthetic P6 data when none is loaded |
| `{ model: 'quality.*' }` | the check run summary and the parse reports |

Model table schemas are static (`apps/web/src/templates/modelTables.ts`), so the field resolver can check a template
before any model runs.

## Applying a template

Templates page → **Apply** (with the template's parameters, e.g. *Team sheet*): the template is instantiated
(`{{param}}` substitution, member choice, `repeatBy` rows expanded), every chart is resolved with the chart engine's
`resolveFields` against the fields of its source, and missing fields open the **remap dialog** (suggestions ranked by
type match and name similarity, the best one preselected at ≥ 75 %). The result opens in the Dashboards or Reports
editor (a banner names the template and any remap) and is saved like any dashboard or report. Because charts read the
active data through semantic fields, a saved dashboard redraws after every new upload. **Preview** shows the outline,
the sources and the fields not in the active data.

Conventions used by the definitions (all within the contract schemas):

* `TemplateBody.dashboards` members keyed `param=value` (e.g. `teamSheet=700`) win over `default` for that value.
* `DashboardBody.repeatBy` (rows): tiles repeat per value, `{{repeat}}` is replaced by the value; `*` means every value
  (its clauses are dropped, titles read "All").
* KPI charts (`type: 'kpi'`) show the first row of their y field; tables (`type: 'table'`) list `options.table.columns`
  (their fields are also listed in `encodings.tooltip` so the resolver and the query see them). Both render as HTML;
  tables also compile an engine table scene for PDF/PowerPoint export. On report pages, tables shrink to fit their box.

## The templates

### 1. Per-team Planned vs Actual dashboard (`builtin:pva.teamDashboard`)
*Reproduces:* each team sheet `610` … `700` (research A §2.3, §8.1–8.3). Parameter **Team sheet** (values from the data).
* KPI row = the sheet's dashboard area rows 5–10: Total planned, Total actual, Variance actual – planned, Planned ÷
  Actual, **Weeks actual > planned** and current streak (PVA-13 rebuild – the workbook's `BH9`/`BJ9` cell is `#VALUE!`).
* K2 ALL TABLES weekly and K3 cumulative: Planned `#1F4E79` circles, Actual `#C00000` diamonds, up/down bars orange
  `#F4B183` (actual > plan) / green `#A9D18E` (actual < plan), gap 60 (K3: 0, no markers), titles as in the workbook.
* K1 one panel per sub-team block (engine small multiples by `workstream`, independent scales like the separate
  workbook charts); K4 S-code cumulative stacked-column gap per hull (`#4472C4`/`#ED7D31` lines, `#70AD47`/`#E53935`).
* Member `teamSheet=700`: Planned only (the sheet-700 variant, no up/down bars) with the workbook note "Actual hours are
  currently missing from all 24 tables".
*Fields:* `teamSheet, workstream, hull, isoWeek, planned, actual, gap` on `fact_weekly`.
*Differences:* weeks are ISO weeks by report label (on 610/620 the workbook's positions 42–43 hold reports 44–45; the
app plots them at W44/W45 – research A §0.1). The streak KPI works.

### 2. ALL TABLES totals (`builtin:pva.allTables`)
*Reproduces:* the `<team> – ALL TABLES` block of every sheet (Total/Cumulative Planned and Actual, K2/K3), recomputed
from the sub-team blocks exactly as the workbook's `SUMIF` formulas (PVA-15 reconciles them with 0 differences).
Totals table per sheet (+ grand total), K2 and K3 one panel per sheet. *Fields:* `teamSheet, isoWeek, planned, actual,
gap, ratio`.

### 3. Project Cumulative S-curves (`builtin:pva.projectCumulative`)
*Reproduces:* the nine `6x0 Project Cumulative Data` sheets and their K4 charts. Parameter **Team sheet**.
* **Native shaded gap** per S-code: cumulative lines, band green `#70AD47` where Planned leads and red `#E53935` where
  Actual leads, exact crossovers, **no helper rows** (the workbook needs `Gap baseline`, `Planned > Actual`,
  `Actual > Planned`).
* The workbook-faithful stacked-column gap (K4) and a cumulative-hours table.
*Differences:* the workbook's cumulative rows are positional and uncached on six sheets (research A §5.3); the app
computes them from the team-sheet cells by report week. Sheet 610 totals: 311,474 / 230,771 (verified).

### 4. 610–690 Review report (`builtin:pva.review`)
*Reproduces:* the `610-690 Review` sheet (research A §3) as an A3-landscape report, live and filterable:
headline (Planned, Worked, Planned ÷ Worked, Recent W40–43, W14+W36 share, ratio excluding W14+W36), 01 sheet
comparison, 02 S-code comparison, ratings chart (PVA-11 colours), 04 all 62 workstreams with data-confidence ratings,
weekly totals by slot (with the W14/W36 spike weeks marked), the numeric-slot audit and the negative-pair register
with cell references. Every value comes from the checks library's review model; nothing is typed in.
*Fields (model):* `teamSheet, workstream, hull, planned, worked, ratio, rating, cells`.
*Verified on the real workbook:* 2,062,590 / 1,682,592 / 1.2258 / 0.8767 / 32.7 % / 85.8 %; 62 ratings (Review 35,
High review 12, Good 2, No evidence 6, Insufficient 5, Not comparable 2); 54 negative pairs; 16,120 slots, 0/0/0.
*Differences:* the workbook's hard-coded columns were a W1–43 snapshot (research A §3.10); the app recomputes them on
the current cells (e.g. sheet 610 zero-Planned share 7.47 % vs the hard-coded 7.52 %; active pairs 2,884 vs 2,782).
The S-code "Review status" column (an analyst judgement) is not reproduced; the rating reason text is the PVA-11
finding on the Checks page rather than a table column.

### 5. Productivity Report (`builtin:pva.productivity`)
*Reproduces:* the layout of the `Productivity Report` sheet (research A §5.1: text only, no data or charts): A3
portrait, Section Ⅰ "Weekly Production Output Status" (Section Block Assembly, Shop Outfitting, Grand Block Assembly,
Shop Painting) on the left, Section Ⅱ "Weekly Productivity Status" (Total, 610, 620, 630, 640) on the right, continued
for 650–690 on page 2.
*Gap:* physical output (blocks, tonnes, m²) is in no upload. Section Ⅰ therefore shows **earned (Planned = PSR Period
Progress) vs worked hours** for the teams of each area – Section Block Assembly 641, 643; Shop Outfitting = PSR group 66
(661–669); Grand Block Assembly 642, 644–648; Shop Painting 671 Paint Hall (team names from spec §4.1; see ASSUMPTIONS
41). Section Ⅱ is Planned ÷ Worked per week with the On-plan band 0.85–1.15 (PVA-01); the axis is capped at 3 so the
spike-week postings (W14, W36) do not flatten the rest (said on each chart).
*Fields:* `team, teamSheet, isoWeek, planned, actual, ratio`.

### 6. TEMP Dashboard grid (`builtin:pva.tempDashboard`)
*Reproduces:* the `TEMP Dashboard` grid (research A §5.2): columns Overall / S037 / S040 / S041 / S042, rows
Cumulative (all sheets) / 610 … 690 – 50 small charts via `repeatBy`. Overall = K3 ALL TABLES cumulative; S-code
cells = K4 cumulative stacked-column gap.
*Deliberate fixes (layout errors, not data):* every S-code cell is filled (the workbook filled only the 610 and 620
bands); the 630 band shows 630 (the workbook shows the 640 charts there); the empty "Cumu" row shows all sheets.
No S036 column, as in the workbook (S036 stops at report 37). Weekly K2 and the K1 sub-team charts of each band are in
the per-team dashboard.

### 7. Rebalancing Results (`builtin:rb.results`)
*Reproduces:* the Results sheet (research C §6, §8 chart1–2): "capacity check, not a schedule" note, summary KPIs,
chart1 planned demand / rebalanced hours (columns gap 80) with the available capacity line (Office 2023 accents),
the same chart per hull (small multiples, model table `rebalance.projectQuarters`, R-9.4.4), chart2 backlog, finishes by project and the 12 data checks. *Verified (Rebalancing workbook):* remaining 2,163,851 h;
finishes S.040 Q1 2027, S.041 Q3 2027, S.042 Q1 2028; peak backlog 208,200; longest lag 1.

### 8. Capacity scenarios (`builtin:rb.scenarios`)
*Reproduces:* Results rows 21–25 (capacity in use, Recent 26-week, Best 13-week: finishes, longest lag, peak backlog)
plus a scenario overlay of the backlog at the Recent vs Best capacity with the difference shaded (backlog per quarter
= cumulative demand − cumulative scheduled of each scenario). *Verified:* Recent → S.042 Q2 2028, lag 3, peak
1,133,961.

### 9. Bottlenecks (`builtin:rb.bottlenecks`)
*Reproduces:* Bottlenecks rows 4–13 (rank, severity, lag, cause, evidence and what-to-do sentences – golden Paint:
"Needs 7,531 hrs/week … Add about 17 people (647 hrs/week) until Q4 2027 …"), chart3 (gap 100) and the causes summary
(section 4).

### 10. Trade in detail (`builtin:rb.tradeDetail`)
*Reproduces:* chart4 for the chart family chosen on the Rebalancing page (workbook `ChartFam`, default 67 Paint) and its
quarter rows.

### 11. Capacity history (`builtin:rb.capacityHistory`)
*Reproduces:* chart5 (weekly actual hours on counted hulls, rolling 13-week average – blank for the first 12 weeks –
and capacity in use) and the trade-family capacity windows.

### 12. Teams to watch (`builtin:rb.teamsToWatch`)
*Reproduces:* Bottlenecks rows 39–50 (recent, best, remaining incl. margin, first-week hours, rate needed, reading and
measured sentences) with a bar chart of recent / best / rate needed.

### 13. Data quality dashboard (`builtin:quality.dashboard`)
Check × team-sheet severity heatmap (P6 teams bucketed by family: 671 → 670), PVA-11 confidence ratings, top findings,
check register summary (status, highest severity, counts, hours, summary) and the parse-report facts of every
loaded dataset.

## Verification

`apps/web/scripts/render-templates.ts` (outside the e2e folder) loads the sample workbooks into a production build,
applies every template and writes light and dark screenshots and page texts to a directory outside the repository:

```
pnpm --filter @chartmaker/web build && pnpm --filter @chartmaker/web exec vite preview --port 4180 &
node --experimental-strip-types apps/web/scripts/render-templates.ts "$CHARTMAKER_SAMPLE_DATA" /tmp/shots
FILES=Manhour ONLY=Rebalancing node --experimental-strip-types apps/web/scripts/render-templates.ts …   # one workbook
```

The real-workbook golden values of the Review are asserted in `apps/web/src/worker/reviewData.test.ts` (skipped without
`sample-data/`, synthetic twin always runs); every template is applied to the synthetic fixtures without missing
fields and compiled without errors in `builtin.test.ts`.
