# Progress log

## Done (merged to main, pushed to TheKaylohh/chartmaker)
- Scaffold: pnpm workspace, TS 6.0.3 strict, ESLint (chart/AI import bans), Prettier, Vitest projects (globbed).
- .NET 10 SDK in the dev container (Microsoft Debian packages; see ASSUMPTIONS).
- Phase 0 research A–E (docs/research/*, golden/*.json, tools/research/*).
- Phase 1 contracts: data, query, checks, definitions, validation, DatasetBundle, EngineApi; JSON Schemas (draft-07,
  generated); DATA_DICTIONARY.md; CHECKS.md (101 checks).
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

## In progress (worktree branches)
- Phase 4: full e2e flow (synthetic + real), no-egress + CSP + audit, visual regression, perf benchmarks, CI, TESTING.md.
- Review fixes (docs/review/INDEPENDENT_REVIEW.md): tooltips + Show source (B1), zoom/pan/legend/brush that change the
  view and an overlay layer (M1, M2), Measure filter (M3), team-default profile at start-up (M4), exports from tiles and
  dashboards + options dialog (M5), ZIP limits + upload watchdog (M9), row-limit notice + LTTB (M10), all minors and
  nits; element picker for the whole chart (band colours) and non-modal menus (e2e findings).

## Next
- Independent review subagent (reads code without notes, checks against SPEC) → fixes.
- VERIFICATION.md (every requirement → code + test/screenshot, gaps stated) and README.md.

## Known follow-ups for integration
- (done) Worker passes checks only the active dataset per source.
- Scope filtering in checks ignores `flagged`/`rating` clauses.
- PVA-33 (chart inventory) returns not-enough-data until the parser inventories charts.

## Decisions
- See docs/adr/ and docs/ASSUMPTIONS.md.
