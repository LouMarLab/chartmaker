# Chart engine (`@chartmaker/chart-engine`)

A from-scratch, framework-agnostic TypeScript chart engine. No charting library is used: only d3 math modules
(`d3-scale`, `d3-shape` path generators, `d3-array`, `d3-format`, `d3-time`, `d3-interpolate`, `d3-color`).
Contracts (spec, scene, theme, data table, JSON Schema) live in `packages/contracts/src/chart/`.

## 1. Pipeline

```
ChartSpec (JSON, specVersion 1) + DataTable (columnar)
  │ resolveFields ............ semantic names → columns, missing fields + ranked remap suggestions   data/resolve.ts
  │ applyTransforms .......... filter, sort, cumulative, rolling, share, ratio, difference, bin,       transforms/
  │                            aggregate, stack, LTTB downsample
  │ bindData ................. series × categories (wide / long), aggregation, switch row/column,     data/bind.ts
  │                            sort, chart filters, empty cells, stacking / 100 %
  │ theme + palette .......... light/dark tokens generated together                                   theme/
  │ layout ................... title → legend → data table → axes (iterated until the plot box is    compile/
  │                            stable; tick-label rotation/wrap/stagger/skip)                         layout/
  │ scales ................... Excel-like nice bounds, log, ISO-week date axes, category bands       scales/
  │ marks .................... plugins (per chart type, z-ordered) + shared features (trendlines,    plugins/
  │                            error bars, reference lines/bands, annotations, up/down & high-low &   features/
  │                            drop lines, data table)
  │ data labels .............. greedy collision avoidance with leader lines / hiding                 compile/data-labels.ts
  │ description .............. accessible summary + data-table view model                           a11y/
  ▼
Scene (typed marks, stable ids, defs, meta: plot box, scale infos, renderer choice, diagnostics)
  ├─ renderSvgString(scene) ........ string, Node-safe (tests, exports)                             render/svg.ts
  ├─ renderToCanvas(ctx, scene) .... Canvas2D with devicePixelRatio, no Path2D needed              render/canvas.ts
  ├─ mountChart(el, scene) ......... thin DOM glue: SVG/Canvas auto, input → controller           dom/mount.ts
  ├─ InteractionController ......... hover/tooltip, crosshair, zoom/pan, brush, cross-filter,     interaction/
  │                                  legend toggle, keyboard nav, overlay marks, transitions
  └─ exporters (stream: export) .... consume the same Scene
```

Entry points (`src/index.ts`): `compileChart(spec, data, { width, height, theme, renderer, viewport, hiddenSeries,
instanceId, registry })`, `renderToSvgString(spec, data, { width, height, theme })`, `renderSvgString`,
`renderToCanvas`, `mountChart`, `InteractionController`, `presets.plannedVsActualShadedGap(...)`, plus every building
block (scales, formats, transforms, regressions, geometry) for reuse and tests.

## 2. Data model

`DataTable = { fields: [{ name, type: 'number'|'string'|'date'|'boolean', semantic?, label?, format?, unit? }],
columns: Record<name, ArrayLike<CellValue>>, sourceRefs? }`. Number columns may be `Float64Array` (transferable).
Dates are epoch ms (UTC). ISO week keys (`2026-W14`) are strings with semantic `isoWeek`; a `date` axis parses them
to their Monday. Missing = `null`, `NaN`, `''` or `'#N/A'`. `sourceRefs[row]` feeds the tooltip "Show source".

Field references in a spec are resolved by exact column name, exact semantic, then case/punctuation-insensitive
name/semantic/label. Transform outputs count as fields. `resolveFields` returns `{ mapping, missing[{ref, paths,
types, suggestions}], typeMismatches }`; `applyRemap(spec, { old: new })` rewrites every reference (encodings,
transforms, measure series keys, shaded-gap A/B, hidden series, annotation matches) for the remap dialog.

## 3. Spec reference (summary)

