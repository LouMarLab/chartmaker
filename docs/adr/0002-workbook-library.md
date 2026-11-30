# ADR-0002: ExcelJS for reading and writing workbooks

Status: accepted (2026-11-30); benchmark details in docs/research/E-export-formats.md

Context: spec §5 allows SheetJS CE from the official `cdn.sheetjs.com` tarball, or ExcelJS. The CDN is blocked from
the build environment and the npm `xlsx` package (0.18.5) is stale.
Decision: ExcelJS 4.4 for both reading (in the worker) and writing (styled XLSX export).
Consequences: one library for both directions; ExcelJS exposes cached formula results and error values
(`{ error: '#N/A' }`), which the parsers need. If IT later mirrors the SheetJS tarball internally, the reader is
isolated behind `data-engine/src/io/workbook.ts` (`WorkbookReader` interface) and can be swapped.
