# @chartmaker/data-engine

Pure TypeScript (no DOM): runs in Node tests and in the analysis Web Worker. It reads the uploaded workbooks,
detects what they are, parses every layout described in `docs/DATA_DICTIONARY.md` into the canonical tables,
and answers queries, facets and exports from a columnar store.

```
bytes ─▶ io/xlsx (own reader: fflate + forward-only XML scanner, lazy per sheet)
      ─▶ detect (sheet names, header rows, table names – never the file name)
      ─▶ parse/* (PvA team sheets, PSR + report calendar, Review, P6 Query A/B, Rebalancing Inputs)
      ─▶ model/dims (dim_team with name history, dim_project, dim_week, dim_wbs)  ─▶ DatasetBundle
DataEngine ─▶ store (dictionary-encoded + Float64Array columns, built lazily) ─▶ query (filter → group → measures → windows → top-N → pivot → sort → limit)
```

## Public API

| Name | Signature / purpose |
|---|---|
| `readUpload` | `(bytes: Uint8Array, fileName: string, opts: { uploadedAt: string; dense?; psrWeekly?; dataDate?; countedHulls? }) => DatasetBundle[]` – pure; throws `UnrecognisedFileError` (with a failed `ParseReport`) for unknown layouts. `readUploadDetailed` also returns engine extras (`teamNumeric`). |
| `DataEngine` | implements the data part of `EngineApi`: `load`, `removeDataset`, `listDatasets`, `setOverrides`, `fields`, `teams`, `projects`, `query`, `facets` (first field, EngineApi shape), `exportRows`; plus `getBundles()`, `getBundle(id)`, `toRebalanceData(datasetId, historyDatasetId?)`, `facetsAll(req)`, `setQueryContext({ badges, findingsByCheck, ratings })`, `addDatasets(...)` and `*Sync` variants for in-worker callers. |
| `exposeApi(endpoint, impl)` / `createClient<T>(worker)` | tiny typed RPC over `postMessage`; ArrayBuffers in args/results are transferred (`transfer()` for explicit lists). |
| `openWorkbook(bytes): WorkbookReader` | the own XLSX reader (`sheet`, `sheetHead`, `tables`, `definedNames`, `date1904` …). |
| calendar | `weekKeyOfSerial`, `weekMonday`, `addWeeks`, `weeksInIsoYear`, `weekQuarter`/`weekMonth` (of the Thursday), `excelSerialToUtcMs` (1900/1904), `ReportCalendar`, `defaultReportCalendar()` (report 1 = 2025-W52 + 2026-W01), `buildDimWeek`. |
| helpers | `canonicalProject`, team rules (`familyOf`, `expectedDepartment`, …), `pvaSlotAudit` (Review slot audit, `workbook` or `report` view), `lttb` downsampling, `executeQuery`, `facetAll`, `defaultMeasure(field)`. |

Notes:
* A Rebalancing workbook yields **one** dataset (`rebalancing-workbook`) carrying `fact_assignment`, `fact_history`
  and `rebalancing_inputs`; `Rebalancing Dataset Queries.xlsx` yields two (`p6-assignments`, `p6-history`).
  Pick bundles by the tables they carry. Two uploads of the same kind coexist (ids include `uploadedAt`).
* PvA values are mapped by the sub-block **header label** (= report index); `position` is kept and
  `isLabelPositionMismatch` flags 610/620. Default output omits both-blank slots after the sheet's last reported
  week (`dense: true` keeps them). ALL TABLES blocks are kept as structure only.
* `fact_psr.nodeKey` uses `C6D`/`C6I` for the split production categories (see the contract comment).

## Query examples

```ts
// Planned vs worked per team for the last 13 weeks, with the P/W ratio and a cumulative series
engine.query({
  datasetIds: [pvaId], table: 'fact_weekly',
  filters: [{ id: 'w', kind: 'weekRange', preset: 'lastNWeeks', n: 13 },
            { id: 's', kind: 'values', field: 'teamSheet', mode: 'include', values: ['610'] }],
  groupBy: [{ field: 'team' }, { field: 'isoWeek', dense: true }],
  measures: [{ as: 'planned', agg: 'sum', field: 'planned' },
             { as: 'worked', agg: 'sum', field: 'actual' },
             { as: 'ratio', agg: 'ratio', numerator: { agg: 'sum', field: 'planned' },
               denominator: { agg: 'sum', field: 'actual' } }],
  windows: [{ kind: 'cumulative', measure: 'planned', as: 'cumPlanned', partitionBy: ['team'] }],
});

// 600s remaining hours by hull and quarter of Remaining Finish, as a pivot
engine.query({
  datasetIds: [p6Id], table: 'fact_assignment',
  filters: [{ id: 'six', kind: 'values', field: 'isSixHundreds', mode: 'include', values: [true] }],
  groupBy: [{ field: 'hull' }, { field: 'remainingFinish', timeBin: 'quarter', as: 'q' }],
  measures: [{ as: 'remaining', agg: 'sum', field: 'remaining' }],
  pivot: { rowFields: ['hull'], columnField: 'q', valueMeasure: 'remaining', totals: true },
});

// Top 10 teams by history hours, rest folded into "Other"; facet counts for the filter panel
engine.query({ datasetIds: [histId], table: 'fact_history', filters: [], groupBy: [{ field: 'team' }],
  measures: [{ as: 'hours', agg: 'sum', field: 'actual' }], topN: { n: 10, by: 'hours', otherBucket: true } });
engine.facetsAll({ datasetIds: [histId], table: 'fact_history', fields: ['team', 'project'], filters });
```

Filters: `values` (include/exclude, `null` = blanks), `range`, `dateRange` (calendar days), `weekRange`
(`ytd` / `lastNWeeks` / `quarter` / `custom` anchored at the dataset's latest week, its data date or a week key),
`reportWeekRange`, `tree` (`org`: department → family → team → subTeam; `wbs`: wbsL1…6), `flagged` / `rating`
(from the check context), `text`. Measures: `sum avg min max count distinct median`, `ratio` (after aggregation),
`share-of-total`, conditional `where`. Virtual fields: `gap` = actual − planned, `ratio` = planned ÷ actual (the
Review's "Planned / worked"), `hoursPerActivity`, `rowCount`, `rating`/`severity`/`flagged`.

## Performance (Node 22, this dev container)

| What | Result |
|---|---|
| Parse PvA + Rebalancing workbook + Queries file | ~1.9–2.1 s total (≈ 0.85 / 0.63 / 0.62 s); budget 3 s, asserted by the golden test |
| Own reader alone (788,925 cells, PvA) | ~0.36 s |
| 200k rows: 3 filters + group by team × week + 3 measures | median ~12–13 ms (budget 50 ms, `test/bench.test.ts`) |
| Facets (3 fields) on 200k rows | ~36 ms |

## Tests

* `test/golden/*.golden.test.ts` – the real workbooks (`CHARTMAKER_SAMPLE_DATA`, default: nearest `sample-data/`);
  skip with a message when absent.
* `test/fixtures.test.ts` – the always-running twins on `fixtures/data-engine/*.xlsx`; regenerate with
  `pnpm --filter @chartmaker/data-engine exec tsx ../../fixtures/data-engine/gen/generate.ts`.
* Unit tests next to the code (calendar, reader, RPC, normalisation), `test/query.test.ts` (fast-check properties),
  `test/bench.test.ts`. Line coverage of `src/` on fixtures only: ~94 %.