| Section | Purpose |
|---|---|
| `specVersion`, `id`, `name`, `title`, `subtitle` | identity; titles accept string or `{text, align, overlay, style}` |
| `type`, `variant` | plugin id (`column`, `bar`, `line`, `area`, `scatter`, `shadedGap`, + stream-3 ids); `standard/clustered/stacked/stacked100` |
| `encodings` | `x`, `y` (one or many), `y2`, `series`, `size`, `color`, `facet`, `label`, `tooltip[]`, `open/high/low/close/volume`, `start/end`, `aggregate` |
| `series[]` | per series (by measure key or series value): `label`, `type` (combos), `yAxis`/`xAxis` primary/secondary, `hidden`, `curve`, `markers`, `style`, `dataLabels`, `trendlines[]`, `errorBars{x,y}`, `points[]` overrides matched by **x value** (survive re-binding) or index |
| `transforms[]` | `filter`, `sort`, `cumulative`, `rolling`, `shareOfTotal`, `ratio`, `difference`, `bin`, `aggregate`, `stack`, `downsample` (LTTB) |
| `axes.{x,y,x2,y2}` | `type` auto/linear/log/date/category/band, `logBase`, `baseUnit` day/week/month/quarter/year, `reverse`, `min/max/majorUnit/minorUnit`, `crossesAt`, `displayUnits` + label, `numberFormat` (Excel codes or `d3:`), `title`, `labels{rotation, interval, overlap, position, offset, style}`, tick marks, `gridlines{major,minor}`, `line`, `categoryPosition` |
| `legend` | any side, corners, inside corners, `custom` x/y, `overlay`, `order`, `hidden`, `labels`, `reverse`, `title`, `style` |
| `dataLabels` | `contents` (value, seriesName, categoryName, xValue, percentage, field, bubbleSize), `separator`, `position`, `numberFormat`, `leaderLines`, `overlap` hide/leader/allow, `only` all/first/last/minMax; chart → series → point |
| `dataTable`, `lines` | data table under the plot; up/down bars, high-low, drop and series lines |
| `emptyCells`, `switchRowColumn`, `sort`, `filters` | Excel hidden/empty-cell modes, switch row/column, category sort, chart filters |
| `referenceLines[]`, `referenceBands[]` | any axis, constants / category / ISO date / ISO week / computed aggregate; label; layer |
| `annotations[]` | text / callout / arrow / marker pinned by `{x, series, y}` or `{match: {field: value}}` or fixed position |
| `options.{bar,line,area,scatter,shadedGap,…}` | type options (plugins read their own key) |
| `style` | `theme`, `palette` (id or colours), `chartArea`, `plotArea`, `font`, `series` defaults |
| `interaction`, `renderer`, `sparkline`, `accessibility` | interaction settings, renderer override, compact mode, alt text |

Every style slot is an `ElementStyle { fill (solid / linear / radial / pattern / none), stroke (colour, width, dash,
cap, join, opacity), marker (shape, size, fill, stroke), font (family, size, weight, colour, style, tabular),
opacity, cornerRadius, shadow, padding, margin, visible }`, merged theme → chart → element → series → point.

The JSON Schema is `chartSpecSchema` (hand-written, Ajv-validated in `contracts/src/chart/chart.test.ts`, unknown
properties rejected). `validateChartSpec(value)` returns issues with JSON pointers; `migrateChartSpec(raw)` upgrades
older versions through `chartSpecMigrations` (v0 = unversioned drafts → v1).

## 4. Scales and the Excel "nice" rule

`niceLinear(min, max, {min, max, majorUnit, minorUnit, targetTicks})`:

1. **Zero baseline.** All data ≥ 0 and `min ≤ 5/6·max` → axis min = 0 (mirrored for all-negative data; a single
   repeated value includes 0; mixed signs always include 0).
2. **Headroom.** The automatic far bound gets +5 % of the range; an unpinned near-zero bound of single-signed data
   gets half the range (never crossing 0) – research D AL-40. Example: 90–100 → 84–102.
3. **Major unit** = smallest {1, 2, 5}·10ⁿ ≥ range / maxIntervals; maxIntervals = axis length / 40 px (vertical) or
   / 80 px (horizontal), clamped 2–10. Example: 0–100 on 300 px → 0–120 by 20.
4. Bounds rounded outwards to the major unit; **minor = major / 5**. Fixed values always win.

Log axes snap to whole powers of the base (minor ticks at k·baseⁿ; non-positive values clamp to the minimum).
Date axes: ticks fall on unit starts (ISO **Monday** weeks, months, quarters, years), step from
{1, 2, 4, 8, 13, 26, 52} weeks etc. Week labels are `W14`, with the ISO year on the first tick and at year changes
(`W01 2027`); 53-week years (2026, 2020) are handled. Category axes of ISO week keys use the same short labels.
Category scales are bands (`between`, default) or points (`onTicks`, default for area); bars use Excel's gap
width / overlap formula (AL-01) with Excel defaults (column clustered 219 % / −27 %, bar 182 %, stacked 150 % / 100 %).

## 5. Layout and text

