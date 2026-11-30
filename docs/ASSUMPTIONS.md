# Assumptions and decisions taken without asking

Each entry: decision, reason, where it matters. Data-driven corrections to the spec are marked **[data]**.

1. **Workbook reading = own XLSX reader (fflate + XML scanner); writing = ExcelJS.** `cdn.sheetjs.com` is unreachable; npm `xlsx@0.18.5` has high advisories; the reachable SheetJS 0.20.3 is an unverifiable third-party republish; ExcelJS reads too slowly (4.7 s) and drops cached zeros. See ADR-0002.
2. **TypeScript 6.0.3** (not 7.x): typescript-eslint 8.x supports TypeScript < 6.1. See ADR-0001.
3. **.NET 10 LTS** for the backend (current LTS on 2026-11-30; .NET 8 left support on 2026-11-10).
4. Research documents under `docs/research/` and golden expectation files under `docs/research/golden/` contain
   **derived aggregates** (totals, ratios, ratings, cell references) from the company workbooks, which tests need;
   they contain no raw row dumps. If this is not acceptable, move `docs/research/golden/` out of the repo and point
   `CHARTMAKER_GOLDEN` at it.
5. **Rebalancing – duplicate priorities block the plan** (`plan = null` with a Fix data check) instead of reproducing the
   workbook's double count. See docs/REBALANCING_SPEC.md §8.
6. **Rebalancing – unscheduled hours are reported plainly.** The greedy fill equals the workbook's LP optimum only when
   all hours fit in 12 quarters; otherwise the plan status says how many hours are not scheduled instead of "optimal".
7. **Rebalancing – more than three hulls** use objective weight n + 1 − priority (generalising the workbook's 3-hull weights).
8. **Rebalancing – divide-by-zero guards:** finish before start → zero-duration row (hours land on the start day);
   a quarter with 0 working weeks is skipped. Hours dated before quarter 1 are dropped as in the workbook and flagged
   by data check 6.
9. **Rebalancing – `BottleneckRow.tradeIndex`** indexes the trades table without the workbook's blank family rows; the
   rank-score tie-break uses the workbook row number so ranks match.
