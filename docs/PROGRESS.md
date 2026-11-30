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

## In progress (worktree branches)
- Stream 1 data-engine (own XLSX reader, parsers, calendar, store/query, RPC).
- Stream 4 checks + insights (golden tests enabled after data-engine merges).
- Stream 6 web app (apps/web) with integration adapters.
- Stream 3 remaining chart types + packages/inspector + CHART_CATALOGUE.md.
- Stream 7 export (SVG/PNG/PDF/PPTX/XLSX).

## Next
- Phase 3 integration: wire worker (data-engine + checks + rebalance), chart-engine + inspector + export into apps/web;
  built-in templates as definitions; Help pages; themes.
- Phase 4: e2e, visual regression, axe, perf benchmarks, no-data-egress test, independent review, VERIFICATION.md, README.

## Decisions
- See docs/adr/ and docs/ASSUMPTIONS.md.
