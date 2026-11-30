# Build "Chartmaker": a production-budgeting chart, check and rebalancing app

You are the lead engineer and orchestrator for a new internal web application. Build it completely, from this one specification, in one continuous effort. Do the research, the design, the build, the tests and the verification yourself, using subagents for parallel work. Do not stop to ask for approval between stages. Stop and ask only when something blocks you and no reasonable default exists; otherwise choose the sensible default, record it in `docs/ASSUMPTIONS.md`, and keep going.

Everything below is a requirement unless it is marked "optional" or "nice to have".

---

## 1. Who this is for and why

The users are a shipyard's **production budgeting team**. The yard schedules work in **Primavera P6**, with a WBS per hull. Their scope is **production teams 610 to 690** (the "600s"; 700s fixed-price turnkey contracts appear in some data too). Today they analyse everything in large Excel workbooks. Their two big recurring products are:

1. **Planned vs Actual (PSR hours)**: weekly planned (credited) hours against worked hours, by team, sub-team and hull, with a data-confidence review.
2. **Manhour Rebalancing**: remaining P6 hours for hulls S.040, S.041 and S.042, plus a margin, spread into quarters and rebalanced against the shop's measured capacity, with bottleneck diagnosis by trade family.

Excel fails them in two ways: selecting data for a chart is not intuitive, and some charts are impossible or painful (the typical example is **Planned vs Actual with the gap between the two lines shaded**, green where one leads and red where the other leads; in Excel this needs a stacked-area hack with helper rows).

The app starts as a **chart-making tool for these complex datasets** and grows into an **automatic, standardized data-analysis tool**: every upload is checked automatically, results are explained in plain language by a rule-based reasoning engine, and every chart, template and report is saveable and reusable.

## 2. Non-negotiable decisions (already made by the user)

1. **Platform**: shared web app on the company network. **TypeScript front end does nearly all processing in the browser.** A thin **C# backend** handles only stored definitions and authentication. IT prefers as much processing as possible in the front end.
2. **Auth is IT's job.** Do not build a login system. Leave a clean, documented hook (see §11) and a development stub user.
3. **Data arrives by user upload** (no live P6 connection). Accept both the **raw query exports** (Query2/P6_Data assignments, Query3/P6_History weekly actuals) and the **finished workbooks** (Planned vs Actual PSR Hours; Manhour Rebalancing).
4. **Uploaded data is never stored on the server** and never leaves the browser. It lives in memory for the session only. Warn before the tab closes if there is unsaved work.
5. **Everything about a chart is saveable**: chart definitions, styles, templates, dashboards, report layouts, check-threshold profiles and rebalancing scenario inputs. The backend stores **definitions only, never data rows**. Reloading a template against a new upload must redraw it.
6. **Data selection**: guided chart types (a gallery that knows which fields fit) plus an **always-visible, powerful filter panel**. Filtering is very important to the user.
7. **Charts**: everything already in the workbooks, plus the **full capability of Excel charts, and more**, in a **custom chart engine written from scratch** (SVG and Canvas). You may use small math helpers (`d3-scale`, `d3-shape`, `d3-array`, `d3-format`, `d3-time`, `d3-interpolate`, `d3-color`), but **no charting library** (no Chart.js, ECharts, Highcharts, Recharts, Plotly, Vega, Nivo, visx components, etc.). Sleek design and **complete customization of every element**.
8. **Reasoning engine = rule-based insights only. No AI, no LLM, no ML model, no external inference service anywhere in the app.** Every finding must be explainable by a named rule and its thresholds.
9. **Checks**: as many as possible, run **automatically on every upload**, from a **built-in library** (no user rule builder), **every threshold editable** and saveable as a profile.
10. **Rebalancing model rebuilt in the app** with live levers and **side-by-side scenario comparison** (for example capacity factor 110% vs base).
11. **Exports**: PNG and SVG images, PDF reports (multi-chart laid-out pages like the Productivity Report), PowerPoint, and the filtered data back to Excel.
12. **Weeks**: ISO 8601 weeks, **Monday to Sunday**, numbered per ISO year. Example: **Week 1 of 2027 is Mon 4 Jan 2027 to Sun 10 Jan 2027.** Week 53 exists in years that have one (**2026 has 53 weeks**: W53 2026 is 28 Dec 2026 to 3 Jan 2027). The team thinks in a 52-week window; the app must still handle W53 correctly. The app must map the workbooks' "Week N" columns to real dates (see §4.2).
13. **Look**: sleek, modern, calm. A small **light/dark mode toggle** in the app header (also respect the OS preference on first visit).
14. **Build everything at once** from this spec. It must be comprehensive and mostly new code, especially the chart engine.

## 3. Sample data and where it is

The user will place the real workbooks in **`./sample-data/`** at the repository root:

- `sample-data/Rebalancing Dataset Queries.xlsx` (sheets `Query2`, `Query3`)
- `sample-data/Planned_vs_Actual_PSR-Hours_fixed.xlsx` (sheets `610` ... `700`, `Raw Data (Parsed)`, `610-690 Review`, `Productivity Report`, `TEMP Dashboard`, `610 Project Cumulative Data` ... `690 Project Cumulative Data`)
- `sample-data/Manhour_Rebalancing_S040-S042_QUARTERLY_milestones.xlsx` (sheets `Inputs`, `Results`, `Bottlenecks`, `600 Rebalance`, `Trades`, `Capacity`, `P6_Data`, `P6_History`, `P6_Queries`, `Directions`)

File names may differ slightly; discover them with a glob. If the folder is empty when you start, build against the specification below and create small synthetic fixtures that match it exactly, then re-run the golden tests when the real files appear.

**This is company data.** Add `sample-data/` to `.gitignore` before your first commit, never commit it, never upload it anywhere, and never paste rows of it into issues, PRs or external services. Synthetic fixtures you generate for tests are fine to commit.

Read the workbooks with a script (for example Python `openpyxl`, or Node with SheetJS) during research. Read formulas as well as values where they help you confirm the logic, and inspect the chart objects inside the `.xlsx` (the `xl/charts/*.xml` parts) to inventory the existing charts exactly: type, series, axes, colours, titles.

## 4. Data dictionary (what research already established)

Treat this section as a strong starting point, not gospel. **Phase 0 must verify every statement here against the real files** and correct `docs/DATA_DICTIONARY.md` where reality differs.

### 4.1 Common conventions

