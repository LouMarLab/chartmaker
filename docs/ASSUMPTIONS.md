# Assumptions and decisions taken without asking

Each entry: decision, reason, where it matters. Data-driven corrections to the spec are marked **[data]**.

1. **Workbook reading = own XLSX reader (fflate + XML scanner); writing = ExcelJS.** `cdn.sheetjs.com` is unreachable; npm `xlsx@0.18.5` has high advisories; the reachable SheetJS 0.20.3 is an unverifiable third-party republish; ExcelJS reads too slowly (4.7 s) and drops cached zeros. See ADR-0002.
2. **TypeScript 6.0.3** (not 7.x): typescript-eslint 8.x supports TypeScript < 6.1. See ADR-0001.
3. **.NET 10 LTS** for the backend (current LTS on 2026-11-30; .NET 8 left support on 2026-11-10).
4. Research documents under `docs/research/` and golden expectation files under `docs/research/golden/` contain
   **derived aggregates** (totals, ratios, ratings, cell references) from the company workbooks, which tests need;
   they contain no raw row dumps. If this is not acceptable, move `docs/research/golden/` out of the repo and point
   `CHARTMAKER_GOLDEN` at it.
5. **[data] PvA values are mapped by header label, not column position.** On sheets 610/620 the sub-block
   label `Week N` is the PSR report index (0 mismatches by label vs 85 by position); positions 42–43 hold reports
   44–45 and reports 42–43 are missing. `fact_weekly.reportIndex` comes from the label, `position` is kept, and
   ALL TABLES headers are never used (recomputed from the blocks). Matters for every week-based chart and check.
6. **[data] Planned = PSR Period Progress, Actual = PSR Period Actual** (verified on every cell). The UI keeps the
   users' labels "Planned (earned)" / "Worked". `fact_weekly` may also be built from PSR Code rows
   (`source = 'psr-raw'`).
7. **`fact_weekly.team` is the 3-digit block code** (`612`), the same meaning as P6 `Team` and PSR `Code`, so the
   `team` field binds across datasets; the sheet (`610` … `700`) is `teamSheet`; `workstream` is the block title
   as found; `subTeam` is reserved (no finer split exists in the files). The filter tree is department → family →
   team → subTeam.
8. **Report 1 (`2552 - 2601`) is keyed `2026-W01`** with `isoWeeksCovered = [2025-W52, 2026-W01]`; `dim_week`
   attaches report 1 to both weeks. X-01 compares report 1 against the sum of the two ISO weeks.
9. **Slot mode default = `workbook` (column positions)** for the PvA checks that address weeks (PVA-04/05/07/08/
   11/12). It reproduces the hidden Review exactly (all 62 ratings, 0.8767, 32.7 %, 85.8 %, 16,120 slots / 0 / 0 / 0).
   `report-index` mode (label mapping, PSR back-fill of missing reports) is available; without the back-fill it
   would turn 7 ratings into High review (internal gaps from reports 42–43), so the missing weeks are reported
   once as a sheet-level High finding (PVA-27) instead.
10. **Recent window (PVA-12) default = workbook-compatible fixed slots 40–43** (0.8767), configurable
    (`recentFrom`/`recentTo`), with `report-index` (reports 40–43 → 0.8810) and `last-n-reported` (last 4 reported
    weeks → 1.0046) modes. Research A suggested report-index as the app default; the brief asked for workbook
    parity first. Documented in CHECKS.md PVA-12.
11. **[data] The Review is a two-vintage report**: formula columns recalculate on current cells; ratings, active /
    negative pairs, sheet 0-Planned %, active teams and rationale texts are a snapshot through report 43. Golden
    tests assert formula columns from the positional computation and hard-coded columns from the snapshot
    (`*_snapshot43`); PVA-38 reports the vintage difference as Info. The S-code "Review status" column is an analyst
    judgement and is reproduced as static text, not by the rating rule.
12. **[data] "Active / nonzero pair" = Planned ≠ 0 OR Actual ≠ 0** (workbook definition), not "both present" as
    the spec's PVA preamble says. "No worked hours" (Insufficient) = total Worked ≤ 0.
13. **T.120 and T.121 stay in the default "hulls counted in capacity history" list for workbook parity**
    (Best 13-week 80,379.84) but are flagged **High** by H-08 (T.120 = ST01 and 94.7 % of S.040; T.121 = ST02) with
    the without-duplicates figure (59,861.74) shown by H-14. The user can edit the list (scenario / team master).
14. **[data] 4-digit `6x00` team codes are department-level bookings, not roll-ups**: they are added (never
    de-duplicated), belong to their family, and to no team. H-06 is Info.
15. **`isOverdue` compares calendar days** (`floor(RS) ≤ floor(DD) + 1`, 3,581 rows); the workbook's "first week"
    measure (`RF < plan start + 7`, 6.885 %) is a separate field `isFirstWeek` and is what P6-07 / RB-09 use.
16. **`floatWeeks` = Total Float Hrs ÷ the assignment's Calendar Hrs/Week** (40 when blank) in the canonical
    model; the rebalancing trade check keeps the workbook's ÷ 40 (rebalance package).
17. **Dates in fact tables are Excel serials** (fraction = time of day, null when blank), decoded by column header;
    `dim_week` and the definitions use ISO date strings. Serials keep the columnar store numeric and day
    comparisons exact.
18. **Quarter/month of an ISO week = those of its Thursday** (so a week belongs to one quarter).
19. **Project canonicalisation** follows research B §6 (prefix S/ST/T + digits; 3 digits without prefix → S;
    suffix → copy). `ST01` defaults to "alias/copy of T120" and `ST02` ↔ `T121` as a duplicate pair (content rule),
    user-overridable via `teamMaster.projectOverrides`.
20. **PVA-21 report weekday**: reports are published Tue/Wed/Thu/Fri (data), so the check accepts those weekdays
    and up to 5 days after the Sunday by default; only missing/duplicated reports are High.
21. **Spec §8.1 example sentence**: rendered from the data it reads "64%" (618 spike share 64.31 %), not "65%";
    YTD 1.64 and W40–43 0.42 match. CHECKS.md §7 uses the data value.
22. **RB status mapping**: workbook "OK" → `ok`, "Info – …" → `info`, any action sentence (red) → `high`; the
    exact workbook wording is kept as the result `summary`. RB-03 checks every row (the workbook only checks the
    first data row) but keeps its wording.
23. **Definition envelope accepts two shapes** (coordination with the backend): stored (`id`, `visibility`,
    `version`, timestamps) and export file (`format: 'chartmaker.definition'`, `formatVersion`, `exportedAt`,
    `exportedBy`, `source {id, version, ownerId}`); only `type`, `name`, `body` are required, matching
    `POST /api/definitions/import`. Bundles (`format: 'chartmaker.definitions'`) are validated per envelope.
24. **JSON Schemas are draft-07**, generated by `ts-json-schema-generator` 2.10 (supports TypeScript 6.0.3; peer
    range ≥ 5.9 < 7) from types tagged `@schemaFile <name>`, formatted with Prettier, `additionalProperties: false`
    on every object except declared index signatures (opaque refs, records). Generation is deterministic and a
    test fails when `schemas/` is stale.
25. **Placeholder refs for parallel streams**: `ChartSpecRef = { specVersion: number } & Record<string, unknown>`,
    `ThemeRef`, `StyleRef`, `ScenarioInputsRef = Record<string, unknown>` (`contracts/src/definitions/refs.ts`)
    until the chart/ and rebalance/ contract folders merge; then the aliases are pointed at the real types and
    `gen:schemas` is re-run. `src/index.ts` must gain their `export *` lines at integration.
26. **Size limits** mirror the backend defaults: 512 KB per body, 2 MB for dashboard, report **and template**
    (templates embed dashboards/reports; matches `DefinitionLimitsOptions.DefaultLargeTypes`).
27. **`looksLikeRowData` mirrors the backend `RowDataGuard` rule for rule** (same rule ids and defaults:
    > 500 same-key objects, > 1,000 objects, > 500 equal-length arrays, > 5,000 numbers or strings, > 2,500
    same-shape objects per document, > 50 record-like objects with raw dataset column names, depth > 64).
28. **Client validation uses Ajv 8 compiled at run time** (lazy, cached). Ajv compiles validators with
    `new Function`; if the production CSP forbids `unsafe-eval`, switch `validateDefinition` to Ajv standalone code
    generated at `gen:schemas` time (follow-up; the backend validates every save regardless).
