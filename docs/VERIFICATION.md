# Verification – SPEC.md requirement by requirement

This file maps every requirement in `docs/SPEC.md` (§1–§14) to the code that implements it and the test, screenshot
baseline, benchmark or golden file that proves it, and states every gap plainly (SPEC §13.12). Each row was checked
against the code and the tests on `main` on 2026-12-01 (rows changed by the final gap-closing stream were re-verified
on its branch the same day); the builders' notes (PROGRESS, CHART_CATALOGUE, TEMPLATES,
TESTING, the export README, the independent review) were cross-checked rather than copied.

**Status:** ✅ met · 🟡 partial · ❌ not met · ⛔ out of scope by the spec.
A ✅ row marked **(A-n)**, **(DD §6)** or **(data)** meets the requirement through a documented decision, usually a
deviation where the real data contradicts the spec text ("the data wins", SPEC §14); `A-n` is entry *n* of `docs/ASSUMPTIONS.md` and
`DD §6` is the corrections table of `docs/DATA_DICTIONARY.md`; **(data)** points to `docs/REBALANCING_SPEC.md` §12.

**How to read the proof column.** `file › "test name"` is a Vitest/xUnit/Playwright test. "golden" tests read the
real workbooks through `CHARTMAKER_SAMPLE_DATA` (default `<repo>/sample-data`) and skip with a message without them;
each has a synthetic twin under `fixtures/` that always runs. Visual baselines are under
`apps/web/e2e/visual/__screenshots__/`.

## Summary

| Section | Rows | ✅ met | 🟡 partial | ❌ not met | ⛔ out of scope |
|---|---|---|---|---|---|
| §1 Who this is for and why | 7 | 7 | 0 | 0 | 0 |
| §2 Non-negotiable decisions | 36 | 35 | 1 | 0 | 0 |
| §3 Sample data | 5 | 5 | 0 | 0 | 0 |
| §4 Data dictionary | 37 | 36 | 1 | 0 | 0 |
| §5 Architecture | 17 | 17 | 0 | 0 | 0 |
| §6 Canonical data model | 9 | 8 | 1 | 0 | 0 |
| §7 The chart engine | 93 | 91 | 1 | 0 | 1 |
| §8 Checks and the rule-based reasoning engine | 87 | 87 | 0 | 0 | 0 |
| §9 Rebalancing model | 35 | 35 | 0 | 0 | 0 |
| §10 Application UX | 57 | 55 | 2 | 0 | 0 |
| §11 Backend and auth hook | 21 | 21 | 0 | 0 | 0 |
| §12 Exports | 15 | 15 | 0 | 0 | 0 |
| §13 Quality bar and verification | 28 | 27 | 1 | 0 | 0 |
| §14 How to work | 12 | 12 | 0 | 0 | 0 |
| **Total** | **459** | **451** | **7** | **0** | **1** |

451 of 459 requirement rows are met (44 of them cite a documented decision, most of them a deviation where the data
contradicts the spec text), 7 are partial, none is unmet, and 1 is out of scope by the spec (map charts). Every partial row is listed
with its reason and a next step under "Gaps and limitations" at the end.

## Measured results (main, 2026-12-02, after the leftovers round)

| Suite | Result |
|---|---|
| `pnpm typecheck`, `pnpm lint` | green (TypeScript 6.0.3 strict, ESLint incl. chart-library and AI import bans) |
| Vitest (`pnpm test:coverage`, real data via `CHARTMAKER_SAMPLE_DATA`) | 142 files, 1,659 passed, 1 skipped (`packages/export/test/visual-dump.test.ts`, env-gated dump, not a check); 97.77 % lines over data-engine, checks, rebalance, chart-engine (threshold 90 %) |
| Playwright e2e (`pnpm e2e:real`, real data enabled) | 23 passed (a11y ×4, flow ×2 synthetic/real, layout ×2, pictures ×1, reconcile ×2, security ×2, share ×2, smoke ×6, storage ×2) |
| Visual regression (`pnpm e2e:visual`) | 9 passed, 556 baselines (synthetic data, light/dark, two sizes; new: 72 for the 3-D types, 16 for fills/effects; the 100 dashboard-template baselines updated for the scope line) |
| Web build (`pnpm --filter @chartmaker/web build`) | green; `scripts/check-bundle.mjs`: 60 chunks without node polyfills, Excel writer chunk 320 KB |
| `pnpm perf` | all budgets met: filter change in the app median 16.7 ms, p95 26.9 ms; parse in the browser 1,403 ms, all 102 checks 2,363 ms after it; parse in Node 1,619 ms; zoom/pan work p95 18.1 ms (R-5.13 … R-5.17) |
| `cd server && dotnet test` | 130 passed |
| `pnpm audit --prod` | no known vulnerabilities |

## Environment notes

- **.NET 10 SDK** (current LTS on 2026-11-30) was installed in the dev container from Microsoft's signed Debian
  packages (A-3); the backend targets `net10.0` (`server/Directory.Build.props`).
- **SheetJS was not used** (ADR-0002, A-1): `cdn.sheetjs.com` was unreachable, the npm `xlsx@0.18.5` has high
  advisories and the reachable 0.20.3 is an unverifiable republish. Workbooks are read by an own XLSX reader
  (`packages/data-engine/src/io/xlsx/`, fflate 0.8.3 + XML scanner) and written with ExcelJS 4.4.0.
- **TypeScript 6.0.3** (ADR-0001, A-2): typescript-eslint 8.x supports TypeScript < 6.1.
- **Map charts are out of scope** per SPEC §7.2 (no geography in the data); noted in `docs/CHART_CATALOGUE.md` §4.
- Chromium for Playwright is pre-installed (1.63); `sample-data/` holds the three real workbooks locally and is
  gitignored (never committed: `git log --all -- sample-data` is empty).

---

## §1 Who this is for and why

| ID | Requirement | St | Code | Proof | Notes |
|---|---|---|---|---|---|
| R-1.1 | Scope: production teams 610–690, with the 700s fixed-price data handled | ✅ | `packages/data-engine/src/parse/pva-team-sheet.ts`, `packages/data-engine/src/normalise/team.ts` | `packages/data-engine/test/golden/pva.golden.test.ts › "detects the workbook and its ten team sheets"` | sheet 700 is parsed as Planned-only (no Actuals in the file) |
| R-1.2 | Planned vs Actual (PSR hours) by team, sub-team and hull with a data-confidence review | ✅ | `packages/checks/src/pva/review.ts`, template `builtin:pva.review` | `packages/checks/test/golden.pva.test.ts` (62 ratings) | sub-team = the PvA block/team code; no finer level exists in the files (R-6.2) |
| R-1.3 | Manhour Rebalancing for S.040/S.041/S.042 with margin, quarters, capacity, bottleneck diagnosis | ✅ | `packages/rebalance/src/run.ts` | `packages/rebalance/test/golden.test.ts › "reproduces every golden value of the saved scenario"` | see §9 |
| R-1.4 | Planned vs Actual with the gap shaded green/red as a native chart | ✅ | `packages/chart-engine/src/plugins/shaded-gap.ts`, `geometry/shaded-gap.ts` | `packages/chart-engine/test/shaded-gap.test.ts` | see R-7.4.x |
| R-1.5 | Every upload is checked automatically | ✅ | `apps/web/src/state/sessionStore.ts` (`runChecks` after load), `apps/web/src/worker/composeEngine.ts` | `apps/web/src/pages/upload.test.tsx › "drop → worker load → parse report → automatic checks → toast summary"` | |
| R-1.6 | Results explained in plain language by a rule-based reasoning engine | ✅ | `packages/checks/src/insights/index.ts` | `packages/checks/test/insights.test.ts › "cover every rule of CHECKS.md §7"` | |
| R-1.7 | Every chart, template and report saveable and reusable | ✅ | `apps/web/src/definitions/`, `server/src/Chartmaker.Api/Endpoints/DefinitionEndpoints.cs` | `apps/web/e2e/flow.spec.ts` steps 5–6 | |

## §2 Non-negotiable decisions

| ID | Requirement | St | Code | Proof | Notes |
|---|---|---|---|---|---|
| R-2.1.1 | TypeScript front end does nearly all processing in the browser (parsing, query, checks, rebalancing in a Web Worker) | ✅ | `apps/web/src/worker/engine.worker.ts`, `apps/web/src/integration/engineClient.ts`, `packages/data-engine/src/rpc/index.ts` | `apps/web/src/worker/composeEngine.test.ts`; `packages/data-engine/src/rpc/rpc.test.ts › "calls methods, returns values and transfers typed-array results"` | PDF export of charts runs on the main thread (svg2pdf needs a DOM), see R-12.6 |
| R-2.1.2 | Thin C# backend for stored definitions and authentication only | ✅ | `server/src/Chartmaker.Api/` (ADR-0004) | `server/tests/Chartmaker.Api.Tests/Integration/DefinitionCrudTests.cs` | |
| R-2.2.1 | No login system; clean documented auth hook | ✅ | `server/src/Chartmaker.Api/AuthSetup.cs`, `Auth/ICurrentUser.cs`; `docs/BACKEND.md` "Where IT plugs in authentication" | `AuthTests.cs › ItSchemesAreWiredFromConfiguration` | |
| R-2.2.2 | Development stub user | ✅ | `server/src/Chartmaker.Api/Auth/StubAuthenticationHandlers.cs` | `AuthTests.cs › DevStubSignsInFixedDevUserInDevelopment`, `DevStubRequestedInProductionFailsStartup` | |
| R-2.3.1 | Data arrives by upload only (no live P6 connection) | ✅ | `apps/web/src/shell/Header.tsx` (`UploadButton`), `apps/web/src/pages/HomePage.tsx` (drop zone) | `apps/web/e2e/flow.spec.ts` step 1 | |
| R-2.3.2 | Accept raw Query2/P6_Data and Query3/P6_History exports | ✅ | `packages/data-engine/src/parse/p6.ts`, `src/detect.ts` | `packages/data-engine/test/golden/p6.golden.test.ts › "reads the documented row counts 18,528 / 18,560 / 26,823 / 27,495"` | |
| R-2.3.3 | Accept the finished PvA PSR Hours workbook | ✅ | `packages/data-engine/src/parse/pva-team-sheet.ts`, `parse/psr.ts`, `parse/pva-review.ts` | `pva.golden.test.ts` (all tests) | |
| R-2.3.4 | Accept the finished Manhour Rebalancing workbook | ✅ | `packages/data-engine/src/parse/rebalancing-inputs.ts`, `src/rebalance-data.ts` | `p6.golden.test.ts › "reads the Rebalancing Inputs exactly as the dictionary records them"` | |
| R-2.4.1 | Uploaded data never stored on the server and never leaves the browser | ✅ | `apps/web/src/definitions/restClient.ts` (definitions only), `server/src/Chartmaker.Api/Validation/RowDataGuard.cs` | `apps/web/e2e/security.spec.ts › "no request carries row data and nothing leaves the origin (upload → filter → chart → save → export)"`; share links: `shareLink.test.tsx › "never puts data in the link…"`, `share.spec.ts` (no file value in the copied link) | sentinel strings/numbers in the uploads; every request recorded; chart links and chart styles hold configuration only (A-101, A-106) |
| R-2.4.2 | Data lives in memory for the session only | ✅ (A-108) | worker in-memory store `packages/data-engine/src/store/table-store.ts`; one wording `DATA_LOCATION_NOTE` (Home, upload report, Data, Settings, Help) | `apps/web/e2e/storage.spec.ts › "uploaded data is not kept: no file value in browser storage; reload or a new tab start empty (synthetic / real files)"` (localStorage, sessionStorage, every IndexedDB store, Cache Storage, OPFS, cookies) | product owner 2026-12-02: no keeping of uploaded data; IndexedDB holds definitions (configuration) in local mode only |
| R-2.4.3 | Warn before the tab closes when there is unsaved work | ✅ | `apps/web/src/state/unsavedWork.ts` (`beforeunload`), `state/unsavedTracking.ts` | `apps/web/src/state/unsavedTracking.test.tsx › "keeps a store dirty after its page unmounts, and clears it on save"` | |
| R-2.5.1 | Saveable: charts, styles, templates, dashboards, report layouts, check profiles, scenario inputs | ✅ | definition types in `packages/contracts/src/definitions/registry.ts`, `server/src/Chartmaker.Api/Domain/DefinitionType.cs` (chart, template, dashboard, report, filterSet, checkProfile, scenario, teamMaster, preferences, theme, style) | `packages/contracts/test/schemas.test.ts › "cover every definition type"` | |
| R-2.5.2 | Backend stores definitions only, never data rows | ✅ | `server/src/Chartmaker.Api/Validation/DefinitionValidator.cs`, `RowDataGuard.cs` | `ValidationAndHostingTests.cs › RowDataIsRejectedWith422AndLoggedWithoutBodyContent` | |
| R-2.5.3 | Reloading a template against a new upload redraws it | ✅ | `apps/web/src/templates/instantiate.ts`, `templates/resolve.ts` | `apps/web/e2e/flow.spec.ts` step 6 (modified workbook, Planned ×10+100: path and y ticks change, saved style kept) | |
| R-2.6.1 | Guided chart gallery that knows which fields fit | ✅ | `apps/web/src/explore/model.ts` (recommendations, `typeUnavailableReason`, `wellsShortfall`), `pages/ExplorePage.tsx` | `apps/web/src/explore/model.test.ts › "puts the shaded-gap preset first for Planned vs Actual data"`; `explore/streamE.test.ts › "never disables a type the dataset can draw…"`, `"disables what a thin dataset cannot draw, with the "needs …" reason"`; `pages/streamE.test.tsx › "disables only what cannot be drawn, with the reason, and says what the wells lack"` | chart types the dataset cannot draw are disabled with "needs …" (A-104) |
| R-2.6.2 | Always-visible, powerful filter panel | ✅ | `apps/web/src/filters/FilterPanel.tsx`, `App.tsx` (left panel, collapsible) | `apps/web/src/filters/FilterPanel.test.tsx` | see R-10.3.x |
| R-2.7.1 | Everything already in the workbooks (charts K1–K4, Rebalancing chart1–5) | ✅ | `packages/chart-engine/src/families/presets.ts` (16 presets) | `packages/chart-engine/test/families.test.ts › "K1 matches the workbook pattern…"`, `"K4 gap helpers reproduce the workbook helper rows"`; snapshots `test/__snapshots__/presets/` | manual Excel plot-layout fractions not reproduced (automatic layout) |
| R-2.7.2 | Full capability of Excel charts, and more | 🟡 | see R-7.2.x, R-7.3.x | `docs/CHART_CATALOGUE.md` §3 totals | 371 of 388 research-D items done after the leftovers round of 2026-12-02; 1 partial (FO-66: no 3-D text), 0 not done, 9 app features, 5 out of scope (maps, 3-D format bevels / materials / lighting) – R-7.2.18 |
| R-2.7.3 | Custom chart engine from scratch, SVG and Canvas | ✅ | `packages/chart-engine/src/render/svg.ts`, `render/canvas.ts` (ADR-0005) | `packages/chart-engine/test/render.test.ts` | |
| R-2.7.4 | No charting library; only d3-scale/shape/array/format/time/interpolate/color | ✅ | `packages/chart-engine/package.json`; `eslint.config.js` `no-restricted-imports` | `pnpm lint`; independent review lockfile scan | canvg/html2canvas arrive transitively with jsPDF (rasterisers, not chart libraries) |
| R-2.7.5 | Sleek design and complete customization of every element | ✅ | `packages/inspector/`, `packages/chart-engine/src/compile/title-box.ts` | see R-7.5.x; `packages/chart-engine/test/title-box.test.ts` | every element's fill and border is drawn, chart and axis title boxes included (R-7.5.3) |
| R-2.8.1 | No AI/LLM/ML or external inference anywhere | ✅ | `eslint.config.js` bans openai, @anthropic-ai, langchain, @tensorflow, onnxruntime… | `pnpm lint`; review "no AI/LLM/ML code" | |
| R-2.8.2 | Every finding explainable by a named rule and its thresholds | ✅ | `packages/checks/src/define.ts` (logic, thresholds, severity rules per check), `insights/index.ts` | `packages/checks/test/engine.test.ts › "definitions are complete…"` | |
| R-2.9.1 | Checks run automatically on every upload | ✅ | `apps/web/src/state/sessionStore.ts`, `worker/composeEngine.ts` | `upload.test.tsx`; `composeEngine.test.ts › "runs the check library and feeds badges back to the facets"` | |
| R-2.9.2 | Built-in library (no user rule builder), as many checks as possible | ✅ | `packages/checks/src/registry.ts` (102 checks; X-07 added by QA 2026-12-02) | `packages/contracts/test/catalogues.test.ts › "has 102 unique, well-formed ids"`; `engine.test.ts › "implements every catalogued check in CHECK_IDS order"` | |
| R-2.9.3 | Every threshold editable and saveable as a profile | ✅ | `apps/web/src/pages/SettingsPage.tsx`, `packages/checks/src/profiles/index.ts` | `engine.test.ts › "validates values against type, options and min/max"`; `startup.test.ts` | |
| R-2.10.1 | Rebalancing model rebuilt in the app with live levers | ✅ | `packages/rebalance/`, `apps/web/src/pages/RebalancingPage.tsx`, `rebalancing/levers.tsx` | `apps/web/src/pages/rebalancing.test.tsx › "recalculates instantly when a lever moves, and undo restores the result"` | |
| R-2.10.2 | Side-by-side scenario comparison (e.g. capacity factor 110 % vs base) | ✅ | `packages/rebalance/src/compare.ts`, `RebalancingPage.tsx` (`CompareTab`) | `rebalancing.test.tsx › "compares 2–4 scenarios on the synthetic data (capacity factor 110% vs base)"` | |
| R-2.11 | Exports: PNG, SVG, PDF reports, PowerPoint, filtered data to Excel | ✅ | `packages/export/` | see §12 | |
| R-2.12.1 | ISO 8601 weeks Mon–Sun; W1 2027 = Mon 4 Jan – Sun 10 Jan 2027 | ✅ | `packages/data-engine/src/calendar/iso-week.ts` (own code) | `packages/data-engine/src/calendar/calendar.test.ts › "handles the spec examples and 53-week years"` | |
| R-2.12.2 | W53 handled (2026 has 53 weeks, W53 2026 = 28 Dec 2026 – 3 Jan 2027) | ✅ | same | same; `packages/chart-engine/test/families.test.ts › "calendar: 2026 renders 53 ISO-week columns"`; `apps/web/src/lib/weeks.test.ts › "crosses the 2026 W53 year boundary"` | |
| R-2.12.3 | Map the workbooks' "Week N" columns to real dates | ✅ (A-5) | `packages/data-engine/src/calendar/report-calendar.ts`, `parse/pva-team-sheet.ts` | `pva.golden.test.ts › "maps values by header label: 610/620 positions 42..50 are labelled 44..52, reports 42/43 missing"` | the label (report index) is used, not the position – see R-4.2.2 |
| R-2.13.1 | Light/dark toggle in the header | ✅ | `apps/web/src/shell/Header.tsx` (`ThemeToggle`), `theme/themeStore.ts` | `apps/web/e2e/smoke.spec.ts › "theme toggles and the choice persists"` | |
| R-2.13.2 | Respect the OS preference on first visit | ✅ | `apps/web/src/theme/tokens.ts` (`prefers-color-scheme`) | `apps/web/src/theme/tokens.test.ts › "light and dark define the same tokens and are emitted together"` | |
| R-2.13.3 | Sleek, modern, calm look | ✅ | `apps/web/src/styles/app.css`, `theme/tokens.ts` | 116 template baselines in light and dark (`templates.visual.spec.ts`) | subjective; reviewed visually |
| R-2.14 | Build everything at once, mostly new code (especially the engine) | ✅ | whole repo; own XLSX reader, own chart engine, own LP | git history (176 commits, 8 stream merges) | |