- **Excel serial dates** (1900 date system, epoch 1899-12-30). Fractional parts are times of day (`.25` = 06:00, `.604166…` = 14:30). Example: `46341` = Sun 15 Nov 2026; `46342` = Mon 16 Nov 2026.
- **Project codes** appear in several spellings: `S.040`, `S040`, `S.040-Prefab`, `S.040aa-1`, `S.036-2`, `S.038 - B4`, `S.037-JJS SIM`, `ST01`, `ST02`, `T.120`, `T.121`. Normalize to a canonical hull code (`S040`) and keep the original as `sourceProject`. Variants with suffixes are usually schedule copies, snapshots or what-ifs; flag them (`isCopy`) and let the user override the classification. Known names from the PSR: S035 NSMV III, S036 NSMV IV, S037 NSMV V, S038 SRIV I, S040 CV3600 Aloha Class-L I, S041 CV3600 Aloha Class-L II.
- **Team codes**: three digits (`612`). The first two digits are the **trade family** (`61`). Four-digit codes ending in `00` (`6100`, `6200` … `6700`) are **department roll-ups**; `P600` is a production-management department. Codes `6x0` (610, 620 …) are supervisors (indirect). Team codes must be handled as **text**, never numbers.
- **Trade families** (from Rebalancing Inputs §6): 60 Production general, 61 Outfitting, 62 Engine room, 63 Prefab, 64 Section assembly, 65 Hull erection, 66 Shop outfitting, 67 Paint, 68 Test & commissioning, 69 Field support.
- **Team names and class** (from the PSR `Raw Data (Parsed)` sheet; class is Direct, Indirect or Fixed price): 600 Production General (I), 601 Plate Priming (I), 602 Ship Services (I), 603 PSI Turnkey Support (I), 604 HSE Team (I), 605 Fire Watch (I), 607 DCN's & RW (I), 608 Re-Docking Team (D), 610 Supervisors (I), 612 General Services, 613 Deckhouse Outfitting, 614 Deck Outfitting / Accommodation Electrical, 615 Electrical Outfitting, 616 E/R & Machinery Outfitting, 617 Accommodations Outfitting Testing, 618 E/R & Machinery Final Outfitting, 619 Outfitting Testing, 620 Supervisors (I), 621 Final Outfitting Machinery, 623 Deck Machinery, 624 E/R & Machinery Spaces, 630 Supervisors (I), 631 General MFG Jigs, 632 Large Panel Line A, 633 Double Bottom Line B, 634 Plate & Profile Cutting, 635 Web Line C, 637 Bulkhead Line D, 638 Curved Panel Prefab/Bending, 639 Curved Panel Line F, 640 Supervisors (I), 641 Section Assembly G0, 642 GB Assembly III I0, 643 Section Assembly Welding G0, 644 GB Assembly I H0, 645 GB Assembly II H0, 646 GB Welding I H0, 647 GB Welding II H0, 648 GB Welding III I0, 649 Boundary Testing, 650 Supervisors (I), 651 Structural Outfitting, 652 Hull Erection Welding 1, 653 Hull Erection 2, 654 Hull Erection Welding 2, 655 Repair/Rework Team (DCN's & RW on the PvA sheet), 656 Tank Testing, 657 Hull Erection Welding, 658 Hull Erection 2nd Shift, 659 Hull Erection Fitting, 660 Supervisors (I), 661 Section Outfitting DBL/BHD, 662 Section Assembly Outfitting, 663 GB Outfitting, 664 GB Outfitting Deckhouse, 665 Outfitting Testing, 667 Section & GB Testing/Outfitting, 668 Outfitting Supervisor 2, 669 T&M Turnkey Work, 670 Supervisors (I), 671 Paint Hall, 672 ER/Aft Tank Painting, 673 MD/DH/Shell Painting, 674 T&C Electrical, 676 Ship Services, 677 PSPC Grinding, 678 WBT P Painting, 679 WBT S Painting, 680 Supervisors (I), 681 Deck/Cargo Equipment (T&C), 682 Machinery Space Equipment (T&C), 683 Electrical T&C, 690 Supervisors (I), 692 COT/WBT Cleaning, 693 Logistics & Transportation (I), 696 Safety Railing, 697 Rigging & Transportation (I), 698 Scaffolding II, 699 Production Operations; 711 to 752 are fixed-price turnkey contracts (HVAC, Insulation, Electrical, Fiber Optics, Joinery, Galley, Elevator, Hi-Fog, Inergen/Novec, Propulsion, Diesel Generators, Multi-Core …). Some codes carry two descriptions across ships or weeks (e.g. 641, 642, 716, 719, 747, 749): keep a code → name history, show the latest name, and flag the drift.
- Build a **team master** (`dim_team`) from the union of all sources, editable in the app (name, family, department, class, "comparable for productivity" flag) and saveable as a definition.

### 4.2 Planned vs Actual PSR Hours workbook

**Team sheets `610`, `620`, `630`, `640`, `650`, `660`, `670`, `680`, `690`, `700`.** Each sheet holds a series of blocks, one per sub-team. A block looks like:

```
<blank>  "612 - General Services"  "Weekly Direct"  Week 1  Week 2 … Week N
         S036   Planned   v1 v2 …
                Actual    v1 v2 …
         S037   Planned …
                Actual …
         S040 / S041 / S042 (same)
         Total  Total Planned …  #N/A …
                Total Actual  …  #N/A …
```

Each sheet ends with an `"<team> – ALL TABLES"` block (`Total Planned`, `Total Actual`, `Cumulative Planned`, `Cumulative Actual`). A label `Dashboard & charts →` sits at the top; the dashboards and charts are to the right (inventory them from the chart XML).

Parsing rules and known traps (all must be handled and covered by tests):

- **Locate blocks by pattern, not fixed rows**; blocks start at different rows on different sheets (e.g. `690!B3`, `610!B6`).
- **Week header labels are unreliable.** In several blocks the labels skip (e.g. `Week 41, Week 44, Week 45 …`) while the data cells are contiguous, and the ALL TABLES block skips different numbers. The values are positional: value *i* belongs to report week *i*. Use position, keep the label, and raise a check when label ≠ position.
- **Blank vs zero matters.** Leading blanks (e.g. S042 blank before week 20; S036 rows stop near week 37) mean "not reported/not active", not zero. Distinguish `null`, `0`, negative numbers, `#N/A`, `#VALUE!` and text.
- `#N/A` in total rows is used to suppress future periods. Treat as a gap, not an error, but keep a count.
- Sheet `700` (fixed-price contracts) has **no Actual values** (blank rows, `#N/A` totals) and at least one malformed block (`747`) with duplicated, misaligned S-code rows. Parse defensively and report what was skipped.
- **Meaning of the measures**: comparing with `Raw Data (Parsed)` shows that a block's **"Planned" row equals the PSR "Period Progress"** (hours credited/earned in the week) and **"Actual" equals "Period Actual"** (hours worked). Example: week 2, S037, code 612: Period Actual 11, Period Progress 10 → PvA Actual 11, Planned 10. Keep the user's labels ("Planned", "Worked/Actual") in the UI, document the mapping, and confirm it across all weeks in Phase 0.

**`Raw Data (Parsed)`** is the long-format PSR (Production Status Report) extract, one row per report week × ship × line:

| Column | Meaning |
|---|---|
| Week | Report index 1…N |
| Report Week | ISO year-week label `YYWW`; week 1 is `2552 - 2601` (two ISO weeks combined) |
| Report Date | Publication date (Tuesday after the week) |
| Ship, Ship Name | Hull code and name |
| Level | `Yard Total`, `Category`, `Group`, `Code` (hierarchy) |
| Category No / Category | 1 Management, 3 Design, 4 Procurement & Material Control, 6 Production Total, 7 Fixed Price Labor Contracts, 8 Production Management, 9 Quality & Accuracy Control |
| Group No / Group | 60 Production General, 61 Dock Outfitting, 62 Dock Outfitting Machinery, 63 Prefab & Sub Assembly, 64 Section & GB Assembly, 65 Hull Erection, 66 Shop Outfitting, 67 Paint & Services, 68 Testing & Commissioning, 69 Services & Maintenance |
| Code, Description | Team code and name |
| Coordinator | Usually blank |
| Class, Class Basis | Direct/Indirect/Fixed price; "Reported" or "Inferred by code (report not split)" |
| Budget | Often blank |
| % Comp | Percent complete |
| Overall Actual, Overall Progress, Overall Prod % | Cumulative to date; Prod % = Progress ÷ Actual × 100 |
| Period Actual, Period Progress, Period Prod % | This report period |
| Source, Derived, Note | Source PDF, derivation flags |