29. **Check ids beyond the spec**: PVA-27…38 (research A §10), P6-22…31, H-08…14, X-06 (research B §10), giving
    101 checks. H-04 includes the exact-duplicate copy detection (B's "H-04b"); the Yard Total identity is part of
    PVA-18; generalised spike detection is part of PVA-04.
30. **Contract names chosen to avoid `export *` collisions with the parallel contract folders**: the check
    severity type is `CheckSeverity` / `CheckSeverityOrOk` (rebalance/ exports its own bottleneck `Severity`), the
    field value type is `SemanticFieldType` and the query sort key `QuerySortSpec` (chart/ exports `FieldType` and
    `SortSpec`). Checked against `main` (rebalance) and the chart-contracts branch on 2026-11-30.
31. **Rebalancing – duplicate priorities block the plan** (`plan = null` with a Fix data check) instead of reproducing the
   workbook's double count. See docs/REBALANCING_SPEC.md §8.
32. **Rebalancing – unscheduled hours are reported plainly.** The greedy fill equals the workbook's LP optimum only when
   all hours fit in 12 quarters; otherwise the plan status says how many hours are not scheduled instead of "optimal".
33. **Rebalancing – more than three hulls** use objective weight n + 1 − priority (generalising the workbook's 3-hull weights).
34. **Rebalancing – divide-by-zero guards:** finish before start → zero-duration row (hours land on the start day);
   a quarter with 0 working weeks is skipped. Hours dated before quarter 1 are dropped as in the workbook and flagged
   by data check 6.
35. **Rebalancing – `BottleneckRow.tradeIndex`** indexes the trades table without the workbook's blank family rows; the
   rank-score tie-break uses the workbook row number so ranks match.
36. **Paired duplicate counted hulls** (ST02 ↔ T.121, both in the workbook's counted list) point at each other via
   `duplicateOf`; ST01 → T.120 is marked a copy. Capacity keeps the workbook's counted list (parity); H-08 flags the
   double count as High.
37. **`fact_weekly` omits empty Planned/Actual pairs after a sheet's last reported week**; leading and inner blanks are
   kept (they matter for PVA-07/08). The positional "workbook view" used by the Review-compatible checks is rebuilt from
   `structure.pva` blocks, so slot counts (16,120) are unaffected.
38. **PSR categories `C6D` / `C6I`** keep the Direct and Indirect production subtrees apart (both carry Category No 6);
   derived rows of groups 74/75 have no Group row and hang directly under category 7.
39. **One Rebalancing workbook upload = one dataset** (assignments + history + Inputs); a Queries export = two datasets.
   Consumers select bundles by the tables they carry, not by `kind`.
40. **Default "calm" palette adjusted for WCAG 2.2 SC 1.4.11 (non-text contrast ≥ 3:1).** Four light-mode colours were
   darkened in HCL keeping hue: #f47230→#ee6d2b, #00b894→#00a784, #f2a600→#ca8400, #ee7fac→#dc6f9c. Dark-mode steps
   already cleared 3:1 on #191919. Okabe–Ito and the Office palettes are kept as published (their yellows/greys are below
   3:1 on white); the palette editor warns when they are chosen. Test: chart-engine/test/palette-contrast.test.ts.
41. **Productivity Report Section I areas** (the workbook sheet has labels only): Section Block Assembly = teams 641, 643
   (Section Assembly G0 / Welding G0); Shop Outfitting = PSR group 66 (661–669); Grand Block Assembly = 642, 644–648 (GB
   assembly and welding); Shop Painting = 671 Paint Hall. "Output" is earned hours (Planned = Period Progress) because
   no upload carries physical output. Section II's ratio axis is capped at 3 (a display choice) so the W14/W36 spike
   postings do not flatten the other weeks.
42. **TEMP Dashboard layout errors are fixed, data quirks kept** (docs/TEMPLATES.md §6): all S-code cells filled, 630
   band shows 630, the empty "Cumu" row shows all sheets; no S036 column, as in the workbook.
43. **Template charts name their data source in `ChartSpec.options.dataSource`** (an app plugin key the engine ignores;
   `ChartOptions` allows extra keys), so built-in templates fit the existing contracts without schema changes.
44. **Organisation tree sub-team level is data-driven** (review m1): the filter tree is department → family → team →
   sub-team, with sub-teams taken from the `subTeam` field. None of the current files has a split finer than the
   three-digit team code (the PvA block *is* the team), so every team is a leaf today; the level appears as soon as a
   source fills `subTeam`.
45. **PVA-12 keeps the workbook-compatible recent window by default** (review m6): fixed report slots 40–43 as in the
   workbook Review; the Checks page offers "Last 4 reported weeks" (`recentMode = last-n-reported`, n = 4) as a
   one-click session override, documented in Help.
46. **Chart findings badge scope** (review m2): a chart counts the findings of the check groups that read its table
   (weekly/PSR → PVA, assignments → P6/RB/X, history → H), narrowed to the teams its filters select.
47. **Measure filter rule** (review M3): it drives charts that plot only weekly Planned/Actual/Gap/Ratio measures; other
   charts ignore it; saved specs keep their fields (Help → Working with charts).
48. **PVA-33 expects 36 unnamed-series charts, not 35** (data wins): research A's inventory has the 35 K4 charts of
   630–690 *and* the sheet-700 weekly chart without a series name (`pva-chart-inventory.csv`); the check reports
   both. One-cell anchors are recorded by their top-left cell (the research converted the frame size to an end cell
   with the sheet's column widths; the audit needs only the start row).

## QA 2026-12-02 – stream A

49. **Check scope (CM-05).** Checks read, per slot – Planned vs Actual workbook, PSR long table, P6 data – one upload:
   the one the user picks on the Checks page, else the one with the newest data date; at an equal data date the
   Rebalancing workbook wins over the raw P6 pull it was built on, then the later upload. A P6 upload is a unit (a
   Queries export's two datasets together). Uploads of a slot with the same content (`kind` + `contentHash` of every
   dataset) count once. The distinct upload just before the current one is passed as "previous" and read only by the
   between-upload checks (P6-26…28, H-09/10, X-05, X-07), so an earlier pull is never counted twice. The header's
   dataset picker no longer changes the register (it still picks the dataset for the live Review and rebalancing).
   Why per slot and not per dataset kind: the Rebalancing workbook and the Queries export are different kinds but the
   same P6 data; checking both doubled every P6/H finding (1,562 findings) and every P6 insight. On the sample the
   register is now the workbook's (756 findings, 51 High, before X-07) plus the comparison findings, whatever the
   upload order. Data wins over the QA log's guess: the between-upload checks were "not enough data" because only one
   P6 upload was in scope, not because the dates are equal.
50. **Between-upload order.** `chronological` sorts by data date, then a raw P6 pull before a Rebalancing workbook at an
   equal date, then upload time (was upload time only). Two uploads of one kind with one data date and different
   content are still ordered by upload time; X-07 flags them.
51. **X-07 "Same data date, different content" (CM-04)** replaces the summary "same data date" part of X-04 (X-04 is
   now data date vs PSR report week only). Tolerance 0.01 h: with X-05's 0.5 h one 0.5 h Remaining and one 0.5 h
   Budget change are missed. Real files (Query2 = A, P6_Data = B): 6 only in Query2, 38 only in P6_Data, of 18,522
   common 498 Remaining / 357 Budget / 73 Status / 2 Actual differ, Remaining 2,564,646.93 vs 2,478,918.89 h – the QA
   log's numbers exactly. History (Query3 vs P6_History): 159 / 831 one-sided rows because the two pulls cover
   different week windows. X-05's documented "Budget 357 / Remaining 498" were any-difference counts; at its 0.5 h
   tolerance the data gives 356 / 497 (CHECKS.md corrected).
52. **"Not run" (CM-03).** The status value stays `not-enough-data` (a rename would touch every consumer and saved
   exports for no gain); `CheckResult.notRunReason` carries the plain reason. The app shows a grey "Not run" badge,
   "Checks run: N of M", lists the not-run checks with the dataset kinds they read; the register export writes "Not
   run" with no severity; the data-quality register summarises them in one row; a chart whose checks did not run shows
   "Checks not run" instead of nothing.
53. **Aggregate evidence (CM-18).** A finding without source cells shows its numbers, the rule with the thresholds
   filled in, the datasets read, the check totals and the largest other findings of the same check; the "Show
   source" button is not rendered for it (no disabled button with a long accessible name).
54. **Show me tables (CM-14).** Screen tables show 100 rows per page with "Rows a–b of n"; printed report tables keep
   every row. A preset's `sort` transform orders the worker query; H-08's table is sorted by ISO week, team, project.
55. **Insights (CM-24).** RB-08 is right to report 0 (hours not scheduled within 12 quarters = 0 on the sample, as in
   the workbook). INS-BOTTLENECK and INS-WATCH never read RB-08: they come from the rebalancing model's Bottlenecks and
   Teams to watch tables, so they now cite that (`Insight.derivedFrom`, empty `sourceCheckIds`). Next steps name the
   insight's entity and numbers (the Bottlenecks "what to do" text for a family); the shared confirm / fix / prevent
   texts are attached by cause and shown once per cause.
56. **Duplicate detection uses the existing `DatasetMeta.contentHash`** (FNV-1a over the canonical rows, computed by
   the data engine), not a hash of the file bytes: a re-saved file with identical rows is a duplicate; two different
   files with the same rows are too. No new field was added.
57. **Rebalancing follows the check scope (integration of A and C).** After an upload, a removal or a change of the
   P6 upload on the Checks page, the active P6 source (what Rebalancing and the live model read) is set to the P6
   upload the checks cover, so the page's data warnings (H-08 etc.) and its figures come from the same upload. The
   header's dataset picker can still point the model at another P6 upload; the page then says that the data checks
   cover a different upload and its warnings are not shown, instead of implying there are none.
58. **Uploaded data does not survive a reload.** QA §1 lists "datasets survive a page reload" as working; in the
   build they live only in the worker's memory and a full reload clears them (checked in Chromium – an in-app route
   change keeps them, which is probably what was seen). The wording now says so (A-80). Persisting uploads in the
   browser (IndexedDB) was not added: it needs a retention and clearing design for company data first.

## QA 2026-12-02 – stream B

60. **[data] Growth vs budget is hours-weighted** (CM-01): as a measure, `growthPct` = Σ (EAC − budget) ÷ Σ budget
    = Σ EAC ÷ Σ budget − 1 over the group, over **all** rows of the group (rows with budget 0 add their EAC to the
    numerator). The QA log's values come out of the raw Query2 rows this way: team 613 = +25.4 %, team 632 EAC −
    budget = +16,908 h (golden test; synthetic twin on `p6-queries.xlsx`). Team 607 has 148 budget hours against
    22,341 EAC hours and shows +14,995 %; that is the data, not a rounding artefact. Any simple aggregate of a ratio
    field (`growthPct`, `ratio`, `hoursPerActivity`) is computed as the ratio of sums by the data engine, so saved
    charts with "Avg of growth" now show the weighted value. The per-row value stays in the store for filters.
61. **VAC in hours is offered as "Growth vs budget (hours)" = EAC − budget** (`growthHrs`, positive = overrun), the
    sign the QA log uses; the existing `vac` field (budget − EAC, the textbook VAC sign) is kept unchanged.
62. **Ratio measures format as `#,##0.#%`** (0.4 → 40 %, 0.254 → 25.4 %); Planned/Worked ratios keep `0.00`; hours
    `#,##0`. The format follows the first Y measure's unit; a second unit gets the secondary axis's format.
63. **Mixed units** (CM-22): Column, Stacked column, Line, Area and Column + line put measures whose unit differs from
    the first Y measure on the secondary axis automatically (as a line on column charts). Other families (Bar,
    scatter, heatmap …) keep one axis and show a warning with "Move to secondary axis" (switches to Column + line).
64. **Week axes are gap-filled** (CM-12): an ISO-week X field is grouped densely between the first and last week with
    data, so the 4 weeks Query3 lacks (2023-W51, 2024-W52, 2026-W04, 2026-W28) are empty points: lines break there
    (Excel "show empty cells as gaps", the engine default), and a note under the chart names them. The inspector's
    Chart → "Show empty cells as" (gap / zero / connect) changes the drawing and the note's wording. Tables, KPI
    tiles and part-of-whole charts are not gap-filled.
65. **Department-level codes are left out of team charts by default** (CM-15): on P6 tables (`fact_assignment`,
    `fact_history`), a chart with Team on an axis, series, colour or facet excludes `isDepartmentCode` rows (the 7
    codes 6100 … 6900 in Query2, 37 rows); Explore names the codes and rows and offers "Include them" (also a
    checkbox under Chart → Categories). Totals of such charts are therefore team-only; KPI tiles and the other pages
    are not affected. Text axes sort numeric-aware everywhere in the query layer (607 < 611 < 755 < 6100).
66. **High-cardinality defaults** (CM-16): part-of-whole charts (pie, donut, pie/bar of pie, treemap, sunburst,
    funnel) default to Top 15 + "Other" when they have more than 20 categories, and hide zero/blank categories;
    bars and columns keep every category (the horizontal bar grows 18 px per category and scrolls inside the frame
    above 560 px) – Top N is a per-chart choice there. The float-review preset opens as a ranked bar (largest first)
    with zero teams hidden. The data engine's `TopNSpec.onlyAbove` carries the "above 20" rule; folding into Other is
    not reported as truncation.
67. **Chart titles are automatic until typed** (CM-13): a new chart or preset title follows the chart type, wells,
    window and grain ("Remaining hours by Team"); typing a title fixes it (a reset button restores the automatic one).
    Charts saved before this change load with a fixed title. Presets whose fields the active dataset lacks are disabled
    in the preset list with the missing fields; Query3 opens on "Actual hours by week (P6 history)".
68. **Pie and Donut are separate chart types** (CM-06): `pie` draws with the pie plugin, `donut` with the doughnut
    plugin; charts saved with the old shared value (builder type `pie` drawn as a doughnut) reload as Donut.

## QA 2026-12-02 – stream C

Rebalancing page and `packages/rebalance` (QA log `docs/qa/2026-12-02-stakeholder-qa.md`: CM-02, CM-11, CM-17,
CM-19, CM-21). Figures below were computed on the real files and asserted by the env-gated golden test
`apps/web/src/worker/rebalanceSensitivity.test.ts` (synthetic twin in the same file and in
`packages/rebalance/src/sensitivity.test.ts`).

- **A-70 [data] "Capacity excluding duplicate hulls" drops T.120 and T.121, not ST02.** The hulls come from check
  H-08's pairs (`a` duplicates `b`), not from a hard-coded list: a duplicate is left out of the counted list while it
  and its original are both counted in the scenario's own list. On the files H-08 names T.120 as the copy of S.040
  (94.68 %) and T.121 as the copy of ST02 (100 %), so T.120 and T.121 go; ST02 stays (dropping both halves of a pair
  would remove real hours; the pair holds 31 h in all, under 2.4 hrs/week on any 13-week average). QA's "about
  59,860 − 4,000 ≈ 55,860 h/wk" is confirmed: Best 13-week 59,861.74, **in use 55,861.74 hrs/week, 1,396.54 people**
  (−26.9 %, 513 fewer people-equivalents than 1,909.50), finish per hull and Q1 2028 unchanged, longest lag 1, **peak
  backlog 552,216.73 h** (vs 208,199.52). Cross-checked with `tools/research/C/rebalance_ref.py` run with T.120/T.121
  removed from the counted list (identical). The row uses the basis in use (factor and reservation applied) and is
  not shown for a Manual capacity (used as typed). The main plan keeps the workbook's counted list (parity); the
  sensitivity row and the inline H-08 warnings make the double counting visible instead of silently changing it.
- **A-71 Recent 26-week vs best 13-week** (QA improvement idea 6) uses the existing Capacity-scenario rows, now with
  people-equivalent and the overall rebalanced finish: Recent 32,461.58 hrs/week (811.54 people), finish Q2 2028,
  lag 3, peak backlog 1,133,961.00; Best = in use 76,379.84 (1,909.50 people), Q1 2028, peak 208,199.52. No separate
  "recent excluding duplicates" row: T.120 has no hours in the last 26 weeks (H-14: Recent unchanged at 36,461.58).
- **A-72 Which check findings the Rebalancing page shows.** Read-only from the session's check run
  (`useSession().checks`), limited to the datasets of the upload the model runs on: checks H-04, H-08, H-14 and every
  RB-xx. **High** findings are the "data warnings that affect capacity" counted in the banner ("Plan OK on the current
  assumptions – 2 data warnings affect capacity"); Review findings are listed folded ("51 more findings to review
  (H-08 × 13, H-04 × 31, H-14 × 7)"); Info findings are not repeated (RB-12 is Info on these files and stays in the
  Data checks tab with its workbook status). The banner never says "Data checks: OK" while High or Review findings
  exist; it then says "Data checks: 2 High findings affect capacity, 51 items to review; the model's own 12 checks:
  OK – 3 item(s) for information below". On the real files the two High findings are H-08 T.120 ~ S.040 and
  T.121 ~ ST02.
- **A-73 Lever bounds** (docs/REBALANCING_SPEC.md §3): margin, floor and cap 0–100 %; capacity factor 10–300 %;
  reserved 0–100,000 hrs/wk; manual 0–500,000 hrs/wk; standard hours 10–80; Bell σ 0.05–1. Out-of-range values are
  kept as typed and flagged; the page does not run the model on them and hides the results ("Out of range – 1 lever
  value outside the allowed range; the model was not recalculated."). An empty number field no longer stores 0. Manual
  capacity and Bell σ are checked only when they are used. The saved-definition JSON Schema is unchanged (wider), so
  stored scenarios still load and are flagged instead of rejected; saving an out-of-range scenario is not blocked.
- **A-74 Duplicate-priority wording.** The plan status (app text) now reads "Priorities clash – use each priority 1,
  2, 3 once; …" with a "Fix the priorities" button that focuses the first clashing Priority select; the Data checks
  tab shows check 7 as "Fix the priorities under Levers". Check RB-07 keeps the workbook's verbatim "Fix on Inputs" in
  the check register (golden parity). The Priority selects are named "Priority for S.040" etc. (CM-19).
- **A-75 Scope of "Remaining in P6"** (CM-21): the figure is 600-series teams on the modelled hulls. The page shows
  "600-series teams only · excludes 315,068 h in 7xx teams" with the all-team total (2,478,919 h) and the model's
  2,163,851 h, computed from the data (`summary.scope`; the "7xx" comes from the teams' first digit). Wording
  "600-series teams" matches stream D's KPI scope label.
- **A-76 Rebalancing layout** (CM-17) uses container queries on the page's own width (panes change it, the window
  does not): below 980 px the levers stack above the results and scroll inside their card (max 30 rem); the status
  banner, data warnings and Export button sit above both; result tabs wrap instead of truncating; the project table
  scrolls inside the levers card. Verified at 1206 px with both panes open (558 px page: no truncated tab, no page
  overflow) and at 1800 px (two columns).

## QA 2026-12-02 – stream D

Home, upload, Data, Dashboards, Reports, definitions toolbar and the app shell (QA log CM-07, CM-08, CM-09, CM-10,
CM-17, CM-20, CM-21, CM-23, CM-25, CM-26, improvement idea 10 / §4 "Backend down"). Row counts below were read from
the real files with the data engine (aggregates only).

- **A-80 [data] Uploaded data does not survive a reload** (CM-23). The QA log lists "datasets survive a page reload"
  as working, but the datasets live only in the analysis worker's memory (nothing is written to IndexedDB, OPFS or
  any storage; only *definitions* use IndexedDB in local mode). Verified in Chromium: upload the Queries export,
  reload → "No data loaded". The QA observation was most likely in-app navigation (hash routes keep the worker). The
  wording is therefore made accurate rather than changed to "this device": "Data stays in this browser tab: it is
  never uploaded to a server and is not saved – reloading or closing the tab clears it (or use Remove on Home)"
  (upload report, Data page, Home drop zone, Settings). No persistence was added (out of scope; it would need a
  retention/clear-data design).
- **A-81 Files vs datasets in the upload report** (CM-08): files = files in the upload (a Queries export is one file
  giving two datasets): "2 datasets loaded from 1 file", "1 dataset loaded from 2 files; 1 file not recognised".
- **A-82 Duplicate uploads** (CM-09) are detected by a hash of the file's **bytes**, computed in the browser before
  parsing (SHA-256 through Web Crypto; 64-bit FNV-1a where Web Crypto is missing, e.g. plain-HTTP intranet hosts).
  This is a separate, UI-side hash per upload unit (`fileHashes` in the session store), not `DatasetMeta.contentHash`
  (the data engine's per-dataset fingerprint of the canonical rows, which stream A uses for check de-duplication);
  the same file under another name is a duplicate, a re-export with identical rows but different bytes is not.
  Replace removes the *most recent* loaded copy of that file and reads the file again; Keep both adds a copy; Cancel
  skips the duplicate files only (other files in the same upload load either way). Identical files within one upload
  are read once. Dataset pickers label each dataset "name · uploaded HH:MM:SS" (the reader's "(file name)" suffix is
  dropped there and kept in the `title` tooltip with kind and full upload date-time).
- **A-83 Remove has Undo, not a confirm** (CM-09): Remove acts at once; the worker parks the parsed dataset
  (`DataEngine.parkDatasetSync`) and the toast's Undo restores it at its former position without re-parsing for
  10 s; then it is discarded.
- **A-84 [data] "Rows" on Home = fact rows read from the sheets** (CM-10): Σ of `fact_weekly`, `fact_psr`,
  `fact_assignment`, `fact_history`; dimension rows (teams, projects, weeks, WBS) are shown apart ("+ n dim.") and
  itemised in the tooltip; the Rebalancing `Inputs` marker is not a row. On the real files: Query2 18,528 (+ 4,840
  dimension rows; was shown as 23,368), Query3 26,823 (+ 290), Rebalancing workbook 46,055 = P6_Data 18,560 +
  P6_History 27,495 (+ 4,910; was 50,966). For the PvA workbook the fact rows are the unpivoted weekly cells plus the
  PSR long table, not the raw sheet rows.
- **A-85 Data page table** (CM-23): all rows of the chosen dataset's fact table come to the tab's UI thread (still
  in the browser) for client-side paging (100 rows per page), natural sort per column (blanks last) and search over
  the formatted cells; the dataset id is shown once above the table, not as a column.
- **A-86 Pane auto-collapse** (CM-17): the canvas keeps at least 720 px; panes are 300 px docked, 48 px as a rail.
  The inspector collapses first (both panes dock from a 1,320-px workspace), then the filter pane
  (from < 1068 px). A collapsed pane opened with its toggle or `[` / `]` is an **overlay drawer** over the canvas
  (Escape or the toggle closes it; it stays open while you work on the canvas so the inspector can follow the
  selection). An explicit collapse is remembered per viewer (localStorage, same keys as before); opening the pane
  returns it to automatic. The old CSS rule that forced the inspector to 48 px below 1100 px (leaving its content
  overflowing) is gone. At 1206 px the canvas is now 858 px (was ~606 px); at 900 px, 804 px. Explore's chart
  settings live in the inspector, so at 1206 px they open as a drawer.
- **A-87 Dashboard breakpoints follow the grid's own width** (CM-17), not the window: a tile keeps its saved
  position while it is at least its minimum width (charts and findings 220 px, text 160 px, KPIs and KPI-type charts
  120 px); otherwise narrow tiles widen to that minimum and all tiles flow densely in reading order; below 332 px,
  one column. A 12-column layout of half-width tiles stays two-up at a ~527-px grid (575-px canvas). The stored
  `layout.breakpoints` (`{'860': 1}`) is no longer read (kept in saved definitions; harmless).
- **A-88 KPI values fit their tile** (CM-07): font size follows the tile (max 40 px, min 16 px, estimate 0.6 em per
  character, refined by a ResizeObserver); below 16 px the value switches to compact notation with three significant
  digits ("2.48 M", "208 k"); the exact value stays in the tooltip and as screen-reader text; the tile never scrolls.
  Percentages and text values are never abbreviated. Report exports keep the full formatted value.
- **A-89 KPI scope caption** (CM-21): each KPI tile says which teams it covers, from the filters in effect (panel,
  dashboard and the KPI's own): "All teams", "600-series teams" (the kept teams are exactly those whose code starts
  with "6", the rebalancing model's rule; department-level codes are ignored), "Team 612" / "Teams 610, 612", "n of m
  600-series teams", plus "· hull is S040" or "· n more filters"; the tooltip lists every filter. Wording matches the
  Rebalancing page (A-75). Template KPIs that show rebalancing results (already 600-series) carry no caption.
- **A-90 Tile headers** (CM-20): the title takes up to two lines and has priority; the findings badge in a tile shows
  the count only (full "n findings for …" as its accessible name and tooltip); charts in tiles and report items do
  not draw their own title (it stays the accessible title of the SVG), and a KPI chart does not repeat a label equal
  to the tile title.
- **A-91 Report preview at print size** (CM-25): the preview drew charts at the preview's pixel size (≈ 58 % of the
  printed size at zoom 2.2), so dense charts (pie of pie with 80 teams) gave the box to the legend and showed an
  empty plot, and the PDF/PowerPoint export reused that scene. Charts are now compiled at the item's printed size
  (pt × 96/72, as the exporters expect) and CSS-scaled into the preview. `{reportWeek}` = the PSR report index of the
  Planned vs Actual data in scope (as before); without PvA data, the ISO week of the data date (P6 2026-11-15 →
  "2026-W46"), else the last data week; when unknown the label is hidden ("Report week –" is dropped).
- **A-92 Definitions toolbar** (CM-26): fixed-width picker (200 px, full name in the tooltip), then Save (reserved
  space for the "*" dirty mark), Undo, Redo, New, Duplicate, Rename, and Delete last with extra space before it.
  Save's accessible name is "Save" or "Save (unsaved changes)".
- **A-93 Backend down** (improvement 10): the start-up choice between server and local store is unchanged (no
  automatic switch mid-session, so saves never split between stores). When the server stops answering later
  (network error, timeout, non-API answer, 5xx) the shell shows "Definitions server unavailable … your open work
  stays in this tab, unsaved" with "Retry connection"; the next successful call clears it. A failed save, rename or
  delete shows an error toast with **Retry**; the document stays open and dirty. 4xx answers (validation, conflict,
  permission) keep their specific messages. In local mode the save toast adds "Saved locally in this browser – the
  server is unavailable."

## Product-owner decisions of 2026-12-02

The owner answered the open questions of the QA response and of the follow-up round (`docs/qa/2026-12-02-response.md`):

1. **Uploaded data is not kept.** It lives in the tab's memory only and is lost when the tab is closed or reloaded;
   nothing is saved to a database for now. Implemented and tested as A-108 (settles A-58 and A-80).
2. **The Rebalancing plan matches the Excel *Results* sheet** for now: the main plan keeps counting the workbook's hull
   list as typed, including the duplicate hulls T.120 / T.121; the double counting stays visible as the H-08 High
   warning and the "Excluding duplicate hulls" capacity row (A-70…A-72 confirmed, no code change).
3. **Department-level codes are kept by default** in team charts on P6 tables, with "Leave them out" available
   (A-100, supersedes A-65's default).

4. **Picture fills stay in the tab** (decided after the follow-up round; **A-150**, supersedes A-142's storage). A
   picture chosen for a fill lives in the tab's memory only. On screen and in every export (PNG, SVG, PDF, PowerPoint;
   the Excel exports carry data, not chart pictures) the chart uses it. Whatever leaves the tab's memory – a saved
   chart, dashboard, template, report or chart style (backend or this browser's local store), a definition export
   file, a share link – keeps the fill's settings and a `ref` (`pic-<hash>-<length>` of the picture) but never the
   picture: `apps/web/src/state/tabPictures.ts` strips it, the definitions client wrapper (`keepPicturesInTab`) applies
   that to every call and puts the picture back on results while the tab still has it, so a chart saved and reopened
   in the same tab keeps its picture. After a reload or in another tab the fill draws neutral grey and the chart says
   "pictures stay in the browser tab that chose them … choose the picture again"; the inspector says the same. Both
   definition validators refuse a body that still embeds a picture (kind `picture`: a picture fill with `src` or any
   `data:image/…` string): `findEmbeddedPictures` in contracts (local store and client checks) and `PictureGuard` in
   the backend (422, logged with the path only). Links decoded from a URL drop any picture they carry. Tests:
   `tabPictures.test.ts`, `contracts/test/pictures.test.ts`, the backend's
   `EmbeddedPicturesAreRejectedAndPictureSettingsWithoutTheImageAreAccepted`, inspector "a picture fill without its
   picture …", e2e `pictures.spec.ts` (all exports with the picture; nothing stored; link without it).

Libraries for true 3-D and picture fills were allowed if open source and commercially viable. None was needed:
the 3-D projection and the textures are in-house (ADR-0006, A-121, A-141), so no dependency was added for them.

## Leftovers 2026-12-02 – stream E

Explore, Home and storage (QA improvement ideas 3, 5 and 8, catalogue rows BX-55 and CU-35, and two product-owner
decisions of 2026-12-02). Figures were computed on the real files and are asserted by the env-gated golden test
`apps/web/src/explore/deptCodes.golden.test.ts` (synthetic twin in the same file).

- **A-100 [data] Department-level codes are included by default** (product owner, 2026-12-02; **supersedes the
  default of A-65**). Team charts on P6 tables (`fact_assignment`, `fact_history`) now keep the 4-digit codes
  6100 … 6900; the note under the chart reads "Includes 7 department-level codes (6100, …; 37 rows) – bookings on a
  department, not a team" with a **Leave them out** button, and Chart → Categories → "Include department-level codes"
  is ticked by default. On Query2 the float-review team chart therefore totals 2,564,646.93 h (every assignment, the
  KPI's figure) by default and 2,497,064 h team-only when they are left out (golden). The spec flag is now
  `excludeDeptCodes` (`ChartAppMeta.excludeDeptCodes`, JSON Schemas regenerated); charts saved with the old
  `includeDeptCodes: true` keep including them, and charts saved before with neither flag now include them too (the
  new default). Natural sort (607 < 611 < 755 < 6100) is unchanged, so the codes sit after the 3-digit teams.
- **A-101 Share link format** (QA improvement 8). "Copy link" writes `<page>#/explore?chart=<c>&f=<filters>`. `c`
  is `1z` + base64url of `deflate-raw(JSON)` (the browser's `CompressionStream`), or `1j` + base64url of the JSON
  where `CompressionStream` is missing; the leading digit is the format version (a newer one says "made by a newer
  version of Chartmaker", an older one "an old format that is no longer supported"). The JSON is
  `{ v: 1, s: ChartSpec, k: DatasetKind[] }`: the chart exactly as a saved chart definition stores it (type, wells,
  measures and aggregation, window, time grain, Top-N, hide-empty, department codes, gap mode, table sort, tooltip
  fields, inspector formatting, title) plus the kinds of the dataset it was built on. `f` is the existing filter
  parameter (global, Explore-pinned and cross-filter clauses, measure selection) **without** `datasetIds` (they name
  uploads in the sender's tab). Nothing else goes in: no rows and no values computed from them. Category values in
  filters (team codes, hulls) and in per-point formatting are configuration, as they already were in `f`. The preset
  id is not carried (it is not part of a saved chart either). Decoding checks the version, the base64url alphabet,
  the JSON and the spec's shape (and `fromChartSpec`) before anything is applied; the browser never compiles JSON
  Schemas (A-28), so the check is hand-written.
- **A-102 Opening a link.** The decoded chart waits in memory until a *compatible* dataset is loaded: one whose
  analysed table (`tableForKind`) is the chart's table – the active dataset when it fits, else the newest upload of
  the link's kinds, else the newest that fits. Until then Explore shows "Load a P6 assignments (Query2) or
  Rebalancing workbook file to see this chart" (the kinds come from the table) with Upload and "Discard the link";
  the `chart` parameter stays in the address bar, so a reload while waiting keeps the link. When a compatible upload
  arrives it becomes the active dataset, the chart is loaded (clean, no undo history), the parameter is removed and
  "Shared chart opened" is shown. A damaged, cut, unknown-version or non-chart link shows "Could not open the chart
  link: …" (toast and an inline message) and changes nothing. Dashboard chart tiles offer "Copy link to this chart"
  for Explore charts (inline or saved), with the dashboard's filters and the tile's pinned filters as Explore's;
  template charts (model or template data source) get a message instead, since Explore cannot open them.
- **A-103 Long links and the clipboard.** A link longer than 8,000 characters is still copied, with the warning
  "Link copied – but it is long (n characters): some mail and chat tools cut links above about 8,000". Typical links
  are far shorter (the e2e asserts < 8,000 for a formatted, filtered, sorted table on the real Queries export).
  Without clipboard access (plain-HTTP hosts, denied permission) a dialog shows the link selected for copying.
- **A-104 Chart-type gating** (QA improvement 3). A type is disabled in the picker, with "(needs …)" in its label
  and tooltip, only when **no** choice of wells could draw it from the active dataset's fields on its table: the
  engine plugin's required channels give the need – Y measures (`count`, e.g. 2 for the shaded gap, variance,
  dumbbell, cumulative gap columns), Size (bubble), a numeric X (scatter, bubble: "needs two numeric measures" /
  "three"), a date X (calendar heatmap) and a second category in Series (heatmap, contour, marimekko, slope,
  severity heatmap). On the four canonical tables nothing the builder can draw is disabled (asserted). Gantt, stock,
  treemap, sunburst and map are listed disabled with their reason (start / finish date wells, OHLC values, hierarchy
  well, no geographic fields); they are not drawable from Explore's wells. A type the dataset supports but the
  current wells do not fill stays enabled; the canvas then says what is missing per well ("Scatter needs more
  fields: X axis – a numeric measure.").
- **A-105 Table sort and Export table** (BX-55). A header click cycles ascending → descending → data order (▲ / ▼ in
  the header, `aria-sort` on the sorted header only); numbers by value, text numeric-aware and case-insensitive,
  booleans false < true, blanks last in both directions, ties keep their order; subtotal groups sort within. A "Sort
  table" select above the table is the keyboard alternative (the SVG headers are not focusable). In Explore the
  sort is part of the chart (`options.table.sort`, saved, undoable, shared by links); on dashboard tiles and in
  template (HTML) tables it is a view state that is not saved into the dashboard. Every chart menu (tile menu and
  Explore's Export) offers **Table (CSV)** and **Table (Excel)**: a table visual exports its columns in the current
  sort; any other chart exports the data table it plots. CSV is RFC 4180 with a UTF-8 BOM, CRLF lines, raw numbers
  (dot decimal, no grouping) and a `'` before text that a spreadsheet would run as a formula; a CSV cannot carry
  metadata, so the provenance is in the Excel file's "Export info" sheet only.
- **A-106 Named chart styles** (CU-35). "Save as chart style" stores a `style` definition `{ style, formatting }`
  through the definitions backend: `style` is the chart's `ChartStyleSpec`; `formatting` (new optional
  `StyleDefinitionBody.formatting`, schema regenerated, validated by the backend like any body) is the inspector's
  patch reduced to formatting – titles without their text, axes without title text or fixed bounds, legend, data
  labels, data table, lines, empty-cell mode, family options without the data source or table columns / sort, and
  series formats **in drawing order** without the field they were bound to. Fields, encodings, transforms, filters,
  sorts, per-point overrides (they name categories), annotations and reference lines (they name values), tooltip
  fields and accessibility text are never kept. "Apply chart style" replaces the chart style and lays the formatting
  over the chart's own (titles keep their text, fields and data stay) in one undoable step. A save while the server
  is down fails with "Could not save the chart style – server unavailable" and **Retry** (no silent local fallback
  mid-session, as A-93); if the list of styles cannot be loaded the menu offers "Could not load the styles – Retry".
- **A-107 Scope on every chart** (QA improvement 5, extends A-89). Under each chart on screen – Explore, dashboard
  tiles, Show me – a one-line caption names the upload(s) read, the team scope (All teams / 600-series teams /
  Team 612 / "Department-level code 6100" when only such a code is picked) and the hull, week and
  department-code filters in a few words ("hull S040", "weeks 2026-W05–2026-W45", "without department-level
  codes"); other filters are counted, and the tooltip lists every filter. Model charts say what the model covers
  (rebalancing model: 600-series teams on the modelled hulls; check register: the checked uploads; live Review:
  teams 610–690), which also gives rebalancing KPI-type template charts a caption (not-done item 10 of the QA
  response). Home's dataset table has a **Scope** column with the same label under the current filters and the
  weeks each dataset covers. Printed report items carry no caption, so the preview stays identical to the PDF (whose
  footer carries the filters); the caption is not drawn into the chart scene, so image / PowerPoint exports carry
  the filters in their provenance metadata only.
- **A-108 [data] No keeping of uploaded data** (product owner, 2026-12-02; **settles A-58 and A-80**). Uploaded data
  is lost when the tab is closed or reloaded, and nothing is saved to a database or the browser. Audit of the code:
  the only browser storage the app writes is localStorage for viewer preferences (`chartmaker.exportOptions`,
  `chartmaker.chartPrefs`, `chartmaker.palette`, `chartmaker.theme`, `chartmaker.motion`,
  `chartmaker.filtersCollapsed`, `chartmaker.inspectorCollapsed`) and, in local mode only, the
  IndexedDB `chartmaker-definitions` store (configuration); no sessionStorage, Cache Storage, service worker, OPFS or
  cookies; the backend stores definitions only (row-data guard, A-27). Share links and chart styles are
  configuration (A-101, A-106). One wording everywhere (Home drop zone, upload report, Data, Settings, Help): "Data
  stays in this tab only: it is never sent to a server or saved – not on the server, not in this browser – and it is
  cleared when you close or reload the tab (or use Remove on Home)." `e2e/storage.spec.ts` asserts it on synthetic
  sentinel copies and on the real files.
- **A-109 e2e ports.** `CHARTMAKER_E2E_PREVIEW_PORT`, `CHARTMAKER_E2E_BACKEND_PORT` and `CHARTMAKER_E2E_HARNESS_PORT`
  override 4174 / 5199 / 4175 (and a non-default backend port gets its own SQLite file), so two checkouts can run
  their suites at once; the defaults are unchanged.

## Leftovers 2026-12-02 – stream F

Reconcile datasets page (QA improvement idea 4), the small gaps of `docs/qa/2026-12-02-response.md` "Not done" item
10, ExcelJS without node polyfills (review n6) and Gantt BX-32. Figures below were read from the real files with the
data engine (aggregates only).

- **A-110 Out-of-range levers block saving a scenario** (supersedes the last sentence of A-73). While any lever is
  out of range (`leverIssues` errors), Save, Duplicate and Rename are disabled, a line under the toolbar says "Save
  is off: 1 lever value out of range – fix it to save the scenario.", Save's accessible description carries the same
  text and Ctrl+S shows it as an error toast instead of saving. Stored scenarios with out-of-range values (the JSON
  Schema stays wider) still open, flagged, and can be fixed and saved. New / Delete / Undo stay available.
- **A-111 "Replace" on a duplicate upload replaces every loaded copy** with the same bytes hash (supersedes "the most
  recent" in A-82): after "Keep both" there can be several; all are removed before the file is read again. The
  dialog says "… is already loaded 2 times (last uploaded …)" and "Replace removes every loaded copy".
- **A-112 Scenario Excel export, capacity cases**: three columns at the end of "Scenario capacity cases":
  "People-equivalent" (capacity ÷ standard hours per person-week, as on the Scenarios tab; blank when the standard
  hours are unknown because capacity in use is 0, like the page's "–"), "Rebalanced finish" and a "Note" naming the
  hulls left out of the "Excluding duplicate hulls" sensitivity row. Existing columns keep their order.
- **A-113 Scope caption on KPI-type template charts** (extends A-89, replaces its last sentence). A `type: 'kpi'`
  chart on a canonical table gets the same caption as a dashboard KPI tile (`scopeCaption` of the filters in
  effect); one on a rebalancing model table (`rebalance.*`) says "600-series teams" with the page's scope sentence
  as its tooltip ("600-series teams only · excludes … h in 7xx teams", from the new `scope` column of
  `rebalance.summary`). KPIs on the live Review models (`review.*`) keep no caption: the Review has its own 610–690
  scope, stated by the template.
- **A-114 Explore gives the inspector priority** (refines A-86): when only one side pane fits beside a 720-px canvas,
  Explore docks the inspector and folds the filter pane to its rail (opened as a drawer with its toggle or `[`);
  every other page keeps the filter pane first. Measured in Chromium with the synthetic Queries + Rebalancing
  uploads: 900 px → canvas 804 px (both rails); 1206 px → canvas 858 px, inspector docked; 1440 px → canvas
  840 px, both docked; no page (Explore, Checks, Reconcile, Rebalancing, Dashboards, Data) scrolls horizontally at
  900 / 1206 / 1440 px. To get there at 900 px the app grid column is `minmax(0, 1fr)` and the header's dataset
  select shrinks (min 96 px) instead of widening the page when dataset labels are long.
- **A-115 Reconcile datasets page** (`#/reconcile`, nav "Reconcile" after Checks, `g then o`). Tables with a stable
  key: P6 assignments (`taskrsrc_id`), P6 history (project + period start + team, as X-07), Planned vs Actual weekly
  hours (source + hull as found + team + report index – one row per block cell pair) and the PSR long table (report
  + ship + node key + class; the class keeps code 699's Direct and Indirect rows of reports 26–27 apart). On the real
  Planned vs Actual workbook both keys are unique: 19,240 weekly rows and 34,108 PSR rows, 0 repeated keys. Any two
  uploads carrying the table can be compared (a Rebalancing workbook carries assignments and history; a Queries
  export's two datasets one each). Default pair: the two oldest uploads (A = earlier, B = later); at an equal upload
  time the Rebalancing workbook is A. Numbers within the tolerance (default 0.01 h, editable 0–1000) are equal; a
  blank against a number differs; a key repeated within one upload compares its first row and the page says how many
  repeat. Totals are Σ over all rows of each upload; the by-team / by-project breakdown sums the differing rows
  only (a change within the tolerance is not a difference). The comparison runs in the worker
  (`reconcileDatasets`, the same `reconcileTable` as X-07); the differing rows come to the tab's UI thread for
  filters (change, field, team, project, search), natural sort and 100-row pages. The page's choices live in memory
  only (no URL parameters, no storage). X-07's "Show me" has "Open in Reconcile datasets". On the real files,
  Rebalancing workbook (A) vs Query2 (B): 38 only in A, 6 only in B, 18,522 in both, 498 Remaining / 357 Budget /
  73 Status / 2 Actual differences, Remaining +85,728 h (B − A) – X-07's figures with the sides swapped.
- **A-116 "Export differences"** writes what the filters show (all pages, in the table's order): CSV (new
  `exportCsv` in `@chartmaker/export`: RFC 4180, UTF-8 BOM, CRLF, header labels, text starting with `= + - @` or a
  tab prefixed with `'` against formula injection; no provenance lines by default) and Excel (sheets Differences,
  Summary – per field the rows that differ and the totals of A and B –, By team, By project, Export info with A, B,
  table, key and filters). The real-file e2e does not export (no company rows on disk); the synthetic one does.
- **A-117 [env] ExcelJS without node polyfills** (review n6): the browser entry of `exceljs` 4.4.0 is a prebuilt
  browserify bundle that includes crypto-browserify (elliptic, bn.js, asn1.js, browserify-sign, …), core-js and
  regenerator-runtime; its "bare" build still has the crypto polyfills. A build-only Vite plugin
  (`apps/web/build/exceljsLean.ts`) bundles `exceljs/lib/exceljs.bare.js` from its CommonJS sources with explicit
  `buffer` 6.0.3 and `events` 3.3.0 (new dependencies of the web app), `stream` → ExcelJS's own `readable-stream`,
  stubs for `crypto` (only used for password-protected sheets, never called), `fs` and ExcelJS's CSV module, local
  `Buffer` / `process` / `global` / `setImmediate` bindings injected into the modules that use them, and the zip
  writer patched to ask JSZip for a `uint8array` (JSZip's browser build has no `nodebuffer` without a global
  `Buffer`). The lazy Excel chunk goes from 927 KB to 320 KB (85 KB gzipped). `scripts/check-bundle.mjs` runs after
  `vite build` in the `build` script and fails when any chunk carries those polyfills or the Excel chunk carries
  core-js / regenerator (core-js still ships with jsPDF's canvg, out of scope). `vite dev` and Vitest keep the
  package's own entries; the e2e suites run against the production build.
- **A-118 Gantt collapse and row virtualisation** (BX-32). `options.gantt.collapsedGroups` (contracts + JSON
  Schemas): a collapsed group keeps its summary bar (min start … max finish of all its activities) with a "+n"
  count and leaves its activities out; with nothing collapsed the scene is identical to before. In the app a click
  or Enter on a summary row toggles it for that chart (kept per chart instance in memory while the app is open,
  `state/ganttCollapse.ts`; a chart's saved `collapsedGroups` is its starting state; WBS names are data, so nothing
  is written to storage); "Collapse all" / "Expand all" in the chart toolbar. Above 150 activities the chart is laid
  out at 20 px per row inside a scrolling frame of the chart's height and only marks within 600 px of the visible
  band are mounted (`cullScene`, which also lets the renderer stay SVG); zoom is off for such a chart. Exports
  (the registered scene) and print (`beforeprint`) use the full scene with every row.
- **A-119 Synthetic re-pull fixture** `fixtures/data-engine/p6-queries-changed.xlsx` (generator
  `fixtures/data-engine/gen/changed-queries.ts`, expected differences in `p6-queries-changed.expected.json`): the
  synthetic Queries export with one Remaining change, one Status + Budget change, one assignment removed and one
  added, same data date. It drives the Reconcile unit and e2e tests without company data.

## Leftovers 2026-12-02 – stream G

True 3-D charts (CT-07/08/19/25/27, CO-09, EL-44, EL-107). Design and library evaluation: `docs/adr/0006-true-3d-charts.md`.

- **A-120 Separate 3-D chart types, off by default**: `column3d`, `bar3d`, `line3d`, `area3d`, `pie3d` and
  `doughnut3d` are new chart types with their options in `options.threeD`; no existing type or spec changes meaning.
  The oblique depth style of `column` (`options.bar.depth`, R-7.2.3) stays as it was. The 3-D types use
  `coordinates: 'none'`, so secondary axes, trendlines, error bars, reference lines / bands, annotations, the data
  table under the plot, zoom / brush / crosshair, combos with 2-D series and log / reversed value axes are not
  available on them (Excel's 3-D charts have no secondary axes, trendlines or error bars either).
- **A-121 Library decision**: in-house projection maths (`geometry/projection3d.ts`), no new dependency. three.js,
  Zdog and isomer render to their own targets (not our scene graph); d3-3d is orthographic with centroid sorting;
  gl-matrix / math.gl are licence-compatible (MIT) but would cover only a handful of matrix operations and default
  to single-precision `Float32Array`. Hence no `docs/THIRD_PARTY.md` entry.
- **A-122 Excel's 3-D defaults (V)**: X rotation 20°, Y rotation 15°, perspective 15°, right-angle axes on for
  clustered / stacked / 100 % columns and bars and off for the depth-axis column, 3-D line and 3-D area (research D
  CO-09); 3-D pie X 0°, Y 30°. Excel's "X Rotation" is `rotationX` (about the vertical axis, 0–359.9°, the far end
  moves right) and "Y Rotation" is `rotationY` (elevation, −90…90°; pies 0…90°). Perspective is the field of view;
  the camera distance is `r / sin(θ/2)` from the model centre so no point crosses the camera at 120°.
- **A-123 3-D world model**: the category extent is the "base" (100 units). Depth rows are one category pitch deep ×
  depth % (default 100 %); a column is `pitch / (1 + gap width)` wide (default gap width 150 %) and
  `row pitch / (1 + gap depth)` deep (default gap depth 150 %), so Excel's defaults give square footprints. 3-D
  clustered columns sit side by side without overlap (Excel's 3-D clustered chart has no overlap setting). Height %
  unset = autoscale: the height whose projection has the plot's aspect, never flatter than 60 % of a 2-D chart's
  proportions (deep floors would otherwise squash the values); `heightPercent` fixes it. The value axis uses the 2-D
  nice rules, number formats and display units (linear only).
- **A-124 Variants**: `standard` (or no variant) = series on a depth axis (Excel "3-D Column", CT-07); `clustered`,
  `stacked`, `stacked100` = one row (CT-04..06, CT-12). `line3d` always puts series on the depth axis; `area3d` has
  `standard` (depth axis), `stacked` and `stacked100`. Depth-axis labels name the series along the floor's side edge;
  `reverseSeries` reverses the rows (EL-44). Every series is labelled (no depth-axis label interval).
- **A-125 Column shapes** (CT-08, OOXML names): `box`, `pyramid` (Full Pyramid: apex at the data value), `pyramidToMax`
  (Partial Pyramid: a slice of one pyramid whose apex is at the value-axis end in the bar's direction), `cone`,
  `coneToMax`, `cylinder`; `seriesShapes` sets them per series. In stacked charts a partial shape is a slice of one
  shape standing on the zero line, a full shape is drawn per segment (V – Excel's stacked full pyramids not verified
  against a file). Cylinders and cones are 24-gons (ellipses inscribed in the footprint).
- **A-126 Drawing and interaction**: painter's algorithm over convex solids (separating planes + topological sort);
  ribbons and areas are split into half-segment prisms per data point so each point owns its piece; interior faces
  between pieces of one series are dropped and each face gets a 0.5 px hairline of its own colour (no anti-aliasing
  seams). Shading is a Lambert term from a fixed light (upper left, in front) relative to the face that keeps the
  series colour (fronts of columns, tops of pies); gradients / patterns fill the front face, the other faces are
  shaded from the series colour. Each data point has one focusable silhouette (convex hull of its pieces, labelled,
  grouped by series) beneath its faces; faces carry the same datum, so hover and click return the front-most solid.
  No bevels, materials or lighting presets (FO-46 stays out of scope).
- **A-127 Walls and floor** (EL-107): back wall, side wall (on the far side from the viewer) and floor are outlined in
  the gridline colour with no fill by default (Excel 2013+); `wallColor` / `floorColor` fill them (the floor fill is
  skipped when it is seen from below). Major value gridlines run over the back and side walls (bars: back wall and
  floor); minor and category gridlines are not drawn. The category axis line runs along the floor's front edge; value
  labels sit at the near edge of the side wall, category labels below the front edge (skipped by an interval when
  they would collide), axis titles from `axes.x/y.title`.
- **A-128 3-D pie and doughnut** (CT-27): thickness = 25 % of the radius × height % (default 100 %); `rotationX` is the
  first-slice angle (falls back to `options.pie.firstSliceAngle`); explosion from `options.pie.explosion` and per point
  (doughnut: outer ring only); one colour per slice unless `varyColors` is false. Data labels: best fit = inside when
  the label fits in the slice's projected top face, else outside in a label column left / right of the pie with a
  leader line; `outsideEnd` forces outside, `center` / `insideEnd` / `insideBase` inside. `doughnut3d` goes beyond
  Excel (which has no 3-D doughnut): concentric rings, first series innermost, hole 50 % by default.
- **A-129 App integration**: the chart picker lists the six types in a "3-D charts" group; 3-D pies and doughnuts get
  the part-of-whole defaults (Top 15 + Other, hide empty categories). The inspector shows a "3-D format / 3-D
  rotation" section, labelled from the JSON Schema `title`s of `options.threeD` (other option groups keep their
  generated labels). The existing test that used `pie3d` as an example of an unknown series type now uses `pie4d`.

## Leftovers 2026-12-02 – stream H1

Text, titles, labels and manual layout (Excel parity; catalogue EL-03, EL-05, EL-14, EL-40, EL-67, EL-79, EL-106,
EL-112, FO-63…FO-69, FO-75). Every option is off by default: specs without them compile to byte-identical scenes
(all existing snapshots and visual baselines unchanged).

- **A-130 Title tokens** (EL-03; Excel's "title from a cell" has no cell here, so titles take tokens). `{measure}`,
  `{dataset}`, `{team}`, `{hull}`, `{weekRange}`, `{dataDate}` and `{filter:<field>}` are replaced at render time in
  chart, subtitle and axis titles and in their rich-text runs. The engine computes `{measure}` (labels of the plotted
  measures, "Planned and Actual") and `{weekRange}` (first and last ISO week of the x axis, "W14–W20 2026",
  "W50 2025 – W03 2026" across years); the app passes the rest from the active dataset and the filters in effect
  (`explore/titleTokens.ts`): dataset name, data date ("–" when unknown), the team scope wording of the KPI captions
  (A-89: "All teams", "Team 610", "600-series teams" …), "Hull S040" / "Hulls S040, S050" / "All hulls", and per
  filtered field the selected values (`{filter:hull}` → "S040"); an unfiltered `{filter:<field>}` reads "All". App
  values override the engine's. Unknown tokens stay as typed (literal braces survive). The accessible name and
  `scene.meta.title` use the resolved text. Automatic titles (CM-13) are untouched: tokens only appear when typed.
  Token values come from filter selections and dataset metadata, never from rows.
- **A-131 Manual layout semantics** (EL-05, EL-106, FO-75). `layout {x, y, w, h}` are fractions of the chart area
  from its top-left corner. A manual *position* (x or y set) takes a title, axis title or legend out of the automatic
  flow: it reserves no space, so the plot area and the other elements reflow into the space it used. A size alone
  (w/h without x/y) keeps the automatic position with a fixed box. Text in a fixed box wraps to its width and is
  aligned vertically (FO-68). Legends: `w` sets the width entries flow in (horizontal rows), without `w` a vertical
  list; `h` limits the rows (the rest ends in "+N more", CM-16). Data labels follow OOXML: `x`/`y` move the label from
  its automatic position (fractions of the chart size), `w`/`h` fix its box; a moved label skips collision avoidance.
  The inner plot-area layout fixes the plot rectangle; axes, labels and titles are drawn around it and may overlap
  other elements if placed so (as in Excel). `lockAspect` is an editing aid (inspector fields, drag handles), as in
  Excel's Size pane; the engine does not enforce it when the chart is resized.
- **A-132 Explore drag / resize handles** (FO-75): for the selected chart title, subtitle, axis title, legend or plot
  area a dashed frame is drawn over the chart (`explore/LayoutHandles.tsx`, bounds from `elementBounds`): drag to
  move, drag the corner to resize (not axis titles: Excel only moves them), arrow keys move by 1 % of the chart,
  Shift + arrows resize. Releasing writes the layout as one undoable edit. Data labels are positioned from the
  inspector only (no per-label handles).
- **A-133 Font-effect geometry** (FO-63, FO-64). Decorations are scene lines/paths, so every renderer and exporter
  draws them: underline 0.12 em below the baseline, thickness max(0.75 px, size/16), heavy × 2, double lines 2.5
  thicknesses apart, dotted/dash patterns in multiples of the thickness, wavy = quadratic waves (amplitude = thickness,
  wavelength 4×). Strikethrough at half the x-height (double: ± one thickness). Superscript/subscript draw at 2/3 of
  the size, shifted by the offset in % of the size (Excel presets +30 % / −25 %). Small caps draw lowercase letters as
  capitals at 0.8 of the size; all caps upper-case the displayed text (the accessible name keeps the typed text).
  In rich text a space belongs to the word before it.
- **A-134 Character spacing and kerning** (FO-67). `letterSpacing` (px) follows CSS: added after every character,
  included in the measured width. SVG uses `letter-spacing`; Canvas uses `ctx.letterSpacing` where available, else
  draws character by character at the measured positions; the PDF profile writes one positioned `tspan` per
  character (svg2pdf has no letter-spacing); PPTX native text gets `charSpacing`; outlined text advances by it.
  The kerning threshold (`kerningMin`) is stored for parity only: kerning stays off in every renderer so measured
  and drawn widths agree (research E §7).
- **A-135 Legend key in data labels** (EL-67): a square of 0.75 × the label font size (rounded) plus a 4-px gap before
  the text, filled with the series (or point) fill; line, scatter and radar series show a 2-px line instead. With a
  rotated label the key turns with the text. Pie/doughnut labels have their own layout and take font effects and
  text options but no legend key.
- **A-136 Text fill, outline and effects** (FO-65, FO-66). Text fill solid or gradient (a pattern draws in its
  foreground colour); outline = glyph stroke. Shadow, glow and soft edges use the existing shadow-filter
  approximations (FO-40/44/45) on the whole text group. Reflection = a vertically mirrored copy (`scaleY: −1`) at
  uniform opacity (default 0.4–0.5, no fade-out gradient). Degradations: the PDF profile draws gradient text in its
  first stop colour and omits shadows (as before); PPTX native shapes fall back to an image for gradients and
  mirrored reflections (recorded in the slide notes). 3-D format and 3-D rotation of text are not done (FO-66 stays
  partial).
- **A-137 "Linked to source"** (EL-40): with `numberFormatLinked` an axis uses `DataField.format` of its field – the x
  field for x axes, the first visible measure on a value axis – and ignores its own `numberFormat`; without a hint
  the automatic format applies. The app's hints are the unit formats it already uses (hours `#,##0`, fractions
  `#,##0.#%`, ratios `0.00`, weeks/days `#,##0.#`), added to the chart data only when a chart has a linked axis (other
  charts and tables keep their current formatting). Unlinking writes the source code into `numberFormat` ("keeps the
  current format code"); when the inspector has no source code the stored `numberFormat` stays.
- **A-138 Reset to match style** (EL-112) clears, for the selected element, its fills, lines, effects, fonts, text
  options, rich-text runs and manual layouts in one undoable step (`inspector/src/reset.ts`): titles keep text,
  alignment and overlay; the legend keeps position, order and labels; a series reset also clears its points'
  formatting; the plot-area reset clears the inner layout. Disabled when the element has nothing to reset.
- **A-139 Text direction and the styled path** (FO-69, EL-79). Rotate all text 90° = +90° (reads top-down), 270° =
  −90°; a custom angle applies to horizontal text only; stacked = one character per line (spaces dropped). Axis
  titles keep their default −90° / 90° unless a direction is set. Tick labels: 90° hang from the axis, 270° and
  angles go through the automatic tick layout. Data-label wrap breaks at the manual width, else at 20 % of the chart
  width; margins replace the padding. Styled text is a group with the original id, role and accessible name holding
  one text mark per run and the decoration marks; plain text stays one text mark. Clicking a legend entry's text opens
  "Legend entry" (EL-14) in the inspector; its swatch still opens the series.

## Leftovers 2026-12-02 – stream H2

Series, fills, lines and shadows (Excel parity: EL-96, CO-23, CO-06, FO-03, FO-04, FO-08, FO-23, FO-41, FO-42, IA-15,
IA-16). Every new option is off/unset by default; the default palette, existing snapshots and visual baselines are
unchanged. No library was added.

- **A-140 Series order** (EL-96): `spec.seriesOrder` lists series keys first to last (unlisted series follow in data
  order). It sets the drawing, clustering and stacking order (first series on the base) and the default legend order;
  `legend.order` still overrides the legend only. **Colours stay with their series** (the palette index is the data
  order, not the plot order), so moving a series never recolours the chart. A pie shows the first primary series in
  plot order. The inspector's "Move up / Move down / Reset order" writes the full order.
- **A-141 Textures** (FO-08): Excel's 24 textures are photographs that cannot be bundled licence-clean, so they are
  generated procedurally (seeded, deterministic; specks, fibres, weave, marble veins, wood grain, droplets, flowers)
  as seamless pattern tiles of 24–64 px in Excel's colours. They are look-alikes, not copies. Textures tile from the
  user-space origin (optionally offset and scaled), not from each mark's corner.
- **A-142 Picture fills** (CO-06, FO-08) — *storage superseded by A-150* (the owner vetoed storing pictures): the
  image is a `data:image/png|jpeg|gif|webp;base64` URL in the fill's `src` **while the tab is open**, never in a saved
  definition. The file is read and downscaled **in the browser** (longest side ≤ 1024 px, then smaller, re-encoded
  PNG → JPEG 85 % → 70 %) until the data URL is ≤ 256 KB (`PICTURE_FILL_MAX_CHARS`). The UI states the cap. The engine draws only embedded raster data URLs: any other `src` (a URL, SVG)
  is never fetched and falls back to grey; the JSON Schema rejects it. Stretch fills the mark's box; Stack repeats the
  picture at its aspect ratio from the bar's base; Stack and scale makes each picture N value units long; Tile applies
  offset, scale (%), alignment and mirroring. Non-bar marks treat Stack like Stack from the box's bottom. Transparency
  is the image opacity; the picture is clipped by the mark's own outline (rounded bar ends included).
- **A-143 Preset and rectangular / path gradients** (FO-03, FO-04): presets are light, medium, dark, top spotlight,
  bottom spotlight and radial per accent (Office accents 1–6 or the fill's own colour), built from tints / shades of
  the accent after the Office theme's gradient recipes (approximate stop colours); applying one only fills in stops,
  which stay editable (Excel behaviour). SVG and Canvas have no rectangular or path gradients, so both are drawn as
  24 nested colour bands in a pattern tile the size of the mark (rectangles from the centre or a corner; scaled
  copies of the mark's outline towards its box centre). All renderers and exporters draw the same steps; PPTX native
  shapes fall back to a picture for them (as for every pattern).
- **A-144 Shadow presets** (FO-41, FO-42): inner presets use Office's 5 pt blur / 4 pt distance at 50 % black (centre:
  9 pt, no offset) and are drawn as an inset SVG filter / clipped Canvas shadow. Perspective presets cast the mark's
  silhouette on the ground at its base: upper left/right lean back (60 % height, ±45°), below is a flat 15 % shadow,
  lower left/right fall forward (−35 %, ±40°), 6 px blur at 80 % transparency; the scale and skew are chosen to match
  Excel's gallery icons (Excel's exact values are not in the research files) and stay editable. Outer presets (9) are
  offered too. PDF has no filters: drop and inner shadows are omitted (as before) and perspective silhouettes are
  drawn sharp at their opacity; PPTX native shapes omit shadow filters and note it. Canvas blurs silhouettes with
  `ctx.filter` where the browser has it, otherwise draws them sharp.
- **A-145 Compound lines** (FO-23): the stroke width is the total width; double = two equal lines with an equal gap;
  thick-thin = ½ line, ¼ gap, ¼ line (thick outside on outlines); thin-thick mirrored; triple = ⅙ – ⅙ gap – ⅓ – ⅙ gap
  – ⅙. The engine expands them into parallel strokes before rendering (offset outlines with miter joins clamped to
  4× the offset; curves flattened to 8 steps per segment), so every renderer and PPTX native shapes draw them.
  Arrow heads stay on the nominal centre line.
- **A-146 Pie on the secondary axis** (CO-23): the first series plotted on the secondary axis is drawn as a second
  pie over the first, same centre and first-slice angle, at `options.pie.secondarySize` % of the first pie's radius
  (default **60 %**; Excel draws it at 100 % and users shrink it by exploding it — the default makes both pies
  visible) with `options.pie.secondaryExplosion` % (and per-point explosion). A single series on the secondary axis is
  an ordinary pie. Doughnuts are unchanged (their series are rings).
- **A-147 Don't rely on colour alone** (IA-15): off by default, as a chart option (`accessibility.distinctPatterns`)
  and an app setting (Settings → Appearance, per browser like the other chart preferences); the chart's own setting
  wins. Series 1 stays solid; series 2… get a pattern (diagonal, dots, crosshatch, horizontal, vertical, reverse
  diagonal, grid) in the series colour over a 60 % tint towards the background, lines get dashes (solid, dash, dot,
  dash-dot, long dash, long dash-dot) and markers get shapes (circle, square, diamond, triangle, x, plus, star,
  triangle down), by colour index. Vary-colour pies and single-series columns get one pattern per point. Explicit user
  fills, dashes and markers win. Families that colour by value (heatmaps, treemaps, waterfalls) are unchanged.
- **A-148 Accessible contrast palette** (IA-16): `accessibleContrast` (8 colours per theme, light
  `#1f5fbf #b34700 #1a7a3a #8a3fbf #c0244a #00758a #8a6100 #5c5c5c`, dark `#6fa8ff #ff9a4d #4cc27a #c08cff #ff7a95
  #3cc4d9 #e0b040 #b0b0b0`) reaches ≥ 4.5:1 against the chart background in light (#ffffff) and dark (#191919 engine,
  #151c24 app) themes, so it also meets 3:1 for marks; adjacent colours stay ΔE ≥ 10 apart under all three CVD
  simulations. The default `calm` palette is unchanged. The inspector's < 3:1 warning and the Settings palette offer
  it in one click (Settings writes its colours as the per-browser palette overrides).
- **A-149 Rendering notes**: per-mark fills (pictures, rectangular / path gradients) become one pattern def per mark;
  a picture or banded chart-area fill is drawn by the chart-area rectangle only (the scene has no background colour
  then). The on-screen Canvas renderer (charts above 5,000 marks) now draws pattern tiles (previously their first
  colour) and pictures once decoded (it redraws when decoding finishes); PNG export decodes pictures before drawing.
