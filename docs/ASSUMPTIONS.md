# Assumptions and decisions taken without asking

Each entry: decision, reason, where it matters. Data-driven corrections to the spec are marked **[data]**.

1. **Workbook reading = own XLSX reader (fflate + XML scanner); writing = ExcelJS.** `cdn.sheetjs.com` is unreachable; npm `xlsx@0.18.5` has high advisories; the reachable SheetJS 0.20.3 is an unverifiable third-party republish; ExcelJS reads too slowly (4.7 s) and drops cached zeros. See ADR-0002.
2. **TypeScript 6.0.3** (not 7.x): typescript-eslint 8.x supports TypeScript < 6.1. See ADR-0001.
3. **.NET 10 LTS** for the backend (current LTS on 2026-11-30; .NET 8 left support on 2026-11-10).
4. Research documents under `docs/research/` and golden expectation files under `docs/research/golden/` contain
   **derived aggregates** (totals, ratios, ratings, cell references) from the company workbooks, which tests need;
   they contain no raw row dumps. If this is not acceptable, move `docs/research/golden/` out of the repo and point
   `CHARTMAKER_GOLDEN` at it.