A side table (columns to the right) lists each report: Week, Report week, Report date, ships with own page, code rows, recovered (derived) rows. Use it to build the **report-week calendar**: report index → ISO week(s) → Monday–Sunday dates. Report weeks run W1 (2552+2601) to about W45 (2645) of 2026.

**`610-690 Review`** is the existing data-confidence report. Rebuild it as a live, filterable report (it is one of the built-in templates). Its metrics and rules are specified in §8.2 and must be reproduced exactly. Headline values for regression tests (all nine sheets, 62 workstreams × 5 S-codes × 52 week slots): Planned 2,062,590; Worked 1,682,592; Planned/Worked 1.2258; Recent (W40–43) 0.8767; W14+W36 hold 32.7% of Planned; excluding those weeks the ratio is 85.8%. Sheet 610: Planned 311,474; Worked 230,771; ratio 1.3497; Worked − Planned −80,703; recent ratio 0.6710; 0-Planned worked 7.52%; W14+36 Planned 45.19%; 9 negative pairs; 8 active teams. Workstream 612: 47,187 / 38,470; 4.20% zero-planned; 26.64% in W14+36; 0 negatives; 94 active pairs; rating Review. 619: rating Good. 655: 97.2% zero-planned, 98.6% spike share, High review. 693 and 697: Not comparable. 621, 658, 668, 674, 683: No evidence (blank); 652: No evidence (all zero). It also carries a weekly totals table, a 54-row **negative-pair register** with cell references, an S-code comparison, and a numeric-slot audit (16,120 pair slots; 0 one-sided blanks; 0 internal gaps; 0 non-numeric entries).

**`Productivity Report`**: a laid-out page. Section I "Weekly Production Output Status" (Section Block Assembly, Shop Outfitting, Grand Block Assembly, Shop Painting); Section II "Weekly Productivity Status" (Total, 610, 620, 630, 640 …). Rebuild as a built-in report template.

**`TEMP Dashboard`**: a grid of small charts, columns Overall / S037 / S040 / S041 / S042, rows Cumulative / 610 / 620 … 690. Rebuild as a built-in small-multiples dashboard.

**`6x0 Project Cumulative Data`** sheets: per S-code, cumulative Planned and Actual rows by week, plus Excel's helper rows for the shaded-gap chart: `Gap baseline` = min(P, A), `Planned > Actual` = max(P − A, 0), `Actual > Planned` = max(A − P, 0), stacked as areas. **Your engine must make this a native one-click chart** (§7.4), and the built-in template must reproduce these charts without helper rows.

### 4.3 Raw P6 query exports (and the same tables inside the Rebalancing workbook)

**Query2 / `P6_Data`** – one row per P6 **resource assignment** (Query A). About 18,560 rows in the live workbook.

| Column | P6 source | Notes |
|---|---|---|
| Project | PROJECT.proj_short_name | S.040, S.041, S.042 |
| task_id | TASK.task_id | Activity key |
| taskrsrc_id | TASKRSRC.taskrsrc_id | Assignment key (unique) |
| Activity ID, Activity Name | task_code, task_name | Names often end with `[6100]` |
| Status | status_code | Not Started / In Progress / Completed |
| Activity Type | task_type | e.g. TT_Task |
| WBS | _WBS_Code | Dot path, e.g. `S.040.07.Z01.DCNS.OUT.00`; build a WBS tree by level |
| Team | ACTVCODE type 1571 | 600s code; first two digits = family. Model uses codes starting with 6 |
| Department | ACTVCODE type 147 | 6100, 6200, 6600, 6700, 7100, P600 … |
| Location | ACTVCODE type 1599 | L0, M0, L0/M0, I0, I3, H0, K0, E0, G0 … often blank |
| Resource ID | rsrc_short_name | May differ from Team (e.g. Team 618 with resource 661/662/663/667) |
| Role | role_short_name | Mostly blank; "Super" |
| Budget Hrs | target_qty | |
| Actual Hrs | act_reg_qty + act_ot_qty | Fixed, never rebalanced |
| Remaining Hrs | remain_qty | The hours that are rebalanced |
| Planned Start/Finish | target dates | |
| Actual Start/Finish | act dates | Blank when not started/finished |
| Remaining Start/Finish | restart/reend | Used to place remaining hours in time |
| Early Start/Finish, Late Finish | TASK dates | |
| Total Float Hrs | total_float_hr_cnt | Float weeks = hrs ÷ calendar hrs/week |
| Calendar Hrs/Week | week_hr_cnt | Usually 40 |
| Data Date | last_recalc_date | e.g. 46341 = 15 Nov 2026 |

Observations to build checks on: Actual + Remaining ≠ Budget on about half the rows (growth or underrun); zero-budget rows with actuals; most not-started work is dated on the first day after the data date (overdue work stacked on the data date); team vs resource mismatches; team-to-department mismatches (607 under 7100/6700/P600).

**Query3 / `P6_History`** – weekly actual hours (Query B): Project, Project Group (`In Scope` / `Other Project`), Period Name (Monday date text), Period Start, Period End (Mon–Sun serials), Team, Actual Hrs, Activities Worked. Covers about three years and every project (including copies), team codes 6xx and 7xx and department roll-ups. Known issues: negative weekly hours (P6 corrections), periods dated after the data date, copies duplicating real hulls' hours, spike weeks followed by large negatives.

### 4.4 Manhour Rebalancing workbook

Rebuild its model exactly (§9). Its sheets: `Inputs` (the only edited sheet), `Results`, `Bottlenecks`, `600 Rebalance`, `Trades`, `Capacity`, `P6_Data`, `P6_History`, `P6_Queries` (SQL and field documentation – use it as the authoritative description of the raw columns), `Directions` (how-to text; reuse it for the in-app help pages, rewritten for the app).

## 5. Architecture

Use this unless research finds a concrete reason not to (record any change as an ADR in `docs/adr/`).

- **Monorepo** with pnpm workspaces:
  - `packages/contracts` – shared TypeScript types and JSON Schemas (dataset model, chart spec, filter spec, template, report layout, check profile, scenario). Written first; every other package depends on it.
  - `packages/data-engine` – file readers, parsers for every source format, normalization, canonical model, week calendar, columnar store, query layer (filter, group, aggregate, pivot, window functions such as cumulative and rolling), all runnable in a **Web Worker**.
  - `packages/chart-engine` – the from-scratch chart engine (framework-agnostic TypeScript).
  - `packages/checks` – check library, rating rules, insight/narrative generator.
  - `packages/rebalance` – the rebalancing model and scenario runner.
  - `packages/export` – PNG, SVG, PDF, PPTX and Excel exporters driven by the chart engine's scene graph.
  - `apps/web` – React 18 + TypeScript + Vite single-page app (state with Zustand or similar; no UI framework is mandatory, but components must be accessible – Radix primitives are fine).
  - `server` – ASP.NET Core (current LTS .NET) minimal API, EF Core, SQL Server in production and SQLite for development, xUnit tests.
