# Chart catalogue

Every chart type, element and option of the chart engine against the research D checklist
(`docs/research/D-excel-chart-inventory.md`), which preset reproduces which workbook chart, and where the deterministic
SVG snapshots live. Generated from the plugin registry and `presetIndex`; statuses are maintained by hand.

Status legend: **done (stream 2)** = core engine (`docs/CHART_ENGINE.md` §14), **done (stream 3)** = chart families,
gaps and inspector (this stream), **partial**, **not done** (with priority/reason), **app stream** (owned by the web
app / export), **out of scope** (with reason).

## 1. Chart types (plugin registry)

`type` is the `ChartSpec.type` id. Snapshots: `packages/chart-engine/test/__snapshots__/<file>.svg` (core) and
`…/__snapshots__/families/<file>.svg` (light 480 × 300; `<file>-dark-320.svg` = dark theme at 320 × 200 for a representative subset).

| type | Label | Group | Research D ids | Snapshots |
|---|---|---|---|---|
| `column` | Column | Core | CT-01..06, CO-01..04, CO-07/08 | column-clustered, column-stacked, column-stacked100, column-depth |
| `bar` | Bar | Core | CT-09..12 | bar-clustered, bar-stacked |
| `line` | Line | Core | CT-13..21, EL-80..82 | line-markers, line-smooth, line-stepped, line-stacked, line-stacked100 |
| `area` | Area | Core | CT-22..24 | area, area-stacked, area-stacked100 |
| `scatter` | Scatter | Core | CT-33..37 | scatter-markers, scatter-lines, scatter-smooth, combo-secondary-x |
| `shadedGap` | Shaded gap | Core | BX-01..13 | shaded-gap-weekly, shaded-gap-cumulative, shaded-gap-stepped-gapbars, shaded-gap-dark |
| `pie` | Pie | Excel parity | CT-26, CT-28, CO-20, CO-21, CO-03, AL-20, EL-73 | families/pie (+dark), families/pie-exploded |
| `doughnut` | Doughnut | Excel parity | CT-31, CT-32, CO-22 | families/doughnut (+dark) |
| `pieOfPie` | Pie of pie | Excel parity | CT-29, CO-30, CO-31, CO-32, CO-33, CO-34, CO-35, CO-36, CO-37, AL-21 | families/pie-of-pie |
| `barOfPie` | Bar of pie | Excel parity | CT-30, CO-30, CO-31, CO-32, CO-33, CO-34, CO-35, CO-36, AL-21 | families/bar-of-pie |
| `bubble` | Bubble | Excel parity | CT-38, CT-39, AL-22, EL-65 | families/bubble, families/bubble-width-negative |
| `radar` | Radar | Excel parity | CT-40, CT-41, CT-42, AL-23, EL-55 | families/radar-lines, families/radar-markers, families/radar-filled |
| `heatmap` | Heatmap | Planning | BX-34, CT-43, CO-60 | families/heatmap (+dark), families/heatmap-bands |
| `severityHeatmap` | Severity heatmap | Checks | BX-36 | families/severity-heatmap |
| `contour` | Contour | Excel parity | CT-43, CT-44, CT-45, CT-46, AL-24 | families/contour, families/contour-wireframe |
| `calendarHeatmap` | Calendar heatmap | Planning | BX-35 | families/calendar-heatmap |
| `stock` | Stock | Excel parity | CT-47, CT-48, CT-49, CT-50, CO-61, CO-62, EL-80, EL-81 | families/stock-ohlc-volume (+dark), families/stock-hlc |
| `histogram` | Histogram | Excel parity | CT-51, CO-40, CO-41, CO-42, CO-43, CO-44, CO-45, CO-46, CO-47, AL-30 | families/histogram, families/histogram-overflow |
| `pareto` | Pareto | Excel parity | CT-52, CO-48, AL-31 | families/pareto |
| `boxWhisker` | Box & whisker | Excel parity | CT-53, CO-50, CO-51, CO-52, CO-53, CO-54, CO-55, CO-56, AL-32, AL-33, BX-96 | families/box-whisker (+dark), families/box-whisker-inner |
| `waterfall` | Waterfall | Excel parity | CT-54, CO-70, CO-71, CO-72, CO-73, AL-34, EL-17 | families/waterfall (+dark) |
| `funnel` | Funnel | Excel parity | CT-55, CO-80 | families/funnel |
| `treemap` | Treemap | Excel parity | CT-56, CO-90, CO-91, AL-35 | families/treemap (+dark), families/treemap-banner |
| `sunburst` | Sunburst | Excel parity | CT-57, AL-36, CO-91, CO-92 | families/sunburst |
| `sankey` | Sankey | Planning | BX-33 | families/sankey (+dark) |
| `marimekko` | Marimekko | Composition | BX-31 | families/marimekko |
| `sCurve` | S-curve forecast | Planning | BX-20, BX-21, BX-22, BX-23 | families/s-curve-forecast (+dark) |
| `variance` | Variance | Planning | BX-24 | families/variance-bars, families/variance-arrows |
| `dumbbell` | Dumbbell | Planning | BX-25 | families/dumbbell |
| `lollipop` | Lollipop | Planning | BX-26 | families/lollipop |
| `bullet` | Bullet | Planning | BX-27 | families/bullet |
| `capacityDemand` | Capacity vs demand | Rebalancing | BX-28, BX-29 | families/capacity-demand (+dark) |
| `slope` | Slope | Planning | BX-30 | families/slope |
| `controlChart` | Control chart | Checks | BX-38, BX-39, AL-90, AL-91 | families/control-chart (+dark) |
| `gantt` | Gantt / timeline | Planning | BX-32, BX-52 | families/gantt (+dark) |
| `sparkline` | Sparkline | Compact | BX-40 | families/sparkline-line, families/sparkline-winloss |
| `kpi` | KPI tile | Compact | BX-41 | families/kpi (+dark) |
| `table` | Table | Tables | BX-55, BX-57, BX-58, BX-59 | families/table |
| `pivot` | Pivot table | Tables | BX-56, BX-57, BX-58, BX-59, BX-40 | families/pivot (+dark) |
| `gapColumns` | Cumulative gap columns | Planned vs Actual | BX-01, BX-12 | families/gap-columns |
| `column3d` | 3-D column | 3-D | CT-04..08, CO-07..09, EL-44, EL-107 | three-d/column3d-clustered, -stacked, -stacked100, -depth (+dark), -cylinder, -shapes, -partial-pyramid, -partial-cone, -perspective |
| `bar3d` | 3-D bar | 3-D | CT-08, CT-12, CO-07..09 | three-d/bar3d-clustered, bar3d-stacked |
| `line3d` | 3-D line | 3-D | CT-19, CO-07..09, EL-44, EL-107 | three-d/line3d |
| `area3d` | 3-D area | 3-D | CT-25, CO-07..09, EL-44, EL-107 | three-d/area3d, area3d-stacked, area3d-stacked100 |
| `pie3d` | 3-D pie | 3-D | CT-27, CT-28, CO-09 | three-d/pie3d (+dark), pie3d-exploded |
| `doughnut3d` | 3-D doughnut | 3-D | CT-27, CO-09, CO-22 (beyond Excel) | three-d/doughnut3d |

Element/gap snapshots (families/): `multi-level-categories` (EL-28), `invert-if-negative` (CO-04), `excel-patterns`
(FO-09, FO-44), `arrows-callouts` (FO-27/28, EL-78), `small-multiples`, `small-multiples-independent` (BX-37).

Small multiples (BX-37) are not a type: binding `encodings.facet` on any chart compiles one panel per value
(`families/facet.ts`), shared scales = union of the panels' own domains, or independent; one shared title and legend.

## 2. Presets and the workbook charts they reproduce

`presetIndex` (exported by `@chartmaker/chart-engine`) lists every preset for the gallery; `presets.<id>(options)`
builds the spec. Sources: research A §8 / `golden/pva-chart-patterns.json` (K1–K4) and research C §8 (chart1–5).
Snapshots: `packages/chart-engine/test/__snapshots__/presets/<name>.svg` at the workbook size.

