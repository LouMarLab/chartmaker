# Progress log

## Done (merged to main, pushed to LouMarLab/chartmaker)
- Scaffold: pnpm workspace, TS 6.0.3 strict, ESLint (chart/AI import bans), Prettier, Vitest projects (globbed).
- .NET 10 SDK in the dev container (Microsoft Debian packages; see ASSUMPTIONS).
- Phase 0 research A–E (docs/research/*, golden/*.json, tools/research/*).
- Phase 1 contracts: data, query, checks, definitions, validation, DatasetBundle, EngineApi; JSON Schemas (draft-07,
  generated); DATA_DICTIONARY.md; CHECKS.md (101 checks; 102 since QA 2026-12-02 added X-07).
- Stream 8 backend (server/): definitions API, auth hook, row-data guard; 129 xUnit tests.
- Stream 5 rebalance: all 2,803 golden values; 130 tests; REBALANCING_SPEC.md.
- Stream 2 chart-engine core: spec v1, layout, scene graph, SVG/Canvas, interaction, bar/line/area/scatter/combo,
  shaded gap; 201 tests; CHART_ENGINE.md.

- Stream 7 export: SVG/PNG/PDF/PPTX/XLSX from the scene graph; verify helpers.
- Stream 1 data-engine: own XLSX reader, parsers, calendar, store/query, RPC; parse 2.1 s; all golden facts.
- Stream 4 checks: 101 checks, ratings, profiles, insights; real-data golden 24/24.
- Totals on main: 817 tests, 97.5 % lines over data-engine/checks/rebalance/chart-engine.

- Stream 3 chart types + inspector: 34 families, 16 workbook presets, packages/inspector, CHART_CATALOGUE.md.
- Stream 6 web app: all pages, filter panel, builder, inspector mounted, dashboards, reports, checks, insights,
  rebalancing, worker wired (data-engine + checks + rebalance), exports; 77 unit + 6 e2e (axe on 11 pages).
- Default palette raised to 3:1 non-text contrast; strict parse budget isolated in `pnpm bench`.
- Phase 3 templates & polish: 13 built-in templates as definitions (docs/TEMPLATES.md), template charts with data
  sources (canonical tables or model tables: live Review from the checks library, rebalancing result, check run),
  Templates page with preview, parameters and remap dialog; Review headline verified on the real workbook; a11y roles
  and heading levels moved into the chart-engine SVG renderer; week helpers on the data-engine calendar; initial JS
  161 → 121 KB gzipped; Help (every check with thresholds, templates, exports, shortcuts).
- Totals on main: 1,133 tests; 6 e2e; build green.

- Final gap-closing stream: a Show me preset for every check id (27, no silent fallback), the accessible data-table
  view on every chart, title/axis-title boxes drawn, per-hull Results chart, chart inventory + PVA-33, axis crossing
  at category n / tick-mark interval / label high-low, fraction/text/conditional number formats, Chart Styles gallery
  and Colorful/Monochromatic sets; VERIFICATION 451 met / 7 partial / 1 out of scope; 1,285 Vitest tests.

- Phase 4 verification (merged): e2e flow on synthetic + real data, no-egress + CSP + audit, visual regression,
  perf benchmarks, TESTING.md; independent review (docs/review/INDEPENDENT_REVIEW.md) and all its fixes;
  VERIFICATION.md and README.md.
- Final state of main (2026-12-01): typecheck + lint green; Vitest 1,285 passed / 1 skipped, 97.85 % lines;
  e2e 14 passed with real data; visual 9 passed; backend 129 passed; web build green; audit clean; `pnpm perf`
  all budgets met.

- **Stakeholder QA of 2026-12-02 (CM-01…CM-27):** all 27 items fixed in four streams (A checks and scope, B Explore
  and chart engine, C Rebalancing, D shell / Home / Data / Dashboards / Reports) and merged. New check X-07 (102 checks).
  Item-by-item status, verified numbers and the not-done list: `docs/qa/2026-12-02-response.md`. Verified on merged
  main: typecheck, lint, 1,392 tests (97.9 % lines), e2e 14/14 on the real files, visual 9/9, all perf budgets met
  (filter change p95 128.6 ms; checks finish 2.7 s after the parse).

- **Leftovers round of 2026-12-02** (five streams, owner decisions recorded in `docs/ASSUMPTIONS.md` "Product-owner
  decisions of 2026-12-02", A-100…A-149): share links, scope on every chart and on Home, chart-type gating,
  department codes included by default, no keeping of uploaded data (asserted by e2e), Reconcile datasets page,
  scenario save/export gaps, docked inspector at 1206 px, lean ExcelJS chunk, Gantt collapse/virtualisation, true 3-D
  charts (ADR-0006, no new dependency), text/title/layout parity, series/fill/line/shadow parity, table sort/export,
  named chart styles. Excel catalogue: 371 done, 1 partial, 0 not done. Verified on merged main: typecheck, lint,
  1,650 tests (97.77 % lines), e2e 22/22 on the real files, visual 9/9 (556 baselines), all perf budgets met,
  backend 129/129. Follow-up table: `docs/qa/2026-12-02-response.md`.
- **Picture fills stay in the tab** (owner decision, A-150): never in saved definitions, share links or definition
  files (stripped by the definitions client wrapper, refused by both validators); every export includes them
  (e2e `pictures.spec.ts`).

## In progress
- Nothing.

## Next (optional, beyond the spec as delivered)
- Needs data the uploads do not carry: physical output for the Productivity Report (blocks, tonnes, m²) and a finer
  sub-team split (the filter level is built and data-driven).
- Not planned: bevel / material / lighting presets and 3-D text (catalogue FO-46…48, FO-66).
- Smaller limits listed in the QA response follow-up (scope line not in exports, tile table sort not saved, 3-D charts
  without secondary axes / trendlines / zoom, pictures from file only).

## Known follow-ups for integration
- (done) Worker passes checks only the active dataset per source.
- Scope filtering in checks ignores `flagged`/`rating` clauses.
- (done) PVA-33 audits the reader's chart inventory (237 charts on the sample).

## Decisions
- See docs/adr/ and docs/ASSUMPTIONS.md.