## §3 Sample data

| ID | Requirement | St | Code | Proof | Notes |
|---|---|---|---|---|---|
| R-3.1 | `sample-data/` in `.gitignore` before the first commit; never committed | ✅ | `.gitignore` line 1 (in commit `e2c9296`, the first commit) | `git log --all -- sample-data` returns nothing | |
| R-3.2 | Discover file names with a glob; detect the files by content | ✅ | `packages/data-engine/test/support/golden.ts` (`readdirSync` `*.xlsx`), `packages/data-engine/src/detect.ts` | `p6.golden.test.ts › "detects the kinds by headers and table names (never the file name)"` | |
| R-3.3 | Synthetic fixtures matching the spec; golden tests re-run when real files appear | ✅ | `fixtures/data-engine/*.xlsx`, `fixtures/checks/`, `fixtures/rebalance/` (generators under `gen/`) | `packages/data-engine/test/fixtures.test.ts`, `packages/checks/test/fixtures.test.ts`, `packages/rebalance/test/synthetic.test.ts` | |
| R-3.4 | Never upload or paste company rows | ✅ | `docs/research/golden/*.json` hold derived aggregates and cell references only (A-4) | e2e modified copies written to the OS temp dir and deleted (`docs/TESTING.md`) | if aggregates are also unwanted in git, move `docs/research/golden/` out and set `CHARTMAKER_GOLDEN` (A-4) |
| R-3.5 | Read formulas and chart XML to inventory the existing charts | ✅ | `tools/research/A/`, `docs/research/A-pva-workbook.md` §8 | `docs/research/golden/pva-charts.json`, `pva-chart-inventory.csv`, `pva-chart-patterns.json` | |

## §4 Data dictionary

### §4.1 Common conventions

| ID | Requirement | St | Code | Proof | Notes |
|---|---|---|---|---|---|
| R-4.1.1 | Excel serial dates (1900 system, epoch 1899-12-30, fractions = time) | ✅ | `packages/data-engine/src/calendar/excel-serial.ts` | `calendar.test.ts › "maps the data dictionary examples"`, `"keeps time-of-day fractions"` | 46341 = Sun 15 Nov 2026 |
| R-4.1.2 | Project codes normalised to a canonical hull, original kept as `sourceProject` | ✅ | `packages/data-engine/src/normalise/project.ts` | `normalise.test.ts › "project-code canonicalisation (research B §6)"`; `p6.golden.test.ts › "canonicalises project codes per research B §6…"` | A-19 |
| R-4.1.3 | Suffix variants flagged `isCopy`, user can override | ✅ | `project.ts`, `apps/web/src/pages/DataPage.tsx` (copy toggles), `teamMaster.projectOverrides` | `upload.test.tsx › "copy-flag changes re-run the checks"`; `fixtures.test.ts › "applies project-copy and team overrides…"` | |
| R-4.1.4 | Known ship names (S035 … S041) | ✅ | `project.ts` (`dim_project` ship names) | `normalise.test.ts › "builds dim_project with aliases, copies and ship names"` | |
| R-4.1.5 | Team codes as text; family = first two digits; 6x00 department codes; P600; 6x0 supervisors | ✅ (A-14) | `packages/data-engine/src/normalise/team.ts` | `normalise.test.ts › "families, departments, supervisors and classes"`; RB-03 | 6x00 are department-level bookings, not roll-ups (DD §6) |
| R-4.1.6 | Trade families 60–69 | ✅ | `team.ts` family table | same | |
| R-4.1.7 | Team names and class (Direct/Indirect/Fixed price) from the PSR | ✅ | `packages/data-engine/src/model/dims.ts` (team master) | `pva.golden.test.ts › "builds the team master with name drift (PVA-25) and classes"` | 711–756 fixed price (DD §6) |
| R-4.1.8 | Code → name history, latest name shown, drift flagged | ✅ | `dims.ts` (`nameHistory`), PVA-25 `packages/checks/src/psr/index.ts:531` | `packages/checks/test/psr.test.ts › "PVA-25: several PSR descriptions per code…"` | |
| R-4.1.9 | Team master (`dim_team`) from all sources, editable (name, family, department, class, comparable flag), saveable | ✅ | `apps/web/src/pages/DataPage.tsx`, `teamMaster` definition | `apps/web/src/state/startup.test.ts › "applies the team master at start-up without marking mappings unsaved (m8)"` | |

### §4.2 Planned vs Actual PSR Hours workbook

| ID | Requirement | St | Code | Proof | Notes |
|---|---|---|---|---|---|
| R-4.2.1 | Locate blocks by pattern, not fixed rows (e.g. `690!B3`, `610!B6`) | ✅ | `packages/data-engine/src/parse/pva-team-sheet.ts` | `pva.golden.test.ts › "locates every block by pattern…"`; `fixtures.test.ts › "handles blanks, the 690 first block at row 3…"` | |
| R-4.2.2 | Unreliable week labels: keep the label, raise a check when label ≠ position | ✅ (A-5) | `pva-team-sheet.ts` (`reportIndex` from label, `position` kept), PVA-14 | `pva.golden.test.ts › "maps values by header label…"`; `pva-structure.test.ts › "PVA-14 header label ≠ position"` | spec said "use position"; data shows the label is the report index on 610/620 (0 mismatches by label vs 85 by position; DD §6). The Review-compatible checks still use positions (A-9) |
| R-4.2.3 | Blank vs zero vs negative vs `#N/A` vs `#VALUE!` vs text distinguished | ✅ | `FactWeekly.rawPlanned/rawActual` (`CellKind`) in `packages/contracts/src/data/facts.ts` | `pva.golden.test.ts › "classifies every S-code slot exactly as the census…"` | |
| R-4.2.4 | `#N/A` in totals = gap, counted | ✅ | parser structure facts; PVA-09 | `pva.golden.test.ts › "records #N/A totals, the 9 broken #VALUE! KPI cells…"`; `pva-checks.test.ts › "non-numeric entries are high; #N/A in total rows is an info count per sheet"` | |
| R-4.2.5 | Sheet 700: no Actuals; defensive parsing of the malformed block 747; report what was skipped | ✅ (DD §6) | `pva-team-sheet.ts` (duplicate/misaligned row handling, `no-actuals` warning) | `pva.golden.test.ts › "reports skipped sheets with reasons…"`, assertions on sheet 700 | block 747 is well-formed in the file; duplicated S-code rows are handled generically (`duplicate-scode`) |
| R-4.2.6 | Planned = PSR Period Progress, Actual = Period Actual, confirmed across all weeks; user labels kept | ✅ (A-6) | `parse/psr.ts`, UI labels "Planned (earned)" / "Worked" | `pva.golden.test.ts › "Planned = Period Progress and Actual = Period Actual on every cell…"` | |
| R-4.2.7 | `Raw Data (Parsed)` long PSR with the Yard Total → Category → Group → Code hierarchy | ✅ (A-38) | `packages/data-engine/src/parse/psr.ts` | `pva.golden.test.ts › "parses the PSR long table (34,108 rows) with levels, hierarchy keys and traps"` | |
| R-4.2.8 | Report-week calendar from the side table (W1 = 2552+2601 … W45 2645) | ✅ (A-8) | `packages/data-engine/src/calendar/report-calendar.ts` | `pva.golden.test.ts › "builds the report calendar (45 entries) exactly as pva-calendar.json"`; `calendar.test.ts › "provides the default calendar (report 1 = 2025-W52 + 2026-W01)"` | |
| R-4.2.9 | `610-690 Review` rebuilt as a live, filterable report (built-in template) | ✅ | `apps/web/src/worker/reviewData.ts`, `packages/checks/src/pva/review.ts`, template `builtin:pva.review` | `apps/web/src/worker/reviewData.test.ts › "reproduces the headline, sheet 610, workstream 612 and the audit"` (real) and synthetic twin | |
| R-4.2.10 | Headline: Planned 2,062,590; Worked 1,682,592; ratio 1.2258; recent W40–43 0.8767; W14+W36 32.7 %; ex-spike 85.8 % | ✅ | `review.ts`, PVA-05, PVA-12 | `packages/checks/test/golden.pva.test.ts › "headline metrics (SPEC §4.2): 2,062,590 / 1,682,592 / 1.2258 / 0.8767 / 32.7 % / 85.8 %"` | asserted to 1e-12 |
| R-4.2.11 | Sheet 610: 311,474 / 230,771 / 1.3497 / −80,703 / recent 0.6710 / W14+36 45.19 % / 9 negatives / 8 active teams | ✅ | same | `golden.pva.test.ts › "sheet 610 (SPEC §4.2)…"` | |
| R-4.2.12 | Sheet 610 0-Planned worked 7.52 % | ✅ (A-11) | `review.ts` (live), PVA-38 `packages/checks/src/pva/structure.ts:797` | live 7.47 % asserted in `golden.pva.test.ts › "sheet 610…"`; 7.52 % is read from the workbook and compared by PVA-38 (`pva-structure.test.ts › "PVA-38 compares the workbook Review…"`) | 7.52 % is a hard-coded value in the workbook, a W1–43 snapshot. It is reproduced only on the report-43 snapshot (`tools/research/A/review_rederive.py`, mode `snapshot43`; `pva-review.json` `zero_planned_worked_pct_snapshot43`); on the current cells the workbook's own formula logic gives 7.47 %, which the app shows. PVA-38 reports the vintage difference as Info |
| R-4.2.13 | Workstream 612: 47,187 / 38,470; 4.20 %; 26.64 %; 0 negatives; 94 active pairs; Review | ✅ | `review.ts` | `golden.pva.test.ts › "workstreams 612, 619, 655 (SPEC §4.2) and every workstream metric"` | |
| R-4.2.14 | 619 Good; 655 97.2 % / 98.6 % High review; 693, 697 Not comparable; 621, 658, 668, 674, 683 No evidence (blank); 652 No evidence (all zero) | ✅ | PVA-11 `packages/checks/src/pva/review-checks.ts:547` | `golden.pva.test.ts › "reproduces all 62 data-confidence ratings"` | |
| R-4.2.15 | Weekly totals table, 54-row negative-pair register with cell references, S-code comparison | ✅ | `reviewData.ts`, PVA-06 | `golden.pva.test.ts › "reproduces the 54-row negative-pair register with cell refs and classes"` | the S-code "Review status" column is an analyst judgement and is shown as static text, not computed (A-11) |
| R-4.2.16 | Numeric-slot audit: 16,120 slots; 0 one-sided blanks; 0 internal gaps; 0 non-numeric | ✅ (A-9) | `packages/data-engine/src/pva/audit.ts`, PVA-07/08/09 | `golden.pva.test.ts › "slot audit 16,120 / 0 / 0 / 0 (11,065 non-blank)"`; `pva.golden.test.ts › "audits 16,120 pair slots / 0 / 0 / 0…"` | |
| R-4.2.17 | Productivity Report rebuilt as a built-in report template (Section I output, Section II productivity) | 🟡 (A-41) | `apps/web/src/templates/authoring.ts` (`builtin:pva.productivity`) | `apps/web/src/templates/builtin.test.ts`; `templates.visual.spec.ts` baselines | layout and Section II are rebuilt; Section I shows **earned vs worked hours**, not physical output (blocks, tonnes, m²), because no upload carries output (`docs/TEMPLATES.md` §5) |
| R-4.2.18 | TEMP Dashboard rebuilt as a small-multiples dashboard (Overall/S037/S040/S041/S042 × Cumulative/610…690) | ✅ (A-42) | template `builtin:pva.tempDashboard` (`repeatBy`) | `builtin.test.ts › "apply without missing fields and compile every chart without errors"`; visual baselines | workbook layout errors fixed, data quirks kept |
| R-4.2.19 | Project Cumulative shaded-gap charts as a native one-click chart, without helper rows | ✅ | template `builtin:pva.projectCumulative` (native `shadedGap` per S-code); preset `sCodeCumulativeGap` for the workbook-faithful K4 | `families.test.ts › "K4 gap helpers reproduce the workbook helper rows"`; visual baselines | helper rows are stacked columns in the workbook, not areas (DD §6) |

### §4.3 Raw P6 query exports

| ID | Requirement | St | Code | Proof | Notes |
|---|---|---|---|---|---|
| R-4.3.1 | Query2 / P6_Data: every documented column, ~18,560 rows | ✅ | `packages/data-engine/src/parse/p6.ts` | `p6.golden.test.ts › "reads the documented row counts 18,528 / 18,560 / 26,823 / 27,495"`, `"keeps totals, the data date and the 600s remaining hours (2,163,851.39)"` | |
| R-4.3.2 | WBS dot path → tree by level | ✅ | `packages/data-engine/src/normalise/` (WBS levels), `dim_wbs` | `p6.golden.test.ts › "splits WBS paths after the project prefix (depth 6 for 18,535 rows…)"`; `normalise.test.ts › "WBS levels"` | project prefix stripped first (DD §6) |
| R-4.3.3 | Team (600s, family), Department, Location, Resource, Role, dates, float, calendar hrs/week, data date | ✅ | `p6.ts` | `p6.golden.test.ts › "derives eac, growth, float weeks, family, departments and bracket codes"`, `"decodes dates by column even without a date number format"` | |
| R-4.3.4 | Observations become checks: A+R≠B, zero budget with actuals, overdue on the data date, team≠resource, team≠department | ✅ | P6-01, P6-04, P6-07, P6-13 (`packages/checks/src/p6/assignments.ts`) | `packages/checks/test/golden.p6.test.ts › "P6-01 growth"`, `"P6-02 … P6-06"`, `"P6-07 … (6.885 % on P6_Data)"`, `"P6-08 … P6-19"` | overdue stacking is mostly In-progress work (DD §6) |
| R-4.3.5 | Query3 / P6_History: Project, Project Group, Period Name/Start/End, Team, Actual Hrs, Activities Worked | ✅ | `p6.ts` | `fixtures.test.ts › "matches history columns by header (reordered + extra column)…"` | |
| R-4.3.6 | History issues: negative weeks, periods after the data date, copies duplicating hulls, spike-and-reversal | ✅ | H-01, H-02, H-04, H-05, H-08 (`packages/checks/src/history/index.ts`) | `p6.golden.test.ts › "flags history after the data date (410 rows / 271,786 h…)"`; `golden.p6.test.ts › "H-01 … H-07"`, `"H-08: T.120 vs S.040 94.68 %…"` | |

### §4.4 Manhour Rebalancing workbook

| ID | Requirement | St | Code | Proof | Notes |
|---|---|---|---|---|---|
| R-4.4.1 | Rebuild its model exactly | ✅ | `packages/rebalance/` | see §9 | |
| R-4.4.2 | Use `P6_Queries` as the authoritative description of the raw columns | ✅ | `docs/DATA_DICTIONARY.md`, `docs/research/B-p6-queries.md` | – | |
| R-4.4.3 | Reuse `Directions` for in-app help, rewritten for the app | ✅ | `apps/web/src/pages/HelpPage.tsx` ("Manhour rebalancing – directions") | `apps/web/e2e/smoke.spec.ts › "every page renders…"` | |

## §5 Architecture

