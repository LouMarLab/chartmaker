# ADR-0002: Own fast XLSX reader (fflate + hand-written XML scanner); ExcelJS for writing

Status: accepted (2026-11-30), amended after research E (docs/research/E-export-formats.md)

## Context
Spec §5 allows SheetJS CE from the official `cdn.sheetjs.com` tarball, or ExcelJS. The CDN is unreachable from the
build environment; the npm `xlsx@0.18.5` package is stale with two high advisories (prototype pollution on parse).
Research E measured, on the real workbooks in two parallel workers:
- ExcelJS 4.4.0: ~4.7 s (misses the 3 s budget) and drops cached formula results equal to 0 from `cell.value`
  (5,848 cells in the PvA workbook; `cell.model.result` recovers them).
- SheetJS CE 0.20.3: ~2.0 s, but the only reachable copy is a third-party npm republish (`@e965/xlsx`) that cannot
  be verified against the official build — a supply-chain risk the spec explicitly steers away from.

## Decision
- **Reading**: our own minimal XLSX reader in `data-engine/src/io/xlsx/`: unzip with `fflate` (MIT, no deps), then a
  hand-written forward-only XML scanner for `workbook.xml`, `sharedStrings.xml`, `styles.xml` (number formats only)
  and `sheetN.xml` cells (`t` = s|str|inlineStr|b|e|n, `<v>` cached values incl. 0, `<f>` presence/text, error codes
  `#N/A`, `#VALUE!`, …), merged ranges, defined names, sheet visibility, and drawing/chart rels for inventory.
  It reads only what the parsers need, runs in the worker, and is covered by unit tests on synthetic XLSX files
  written by ExcelJS in tests.
- **Writing**: ExcelJS 4.4.0 (styled export), with `uuid` overridden per research E.
- The reader sits behind the `WorkbookReader` interface so an officially sourced SheetJS build can be swapped in if IT
  mirrors the tarball.

## Consequences
More code to own (≈ 500–800 lines), but no unverified dependency, cached zeros preserved, typed error values, and
parse time expected well under the 3 s budget (verified by the perf benchmark in CI).
