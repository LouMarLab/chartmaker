# Chartmaker

A browser-based chart, check and rebalancing tool for the production budgeting team (production teams 610–690). It
reads the team's Planned vs Actual (PSR) workbook, the raw P6 query exports and the Manhour Rebalancing workbook,
checks every upload automatically, explains the results with rule-based findings, rebuilds the rebalancing model with
live levers, and makes every chart, dashboard and report saveable and reusable.

- **Uploaded data never leaves the browser.** Parsing, querying, checks and rebalancing run in a Web Worker. The server
  stores *definitions only* (charts, templates, dashboards, reports, filter sets, threshold profiles, scenarios, team
  master edits, preferences) and rejects anything that looks like row data.
- **No AI, no LLM, no ML.** Every finding comes from a named rule with visible thresholds.
- **Own chart engine** (SVG + Canvas, from scratch; only d3 math helpers), including a native shaded-gap
  Planned vs Actual chart.
- Works on a network **without internet access**: fonts and scripts are bundled.

Requirements live in [`docs/SPEC.md`](docs/SPEC.md); how they are met, and what is not, in
[`docs/VERIFICATION.md`](docs/VERIFICATION.md).

## Repository map

| Path | What |
|---|---|
| `packages/contracts` | Shared TypeScript types + generated JSON Schemas (definitions, data model, chart spec, checks, scenarios, worker API). |
| `packages/data-engine` | Own XLSX reader, parsers for every source, ISO-week calendar, columnar store, query engine, worker RPC. |
| `packages/chart-engine` | The chart engine: spec → layout → scene graph → SVG/Canvas, interaction, every Excel chart type plus Gantt, Sankey, control charts and more (see docs/CHART_CATALOGUE.md), presets. |
| `packages/inspector` | React inspector that edits every chart element. |
| `packages/checks` | 101 checks, data-confidence ratings, threshold profiles, rule-based insights. |
| `packages/rebalance` | Manhour rebalancing model, scenario runner and comparison, LP optimality check. |
| `packages/export` | PNG, SVG, PDF, PowerPoint and Excel exporters driven by the scene graph. |
| `apps/web` | The React single-page app (Vite). Built-in templates in `apps/web/src/templates/builtin/`. |
| `server` | ASP.NET Core (.NET 10) definitions API, EF Core (SQL Server / SQLite), auth hook. |
| `docs/` | Spec, architecture, ADRs, data dictionary, checks catalogue, rebalancing spec, chart catalogue, templates, testing, verification. |
| `fixtures/` | Synthetic workbooks and expected values used by tests (no company data). |
| `sample-data/` | **Company workbooks — gitignored, never committed.** Put the real files here to run the golden tests. |

## Prerequisites

- Node.js ≥ 22.12 and pnpm 10 (`corepack enable` or `npm i -g pnpm@10`).
- .NET SDK 10 (for the backend).
- For end-to-end tests: Chromium for Playwright 1.63 (`pnpm exec playwright install chromium` where allowed).

## Run locally

```bash
pnpm install
```

```bash
pnpm dev
```

The app opens on http://localhost:5173. Without the backend it stores definitions in the browser (IndexedDB) and
says so; everything else works. To run with the backend (dev user `dev.user`, SQLite file):

```bash
cd server && dotnet run --project src/Chartmaker.Api
```

Vite proxies `/api` to http://localhost:5080. Click **Load synthetic demo data** on Home to try the app without
company files, or drop the three workbooks onto the upload area.

## Test

| Command | What it runs |
|---|---|
| `pnpm verify` | Typecheck + lint + all unit/integration tests. |
| `pnpm test:coverage` | Tests with coverage (≥ 90 % lines on data-engine, checks, rebalance, chart-engine). |
| `CHARTMAKER_SAMPLE_DATA=$PWD/sample-data pnpm test` | Also runs the golden tests against the real workbooks (they skip with a message otherwise). |
| `pnpm bench` | Strict parse-time and query budgets, run in isolation. |
| `pnpm e2e` | Playwright end-to-end, accessibility (axe) and data-egress tests. |
| `cd server && dotnet test` | Backend xUnit tests. |

Details of every suite, and the measured numbers, are in [`docs/TESTING.md`](docs/TESTING.md).

## Build and deploy

```bash
pnpm build
```

```bash
cd server && dotnet publish src/Chartmaker.Api -c Release -o ../out
```

Deploy `out/` as an ASP.NET Core app and copy `apps/web/dist` next to it. Set at least:

| Setting (env var form) | Value |
|---|---|
| `ASPNETCORE_ENVIRONMENT` | `Production` |
| `Spa__Path` | Path of the built web app (`apps/web/dist`). |
| `Database__Provider` | `SqlServer` |
| `ConnectionStrings__Chartmaker` | SQL Server connection string (from your secret store). |
| `Auth__Scheme` | `Negotiate`, `JwtBearer` or `OpenIdConnect` (see below). |
| `Auth__TeamAdminRole` | AD group / Entra role that may publish team templates and default profiles. |
| `Schemas__RequireAll` | `true` |

Apply database migrations with the idempotent script described in [`docs/BACKEND.md`](docs/BACKEND.md#database-and-migrations).
The server serves the SPA with a strict Content-Security-Policy and exposes `/health` and `/openapi/v1.json`.

## Where IT plugs in authentication

Chartmaker has **no login system of its own**. All authentication wiring is in one place:
`server/src/Chartmaker.Api/AuthSetup.cs`, method `AddChartmakerAuth`, with four marked blocks
**`IT PLUGS IN HERE (A)…(D)`**: (A) Windows Authentication (Negotiate/Kerberos), (B) Entra ID / OIDC bearer tokens,
(C) Entra ID / OIDC browser sign-in with a cookie, (D) any other ASP.NET Core scheme. Application code only sees the
`ICurrentUser` interface. The development stub user is registered **only** in the Development environment; with no
scheme configured every API call returns 401. Step-by-step instructions with code: [`docs/BACKEND.md`](docs/BACKEND.md#where-it-plugs-in-authentication).

## Data handling

- `sample-data/` is gitignored and must never be committed or shared.
- Golden expectations in `docs/research/golden/` are derived aggregates (totals, ratios, ratings, cell references),
  not rows; see `docs/ASSUMPTIONS.md` entry 4.
- Every export records the dataset name, data date, filters applied and app version.