| ID | Requirement | St | Code | Proof | Notes |
|---|---|---|---|---|---|
| R-5.1 | pnpm-workspace monorepo with contracts, data-engine, chart-engine, checks, rebalance, export, apps/web, server | ✅ | `pnpm-workspace.yaml`, `packages/*`, `apps/web`, `server/` | `pnpm verify` | plus `packages/inspector` (React inspector, split from chart-engine) |
| R-5.2 | `contracts`: shared types and JSON Schemas (dataset, chart spec, filter, template, report, profile, scenario), written first | ✅ | `packages/contracts/src/`, `packages/contracts/schemas/` | `packages/contracts/test/schemas.test.ts › "are up to date with the TypeScript contracts…"` | draft-07, generated (A-24) |
| R-5.3 | `data-engine`: readers, parsers, normalisation, calendar, columnar store, query (filter, group, aggregate, pivot, cumulative, rolling), in a Web Worker | ✅ | `packages/data-engine/src/` | `packages/data-engine/test/query.test.ts` | |
| R-5.4 | `chart-engine` framework-agnostic | ✅ | `packages/chart-engine/src/` (no React import) | `packages/chart-engine/test/*` | |
| R-5.5 | `checks`: library, rating rules, insight generator | ✅ | `packages/checks/src/` | `packages/checks/test/*` | |
| R-5.6 | `rebalance`: model and scenario runner | ✅ | `packages/rebalance/src/` | `packages/rebalance/src/*.test.ts` | |
| R-5.7 | `export`: PNG, SVG, PDF, PPTX, Excel driven by the scene graph | ✅ | `packages/export/src/` | `packages/export/test/*` | |
| R-5.8 | `apps/web`: React 18 + TypeScript + Vite SPA, Zustand, accessible components (Radix) | ✅ | `apps/web/package.json` (react 18.3.1, zustand 5.1.0, @radix-ui/*) | axe suites (R-13.6) | |
| R-5.9 | `server`: ASP.NET Core minimal API on current LTS .NET, EF Core, SQL Server prod / SQLite dev, xUnit | ✅ (A-3) | `server/src/Chartmaker.Api/`, `Data/Migrations/{Sqlite,SqlServer}` | `MigrationTests.cs › SqliteMigrationsAreUpToDate`, `SqlServerMigrationsAreUpToDate` | .NET 10 |
| R-5.10 | TypeScript strict, no unjustified `any`, ESLint + Prettier, zero type errors | ✅ | `tsconfig.base.json` (strict, `noUncheckedIndexedAccess`), `eslint.config.js`, `.prettierrc.json` | `pnpm typecheck`, `pnpm lint` | review found zero `any`/eslint-disable in source |
| R-5.11 | Allowed libraries only (SheetJS CE or ExcelJS; jsPDF + svg2pdf; PptxGenJS; d3 modules) | ✅ (A-1) | own XLSX reader for reading, ExcelJS for writing, jspdf 4.2.1 + svg2pdf.js 2.9.0, pptxgenjs 4.0.1 | ADR-0002 | SheetJS not used (see Environment notes) |
| R-5.12 | Every runtime asset bundled and self-hosted; works with no internet | ✅ | `@fontsource-variable/inter` in `apps/web/src/main.tsx`; `packages/export/assets/fonts/` | `security.spec.ts` ("nothing leaves the origin"); `packages/export/test/fonts-bundle.test.ts`; `apps/web/scripts/check-bundle.mjs` (run by `pnpm --filter @chartmaker/web build`) | ExcelJS is bundled from its sources without browserify's node polyfills since QA stream F (A-117): the lazy Excel chunk has no crypto-browserify / elliptic / bn.js / core-js / regenerator (927 → 320 KB) |
| R-5.13 | Parse the full PvA workbook and the 18k-row P6 data in < 3 s | ✅ | `packages/data-engine/src/io/xlsx/`, `read-upload.ts` | `pnpm perf`: Node, three real workbooks 2,210 ms; browser PvA + P6 Queries to parse report 1,920 ms; synthetic 203,840 weekly rows 801 ms; `p6.golden.test.ts › "parses all three workbooks within the 3 s budget"` (strict under `pnpm bench`) | the full 101-check run after the real upload takes another 3.1–3.5 s; it is not part of the parse budget and runs chunked and cancellable in the worker (`engine.test.ts › "runs in chunks…"`, `"a cancelled run stops…"`); the reader now also inventories the workbook's 237 charts (PVA-33) within the budget |
| R-5.14 | Filter change re-aggregates and redraws visible charts in < 150 ms for 200k rows | ✅ | `packages/data-engine/src/query/execute.ts`, `query/facets.ts`, `apps/web/src/explore/useChartQuery.ts` | `pnpm perf` (`tests/perf/filter.perf.spec.ts`): harness worker queries + facets 53.3 ms (p95 80.4) + compile/draw 21.5 ms (p95 36); in the app (203,840 rows, incl. the 60 ms debounce) 110–113 ms median (p95 126–148) across runs; Node query 200k rows 12.8 ms, facets 37.2 ms (`packages/data-engine/test/bench.test.ts`) | the budget is on the median; the app's p95 is close to it on this container (it was 132–150 with the data-table view switched off as well, so mostly machine noise) |
| R-5.15 | 50k-point line pans and zooms smoothly (Canvas, LTTB) | ✅ | `packages/chart-engine/src/render/canvas.ts`, `transforms/core.ts` (LTTB), `packages/data-engine/src/query/lttb.ts` | `tests/perf/zoom.perf.spec.ts`: 15.7 ms work per event (p95 30.6), frame interval 16.7 ms | |
| R-5.16 | UI thread kept free: parsing and querying in the worker | ✅ | `apps/web/src/worker/engine.worker.ts`; overlay-only redraw on pointer moves | `packages/chart-engine/test/theme-dom.test.ts › "redraws only the overlay layer, at most once per frame, on pointer moves (M2)"` | exceptions: PDF export of charts (main thread by design of svg2pdf) |
| R-5.17 | Architecture changes recorded as ADRs | ✅ | `docs/adr/0001…0005` | – | |

## §6 Canonical data model

| ID | Requirement | St | Code | Proof | Notes |
|---|---|---|---|---|---|
| R-6.1 | `fact_weekly`: source × hull × team × ISO week with planned, actual, isBlank*, raw*, sourceRef, reportIndex | ✅ (A-7, A-37) | `packages/contracts/src/data/facts.ts` (`FactWeekly`) | `fixtures.test.ts › "maps by header label on the 610 layout…"` | |
| R-6.2 | `fact_weekly` sub-team dimension | 🟡 (A-44) | `FactWeekly.subTeam` (optional), filter tree level in `apps/web/src/filters/FilterPanel.tsx` | `FilterPanel.test.tsx › "adds a sub-team level under a team when the data has sub-teams (m1)"` | none of the current files has a split finer than the 3-digit team (the PvA block is the team), so `subTeam` is empty and the level never appears with real data (review m1, partial) |
| R-6.3 | `fact_psr` with the hierarchy | ✅ (A-38) | `FactPsr` | `pva.golden.test.ts › "parses the PSR long table…"` | |
| R-6.4 | `fact_assignment` with eac, growthPct, floatWeeks, isOverdue, family, department, wbsLevels | ✅ (A-15, A-16) | `FactAssignment`, `packages/data-engine/src/parse/p6.ts` | `p6.golden.test.ts › "derives isOverdue by calendar day (3,581 rows; Query2 3,635) and the first-week share 6.885 %"` | `isOverdue` compares calendar days; `isFirstWeek` added for the workbook measure |
| R-6.5 | `fact_history` with isCountedHull, isCopy, isAfterDataDate | ✅ | `FactHistory` | `p6.golden.test.ts › "flags history after the data date…"` | |
| R-6.6 | `dim_team`, `dim_project`, `dim_week` (ISO year/week, Monday, Sunday, quarter, month, report index/label), `dim_wbs` | ✅ (A-18) | `packages/contracts/src/data/dims.ts`, `packages/data-engine/src/model/dims.ts` | `calendar.test.ts › "builds dim_week with gaps filled and report joins"` | quarter/month of a week = those of its Thursday |
| R-6.7 | Every row keeps file/sheet/cell; "Show source" in tooltips and the check register | ✅ | `sourceRef` on every fact; `apps/web/src/components/SourceDialog.tsx` | `InteractiveChart.test.tsx › "shows a keyboard-reachable tooltip with configured fields and opens Show source (B1)"`; `checks.test.tsx › "…opens a finding's source cells"`; `transforms.test.ts › "keeps every source ref of an aggregated group…"` | |
| R-6.8 | Multiple uploads side by side as datasets | ✅ (A-39) | `packages/data-engine/src/engine.ts`, header dataset switcher | `fixtures.test.ts › "loads files, rejects unknown ones and lists datasets side by side"` | |
| R-6.9 | Compare two uploads of the same type (week-over-week change) | ✅ | X-05 `packages/checks/src/cross/index.ts:418`, P6-26…28, H-09/10; query `union` exposes a `dataset` field | `rebalance-cross.test.ts › "X-05 changes between two uploads of one source"`; `golden.p6.test.ts › "upload-to-upload checks…"`; `query.test.ts › "unions datasets and exposes the dataset field"` | comparison is check- and chart-based; there is no dedicated side-by-side diff page |

## §7 The chart engine

### §7.1 Architecture

| ID | Requirement | St | Code | Proof | Notes |
|---|---|---|---|---|---|
| R-7.1.1 | Pipeline spec → binding/transforms → scales → layout → scene graph → SVG/Canvas → interaction → exporters | ✅ | `packages/chart-engine/src/compile/compile.ts`, `data/`, `scales/`, `layout/`, `render/`, `interaction/` | `packages/chart-engine/test/charts.test.ts` | ADR-0005, `docs/CHART_ENGINE.md` |
| R-7.1.2 | Declarative, versioned (`specVersion`) spec validated by JSON Schema | ✅ | `packages/contracts/src/chart/spec.ts`, `chart/validate.ts` | `packages/contracts/src/chart/chart.test.ts › "validateChartSpec"`, `"migrateChartSpec"` | |
| R-7.1.3 | Binds to semantic field names; resolver reports missing fields; remap dialog | ✅ | `packages/chart-engine/src/data/resolve.ts`, `apps/web/src/templates/RemapDialog.tsx` | `data.test.ts › "reports missing fields with ranked suggestions and type mismatches"`; `templates.test.tsx › "RemapDialog"`; `a11y.spec.ts › "axe on the remap dialog…"` | |
| R-7.1.4 | One scene graph for screen, SVG, PNG, PDF, PPTX | ✅ | `packages/export/src/*` consume `Scene` | `apps/web/e2e/flow.spec.ts` step 7 (PNG width = on-screen width) | |
| R-7.1.5 | Text measured with the real bundled fonts | ✅ | `packages/chart-engine/src/text/measure.ts` (Inter metrics) | `text.test.ts`; `fonts-bundle.test.ts › "are Inter 4.001 with advances equal to the chart engine metrics"` | |
| R-7.1.6 | Labels never overlap (leader lines, hiding, staggering per settings) | ✅ | `layout/label-placement.ts`, `layout/tick-labels.ts` | `layout.test.ts › "never overlaps visible labels; tries alternates, then hides"`, `"moves labels with leader lines…"`, `"honours stagger, hide…"` | |
| R-7.1.7 | Deterministic rendering (stable ids, no randomness) | ✅ | `scene/` id generator | `render.test.ts › "renders a compiled chart identically often (deterministic call log)"`; `svg.test.ts › "is deterministic"` | |
| R-7.1.8 | Renderer automatic (SVG < ~5,000 marks, Canvas above), overridable | ✅ | `compile.ts:668` (`canvasThreshold` 5000) | `charts.test.ts › "chooses Canvas automatically above the mark threshold (overridable)"` | |

### §7.2 Chart catalogue – Excel parity

Snapshots: `packages/chart-engine/test/__snapshots__/` (core) and `…/families/` (light 480×300, dark 320×200);
app-level baselines for every registry type: `apps/web/e2e/visual/charts.visual.spec.ts` (348 baselines).

| ID | Requirement | St | Code | Proof | Notes |
|---|---|---|---|---|---|
| R-7.2.1 | Column/bar: clustered, stacked, 100 % stacked; horizontal and vertical | ✅ | `packages/chart-engine/src/plugins/column.ts` | snapshots `column-clustered`, `column-stacked`, `column-stacked100`, `bar-clustered`, `bar-stacked`; `transforms.test.ts › "normalises 100 % stacks by Σ\|v\|"` | |
| R-7.2.2 | Gap width and overlap | ✅ | `column.ts` | `families.test.ts › "K1 matches the workbook pattern: … up/down bars gap 60"`; preset snapshots | |
| R-7.2.3 | Optional "depth" (pseudo-3-D) style, off by default | ✅ | `column.ts` (oblique depth); true 3-D: `families/three-d.ts`, `geometry/projection3d.ts` (ADR-0006) | snapshot `column-depth`; `three-d.test.ts` (projection maths, culling, painter's order, snapshots `three-d/*`, Canvas/SVG parity, hit-testing with occlusion); export `three-d.test.ts` (SVG, PPTX, PNG, PDF); visual baselines `family-column3d-*`, `family-bar3d-*`, `family-line3d-*`, `family-area3d-*` | Stream G added true 3-D types (`column3d`, `bar3d`, `line3d`, `area3d`) with X/Y rotation, perspective, right-angle axes, depth/height % and six column shapes (CT-07/08/19/25, CO-09); the oblique depth style is unchanged and still off by default |
| R-7.2.4 | Line: straight, smooth, stepped; with/without markers; stacked and 100 % stacked | ✅ | `plugins/line-area-scatter.ts`, `geometry/curves.ts` | snapshots `line-markers`, `line-smooth`, `line-stepped`, `line-stacked`, `line-stacked100` | |
| R-7.2.5 | Area: standard, stacked, 100 % stacked | ✅ | `line-area-scatter.ts` | snapshots `area`, `area-stacked`, `area-stacked100` | |
| R-7.2.6 | Pie, doughnut, pie-of-pie, bar-of-pie | ✅ | `families/pie.ts` | `families.test.ts › "pie-of-pie draws an "Other" slice and two series lines"`; snapshots `families/pie`, `doughnut`, `pie-of-pie`, `bar-of-pie` | 3-D pie done in stream G: `pie3d` and `doughnut3d` (`families/three-d.ts`; snapshots `three-d/pie3d`, `pie3d-exploded`, `doughnut3d`; `three-d.test.ts › "keyboard navigation …"`) (CT-27); pie on a secondary axis done (CO-23, stream H2): `fills-effects.test.ts › "draws the secondary series as a smaller pie over the first, with its own explosion"`, snapshots `h2/pie-secondary`, `families/h2-pie-secondary` (A-146) |
| R-7.2.7 | Exploded slices, first-slice angle, doughnut hole size | ✅ | `pie.ts` | `families.test.ts › "angles sum to 2π from the first-slice angle…"`, `"explodes a slice along its bisector…"` | |
| R-7.2.8 | Scatter: markers only, straight/smooth lines, with/without markers | ✅ | `line-area-scatter.ts` | snapshots `scatter-markers`, `scatter-lines`, `scatter-smooth` | |
| R-7.2.9 | Bubble | ✅ | `families/bubble-radar.ts` | `families.test.ts › "bubble diameter in area and width mode (AL-22)"`, `"hides negative bubbles unless requested"` | |
| R-7.2.10 | Radar: lines, markers, filled | ✅ | `bubble-radar.ts` | `"radar spokes run clockwise from 12 o’clock"`; snapshots `radar-lines/markers/filled` | |
| R-7.2.11 | Surface/contour as heatmap and contour views | ✅ | `families/heatmap.ts` (heatmap, contour, marching triangles) | `"marching triangles: band polygons tile each cell…"`, `"property: isobands partition any cell…"` | |
| R-7.2.12 | Stock: HLC, OHLC candlestick, volume, up/down bars, high-low lines | ✅ | `families/stock.ts` | `"draws candles with up/down fills, wicks and a volume axis"`; snapshots `stock-ohlc-volume`, `stock-hlc` | |
| R-7.2.13 | Histogram (bin width, bin count, overflow/underflow) and Pareto | ✅ | `families/distribution.ts` | `"bins Excel-style with right-closed intervals and overflow/underflow"`, `"property: every value lands in exactly one bin"`, `"Pareto sorts descending (stable) and accumulates to 100 %"` | |
| R-7.2.14 | Box & whisker (inclusive/exclusive quartiles, mean markers, outliers, inner points) | ✅ | `distribution.ts` | `"quartiles of %j match Excel"` (each), `"whiskers stop at the last point inside the 1.5·IQR fences…"`, snapshot `box-whisker-inner` | |
| R-7.2.15 | Waterfall (set as total, connector lines) and funnel | ✅ | `families/waterfall-funnel.ts` | `"running totals with set-as-total points (AL-34)"`, `"draws connectors and Increase/Decrease/Total legend entries"`, `"funnel widths are proportional…"` | |
| R-7.2.16 | Treemap and sunburst | ✅ | `families/hierarchy.ts` | `"property: squarified tiles conserve area…"`, `"sunburst partition spans are proportional within each parent"` | |
| R-7.2.17 | Combo: any mix per series, secondary X and Y axes | ✅ | `compile.ts` (per-series type, `x2`/`y2`), `compile/axes.ts` | snapshot `combo-secondary-x`; `charts.test.ts`; builder combo puts the line on `y2` (`explore/model.test.ts › "maps stacked, combo and time grain"`) | |
| R-7.2.18 | Full Excel parity (research D checklist, `docs/CHART_CATALOGUE.md` §3) | 🟡 | whole engine | catalogue totals: 371 done, 1 partial, 0 not done, 9 app, 5 out of scope, 2 n/a (388) | leftovers round 2026-12-02 closed every not-done id. Stream G (ADR-0006, A-120…A-129): true 3-D column / bar / line / area / pie / doughnut with shapes, rotation, perspective, walls and floor (CT-07/08/19/25/27, CO-09, EL-44, EL-107). Stream H1 (A-130…A-139): title tokens and rich text (EL-03), manual title / legend / label / plot layout with drag handles (EL-05, EL-106, FO-75), per-legend-entry fonts (EL-14), linked axis formats (EL-40), legend key in labels (EL-67), label direction / angle / wrap / margins (EL-79), reset to match style (EL-112), text decorations, fill / outline, effects, spacing, alignment and direction (FO-63…69). Stream H2 (A-140…A-149): series plot order (EL-96), pie on a secondary axis (CO-23), picture and texture fills (CO-06, FO-08), preset / rectangular / path gradients (FO-03/04), compound lines (FO-23), inner and perspective shadows (FO-41/42), distinct patterns (IA-15), accessible-contrast palette (IA-16). Streams E/F: table sort and export (BX-55), named chart styles (CU-35), Gantt collapse and virtualisation (BX-32). Still partial: FO-66 (3-D format / rotation of text; reflection without fade). Out of scope: FO-46…48 bevels, materials, lighting; map charts |
| R-7.2.19 | Map charts | ⛔ | – | `docs/CHART_CATALOGUE.md` §4 | out of scope per SPEC §7.2 |

### §7.3 Chart elements and options

| ID | Requirement | St | Code | Proof | Notes |
|---|---|---|---|---|---|
| R-7.3.1 | Titles (chart, axis) | ✅ | `compile.ts`, `compile/axes.ts` | `inspector.test.tsx › "edits the title (string shorthand becomes an object)"`; flow e2e step 4 | title fill/border not drawn (R-7.5.3) |
| R-7.3.2 | Legends: any position, inside/outside, per-entry hide, order | ✅ | `compile/legend.ts` | `charts.test.ts › "every legend position and the custom legend"`; `layout.test.ts › "arranges entries by order / hidden / labels / reverse"`, `"stacks side legends and places inside / custom legends over the plot"` | per-entry fonts done (EL-14, leftovers H1: `legend.entryStyles`, `text-styles.test.ts` › "legend entries") |
| R-7.3.3 | Axis types: linear, log with base, date (day/week/month/quarter), category | ✅ | `packages/chart-engine/src/scales/axis-scale.ts` | `scales.test.ts › "builds log scales…"`, `"builds ISO-week date scales with Monday ticks and W labels"`, `"supports month, quarter, day and year units…"` | |
| R-7.3.4 | Reverse order; min/max/major/minor units | ✅ | `axis-scale.ts`, `scales/nice.ts` | `charts.test.ts › "axis options: log, reverse, crossesAt, fixed bounds, label rotation, hidden axes"`; `scales.test.ts › "Excel-like nice bounds"` | |
| R-7.3.5 | Crosses at | ✅ | `packages/chart-engine/src/scales/axis-scale.ts` (category crossing, `tickMarkInterval`), `compile/compile.ts` (`sideOf`, value-axis line), `compile/axes.ts` (`followLine`) | `scales.test.ts › "places the crossing (baseline)"`; `excel-parity.test.ts › "moves the value axis to category n (between tick marks: the left edge of category n)"`, `"draws a major tick mark and gridline every n categories"`, `"puts the labels High (top / right) or Low (bottom / left) whatever the crossing"`; snapshot `axis-crossing-interval-high.svg`; `inspector.test.tsx › "edits the tick-mark interval of a category axis"` | value axis crosses at a value / min / max; category axis at category n or the maximum category (EL-22); interval between tick marks (EL-25); label position next to axis / high / low / none (EL-39) |
| R-7.3.6 | Display units with label | ✅ | `axis-scale.ts` | `scales.test.ts › "maps linear values with display units and reverse"` | |
| R-7.3.7 | Number formats | ✅ | `packages/chart-engine/src/format/number-format.ts` | `format.test.ts › "Excel number formats"`; `excel-parity.test.ts › "number formats: fractions, text sections, conditions (AL-50)"` (table-driven) | sections, scaling, percent, scientific, dates, fractions (`# ?/?`, `# ??/??`, fixed denominators), text sections `@` (also applied to table text cells) and `[>=n]` conditions; axis formats "linked to source" (EL-40, leftovers H1: `numberFormatLinked`, `text-styles.test.ts` › "linked to source") |
| R-7.3.8 | Label rotation and interval | ✅ | `layout/tick-labels.ts` | `layout.test.ts › "rotates −45° then −90° then skips labels"`, `"honours stagger, hide, none, fixed rotation and interval"` | |
| R-7.3.9 | Tick marks (none/inside/outside/cross) | ✅ | `compile/axes.ts` | `charts.test.ts › "axis options…"` | |
| R-7.3.10 | Gridlines major/minor on both axes | ✅ | `compile/axes.ts` | snapshots; CHART_CATALOGUE EL-50…54 | |
| R-7.3.11 | Data labels: value, series name, category, percentage, value from field | ✅ | `compile/data-labels.ts` | `charts.test.ts › "renders trendlines, error bars, labels, references, annotations and line elements"`; `families.test.ts › "explodes a slice … and labels percentages"` | |
| R-7.3.12 | Data-label position, leader lines, number format, per-point override | ✅ | `data-labels.ts`, `layout/label-placement.ts` | `layout.test.ts › "moves labels with leader lines in leader mode…"`; `charts.test.ts › "uses palettes, per-point overrides…"` | text direction, angle, wrap, margins and legend key per label set (EL-79, EL-67, leftovers H1: `text-styles.test.ts` › "data labels") |
| R-7.3.13 | Data table under the chart | ✅ | `features/data-table.ts` | `charts.test.ts › "error bar types and data table"` | |
| R-7.3.14 | Trendlines: linear, exponential, logarithmic, polynomial 2–6, power, moving average | ✅ | `features/trendlines.ts`, `stats/regression.ts` | `regression.test.ts › "polynomial orders 2–6 recover exact polynomials…"`, `"exponential recovers y = 3e^(0.5x)…"`, `"logarithmic and power"`, `"moving average…"` | |
| R-7.3.15 | Trendline forecast forward/backward; equation and R² | ✅ | `trendlines.ts` | `regression.test.ts › "linear with a fixed intercept…"`; `charts.test.ts` (trendline snapshot) | |
| R-7.3.16 | Error bars: fixed, percentage, SD, SE, custom from fields; plus/minus/both; cap | ✅ | `features/error-bars.ts` | `charts.test.ts › "error bar types and data table"` | |
| R-7.3.17 | Up/down bars, high-low lines, drop lines, series lines | ✅ | `features/lines.ts` | `charts.test.ts › "renders trendlines, … and line elements"`; `families.test.ts › "pie-of-pie … two series lines"` | |
| R-7.3.18 | Hidden/empty cells: gap, zero, connect; `#N/A` as gap | ✅ | `data/bind.ts` | `data.test.ts › "handles empty cells and stacking (gap / zero, stacked, 100 %)"`, `"detects missing values incl. #N/A"` | |
| R-7.3.19 | Switch row/column | ✅ | `bind.ts` | `data.test.ts › "switches rows and columns"` | |
| R-7.3.20 | "Select data" with series and category ranges | ✅ | field wells `apps/web/src/explore/builderStore.ts`; `encodings` | `explore.test.tsx › "accepts a field dropped on a well"` | |
| R-7.3.21 | Sort and chart filters | ✅ | `bind.ts` | `data.test.ts › "sorts and filters categories, hides series"` | top-N "others" in the query layer (`query.test.ts › "keeps the top N groups, with an Other bucket on request"`), not in the engine (BX-94) |
| R-7.3.22 | Chart styles and colour palettes | ✅ | `packages/chart-engine/src/theme/themes.ts`, `theme/chart-styles.ts`, `packages/inspector/src/palette.tsx` (`ChartStyleGallery`, grouped palette picker) | `theme-dom.test.ts › "ships colour-blind-safe palettes…"`; `excel-parity.test.ts › "every Chart Style validates, compiles and replaces (not stacks) the previous one"`, `"ships Colorful 1–4 and Monochromatic 1–13 with eight colours each"`, snapshots `chart-style-6.svg`, `chart-style-8.svg`; `inspector.test.tsx › "shows the gallery for the whole chart and applies a style in one undoable step"` | named chart styles of your own: Explore → Chart style → Save as chart style / Apply (`explore/chartStyle.ts`, `chartStyle.test.tsx`, CU-35, A-106); ten named Chart Styles (areas, outlines, gridlines, axis lines, data labels, legend, colour set) applied from the inspector; palettes calm, Okabe–Ito, Office 2013–2022 / 2023+, Colorful 1–4, Monochromatic 1–13, Accessible contrast (IA-16, stream H2) and a palette editor |
| R-7.3.23 | Plot-area and chart-area fill and border | ✅ | `compile.ts` | `inspector.test.tsx › "every element renders an inspector"` | manual plot-area inner layout (EL-106, leftovers H1: `style.plotAreaLayout`, `text-styles.test.ts` › "manual inner plot-area layout") |
| R-7.3.24 | Chart templates | ✅ | template definitions, `apps/web/src/pages/TemplatesPage.tsx` | flow e2e step 5–6 | |

### §7.4 Beyond Excel

| ID | Requirement | St | Code | Proof | Notes |
|---|---|---|---|---|---|
| R-7.4.1 | Shaded gap: two series, one colour where A > B, another where B > A | ✅ | `packages/chart-engine/src/plugins/shaded-gap.ts`, `geometry/shaded-gap.ts` | `charts.test.ts › "fills both band colours, breaks at the gap and labels the last point"` | |
| R-7.4.2 | Exact crossover points by linear interpolation | ✅ | `geometry/shaded-gap.ts` | `shaded-gap.test.ts › "splits exactly at a linear crossing"`; property `"colour switches only at crossings, and crossings lie on both lines"`, `"band area equals ∫\|A − B\|…"` | |
| R-7.4.3 | Stepped lines, missing values break the band, negative values | ✅ | same | `"stepped lines cross at the riser x"`, `"supports step-before, step-middle and mixed curves"`, `"missing values break the band; negatives work"`; property `"no polygon spans a gap…"` | |
| R-7.4.4 | Legend entries for both band colours | ✅ | `shaded-gap.ts` | `charts.test.ts › "builds the preset with sensible defaults"` | |
| R-7.4.5 | Optional last-point label with gap and %; optional gap bars on a secondary axis | ✅ | `shaded-gap.ts` (`gapBars`), `families/presets.ts` | `charts.test.ts › "fills both band colours, … labels the last point"`; snapshot `shaded-gap-stepped-gapbars` | |
| R-7.4.6 | One-click preset "Planned vs Actual (shaded gap)", first in the gallery | ✅ | `presets.ts` (`plannedVsActualShadedGap`), `apps/web/src/integration/charts.tsx` | `explore/model.test.ts › "puts the shaded-gap preset first…"`; `explore.test.tsx › "opens Planned vs Actual data on the shaded-gap preset, first in the gallery…"`; flow e2e step 3 | |
| R-7.4.7 | S-curves with forecast (recent rate, chosen rate) and forecast cone | ✅ | `families/planning.ts` (`sCurve`) | `families.test.ts › "S-curve forecast: completion = data date + remaining / rate (BX-21..23)"`; snapshot `s-curve-forecast` | |
| R-7.4.8 | Variance bars/arrows, dumbbell, lollipop, bullet | ✅ | `planning.ts` | `"variance colours by polarity…"`; snapshots `variance-bars`, `variance-arrows`, `dumbbell`, `lollipop`, `bullet` | |
| R-7.4.9 | Capacity vs demand: demand columns, capacity line, backlog on secondary axis, red where demand > capacity | ✅ | `planning.ts` (`capacityDemand`) | `"variance colours by polarity; capacity splits columns above capacity"`; snapshot `capacity-demand` | |
| R-7.4.10 | Heatmaps: team × week, calendar, check severity | ✅ | `families/heatmap.ts` | `"maps sequential, diverging, banded and ordinal colours"`, `"calendar: 2026 renders 53 ISO-week columns"`; snapshot `severity-heatmap`; template `builtin:quality.dashboard` | |
| R-7.4.11 | Small multiples by any field, shared or independent scales | ✅ | `families/facet.ts` | `"facets: grid shape, one panel per value, shared y domain"`; snapshots `small-multiples`, `small-multiples-independent` | |
| R-7.4.12 | Gantt: planned vs remaining bars, data-date line, milestones, float shading | ✅ | `families/gantt.ts` | snapshot `families/gantt` (+dark); `packages/chart-engine/test/gantt.test.ts`; `apps/web/src/components/gantt.test.tsx` | WBS summary rows collapse by click / Enter (per chart, `options.gantt.collapsedGroups`) and long lists (> 150 activities) are virtualised on screen; exports keep every row (BX-32, A-118) |
| R-7.4.13 | Sankey hull → family → team | ✅ | `families/sankey.ts` | `"conserves flow per node…"`, property `"inflow equals outflow at every intermediate node…"` | |
| R-7.4.14 | Marimekko, slope chart | ✅ | `families/marimekko.ts`, `planning.ts` | `"Marimekko widths sum to 1…"`, `"spreads slope labels without overlaps…"` | |
| R-7.4.15 | Control chart: mean ± kσ, rule violations highlighted | ✅ | `families/control.ts` | `"XmR sigma = MR̄ / 1.128…"`, WE1–4 / N1–8 tests, `"rule sets and highlighted violations with rule ids"` | |
| R-7.4.16 | Sparklines in tables; KPI tiles with deltas | ✅ | `families/compact.ts`, `families/table.ts` | `"KPI figures with polarity and thresholds"`; snapshots `sparkline-line`, `sparkline-winloss`, `kpi` | |
| R-7.4.17 | Reference lines and bands on any axis (targets, capacity, data date, milestones, W14/W36) | ✅ | `features/reference.ts` | `charts.test.ts › "renders … references…"`; Productivity/Review templates mark W14/W36 | |
| R-7.4.18 | Annotations pinned to data points, surviving re-binding | ✅ | `features/annotations.ts` (anchors by semantic key) | `charts.test.ts`; `gaps.test.ts › "callout label shapes point a wedge at the data point (EL-78)"` | |
| R-7.4.19 | Scenario overlay (two rebalancing scenarios on one chart) | ✅ | `presets.ts` (`scenarioOverlay`, `capacityScenarios`) | preset snapshot `preset-capacity-scenarios`; template `builtin:rb.scenarios` | |
| R-7.4.20 | Tables and pivots as visuals: conditional formatting, totals/subtotals, frozen headers, export | ✅ | `families/table.ts` (`options.table.sort`, `tableRows`), `components/InteractiveChart.tsx`, `components/SpecChart.tsx` (`SpecTable`), `exports/ChartExportMenu.tsx` (Table CSV / Excel), `packages/export/src/csv/export-csv.ts` | `"conditional formats: colour scale, data bars and icon sets"`, `"pivot matrix with totals and distinct counts"`, `"table shows a frozen header…"`; `test/table-sort.test.ts` (4 tests); `pages/streamE.test.tsx › "Explore: a header click sorts ascending, then descending, then data order…"`, `"a dashboard tile keeps its own sort and exports the table as shown to CSV"`, `"template tables (HTML) sort by header buttons…"`; `csv/export-csv.test.ts`; Excel "summary as shown" (R-12.12) | in-visual sort and Export table done (BX-55, A-105) |

### §7.5 Customization

| ID | Requirement | St | Code | Proof | Notes |
|---|---|---|---|---|---|
| R-7.5.1 | Inspector panel for every element | ✅ | `packages/inspector/src/schema.ts`, `Inspector.tsx`; mounted in `apps/web/src/shell/Inspector.tsx` | `packages/inspector/src/core.test.ts › "every element type has an inspector with at least one property (CU-01)"`; `explore.test.tsx › "mounts the element inspector: clicking a mark selects it…"`, `"selects the whole chart from the element picker and edits the shaded-gap band colour"` | |
| R-7.5.2 | Fill (solid, linear/radial gradient, pattern); stroke (colour, width, dash, cap, join); markers | ✅ | `packages/inspector/src/editors.tsx` | `inspector.test.tsx › "fill editor: solid → linear gradient with stops → pattern"`, `"stroke editor: arrows, cap/join…"`; `gaps.test.ts › "defines all 54 OOXML presets…"` | rectangular/path gradients, preset gradients, textures and picture fills done (FO-03/04/08, stream H2): `h2.test.tsx › "rectangular and path gradients keep their stops; presets fill in editable stops"`, `"texture: pick one of 24, scale and transparency"`, `"picture editor: file → embedded fill …"`; compound lines `"stroke editor sets the compound type"` |
| R-7.5.3 | Fill and border drawn on every element | ✅ | `compile.ts`, `compile/title-box.ts`, `compile/axes.ts` | `title-box.test.ts` (box geometry and padding, plot area shrinks, SVG snapshot `title-boxes.svg`, Canvas paint calls) | chart, subtitle and axis titles draw their fill, border, corner radius, padding and effect (EL-05); manual title size/position done (leftovers H1: `TitleSpec.layout`, `text-styles.test.ts` › "manual layout", Explore handles `textLayout.test.tsx`) |
| R-7.5.4 | Fonts (family from the bundled set, size, weight, colour, style) | ✅ | `editors.tsx` (`FONT_FAMILIES`) | `inspector.test.tsx › "effects, spacing, marker, font and JSON editors produce values"`; flow e2e step 4 | Inter is the bundled, measured family; Arial/Calibri/Aptos/system-ui are offered but measured with Inter metrics |
| R-7.5.5 | Opacity, corner radius, shadows, padding and margins | ✅ | `editors.tsx`, `packages/inspector/src/style.ts` | `theme-dom.test.ts › "merges styles deeply for font/stroke/marker/shadow"`; `gaps.test.ts › "glow and soft edges become centred shadow defs…"` | |
| R-7.5.6 | Per-series and per-point overrides | ✅ | `packages/inspector/src/paths.ts`, `selection.ts` | `core.test.ts › "ensures element entries (series, point overrides…)"`; `charts.test.ts › "uses palettes, per-point overrides…"` | |
| R-7.5.7 | Theme system with tokens; light and dark generated together | ✅ | `packages/chart-engine/src/theme/themes.ts`, `apps/web/src/theme/tokens.ts` | `theme-dom.test.ts › "generates light and dark together with the same structure"`; `tokens.test.ts` | |
| R-7.5.8 | Colour-blind-safe default palettes and a palette editor | ✅ (A-40) | `themes.ts`, `packages/inspector/src/palette.tsx` | `palette-contrast.test.ts` (≥ 3:1 both modes); `inspector.test.tsx › "palette editor: custom colours, reorder, import, warnings"`; `core.test.ts › "CVD simulation collapses red/green…"` | Okabe–Ito/Office palettes kept as published, editor warns |
| R-7.5.9 | Undo/redo for every change | ✅ | `apps/web/src/state/commandStack.ts`, `explore/builderStore.ts` | `commandStack.test.ts › "every builder change is undoable, and copy/paste style is one step"` | |
| R-7.5.10 | Copy/paste style between charts; format painter | ✅ | `packages/inspector/src/style.ts` | `core.test.ts › "copies formatting only…"`, `"format painter across compatible elements…"`; `commandStack.test.ts › "format painter applies the copied style once"` | |
| R-7.5.11 | Keyboard shortcuts | ✅ | `apps/web/src/shell/shortcuts.ts`, `ShortcutsDialog.tsx` | `explore.test.tsx › "renders landmarks, toggles the theme and navigates with shortcuts"`; `a11y.spec.ts` keyboard flow (Ctrl+S) | |
| R-7.5.12 | Live preview while editing | ✅ | Explore re-compiles on every inspector change | `explore.test.tsx › "mounts the element inspector…"` | |

### §7.6 Interaction

| ID | Requirement | St | Code | Proof | Notes |
|---|---|---|---|---|---|
| R-7.6.1 | Hover tooltips with configurable fields and a "Show source" link | ✅ | `packages/chart-engine/src/interaction/controller.ts`, `apps/web/src/components/InteractiveChart.tsx`, `SourceDialog.tsx` | `InteractiveChart.test.tsx › "shows a keyboard-reachable tooltip with configured fields and opens Show source (B1)"`; `explore/model.test.ts › "round-trips tooltip fields…"` | |
| R-7.6.2 | Crosshair | ✅ | `controller.ts`, overlay layer in `dom/mount.ts` | `interaction.test.ts › "hover emits a shared tooltip model; crosshair follows the pointer"` | |
| R-7.6.3 | Zoom and pan: wheel, drag, buttons, reset | ✅ | `controller.ts`, `InteractiveChart.tsx` | `interaction.test.ts › "wheel / button zoom, pan and reset produce viewports"`; `InteractiveChart.test.tsx › "zoom buttons recompile the chart … reset restores it (M1)"`, `"the wheel does not block page scrolling unless…"` | |
| R-7.6.4 | Brush to select a week range | ✅ | `controller.ts`; `apps/web/src/filters/WeekRange.tsx` | `InteractiveChart.test.tsx › "a brush across week categories sets the global week range (M1)"` | |
| R-7.6.5 | Click a mark to cross-filter the whole dashboard | ✅ | `apps/web/src/filters/filterStore.ts` (`crossFilter`), `pages/DashboardsPage.tsx` | `interaction.test.ts › "click cross-filters (toggle / additive / clear)…"`; `filters/model.test.ts › "merges global, pinned and cross-filter clauses…"` | no e2e test clicks a mark to cross-filter |
| R-7.6.6 | Legend click toggles series | ✅ | `controller.ts` → `hiddenSeries` | `interaction.test.ts › "legend toggle feeds hiddenSeries back to the compiler (M1)"` | |
| R-7.6.7 | Keyboard navigation of marks | ✅ | `controller.ts`, `a11y/mark-list.ts` | `interaction.test.ts › "keyboard navigation moves focus across points and series"`; `gaps.test.ts › "Canvas accessible mark list (IA-10)"` | |
| R-7.6.8 | Accessible description: auto text summary | ✅ | `packages/chart-engine/src/a11y/describe.ts`, `render/svg.ts` (`<title>`/`<desc>`), labelled marks | `charts.test.ts › "produces an accessible description and data table"`; `render.test.ts › "labelled marks get a role…"` | |
| R-7.6.9 | Data-table view for screen readers | ✅ | `apps/web/src/components/InteractiveChart.tsx` (`ChartTableView`) | `InteractiveChart.test.tsx › "renders the engine data-table view under the chart, hidden until "View as table" (R-7.6.9)"`; `chartTableView.test.tsx` (Explore, template dashboard tiles, template report items); axe (`smoke.spec.ts`, `a11y.spec.ts`) runs with the tables present | every engine chart renders `scene.meta.description` (summary + table with caption, column and row headers), visually hidden and shown with "View as table" (`aria-expanded`); it updates a frame after the chart. HTML table and KPI tiles are tables already |
| R-7.6.10 | Respect `prefers-reduced-motion`; smooth transitions otherwise | ✅ | `dom/mount.ts`, `interaction/transition.ts`, `apps/web/src/theme/tokens.ts` | `theme-dom.test.ts › "mounts Canvas when requested and skips transitions with reduced motion"`; `interaction.test.ts › "interpolates matching marks and fades in new ones"` | |

## §8 Checks and the rule-based reasoning engine

### §8.1 How it works

| ID | Requirement | St | Code | Proof | Notes |
|---|---|---|---|---|---|
| R-8.1.1 | Check library runs automatically in the worker on every upload | ✅ | `apps/web/src/worker/composeEngine.ts`, `packages/checks/src/run.ts` | `composeEngine.test.ts › "a newer check run cancels the older one…"`, `"checks the selected or newest upload per slot…"`, `"the same distinct data gives the same register in any upload order…"` | 3,463 ms for all 101 checks (before X-07) on the real upload, chunked and cancellable |
| R-8.1.2 | Checks page: register with filters, severity, counts, evidence | ✅ | `apps/web/src/pages/ChecksPage.tsx` | `checks.test.tsx › "Checks page"` | |
| R-8.1.3 | Badges on charts | ✅ (A-46) | `apps/web/src/components/ChartFindings.tsx` | `ChartFindings.test.tsx › "scopes findings by the chart table and its team filters"`, `"shows the count and opens the register filtered to the chart"` | |
| R-8.1.4 | Badges on filter values (red dot for a High finding) | ✅ | `apps/web/src/filters/FacetList.tsx`, `checks/src/run.ts` (`badgesOf`) | `FilterPanel.test.tsx › "shows faceted counts and red/amber dots…"`; `engine.test.ts › "badgesOf keeps the highest severity…"` | |
| R-8.1.5 | Each check: id, name, datasets, description, logic, editable thresholds with defaults, severity, output rows with source references | ✅ | `packages/checks/src/define.ts`, `packages/contracts/src/checks/check.ts` | `engine.test.ts › "definitions are complete: group, logic, severity rules, preset, thresholds within their bounds"` | |
| R-8.1.6 | "Show me" opens a pre-filtered chart that demonstrates the finding | ✅ | `apps/web/src/checks/showMePresets.ts` (27 presets), `checks/ShowMePanel.tsx`, `checks/showMe.ts`, `pages/ExplorePage.tsx` | `showMePresets.test.ts › "names a preset for every check (the catalogue uses 26 ids, 27 with the rebalancing results)"`, `"query rows from the table they name with no missing field, compile without errors and resolve the findings’ filters"`; `showMe.test.tsx › "opens the preset of a P6 assignment finding on Explore"`, `"opens the preset of a P6 history finding on Explore"`, `"shows a notice for an unknown preset id instead of drawing another chart"` | every preset id named by a check, finding or insight resolves to a chart on the table that shows it – fact_weekly / fact_psr / fact_assignment / fact_history, the Review register, the rebalancing result, the check run (`quality.findings`) or a two-source comparison by team (X checks) – with the finding's filter and check applied; an unknown id shows a notice (no silent fallback) |
| R-8.1.7 | Threshold profiles saved as definitions on the backend | ✅ | `apps/web/src/pages/SettingsPage.tsx` (`checkProfile`) | `startup.test.ts › "a profile chosen in Settings overrides the team default for the session"` | |
| R-8.1.8 | A profile can be set as the team default (and is applied) | ✅ | `apps/web/src/state/startup.ts`; `server/src/Chartmaker.Api/DefinitionEndpoints.cs` set-default | `startup.test.ts › "applies the team-default profile to the automatic check run and labels it (M4)"`; `ListAndVisibilityTests.cs › SetDefaultMarksOneTeamDefaultPerType` | |
| R-8.1.9 | Insights panel: deterministic templates; shows rule, numbers, thresholds, next step (Bottlenecks fix/confirm/prevent texts) | ✅ (A-21) | `packages/checks/src/insights/index.ts`, `insights/bottlenecks.ts`, `apps/web/src/pages/InsightsPage.tsx` | `insights.test.ts › "renders the spec §8.1 example for 618 from the data (64 %, not 65 %)"`, `"P6 and history rules with Bottlenecks next steps"` | the data gives 64 %, not 65 % |
| R-8.1.10 | Findings ranked by severity and impact (hours) | ✅ | `insights/index.ts` | `insights.test.ts › "ranks by severity, then impact hours, then id…"` | |
| R-8.1.11 | "Top findings" for the current filters | ✅ | `packages/checks/src/scope.ts` | `insights.test.ts › "Top findings follow the current filter"`; `engine.test.ts › "scope"` | `flagged` and `rating` clauses are ignored by the scope (CHECKS.md §9) |
| R-8.1.12 | Empty scopes say "not enough data", never error | ✅ | `packages/checks/src/util/result.ts` | `engine.test.ts › "every check answers "not enough data" (never throws) on an empty upload"`; `pva-checks.test.ts › "empty scope → not-enough-data"`; `psr.test.ts` (PVA-25 under scope, m5) | |

### §8.2 Planned vs Actual / PSR checks (`packages/checks/src/pva/`, `src/psr/`)

| ID | Requirement | St | Code | Proof | Notes |
|---|---|---|---|---|---|
| R-8.2.1 | PVA-01 ratio bands Under < 0.85 / On plan / Over > 1.15 by team, sub-team, hull, week, rolling | ✅ | `pva/ratio.ts:101` | `pva-checks.test.ts › "bands at the boundaries: 0.85 and 1.15 are On plan…"` | |
| R-8.2.2 | PVA-02 gap weekly/cumulative; weeks since the sign changed | ✅ | `pva/ratio.ts:244` | `"weeksSameSign counts weeks since the cumulative sign last changed"`, `"reports when the sign held… (8 → yes, 7 → no)"` | |
| R-8.2.3 | PVA-03 worked at zero Planned [Review > 5 %, High > 20 %] | ✅ | `pva/review-checks.ts:21` | `"boundaries: 5 % none, just above → review, 20 % review, just above → high"`, `"blank Planned is not zero"` | |
| R-8.2.4 | PVA-04 spike share W14/W36 [High > 50 %; Good ≤ 25 %] + automatic spike detection | ✅ (A-29) | `review-checks.ts:131` | `"boundaries: 25 % none…"`, `"auto-detects weeks above 5× the median nonzero week or above 20 % of the total"`, `"honours an edited spike-week list"` | |
| R-8.2.5 | PVA-05 timing-adjusted ratio, labelled "timing sensitivity" | ✅ | `ratio.ts:325` | `"renders the workbook sentence"`; golden 85.8 % | |
| R-8.2.6 | PVA-06 negative pairs register, two-sided vs one-sided | ✅ | `review-checks.ts:255` | `"lists every negative pair with its class and cells"`; golden 54 rows | |
| R-8.2.7 | PVA-07 one-sided blanks excluding leading/trailing | ✅ | `review-checks.ts:327` | `"one-sided blanks between reported slots are high; leading/trailing blanks are not"` | |
| R-8.2.8 | PVA-08 internal gaps | ✅ | `review-checks.ts:406` | `"internal gaps are high"` | |
| R-8.2.9 | PVA-09 non-numeric entries; `#N/A` future suppression counted separately | ✅ | `review-checks.ts:418` | `"non-numeric entries are high; #N/A in total rows is an info count per sheet"` | |
| R-8.2.10 | PVA-10 active pairs [Insufficient < 10] | ✅ (A-12) | `review-checks.ts:502` | `"review when 0 < active < 10 (boundary 9 / 10), not when 0"` | active = Planned ≠ 0 OR Actual ≠ 0 (workbook definition) |
| R-8.2.11 | PVA-11 rating order, colours, reproduce all 62 workbook ratings | ✅ | `review-checks.ts:547`, `pva/review.ts`; colours in `packages/contracts/src/checks/severity.ts` | `pva-review.test.ts › "PVA-11 rating precedence…"` (9 boundary tests); `golden.pva.test.ts › "reproduces all 62 data-confidence ratings"`; `catalogues.test.ts › "has a colour for every rating"` | distribution: Review 35, High review 12, Good 2, No evidence 6, Insufficient 5, Not comparable 2 |
| R-8.2.12 | PVA-12 recent window [last 4 reported] vs YTD; flag YTD ≥ 1 and recent < 0.9 | ✅ (A-10, A-45) | `review-checks.ts:642` | `"flags YTD ≥ 1 with recent < 0.9…"`, `"boundaries: recent exactly 0.9…"`, `"report-index and last-n-reported windows"`; `checks.test.tsx › "PVA-12 recent window (m6)"` | default = workbook slots 40–43 (reproduces 0.8767); "Last 4 reported weeks" is a one-click override on the Checks page (1.0046 on the sample) |
| R-8.2.13 | PVA-13 streak of weeks Actual > Planned (rebuilds the `#VALUE!` KPI) | ✅ | `review-checks.ts:789` | `"sheetStreak counts weeks with Actual > Planned, longest and current streak"` | |
| R-8.2.14 | PVA-14 header label ≠ position, duplicated or skipped labels | ✅ | `pva/structure.ts:71` | `pva-structure.test.ts › "headerIssues finds mismatches, duplicates and skipped labels"` | |
| R-8.2.15 | PVA-15 totals reconciliation [0.5 h] | ✅ | `structure.ts:225` | `"flags differences above the tolerance and #N/A on one side"`; `pva.golden.test.ts › "reconciles block totals … (0 differences)"` | |
| R-8.2.16 | PVA-16 early stop per hull | ✅ | `pva/coverage.ts:29` | `"PVA-16 flags early stops and late starts per hull"` | |
| R-8.2.17 | PVA-17 indirect/supervisor/fixed-price excluded; fixed-price without Actual expected | ✅ | `structure.ts:377` | `"fixed-price sheets, not-comparable, supervisor and Indirect codes"` | |
| R-8.2.18 | PVA-18 PSR roll-up Code → Group → Category → Yard Total | ✅ (A-38) | `psr/index.ts:54` | `psr.test.ts › "Yard Total excludes fixed-price and indirect categories…"`, `"1 h < diff ≤ 3 h is info; > 3 h is review"` | |
| R-8.2.19 | PVA-19 period vs cumulative [1 h] | ✅ | `psr/index.ts:155` | `"Period(w) ≈ Overall(w) − Overall(w − 1) within 1 h"` | |
| R-8.2.20 | PVA-20 Prod % recomputation; % Comp decreasing or > 100 | ✅ | `psr/index.ts:236` | `"Prod % within 0.1 points; % Comp decreasing (blank skipped) or above 100"` | |
| R-8.2.21 | PVA-21 report-week calendar: missing, combined, unexpected weekday | ✅ (A-20) | `psr/index.ts:367` | `"missing reports, repeated weeks, combined weeks, late and unusual dates, row conflicts"` | reports are published Tue–Fri (DD §6) |
| R-8.2.22 | PVA-22 robust outliers (modified z via MAD > 3.5) | ✅ | `ratio.ts:395` | "flags \|modified z\| > 3.5…" | |
| R-8.2.23 | PVA-23 trend: rolling 4-week ratio slope, 3+ deteriorating windows | ✅ | `ratio.ts:506` | `"rollingRatios and a falling rolling ratio"` | |
| R-8.2.24 | PVA-24 sub-team blocks sum to the team's ALL TABLES rows | ✅ | `structure.ts:304` | `pva-structure.test.ts › "PVA-15 totals reconciliation / PVA-24 sub-team vs team"` | |
| R-8.2.25 | PVA-25 name drift (Info) | ✅ | `psr/index.ts:531` | `psr.test.ts › "PVA-25: several PSR descriptions per code…"`, `"PVA-25 falls back to the team master name history"` | |
| R-8.2.26 | PVA-26 teams present in one hull/source only (Info) | ✅ | `coverage.ts:111` | `"PVA-26 lists production codes in one source only…"` | |
| R-8.2.27 | Further PvA/PSR checks found in Phase 0 (PVA-27…38) | ✅ (A-29, A-48) | `structure.ts`, `coverage.ts`, `psr/index.ts`, `pva/charts.ts`; chart inventory `packages/data-engine/src/io/xlsx/charts.ts` | `pva-structure.test.ts` (PVA-27/28/29/30–32/37/38), `pva-charts.test.ts` (PVA-33, every issue kind), `psr.test.ts` (PVA-34/35/36); golden `pva-charts.golden.test.ts` (237 charts equal to `pva-chart-inventory.csv`) and `golden.pva.test.ts` (PVA-33: chart175/176 in the 630 band, 36 unnamed-series, 30 trapped-label charts) | all 12 work; PVA-33 audits the reader's chart inventory (series references vs blocks, titles, sheets, dashboard bands, unnamed series, trapped labels) |

### §8.3 P6 assignment checks (`packages/checks/src/p6/assignments.ts`)

| ID | Requirement | St | Code | Proof | Notes |
|---|---|---|---|---|---|
| R-8.3.1 | P6-01 growth ≥ 15 %, EAC and VAC by assignment/team/family/hull | ✅ | `:55` | `p6.test.ts › "growth boundary 15 % and team/family severity by budget size"`; golden `"P6-01 growth"` | |
| R-8.3.2 | P6-02 Completed with Remaining > 0 | ✅ | `:156` | `"P6-02 Completed with Remaining"` | |
| R-8.3.3 | P6-03 Not Started with Actual or Actual Start | ✅ | `:177` | `"P6-03 Not Started with actuals or an actual start"` | |
| R-8.3.4 | P6-04 zero budget with hours | ✅ | `:199` | `"P6-04 unbudgeted work: review from 100 h, info below"` | |
| R-8.3.5 | P6-05 In Progress with zero Remaining | ✅ | `:226` | `"P6-05 In Progress with zero Remaining"` | |
| R-8.3.6 | P6-06 remaining hours with zero remaining duration | ✅ | `:248` | `"P6-06 zero remaining duration (exact serial) and the same-day variant"` | |
| R-8.3.7 | P6-07 overdue stacked in the first plan week [Info > 5 %, Review > 15 %] | ✅ (A-15) | `:286` | `"team and overall bands: 5 % none, > 5 % info, 15 % info, > 15 % review"`; golden 6.885 % | |
| R-8.3.8 | P6-08 Remaining Finish after the milestone month | ✅ | `:389` | `"flags 600s remaining work finishing after the month end"` | |
| R-8.3.9 | P6-09 hours on zero/negative float [Review ≥ 30 %]; weighted float in weeks | ✅ (A-16) | `:434` | `"team share ≥ 30 % (boundary) and hours-weighted float in weeks"` | |
| R-8.3.10 | P6-10 actual dates after data date / out of order | ✅ | `:517` | `"P6-10 actual dates after the data date or out of order"` | |
| R-8.3.11 | P6-11 finish before start (planned, remaining, early) | ✅ | `:568` | `"P6-11 finish before start (with time of day)"` | |
| R-8.3.12 | P6-12 missing Team; non-6 teams excluded with hours shown | ✅ | `:616` | `"P6-12 missing (high) and non-600s teams (info)"` | |
| R-8.3.13 | P6-13 team vs resource (Info), team vs department | ✅ | `:650` | `"department mismatches are review, team ≠ resource info with kinds"` | |
| R-8.3.14 | P6-14 duplicate `taskrsrc_id`; same task + resource twice | ✅ | `:742` | `"duplicate ids and same task + resource twice"` | |
| R-8.3.15 | P6-15 data date differs between projects | ✅ | `:815` | `"more than one data date"` | |
| R-8.3.16 | P6-16 calendar hours/week ≠ 40 | ✅ | `:855` | `"P6-16 non-standard calendar"` | 48 h for team 671 (DD §6) |
| R-8.3.17 | P6-17 back-charge codes 607/655 share and margin effect | ✅ | `:879` | `"P6-17 shares and the overrun with and without the back-charge teams"` | |
| R-8.3.18 | P6-18 slippage RF vs PF by team and WBS | ✅ | `:952` | `"P6-18 raw-serial slippage, later/earlier and team review above 30 days"` | |
| R-8.3.19 | P6-19 largest assignments (top 1 %) and longest durations | ✅ | `:1056` | `"P6-19 top share of remaining hours and longest durations"` | |
| R-8.3.20 | P6-20 status inconsistent within a task | ✅ | `:1126` | `"P6-20 status inconsistent within a task"` | |
| R-8.3.21 | P6-21 rate needed vs recent 26-week average | ✅ | `:1157` | `"review for need > recent, high for > 1.5 × or no recent history"`; golden `"P6-21 rate needed vs recent"` | |
| R-8.3.22 | Further P6 checks (P6-22…31) | ✅ (A-29) | `assignments.ts`, `p6/diff.ts` | `"P6-22 / P6-23 / P6-25 / P6-31"`, `"P6-24 bracket code vs department"`, `"P6-26 / P6-27 / P6-28 between two uploads"`, `"P6-29 / P6-30…"` | |

### §8.4 P6 history checks (`packages/checks/src/history/index.ts`)

| ID | Requirement | St | Code | Proof | Notes |
|---|---|---|---|---|---|
| R-8.4.1 | H-01 negative weekly hours, "netted into weekly totals" | ✅ | `:56` | `history.test.ts › "info per project; review when a single row is below −5,000 h (boundary)"` | |
| R-8.4.2 | H-02 periods after the data date | ✅ | `:135` | `"uses the assignment data date, else the rows’ flag"` | |
| R-8.4.3 | H-03 missing weeks; periods not Mon–Sun / not 7 days | ✅ | `:192` | `"missing Mondays are review; malformed periods high"` | |
| R-8.4.4 | H-04 hours on uncounted hulls (last 26 weeks); exact duplicates of a real hull | ✅ | `:312` | `"recent 600s hours on projects not counted, and exact-duplicate projects"` | |
| R-8.4.5 | H-05 spike-and-reversal (> 2× 13-week median, reversal within 2 weeks) | ✅ | `:420` | `"spikeReversals: spike > 2 × median…"`, `"per project × team and per team series…"` | needs 13 full prior weeks |
| R-8.4.6 | H-06 department codes mixed with team codes | ✅ (A-14) | `:500` | `"H-06 info per 6x00 code; high when a row equals its family sum"` | |
| R-8.4.7 | H-07 hours per activity outliers | ✅ | `:579` | `"H-07 log-scale modified z within teams of ≥ 10 rows"` | |
| R-8.4.8 | Further history checks (H-08…14) | ✅ (A-13, A-29) | `:747`…`:1071` | `history.test.ts › "H-08 counted hull duplicates another hull"`, `"H-09 / H-10…"`, `"H-11 / H-12 / H-13 / H-14"`; golden `"H-08: T.120 vs S.040 94.68 %…"` | |

### §8.5 Rebalancing checks (RB-01…12, `packages/rebalance/src/checks.ts`, `packages/checks/src/rebalance/index.ts`)

| ID | Requirement | St | Code | Proof | Notes |
|---|---|---|---|---|---|
| R-8.5.1 | Rows loaded per table (RB-01, RB-02) | ✅ | `rebalance/src/checks.ts` | `packages/rebalance/src/checks.test.ts › "every failing status with the workbook wording"`; golden `"RB-01 … RB-12 reproduce the Results data checks…"` | |
| R-8.5.2 | Team codes stored as text (RB-03) | ✅ | same | same | always "Text" from canonical rows (CHECKS.md §9) |
| R-8.5.3 | Remaining 600s hours on projects not listed (RB-04) | ✅ | same | same; `run.test.ts › "…unlisted project/family"` | |
| R-8.5.4 | Remaining hours in families not listed (RB-05) | ✅ | same | same | |
| R-8.5.5 | Quarterly grid total − remaining with margin ≈ 0 (RB-06) | ✅ | same | `run.test.ts › "flags hours dated before the first plan quarter and blank dates (data check 6)"` | |
| R-8.5.6 | Priorities 1..n each used once (RB-07) | ✅ (A-31) | same | `run.test.ts › "duplicate priorities block the plan and show the check"` | the app blocks the plan instead of double counting |
| R-8.5.7 | Hours not scheduled within 12 quarters (RB-08) | ✅ (A-32) | same | `run.test.ts › "no capacity: every hour unscheduled…"`; synthetic `tight` | |
| R-8.5.8 | Share of hours dated in the first week (RB-09) | ✅ | same | golden | |
| R-8.5.9 | History weeks after the data date (RB-10) | ✅ | same | `run.test.ts › "weeks of history after the data date are Info"` | |
| R-8.5.10 | History rows with negative hours (RB-11) | ✅ | same | golden | |
| R-8.5.11 | History hours (last 26 weeks) on hulls not counted (RB-12) | ✅ | same | golden (699,378.43 h, `p6-profile.json`) | |
| R-8.5.12 | Status OK / Info / Fix with the workbook wording | ✅ (A-22) | same | `checks.test.ts › "all OK"`, `"OK with info items"`, `"status classes"`; golden summary "OK – 3 item(s) for information below" | action texts instead of a literal "Fix" class (REBALANCING_SPEC §12.16) |

### §8.6 Cross-dataset checks (`packages/checks/src/cross/index.ts`)

| ID | Requirement | St | Code | Proof | Notes |
|---|---|---|---|---|---|
| R-8.6.1 | X-01 PSR worked vs P6 history by team and ISO week [3 %] | ✅ (A-8) | `:33` | `rebalance-cross.test.ts › "X-01 PSR worked vs P6 history by hull, team and ISO week (report 1 = W52 + W01)"` | |
| R-8.6.2 | X-02 teams or hulls in one dataset only | ✅ | `:129` | `"X-02 teams and hulls on one side only"` | |
| R-8.6.3 | X-03 project-code normalisation collisions | ✅ | `:210` | `"X-03 collisions, unrecognised codes and content duplicates across hulls"` | |
| R-8.6.4 | X-04 data dates and report weeks out of step | ✅ | `:309` | `"X-04 data date vs the last PSR report week…"` | |
| R-8.6.5 | X-05 week-over-week changes in closed weeks between two uploads | ✅ | `:418` | `"X-05 changes between two uploads of one source"` | |
| R-8.6.6 | Add further checks the data supports (precise, tested, explainable) | ✅ | 102 checks (`docs/CHECKS.md`), X-06 `:567`, X-07 `cross/reconcile.ts` | `"X-06 assignment actuals vs history up to the data date"`; `catalogues.test.ts › "matches the ids documented in docs/CHECKS.md"` | |

## §9 Rebalancing model (`packages/rebalance/src/`)

Golden source: `docs/research/golden/rebalance.json` (all 2,803 values of the saved scenario match, plus the four
curve variants and "not-started only"; `packages/rebalance/test/golden.test.ts`). Synthetic twin:
`packages/rebalance/test/synthetic.test.ts` (base, tight, manual).

| ID | Requirement | St | Code | Proof | Notes |
|---|---|---|---|---|---|
| R-9.1.1 | Projects, priority 1..n, milestone month; defaults S.040 1 Mar 2027, S.041 2 Sep 2027, S.042 3 Feb 2028 | ✅ | `packages/contracts/src/rebalance/inputs.ts` | `packages/contracts/src/rebalance/schema.test.ts › "defaults are the workbook Inputs values"`; golden `"reads the workbook Inputs exactly…"` | |
| R-9.1.2 | Margin Historical/Custom/Blend, custom 15 %, bounds 0–40 %; historical = completed 600s excl. 607/655; golden 16.517 % / Blend 15.758 % | ✅ | `margin.ts` | `margin.test.ts › "Σ actual ÷ Σ budget − 1 over completed 600s rows, excluding listed teams…"`, `"Historical / Custom / Blend with clamping"`; golden (0.1651661 / 0.1575831) | |
| R-9.1.3 | Margin applied to all remaining or not-started only | ✅ | `margin.ts`, `demand.ts` | `margin.test.ts › "margin factor: all remaining vs not-started only"`; golden derived `not_started_only` | |
| R-9.1.4 | Capacity basis Best 13-week / Recent 26-week / Manual; factor; reserved 4,000; 40 h/person; golden 76,379.84 and 32,461.58 | ✅ | `capacity.ts` | `capacity.test.ts › "Best / Recent = MAX(0, basis × factor − reserved)"`, `"Manual is used as typed…"`; golden | best-13 for the pool is checked **every week** (92 windows), family/team windows every 4 weeks; history anchored on the latest Period Start (REBALANCING_SPEC §12.1–2) |
| R-9.1.5 | History counts only the listed counted hulls | ✅ (A-13, A-36) | `capacity.ts` | `capacity.test.ts › "anchors on the latest period start and matches periods exactly"` | T.120/T.121 kept for parity, flagged High by H-08 (59,861.74 without them) |
| R-9.1.6 | Spreading by P6 dates; confirm working vs calendar day | ✅ (data) | `demand.ts` | `demand.test.ts › "spreads over calendar days including weekends, finish day inclusive, time of day dropped"` | **calendar day** reproduces the workbook (REBALANCING_SPEC §12.4) |
| R-9.1.7 | Curve: Flat, Front-loaded, Back-loaded (from the workbook formulas), Bell σ 0.2 normalised by Φ | ✅ (data) | `demand.ts`, `excel.ts` (NORMSDIST) | `demand.test.ts › "Flat spreads evenly…"`, `"Front-loaded F = 1 − (1 − x)², Back-loaded F = x²"`, `"Bell is normalised by Φ(±0.5/σ) and symmetric"`; golden derived `curve_*` | curves are quarter-based (§12.6) |
| R-9.1.8 | Hours after the milestone month pulled into the milestone month | ✅ (data) | `demand.ts` | `"milestone clips the window and re-spreads evenly over [start, milestone month end]"`, `"work starting after the milestone month lands on its last day"` | clip and re-spread (§12.5) |
| R-9.1.9 | Target completion date (default latest P6 finish); trade family shown [67 Paint] | ✅ | `run.ts`, `quarters.ts` | `run.test.ts › "blank milestone: … blank target = latest P6 finish"` | |
| R-9.1.10 | Lists: families, counted hulls, margin-excluded teams, teams to watch | ✅ | `inputs.ts` | golden `"reads the workbook Inputs exactly…"` (lists compared) | |
| R-9.1.11 | Data date from the data, plan start = next day, Q1 = quarter containing plan start, 12 quarters | ✅ | `quarters.ts` | `quarters.test.ts › "quarter 1 is the calendar quarter containing the plan start; 12 quarters"` | |
| R-9.2.1 | Working weeks per quarter; golden 6.8 / 12.8 / 13.0 / 13.2 | ✅ | `quarters.ts` | `quarters.test.ts › "working weeks = weekdays on/after plan start ÷ 5 (golden)"` | |
| R-9.2.2 | Quarterly capacity (golden Q4 2026 519,382.90) | ✅ | `quarters.ts`, `run.ts` | golden | |
| R-9.2.3 | Planned demand per hull per quarter (golden totals 2,504,837.73 from 2,163,851.39) | ✅ | `demand.ts` | golden; `p6.golden.test.ts › "keeps … the 600s remaining hours (2,163,851.39)"` | |
| R-9.2.4 | Greedy priority fill as the engine | ✅ | `plan.ts` | `plan.test.ts › "fills in priority order and carries backlog"`, `"never works ahead of the plan…"` | |
| R-9.2.5 | Own LP check confirms optimality; objective 8,286,019.89; "plan is current and optimal" | ✅ (A-32) | `lp.ts` (dense simplex, Bland rule) | `lp.test.ts` (simplex tests); property `"equals the LP optimum whenever every hour fits"`; golden asserts status text and objective; `run.lp-mismatch.test.ts` | |
| R-9.2.6 | Backlog (peak 208,199.52), lag (1, 1, 0 …), rebalanced finish (Q1 2027 / Q3 2027 / Q1 2028) | ✅ | `plan.ts`, `run.ts` | `plan.test.ts › "lag behind P6"`, `"finish index"`; golden | |
| R-9.2.7 | Capacity needed for target (29,468.68), people gap, P6 hours after target | ✅ | `plan.ts`, `run.ts` | `plan.test.ts › "rate needed"`; golden | |
| R-9.2.8 | Capacity scenarios Recent / Best (Recent: S.042 Q2 2028, lag 3, peak 1,133,961.00) | ✅ | `run.ts` | golden `capacity_scenarios` | |
| R-9.3.1 | Trade check per family at its own capacity: Paint rate needed 7,531.15 vs 6,884.10; peak ÷ capacity 2.357; crew 0.395 | ✅ | `trades.ts` | golden `trades`, `bottlenecks` | |
| R-9.3.2 | Primary cause order and "also contributing" factors | ✅ | `trades.ts`, `texts.ts` | `run.test.ts › "severity and primary cause rules"`; `texts.test.ts › "lists every contributing factor in order, or none"` | |
| R-9.3.3 | Severity and rank rule derived from the workbook and documented | ✅ | `trades.ts` | `run.test.ts › "ranks by score; on an exact tie the later family ranks first; at most 8 rows"` | `docs/REBALANCING_SPEC.md` §9 (rank, severity) |
| R-9.3.4 | "What to do" sentences with numbers (people, quarters, hours to re-date, levelling) | ✅ | `texts.ts` | `texts.test.ts › "reproduces the Paint sentence verbatim"`, `"Not enough capacity: people (ROUNDUP) and the quarters"`, `"Overdue work…"`, `"Peak overload and the fallback"` | |
| R-9.3.5 | Teams to watch readings | ✅ | `teams.ts`, `texts.ts` | `texts.test.ts › "applies the 8 rules in order"`; golden `teams_to_watch` (12 rows) | |
| R-9.4.1 | Live levers with instant recalculation in the worker | ✅ | `apps/web/src/pages/RebalancingPage.tsx` (debounced quick run, LP when settled), `integration/rebalance.ts` | `rebalancing.test.tsx › "recalculates instantly when a lever moves…"`, `"changing the margin method changes the margin applied"` | |
| R-9.4.2 | Scenario list: save, duplicate, rename | ✅ | `apps/web/src/components/DefinitionBar.tsx`, `rebalancing/scenarioStore.ts` | `commandStack.test.ts › "undoable document stores"`; `rebalancing.test.tsx › "blocks saving a scenario with an out-of-range lever and says why; a loaded one still opens flagged (A-110)"` | Save / Duplicate / Rename are off while a lever is out of range (A-110) |
| R-9.4.3 | Side-by-side comparison of 2–4 scenarios: finishes, lag, peak backlog, people gap, overlaid charts, diff table | ✅ | `packages/rebalance/src/compare.ts`, `RebalancingPage.tsx` (`CompareTab`) | `compare.test.ts › "compares 2–4 scenarios against the first"`, `"rejects fewer than 2 or more than 4 scenarios"`; `rebalancing.test.tsx` | charts are overlaid (backlog lines, scheduled columns), not small multiples |
| R-9.4.4 | Results chart: planned vs rebalanced columns with capacity line, by quarter, **per hull and total** | ✅ | `RebalancingPage.tsx` (`ResultsTab`, `HullResults`), template `builtin:rb.results` (tiles `chart1`, `chart1-hulls`), preset `rebalancingResultsByHull`, model table `rebalance.projectQuarters` | `builtin.test.ts › "builds the per-hull quarterly Results table and chart (R-9.4.4)"`; `rebalancing.test.tsx › "switches result tabs (bottlenecks, capacity scenarios, data checks)"` (one panel per hull); visual baselines `rebalancing-results-2-*` | the total chart (workbook chart1) and the same chart per hull as small multiples (shared scale; the capacity line is the pool's) |
| R-9.4.5 | Capacity scenarios chart | ✅ | template `builtin:rb.scenarios` (overlay chart); page tab shows the table | `builtin.test.ts › "derives the capacity-scenario backlog exactly as the plan does"` | on the Rebalancing page the tab is a table; the chart is in the template |
| R-9.4.6 | Bottlenecks bar (recent, proven, rate needed per family) | ✅ | `RebalancingPage.tsx` (`BottlenecksTab`), preset `bottlenecks` | preset snapshot `preset-bottlenecks` | |
| R-9.4.7 | Trade in detail (quarterly demand, worked at capacity, capacity, backlog) | ✅ | `BottlenecksTab`, preset `tradeInDetail` | preset snapshot `preset-trade-in-detail`; template `builtin:rb.tradeDetail` | |
| R-9.4.8 | Capacity history (weekly actuals, rolling 13-week, capacity in use) | ✅ | `CapacityTab`, preset `capacityHistory` | preset snapshot `preset-capacity-history` | |
| R-9.4.9 | Trade-family and team capacity windows | ✅ | `RebalancingPage.tsx` (`CapacityWindows`, `windowSeries`) | `rebalancing.test.tsx › "switches result tabs (bottlenecks, capacity scenarios, data checks)"` (asserts both window charts) | |
| R-9.4.10 | Directions/Help page rewritten from the workbook | ✅ | `apps/web/src/pages/HelpPage.tsx` | smoke e2e | |
| R-9.4.11 | Shows the model is a capacity check, not a schedule, never starting work before its P6 date | ✅ | `RebalancingPage.tsx` (banner), template note | `rebalancing.test.tsx › "recalculates instantly when a lever moves…"` (asserts the banner text) | |

## §10 Application UX

| ID | Requirement | St | Code | Proof | Notes |
|---|---|---|---|---|---|
| R-10.1.1 | Header: dataset switcher, upload, light/dark toggle, user menu | ✅ | `apps/web/src/shell/Header.tsx` | `smoke.spec.ts › "app loads with landmarks"`; flow e2e (dataset combobox) | |
| R-10.1.2 | Left filter panel (always visible, collapsible), centre canvas, right inspector | ✅ | `apps/web/src/App.tsx`, `shell/Inspector.tsx` | `smoke.spec.ts › "keyboard only: header → filter panel → canvas…"` | |
| R-10.1.3 | Pages: Home, Explore, Dashboards, Reports, Checks, Insights, Rebalancing, Data, Templates, Settings, Help | ✅ | `apps/web/src/router/router.ts` (`ROUTES`), `pages/*` | `smoke.spec.ts › "every page renders, without and with data"` | plus Reconcile datasets (QA idea 4, A-115/A-116): `reconcile.spec.ts`, `reconcile.test.tsx` |
| R-10.2.1 | Upload: drag and drop multiple files | ✅ | `apps/web/src/pages/HomePage.tsx` (`onDrop`) | `upload.test.tsx › "drop → worker load → parse report…"` | |
| R-10.2.2 | Auto-detect file type by sheet names and headers | ✅ | `packages/data-engine/src/detect.ts` | `p6.golden.test.ts › "detects the kinds by headers and table names…"`; `fixtures.test.ts › "rejects unknown layouts and non-workbooks…"` | |
| R-10.2.3 | Parse report: read, skipped and why, row counts, week range, data date | ✅ | `apps/web/src/shell/ParseReportDialog.tsx` | flow e2e step 1 (row counts, ISO-week range, data dates) | |
| R-10.2.4 | Run checks immediately | ✅ | `sessionStore.ts` | `upload.test.tsx` | |
| R-10.2.5 | Fix mappings (e.g. copies) and re-run | ✅ | `apps/web/src/pages/DataPage.tsx` | `upload.test.tsx › "copy-flag changes re-run the checks"` | |
| R-10.3.1 | Filter: hull/project with aliases and copy flags | ✅ | `FilterPanel.tsx`, `FacetList.tsx` | `FilterPanel.test.tsx` | |
| R-10.3.2 | Filter: department → family → team → sub-team tree | 🟡 (A-44) | `FilterPanel.tsx`, `TreeView.tsx` | `FilterPanel.test.tsx › "builds the org tree…"`, `"adds a sub-team level…(m1)"`; flow e2e step 2 | sub-team level appears only when the data has sub-teams; current files have none (R-6.2) |
| R-10.3.3 | ISO week range with a brush and presets (YTD, last 4/13/26/52, quarter, custom) | ✅ | `apps/web/src/filters/WeekRange.tsx` | `FilterPanel.test.tsx › "cycles tree nodes … and sets week presets"`; `filters/model.test.ts › "resolves week presets against the latest week (W53-aware)"`; `query.test.ts › "week-range presets resolve…"` | |
| R-10.3.4 | Report week | ✅ | `FilterPanel.tsx` (`reportWeek`) | `query.test.ts › "report-week range, text search and tree selections"` | |
| R-10.3.5 | WBS tree | ✅ | `FilterPanel.tsx` (`wbsTree`) | same | |
| R-10.3.6 | Status, location, resource, role | ✅ | `FilterPanel.tsx` | `FilterPanel.test.tsx › "shows P6 lists (status, location, role) with counts for an assignment dataset"` | |
| R-10.3.7 | Class (direct / indirect / fixed price) | ✅ | `FilterPanel.tsx` | `FilterPanel.test.tsx` | |
| R-10.3.8 | Measure (Planned, Actual, Gap, Ratio, Cumulative) | ✅ (A-47) | `apps/web/src/filters/measures.ts` | `measures.test.ts` (4 tests); `explore.test.tsx › "the Measure filter redraws the shaded gap with the selected measures (M3)"` | drives weekly-measure charts only; other charts ignore it |
| R-10.3.9 | Data-confidence rating | ✅ | `FacetList.tsx` | `query.test.ts › "flagged-only and rating filters use the check context"` | |
| R-10.3.10 | Check findings ("only flagged") | ✅ | `FilterPanel.tsx` | `FilterPanel.test.tsx › "switches the measure selection and the only-flagged filter"` | |
| R-10.3.11 | Numeric ranges | ✅ | `FilterPanel.tsx` | `query.test.ts › "numeric and date ranges"` | |
| R-10.3.12 | Faceted counts next to every value | ✅ | `apps/web/src/filters/useFacets.ts`, `packages/data-engine/src/query/facets.ts` | `query.test.ts › "counts each value under the other clauses only"`; `FilterPanel.test.tsx` | |
| R-10.3.13 | Search inside lists | ✅ | `FacetList.tsx` | `FilterPanel.test.tsx › "filters list values with the panel search"` | |
| R-10.3.14 | Include/exclude modes | ✅ | `FacetList.tsx`, `filters/model.ts` | `FilterPanel.test.tsx › "is keyboard operable: … include/exclude is a radio group"`; `query.test.ts › "include / exclude values…"` | |
| R-10.3.15 | Filter chips | ✅ | `FilterPanel.tsx` | `filters/model.test.ts › "labels chips in plain language"`; flow e2e step 2 | |
| R-10.3.16 | Saved filter sets | ✅ | `FilterPanel.tsx` (`filterSet` definitions) | `a11y.spec.ts` (save-filter-set dialog); security e2e saves a filter set to the backend | |
| R-10.3.17 | "Pin filter to this chart" vs global | ✅ | `filterStore.ts` (`pinToChart`) | `FilterPanel.test.tsx › "pins edits to the open chart when "Pin to this chart" is chosen"`; `explore.test.tsx › "pins filters to the chart while Explore is open"` | |
| R-10.3.18 | Cross-filtering from charts | ✅ | `filterStore.ts` (`crossFilter`) | R-7.6.5 | |
| R-10.3.19 | Filter state in the URL for sharing | ✅ | `apps/web/src/filters/model.ts`, `router/router.ts`; chart links `apps/web/src/explore/shareLinkCodec.ts`, `explore/ShareLink.tsx` | `urlSync.test.ts › "writes filter changes to the URL and reads them back after a reload"`; flow e2e (`?f=`); `shareLink.test.tsx` (round trip, damaged / old / newer links, restore after upload, Copy link, long-link warning); `e2e/share.spec.ts › "Copy link → open in a new page → the chart is restored after the upload (synthetic / real)"` | Copy link also carries the chart configuration (QA improvement 8, A-101…A-103) |
| R-10.4.1 | Builder: guided gallery recommending types for the fields (shaded gap first for PvA) | ✅ | `apps/web/src/explore/model.ts` | `model.test.ts › "gallery recommendations"`; `"offers every engine chart family whose fields the wells satisfy"`; chart-type gating `explore/streamE.test.ts` | the type picker disables what the dataset cannot draw (A-104) |
| R-10.4.2 | Drag-and-drop field wells X, Y, series, size, colour, facet | ✅ | `explore/builderStore.ts`, `pages/ExplorePage.tsx` | `explore.test.tsx › "accepts a field dropped on a well"`, `"adds a field to a well with the keyboard alternative and undoes it"` | |
| R-10.4.3 | Aggregation and windows: sum, average, cumulative, rolling N, share of total, ratio of two measures | ✅ | `explore/model.ts`, `packages/data-engine/src/query/execute.ts` | `model.test.ts › "uses the ratio of sums for ratio fields and adds ratio-window inputs"`; `query.test.ts › "runs window functions per partition…"`, `"computes ratio after aggregation…"` | |
| R-10.4.4 | Full inspector in the builder | ✅ | `shell/Inspector.tsx` | R-7.5.1 | |
| R-10.5.1 | Dashboards: responsive grid, drag/resize | ✅ | `apps/web/src/dashboards/layout.ts`, `pages/DashboardsPage.tsx` | `reports/model.test.ts › "adds tiles below, clamps moves and resizes to the grid"`, `"pushes tiles down instead of overlapping them (n5)"` | |
| R-10.5.2 | Shared filters, KPI tiles, text blocks | ✅ | `DashboardsPage.tsx` | `templates.test.tsx › "lists the built-ins as ready and applies one into the Dashboards editor"` | |
| R-10.6.1 | Report builder: page sizes Letter, A4, 11×17/A3, landscape/portrait | ✅ | `apps/web/src/pages/ReportsPage.tsx`, `packages/export/src/report/page.ts` | `packages/export/test/pdf.test.ts › "knows the page sizes in points"` | |
| R-10.6.2 | Margins and grid | ✅ | same | `pdf.test.ts › "lays out margins, header/footer bands and grid cells"` | |
| R-10.6.3 | Headers/footers with fields (data date, report week, page numbers) | ✅ | `apps/web/src/reports/model.ts` | `reports/model.test.ts › "substitutes every field"`; `pdf.test.ts › "substitutes header/footer fields"` | |
| R-10.6.4 | Charts, tables, KPI tiles, text with Insights findings | ✅ | `ReportsPage.tsx`, `reports/ReportTable.tsx` | `exports.test.tsx › "exports table items with the rows shown, and image slots as captions"`; `reports/model.test.ts › "converts to the exporter page model with scenes, KPIs and tokens"` | |
| R-10.6.5 | Page breaks | ✅ | `reports/model.ts` | `reports/model.test.ts › "flow mode breaks on overflow and on page breaks"` | |
| R-10.6.6 | Preview identical to export | ✅ | `packages/export/src/report/page.ts` (`pageGeometry`, shared by preview and exporter) | flow e2e step 7 (PDF page count = report's, chart title text) | PDF fidelity limits in R-12.6 |
| R-10.7.1 | Template: per-team PvA dashboard (each team sheet) | ✅ | `apps/web/src/templates/authoring.ts` → `templates/builtin/*.json` | `builtin.test.ts › "ships the thirteen templates of spec §10"`, `"apply without missing fields and compile every chart without errors"`; `templates.visual.spec.ts` | |
| R-10.7.2 | Template: ALL TABLES totals | ✅ | same | same | |
| R-10.7.3 | Template: Project Cumulative shaded-gap S-curves | ✅ | same | same | |
| R-10.7.4 | Template: 610–690 Review report | ✅ | same | same; `reviewData.test.ts` | |
| R-10.7.5 | Template: Productivity Report | 🟡 | same | same | see R-4.2.17 |
| R-10.7.6 | Template: TEMP Dashboard grid | ✅ | same | same | |
| R-10.7.7 | Template: Rebalancing Results | ✅ | same | same | total chart only (R-9.4.4) |
| R-10.7.8 | Template: Capacity scenarios | ✅ | same | same | |
| R-10.7.9 | Template: Bottlenecks | ✅ | same | same | its visual-regression entry is annotated as table-only (`docs/TESTING.md`) |
| R-10.7.10 | Template: Trade in detail | ✅ | same | same | |
| R-10.7.11 | Template: Capacity history | ✅ | same | same | |
| R-10.7.12 | Template: Teams to watch | ✅ | same | same | |
| R-10.7.13 | Template: data-quality dashboard | ✅ | same | same | |
| R-10.8.1 | Bundled variable font, generous spacing, 4/8-px scale, subtle elevation | ✅ | `apps/web/src/main.tsx` (`@fontsource-variable/inter`), `theme/tokens.ts` (`--space-*`) | `tokens.test.ts` | |
| R-10.8.2 | Accessible contrast (WCAG 2.2 AA), focus rings | ✅ | `theme/tokens.ts`, `styles/app.css` (`:focus-visible`) | `tokens.test.ts › "…every UI text/background pair meets WCAG 2.2 AA"`; `a11y.spec.ts` keyboard flow asserts `:focus-visible` rings | |
| R-10.8.3 | Empty and loading states, skeletons, toasts | ✅ | `components/ui.tsx`, `components/SpecChart.tsx` (skeleton), `shell/Toaster.tsx` | `upload.test.tsx` (toast summary); smoke e2e (pages without data) | |
| R-10.8.4 | Keyboard shortcuts with a cheat sheet | ✅ | `shell/shortcuts.ts`, `shell/ShortcutsDialog.tsx` | `a11y.spec.ts` (shortcuts sheet under axe) | |
| R-10.8.5 | Light and dark themes as tokens; charts adapt | ✅ | `theme/tokens.ts`, `theme/chartTheme.ts` | visual baselines light and dark | |

## §11 Backend and auth hook (`server/`)

| ID | Requirement | St | Code | Proof | Notes |
|---|---|---|---|---|---|
| R-11.1 | Stores definitions only: charts, templates, dashboards, reports, filter sets, profiles, scenarios, team master, preferences | ✅ | `server/src/Chartmaker.Api/Domain/DefinitionType.cs` | `DefinitionCrudTests.cs › PreferencesAreJustAPrivateDefinitionOfTheUser`, `DefinitionTypesDescribeLimitsAndSchemas` | also theme and style |
| R-11.2 | Record: id, type, name, JSON body, owner, visibility, version history, timestamps | ✅ | `Domain/Definition.cs` | `VersionAndImportExportTests.cs › EveryChangeIsAVersionAndOldVersionsCanBeRestored` | |
| R-11.3 | Body validated against the contract JSON Schema | ✅ | `Validation/SchemaCatalog.cs`, `DefinitionValidator.cs` | `ValidationAndHostingTests.cs › SchemaValidBodyPassesAndInvalidBodyIs422WithPaths`, `UpdateIsValidatedToo` | |
| R-11.4 | Size-limited so data rows cannot be stored | ✅ (A-26) | `Validation/DefinitionLimitsOptions.cs` | `BodiesOverTheTypeLimitAre422AndLogged`; `SchemaAndOptionsTests.cs › SizeLimitsDefaultTo512KbAnd2MbForLargeTypes` | |
| R-11.5 | CRUD | ✅ | `Endpoints/DefinitionEndpoints.cs` | `DefinitionCrudTests.cs › CreateGetUpdateDeleteRoundTrip` | |
| R-11.6 | List/search | ✅ | same | `ListAndVisibilityTests.cs › SearchMatchesNameDescriptionAndTagsCaseInsensitively`, `PagingReturnsTotalAndStableOrder` | |
| R-11.7 | Duplicate | ✅ | same | `DuplicateCreatesPrivateCopyOwnedByCaller` | |
| R-11.8 | Export/import as JSON | ✅ (A-23) | same | `VersionAndImportExportTests.cs › ExportThenImportRoundTrips`, `ImportIsAllOrNothing` | |
| R-11.9 | Private / team visibility | ✅ | same | `PrivateDefinitionsAreInvisibleToOthers`, `TeamDefinitionsAreVisibleToEveryoneButEditableOnlyByOwnerOrAdmin` | |
| R-11.10 | Reject payloads that look like row data (schema + size) and log it | ✅ (A-27) | `Validation/RowDataGuard.cs`; client mirror `packages/contracts/src/validation/row-data.ts` | `RowDataGuardTests.cs` (15 tests); `RowDataIsRejectedWith422AndLoggedWithoutBodyContent`; `ImportRejectsRowDataAndLimitsItemCount`; `packages/contracts/test/row-data.test.ts` | |
| R-11.11 | All endpoints require an authenticated principal | ✅ | `AuthSetup.cs` | `AuthTests.cs › UnauthenticatedRequestsGet401`, `WithoutConfiguredSchemeEveryApiCallIs401EvenWithDevHeaders` | `/health` is anonymous |
| R-11.12 | User lookup behind `ICurrentUser` | ✅ | `Auth/ICurrentUser.cs` | `SchemaAndOptionsTests.cs › UserIdPrefersEntraObjectIdThenNameIdentifierThenIdentityName` | |
| R-11.13 | Development stub only in Development | ✅ | `Auth/StubAuthenticationHandlers.cs`, `AuthSetup.cs` | `DevStubIsNeverRegisteredOutsideDevelopment`, `DevStubRequestedInStagingFailsStartup` | |
| R-11.14 | Documented plug-in points for Windows Auth, Entra ID/OIDC, others | ✅ | `docs/BACKEND.md` (A)–(D), `README.md` | `ItSchemesAreWiredFromConfiguration` | |
| R-11.15 | "Team admin" role hook (publish team templates, default profiles) | ✅ | `AuthSetup.cs` policy, `DefinitionEndpoints.cs` publish/set-default | `MeReportsTeamAdminRole`, `TeamAdminPolicyForbidsOrdinaryUsers`, `AdminPublishesAndUnpublishes`, `SetDefaultOnlyForAllowedTypesAndOnlyForAdmins` | |
| R-11.16 | Serve the built SPA as static files | ✅ | `Hosting/WebHosting.cs` | `ClientRoutesServeIndexHtmlWithCsp`, `StaticAssetsAreServedWithCspAndLongCache` | |
| R-11.17 | OpenAPI document | ✅ | `Program.cs` (`MapOpenApi`) | `OpenApiDocumentListsTheEndpoints` | authenticated |
| R-11.18 | Health endpoint | ✅ | `Program.cs` (`/health`) | `HealthIsAnonymous`, `HealthStillWorks` | |
| R-11.19 | Structured logging | ✅ | `appsettings.json` (JSON console formatter), `[LoggerMessage]` events 3000–3003, 4000–4002 | `MissingSchemeIsLoggedAsCritical`; row-data rejection logged | |
| R-11.20 | EF Core migrations | ✅ | `Data/Migrations/Sqlite`, `Data/Migrations/SqlServer` | `MigrationTests.cs` (4 tests) | |
| R-11.21 | xUnit tests; Dockerfile optional | ✅ | `server/tests/Chartmaker.Api.Tests/`, `server/Dockerfile` | `dotnet test`: 129 passed | |

## §12 Exports (`packages/export/`, UI in `apps/web/src/exports/`)

| ID | Requirement | St | Code | Proof | Notes |
|---|---|---|---|---|---|
| R-12.1 | PNG at 1×, 2×, 3× for any chart | ✅ | `packages/export/src/png/export-png.ts`; `apps/web/src/exports/ChartExportMenu.tsx` | `packages/export/test/browser.test.ts › "exports PNG at 1×, 2× and 3×…"`; flow e2e step 7 (1×, 2× = double); `exports.test.tsx › "every chart gets PNG / SVG / PowerPoint exports…"` | sides clamped to 16,384 px; image marks not drawn |
| R-12.2 | PNG transparent or theme background | ✅ | same; `exports/ExportOptionsDialog.tsx` | `browser.test.ts` (transparent/theme/custom, decoded pixels); `exports.test.tsx › "the options dialog sets PNG background/scale, SVG text, PPTX mode and Excel sheets"` | |
| R-12.3 | SVG, clean | ✅ | `packages/export/src/svg/export-svg.ts` | `svg.test.ts › "produces a well-formed standalone SVG with embedded Inter and provenance"`; flow e2e | no `foreignObject`, no external refs |
| R-12.4 | SVG fonts embedded or outlined | ✅ | `export-svg.ts`, `fonts/outline.ts` | `svg.test.ts › "embeds only the subsets the text needs"`, `"outlines text to glyph paths on request"` | Office apps ignore embedded fonts – use outline |
| R-12.5 | PDF: vector, multi-page, from the report builder, fonts embedded | ✅ | `packages/export/src/pdf/export-pdf.ts`, `pdf/pdf-svg.ts` | `browser.test.ts › "exports a vector multi-page PDF with charts via svg2pdf"`; `pdf.test.ts › "writes a multi-page vector PDF with fonts…"`; flow e2e (page count, text) | |
| R-12.6 | PDF matches the on-screen preview | ✅ | shared `pageGeometry` | flow e2e step 7 | limits: needs a browser main thread for charts; drop shadows omitted; translucent gradient stops pre-blended; weights snap to 400/500/600/700; tabular figures render proportional (export README) |
| R-12.7 | PowerPoint: one chart per slide | ✅ | `apps/web/src/integration/exporters.ts` (`exportChartsPptx`), `ChartExportMenu.tsx` ("PowerPoint (one chart per slide)") | `pptx.test.ts › "writes image slides with titles, notes, footer and custom properties"`; flow e2e (1 slide, title, picture) | |
| R-12.8 | PowerPoint: one report page per slide | ✅ | `exporters.ts`, `pptx/export-pptx.ts` | `pptx.test.ts › "writes one report page per slide at the page size"`; flow e2e (slides = pages) | |
| R-12.9 | Charts as high-resolution images by default | ✅ | `export-pptx.ts` (`imageScale` 3) | `browser.test.ts › "exports PPTX with high-resolution chart images and native fallbacks"` | |
| R-12.10 | Option for native editable shapes where feasible | ✅ | `pptx/native.ts`; option in `ExportOptionsDialog.tsx` | `pptx.test.ts › "maps a chart scene to rects, lines, text and custGeom paths…"`, `"writes editable native shapes and falls back to images for gradients/patterns"` | fallback to an image for gradients, patterns and clipped marks, recorded in the slide notes; shapes, not Office chart objects |
| R-12.11 | Titles and notes from the chart | ✅ | `exporters.ts` (notes = accessible summary) | `pptx.test.ts`; flow e2e | |
| R-12.12 | Excel: filtered data (tidy) + optional pivots as shown, check register with source refs, scenario tables | ✅ | `packages/export/src/xlsx/export-xlsx.ts`; `exporters.ts` (`exportRowsXlsx`); options `exportPrefs.ts` | `xlsx.test.ts › "writes data, pivots, the check register, scenario tables and export info"`, `"labels the "Excluding duplicate hulls" sensitivity row in the capacity cases"`; flow e2e (Data rows = rows matched on screen); `layout.spec.ts › "Rebalancing scenario Excel export has the people-equivalent per capacity case"` | pivots are values, not Excel PivotTables; capacity cases carry the people-equivalent and rebalanced finish (A-112); Reconcile exports differences to CSV and Excel (`csv.test.ts`, `reconcile.spec.ts`) |
| R-12.13 | Excel: number formats, frozen headers, column widths | ✅ | `xlsx/formats.ts` | `xlsx.test.ts › "picks number formats from units and names"`; flow e2e (`frozen.ySplit` = 1) | |
| R-12.14 | Every export records dataset name, data date, filters, app version | ✅ | `packages/export/src/meta.ts`, `png/png-chunks.ts`, `ooxml/custom-props.ts` | `png-chunks.test.ts › "inserts tEXt, iTXt and pHYs…"`; flow e2e (PNG `Dataset`/`Filters`, SVG provenance, PDF keywords `dataset=`) | |
| R-12.15 | Exports from dashboards and template charts, not only Explore | ✅ | `ChartExportMenu.tsx` (dashboard → PDF page, PPTX as laid out / one chart per slide) | `exports.test.tsx › "lays a dashboard out as one report page on the same grid"` | review M5 fixed |

## §13 Quality bar and verification

| ID | Requirement | St | Code | Proof | Notes |
|---|---|---|---|---|---|
| R-13.1.1 | Golden tests on the real workbooks, skipped with a clear message when absent | ✅ | `packages/data-engine/test/support/golden.ts` (`SKIP_MESSAGE`), `packages/checks/test/golden-helpers.ts`, `packages/rebalance/test/workbook-loader.ts` | `pva.golden.test.ts`, `p6.golden.test.ts`, `golden.pva.test.ts`, `golden.p6.test.ts`, `rebalance/test/golden.test.ts`, `apps/web/src/worker/reviewData.test.ts` | |
| R-13.1.2 | Assert the §4.2 values incl. all 62 ratings and the full negative-pair register | ✅ | – | `golden.pva.test.ts` (R-4.2.10…16); `docs/research/golden/pva-review.json` | 7.52 % explained in R-4.2.12 |
| R-13.1.3 | Assert the §9 values | ✅ | – | `rebalance/test/golden.test.ts`: all 2,803 values of `rebalance.json`, curve variants, not-started only, LP agreement, < 200 ms | |
| R-13.1.4 | P6 facts | ✅ | – | `p6.golden.test.ts` against `docs/research/golden/p6-profile.json` `keyFacts`: rows 18,528 / 18,560 / 26,823 / 27,495; data date 2026-11-15 (46341); 600s remaining 2,163,851.39; historical overrun 16.5166 %; first-week share 6.885 %; 4 history weeks after the data date; 179 negative 600s rows; 699,378.43 h on uncounted hulls (26 wk); Recent 36,461.58; Best-13 80,379.84 (59,861.74 without T.120/T.121) | |
| R-13.1.5 | Synthetic fixture twins so CI runs without company data | ✅ | `fixtures/` | `packages/checks/test/fixtures.test.ts › "PvA synthetic fixture (twin of golden.pva)"`, `"P6 synthetic fixture (twin of golden.p6)"`; `rebalance/test/synthetic.test.ts`; `data-engine/test/fixtures.test.ts` | |
| R-13.2.1 | Unit tests for every parser | ✅ | `packages/data-engine/src/parse/*` | `fixtures.test.ts` (PvA, PSR-only, P6 Queries, Rebalancing, unknown); `reader.test.ts`, `zip.test.ts`, `prototype.test.ts` | |
| R-13.2.2 | ISO week calendar incl. W53 years (2026, 2020), year boundaries, the 2552+2601 report week | ✅ | `packages/data-engine/src/calendar/` | `calendar.test.ts › "handles the spec examples and 53-week years"`, `"adds and counts weeks across year boundaries"`, `"provides the default calendar (report 1 = 2025-W52 + 2026-W01)"`; `format.test.ts › "2026 and 2020 have 53 weeks; 2027 has 52"` | |
| R-13.2.3 | Every check: positive and negative cases, thresholds at boundaries | ✅ | `packages/checks/test/*.test.ts` | boundary tests listed in §8 rows | |
| R-13.2.4 | Every rebalancing formula | ✅ | `packages/rebalance/src/*.test.ts` (12 files) | §9 rows | |
| R-13.2.5 | Scales, layout and label collision | ✅ | – | `scales.test.ts`, `layout.test.ts`, `text.test.ts` | |
| R-13.3.1 | Property test: query filter-then-aggregate | ✅ | – | `query.test.ts › "filter-then-aggregate equals aggregate of the filtered rows"`, `"cumulative window equals the prefix sum per partition"` | fast-check 4.11.0 |
| R-13.3.2 | Property test: greedy vs LP | ✅ | – | `lp.test.ts › "equals the LP optimum whenever every hour fits"`, `"never schedules ahead of P6, never exceeds capacity, and conserves hours"` | |
| R-13.3.3 | Property test: shaded-gap crossover geometry | ✅ | – | `shaded-gap.test.ts › "shaded-gap geometry: properties (fast-check)"` (4 properties) | |
| R-13.4.1 | Visual regression for every chart type, light and dark, two sizes | ✅ | `apps/web/e2e/visual/charts.visual.spec.ts`, harness `apps/web/e2e/harness/` | 348 baselines; `"the gallery covers every chart type in the engine registry and compiles without errors"` | synthetic data only |
| R-13.4.2 | Visual regression for every built-in template, light and dark, two sizes | ✅ | `apps/web/e2e/visual/templates.visual.spec.ts` | 116 baselines (1440×900, 1100×800) | Bottlenecks annotated as table-only; up to 8 charts per template are compared |
| R-13.5 | E2E: upload 3 files → parse report → filter → shaded gap → style → save template → reload against modified upload → export PNG, SVG, PDF, PPTX, Excel → reopen and verify | ✅ | `apps/web/e2e/flow.spec.ts`, `packages/export/src/verify/` | `flow.spec.ts › "upload → parse report → filter → shaded gap → style → template → modified upload → exports (synthetic / real)"`; both pass | |
| R-13.6.1 | axe checks on every page | ✅ | `apps/web/e2e/smoke.spec.ts`, `a11y.spec.ts` | `smoke.spec.ts › "axe: no serious or critical violations on any page (light / dark)"`; `a11y.spec.ts › "axe with data loaded and dialogs open (light / dark)"`, `"axe on the remap dialog…"` | the known-issue list `KNOWN` is empty (menus are non-modal, `components/ui.tsx`) |
| R-13.6.2 | Keyboard-only walkthrough of the main flow | ✅ | – | `a11y.spec.ts › "keyboard only: upload → report → Explore → team + weeks → shaded gap → save"`; `smoke.spec.ts › "keyboard only: header → filter panel → canvas…"` | |
| R-13.7 | Automated benchmarks for the §5 budgets, run in CI | ✅ | `tests/perf/run.mjs`, `tests/perf/*.perf.spec.ts`, `.github/workflows/ci.yml` (`perf` job) | `pnpm perf` (R-5.13…16) | in CI the real-workbook parse benchmark skips (no company data); the synthetic 203,840-row parse, filter and zoom budgets run |
| R-13.8.1 | No network calls carrying data (intercept all requests during upload-to-export) | ✅ | `apps/web/e2e/security.spec.ts` | `"no request carries row data and nothing leaves the origin (upload → filter → chart → save → export)"` | 65–69 requests per run, 18 to `/api` |
| R-13.8.2 | CSP headers | ✅ | `server/src/Chartmaker.Api/Hosting/WebHosting.cs` (no `unsafe-eval`) | `security.spec.ts › "the backend serves the SPA, assets and API with the CSP and security headers"`; `ValidationAndHostingTests.cs` | the IndexedDB fallback store (no backend) validates with Ajv runtime compilation, which would need `unsafe-eval` under a strict CSP (A-28); under the backend the REST client is used and no violation occurs |
| R-13.8.3 | Dependency audit | ✅ | `scripts/audit.sh`, CI `audit` job | `pnpm audit:deps`: 0 advisories; dotnet: none | fflate 0.8.2 → 0.8.3 (GHSA-px8p-9vwx-vf98) |
| R-13.9 | Backend xUnit tests for CRUD, validation, row-data rejection, auth hook | ✅ | `server/tests/` | 129 passed | |
| R-13.10 | Coverage ≥ 90 % lines on data-engine, checks, rebalance, chart-engine core | ✅ | `vitest.config.ts` (`thresholds.lines: 90`) | `pnpm test:coverage`: 97.83 % | |
| R-13.11.1 | Lint, type-check and all tests green | ✅ | `.github/workflows/ci.yml` | measured results above | |
| R-13.11.2 | Final independent review against the spec | ✅ | `docs/review/INDEPENDENT_REVIEW.md` (1 blocker, 11 major, 15 minor, 6 nit) | – | |
| R-13.11.3 | Fix what the review finds | 🟡 | merge `dd53cc5` | tests tagged B1, M1–M10, m2–m15, n1–n5 throughout this file | all fixed except **m1** (sub-team level, partial: no sub-team data in the files); **n6** fixed in QA stream F (A-117): ExcelJS bundled from its sources without node polyfills, asserted after every build by `apps/web/scripts/check-bundle.mjs`, Excel exports covered by `flow.spec.ts`, `reconcile.spec.ts`, `layout.spec.ts`, `exceljsLean.test.ts` |
| R-13.12 | `VERIFICATION.md` | ✅ | this file | – | |

## §14 How to work

| ID | Requirement | St | Code | Proof | Notes |
|---|---|---|---|---|---|
| R-14.1 | Phase 0 research A–E, one document each under `docs/research/` | ✅ | `docs/research/A-pva-workbook.md` … `E-export-formats.md`, `tools/research/` | – | |
| R-14.2 | Consolidated DATA_DICTIONARY, REBALANCING_SPEC, CHECKS, CHART_CATALOGUE; ASSUMPTIONS updated | ✅ | `docs/*.md` | `catalogues.test.ts › "matches the ids documented in docs/CHECKS.md"` | |
| R-14.3 | Phase 1: ARCHITECTURE, ADRs, contracts before feature code, CLAUDE.md, task list | ✅ | `docs/ARCHITECTURE.md`, `docs/adr/`, `packages/contracts/`, `CLAUDE.md`, `docs/PROGRESS.md` | git history (`3051e56` contracts merge precedes the stream merges) | |
| R-14.4 | Phase 2: parallel streams in separate git worktrees, each with tests | ✅ | – | merge commits for streams 1–8 (`worktree-agent-*` branches) | |
| R-14.5 | Phase 3: integration, built-in templates from the real data, visual tuning in both themes, Help pages | ✅ | `apps/web/src/templates/`, `pages/HelpPage.tsx` | `reviewData.test.ts` (real), template baselines | |
| R-14.6 | Phase 4: §13, independent review, fixes, VERIFICATION.md, README.md | ✅ | `README.md` (run, build, test, deploy, auth), this file | – | see R-13.11.3 |
| R-14.7 | Keep PROGRESS.md current | ✅ | `docs/PROGRESS.md` | – | its "In progress" list predates the review-fix merge |
| R-14.8 | Small, meaningful commits; never commit sample-data | ✅ | – | 176 commits; R-3.1 | |
| R-14.9 | Do not invent numbers: every template/check/golden number comes from the files | ✅ | `docs/research/golden/*.json` | golden tests | |
| R-14.10 | Data wins: fix the docs, note it in ASSUMPTIONS, adjust tests | ✅ | `docs/ASSUMPTIONS.md` ([data] entries), `DATA_DICTIONARY.md` §6, `REBALANCING_SPEC.md` §12 | see "Deliberate deviations" | |
| R-14.11 | Readable engines; public APIs documented with TSDoc | ✅ | TSDoc across packages | `packages/contracts/test/tsdoc.test.ts › "documents every exported declaration"` | enforced by test for contracts only |
| R-14.12 | Finish the whole scope; where something cannot be done, deliver the best fallback and say so here | ✅ | – | "Gaps and limitations" below | e.g. PPTX native shapes fall back to images; Productivity Report output falls back to earned hours |

---

## Deliberate deviations (data contradicts the spec text)

| Spec text | What the app does | Why | Entry |
|---|---|---|---|
| §4.2 "values are positional: value *i* belongs to report week *i*" | `fact_weekly` maps by the header label (report index); position is kept; PVA-14 flags label ≠ position | on 610/620 the label is the report week (0 mismatches by label, 85 by position; reports 42–43 missing) | A-5, DD §6 |
| §4.2 Review "52 week slots", "Recent (W40–43)" | Review-compatible checks use column positions (`slotMode = workbook`); recent window = fixed slots 40–43 by default, "last 4 reported weeks" one click away | reproduces the workbook (all 62 ratings, 0.8767) | A-9, A-10, A-45 |
| §8.2 PVA-12 default "last 4 reported weeks" | default fixed slots 40–43 | as above; 1.0046 with last-4 on the sample | A-10, A-45 |
| §4.2 sheet 610 0-Planned 7.52 % | live 7.47 %; 7.52 % read from the workbook, PVA-38 reports the difference | the workbook's hard-coded columns are a W1–43 snapshot | A-11 |
| §8.2 "pair = both values present" | active pair = Planned ≠ 0 OR Actual ≠ 0 | workbook definition | A-12 |
| §9.1 Best 13-week windows "checked every 4 weeks" | pool checked every week (92 windows); family/team windows every 4 weeks | reproduces 80,379.84 | REBALANCING_SPEC §12.1 |
| §9.1 spreading "working day or calendar day?" | calendar day, finish inclusive | matches the workbook's quarterly figures | REBALANCING_SPEC §12.4 |
| §9.1 milestones "pulled back into the milestone month" | window clipped at the month end and re-spread | workbook formulas | REBALANCING_SPEC §12.5 |
| §4.1 "6100 … are department roll-ups" | department-level bookings, added, never de-duplicated | data | A-14 |
| §6 `isOverdue` "remaining start ≤ data date + 1 day" | compares calendar days; workbook first-week measure kept as `isFirstWeek` | time-of-day fractions | A-15 |
| §4.2 report date "Tuesday after the week" | PVA-21 accepts Tue–Fri | reports were published Tue/Wed/Thu/Fri | A-20 |
| §8.1 example "65 %" | renders 64 % | 618 spike share is 64.31 % | A-21 |
| §8.5 status "OK / Info / Fix" | OK / Info / workbook action sentence (mapped to high) | workbook wording | A-22 |
| §9.1 priorities | duplicate priorities block the plan (workbook would double count) | safety | A-31 |
| §9.1 counted hulls | T.120/T.121 kept (parity), flagged High by H-08 | duplicates ST01/ST02 | A-13 |

---

## Gaps and limitations

Every 🟡 and ❌ row, with the reason and a suggested next step. There are no ❌ rows.

| Row | Gap | Reason | Suggested next step |
|---|---|---|---|
| R-2.7.2, R-7.2.18 | Excel parity checklist: 371 done, 1 partial (FO-66), 5 out of scope of 388 items | bevels, materials and lighting presets (FO-46…48) and 3-D text (FO-66) need a lighting model that the SVG / Canvas / PDF / PPTX scene graph cannot express faithfully; maps have no geography in the data | none planned; revisit if users ask for bevelled 2-D shapes |
| R-6.2, R-10.3.2 | Sub-team level never appears with the real files (review m1, partial) | no file has a split finer than the 3-digit team; `subTeam` stays empty | none needed until a source carries sub-teams; the tree level is data-driven and tested |
| R-4.2.17, R-10.7.5 | Productivity Report Section I shows earned vs worked hours, not physical output | no upload carries blocks, tonnes or m² (A-41) | add an optional upload/sheet for physical output and bind Section I to it |
| R-13.11.3 | ~~Review n6 partial: ExcelJS's browser build bundles node polyfills (elliptic, crypto-browserify)~~ – **closed** (QA stream F, A-117) | upstream ExcelJS packaging | done: `apps/web/build/exceljsLean.ts` bundles `exceljs/lib/exceljs.bare.js` with explicit `buffer` / `events` and stubs for `crypto` / `fs` / CSV; `scripts/check-bundle.mjs` fails the build if the polyfills come back |

**Limitations of rows marked ✅** (stated so nobody is surprised):

- PDF export of charts needs a browser main thread (svg2pdf renders DOM `SVGElement`s); drop shadows are omitted,
  gradient stops with transparency are pre-blended, text weights snap to 400/500/600/700, tabular figures render
  proportional, characters missing from Inter render as `.notdef` (`packages/export/README.md`).
- PNG: `ImageMark`s are not drawn; sides are clamped to 16,384 px. SVG: Office apps ignore embedded fonts (use
  outlined text, which is not selectable).
- PPTX native shapes: solid fills and transparency only; gradients, patterns and clipped marks fall back to an image
  (noted in the slide notes); no Office chart objects ("Edit data"); Inter is not embedded, so PowerPoint substitutes
  a font on machines without it. Report-page tables summarise overflowing rows as "… n more rows".
- XLSX: pivots are exported as values (no PivotTable objects); sheet names are sanitised to 31 characters.
- The full check run (101 checks) after the real upload takes 3.1–3.5 s in the worker; it is chunked and
  cancellable, and queries are answered meanwhile, but findings and badges appear about that long after the parse
  report.
- Check scope ("Top findings for the current filters") ignores `flagged` and `rating` clauses by design.
- Cross-filtering by clicking a mark is unit-tested but not exercised by an e2e test.
- Visual baselines use synthetic data only; the real-data template rendering is a manual aid
  (`apps/web/scripts/render-templates.ts`), not a test.
- In CI the real-workbook golden tests, the real e2e variant and the real-workbook parse benchmark skip (no company
  data on runners); they pass locally with `CHARTMAKER_SAMPLE_DATA`.
- The IndexedDB fallback definitions store (used only when no backend answers) validates with Ajv runtime
  compilation, which needs `unsafe-eval` if a strict CSP were applied without the backend (A-28).
- The jsPDF console warning about the `times` font label during report PDF export remains (harmless; Inter is
  embedded).
- "Show me" for the X checks compares the two sources by team (`x.compare.dumbbell`) or lists the check's findings
  (`x.diff.table`); it does not draw a row-level diff of the two uploads.