- **TypeScript strict mode**, no `any` without a comment justifying it, ESLint and Prettier, zero type errors.
- **Libraries allowed**: SheetJS Community Edition (install from the official `cdn.sheetjs.com` tarball, not the stale npm package) or ExcelJS for reading and writing workbooks; jsPDF + svg2pdf.js (or pdf-lib) for vector PDF; PptxGenJS for PowerPoint; the d3 math modules listed in §2; a date library is optional (ISO week maths must be your own, tested code). **No charting libraries. No AI/LLM SDKs.** Every runtime asset is bundled and self-hosted: the app must work on a network with no internet access (no CDN fonts or scripts at runtime).
- **Performance budget**: parse the full PvA workbook and the 18k-row P6 data in under 3 s on a normal office laptop; any filter change re-aggregates and redraws visible charts in under 150 ms for 200k rows; a line chart with 50k points pans and zooms smoothly (Canvas renderer, LTTB downsampling). Keep the UI thread free: parsing and querying run in the worker.

## 6. Canonical data model

Normalize every source into tidy tables in the worker. Suggested shape (refine in Phase 0):

- `fact_weekly` – one row per source × hull × team (and sub-team) × ISO week: `planned`, `actual`, `isBlankPlanned`, `isBlankActual`, `rawPlanned`, `rawActual` (original cell text), `sourceRef` (sheet!cell for traceability), `reportIndex`.
- `fact_psr` – the PSR long table with its hierarchy (Yard Total → Category → Group → Code).
- `fact_assignment` – P6 assignments with derived fields: `eac = actual + remaining`, `growthPct = eac / budget − 1`, `floatWeeks`, `isOverdue` (remaining start ≤ data date + 1 day), `family`, `department`, `wbsLevels[]`.
- `fact_history` – P6 weekly actuals with `isCountedHull`, `isCopy`, `isAfterDataDate`.
- `dim_team`, `dim_project`, `dim_week` (ISO year, week, Monday, Sunday, quarter, month, report index, report label), `dim_wbs`.
- Every row keeps a pointer to its **source file, sheet and cell range** so any number in a chart or a check can be traced back ("Show source" in tooltips and in the check register).

Multiple uploads live side by side as **datasets** (e.g. "PSR week 45", "P6 pull 15-Nov-2026"); the user can compare two uploads of the same type (week-over-week change).

## 7. The chart engine (the heart of the app)

### 7.1 Architecture

`spec (JSON) → data binding & transforms → scales → layout (measure text, place axes/legend/title/labels, avoid collisions) → scene graph (typed marks) → renderer (SVG or Canvas2D) → interaction layer → exporters (from the same scene graph)`.

- The **chart spec** is declarative, versioned (`specVersion`) and validated by JSON Schema. It binds to **semantic field names** (`team`, `isoWeek`, `planned`, `actual`, `project` …), never to column letters, so a saved chart re-binds to a new upload. A resolver maps fields, reports anything missing, and offers a remap dialog.
- **One scene graph, many outputs**: what you see on screen is exactly what goes to SVG, PNG, PDF and PPTX.
- Text measurement uses the real fonts (bundled); labels never overlap (collision avoidance with leader lines, hiding or staggering per settings).
- Deterministic rendering (stable ids, no randomness) so visual-regression tests are reliable.
- Renderer chosen automatically (SVG under ~5,000 marks, Canvas above), overridable.

### 7.2 Chart catalogue – Excel parity (all required)

- **Column and bar**: clustered, stacked, 100% stacked; horizontal and vertical; gap width and overlap; optional "depth" (pseudo-3-D) style, off by default.
- **Line**: straight, smooth, stepped; with or without markers; stacked and 100% stacked.
- **Area**: standard, stacked, 100% stacked.
- **Pie, doughnut, pie-of-pie, bar-of-pie**, exploded slices, first-slice angle, doughnut hole size.
- **Scatter (XY)**: markers only, straight lines, smooth lines, with or without markers. **Bubble**.
- **Radar**: lines, markers, filled.
- **Surface/contour**: delivered as heatmap and contour views.
- **Stock**: high-low-close, open-high-low-close (candlestick), with volume; up/down bars, high-low lines.
- **Histogram** (bin width, bin count, overflow/underflow bins), **Pareto**, **Box & whisker** (quartile method inclusive/exclusive, mean markers, outliers, inner points), **Waterfall** (set as total, connector lines), **Funnel**, **Treemap**, **Sunburst**.
- **Combo**: any mix of the above per series, **secondary axes** (both X and Y).
- Map charts are out of scope (no geography in this data); note it in the docs.

### 7.3 Chart elements and options – Excel parity (all required, every one editable)

Titles (chart, axis), legends (any position, inside/outside, per-entry hide, order), axes (linear, log with base, date axis with base unit day/week/month/quarter, category axis, reverse order, min/max/major/minor units, crosses at, display units with label, number formats, label rotation and interval, tick marks), gridlines (major/minor, both axes), **data labels** (value, series name, category, percentage, value-from-cells/field, position, leader lines, number format, per-point override), **data table** under the chart, **trendlines** (linear, exponential, logarithmic, polynomial order 2–6, power, moving average with period; forward/backward forecast; show equation and R²), **error bars** (fixed, percentage, standard deviation, standard error, custom from fields; plus/minus/both; cap), **up/down bars, high-low lines, drop lines, series lines**, hidden-and-empty-cell handling (**gap, zero, connect**; `#N/A` as gap), switch row/column, "select data" with series and category ranges, sort, chart filters, chart styles and colour palettes, plot-area and chart-area fill and border, **chart templates**.

### 7.4 Beyond Excel (required)

- **Shaded-gap chart (must-have)**: two series (e.g. cumulative Planned vs cumulative Actual, or weekly). The band between them is filled with one colour where A > B and another where B > A. **Compute exact crossover points by linear interpolation** so the fill switches colour precisely where the lines cross; handle stepped lines, missing values (the band breaks at gaps), and negative values. Legend entries for both band colours. Optional label at the last point with the current gap and %. Optional gap shown as bars on a secondary axis. One-click preset "Planned vs Actual (shaded gap)" from the gallery.
- **S-curves** (cumulative) with optional forecast to completion (straight-line from recent rate, and from a chosen rate) and a shaded forecast cone.
- **Variance charts**: actual vs plan bars with difference bars or arrows; dumbbell; lollipop; bullet charts.
- **Capacity vs demand**: columns for demand (planned, rebalanced) with a capacity line and a backlog line on a secondary axis; red fill where demand exceeds capacity.
- **Heatmaps**: team × week (ratio, gap or hours), calendar heatmap, check-severity heatmap.
- **Small multiples / trellis** by any field (e.g. TEMP Dashboard grid), shared or independent scales.
- **Gantt / timeline** from P6 assignment dates (planned vs remaining bars, data-date line, milestone markers, float shading).
- **Sankey** (hours flowing hull → family → team), **Marimekko**, **slope chart**, **control chart** (mean ± kσ bands, rule violations highlighted), **sparklines** inside tables, **KPI tiles** with deltas.
- **Reference lines and bands** on any axis (targets, capacity, data date, milestones, the W14/W36 spike weeks), **annotations** (text, arrows, callouts pinned to data points, survive re-binding), **scenario overlay** (two rebalancing scenarios on one chart).
- **Tables and pivot tables** as first-class visuals: conditional formatting (colour scales, data bars, icon sets), totals and subtotals, frozen headers, export.