* **Measurement** (`text/measure.ts`): width = Σ advance widths from `assets/font-metrics/inter.json`, generated
  by `scripts/generate-font-metrics.mjs` (fontkit, dev-time) from `@fontsource/inter` static instances (same Inter
  4.001 build as `@fontsource-variable/inter`, which the app loads). Weights 400/500/600/700 and italic 400/700;
  other weights interpolate linearly. Tabular figures supported. Unknown glyphs: 1 em for CJK and wide scripts,
  an "n" otherwise. **Kerning and contextual alternates are off in every renderer** (SVG
  `text{font-kerning:none;font-variant-ligatures:none}`, Canvas `fontKerning='none'` +
  `textRendering='optimizeSpeed'`), so measured = rendered in SVG, Canvas, PNG and PDF (research E §7; the test
  suite checks E's reference widths, e.g. "Planned vs Actual W53" @13 px = 142.124 px).
* **Box model**: chart padding → title/subtitle (wrapped, ≤ 2 lines) → legend reserve (or overlay) → data table
  → axes. Axis thickness (ticks + labels + title + display-units) is measured against the current scales and the
  plot box is recomputed until stable (≤ 3 passes). Rotated labels' overhang is reserved.
* **Tick labels** (`layout/tick-labels.ts`): horizontal → wrap (category, ≤ 2 lines) → −45° → −90° → skip every
  n-th; `stagger`, `hide`, `rotate`, `none` and fixed rotation/interval are honoured. Vertical axes skip.
* **Data labels** (`layout/label-placement.ts`): greedy by priority over Excel positions (outside end, inside
  end, centre, inside base; above/right/below/left for points) with a grid index; `hide`, `leader` (outward search
  + leader line) or `allow`.
* **Legend overflow**: top/bottom legends wrap to at most 3 rows, left/right legends to the rows the height allows;
  entries that do not fit end in an italic "+N more" note (never dropped silently, QA CM-16).
* **Wrapped text in SVG**: the `<tspan>` lines of a wrapped text are joined by a space, so the element's text
  content keeps its word breaks (copy, search, assistive technology; QA CM-19).
* **Tiny sizes**: below 120 × 60 px (or `sparkline: true`) the chart renders compactly – no title, legend, axes
  or decorations – and never produces negative sizes.

## 6. Plugin API (adding chart types)

```ts
import type { ChartTypePlugin } from '@chartmaker/chart-engine';
import { coreRegistry } from '@chartmaker/chart-engine';

export const lollipopPlugin: ChartTypePlugin = {
  id: 'lollipop', label: 'Lollipop', description: 'Stem + dot per category',
  coordinates: 'cartesian',          // 'none' → you get ctx.plot only (pie, treemap, sankey …)
  zOrder: 30,                        // paint order among combo series
  fieldRequirements: [               // gallery recommender + field wells
    { channel: 'x', required: true, types: ['string'], description: 'Category' },
    { channel: 'y', required: true, types: ['number'], description: 'Value' },
  ],
  supportedOptions: ['dataLabels', 'referenceLines', 'options.lollipop.radius'],
  buildMarks(ctx, series) {          // visible series of this type
    return series.flatMap((s) => s.points.filter((p) => p.y !== null).map((p) => {
      const [x, y] = ctx.position(s, p.x, p.y as number);
      ctx.addLabel({ series: s, point: p, x, y, defaultPosition: 'above' });
      return { kind: 'circle', id: ctx.ids.id('series', s.key, 'point', p.index), role: 'marker',
               cx: x, cy: y, r: 5, fill: ctx.seriesColor(s), datum: ctx.datum(s, p),
               aria: { label: ctx.pointLabel(s, p), focusable: true } };
    }));
  },
  // optional: continuousX, stackable, categoryDirection(spec), extraAxes(spec), defaultAxes(spec),
  //           extent(ctx, series), legendItems(ctx, series), legendSwatch(ctx, s),
  //           prepare({spec, table, diagnostics}) – rewrite the transformed table/spec before binding
  //             (histogram bins, Pareto sort + cumulative %, Gantt WBS rows, S-curve running totals),
  //           buildScale(axis, input, {spec, bound, extent}) – custom AxisScale (heatmap rows, Gantt date axis,
  //             slope insets, control-chart fitted value axis), measuresOptional (tables), bands (date-axis
  //             padding like columns), gallery { group, ids, keywords }
};
coreRegistry.register(lollipopPlugin);   // or createCoreRegistry().register(…) and pass { registry }
```

The compiler owns binding, scales, layout, axes, legend, labels, references, annotations, trendlines, error bars
and rendering. `ChartContext` gives plugins: `position(series, x, value)` (handles horizontal bars and secondary
axes), `xScale/valueScale`, `seriesColor/seriesStyle(series, point)`, `paints` (fills, strokes, gradients,
patterns, shadows → defs), `ids` (stable ids), `datum`, `pointLabel`, `formatValue`, `addLabel` (collision-placed
data labels), `addOverlay` (unclipped marks), `compact`, `theme`, `diagnostics`. Rules: every data mark carries a
`datum` and `aria.label` (focusable) so tooltips, cross-filter and keyboard navigation work; ids come from
`ctx.ids.id(...)`; no randomness, no wall clock.

Small multiples are a compiler wrapper, not a plugin: when `encodings.facet` is bound, `compileChart` delegates
to `compileFacets` (installed with `setFacetCompiler`), which compiles one panel per facet value with
`CompileOptions.facetPanel` (pinned shared axis domains = union of the panels' own domains) and composes the
panels (translated groups, merged defs) under one shared title and legend.

## 7. Renderers

A renderer is a function `Scene → output`. To add one (e.g. PDF/PPTX in the export stream): walk `scene.root`
recursively; handle the 8 mark kinds (`group` with transform/clip/opacity, `rect`, `path` (parse with
`parsePath` – M/L/H/V/C/S/Q/T/A/Z, arcs → cubic Béziers), `line`, `polyline`, `circle`, `text` (alphabetic
baseline, `anchor`, optional `rotate` about (x, y), multi-line `lines` + `lineHeight`), `image`) and the 5 def kinds
(`linearGradient`/`radialGradient` in object-bounding-box fractions, `pattern` tiles, `clipPath` rects,
`shadow`). Skip `isInvisible` marks (zero-radius hit points, hit rects). Paint `ScenePaint` = colour string or
`{ref}` to a def. Keep kerning off. `renderSvgString` and `renderToCanvas` are the references; the Canvas renderer
works against any `Canvas2DLike` (tests use a recording proxy). `chooseRenderer(scene)` = Canvas above 5,000 marks
unless overridden (`spec.renderer` / `CompileOptions.renderer` / `canvasThreshold`).

## 8. Interaction (framework-agnostic)

`new InteractionController(scene, { spec: spec.interaction, dragMode, hiddenSeries, fields, reducedMotion })`.
Feed it chart-space input: `pointerMove/Leave/Down/Up`, `click(x, y, {additive})`, `wheel(x, y, deltaY)`,
`keyDown(key)`, `zoomIn/zoomOut/resetZoom`, `toggleSeries`. Subscribe with `on(type, fn)`:

| Event | Payload |
|---|---|
| `hover` | `datum`, `tooltip` model (title, rows per series – shared mode lists all series at that x –, configured fields, `sourceRef` + `showSource`) |
| `crosshair` | snapped x, y and axis labels |
| `zoom` | `viewport {x?, y?}` → pass to `compileChart({ viewport })`, then `setScene` |
| `brush` | `{ field, start, end }` (category keys / ms / numbers) |
| `select` / `clearSelection` | cross-filter `filter` record and the multi-selection |
| `legendToggle` | `seriesKey`, `hiddenSeries` → pass as `hiddenSeries` |
| `focus` | keyboard focus (arrows within/between series, Home/End, Enter = select, Esc, +/−/0 zoom) |

Hit-testing is geometric over the Scene (`buildHitIndex`), so SVG and Canvas behave identically. `overlay()`
returns crosshair / brush / hover / focus-ring marks that both renderers draw on top. `transitionDuration()` is 0
under `prefers-reduced-motion`; `interpolateScene(a, b, t)` tweens marks matched by id (d3-interpolate).
`mountChart` is the only DOM code (≈ 120 lines).

## 9. Accessibility

Every data mark has an accessible name ("Planned, W14 2026: 1,234"), legend entries are buttons, the SVG has
`<title>`/`<desc>`. `scene.meta.description` = auto summary (type, series, x range, min/max/last per series,
overall trend, crossings of the first two series) + a data-table view model; `accessibility.description`
overrides the summary. Trend words ("rising", "falling") and crossings are used only on ordered x axes (dates,
numbers, ISO weeks, months, quarters); categorical axes (teams, hulls) are described by highest, lowest and total
(QA CM-19). Transitions never interpolate SVG arc flags (a slice whose large-arc flag flips is not tweened).

## 10. Themes

`createThemePair({ palette, colors, darkColors, fontFamily })` → `{ light, dark }` with identical token sets.
Default palette **calm** = the validated reference palette (adjacent-pair CVD ΔE ≥ 10 in both modes; dark steps
chosen, not flipped); **okabeIto**, **office**, **office2023** by name; custom palettes get generated dark steps.
Sequential (blue) and diverging (blue ↔ red, grey midpoint) ramps, status colours (`positive`/`negative`), chrome
tokens, 4/8-px spacing scale. The shaded-gap band uses `positive` (A > B) / `negative` (B > A) by default.

## 11. Determinism rules

* No `Math.random`, no wall clock in logic; all dates are UTC epoch ms.
* Ids: `c-<instanceId|specId>-<parts>`, every non-alphanumeric escaped (`_<hex>`); unique per scene (tested).
* Numbers in SVG rounded to 2 decimals (`-0` → `0`), attributes in a fixed order; defs deduplicated in creation
  order. Fonts measured from the committed table. The same input gives byte-identical SVG (snapshot tests in
  `test/__snapshots__/*.svg`, one per chart type/variant).

## 12. Shaded-gap chart (must-have)

`presets.plannedVsActualShadedGap({ planned, actual, x, cumulative, stepped, gapBars, lastPointLabel })` → spec
with `aggregate` per x (works on team-level rows), optional running totals, ISO-week date axis, legend on top,
band labels "Actual below plan" / "Actual above plan", last-point label `+gap (+%)`, shared tooltip, crosshair, brush.

Geometry (`geometry/shaded-gap.ts`, research D AL-80): runs where both series are defined (gaps break the band) →
each series converted to its piecewise-linear vertex list for its curve (step-after/before/middle risers become
duplicate-x vertices) → merged onto the union x-grid (mixed curves supported) → walked with d = A − B; on a sign
change the crossing `t = d0/(d0 − d1)` closes the polygon and opens the next. Computed in **pixel space**, so the
switch happens exactly where the drawn lines cross (also on log axes). Property tests (fast-check, 300 runs each):
Σ band areas = ∫|A − B| (also split by sign), colour switches only at crossings that lie on both lines, no polygon
spans a gap, every vertex lies on A or B, stepped/mixed curves match the exact integral.

## 13. Chart families (stream 3)

All families live in `src/families/` (one module per family group, `familyPlugins` registered by
`createCoreRegistry`); option types in `contracts/src/chart/families.ts` (`ChartOptions.<key>`), schemas in
`contracts/src/chart/schema-families.ts`. The full status per research D id is `docs/CHART_CATALOGUE.md`.

| Module | Types | Algorithms (pure, exported, unit-tested) |
|---|---|---|
| `pie.ts` | pie, doughnut, pieOfPie, barOfPie | `pieAngles` (AL-20, first-slice angle, abs of negatives), explosion with radius fit, best-fit / outside labels with leader lines and per-side de-overlap, `splitSecondPlot` (position/value/percent/custom, CO-30..33), "Other" slice facing the second plot, series lines |
| `bubble-radar.ts` | bubble, radar | `bubbleDiameter` (AL-22 area/width, scale, negative outline), `spokeAngle` (AL-23), polygon/circle grids |
| `heatmap.ts` | heatmap, severityHeatmap, contour, calendarHeatmap | `heatColorMapping` (sequential/diverging/bands/ordinal), marching triangles (`cellTriangles`, `bandPolygon`, `isoSegment`; 4 triangles per cell around the centre mean = saddle disambiguation), `calendarWeeks` (ISO weeks, 53-week years) |
| `stock.ts` | stock | OHLC from encodings, candlesticks / HLC ticks, volume on y2 |
| `distribution.ts` | histogram, pareto, boxWhisker | `histogramBins` (Scott via `binValues`, width/count, `[a, b]` then `(a, b]`, ≤u / >o), `paretoOrder`, `quantile` (QUARTILE.EXC/INC), `boxStats` (Tukey or min–max whiskers), `rawValuesByCategory` |
| `waterfall-funnel.ts` | waterfall, funnel | `waterfallSteps` (AL-34 set-as-total), `totalFlags`, `funnelWidths` |
| `hierarchy.ts` | treemap, sunburst | `buildHierarchy`, `squarify` (Bruls et al.), `partition` (AL-36) |
| `sankey.ts` | sankey | `collectLinks` (source/target or hierarchy levels), `sankeyLayout` (columns by longest path, Gauss–Seidel relaxation, collision resolution), `ribbonPath` |
| `marimekko.ts` | marimekko | `marimekkoCells` |
| `planning.ts` | sCurve, variance, dumbbell, lollipop, bullet, capacityDemand, slope | `sCurveForecast` (recent / chosen rate, rolling-min/max or ± % cone), `spreadLabels` |
| `control.ts` | controlChart | `controlLimits` (XmR MR̄/1.128 or sample SD, baseline window), `detectViolations` (WE1–4, N1–8), `ruleSet` |
| `gantt.ts` | gantt | `activityDates`, `withGroupRows` (WBS summary rows) |
| `compact.ts` | sparkline, kpi | `sparklineMarks` (shared with table cells), `kpiFigures` |
| `table.ts` | table, pivot | `conditionalDecorator` (colour scales, data bars, icon sets), `tableModel`, `pivotMatrix`, `pivotModel`, `gridMarks` (frozen header, `scrollRow`, pinned totals) |
| `gap-columns.ts` | gapColumns | `gapHelpers` (the workbook's K4 helper rows) |
| `facet.ts` | (any type + `encodings.facet`) | `facetGrid`, `facetValues`, `compileFacets` |
| `presets.ts` | – | workbook presets and `presetIndex` (see the catalogue) |

Element gaps closed here: 54 OOXML pattern tiles (`scene/patterns.ts`), line arrow heads (`geometry/arrows.ts`),
invert if negative (`options.bar.invertIfNegative`), callout label shapes (`dataLabels.shape`), glow / soft edges as
centred shadow approximations (`PaintRegistry.effect`), multi-level category labels (`encodings.xGroup`), and the
Canvas accessible mark list (`a11y/mark-list.ts`: hidden list + `aria-activedescendant`, mounted by `mountChart`).

Stream H2 (Excel parity, A-140…A-149): `spec.seriesOrder` (plot / stack / legend order, EL-96); a pie series on the
secondary axis is a second pie on top (CO-23); fills `texture` (24 procedural tiles, `scene/textures.ts`), `picture`
(embedded data URL: stretch / stack / stackScale / tile), `rectangular` and `path` gradients and `presetGradient()`
(`scene/fills.ts`, `scene/gradients.ts`); `stroke.compound` (FO-23); `shadow.type` `inner` / `perspective` with
`SHADOW_PRESETS` (`scene/shadows.ts`); `accessibility.distinctPatterns` / `CompileOptions.distinctPatterns` (IA-15,
`features/distinct.ts`); palette `accessibleContrast` (IA-16). Effects that need a mark's finished geometry
(per-mark picture / banded-gradient patterns, compound strokes, perspective silhouettes) are applied by
`PaintRegistry.finish` (`scene/finish.ts`) as the last compile step, so renderers only see plain marks, pattern defs
(now with optional `width`/`height`/`x`/`y`), `image` marks (`flip`, `stretch`) and shadow defs (`inset`,
`knockout`). Canvas hosts pass `createPattern` (`canvasPatternFactory`) and decoded `images` (`decodeSceneImages`).

## 14. Testing

`pnpm vitest run --project chart-engine` (or `cd packages/chart-engine && pnpm vitest run`): ~340 tests – text
measurement, number/date formats, ISO weeks, nice rules and every scale, every transform, regressions against
known values, stacking (+ property test), tick/label/legend layout, resolver & binding, shaded-gap properties,
compile of every element, SVG snapshots per chart type, Canvas (recording context), hit-testing, interaction,
transitions, themes and the DOM glue (fake DOM); per family the layout math (quartiles vs Excel, Pareto %,
waterfall totals, Scott bins, control rules with positive and negative cases, S-curve completion dates) and
property tests (squarified tiles conserve area, isobands partition every cell, every value lands in one bin,
Sankey inflow = outflow), plus SVG snapshots per family/variant (`test/__snapshots__/families/`, light 480 × 300 and
dark 320 × 200 for a subset) and per workbook preset at its workbook size (`test/__snapshots__/presets/`).
Line coverage of `src/` ≈ 98.4 %.

Visual check during development: render snapshots into an HTML page with the Inter `@font-face` and screenshot it
with headless Chrome (Playwright visual regression is the app stream's job).

## 15. Implementation checklist vs research D (`docs/research/D-excel-chart-inventory.md`)

The authoritative per-id status (including stream 3) is `docs/CHART_CATALOGUE.md`. The lists below are the
stream-2 record; items struck from "left for stream 3" are done there (chart families, BX-20..42/55..59/90/96,
CO-04, EL-28, EL-78, FO-09, FO-27/28, FO-44/45 approximations, CU-01/23/31/32 via `packages/inspector`, Canvas
accessible mark list).

**Done in this stream**

* CT-01..03, 09..11 column/bar clustered/stacked/100 %; CT-04/05/06/12 as the depth style (oblique extrusion,
  `options.bar.depth` px, side −, top + shading; no X/Y rotation); CT-13..18 lines ± markers, stacked, 100 %;
  CT-20 smoothed (uniform Catmull-Rom in pixel space, AL-10) + BX-100 monotone; CT-21/BX-93 stepped (after,
  before, middle); CT-22..24 areas; CT-33..37 scatter variants; CT-58..61 combos of 2-D cartesian types with
  secondary Y **and X** (BX-92).
* CO-01/02 (AL-01 with Excel defaults), CO-03 vary colours, CO-05 secondary axes, CO-07/08 depth (px), CO-10/11
  markers (9 shapes + auto cycle), CO-12.
* EL-01/02/04 titles (+overlay, alignment), EL-10..13, EL-15/16 legend (order, hidden, reverse for stacked
  side legends, keys mirror the series), EL-20/21/23/24/26/27/29..38/40..43 axes (types, base units incl. ISO
  week & quarter, bounds/units, crosses at, display units + label, log base, reverse, tick marks, number formats,
  rotation, label interval, axis line), EL-50..54 gridlines (crisp hairlines), EL-60..66/68..72/76/77 data labels
  (contents, separator, positions, leader lines, per-point), EL-80..83 up/down, high-low, drop and series lines,
  EL-84..89 trendlines (all types, forecast, intercept, equation, R²) and error bars (fixed, %, stdev centred on
  the mean or point, stderr, custom; direction; cap), EL-90/91 empty cells gap/zero/connect + #N/A as gap,
  EL-93/94 data table, EL-95 semantic binding, EL-97 switch row/column, EL-98 chart filters, EL-99 per-series type,
  EL-100/101 markers, EL-105 chart area fill/border/rounded corners/shadow, EL-106 plot area fill/border.
* FO-01/02/04 (linear, radial)/05/06 fills, FO-09 7 patterns, FO-20..22/24..26 strokes (6 dash presets in OOXML
  width multiples + custom), FO-30 rounded corners, FO-40/43 outer shadow, FO-60..62 fonts (+tabular figures),
  FO-70 label angle, FO-72 padding, FO-73 wrap, FO-74 title alignment.
* BX-01..13 shaded gap (SVG + Canvas; PDF/PPTX via the export stream), BX-50/51/52 reference lines/bands (incl.
  computed mean/median/min/max/sum), BX-53/54 annotations pinned by field values with orphan diagnostics, BX-91,
  BX-94 (sort; top-N "Other" in the query layer, `TopNSpec.otherBucket` / `onlyAbove`), BX-95, BX-97, BX-98 (LTTB transform), BX-99, BX-100.
* AL-01, 10, 11, 40, 41, 50 (subset), 60..66, 70, 80, 95.
* CU-02..11/20..22/36 on the engine side; IA-01..14 on the engine side (events, overlay, keyboard, aria,
  description, reduced motion, transitions); IA-17 via Canvas + LTTB.

**Left for stream 3 / other streams**

* Chart families: CT-26..32 pie/doughnut/pie-of-pie/bar-of-pie, CT-38/39 bubble (the `size` encoding and
  `bubbleSize` label content exist), CT-40..42 radar, CT-43..46 heatmap/contour, CT-47..50 stock (open/high/low/
  close encodings exist; up/down bars and high-low lines exist for lines), CT-51..57 histogram (the `bin` transform
  implements AL-30), Pareto, box & whisker, waterfall, funnel, treemap, sunburst; CT-07/08/19/25/27 true 3-D
  variants; all BX-20..42 visuals (S-curve forecast, variance, dumbbell, bullet, capacity, heatmaps, small
  multiples/facets, Gantt, Sankey, Marimekko, slope, control charts, sparklines-in-tables, KPI tiles, scenario
  overlay); BX-55..59 tables/pivots/conditional formatting; BX-90.
* Option gaps in this stream's families: CO-04 invert if negative, CO-06 picture fills, CO-09 3-D rotation;
  EL-03 field tokens in titles, EL-05 title fill/border, EL-14 per-legend-entry fonts, EL-22 vertical axis crossing
  at category n (value axis line always at the plot edge), EL-25 tick-mark interval, EL-28 multi-level categories,
  EL-39 label position high/low (labels sit at the plot edge), EL-40 "linked to source", EL-67 legend key in
  label, EL-78 callout label shapes, EL-96 explicit series order (follows encoding/data order), EL-106 manual
  plot layout; FO-03/04 rectangular & path gradients, FO-08 picture/texture, FO-09 remaining 47 OOXML patterns,
  FO-23 compound lines, FO-27/28 line arrows, FO-41..48 inner/perspective shadows, glow, soft edges, bevels,
  FO-63..69/75 text decorations and manual text boxes; AL-50 fractions (`# ?/?`), text `@`, `[>=n]` conditions.
* App/export streams: inspector (CU-01), palette editor, undo/redo, copy style, format painter (CU-23..35),
  chart templates (EL-108), IA-18/19, Canvas accessibility (shadow list of marks), PNG/PDF/PPTX exporters, font
  embedding/outlining (research E §1).
* Map charts (CT-62/63) are out of scope.

## 16. Known limitations / notes

* Text measurement covers Latin-1 plus common chart symbols; other scripts use an approximation (see §5). The
  app should load the same Inter build (`@fontsource-variable/inter`) for screen rendering.
* `compileChart` never throws on bad specs: problems are returned as `diagnostics` (unknown types, missing fields
  with suggestions, orphaned annotations, out-of-domain references, insufficient trendline data, palette cycling).
* Zoom on category axes uses fractional index viewports; date/linear axes use value viewports.
* Small multiples with shared scales compile every panel twice (probe pass for the domains, then the pinned
  pass); category x axes are not unified across panels (each panel shows its own categories).
* The inspector's palette check flags the lighter hues of the default `calm` palette (< 3:1 on white); they pass
  the adjacent-pair CVD check. Use the `accessibleContrast` palette (≥ 4.5:1 in both themes) where marks or text must
  meet IA-16 strictly; the palette editor's warning offers it.

## 17. Inspector (`@chartmaker/inspector`)

React 18 package (peer `react`/`react-dom`): `<Inspector spec selection onChange />` renders the property schema of
the selected element (`propertySchemaFor`: every element type of CU-01; family options derived from the
`options.<family>` JSON Schema filtered by the plugin's `supportedOptions`) and calls
`onChange(nextSpec, description)` with an immutable update for the app's undo/redo stack. Pure helpers:
`copyStyle(spec, selection)` / `pasteStyle(spec, selection, style)` (copy/paste style and format painter, formatting
only, compatible element types), `selectionFromMark(markId, scene?)` (open the inspector on a clicked mark),
`ensureElement` / `setIn` (paths), colour checks (`contrastRatio`, `simulateCvd`, `paletteIssues`). Editors: fill
(solid, gradients with stops, every pattern), stroke (dash, cap, join, arrows), marker, font, opacity, corner radius,
shadow, glow, spacing, palette editor, theme picker (light and dark together). Tests: `pnpm vitest run --project
inspector` (jsdom + Testing Library).

## 18. Styled text, title tokens and manual layout (leftovers stream H1)

* **Font effects** (`FontSpec`): `underline` (17 Excel styles) + `underlineColor`, `strike` single/double,
  `baselineShift` (superscript/subscript, %), `caps` small/all, `letterSpacing` (px), `kerningMin` (stored only).
* **Text options** (`ElementStyle.text`): `fill` (solid/gradient), `outline`, `shadow`, `glow`, `softEdge`,
  `reflection`, `verticalAlign`, `direction` (horizontal / rotate90 / rotate270 / stacked), `angle`, `wrap`,
  `margins`. Applied to chart/subtitle/axis titles, tick labels (`axes.*.labels.style`), legend labels (and per entry:
  `legend.entryStyles[key]`), data labels (incl. pie/doughnut).
* `text/styled.ts` resolves them (`resolveTextStyle`, `resolveTextEffects`), measures (`styledWidth`, `styledBlock`,
  `richBlock` for `TitleSpec.runs`) and builds marks (`styledTextNode`, `centredBlockNode`): one text mark per run,
  decorations as lines/paths, effects on the group. Plain text keeps the original `textMark` (byte-identical).
  Scene additions: `TextMark.letterSpacing`, `TextMark.stroke`, `SceneTransform.scaleY`.
* **Tokens** (`text/tokens.ts`): `{measure}`, `{weekRange}` (engine) and `CompileOptions.textTokens` (`dataset`,
  `team`, `hull`, `dataDate`, `filter:<field>`, `filter:*` default) in every title, resolved before layout.
* **Manual layout** (`ManualLayoutSpec {x, y, w, h, lockAspect}`, fractions of the chart area): `TitleSpec.layout`
  (chart, subtitle, axis titles), `LegendSpec.layout`, `DataLabelsSpec.layout` (offset + size),
  `style.plotAreaLayout` (inner plot rectangle). Manually positioned elements reserve no space; the rest reflows.
  `elementBounds(scene, id)` gives an element's box for drag handles.
* **Data labels**: `showLegendKey` (series swatch in the label), direction/angle/wrap/margins per label set.
* **Axes**: `numberFormatLinked` uses the field's `DataField.format` hint (`linkedSourceFormat`).
* Tests: `test/text-styles.test.ts` (engine), `packages/export/test/text-styles.test.ts` (PDF/PPTX/outlines),
  snapshot `test/__snapshots__/text-styles-showcase.svg`. Decisions: ASSUMPTIONS A-130…A-139.

## 19. True 3-D charts (ADR-0006)

`families/three-d.ts` adds `column3d`, `bar3d` (variants `standard` = series on a depth axis, `clustered`, `stacked`,
`stacked100`; shapes box, pyramid, pyramidToMax, cone, coneToMax, cylinder), `line3d` (ribbons), `area3d` (`standard`,
`stacked`, `stacked100`), `pie3d` and `doughnut3d`; options in `options.threeD` (X / Y rotation, perspective,
right-angle axes, depth / height % of base, gap depth / width, shapes, reverse series, wall / floor colours).
`geometry/projection3d.ts` (exported as `projection3d`) holds the maths: `rotationMatrix`, `createCamera` (perspective
from a field of view, oblique right-angle axes, fit into a box), convex solids (`boxSolid`, `loftSolid`,
`prismSolid`), `visibleFaces` (back-face culling), `shadeAmount` (Lambert) and `paintOrder` (painter's order by
separating planes + topological sort). The output is ordinary scene marks: back planes and gridlines, one focusable
silhouette per point (grouped by series), then the shaded faces back to front (each with the point's datum), then
projected axis labels – so every renderer, exporter, hit-test and the accessible views work unchanged. Tests:
`test/three-d.test.ts`, snapshots `test/__snapshots__/three-d/`.
