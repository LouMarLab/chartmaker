# Chartmaker – working conventions

Read `docs/PROGRESS.md` first (current state, decisions), then `docs/ARCHITECTURE.md`. The full requirements are
in `docs/SPEC.md`. Research findings are in `docs/research/`; consolidated specs in `docs/DATA_DICTIONARY.md`,
`docs/REBALANCING_SPEC.md`, `docs/CHECKS.md`, `docs/CHART_CATALOGUE.md`. Assumptions: `docs/ASSUMPTIONS.md`.

## Commands
- `pnpm install` – install workspace deps (pnpm 10, Node ≥ 22.12).
- `pnpm typecheck` / `pnpm lint` / `pnpm test` / `pnpm verify` (all three).
- `pnpm test:coverage` – coverage (≥ 90 % lines on data-engine, checks, rebalance, chart-engine core).
- `pnpm vitest run --project <name>` – one package (names: contracts, data-engine, chart-engine, checks, rebalance, export, inspector, web).
- `pnpm dev` – web app (Vite). `pnpm e2e` – Playwright (Chromium is pre-installed; pass `--trace off`).
- Backend: `cd server && dotnet test` / `dotnet run --project src/Chartmaker.Api`.

## Package map
contracts (types + JSON Schemas, no logic) ← data-engine ← checks, rebalance; contracts ← chart-engine ← export, inspector (React); apps/web uses all.

## Rules
- TypeScript strict; no `any` without a `// eslint-disable-next-line` + reason comment. Document public APIs with TSDoc.
- Team codes are **strings**. ISO weeks (Mon–Sun) are our own tested code (`data-engine/src/calendar`).
- **No charting libraries** (d3-scale/shape/array/format/time/interpolate/color only). **No AI/LLM/ML**. Lint enforces both.
- Uploaded data never leaves the browser and is never stored server-side. Backend stores definitions only.
- `sample-data/` is company data: gitignored; never commit it, never paste its rows anywhere. Golden tests read it
  via `CHARTMAKER_SAMPLE_DATA` (default `<repo>/sample-data`) and **skip with a clear message** when absent; each
  golden test has a synthetic-fixture twin under `fixtures/` that always runs.
- Every number in a template, check or golden test comes from the files (see `docs/research/golden/*.json`).
- When data contradicts the spec, the data wins: fix the docs and note it in `docs/ASSUMPTIONS.md`.
- Tests live next to code (`src/**/*.test.ts`) or in `test/`. Deterministic: no `Math.random`, no wall-clock in logic.
- Small, meaningful commits. Never commit `sample-data/`.
