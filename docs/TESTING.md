# Testing

How to run every automated suite, what each one proves (mapped to SPEC §13) and the numbers measured on the dev
container (4 CPUs, headless Chromium 1.63, Node 22, .NET 10). CI runs all of it on the committed synthetic fixtures
(`.github/workflows/ci.yml`); the real-data variants skip there by design.

## Quick reference

| Command | Suite | SPEC §13 |
|---|---|---|
| `pnpm typecheck` / `pnpm lint` | TypeScript strict (packages, app, e2e, harness, perf specs), ESLint incl. chart-lib / AI import bans | 11 |
| `pnpm test` / `pnpm test:coverage` | Vitest: unit, property (fast-check), synthetic golden twins; real goldens via `CHARTMAKER_SAMPLE_DATA` | 1, 2, 3, 10 |
| `cd server && dotnet test` | xUnit: CRUD, validation, row-data rejection, auth hook, CSP headers | 9 |
| `pnpm e2e` | Playwright functional suites: flow, security, a11y, smoke (`apps/web/playwright.config.ts`) | 5, 6, 8 |
| `pnpm e2e:real` | the same with the real workbooks (`CHARTMAKER_SAMPLE_DATA`, default `<repo>/sample-data`) | 5 |
| `pnpm e2e:visual` / `pnpm e2e:visual:update` | screenshot regression (`apps/web/playwright.visual.config.ts`) | 4 |
| `pnpm perf` | §5 budgets: `pnpm bench` (Node) + Chromium perf specs, one summary table (`tests/perf/run.mjs`) | 7 |
| `pnpm audit:deps` | `pnpm audit --prod`, full workspace audit, `dotnet list package --vulnerable --include-transitive` | 8 |
| `pnpm bench` | data-engine Node benchmarks (strict 3 s parse budget on the real files, 200k-row query) | 7 |

Playwright needs Chromium (`pnpm --filter @chartmaker/web exec playwright install chromium`; pre-installed in the dev
container). Pass `--trace off` when calling Playwright directly. Run one file with
`cd apps/web && pnpm exec playwright test e2e/flow.spec.ts --trace off`.

## Servers started by Playwright (`apps/web/e2e/support/servers.ts`)

| Server | Port | Used by |
|---|---|---|
| `vite build` + `vite preview` (production build, IndexedDB definitions) | 4174 | smoke, a11y, visual (templates), perf (app) |
| real backend: `dotnet run` in Development (dev-stub user) on a throw-away SQLite file in the OS temp dir, serving the same `apps/web/dist` with its CSP | 5199 | flow, security |
| harness pages (`apps/web/e2e/harness`, own Vite build) | 4175 | visual (chart gallery), perf (filter / zoom pages) |

`CHARTMAKER_E2E_BACKEND=0` runs without .NET: the flow then uses the preview (IndexedDB) and the security suite skips.
Locally, running servers are reused; in CI (`CI=1`) they are always fresh and Playwright uses one worker.

## End-to-end flow (§13.5) – `apps/web/e2e/flow.spec.ts`

Two variants of one test: **synthetic** (`fixtures/data-engine/{pva-mini,p6-queries,rebalancing-mini}.xlsx`, always)
and **real** (the three company workbooks; skipped with the missing file names when `CHARTMAKER_SAMPLE_DATA` is unset).

1. Upload all three files with the header "Upload" button → the upload report lists every file, the row counts
   (`fact_weekly`, `fact_psr`, `fact_assignment`, `fact_history`), the ISO-week range and the data dates. Expected numbers
   come from `fixtures/data-engine/*.expected.json` (synthetic) and `docs/research/golden/{pva-calendar,p6-profile}.json`
   (real: 45 reports W52 2025 – W45 2026, Query2 18,528 and P6_Data 18,560 assignment rows).
2. Explore → team filter (department → family → team with the keyboard) and week range 2026-W10…W40 → chips, URL
   state, fewer matched rows.
3. Gallery: "Line", then "Planned vs Actual – shaded gap" (first suggestion) → band polygons, two series.
4. Inspector: title size 22 / weight 700 / Inter, Planned line colour `#7b2cbf` → asserted in the SVG.
5. Save as template → asserted **on the backend** (`GET /api/definitions`), body carries the style, `looksLikeRowData`
   false.
6. A MODIFIED copy of the PvA workbook (every team sheet's Planned × 10 + 100, ExcelJS, written to the OS temp dir –
   never into the repo) is uploaded; Templates → Apply → the chart redraws from the new data (path and y ticks
   change, y range grows) with the saved style and filters.
