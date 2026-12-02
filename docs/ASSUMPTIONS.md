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