### 7.5 Customization (complete)

Every element has an inspector panel: fill (solid, linear/radial gradient, pattern), stroke (colour, width, dash, cap, join), markers (shape, size, fill, stroke), fonts (family from bundled set, size, weight, colour, style), opacity, corner radius, shadows, padding and margins, per-series and **per-point** overrides. Theme system with design tokens, light and dark variants generated together, colour-blind-safe default palettes, and a palette editor. Undo/redo for every change. Copy/paste style between charts. Format painter. Keyboard shortcuts. Live preview while editing.

### 7.6 Interaction

Hover tooltips (configurable fields, "show source" link), crosshair, zoom and pan (wheel, drag, buttons, reset), brush to select a week range, click a mark to **cross-filter** the whole dashboard, legend click to toggle series, keyboard navigation of marks, accessible descriptions (auto-generated text summary plus a data-table view for screen readers), respect `prefers-reduced-motion`, smooth transitions otherwise.

## 8. Checks and the rule-based reasoning engine

### 8.1 How it works

- On every upload the check library runs automatically in the worker. Results go to a **Checks** page (register with filters, severity, counts, evidence) and to badges on charts and filter values (e.g. a team shows a red dot in the filter panel when it has a High finding).
- Every check has: id, name, dataset(s), description, exact logic, **editable thresholds** with defaults, severity (Info, Review, High), output rows with **source references**, and a **"Show me"** action that opens a pre-filtered chart that demonstrates the finding.
- Threshold **profiles** are saved definitions (backend). A profile can be set as the team default.
- The **Insights** panel (the reasoning engine) turns check results and metrics into short, plain-language findings using deterministic templates, e.g. "618 E/R & Machinery Final Outfitting: 65% of its Planned hours were posted in W14 and W36, so its YTD ratio of 1.64 overstates recent performance (W40–43 ratio 0.42)." Each finding shows the rule that produced it, the numbers, the thresholds, and a suggested next step (reuse the fix/confirm/prevent texts from the Bottlenecks sheet where they apply). Findings are ranked by severity and impact (hours involved). Provide a "Top findings" summary for whatever the filters currently select. No AI: templates and rules only.
- Every check must handle empty scopes gracefully and say "not enough data" rather than erroring.

### 8.2 Planned vs Actual / PSR checks

Defaults in brackets; all editable. "Pair" = one S-code × week slot with both values present.

| Id | Check |
|---|---|
| PVA-01 | Planned/Worked ratio by team, sub-team, hull, week, rolling window; bands Under [< 0.85], On plan [0.85–1.15], Over [> 1.15]. |
| PVA-02 | Worked − Planned gap, weekly and cumulative; weeks since the cumulative gap last changed sign. |
| PVA-03 | Share of worked hours in weeks with zero Planned [Review > 5%, High > 20%]. |
| PVA-04 | Spike concentration: share of Planned in the configured spike weeks [W14, W36] [High > 50%; Good requires ≤ 25%]; plus automatic spike detection (any week > [5]× the median nonzero week or holding > [20%] of the total). |
| PVA-05 | Timing-adjusted ratio excluding spike weeks (label it "timing sensitivity, not adjusted performance"). |
| PVA-06 | Negative pairs register: any negative Planned or Actual; classify as two-sided reversal or one-sided adjustment ("validate reversal/correction; not automatically an error"). |
| PVA-07 | One-sided blanks (one of Planned/Actual blank while the other has a value), excluding leading and trailing blanks. |
| PVA-08 | Internal gaps (both blank between reported weeks). |
| PVA-09 | Non-numeric entries (`#N/A`, `#VALUE!`, text) inside numeric slots; separately count `#N/A` used to suppress future periods. |
| PVA-10 | Active pairs count (nonzero pairs) [Insufficient if < 10]. |
| PVA-11 | **Data confidence rating** per workstream, evaluated in this order: **No evidence** (entirely blank, or all zero) → **Not comparable** (indirect codes, default 693, 697, editable list) → **Insufficient** (< 10 nonzero pairs or no worked hours) → **High review** (> 20% worked at zero Planned, OR > 50% Planned in spike weeks, OR any one-sided blank, internal gap or non-numeric value) → **Good** (≥ 10 nonzero pairs, worked > 0, no negatives, no one-sided blanks, gaps or text, ≤ 5% zero-Planned work, ≤ 25% spike concentration) → **Review** (everything else active). Colours: Good green, Review amber, High review red, Insufficient/No evidence grey, Not comparable blue. Must reproduce the workbook's 62 ratings exactly. |
| PVA-12 | Recent-window ratio [last 4 reported weeks] vs YTD ratio; flag when YTD ≥ 1 but recent < [0.9] ("batch postings may mask recent shortfalls"). |
| PVA-13 | Streak of consecutive weeks with Actual > Planned (rebuilds the broken `#VALUE!` KPI at `BJ9` on every team sheet). |
| PVA-14 | Week header label ≠ position, duplicated or skipped labels. |
| PVA-15 | Totals reconciliation: recompute block totals, ALL TABLES totals and cumulative rows from the detail rows; flag differences > [0.5 h]. |
| PVA-16 | Early stop: last reported week per hull (e.g. S036 stops ~W37); ask "closure or reporting cutoff?". |
| PVA-17 | Indirect, supervisor and fixed-price rows excluded from productivity comparisons; fixed-price rows with no Actual flagged as expected. |
| PVA-18 | PSR roll-up: Code rows sum to Group, Group to Category, Category to Yard Total, per ship and week. |
| PVA-19 | PSR period vs cumulative: Period Actual(w) ≈ Overall Actual(w) − Overall Actual(w−1), same for Progress [tolerance 1 h]. |
| PVA-20 | PSR Prod % recomputation (Progress ÷ Actual × 100) vs reported; % Comp decreasing week to week or > 100. |
| PVA-21 | Report-week calendar: missing report weeks, combined weeks (W1 = 2552+2601), report dates not on the expected weekday. |
| PVA-22 | Robust outlier weeks per team (modified z-score via MAD > [3.5]) on Planned, Actual and ratio. |
| PVA-23 | Trend: slope of the rolling [4]-week ratio; flag teams deteriorating for [3]+ consecutive windows. |
| PVA-24 | Sub-team vs team: sum of sub-team blocks equals the team's ALL TABLES rows. |
| PVA-25 | Name drift: same code with different descriptions across ships or weeks (Info). |
| PVA-26 | Teams present in one hull or source but missing in another (Info). |

### 8.3 P6 assignment checks (Query2 / P6_Data)

