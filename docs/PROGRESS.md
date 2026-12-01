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

- Phase 3 templates & polish: 13 built-in templates as definitions (docs/TEMPLATES.md), template charts with data
  sources (canonical tables or model tables: live Review from the checks library, rebalancing result, check run),
  Templates page with preview, parameters and remap dialog; Review headline verified on the real workbook; a11y roles
  and heading levels moved into the chart-engine SVG renderer; week helpers on the data-engine calendar; initial JS
  161 → 121 KB gzipped; Help (every check with thresholds, templates, exports, shortcuts).

## In progress (worktree branches)
- Stream 6 web app (apps/web) with integration adapters.
- Stream 3 remaining chart types + packages/inspector + CHART_CATALOGUE.md.

## Next
- Phase 3 integration: wire worker (data-engine + checks + rebalance), chart-engine + inspector + export into apps/web;
  built-in templates as definitions; Help pages; themes.
- Phase 4: e2e, visual regression, axe, perf benchmarks, no-data-egress test, independent review, VERIFICATION.md, README.

## Known follow-ups for integration
- Checks sum counts across datasets of one kind: the worker must pass only the active dataset per source.
- Scope filtering in checks ignores `flagged`/`rating` clauses.
- PVA-33 (chart inventory) returns not-enough-data until the parser inventories charts.

## Decisions
- See docs/adr/ and docs/ASSUMPTIONS.md.
