# Chartmaker – Architecture

Chartmaker is a browser-first analysis app for the production budgeting team. **All data processing happens in
the browser** (mostly in a Web Worker). A thin ASP.NET Core backend stores **definitions only** (charts,
templates, dashboards, reports, filter sets, threshold profiles, scenarios, team-master edits, preferences) and
delegates authentication to IT.

```
            ┌───────────────────────────── Browser ─────────────────────────────┐
 .xlsx ───▶ │  apps/web (React 18, Zustand)                                      │
 drop       │   │  UI thread: layout, filter panel, inspector, chart rendering   │
            │   │             (chart-engine scene graph → SVG / Canvas)          │
            │   ▼  postMessage (typed RPC, transferable column buffers)          │
            │  Worker: data-engine (readers, parsers, normalise, columnar store, │
            │          query layer) + checks + rebalance                         │
            │                                                                    │
            │  export (PNG/SVG/PDF/PPTX/XLSX) ← same scene graph, in-browser     │
            └──────────────────────────────┬─────────────────────────────────────┘
                                           │  HTTPS, JSON definitions only (no rows)
                                   ┌───────▼────────┐
                                   │ server (.NET 10)│  EF Core → SQL Server / SQLite(dev)
                                   │ ICurrentUser    │  auth = IT's scheme (stub in Dev)
                                   └────────────────┘
```

## Packages

| Package | Responsibility | Depends on |
|---|---|---|
| `packages/contracts` | Shared TS types + JSON Schemas: dataset model, semantic fields, query/filter spec, chart spec, scene graph, theme, template/dashboard/report layout, check profile + results, scenario, definition envelope. **No runtime logic** except schema validation helpers. | – |
| `packages/data-engine` | Workbook reading (ExcelJS), source detection, parsers (PvA team sheets, Raw Data (Parsed), Review, Query2/P6_Data, Query3/P6_History, Rebalancing Inputs), normalisation (project codes, team codes as text), ISO-week calendar, report-week calendar, columnar store, query engine (filter, group, aggregate, pivot, windows), worker RPC. | contracts |
| `packages/chart-engine` | From-scratch chart engine: spec validation + field resolver → transforms → scales → layout (text measurement, collision avoidance) → scene graph → SVG/Canvas renderers → interaction. One module per chart family. | contracts, d3 math modules |
| `packages/checks` | Check library (PVA-xx, P6-xx, H-xx, RB-xx, X-xx), threshold profiles, data-confidence rating, insight/narrative templates (rule-based, no AI). | contracts, data-engine |
| `packages/rebalance` | Manhour rebalancing model (margin, capacity, spreading, greedy fill + LP check, backlog/lag, trade check, bottlenecks, teams to watch), scenario runner and comparison. | contracts, data-engine |
| `packages/export` | PNG/SVG/PDF/PPTX/XLSX exporters driven by the scene graph; export metadata stamping. | contracts, chart-engine |
| `apps/web` | Vite SPA: shell, pages, filter panel, chart builder, inspector, dashboards, report builder, checks/insights pages, rebalancing UI, data/team master, templates, settings, help. Built-in templates live here as JSON definitions. | all packages |
| `server` | ASP.NET Core minimal API (.NET 10 LTS), EF Core, definitions CRUD/search/duplicate/version history/import-export, row-data rejection, `ICurrentUser` auth hook, static SPA hosting, OpenAPI, health. | – |

## Key flows

1. **Upload** → UI posts `File` objects (ArrayBuffer, transferred) to the worker → `detectSource` by sheet names
   and headers → parser → canonical tables (`fact_weekly`, `fact_psr`, `fact_assignment`, `fact_history`,
   `dim_*`) in a columnar store keyed by dataset id → **parse report** → **checks run automatically** → UI receives
   dataset metadata, field catalogue, parse report and check summary (not the rows).
2. **Chart** → a `ChartSpec` (semantic field names, never column letters) + the active `FilterState` → the UI asks
   the worker for a `QuerySpec` result (already filtered/grouped/aggregated, typically ≤ a few thousand rows) →
   chart-engine builds the scene graph on the UI thread and renders SVG (< ~5,000 marks) or Canvas.
3. **Template reload** → a saved definition's specs are re-bound with the field resolver against the new dataset;
   missing fields are reported and a remap dialog is offered.
4. **Export** → exporters consume the scene graph (same as screen) and produce files in the browser.
5. **Persistence** → definitions go to the backend via `/api/definitions`. When the backend is not reachable
   (e.g. `vite dev` without server) a local IndexedDB definition store is used with the same interface.

## Data rules

- Uploaded data lives in worker memory only; never persisted, never sent anywhere. `beforeunload` warns when
  there is unsaved work.
- Every canonical row carries a `sourceRef` (file, sheet, cell/range) for traceability ("Show source").
- Team codes are strings. Project codes are normalised to canonical hulls (`S040`) with `sourceProject` kept and
  `isCopy` flagged (user-overridable).
- Weeks are ISO 8601 (Mon–Sun). Week keys are `YYYY-Www` strings; `dim_week` maps them to dates, quarters and the
  PSR report index.

## Chart engine pipeline

`ChartSpec (JSON, specVersion) → resolve fields → data binding & transforms (stack, bin, cumulative, rolling,
regression…) → scales → layout (measure text with bundled font metrics; place title, legend, axes, labels;
collision avoidance) → scene graph (typed marks with stable ids) → renderer (SVG | Canvas2D) → interaction layer
(tooltips, crosshair, zoom/pan, brush, cross-filter, keyboard) → exporters`.

Rendering is deterministic: no randomness, stable ids, fonts measured from bundled metrics, so visual-regression
screenshots are reproducible.

## Performance budget

Parse PvA workbook + 18k-row P6 data < 3 s; filter change → re-aggregate + redraw < 150 ms on 200k rows; 50k-point
line chart pans/zooms smoothly (Canvas + LTTB). Parsing/querying never runs on the UI thread.

## Security

No AI/LLM/ML anywhere (lint-enforced import ban). No CDN at runtime (fonts and scripts bundled). CSP headers from
the backend. A Playwright test intercepts every request during an upload→export run and asserts no row data leaves
the browser. Backend rejects payloads that look like row data.