| Id | Check |
|---|---|
| P6-01 | Growth: (Actual + Remaining) vs Budget by assignment, team, family, hull; flag ≥ [15%] over (from the Bottlenecks rule), report EAC and VAC. |
| P6-02 | Completed status with Remaining > 0. |
| P6-03 | Not Started with Actual > 0 or Actual Start set. |
| P6-04 | Zero budget with Actual or Remaining hours (unbudgeted work). |
| P6-05 | In Progress with zero Remaining. |
| P6-06 | Remaining hours with zero remaining duration (Remaining Start = Remaining Finish). |
| P6-07 | Overdue work stacked on the data date: share of remaining hours whose Remaining Start/Finish fall in the first plan week [Info > 5%, Review > 15%]. |
| P6-08 | Remaining Finish after the project's milestone month. |
| P6-09 | Hours on zero or negative total float [Review ≥ 30% of a team's hours]; hours-weighted average float in weeks. |
| P6-10 | Actual dates after the data date; Actual Finish without Actual Start; Actual Start after Actual Finish. |
| P6-11 | Finish before start (planned, remaining, early). |
| P6-12 | Missing Team code; Team not starting with 6 (excluded from the 600s model, show hours excluded). |
| P6-13 | Team vs Resource mismatch (Info) and Team vs Department mismatch (e.g. 607 under 7100). |
| P6-14 | Duplicate `taskrsrc_id`; same task with the same resource twice. |
| P6-15 | Data date differs between projects in one upload. |
| P6-16 | Calendar hours/week ≠ [40]. |
| P6-17 | Back-charge codes [607, 655] share of hours and their effect on margin history. |
| P6-18 | Slippage: Remaining Finish vs Planned Finish in days, aggregated by team and WBS. |
| P6-19 | Largest assignments (top [1%] of remaining hours) and longest durations, for review. |
| P6-20 | Status inconsistent across assignments of the same task. |
| P6-21 | Rate needed vs recent rate: weekly hours needed to finish each team's remaining work by its Remaining Finish vs its recent 26-week average from history. |

### 8.4 P6 history checks (Query3 / P6_History)

| Id | Check |
|---|---|
| H-01 | Negative weekly hours (P6 corrections) – count and hours; "netted into weekly totals". |
| H-02 | Periods dated after the data date. |
| H-03 | Missing weeks in the sequence; periods not Monday–Sunday or not 7 days. |
| H-04 | Hours on hulls not counted in capacity (copies, snapshots, what-ifs) in the last [26] weeks; detect exact duplicates of a real hull's rows (e.g. S.036 vs S.036-2). |
| H-05 | Spike-and-reversal weeks (a week > [2]× its 13-week median followed within [2] weeks by a large negative). |
| H-06 | Department roll-up codes (6100 …) mixed with team codes – avoid double counting. |
| H-07 | Hours per activity worked outliers. |

### 8.5 Rebalancing checks (rebuild the Results "Data checks" block, plus more)

Rows loaded per table; team codes stored as text; remaining 600s hours on projects not listed in the inputs; remaining hours in trade families not listed; quarterly grid total minus remaining-with-margin (must be ~0); priorities 1..n each used once; hours not scheduled within the 12-quarter window; share of hours dated in the first week (overdue); history weeks after the data date; history rows with negative hours; history hours (last 26 weeks) on hulls not counted. Status values OK / Info / Fix, with the same explanatory wording as the workbook.

### 8.6 Cross-dataset checks

X-01 PSR worked hours vs P6 history actuals by team and ISO week [tolerance 3%, the workbook notes TRSRCFIN reconciles to P6 actuals within 3%]; X-02 teams or hulls present in one dataset only; X-03 project-code normalization collisions; X-04 data dates and report weeks out of step between uploads; X-05 week-over-week changes between two uploads of the same source (hours that changed in already-closed weeks).

Add any further check the data supports that you discover in Phase 0. The goal is an automatic, standardized analysis: more checks are better, as long as each is precise, tested and explainable.

## 9. Rebalancing model (rebuild exactly, then improve the experience)

Reproduce the workbook's numbers first (golden tests in §13), then add the app features.

### 9.1 Inputs (all editable levers, saved as a scenario definition)

1. **Projects and priority**: hull codes (must match P6 exactly), priority 1..n each used once (1 gets capacity first), **milestone finish month** per hull (only month and year matter; blank = no cap). Defaults: S.040 priority 1, milestone Mar 2027; S.041 priority 2, Sep 2027; S.042 priority 3, Feb 2028.
2. **Margin** (growth added to remaining hours): method **Historical / Custom / Blend** (Blend = average of the two); custom margin [15%]; historical bounds [0%, 40%]; apply to **All remaining work** or **Not-started work only** (in-progress remaining hours left as P6 reports them). Historical overrun = Σ Actual ÷ Σ Budget − 1 over **completed** 600s assignments, excluding back-charge teams [607, 655]; clamp to the bounds. Golden: historical 16.517%, Blend 15.758%.
3. **Capacity** (constant through the plan): basis **Best 13-week average** (highest 13-week average sustained in the last two years, windows checked every 4 weeks), **Recent** (last 26 weeks average) or **Manual** (hrs/week); **capacity factor** [100%; 110% = +10%]; **reserved for other hulls** [4,000 hrs/week]; standard hours per person per week [40]. Capacity in use = basis × factor − reserved (golden: Best 13-week 80,379.84 − 4,000 = **76,379.84 hrs/week**; Recent 36,461.58 − 4,000 = 32,461.58). History counts only the hulls listed as counted [S.033 … S.042, ST02, T.120, T.121].
4. **Demand spreading**: **P6 dates** (each assignment's remaining hours incl. margin spread evenly between its Remaining Start and Remaining Finish) or **Curve** (each project's total re-spread over its P6 window with a Flat, Front-loaded, Back-loaded or **Bell** curve; Bell uses a normal distribution with σ [0.2] of the window, normalised by Φ((0 − 0.5)/σ) and Φ((1 − 0.5)/σ), i.e. weight of a slice [a, b] of the window = (Φ((b − 0.5)/σ) − Φ((a − 0.5)/σ)) ÷ (Φ(0.5/σ) − Φ(−0.5/σ))). Hours dated **after the milestone month** are pulled back into the milestone month. Confirm in Phase 0 whether even spreading is by working day (Mon–Fri) or calendar day by matching the workbook's quarterly figures; Front/Back-loaded shapes must be confirmed from the workbook formulas.
5. **Target completion date** [default = latest P6 finish] and the **trade family shown** in the detail chart [67 Paint].
6. **Lists**: trade families and names; hulls counted in capacity history; teams excluded from margin history; **teams to watch** [671, 672, 673, 651, 653, 654, 617, 646, 618, 698, 697, 645].
7. P6 data date (from the data) and **plan start** = next day; **quarter 1 is the calendar quarter containing the plan start**; 12 quarters.

### 9.2 Calculation

- **Working weeks per quarter** = weekdays (Mon–Fri) in the quarter on or after the plan start ÷ 5. Golden: Q4 2026 = 6.8 (16 Nov–31 Dec 2026), Q1 2027 = 12.8, Q2 2027 = 13.0, Q3 2027 = 13.2.
- **Quarterly capacity** = capacity in use × working weeks (golden Q4 2026: 519,382.90 h).
- **Planned demand** per hull per quarter = remaining hours incl. margin placed by the spreading method (golden: S.040 226,415.88 / 88,860.75; S.041 401,437.36 / 329,917.54 / 93,446.07 / 35,039.57; S.042 99,729.19 / 500,746.14 / 451,655.51 / 208,078.70 / 62,230.98 / 7,280.07; total 2,504,837.73 from 2,163,851.39 P6 remaining).
- **Rebalanced plan**: the workbook uses an Excel Solver LP: minimise Σ (n + 1 − priority) × quarter# × hours, subject to (1) each quarter's total ≤ quarterly capacity, (2) for each hull, cumulative scheduled ≤ cumulative planned (never work ahead of P6), (3) each hull receives all its required hours (or they land in "not scheduled within 12 quarters"), hours ≥ 0. Golden objective **8,286,019.89**. The workbook's own cross-check gets the same answer with a **priority-order greedy fill**: quarter by quarter, give capacity to hulls in priority order, each taking min(remaining quarter capacity, its cumulative planned − its cumulative scheduled). Implement the greedy as the engine, implement a small LP check (your own simplex or a verified tiny solver, tested) to confirm optimality in tests, and report "plan is current and optimal".
- **Backlog** at quarter end = cumulative planned − cumulative scheduled (golden peak 208,199.52 in Q4 2026). **Lag behind P6** (quarters) = how many quarters later the rebalanced cumulative reaches the P6 cumulative (golden: 1, 1, 0, …). **Rebalanced finish** = last quarter with scheduled hours. Finish quarters golden: S.040 Q1 2027, S.041 Q3 2027, S.042 Q1 2028.
- **Capacity needed for target** = max over quarters q ≤ target quarter of (total − cumulative planned before q) ÷ working weeks from q to the target quarter (golden 29,468.68 hrs/week); **gap to target in people** = max(0, needed − capacity) ÷ 40; **P6 hours after target** = demand P6 itself places after the target quarter.
- **Capacity scenarios**: the same plan for Recent and Best 13-week bases (golden Recent: S.042 finishes Q2 2028, longest lag 3 quarters, peak backlog 1,133,961.00).

### 9.3 Trade check and bottlenecks

For each trade family (pooled across the three hulls) at **its own measured capacity** (recent 26-week and best 13-week averages from history, using the same factor/reservation rules where applicable): remaining incl. margin, capacity used, P6 finish, finish at capacity, longest lag, peak backlog, result text ("OK", "Runs N quarter(s) behind P6"), **rate needed to hold P6** (same formula as capacity needed, with the family's last P6 quarter as target; golden Paint 7,531.15 vs proven 6,884.10), needed ÷ capacity, **peak quarter ÷ capacity** (max quarterly demand ÷ capacity × that quarter's working weeks; golden Paint 2.357), hours dated in the first week, completed and in-progress work vs budget (only if ≥ 5,000 budget hours), crew now vs proven rate (recent ÷ best; golden Paint 0.395), share of recent hours on other hulls, hours-weighted average float (weeks), share of hours with no float, rank score, severity, primary cause.

**Primary cause**, tested in order: (1) **Not enough capacity** – rate needed > best sustained rate; (2) **Overdue work dated on the data date** – at least half of the peak backlog is hours P6 dates in the first week; (3) **Peak overload (timing)** – total fits but some quarters overload; else no bottleneck. **Also contributing**: ≥ 15% over budget (completed or in progress); crew < 60% of proven rate; ≥ 30% of recent hours on other hulls; ≥ 30% of hours with no float. Severity and rank: derive the exact rule from the workbook (the sample shows High for Paint – not enough capacity and lag 2 – and Medium for lag-1 families, with rank score ≈ tier × 10⁷ + peak backlog); document it. **What to do** text with numbers: people to add (hrs/week ÷ 40) and until which quarter, hours to re-date in P6 (and how many weeks of the trade's capacity that is), or hours to level and by how many quarters (with average float). Reproduce the workbook's sentences as templates. **Teams to watch** get the same reading individually ("Not enough capacity: needs X hrs/week against Y proven – about N more people", "Crew must grow: booking X now, needs Y", "Keeping pace at its current rate").

### 9.4 App features for rebalancing

Live levers (sliders and inputs) with instant recalculation in the worker; scenario list (save, duplicate, rename); **side-by-side comparison** of 2–4 scenarios (finishes, lag, peak backlog, people gap, charts overlaid or as small multiples, a diff table); built-in charts: Results (planned vs rebalanced hours as columns with capacity as a line, by quarter, per hull and total), capacity scenarios, Bottlenecks bar (recent average, proven capacity, rate needed per family), Trade in detail (quarterly demand, worked at capacity, capacity, backlog), Capacity history (weekly actuals, rolling 13-week average, capacity in use), trade-family and team capacity windows; a Directions/Help page rewritten from the workbook's `Directions` sheet. Show clearly that the model is a capacity check, not a new schedule, and never starts work before its P6 date.

## 10. Application UX

- **Layout**: header (dataset switcher, upload, light/dark toggle, user menu), left **filter panel** (always visible, collapsible), centre canvas, right **inspector** (chart settings and style). Pages: Home (upload and recent definitions), Explore (chart builder), Dashboards, Reports, Checks, Insights, Rebalancing, Data (tables, team master, mappings), Templates, Settings, Help.
- **Upload**: drag and drop multiple files; auto-detect file type by sheet names and headers; show a parse report (what was read, what was skipped and why, row counts, week range, data date); run checks immediately; allow the user to fix mappings (e.g. which hulls are copies) and re-run.
- **Filter panel**: hull/project (with aliases and copy flags), department → family → team → sub-team tree, ISO week range with a brush and presets (YTD, last 4/13/26/52 weeks, quarter, custom), report week, WBS tree, status, location, resource, role, class (direct/indirect/fixed price), measure (Planned, Actual, Gap, Ratio, Cumulative), data-confidence rating, check findings ("only flagged"), numeric ranges. Faceted counts next to every value, search inside lists, include/exclude modes, filter chips, saved filter sets, "pin filter to this chart" vs global, cross-filtering from charts, and state in the URL for sharing a view.
- **Chart builder**: a guided gallery that recommends chart types for the selected fields (with the shaded-gap Planned vs Actual preset first for PvA data), drag-and-drop field wells (X, Y, series, size, colour, facet), aggregation and window options (sum, average, cumulative, rolling N, share of total, ratio of two measures), and the full inspector.
- **Dashboards**: responsive grid, drag/resize, shared filters, KPI tiles, text blocks.
- **Report builder**: page sizes (Letter, A4, 11×17/A3, landscape/portrait), margins, grid, headers/footers with fields (data date, report week, page numbers), charts, tables, KPI tiles, text with the Insights' findings; page breaks; preview identical to export.
- **Built-in templates** (shipped as definitions): per-team PvA dashboard (each team sheet), ALL TABLES totals, Project Cumulative shaded-gap S-curves, the 610–690 Review report, the Productivity Report, the TEMP Dashboard grid, Rebalancing Results, Capacity scenarios, Bottlenecks, Trade in detail, Capacity history, Teams to watch, plus a "data quality" dashboard.
- **Design**: clean typography (bundled variable font), generous spacing, subtle elevation, consistent 4/8-px spacing scale, accessible contrast (WCAG 2.2 AA), focus rings, empty and loading states, skeletons, toasts, keyboard shortcuts with a cheat sheet. Light and dark themes defined as tokens; charts adapt.

## 11. Backend (thin) and auth hook

- ASP.NET Core API that **stores definitions only**: charts, templates, dashboards, report layouts, filter sets, check-threshold profiles, rebalancing scenarios, team master edits, user preferences. Each record: id, type, name, JSON body (validated against the contract's JSON Schema and size-limited so data rows cannot be stored), owner, visibility (private / team), version history, timestamps. CRUD + list/search + duplicate + export/import as JSON.
- **Reject any payload that looks like row data** (schema + size checks) and log it.
- **Auth hook**: all endpoints require an authenticated principal via standard ASP.NET Core authentication/authorization; isolate user lookup behind an `ICurrentUser` interface; ship a **development stub** (fixed dev user, enabled only in Development) and document exactly where IT plugs in Windows Authentication, Entra ID/OIDC or another scheme. Role hook for "team admin" (can publish team templates and default profiles).
- Serve the built SPA as static files; OpenAPI document; health endpoint; structured logging; EF Core migrations; xUnit tests; Dockerfile optional.

## 12. Exports

- **PNG** (1×, 2×, 3×, transparent or theme background) and **SVG** (clean, fonts embedded or outlined) for any chart.
- **PDF**: vector, multi-page, from the report builder; fonts embedded; matches the on-screen preview.
- **PowerPoint**: one chart per slide or one report page per slide; charts as high-resolution images by default, with an option for native editable shapes where feasible; titles and notes from the chart.
- **Excel**: the currently filtered data (tidy), plus optional sheets: pivot summaries as shown, the check register with source references, and the rebalancing scenario tables; proper number formats, frozen headers, column widths.
- Every export records the dataset name, data date, filters applied and app version in the file's metadata or footer.

## 13. Quality bar and verification (do all of this)

1. **Golden tests** that load the real workbooks from `sample-data/` (skipped with a clear message if absent) and assert the values quoted in §4.2 and §9 to sensible precision, including all 62 data-confidence ratings and the full negative-pair register. Mirror them with committed synthetic fixtures so CI runs without company data.
2. **Unit tests** for every parser, the ISO week calendar (including W53 years, 2026 and 2020, year boundaries, the 2552+2601 combined report week), every check (positive and negative cases, thresholds at boundaries), every rebalancing formula, scales, layout and label collision.
3. **Property-based tests** (fast-check) for the query engine (filter then aggregate equals aggregate of filtered), the greedy rebalancer vs the LP check, and the shaded-gap crossover geometry.
4. **Visual regression** (Playwright screenshots) for every chart type and every built-in template, light and dark, at two sizes.
5. **End-to-end tests**: upload all three files → parse report → filter → build a shaded-gap chart → style it → save as template → reload against a modified upload → export PNG, SVG, PDF, PPTX and Excel → reopen exports and verify (PDF page count and text, PPTX slide count, XLSX sheets and row counts).
6. **Accessibility**: axe checks on every page; keyboard-only walkthrough of the main flow.
7. **Performance**: automated benchmarks for the budgets in §5, run in CI.
8. **Security**: no network calls carrying data (add a test that intercepts all requests during an upload-to-export run and asserts none contain row data); CSP headers; dependency audit.
9. **Backend**: xUnit tests for CRUD, validation, row-data rejection and the auth hook.
10. Coverage ≥ 90% lines on `data-engine`, `checks`, `rebalance` and `chart-engine` core.
11. Lint, type-check and all tests green. Then run a final **independent review** with a subagent that reads the code without your notes and checks it against this spec; fix what it finds.
12. Write **`VERIFICATION.md`**: every requirement in this prompt, mapped to the code and the test or screenshot that proves it, with any gaps stated plainly.

## 14. How to work (orchestration)

**Phase 0 – Research (parallel subagents, read-only).** Launch these in parallel, each writing one document under `docs/research/`:
- A: Planned vs Actual workbook – every sheet, block layout, header traps, the chart XML inventory, the Review metrics re-derived from rows, the Planned = Period Progress mapping, report-week calendar.
- B: P6 queries (Query2/Query3 and P6_Data/P6_History) – column profiles, distinct values, anomalies, project-code variants.
- C: Rebalancing workbook – trace every formula on Inputs, Results, Bottlenecks, 600 Rebalance, Trades and Capacity; confirm or correct §9 (spreading by day type, curve shapes, severity rule, rank score, share-on-other-hulls definition, first-week definition); list every golden value.
- D: Excel chart feature inventory – the complete list of Excel chart types, elements and format options, as a checklist the engine must meet (§7.2–7.3), plus the "beyond Excel" list.
- E: Export formats – how to produce vector PDF, PPTX and styled XLSX from an SVG/scene graph with the allowed libraries, in an offline browser.
Then consolidate into `docs/DATA_DICTIONARY.md`, `docs/REBALANCING_SPEC.md`, `docs/CHECKS.md`, `docs/CHART_CATALOGUE.md`, and update `docs/ASSUMPTIONS.md`.

**Phase 1 – Architecture and contracts.** Write `docs/ARCHITECTURE.md`, ADRs, and `packages/contracts` (types + JSON Schemas) before any feature code. Write `CLAUDE.md` with conventions, commands and the package map. Create a task list covering every section of this spec.

**Phase 2 – Parallel build.** Use subagents in separate git worktrees for independent streams that code against the contracts: (1) data-engine and parsers, (2) chart-engine core (spec, scales, layout, scene graph, renderers, interaction), (3) chart types and the inspector, (4) checks and insights, (5) rebalancing, (6) app shell, filter panel, builder, dashboards and reports, (7) exports, (8) C# backend. Each stream ships with its tests. Integrate often; keep the main branch green.

**Phase 3 – Integration, built-in templates, polish.** Wire everything, build every built-in template from the real data, tune the visual design in both themes, write the Help pages.

**Phase 4 – Verification.** Everything in §13, the independent review, fixes, `VERIFICATION.md`, and a short `README.md` (run, build, test, deploy, where IT plugs in auth).

Working rules:
- Keep `docs/PROGRESS.md` current (done, in progress, next, decisions) so work survives context compaction and handoffs between subagents. Re-read it after any compaction.
- Give every subagent a self-contained brief: goal, the files and docs to read, the contract it must honour, the tests it must add, and what "done" means.
- Commit in small, meaningful commits with clear messages. Never commit `sample-data/`.
- Do not invent data or numbers: every number in a built-in template, check or golden test comes from the files.
- When the real data contradicts this prompt, the data wins: fix the docs, note it in `ASSUMPTIONS.md`, and adjust tests.
- Prefer clarity over cleverness; the engines must be readable by the next developer. Document public APIs with TSDoc.
- Finish the whole scope. If something truly cannot be done (for example a native-shape PPTX for a chart type), deliver the best fallback and say so in `VERIFICATION.md`.