| Preset id | Label | Reproduces | Default fields | Snapshot |
|---|---|---|---|---|
| `plannedVsActualShadedGap` | Planned vs Actual (shaded gap) | — | `isoWeek`, `planned`, `actual` | shaded-gap-weekly (core) |
| `pvaBlockWeekly` | PvA weekly with up/down bars | K1 sub-team weekly (122 charts), K2 ALL TABLES weekly (18) | `isoWeek`, `planned`, `actual` | preset-k1-block-weekly |
| `pvaBlockCumulative` | PvA cumulative with continuous band | K3 ALL TABLES cumulative (18) | `isoWeek`, `planned`, `actual` | preset-k3-cumulative |
| `pvaPlannedOnly` | Planned only (sheet 700) | K1/K2/K3 sheet 700 (26) | `isoWeek`, `planned` | — |
| `sCodeCumulativeGap` | S-code cumulative gap | K4 S-code cumulative shaded gap (53) | `isoWeek`, `planned`, `actual` | preset-k4-scode-gap |
| `tempDashboard` | TEMP Dashboard small multiples | TEMP Dashboard (86 copies of team-sheet charts) | `team`, `isoWeek`, `planned`, `actual` | preset-temp-dashboard |
| `rebalancingResults` | Rebalancing results | Rebalancing chart1 (Results A51) | `quarter`, `demand`, `rebalanced`, `capacity` | preset-rebalancing-results |
| `rebalancingResultsByHull` | Rebalancing results by hull | Rebalancing chart1 per hull (R-9.4.4, small multiples) | `hull`, `quarter`, `demand`, `rebalanced`, `capacity` | — (template baselines `rebalancing-results-2-*`) |
| `capacityVsDemand` | Capacity vs demand | Rebalancing chart1 + chart2 combined (BX-28/29) | `quarter`, `demand`, `rebalanced`, `capacity`, `backlog` | preset-capacity-vs-demand |
| `rebalancingBacklog` | Backlog by quarter | Rebalancing chart2 (Results A72) | `quarter`, `backlog` | preset-rebalancing-backlog |
| `capacityScenarios` | Capacity scenarios | Rebalancing Results rows 23–25 (capacity scenarios) | `quarter`, `backlogRecent`, `backlogBest` | preset-capacity-scenarios |
| `scenarioOverlay` | Scenario overlay | — | `quarter`, `scenarioA`, `scenarioB` | (same builder as capacity-scenarios) |
| `bottlenecks` | Top bottlenecks | Rebalancing chart3 (Bottlenecks A16) | `familyName`, `recentRate`, `provenCapacity`, `rateNeeded` | preset-bottlenecks |
| `tradeInDetail` | Trade in detail | Rebalancing chart4 (Bottlenecks F16) | `quarter`, `plannedWithMargin`, `workedAtCapacity`, `capacity` | preset-trade-in-detail |
| `capacityHistory` | Capacity history | Rebalancing chart5 (Capacity A54) | `weekStart`, `actual`, `capacityInUse` | preset-capacity-history |
| `sCurveForecast` | S-curve forecast | — | `isoWeek`, `planned`, `actual` | preset-s-curve |
| `teamWeekHeatmap` | Team × week heatmap | — | `team`, `isoWeek`, `ratio` | preset-team-week-heatmap |

Workbook styling carried by the presets: K1/K2 Planned `#1F4E79` (circle 4 pt) and Actual `#C00000` (diamond 5 pt) at
1.73 pt, up/down bars gap 60 (orange `#F4B183` = actual above plan, green `#A9D18E` = below), −45° week labels every
3rd (K1) / 2nd (K2) week at 7 pt, `#,##0` axis titled "Hours per week", gridlines `#D9D9D9` 0.5 pt, legend bottom 8 pt,
title 9 pt bold; K3 cumulative without markers and up/down gap 0; sheet 700 planned only. K4: lines `#4472C4` /
`#ED7D31` 2.25 pt with circle 5 markers over stacked gap columns (gap 70, overlap 100; `Gap: Planned > Actual`
`#70AD47`, `Gap: Actual > Planned` `#E53935`, invisible baseline), title 14 pt, legend bottom 11 pt, "Cumulative
hours". Rebalancing charts: Office 2023 accents `#156082 #E97132 #196B24`, 2.25 pt lines, clustered columns with
overlap −10 (gap 80 chart1/chart4, gap 100 chart3), `mmm yyyy` date axis and `#D5DCE5` gridlines on chart5.
Known deviations: Excel's manual plot/legend layout fractions (K1 plot x 0.10 y 0.14 w 0.87 h 0.56) are not reproduced
(automatic layout); the K4 series-name defect (missing names on 630–690) is deliberately not reproduced.

## 3. Research D checklist (all ids)

### CT – Chart types and subtypes

| Id | Item | Status | Where / note |
|---|---|---|---|
| CT-01 | Clustered column | done (stream 2) | column/bar/line/area/scatter plugins |
| CT-02 | Stacked column | done (stream 2) | column/bar/line/area/scatter plugins |
| CT-03 | 100 % stacked column | done (stream 2) | column/bar/line/area/scatter plugins |
| CT-04 | 3-D clustered column | done (stream 2) | column/bar/line/area/scatter plugins |
| CT-05 | 3-D stacked column | done (stream 2) | column/bar/line/area/scatter plugins |
| CT-06 | 3-D 100 % stacked column | done (stream 2) | column/bar/line/area/scatter plugins |
| CT-07 | 3-D column (series on depth axis) | done (stream G) | `column3d` (variant `standard`/unset): one row per series on a depth axis with series labels; true 3-D projection (families/three-d.ts, ADR-0006); snapshot three-d/column3d-depth |
| CT-08 | Column shape: box / full pyramid / partial pyramid / full cone / partial cone / cylinder | done (stream G) | `options.threeD.shape` + per-series `seriesShapes` (box, pyramid, pyramidToMax, cone, coneToMax, cylinder) on `column3d` / `bar3d`; snapshots three-d/column3d-shapes, -cylinder, -partial-pyramid, -partial-cone |
| CT-09 | Clustered bar | done (stream 2) | column/bar/line/area/scatter plugins |
| CT-10 | Stacked bar | done (stream 2) | column/bar/line/area/scatter plugins |
| CT-11 | 100 % stacked bar | done (stream 2) | column/bar/line/area/scatter plugins |
| CT-12 | 3-D clustered / stacked / 100 % bar | done (stream 2) | column/bar/line/area/scatter plugins |
| CT-13 | Line | done (stream 2) | column/bar/line/area/scatter plugins |
| CT-14 | Stacked line | done (stream 2) | column/bar/line/area/scatter plugins |
| CT-15 | 100 % stacked line | done (stream 2) | column/bar/line/area/scatter plugins |
| CT-16 | Line with markers | done (stream 2) | column/bar/line/area/scatter plugins |
| CT-17 | Stacked line with markers | done (stream 2) | column/bar/line/area/scatter plugins |
| CT-18 | 100 % stacked line with markers | done (stream 2) | column/bar/line/area/scatter plugins |
| CT-19 | 3-D line (ribbon) | done (stream G) | `line3d`: one ribbon per series on a depth axis; snapshot three-d/line3d |
| CT-20 | Smoothed line (series option "Smoothed line") | done (stream 2) | column/bar/line/area/scatter plugins |
| CT-21 | Stepped line (step-after / step-before / step-mid) | done (stream 2) | column/bar/line/area/scatter plugins |
| CT-22 | Area | done (stream 2) | column/bar/line/area/scatter plugins |
| CT-23 | Stacked area | done (stream 2) | column/bar/line/area/scatter plugins |
| CT-24 | 100 % stacked area | done (stream 2) | column/bar/line/area/scatter plugins |
| CT-25 | 3-D area / 3-D stacked / 3-D 100 % area | done (stream G) | `area3d` variants standard (depth axis), stacked, stacked100; snapshots three-d/area3d, -stacked, -stacked100 |
| CT-26 | Pie | done (stream 3) | families/pie.ts |
| CT-27 | 3-D pie | done (stream G) | `pie3d` (thickness, tilt, rotation, perspective, exploded slices, best-fit labels) and `doughnut3d` (beyond Excel); snapshots three-d/pie3d, pie3d-exploded, doughnut3d |
| CT-28 | Exploded pie / exploded 3-D pie (legacy subtype) | done (stream 3) | families/pie.ts |
| CT-29 | Pie of pie | done (stream 3) | families/pie.ts |
| CT-30 | Bar of pie | done (stream 3) | families/pie.ts |
| CT-31 | Doughnut | done (stream 3) | families/pie.ts |
| CT-32 | Exploded doughnut (legacy) | done (stream 3) | families/pie.ts |
| CT-33 | Scatter – markers only | done (stream 2) | column/bar/line/area/scatter plugins |
| CT-34 | Scatter – smooth lines and markers | done (stream 2) | column/bar/line/area/scatter plugins |
| CT-35 | Scatter – smooth lines | done (stream 2) | column/bar/line/area/scatter plugins |
| CT-36 | Scatter – straight lines and markers | done (stream 2) | column/bar/line/area/scatter plugins |
| CT-37 | Scatter – straight lines | done (stream 2) | column/bar/line/area/scatter plugins |
| CT-38 | Bubble | done (stream 3) | families/bubble-radar.ts (3-D bubble = shaded radial gradient) |
| CT-39 | 3-D bubble | done (stream 3) | families/bubble-radar.ts (3-D bubble = shaded radial gradient) |
| CT-40 | Radar | done (stream 3) | families/bubble-radar.ts |
| CT-41 | Radar with markers | done (stream 3) | families/bubble-radar.ts |
| CT-42 | Filled radar | done (stream 3) | families/bubble-radar.ts |
| CT-43 | 3-D surface | done (stream 3) | families/heatmap.ts (heatmap, contour, wireframe contour) |
| CT-44 | Wireframe 3-D surface | done (stream 3) | families/heatmap.ts (heatmap, contour, wireframe contour) |
| CT-45 | Contour (top view of surface, filled bands) | done (stream 3) | families/heatmap.ts (heatmap, contour, wireframe contour) |
| CT-46 | Wireframe contour | done (stream 3) | families/heatmap.ts (heatmap, contour, wireframe contour) |
| CT-47 | Stock – High-Low-Close | done (stream 3) | families/stock.ts |
| CT-48 | Stock – Open-High-Low-Close | done (stream 3) | families/stock.ts |
| CT-49 | Stock – Volume-High-Low-Close | done (stream 3) | families/stock.ts |
| CT-50 | Stock – Volume-Open-High-Low-Close | done (stream 3) | families/stock.ts |
| CT-51 | Histogram | done (stream 3) | families/distribution.ts |
| CT-52 | Pareto | done (stream 3) | families/distribution.ts |
| CT-53 | Box & whisker | done (stream 3) | families/distribution.ts |
| CT-54 | Waterfall | done (stream 3) | families/waterfall-funnel.ts |
| CT-55 | Funnel | done (stream 3) | families/waterfall-funnel.ts |
| CT-56 | Treemap | done (stream 3) | families/hierarchy.ts |
| CT-57 | Sunburst | done (stream 3) | families/hierarchy.ts |
| CT-58 | Combo – clustered column + line | done (stream 2) | column/bar/line/area/scatter plugins |
| CT-59 | Combo – clustered column + line on secondary axis | done (stream 2) | column/bar/line/area/scatter plugins |
| CT-60 | Combo – stacked area + clustered column | done (stream 2) | column/bar/line/area/scatter plugins |
| CT-61 | Combo – custom combination (any type per series, any series on secondary) | done (stream 2) | column/bar/line/area/scatter plugins |
| CT-62 | Filled map | out of scope | no geography in the data (SPEC §7.2) |
| CT-63 | 3D Maps / Power Map | out of scope | no geography in the data (SPEC §7.2) |