7. Exports, reopened with `@chartmaker/export/verify`: PNG 1× and 2× (width = on-screen width, 2× = double, provenance
   chunks), SVG (well-formed, embedded `@font-face`, title text, filter provenance), PPTX (1 slide, title, picture),
   XLSX (Data / Check register / Export info sheets, Data rows = rows matched on screen, frozen header), report PDF
   (page count = the report's, chart title text, `dataset=` keywords) and report PPTX (slides = pages).
8. No CSP violation and no console error during the whole run (the backend serves the app under its CSP).

Real-data safety: screenshots, videos and traces are off in every functional config; the modified copy and downloads
live in temp dirs that are deleted; no real value is written to the repository.

## Security (§13.8) – `apps/web/e2e/security.spec.ts`, `scripts/audit.sh`

* **No data egress**: `context.route('**')` records every request (page and worker) while uploading synthetic copies
  laced with SENTINEL strings (Activity Name/ID, Query3 comments, P6_Data names, PSR descriptions) and sentinel numbers
  (Planned cells), filtering, building the chart, saving a chart, a template and a filter set to the real backend,
  exporting PNG/SVG/PPTX/XLSX/PDF and visiting every page. Asserted: no request leaves the origin; no `/api` URL or
  body contains a sentinel or a native fixture value; no JSON body trips `looksLikeRowData` (the client mirror of the
  backend's `RowDataGuard`); bodies < 64 KB; static requests carry no body; ≥ 3 definitions really POSTed and what the
  backend stored is clean. (A run records 65 requests, 18 to `/api`, 3 of them writes.)
* **CSP + headers**: `/`, a client route, a hashed script, `/api/me` and `/health` carry the CSP of docs/BACKEND.md
  (no `unsafe-eval`), `nosniff`, `X-Frame-Options: DENY`, `Referrer-Policy: no-referrer`, `Permissions-Policy`,
  COOP/CORP same-origin; assets are `immutable`, the shell `no-cache`; unknown `/api` routes are 404 problem details.
  The app boots and loads data under that CSP with zero `securitypolicyviolation` events. The Ajv `new Function`
  concern (ASSUMPTIONS #28) does not arise: the browser never compiles schemas (`validateDefinition` is not called in
  the app; the backend validates every save).
* **Dependency audit** (`pnpm audit:deps`, 2026-12-01): `pnpm audit --prod` 0 advisories, full workspace 0,
  `dotnet list package --vulnerable --include-transitive` none. Fixed on the way: `fflate` 0.8.2 → 0.8.3
  (GHSA-px8p-9vwx-vf98, moderate – infinite loop on a malformed ZIP64 upload). The script fails on high/critical
  advisories and when an advisory database cannot be reached (`AUDIT_ALLOW_OFFLINE=1` downgrades that to a warning).

## Accessibility (§13.6) – `apps/web/e2e/a11y.spec.ts` (+ `smoke.spec.ts`)

* `smoke.spec.ts`: axe on every page, with data, light and dark.
* `a11y.spec.ts`: axe (WCAG 2.0/2.1/2.2 A + AA) with data loaded and overlays open – upload report, Explore with
  filters, inspector on the title and on a series, export menu, save-as-template / save-chart / save-filter-set
  dialogs, keyboard shortcuts sheet, Data → mappings, Templates with a saved template, Reports with a chart – light
  and dark: **zero serious/critical**, except one tolerated, annotated app finding (below).
* Keyboard-only main flow: Tab to "Upload" + Enter opens the file chooser, Tab to "Done", the Explore link, the tree
  (arrows + Space) for a team, the "13 wk" preset, the gallery ("Line", then Shift+Tab back to the shaded gap),
  Ctrl+S, type the name, Tab to Save, Enter → "Chart saved". Every target asserts `:focus-visible` with a drawn ring.

## Visual regression (§13.4) – `apps/web/e2e/visual/`

* `charts.visual.spec.ts`: the harness renders the chart-engine gallery – 22 core entries (column/bar/line/area/
  scatter/combo/shaded gap variants), 52 family entries, 13 workbook presets; synthetic test fixtures – and a test
  asserts that every type in the engine registry is covered. Each chart: light and dark × 480 × 300 and 320 × 200
  (presets at workbook size and 60 %) → 348 baselines.
* `templates.visual.spec.ts`: loads the synthetic demo in the app, then opens every card under "Built-in · …" on
  Templates and compares every chart it draws – light and dark × 1440 × 900 and 1100 × 800 → 56 baselines today
  (templates with an open action: per-team PvA, project cumulative, rebalancing results/scenarios/bottlenecks/trade/
  history/teams). Cards without an open action or without charts are annotated, not failed, so the suite follows the
  built-in template set when the templates stream merges; then run `pnpm e2e:visual:update` and review the new PNGs.
* Determinism: Chromium, deviceScaleFactor 1, fixed viewport, bundled Inter variable font awaited, reduced motion,
  CSS animations off, caret hidden, toasts hidden (`e2e/visual/screenshot.css`); tolerance `threshold 0.15`,
  `maxDiffPixelRatio 0.002`. Baselines come from synthetic data only. A tampered baseline fails (checked).

## Performance (§5, §13.7) – `pnpm perf`

| Budget | Measured (median, p95) | Budget |
|---|---|---|
| Parse in Node, the three real workbooks (`pnpm bench`) | 2,209–2,484 ms | < 3,000 ms |
| Parse in the browser through the app: real PvA + P6 Queries (to parse report) | 2,358 ms (checks done at 3,507 ms) | < 3,000 ms |
| Parse in the browser: synthetic PvA, 203,840 weekly rows | 1,007–1,145 ms (checks done ≈ 2 s) | < 3,000 ms |
| Query in Node: 200k rows filter + group + aggregate | 14.5–15.1 ms | < 50 ms |
| Facets in Node: 3 fields on 200k rows | 42–49 ms | < 150 ms |
| Filter change, harness: worker queries for 4 charts + facets, compile, draw, frame (200k rows) | 64–77 ms (p95 79–110) | < 150 ms |
| Filter change in the app (203,840-row upload, Hull toggle → chart redrawn + frame, incl. the 60 ms query debounce) | 87–94 ms (p95 110–113) | < 150 ms |
| 50k-point line, Canvas, LTTB → 1,500: work per zoom/pan event | 15–16 ms (p95 28) | < 33 ms (60 Hz target 16.7 ms) |
| 50k-point line: frame interval during wheel + drag gestures | 16.7 ms (p95 67) | < 33 ms |

The browser specs (`tests/perf/*.perf.spec.ts`, config `apps/web/playwright.perf.config.ts`) run with one worker;
the 200k-row workbook is generated at test time (`writeLargePvaWorkbook`, deterministic) in the OS temp dir. Results:
`tests/perf/results/*.json` (gitignored; uploaded as a CI artifact). Shared CI runners are slower and noisier than a
laptop; the margins above are ≥ 1.5× except the zoom work per event (2× vs its gate, borderline vs the 60 Hz target).

## Stability

Before committing, the functional e2e suite ran 3× in a row (`--repeat-each 3`: 36/36 passed, real variant 3/3), the
visual suite 3× (27/27) and in CI mode (`CI=1`, fresh servers, one worker) once each. Measures that removed
flakiness: mark clicks are dispatched on the element (a bbox-centre click can land on another mark); tree keyboard
navigation waits for the focus to move after each key (the tree re-renders on expand) and for facet counts to load;
toasts are hidden in screenshots; charts are screenshotted after their size has settled.

## Known gaps and findings (for apps/web/src)

* **Band colour of the shaded gap is not reachable in the UI**: `options.shadedGap.aboveColor/belowColor` are only
  shown when the inspector selection is the whole chart (`{ element: 'chart' }`), which Explore never selects (the
  "Chart area" button selects `chartArea`; clicking a band selects nothing). The flow styles the title and a series
  instead and records an annotation. Hook needed: a "Chart (type options)" selection in Explore.
* **axe `aria-hidden-focus` (serious) while a menu is open**: Radix `DropdownMenu` in modal mode hides the app shell
  with `aria-hidden` while the skip link / shell keep focusable descendants. Tolerated and annotated in
  `a11y.spec.ts` (`KNOWN`); fix in `components/ui.tsx` (`modal={false}` or `inert`), then delete the entry.
* **No remap dialog**: applying a template whose fields are missing only shows a toast (ARCHITECTURE "Template
  reload … a remap dialog is offered"). The a11y suite covers Data → mappings instead.
* jsPDF logs a console warning during report PDF export ("Unable to look up font label for font 'times', '600normal'")
  – harmless (Inter is embedded) but noisy.
* The visual gallery repeats the core chart list of `packages/chart-engine/test/charts.test.ts` (not exported there).