### CO – Type-specific options

| Id | Item | Status | Where / note |
|---|---|---|---|
| CO-01 | column/bar (all 2-D): Series overlap | done (stream 2) | column, line plugins |
| CO-02 | column/bar, histogram, Pareto, box, waterfall, funnel, up/down bars: Gap width | done (stream 2) | column, line plugins |
| CO-03 | column/bar/line/pie/area/scatter single series: Vary colours by point | done (stream 2) | column, line plugins |
| CO-04 | column/bar: Invert if negative (fill) | done (stream 3) | options.bar.invertIfNegative / invertColor |
| CO-05 | all series (2-D Cartesian): Plot series on Primary / Secondary axis | done (stream 2) | column, line plugins |
| CO-06 | column/bar with picture fill: Stretch / Stack / Stack and scale with N units/picture | done (stream H2) | `{ type: 'picture', mode: stretch/stack/stackScale/tile, unitsPerPicture }`, stacked from the bar base (scene/fills.ts); image read and downscaled in the browser (≤ 256 KB) and kept in the tab only, never in saved charts or links (A-142, A-150) |
| CO-07 | depth style (3-D): Gap depth | done (stream 2) | column, line plugins |
| CO-08 | depth style (3-D): Chart depth | done (stream 2) | column, line plugins |
| CO-09 | depth style: 3-D rotation X / Y / perspective, right-angle axes, depth/height % of base… | done (stream G) | `options.threeD` on the true 3-D types: X/Y rotation, perspective (field of view), right-angle axes, depth % and height % of base (autoscale when unset), gap depth/width; inspector section "3-D format / 3-D rotation". The oblique depth style of `column` (options.bar.depth) is unchanged |
| CO-10 | line: Smoothed line | done (stream 2) | column, line plugins |
| CO-11 | line/scatter/radar: Marker: Automatic / None / Built-in (type, size 2–72) / picture | done (stream 2) | column, line plugins |
| CO-12 | line: Drop lines, high-low lines, up/down bars | done (stream 2) | column, line plugins |
| CO-20 | pie, doughnut: Angle of first slice | done (stream 3) | options.pie.*, series.points[].explosion |
| CO-21 | pie, doughnut: Point/series explosion | done (stream 3) | options.pie.*, series.points[].explosion |
| CO-22 | doughnut: Doughnut hole size | done (stream 3) | options.pie.*, series.points[].explosion |
| CO-23 | pie: Plot series on secondary axis | done (stream H2) | first secondary-axis series = second pie on top; `options.pie.secondarySize` (default 60 %), `secondaryExplosion`, per-point explosion (A-146) |
| CO-30 | pie-of-pie / bar-of-pie: Split series by: Position | done (stream 3) | pieOfPie / barOfPie |
| CO-31 | ": Split series by: Value | done (stream 3) | pieOfPie / barOfPie |
| CO-32 | ": Split series by: Percentage value | done (stream 3) | pieOfPie / barOfPie |
| CO-33 | ": Split series by: Custom | done (stream 3) | pieOfPie / barOfPie |
| CO-34 | ": Gap width (between plots) | done (stream 3) | pieOfPie / barOfPie |
| CO-35 | ": Size of second plot | done (stream 3) | pieOfPie / barOfPie |
| CO-36 | ": Series lines (connectors) | done (stream 3) | pieOfPie / barOfPie |
| CO-37 | pie-of-pie / bar-of-pie: "Other" slice label text | done (stream 3) | pieOfPie / barOfPie |
| CO-40 | histogram, Pareto: Bins: By Category | done (stream 3) | histogram / pareto prepare hooks |
| CO-41 | histogram, Pareto: Bins: Automatic | done (stream 3) | histogram / pareto prepare hooks |
| CO-42 | histogram, Pareto: Bin width | done (stream 3) | histogram / pareto prepare hooks |
| CO-43 | histogram, Pareto: Number of bins | done (stream 3) | histogram / pareto prepare hooks |
| CO-44 | histogram, Pareto: Overflow bin (> x) | done (stream 3) | histogram / pareto prepare hooks |
| CO-45 | histogram, Pareto: Underflow bin (≤ x) | done (stream 3) | histogram / pareto prepare hooks |
| CO-46 | histogram: Bin label format "[a, b]" first, "(a, b]" rest | done (stream 3) | histogram / pareto prepare hooks |
| CO-47 | histogram, Pareto: Gap width | done (stream 3) | histogram / pareto prepare hooks |
| CO-48 | Pareto: Cumulative % line format, secondary axis 0–100 % | done (stream 3) | histogram / pareto prepare hooks |
| CO-50 | box & whisker: Show inner points | done (stream 3) | boxWhisker |
| CO-51 | box & whisker: Show outlier points | done (stream 3) | boxWhisker |
| CO-52 | box & whisker: Show mean markers | done (stream 3) | boxWhisker |
| CO-53 | box & whisker: Show mean line | done (stream 3) | boxWhisker |
| CO-54 | box & whisker: Quartile calculation: Inclusive median / Exclusive median | done (stream 3) | boxWhisker |
| CO-55 | box & whisker: Gap width / overlap (multi-series) | done (stream 3) | boxWhisker |
| CO-56 | box & whisker: Whisker, box, median line formatting | done (stream 3) | boxWhisker |
| CO-60 | surface / contour (heatmap): Band colours by value-axis major unit; per-band format (le… | done (stream 3) | heatmap colorScale "bands" |
| CO-61 | stock: Up/down bars gap width | done (stream 3) | options.stock |
| CO-62 | stock: Up bar fill / down bar fill | done (stream 3) | options.stock |
| CO-70 | waterfall: Set as total (per point) | done (stream 3) | waterfall |
| CO-71 | waterfall: Show connector lines | done (stream 3) | waterfall |
| CO-72 | waterfall: Gap width | done (stream 3) | waterfall |
| CO-73 | waterfall: Increase / Decrease / Total formats via legend entries | done (stream 3) | waterfall |
| CO-80 | funnel: Gap width | done (stream 3) | funnel |
| CO-90 | treemap: Label option: None / Overlapping / Banner | done (stream 3) | treemap / sunburst |
| CO-91 | treemap, sunburst: Vary colours by parent (colour by top-level branch) | done (stream 3) | treemap / sunburst |
| CO-92 | sunburst: (no layout options in Excel; labels and formatting only) | done (stream 3) | treemap / sunburst |
| CO-93 | treemap, sunburst, box, histogram, Pareto, waterfall, funnel: Excel 2016 "chartEx" type… | done (stream 3) | restrictions lifted (BX-90) |

### EL – Chart elements

| Id | Item | Status | Where / note |
|---|---|---|---|
| EL-01 | Chart title on/off | done (stream 2) | compiler, features/ |
| EL-02 | Chart title position | done (stream 2) | compiler, features/ |
| EL-03 | Title text: static, from cell/field (`="=Sheet!A1"` link), rich text runs | done (leftovers H1) | tokens `{measure}`, `{dataset}`, `{team}`, `{hull}`, `{weekRange}`, `{dataDate}`, `{filter:<field>}` in chart/subtitle/axis titles resolved at render time (`text/tokens.ts`, app values from the dataset and filters, A-130); rich-text runs with their own font/colour/decorations (`TitleSpec.runs`, `richBlock`); `text-styles.test.ts` › "title tokens", "rich text runs" |
| EL-04 | Axis titles: primary horizontal, primary vertical, secondary horizontal, secondary vert… | done (stream 2) | compiler, features/ |
| EL-05 | Title/axis title format: fill, border, effects, text options, size & position (manual l… | done (leftovers H1) | fill, border, effects (title-box.ts); text options and font effects; manual size & position (`TitleSpec.layout`, fractions of the chart; manual position leaves the flow and the plot reflows; fixed box wraps and aligns vertically) for chart, subtitle and axis titles; inspector "Size and position" and Explore drag/resize handles (A-131); `text-styles.test.ts` › "manual layout" |
| EL-10 | Legend on/off | done (stream 2) | compiler, features/ |
| EL-11 | Position: Top, Bottom, Left, Right, Top Right; manual x,y,w,h | done (stream 2) | compiler, features/ |
| EL-12 | "Show the legend without overlapping the chart" (overlay off/on) | done (stream 2) | compiler, features/ |
| EL-13 | Delete individual legend entry (series still plotted) | done (stream 2) | compiler, features/ |
| EL-14 | Per-entry text formatting | done (leftovers H1) | `legend.entryStyles[key]` (font incl. effects, text options) per entry; legend label click opens "Legend entry"; `text-styles.test.ts` › "legend entries", `inspector text.test.tsx` › "legend entries" |
| EL-15 | Order: follows series plot order; vertical legend of stacked column/bar/area lists in r… | done (stream 2) | compiler, features/ |
| EL-16 | Legend key mirrors series format (fill/line/marker); trendline and band entries appear | done (stream 2) | compiler, features/ |
| EL-17 | Legend entries for waterfall (Increase/Decrease/Total), surface bands, histogram none | done (stream 3) | waterfall Increase/Decrease/Total, heatmap/contour band and ramp legends |
| EL-20 | all axis: Axis on/off (primary H, primary V, secondary H, secondary V, depth) | done (stream 2) | compiler, features/ |
| EL-21 | category axis: Axis type: Automatic / Text axis / Date axis | done (stream 2) | compiler, features/ |
| EL-22 | category axis: Vertical axis crosses: Automatically / At category number n / At maximum… | done (final stream) | `crossesAt` on a category axis = category number or `max` (`axis-scale.ts`, `compile.ts`); `excel-parity.test.ts` |
| EL-23 | category axis: Axis position: On tick marks / Between tick marks | done (stream 2) | compiler, features/ |
| EL-24 | category axis: Categories in reverse order | done (stream 2) | compiler, features/ |
| EL-25 | category axis: Interval between tick marks | done (final stream) | `tickMarkInterval` (ticks and gridlines every n categories); `excel-parity.test.ts` |
| EL-26 | category axis: Interval between labels: Automatic / Specify interval unit n | done (stream 2) | compiler, features/ |
| EL-27 | category axis: Distance from axis (label offset) | done (stream 2) | compiler, features/ |
| EL-28 | category axis: Multi-level category labels | done (stream 3) | encodings.xGroup → grouped label row with dividers |
| EL-29 | date axis: Bounds min/max (dates), Major/Minor units with unit Days/Months/Years | done (stream 2) | compiler, features/ |
| EL-30 | date axis: Base unit: Days / Months / Years | done (stream 2) | compiler, features/ |
| EL-31 | value axis: Bounds Minimum / Maximum: Auto / fixed | done (stream 2) | compiler, features/ |
| EL-32 | value axis: Units Major / Minor | done (stream 2) | compiler, features/ |
| EL-33 | value axis: Horizontal axis crosses: Automatic / Axis value / Maximum axis value | done (stream 2) | compiler, features/ |
| EL-34 | value axis: Display units: None, Hundreds, Thousands, 10000, 100000, Millions, 10000000… | done (stream 2) | compiler, features/ |
| EL-35 | value axis: Show display units label on chart | done (stream 2) | compiler, features/ |
| EL-36 | value axis: Logarithmic scale, Base | done (stream 2) | compiler, features/ |
| EL-37 | value axis: Values in reverse order | done (stream 2) | compiler, features/ |
| EL-38 | all axis: Tick marks Major type / Minor type: None, Inside, Outside, Cross | done (stream 2) | compiler, features/ |
| EL-39 | all axis: Labels: Label position: Next to Axis / High / Low / None | done (final stream) | next to axis (follows a moved axis line), high, low, none; `excel-parity.test.ts` |
| EL-40 | all axis: Number: format code, category, **Linked to source** | done (leftovers H1) | `numberFormatLinked`: the axis uses the format hint of its field (x field / first measure on the value axis); unlinking writes that code as the axis format (inspector `sourceFormats`); the app sends unit formats as hints for linked charts (A-137); `text-styles.test.ts` › "linked to source", `text.test.tsx` › "linked to source" |
| EL-41 | secondary axis: Secondary horizontal axis (top) and secondary vertical axis (right) | done (stream 2) | compiler, features/ |
| EL-42 | all axis: Alignment: vertical alignment, text direction (Horizontal / Rotate all text 9… | done (stream 2) | compiler, features/ |
| EL-43 | all axis: Axis line format (FO line), fill/effects of label box | done (stream 2) | compiler, features/ |
| EL-44 | depth (series) axis (3-D only) axis: Series in reverse order, interval | done (stream G) | depth-axis labels on `column3d`/`bar3d`/`line3d`/`area3d`; `options.threeD.reverseSeries` (interval: every series is labelled) |
| EL-50 | Primary major horizontal | done (stream 2) | compiler, features/ |
| EL-51 | Primary major vertical | done (stream 2) | compiler, features/ |
| EL-52 | Primary minor horizontal / vertical | done (stream 2) | compiler, features/ |
| EL-53 | Secondary axis gridlines (major/minor, both) | done (stream 2) | compiler, features/ |
| EL-54 | Gridline line format (colour, width, dash, etc.) | done (stream 2) | compiler, features/ |
| EL-55 | Radar: polygonal value gridlines and spokes | done (stream 3) | radar gridlines (polygon/circle) and spokes |
| EL-60 | Content: Value | done (stream 2) | compiler, features/ |
| EL-61 | Content: Series Name | done (stream 2) | compiler, features/ |
| EL-62 | Content: Category Name | done (stream 2) | compiler, features/ |
| EL-63 | Content: X Value / Y Value (scatter, bubble) | done (stream 2) | compiler, features/ |
| EL-64 | Content: Percentage (pie, doughnut, pie-of-pie) | done (stream 2) | compiler, features/ |
| EL-65 | Content: Bubble Size | done (stream 2) | compiler, features/ |
| EL-66 | Content: Value From Cells (range) | done (stream 2) | compiler, features/ |
| EL-67 | Content: Legend key in label | done (leftovers H1) | `dataLabels.showLegendKey`: series swatch (square; short line for line/scatter/radar) before the text, turning with rotated labels (A-135); `text-styles.test.ts` › "draws the series legend key" |
| EL-68 | Show leader lines (all types since 2013) | done (stream 2) | compiler, features/ |
| EL-69 | Separator: `,` `;` `.` (New Line) (space) or custom text | done (stream 2) | compiler, features/ |
| EL-70 | Label position – clustered column/bar: Center, Inside End, Inside Base, Outside End | done (stream 2) | compiler, features/ |
| EL-71 | Label position – stacked column/bar: Center, Inside End, Inside Base | done (stream 2) | compiler, features/ |
| EL-72 | Label position – line/scatter/bubble/radar-with-markers: Center, Left, Right, Above, Below | done (stream 2) | compiler, features/ |
| EL-73 | Label position – pie: Center, Inside End, Outside End, Best Fit; Data Callout | done (stream 3) | pie best fit / outside with leader lines; ring labels; waterfall/funnel label positions |
| EL-74 | Label position – area, doughnut, radar, stacked line: fixed (no choice) | done (stream 3) | pie best fit / outside with leader lines; ring labels; waterfall/funnel label positions |
| EL-75 | Label position – waterfall/funnel/histogram: Inside End, Outside End, Center, Inside Ba… | done (stream 3) | pie best fit / outside with leader lines; ring labels; waterfall/funnel label positions |
| EL-76 | Number format (incl. linked to source) | done (stream 2) | compiler, features/ |
| EL-77 | Per-point label: delete, move (drag), edit text, format individually; "Reset label text" | done (stream 2) | compiler, features/ |
| EL-78 | Label shape (2013+, ~22 callout/rectangle shapes) and resize label box; "Clone current … | done (stream 3) | 7 shapes: rect, roundRect, ellipse, wedge rect/round/ellipse, line callout |
| EL-79 | Label text options (font, fill, border, effects, direction, angle, wrap, margins) | done (leftovers H1) | font, fill, border, padding; text options per label set: direction (90°/270°/stacked), custom angle, wrap (manual width or 20 % of the chart), internal margins, font effects, text fill/outline/effects (pie/doughnut labels: effects and rotation, no wrap); `text-styles.test.ts` › "rotates, stacks and wraps label text" |
| EL-80 | Up/down bars | done (stream 2) | compiler, features/ |
| EL-81 | High-low lines | done (stream 2) | compiler, features/ |
| EL-82 | Drop lines | done (stream 2) | compiler, features/ |
| EL-83 | Series lines | done (stream 2) | compiler, features/ |
| EL-84 | Trendline types: Linear, Exponential, Logarithmic, Polynomial (order 2–6), Power, Movin… | done (stream 2) | compiler, features/ |
| EL-85 | Trendline Forecast Forward / Backward (periods, in x units; category index for category… | done (stream 2) | compiler, features/ |
| EL-86 | Set Intercept = value | done (stream 2) | compiler, features/ |
| EL-87 | Display Equation on chart / Display R-squared value on chart | done (stream 2) | compiler, features/ |
| EL-88 | Error bars – type: Standard Error, Percentage (5 %), Standard Deviation (1), Fixed valu… | done (stream 2) | compiler, features/ |
| EL-89 | Error bars – Direction: Both / Minus / Plus; End style: No Cap / Cap | done (stream 2) | compiler, features/ |
| EL-90 | Hidden and empty cells: Show empty cells as **Gaps** / **Zero** / **Connect data points… | done (stream 2) | compiler, features/ |
| EL-91 | Show #N/A as an empty cell | done (stream 2) | compiler, features/ |
| EL-92 | Show data in hidden rows and columns | app stream | filtered rows are a query concern |
| EL-93 | Data table | done (stream 2) | compiler, features/ |
| EL-94 | Data table font / fill / border | done (stream 2) | compiler, features/ |
| EL-95 | Select Data: add / edit / remove series; series name (cell or text), values, category l… | done (stream 2) | compiler, features/ |
| EL-96 | Series order (move up/down) — sets plot & stack order | done (stream H2) | `spec.seriesOrder` sets plot, cluster, stack and default legend order, colours stay; inspector Move up / Move down (A-140) |
| EL-97 | Switch Row/Column | done (stream 2) | compiler, features/ |
| EL-98 | Chart filters (Values: tick series & categories; Names: series/category name source) | done (stream 2) | compiler, features/ |
| EL-99 | Change series chart type (per series) | done (stream 2) | compiler, features/ |
| EL-100 | Markers – built-in types: Square, Diamond, Triangle, X, Star (asterisk *), Short dash (… | done (stream 2) | compiler, features/ |
| EL-101 | Marker fill and border (FO fill / line) | done (stream 2) | compiler, features/ |
| EL-102 | Chart Styles gallery (≈ 14–16 per type) | done (final stream) | ten named styles for every type (`theme/chart-styles.ts`, `applyChartStyle`), inspector gallery for the whole chart |
| EL-103 | Change Colors: Colorful Palette 1–4, Monochromatic Palette 1–13 | done (final stream) | `colorful1–4`, `monochromatic1–13` from the Office accents, grouped in the palette picker |
| EL-104 | Quick Layout 1–11 (per type) | app stream | chart styles / quick layouts as presets; presetIndex is the starting point |
| EL-105 | Chart area: fill, border, **rounded corners**, effects, font for all text, size, alt text | done (stream 2) | compiler, features/ |
| EL-106 | Plot area: fill, border, effects, manual inner layout (x, y, w, h) | done (leftovers H1) | plot area fill/border; manual inner layout `style.plotAreaLayout` {x, y, w, h} (fractions of the chart area, axes drawn around it, lock aspect as an editing aid); inspector and Explore handles; `text-styles.test.ts` › "manual inner plot-area layout" |
| EL-107 | Walls / floor (3-D only) | done (stream G) | back and side walls and floor with value gridlines; `options.threeD.wallColor` / `floorColor` (default no fill, Excel 2013+) |
| EL-108 | Chart templates (`.crtx`): save chart type + formatting + element layout; apply via Cha… | app stream | templates and dashboard tiles |
| EL-109 | Copy chart → Paste Special → Formats (copy formatting between charts) | done (stream 3) | inspector copyStyle/pasteStyle |
| EL-110 | Move chart to own sheet / object; size & properties | app stream | templates and dashboard tiles |
| EL-111 | Alt text (title + description) | done (stream 3) | spec.accessibility + inspector "Accessibility" group |
| EL-112 | Reset to match style (clears manual formatting) | done (leftovers H1) | inspector "Reset to match style" clears an element's fills, lines, effects, fonts, text options, runs and manual layouts in one undoable step (`reset.ts`, A-138); `text.test.tsx` › "reset to match style" |

### FO – Format options

| Id | Item | Status | Where / note |
|---|---|---|---|
| FO-01 | No fill | done (stream 2) | scene/style.ts, renderers |
| FO-02 | Solid fill: colour (theme / standard / custom RGB/HSL / eyedropper), transparency 0–100 % | done (stream 2) | scene/style.ts, renderers |
| FO-03 | Gradient: preset gradients (Light/Medium/Dark variants per accent) | done (stream H2) | light, medium, dark, top/bottom spotlight, radial per accent (`presetGradient`); fills in editable stops (A-143) |
| FO-04 | Gradient type: Linear, Radial, Rectangular, Path | done (stream H2) (approximation) | rectangular (centre / corners) and path drawn as 24 colour bands in a per-mark pattern (A-143) |
| FO-05 | Gradient direction presets (8 linear, 5 radial/rect from corners/centre), angle 0–359.9° | done (stream 2) | scene/style.ts, renderers |
| FO-06 | Gradient stops (2–10): colour, position %, transparency %, brightness ±100 % | done (stream 2) | scene/style.ts, renderers |
| FO-07 | Rotate with shape | n/a | no rotated shapes / text boxes resize automatically |
| FO-08 | Picture or texture fill: from file/clipboard; 24 built-in textures; transparency; tile … | done (stream H2) | picture from a file (no clipboard paste): stretch / tile with offset, scale, alignment, mirror, transparency; 24 procedural textures (scene/textures.ts, A-141/142); pictures stay in the tab (A-150) |
| FO-09 | Pattern fill: foreground + background colour, patterns (UI 48; OOXML `prstPattern` 54):… | done (stream 3) | all 54 OOXML prstPattern tiles (8×8 bitmaps) + 7 simple patterns |
| FO-10 | Automatic (style/theme-driven) | done (stream 2) | scene/style.ts, renderers |
| FO-11 | Invert if negative (bars), vary colours by point | done (stream 3) | invert if negative, vary colours |
| FO-20 | No line / Solid / Gradient line / Automatic | done (stream 2) | scene/style.ts, renderers |
| FO-21 | Colour, transparency | done (stream 2) | scene/style.ts, renderers |
| FO-22 | Width | done (stream 2) | scene/style.ts, renderers |
| FO-23 | Compound type: Simple, Double, Thick-thin, Thin-thick, Triple | done (stream H2) | `stroke.compound` on series lines, borders and axis lines; expanded to parallel strokes (scene/finish.ts, A-145) |
| FO-24 | Dash type (UI 8): Solid, Round Dot, Square Dot, Dash, Dash Dot, Long Dash, Long Dash Do… | done (stream 2) | scene/style.ts, renderers |
| FO-25 | Cap type: Square, Round, Flat | done (stream 2) | scene/style.ts, renderers |
| FO-26 | Join type: Round, Bevel, Miter | done (stream 2) | scene/style.ts, renderers |
| FO-27 | Begin / End arrow type: None, Arrow, Open Arrow, Stealth Arrow, Diamond Arrow, Oval Arrow | done (stream 3) | arrow heads on series lines and reference lines (geometry/arrows.ts) |
| FO-28 | Begin / End arrow size: width S/M/L × length S/M/L (9) | done (stream 3) | arrow heads on series lines and reference lines (geometry/arrows.ts) |
| FO-29 | Smoothed line (series) | done (stream 2) | scene/style.ts, renderers |
| FO-30 | Rounded corners (chart area only) | done (stream 2) | scene/style.ts, renderers |
| FO-40 | Shadow presets – Outer (9 offsets: bottom-right, bottom, bottom-left, right, centre, le… | done (stream 2) | scene/style.ts, renderers |
| FO-41 | Shadow presets – Inner (9) | done (stream H2) | `shadow.type: 'inner'`, 9 presets (`SHADOW_PRESETS`); inset SVG filter / clipped Canvas shadow; omitted in PDF (A-144) |
| FO-42 | Shadow presets – Perspective (5: upper-left, upper-right, below, lower-left, lower-right) | done (stream H2) (approximation) | `shadow.type: 'perspective'` (scaleY, skewX): blurred silhouette behind the mark; sharp in PDF (A-144) |
| FO-43 | Shadow options: colour, transparency 0–100 %, size 1–200 %, blur 0–100 pt, angle 0–359.… | done (stream 2) | scene/style.ts, renderers |
| FO-44 | Glow: presets (accent colours × 5, 8, 11, 18 pt), colour, size 0–150 pt, transparency | done (stream 3) (approximation) | glow and soft edges as centred blurred shadow defs |
| FO-45 | Soft edges: presets 1, 2.5, 5, 10, 25, 50 pt; size 0–100 pt | done (stream 3) (approximation) | glow and soft edges as centred blurred shadow defs |
| FO-46 | 3-D Format: top/bottom bevel (Circle, Relaxed Inset, Cross, Cool Slant, Angle, Soft Rou… | out of scope (P2) | 3-D format/rotation, reflection |
| FO-47 | 3-D Rotation (chart area of 3-D charts) | out of scope (P2) | 3-D format/rotation, reflection |
| FO-48 | Reflection (text effects only): presets, transparency, size, distance, blur | out of scope (P2) | 3-D format/rotation, reflection |
| FO-60 | Font family (Latin + East Asian) | done (stream 2) | scene/style.ts, renderers |
| FO-61 | Size | done (stream 2) | scene/style.ts, renderers |
| FO-62 | Style: Regular, Italic, Bold, Bold Italic; weight | done (stream 2) | scene/style.ts, renderers |
| FO-63 | Underline style (none, single, words only, double, heavy, dotted, dotted heavy, dash, d… | done (leftovers H1) | all 17 Excel underline styles + colour as scene lines/paths (`text/styled.ts`); `text-styles.test.ts` › "draws every underline style" |
| FO-64 | Effects: Strikethrough, Double strikethrough, Superscript/Subscript (offset %), Small c… | done (leftovers H1) | strikethrough, double strikethrough, superscript/subscript (offset %, drawn at 2/3 size), small caps (0.8 size), all caps (A-133); `text-styles.test.ts` |
| FO-65 | Text fill (none/solid/gradient/picture/pattern) and text outline (line options) | done (leftovers H1) | text fill solid/gradient (patterns draw their foreground colour), text outline (`TextMark.stroke`); PDF draws gradient text in its first stop colour (A-136) |
| FO-66 | Text effects: shadow, reflection, glow, soft edges, 3-D format, 3-D rotation | partial | shadow, glow, soft edges (centred-shadow approximations) and reflection (mirrored, faded copy) on titles, labels, legend and axis text; 3-D format / 3-D rotation of text not done (A-136) |
| FO-67 | Character spacing: Normal / Expanded / Condensed by n pt; kerning for fonts ≥ n pt | done (leftovers H1) | character spacing expanded/condensed (`TextMark.letterSpacing`; Canvas falls back to per-character drawing, PDF to positioned tspans, PPTX `charSpacing`); kerning threshold stored but kerning stays off everywhere (A-134) |
| FO-68 | Text box vertical alignment: Top, Middle, Bottom, Top Centered, Middle Centered, Bottom… | done (leftovers H1) | top/middle/bottom and the centred variants inside manually sized title and data-label boxes |
| FO-69 | Text direction: Horizontal, Rotate all text 90°, Rotate all text 270°, Stacked | done (leftovers H1) | horizontal, rotate 90°, rotate 270°, stacked and custom angle for titles, axis titles and tick labels, data labels |
| FO-70 | Custom angle −90° … 90° | done (stream 2) | scene/style.ts, renderers |
| FO-71 | Autofit: Do not autofit / Resize shape to fit text | n/a | no rotated shapes / text boxes resize automatically |
| FO-72 | Internal margins left/right/top/bottom | done (stream 2) | scene/style.ts, renderers |
| FO-73 | Wrap text in shape | done (stream 2) | scene/style.ts, renderers |
| FO-74 | Horizontal alignment (paragraph): left, centre, right, justify | done (stream 2) | scene/style.ts, renderers |
| FO-75 | Size & position of element (manual x, y, w, h); lock aspect | done (leftovers H1) | manual x, y, w, h + lock aspect for titles, axis titles (position), legend, data labels (offset + size) and the plot area; numeric fields in the inspector, drag/resize/arrow-key handles in Explore (A-131, A-132) |

### AL – Algorithms

| Id | Item | Status | Where / note |
|---|---|---|---|
| AL-01 | Bar width & offset from gap/overlap | done (stream 2) | scales, regression, geometry |
| AL-10 | Smoothed line (Excel "Smoothed line") | done (stream 2) | scales, regression, geometry |
| AL-11 | Stepped line | done (stream 2) | scales, regression, geometry |
| AL-20 | Pie geometry | done (stream 3) | families/ (pure functions, unit-tested) |
| AL-21 | Pie-of-pie / bar-of-pie | done (stream 3) | families/ (pure functions, unit-tested) |
| AL-22 | Bubble size | done (stream 3) | families/ (pure functions, unit-tested) |
| AL-23 | Radar | done (stream 3) | families/ (pure functions, unit-tested) |
| AL-24 | Contour / isobands | done (stream 3) | families/ (pure functions, unit-tested) |
| AL-30 | Histogram bins | done (stream 3) | families/ (pure functions, unit-tested) |
| AL-31 | Pareto | done (stream 3) | families/ (pure functions, unit-tested) |
| AL-32 | Box plot quartiles | done (stream 3) | families/ (pure functions, unit-tested) |
| AL-33 | Whiskers & outliers | done (stream 3) | families/ (pure functions, unit-tested) |
| AL-34 | Waterfall | done (stream 3) | families/ (pure functions, unit-tested) |
| AL-35 | Treemap | done (stream 3) | families/ (pure functions, unit-tested) |
| AL-36 | Sunburst | done (stream 3) | families/ (pure functions, unit-tested) |
| AL-40 | Value-axis auto scale (Excel-like) | done (stream 2) | scales, regression, geometry |
| AL-41 | 100 % stacked | done (stream 2) | scales, regression, geometry |
| AL-50 | Number format engine | done (final stream) | fractions (`# ?/?`, fixed denominators), text sections (`@`), `[>=n]` conditions added; `excel-parity.test.ts` |
| AL-60 | Linear trend | done (stream 2) | scales, regression, geometry |
| AL-61 | Exponential | done (stream 2) | scales, regression, geometry |
| AL-62 | Logarithmic | done (stream 2) | scales, regression, geometry |
| AL-63 | Power | done (stream 2) | scales, regression, geometry |
| AL-64 | Polynomial order k (2–6) | done (stream 2) | scales, regression, geometry |
| AL-65 | Moving average period p | done (stream 2) | scales, regression, geometry |
| AL-66 | Equation label | done (stream 2) | scales, regression, geometry |
| AL-70 | Error bar amounts | done (stream 2) | scales, regression, geometry |
| AL-80 | Shaded-gap band | done (stream 2) | scales, regression, geometry |
| AL-90 | Control-chart σ | done (stream 3) | families/ (pure functions, unit-tested) |
| AL-91 | Rule sets | done (stream 3) | families/ (pure functions, unit-tested) |
| AL-95 | LTTB | done (stream 2) | scales, regression, geometry |

### BX – Beyond Excel

| Id | Item | Status | Where / note |
|---|---|---|---|
| BX-01 | Band between series A and B filled colour `pos` where A > B and colour `neg` where B > A | done (stream 2) | shaded gap, features/ |
| BX-02 | Exact crossover by linear interpolation | done (stream 2) | shaded gap, features/ |
| BX-03 | Touching without crossing (d = 0 at a point) and coincident runs | done (stream 2) | shaded gap, features/ |
| BX-04 | Stepped lines (step-after, step-before, step-mid) | done (stream 2) | shaded gap, features/ |
| BX-05 | Mixed: one stepped, one straight | done (stream 2) | shaded gap, features/ |
| BX-06 | Missing values break the band (gap) and are not interpolated across | done (stream 2) | shaded gap, features/ |
| BX-07 | Negative values and axis crossing | done (stream 2) | shaded gap, features/ |
| BX-08 | Non-uniform / date x and unsorted input | done (stream 2) | shaded gap, features/ |
| BX-09 | Legend entries for both band colours (e.g. "Ahead", "Behind"), editable labels | done (stream 2) | shaded gap, features/ |
| BX-10 | Optional end-label at last common point: gap value and % (gap / B) | done (stream 2) | shaded gap, features/ |
| BX-11 | Optional gap (A − B) as columns on secondary axis | done (stream 2) | shaded gap, features/ |
| BX-12 | Gallery preset "Planned vs Actual (shaded gap)" (cumulative or weekly toggle) | done (stream 2) | shaded gap, features/ |
| BX-13 | Works in SVG and Canvas, exports identically (PDF/PPTX as filled polygons) | done (stream 2) | shaded gap, features/ |
| BX-20 | S-curve: cumulative series from weekly values | done (stream 3) | families/ planning, heatmap, facet, gantt, sankey, marimekko, control, compact, presets |
| BX-21 | S-curve forecast to completion – straight line from recent rate (mean of last k periods… | done (stream 3) | families/ planning, heatmap, facet, gantt, sankey, marimekko, control, compact, presets |
| BX-22 | S-curve forecast from a user-chosen rate | done (stream 3) | families/ planning, heatmap, facet, gantt, sankey, marimekko, control, compact, presets |
| BX-23 | Forecast cone: shaded between optimistic and pessimistic rates (e.g. min/max of rolling… | done (stream 3) | families/ planning, heatmap, facet, gantt, sankey, marimekko, control, compact, presets |
| BX-24 | Variance chart: actual vs plan bars + difference bars (colour by sign) or arrows | done (stream 3) | families/ planning, heatmap, facet, gantt, sankey, marimekko, control, compact, presets |
| BX-25 | Dumbbell: two dots per category joined by a line, coloured by direction | done (stream 3) | families/ planning, heatmap, facet, gantt, sankey, marimekko, control, compact, presets |
| BX-26 | Lollipop: stem from baseline + dot | done (stream 3) | families/ planning, heatmap, facet, gantt, sankey, marimekko, control, compact, presets |
| BX-27 | Bullet chart: qualitative bands (3–5), featured measure bar, comparative target tick; h… | done (stream 3) | families/ planning, heatmap, facet, gantt, sankey, marimekko, control, compact, presets |
| BX-28 | Capacity vs demand: demand columns (planned, rebalanced), capacity line, backlog line o… | done (stream 3) | families/ planning, heatmap, facet, gantt, sankey, marimekko, control, compact, presets |
| BX-29 | Over-capacity highlight: red fill for the part of demand above capacity (per column spl… | done (stream 3) | families/ planning, heatmap, facet, gantt, sankey, marimekko, control, compact, presets |
| BX-30 | Slope chart: two (or n) x positions, one line per entity, labels left/right with collis… | done (stream 3) | families/ planning, heatmap, facet, gantt, sankey, marimekko, control, compact, presets |
| BX-31 | Marimekko: column width ∝ category total, segment height ∝ share; x and y both 0–100 % | done (stream 3) | families/ planning, heatmap, facet, gantt, sankey, marimekko, control, compact, presets |
| BX-32 | Gantt: bars from start to finish per activity; planned vs remaining bars; data-date ver… | done (QA stream F) | bars, remaining, float, milestones, WBS summary rows, data date; summary rows collapse by click / Enter with a “+n” count, kept per chart (`options.gantt.collapsedGroups`), Collapse all / Expand all; > 150 activities virtualised on screen (`cullScene`, 20 px rows in a scrolling frame), exports and print keep every row (A-118). Tests: `chart-engine/test/gantt.test.ts`, `apps/web/src/components/gantt.test.tsx`; default rendering unchanged (family snapshots) |
| BX-33 | Sankey: hull → family → team (n levels), node height ∝ throughput, link width ∝ value | done (stream 3) | families/ planning, heatmap, facet, gantt, sankey, marimekko, control, compact, presets |
| BX-34 | Heatmap: team × week cell grid (ratio, gap or hours), sequential or diverging colour sc… | done (stream 3) | families/ planning, heatmap, facet, gantt, sankey, marimekko, control, compact, presets |
| BX-35 | Calendar heatmap: ISO weeks as columns, Mon–Sun rows, month separators, W53 handled | done (stream 3) | families/ planning, heatmap, facet, gantt, sankey, marimekko, control, compact, presets |
| BX-36 | Check-severity heatmap (check × entity, ordinal colours) | done (stream 3) | families/ planning, heatmap, facet, gantt, sankey, marimekko, control, compact, presets |
| BX-37 | Small multiples / trellis by any field: grid wrap / rows × cols; shared or independent … | done (stream 3) | families/ planning, heatmap, facet, gantt, sankey, marimekko, control, compact, presets |
| BX-38 | Control chart: centre line (mean), ±1σ/±2σ/±3σ bands (k editable), σ estimate = MR̄/1.1… | done (stream 3) | families/ planning, heatmap, facet, gantt, sankey, marimekko, control, compact, presets |
| BX-39 | Control-chart rule sets: Western Electric 1–4 and Nelson 1–8 (AL-91), selectable per chart | done (stream 3) | families/ planning, heatmap, facet, gantt, sankey, marimekko, control, compact, presets |
| BX-40 | Sparklines in table cells: line, column, win/loss; high/low/first/last/negative markers… | done (stream 3) | families/ planning, heatmap, facet, gantt, sankey, marimekko, control, compact, presets |
| BX-41 | KPI tiles: value, absolute & % delta vs comparison, direction arrow with polarity (high… | done (stream 3) | families/ planning, heatmap, facet, gantt, sankey, marimekko, control, compact, presets |
| BX-42 | Scenario overlay: two rebalancing scenarios on one chart (e.g. base vs 110 %) with dist… | done (stream 3) | families/ planning, heatmap, facet, gantt, sankey, marimekko, control, compact, presets |
| BX-50 | Reference line on any axis (x or y, primary/secondary): constant, from field/aggregate … | done (stream 2) | shaded gap, features/ |
| BX-51 | Reference band (from–to) on any axis, fill + label | done (stream 2) | shaded gap, features/ |
| BX-52 | Data-date line preset; milestone markers on date axis | done (stream 2) | shaded gap, features/ |
| BX-53 | Annotations: text, arrow, callout, rectangle/ellipse highlight | done (stream 2) | shaded gap, features/ |
| BX-54 | Annotation anchoring: to data point (by semantic key: series + category values, not ind… | done (stream 2) | shaded gap, features/ |
| BX-55 | Tables as visuals: sort, totals and subtotals, frozen headers, column formats, export | done (stream E, 2026-12-02) | table visual with formats, totals, subtotals, frozen header, scrollRow; in-visual sort (`options.table.sort`: header click asc → desc → none, ▲/▼ and aria-sort, numeric-aware text, blanks last; kept in Explore charts, per view on tiles and template tables); Export table to CSV and Excel from the tile / chart menu (rows as shown, in the sort) – A-105 |
| BX-56 | Pivot tables as visuals: rows/cols/values, aggregations (sum, mean, count, min, max, di… | done (stream 3) | table.ts (pivot, conditional formats); BX-90 combos/axes for new types; BX-96 jitter, min–max whiskers |
| BX-57 | Conditional formatting – colour scales: 2- and 3-colour, min/mid/max by number, percent… | done (stream 3) | table.ts (pivot, conditional formats); BX-90 combos/axes for new types; BX-96 jitter, min–max whiskers |
| BX-58 | Conditional formatting – data bars: solid/gradient, negative bar colour & axis (auto/mi… | done (stream 3) | table.ts (pivot, conditional formats); BX-90 combos/axes for new types; BX-96 jitter, min–max whiskers |
| BX-59 | Conditional formatting – icon sets (3/4/5 arrows, traffic lights, flags, symbols, ratin… | done (stream 3) | table.ts (pivot, conditional formats); BX-90 combos/axes for new types; BX-96 jitter, min–max whiskers |
| BX-90 | New-style types (histogram, Pareto, box, waterfall, funnel, treemap, sunburst) usable w… | done (stream 3) | table.ts (pivot, conditional formats); BX-90 combos/axes for new types; BX-96 jitter, min–max whiskers |
| BX-91 | Date axis base unit **ISO week** and **quarter** (Excel only day/month/year); W53-aware… | done (stream 2) | shaded gap, features/ |
| BX-92 | Secondary **X** axis usable on all Cartesian types (spec §7.2) | done (stream 2) | shaded gap, features/ |
| BX-93 | Stepped lines (CT-21) and step area | done (stream 2) | shaded gap, features/ |
| BX-94 | Sort categories by value/label/field, asc/desc, "others" grouping (top N) | met (QA 2026-12-02) | sort in the engine; Top-N + "Other" in the query layer, Explore "Top N + Other" control (automatic Top 15 + Other above 20 slices on part-of-whole charts) |
| BX-95 | Custom display units with custom label (e.g. "k hrs") | done (stream 2) | shaded gap, features/ |
| BX-96 | Box plot: jittered inner points, notch, whisker rule choice (1.5 IQR / min–max / percen… | done (stream 3) | table.ts (pivot, conditional formats); BX-90 combos/axes for new types; BX-96 jitter, min–max whiskers |
| BX-97 | Bound to semantic fields; re-bind & remap dialog (spec §7.1) | done (stream 2) | shaded gap, features/ |
| BX-98 | LTTB downsampling for > N points per series (Canvas, 50k pts) | done (stream 2) | shaded gap, features/ |
| BX-99 | Label collision avoidance: nudge, stagger, hide-lowest-priority, leader lines (Excel do… | done (stream 2) | shaded gap, features/ |
| BX-100 | Monotone smoothing option (no overshoot) | done (stream 2) | shaded gap, features/ |

### CU – Customization

| Id | Item | Status | Where / note |
|---|---|---|---|
| CU-01 | Inspector panel for **every** element (chart area, plot area, titles, each axis, gridli… | done (stream 3) | packages/inspector (every element type has a schema; tested) |
| CU-02 | Fill: solid, linear gradient, radial gradient, pattern (FO-01..10) | done (stream 2) – engine side | ElementStyle, themes |
| CU-03 | Stroke: colour, width, dash (presets + custom), cap, join (FO-20..28) | done (stream 2) – engine side | ElementStyle, themes |
| CU-04 | Markers: shape (EL-100), size 2–72, fill, stroke | done (stream 2) – engine side | ElementStyle, themes |
| CU-05 | Fonts: family from bundled set, size, weight, colour, style (FO-60..67) | done (stream 2) – engine side | ElementStyle, themes |
| CU-06 | Opacity per element and per fill/stroke | done (stream 2) – engine side | ElementStyle, themes |
| CU-07 | Corner radius (bars, chart area, plot area, labels, tiles) | done (stream 2) – engine side | ElementStyle, themes |
| CU-08 | Shadows (FO-40..43) | done (stream 2) – engine side | ElementStyle, themes |
| CU-09 | Padding and margins (chart area, plot area, legend, titles, labels) | done (stream 2) – engine side | ElementStyle, themes |
| CU-10 | Per-series overrides | done (stream 2) – engine side | ElementStyle, themes |
| CU-11 | **Per-point** overrides (fill, stroke, marker, label, explosion), keyed by semantic key… | done (stream 2) – engine side | ElementStyle, themes |
| CU-20 | Theme system with design tokens (colours, fonts, sizes, spacing, stroke widths) | done (stream 2) – engine side | ElementStyle, themes |
| CU-21 | Light and dark variants generated together from one theme | done (stream 2) – engine side | ElementStyle, themes |
| CU-22 | Colour-blind-safe default categorical palettes (check with deuteranopia/protanopia/trit… | done (stream 2) – engine side | ElementStyle, themes |
| CU-23 | Palette editor (add/remove/reorder colours, import hex list, preview CVD simulation) | done (stream 3) | PaletteEditor with CVD preview and warnings |
| CU-24 | Excel parity palettes available by name (Office 2013–2022, Office 2023+, Colorful 1–4, … | done (final stream) | Office 2013–2022 and 2023+, Colorful 1–4 and Monochromatic 1–13 by name |
| CU-30 | Undo/redo for every change (command stack, coalesced drags) | app stream | inspector emits (nextSpec, description) for undo/redo; live preview and shortcuts in the app |
| CU-31 | Copy/paste style between charts (format only, not data) | done (stream 3) | copyStyle / pasteStyle |
| CU-32 | Format painter (pick element style → apply to another element) | done (stream 3) | copyStyle / pasteStyle |
| CU-33 | Keyboard shortcuts (undo, redo, copy/paste style, delete element, nudge, cycle selectio… | app stream | inspector emits (nextSpec, description) for undo/redo; live preview and shortcuts in the app |
| CU-34 | Live preview while editing (≤ 16 ms per frame for style changes, no re-aggregation) | app stream | inspector emits (nextSpec, description) for undo/redo; live preview and shortcuts in the app |
| CU-35 | Save style as named chart style; save chart as template (EL-108); reset element to theme | done (stream E, 2026-12-02) | reset per property; save chart as template (Explore); named chart styles: Explore → Chart style → Save as chart style / Apply, stored as `style` definitions holding the formatting without data bindings (A-106) |
| CU-36 | Depth style toggle (off by default) | done (stream 2) – engine side | ElementStyle, themes |

### IA – Interaction and accessibility

| Id | Item | Status | Where / note |
|---|---|---|---|
| IA-01 | Hover tooltips with configurable fields and formats | done (stream 2) | interaction/, a11y/ |
| IA-02 | Tooltip "Show source" link → source file, sheet, cell range of the underlying rows | done (stream 2) | interaction/, a11y/ |
| IA-03 | Crosshair (x, y or both) with axis value readouts; snaps to nearest point/category | done (stream 2) | interaction/, a11y/ |
| IA-04 | Zoom and pan: mouse wheel, drag, toolbar buttons (+, −, reset); x-only / y-only / both | done (stream 2) | interaction/, a11y/ |
| IA-05 | Reset zoom | done (stream 2) | interaction/, a11y/ |
| IA-06 | Brush to select a week range (x brush) → emits range filter | done (stream 2) | interaction/, a11y/ |
| IA-07 | Click a mark to **cross-filter** the dashboard (toggle, multi-select with Ctrl/Cmd, clear) | done (stream 2) | interaction/, a11y/ |
| IA-08 | Legend click toggles series visibility; legend keyboard operable | done (stream 2) | interaction/, a11y/ |
| IA-09 | Keyboard navigation of marks (arrow keys across points/series, Home/End, Enter = select… | done (stream 2) | interaction/, a11y/ |
| IA-10 | Each mark has an accessible name ("Planned, Week 12 2027: 1,234 h") via ARIA on SVG / s… | done (stream 3) (Canvas) | Canvas: hidden accessible mark list + aria-activedescendant (a11y/mark-list.ts); SVG: aria on marks |
| IA-11 | Auto-generated text summary (chart type, series, ranges, extremes, trend, crossovers) | done (stream 2) | interaction/, a11y/ |
| IA-12 | Data-table view of the chart for screen readers (toggleable, also visible to sighted us… | done (stream 2) | interaction/, a11y/ |
| IA-13 | Respect `prefers-reduced-motion`: no animated transitions | done (stream 2) | interaction/, a11y/ |
| IA-14 | Smooth transitions otherwise (enter/update/exit, ≤ 300 ms, interpolated with d3-interpo… | done (stream 2) | interaction/, a11y/ |
| IA-15 | Colour is never the only channel (dash/marker/pattern options; shaded-gap legend labels) | done (stream H2) | "Don't rely on colour alone": chart option `accessibility.distinctPatterns` and app setting assign patterns / dashes / marker shapes per series (off by default, A-147) |
| IA-16 | Contrast: text ≥ 4.5:1, marks vs background ≥ 3:1 in both themes | done (stream H2) | `accessibleContrast` palette ≥ 4.5:1 in both themes (tested); the < 3:1 warnings in the palette editor and Settings offer it; default palette unchanged (A-148) |
| IA-17 | Pan/zoom smooth with 50k points (Canvas + LTTB) | done (stream 2) | interaction/, a11y/ |
| IA-18 | Selection handles for direct manipulation in edit mode (move legend/title/labels, resiz… | app stream | direct manipulation and toolbar focus order |
| IA-19 | Focus order: chart → legend → marks → toolbar; all toolbar buttons labelled | app stream | direct manipulation and toolbar focus order |

### Totals

| Status | Ids |
|---|---|
| done | 371 |
| not | 0 |
| partial | 1 |
| app | 9 |
| out | 5 |
| n/a | 2 |
| **all** | **388** |

Recounted after the leftovers round of 2026-12-02 (streams E, F, G, H1, H2). The one partial id is FO-66 (3-D format and
3-D rotation of text); the five out-of-scope ids are the two map types and the 3-D format bevels / materials / lighting
of FO-46…FO-48.

## 4. Out of scope

* Map charts (CT-62 filled map, CT-63 3D Maps): the data has no geography (SPEC §7.2).
* 3-D format bevels, materials and lighting presets (FO-46) and 3-D text effects (FO-48, FO-66): not rendered. True 3-D
  chart types (CT-07/08/19/25/27, CO-09, EL-44/107) are done as `column3d`, `bar3d`, `line3d`, `area3d`, `pie3d` and
  `doughnut3d` (stream G, ADR-0006); the oblique depth style of `column` stays as an option.

## 5. Inspector coverage

`packages/inspector` exposes a property schema for every element type: chart (type, variant, empty cells, switch
row/column, sort, renderer, family options), chart area, plot area, title, subtitle, axis titles, axes (all SPEC §7.3
options), gridlines, legend, series, points, data labels (chart / series / point), data table, trendlines, error bars,
up/down bars, high-low / drop / series lines, reference lines and bands, annotations and theme. Family options are
derived from the JSON Schema of `options.<family>` filtered by the plugin's `supportedOptions`, so all 40 chart types
are editable. Editors: fill (solid, linear/radial gradient with up to 10 stops, all patterns), stroke (colour, width,
dash presets/custom, cap, join, opacity, arrow heads), marker, font, opacity, corner radius, shadow, glow, soft edges,
padding/margins, palette editor (CVD preview, contrast and CVD warnings, import), theme picker (light/dark together).
