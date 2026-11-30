# D – Excel chart feature inventory (implementation checklist)

Research agent D, Phase 0. Scope: SPEC §7.2–§7.6. Desk research from knowledge of Excel for Microsoft 365 / 2016–2024 (OOXML `c:` / `cx:` chart parts). No company data used.

## 0. How to use this document

- Every row has a **stable id**. Code, tests, `CHART_CATALOGUE.md` and `VERIFICATION.md` cite these ids; never renumber, only append.
  - `CT` chart type/subtype · `CO` chart-type-specific Format-pane option · `EL` chart element / element option · `FO` shape & text format option · `AL` algorithm / formula reference · `BX` beyond-Excel feature · `CU` customization · `IA` interaction & accessibility.
- **Default** = what Excel 2013+ (Office theme) produces for a freshly inserted chart. `(V)` = from memory with less than full certainty; confirm against a real Excel file (inspect `xl/charts/chartN.xml` / `chartExN.xml`) during golden/visual tests and record the outcome in `docs/ASSUMPTIONS.md`.
- **Pri**: `P0` must ship (spec says "all required"); `P1` ship, lower risk if late; `P2` nice-to-have / legacy; `OOS` out of scope (documented).
- "Engine note" is the one-line algorithm/geometry decision. Longer formulas are in §5 (AL ids).
- Excel features that are 3-D-only are delivered as the optional **depth style** (oblique extrusion, off by default, §7.2): an offset `(dx, dy)` derived from depth % and X/Y rotation, side face = base colour darkened 20 %, top face lightened 15 %. No true perspective or rotation-to-arbitrary-view.
- Map charts (filled map, 3D Maps/Power Map) are **out of scope** (no geography in the data); state this in `CHART_CATALOGUE.md` and Help.

### 0.1 Global Excel defaults (Office theme, 2013+)

| Key | Excel default | Note |
|---|---|---|
| Chart size | 5 in × 3 in (480 × 288 px @96 dpi) | default new-chart size |
| Fonts | Calibri (Office 2013–2022 theme) / Aptos (Office 2023+ theme), body font | We bundle our own font set; keep metrics-compatible fallback |
| Chart title | 14 pt, regular, colour Text1 lum 65 % (`#595959`); text "Chart Title" or series name when 1 series | |
| Axis labels, legend, data labels | 9 pt, `#595959` | |
| Axis titles | 10 pt, `#595959` | (V) |
| Gridlines (major) | 0.75 pt solid `#D9D9D9` (Text1 lum 85 %) | value-axis major only by default |
| Category axis line | 0.75 pt `#D9D9D9`; value axis line: none | |
| Chart area | white fill, 0.75 pt `#D9D9D9` border, square corners | |
| Plot area | no fill, no border | |
| Legend | Bottom, not overlapping | |
| Line series | 2.25 pt, round join/cap | |
| Markers | circle, size 5, filled with series colour (2013+); legacy auto cycle diamond, square, triangle, x, star, circle, plus | |
| Series colours (Office 2013–2022) | accent1–6 `#4472C4 #ED7D31 #A5A5A5 #FFC000 #5B9BD5 #70AD47` | series 7–12 = accents lumMod 60 %; 13–18 = lumMod 80 % lumOff 20 % (V) |
| Series colours (Office 2023+) | `#156082 #E97132 #196B24 #0F9ED5 #A02B93 #4EA72E` | |
| Our default palette | colour-blind-safe (BX/CU), **not** Excel's | Excel palettes available as named palettes for parity |

---

## 1. Chart types and subtypes (CT)

| ID | Type / subtype | Pri | Excel defaults & notes | Engine note |
|---|---|---|---|---|
| CT-01 | Clustered column | P0 | gap 219 %, overlap −27 % | band scale over categories; inner band per series; width/offset from AL-01 |
| CT-02 | Stacked column | P0 | gap 150 %, overlap 100 % | stack positives up / negatives down separately from 0 (Excel behaviour) |
| CT-03 | 100 % stacked column | P0 | gap 150 %, overlap 100 %; axis 0–100 % | normalise each category by Σ\|v\| of positives (negatives stack below 0 as % of positive total — Excel: share of Σ\|v\|) (V) |
| CT-04 | 3-D clustered column | P1 | delivered as depth style on CT-01 | oblique extrusion; gap depth, depth % (CO-07/08) |
| CT-05 | 3-D stacked column | P1 | depth style on CT-02 | |
| CT-06 | 3-D 100 % stacked column | P1 | depth style on CT-03 | |
| CT-07 | 3-D column (series on depth axis) | P2 | true 3-D, 3 axes | depth style with series placed in back-to-front rows, each row offset by (dx,dy)·k; painter's order back→front |
| CT-08 | Column shape: box / full pyramid / partial pyramid / full cone / partial cone / cylinder | P2 | 3-D only, legacy (2007 gallery) | depth style only: polygon variants (trapezoid, triangle, ellipse caps) |
| CT-09 | Clustered bar | P0 | gap 182 % (V), overlap −27 %; first category at **bottom** | same as CT-01 rotated; offer "first category at top" preset = reverse order + crosses at max |
| CT-10 | Stacked bar | P0 | gap 150 %, overlap 100 % | |
| CT-11 | 100 % stacked bar | P0 | | |
| CT-12 | 3-D clustered / stacked / 100 % bar | P1 | depth style | |
| CT-13 | Line | P0 | no markers, 2.25 pt, axis "between tick marks" | polyline in data order; gaps per EL-90 |
| CT-14 | Stacked line | P0 | | cumulative y per category across series (gaps treated as 0 in stacks) |
| CT-15 | 100 % stacked line | P0 | axis 0–100 % | |
| CT-16 | Line with markers | P0 | circle size 5 | |
| CT-17 | Stacked line with markers | P0 | | |
| CT-18 | 100 % stacked line with markers | P0 | | |
| CT-19 | 3-D line (ribbon) | P2 | true 3-D ribbons | depth style: extruded ribbon quads per segment |
| CT-20 | Smoothed line (series option "Smoothed line") | P0 | per series checkbox, off | AL-10 (Catmull-Rom → cubic Bézier) |
| CT-21 | Stepped line (step-after / step-before / step-mid) | P0 | **not native in Excel** (spec requires) | d3-shape `curveStepAfter/Before/curveStep`; shaded-gap must use the same path model (BX-01) |
| CT-22 | Area | P0 | axis position on tick marks (2013+) (V) | polygon to the value-axis crossing (not always 0: area fills to the horizontal axis crossing value) |
| CT-23 | Stacked area | P0 | empty cells plotted as zero | stacked polygons, lower edge = previous cumulative |
| CT-24 | 100 % stacked area | P0 | | |
| CT-25 | 3-D area / 3-D stacked / 3-D 100 % area | P2 | depth style | |
| CT-26 | Pie | P0 | first slice angle 0° (12 o'clock), clockwise; vary colours by point on | arc generator; angle0 = −90° in SVG coords + first-slice angle, clockwise |
| CT-27 | 3-D pie | P2 | X rotation, Y elevation 30° (V) | depth style: ellipse (y-scale = cos(elev)) + side wall rendered for front half |
| CT-28 | Exploded pie / exploded 3-D pie (legacy subtype) | P1 | = series explosion applied to all slices (2013+ removed subtype; property remains) | |
| CT-29 | Pie of pie | P1 | see CO-30..CO-36 | AL-21 |
| CT-30 | Bar of pie | P1 | same options as CT-29, second plot = stacked bar | AL-21 |
| CT-31 | Doughnut | P0 | hole 75 % (2013+; 50 % in 2007), multiple series = concentric rings, first series innermost | ring thickness = (R − hole·R)/nSeries |
| CT-32 | Exploded doughnut (legacy) | P2 | explosion applies only to outer ring | |
| CT-33 | Scatter – markers only | P0 | marker circle 5; both axes value axes | |
| CT-34 | Scatter – smooth lines and markers | P0 | | AL-10 in x,y space (not x-monotone) |
| CT-35 | Scatter – smooth lines | P0 | | |
| CT-36 | Scatter – straight lines and markers | P0 | | |
| CT-37 | Scatter – straight lines | P0 | | |
| CT-38 | Bubble | P0 | scale 100, size = area, negatives hidden | AL-22 |
| CT-39 | 3-D bubble | P2 | shaded spheres | radial gradient fill preset (highlight at 30 %/30 %) |
| CT-40 | Radar | P0 | first category at 12 o'clock, clockwise; polygonal gridlines | AL-23 |
| CT-41 | Radar with markers | P0 | | |
| CT-42 | Filled radar | P0 | | polygon fill, painted in series order (later on top) |
| CT-43 | 3-D surface | P1 | **delivered as heatmap** (grid of value cells, colour by band) | colour bands = value-axis major unit (CO-60) |
| CT-44 | Wireframe 3-D surface | P2 | delivered as contour lines only | marching squares isolines (AL-24) |
| CT-45 | Contour (top view of surface, filled bands) | P1 | bands by major unit | marching-squares isobands, own implementation (d3-contour is not on the allowed list) |
| CT-46 | Wireframe contour | P1 | isolines without fill | AL-24 |
| CT-47 | Stock – High-Low-Close | P1 | series order H, L, C required; high-low lines on; close marker = short horizontal dash (V) | per category: vertical line low→high, tick right for close |
| CT-48 | Stock – Open-High-Low-Close | P1 | series order O,H,L,C; up/down bars on (up = white fill, down = black in style 1), gap 150 % | candlestick: body open↔close, wick high↔low |
| CT-49 | Stock – Volume-High-Low-Close | P1 | volume columns on primary axis, prices on secondary | combo of CT-01 + CT-47 |
| CT-50 | Stock – Volume-Open-High-Low-Close | P1 | | combo of CT-01 + CT-48 |
| CT-51 | Histogram | P0 | bins automatic (Scott); see CO-40.. | AL-30 |
| CT-52 | Pareto | P0 | bars sorted desc + cumulative % line on secondary axis 0–100 % | AL-31 |
| CT-53 | Box & whisker | P0 | exclusive median, mean markers on, outliers on | AL-32/33 |
| CT-54 | Waterfall | P0 | connector lines on; legend Increase/Decrease/Total | AL-34 |
| CT-55 | Funnel | P0 | bars centred, in data order (no auto sort), category labels on left | width ∝ value / max |
| CT-56 | Treemap | P0 | parent labels Overlapping | AL-35 squarified |
| CT-57 | Sunburst | P0 | rings per hierarchy level, first segment at 12 o'clock clockwise | AL-36 partition layout |
| CT-58 | Combo – clustered column + line | P0 | | per-series `type` in the spec |
| CT-59 | Combo – clustered column + line on secondary axis | P0 | | |
| CT-60 | Combo – stacked area + clustered column | P0 | | |
| CT-61 | Combo – custom combination (any type per series, any series on secondary) | P0 | Excel forbids some mixes (3-D, bubble+others, new 2016 types can't combine) | allow all 2-D Cartesian mixes; pie/radar/hierarchical types are single-type charts |
| CT-62 | Filled map | OOS | | not built; documented |
| CT-63 | 3D Maps / Power Map | OOS | | not built |

### 1.1 Chart-type-specific Format pane options (CO)

| ID | Applies to | Option | Range | Excel default | Engine note |
|---|---|---|---|---|---|
| CO-01 | column/bar (all 2-D) | Series overlap | −100 … 100 % | −27 % clustered; 100 % stacked | AL-01 |
| CO-02 | column/bar, histogram, Pareto, box, waterfall, funnel, up/down bars | Gap width | 0 … 500 % | 219 % col clustered, 182 % bar clustered (V), 150 % stacked | AL-01; for single-type new charts see each row |
| CO-03 | column/bar/line/pie/area/scatter single series | Vary colours by point | bool | off (on for pie/doughnut) | colour index = point index |
| CO-04 | column/bar | Invert if negative (fill) | bool + inverted colour | off; inverted fill white/second colour | per-point fill switch when v<0 |
| CO-05 | all series (2-D Cartesian) | Plot series on Primary / Secondary axis | enum | Primary | creates secondary value axis (and optional secondary category axis EL-41) |
| CO-06 | column/bar with picture fill | Stretch / Stack / Stack and scale with N units/picture | enum, N | Stretch | pattern image repeat along bar length |
| CO-07 | depth style (3-D) | Gap depth | 0 … 500 % | 150 % | depth offset spacing between series rows |
| CO-08 | depth style (3-D) | Chart depth | 20 … 2000 % | 100 % | extrusion length relative to bar width |
| CO-09 | depth style | 3-D rotation X / Y / perspective, right-angle axes, depth/height % of base, autoscale | X 0–359.9°, Y −90…90°, persp 0–120° | X 20°, Y 15°, persp 15°, right-angle axes on for column (V) | map X,Y to oblique (dx,dy) only; perspective ignored (documented) |
| CO-10 | line | Smoothed line | bool | off | AL-10 |
| CO-11 | line/scatter/radar | Marker: Automatic / None / Built-in (type, size 2–72) / picture | | automatic (circle 5 on "with markers" subtypes) | EL-100 |
| CO-12 | line | Drop lines, high-low lines, up/down bars | see EL-80..83 | off | |
| CO-20 | pie, doughnut | Angle of first slice | 0 … 360° | 0° | rotate start clockwise from 12 o'clock |
| CO-21 | pie, doughnut | Point/series explosion | 0 … 400 % (of radius) | 0 % | translate slice along bisector by e·R; R shrinks so exploded pie still fits plot |
| CO-22 | doughnut | Doughnut hole size | 10 … 90 % | 75 % | inner radius = hole · R |
| CO-23 | pie | Plot series on secondary axis | | primary | two pies overlay (secondary pie can be exploded to show both) |
| CO-30 | pie-of-pie / bar-of-pie | Split series by: Position | last N values | Position, N auto (typically 2–3) (V) | last N points → second plot |
| CO-31 | " | Split series by: Value | "Values less than" x | | v < x → second plot |
| CO-32 | " | Split series by: Percentage value | "Values less than" p % | | v/Σ < p |
| CO-33 | " | Split series by: Custom | per point "Point belongs to First/Second plot" | | per-point flag in spec |
| CO-34 | " | Gap width (between plots) | 0 … 500 % | 100 % | distance between plots = gap% × second-plot radius (V) |
| CO-35 | " | Size of second plot | 5 … 200 % of first | 75 % | |
| CO-36 | " | Series lines (connectors) | bool + line format | on | lines from "Other" slice edges to second plot top/bottom |
| CO-37 | pie-of-pie / bar-of-pie | "Other" slice label text | text | "Other" | aggregated slice, centred facing second plot (3 o'clock) |
| CO-40 | histogram, Pareto | Bins: By Category | | auto when x is text | group equal categories, **sum** values |
| CO-41 | histogram, Pareto | Bins: Automatic | | default for numbers | AL-30 Scott's rule |
| CO-42 | histogram, Pareto | Bin width | > 0 | | bins start at min |
| CO-43 | histogram, Pareto | Number of bins | ≥ 1 | | width = (max − min)/k |
| CO-44 | histogram, Pareto | Overflow bin (> x) | bool + value | off | single bin label "> x" |
| CO-45 | histogram, Pareto | Underflow bin (≤ x) | bool + value | off | single bin label "≤ x" |
| CO-46 | histogram | Bin label format "[a, b]" first, "(a, b]" rest | | | right-closed intervals; first bin closed both ends |
| CO-47 | histogram, Pareto | Gap width | 0 … 500 % | small (≈ 0–6 %) (V) | |
| CO-48 | Pareto | Cumulative % line format, secondary axis 0–100 % | | line + markers on secondary | |
| CO-50 | box & whisker | Show inner points | bool | off | jitter = 0 (Excel draws points on the box centre line); offer jitter as BX |
| CO-51 | box & whisker | Show outlier points | bool | on | AL-33 |
| CO-52 | box & whisker | Show mean markers | bool | on (×) | marker at arithmetic mean |
| CO-53 | box & whisker | Show mean line | bool | off | connects means across categories within a series |
| CO-54 | box & whisker | Quartile calculation: Inclusive median / Exclusive median | enum | Exclusive | AL-32 |
| CO-55 | box & whisker | Gap width / overlap (multi-series) | | gap 100 % (V) | |
| CO-56 | box & whisker | Whisker, box, median line formatting | | | median = line across box |
| CO-60 | surface / contour (heatmap) | Band colours by value-axis major unit; per-band format (legend entry per band) | | | band index = floor((v − min)/major) |
| CO-61 | stock | Up/down bars gap width | 0 … 500 % | 150 % | |
| CO-62 | stock | Up bar fill / down bar fill | | white / black (style 1) | |
| CO-70 | waterfall | Set as total (per point) | bool | off | AL-34 |
| CO-71 | waterfall | Show connector lines | bool | on | horizontal line from bar end to next bar start |
| CO-72 | waterfall | Gap width | 0 … 500 % | 50 % (V) | |
| CO-73 | waterfall | Increase / Decrease / Total formats via legend entries | | accent1 / accent2 / accent3 | legend-entry-level formatting |
| CO-80 | funnel | Gap width | 0 … 500 % | ≈ 6 % (V) | |
| CO-90 | treemap | Label option: None / Overlapping / Banner | enum | Overlapping | Banner = parent header strip above children; Overlapping = parent label drawn over top-left of children |
| CO-91 | treemap, sunburst | Vary colours by parent (colour by top-level branch) | | on | children inherit parent hue; shades not changed in Excel (V) |
| CO-92 | sunburst | (no layout options in Excel; labels and formatting only) | | | |
| CO-93 | treemap, sunburst, box, histogram, Pareto, waterfall, funnel | Excel 2016 "chartEx" types: no secondary axis, no combos, no trendlines, no chart template support in some builds | | | we lift these restrictions (BX-90) |

---

## 2. Chart elements and their options (EL)

### 2.1 Titles

| ID | Element / option | Excel values & default | Engine note |
|---|---|---|---|
| EL-01 | Chart title on/off | on for single series, on ("Chart Title") 2013+ | measured block at top; shrinks plot area |
| EL-02 | Chart title position | Above chart / Centered overlay / manual x,y | overlay = no plot shrink |
| EL-03 | Title text: static, from cell/field (`="=Sheet!A1"` link), rich text runs | | text template with `{field}` tokens resolved at bind time |
| EL-04 | Axis titles: primary horizontal, primary vertical, secondary horizontal, secondary vertical | off by default; vertical title rotated 270° | |
| EL-05 | Title/axis title format: fill, border, effects, text options, size & position (manual layout), alignment | FO-* | |

### 2.2 Legend

| ID | Option | Excel values & default | Engine note |
|---|---|---|---|
| EL-10 | Legend on/off | on (off for single series in some types) | |
| EL-11 | Position: Top, Bottom, Left, Right, Top Right; manual x,y,w,h | Bottom | flow layout: horizontal rows for top/bottom, column for left/right, wrap + truncate |
| EL-12 | "Show the legend without overlapping the chart" (overlay off/on) | on (no overlap) | overlay → legend floats inside plot |
| EL-13 | Delete individual legend entry (series still plotted) | | `legend.hiddenEntries[]` |
| EL-14 | Per-entry text formatting | | |
| EL-15 | Order: follows series plot order; vertical legend of stacked column/bar/area lists in reverse so it matches stack (V) | | explicit `legend.order` override (spec §7.3 "order") |
| EL-16 | Legend key mirrors series format (fill/line/marker); trendline and band entries appear | | legend key = miniature of series mark |
| EL-17 | Legend entries for waterfall (Increase/Decrease/Total), surface bands, histogram none | | |

### 2.3 Axes

| ID | Axis | Option | Excel values & default | Engine note |
|---|---|---|---|---|
| EL-20 | all | Axis on/off (primary H, primary V, secondary H, secondary V, depth) | primaries on | |
| EL-21 | category | Axis type: Automatic / Text axis / Date axis | Automatic → date axis if category cells are dates | auto-detect field type Date |
| EL-22 | category | Vertical axis crosses: Automatically / At category number n / At maximum category | Automatic (=1) | |
| EL-23 | category | Axis position: On tick marks / Between tick marks | Between (column, line); on tick marks (area) (V) | band vs point scale |
| EL-24 | category | Categories in reverse order | off | |
| EL-25 | category | Interval between tick marks | 1 | |
| EL-26 | category | Interval between labels: Automatic / Specify interval unit n | Automatic (skips labels to avoid overlap) | auto = smallest n with no collision at current rotation |
| EL-27 | category | Distance from axis (label offset) | 0–1000, default 100 | offset px = 100 % ≈ default gap |
| EL-28 | category | Multi-level category labels | on when range has >1 column | hierarchical label rows with group dividers |
| EL-29 | date | Bounds min/max (dates), Major/Minor units with unit Days/Months/Years | auto | d3-time intervals |
| EL-30 | date | Base unit: Days / Months / Years | auto from data spacing | spec adds **Week (ISO) and Quarter** (BX-91) |
| EL-31 | value | Bounds Minimum / Maximum: Auto / fixed | auto per AL-40 | "Reset" returns to auto |
| EL-32 | value | Units Major / Minor | auto (minor = major/5) | |
| EL-33 | value | Horizontal axis crosses: Automatic / Axis value / Maximum axis value | Automatic (0, or min if 0 outside range; 1 for log) | |
| EL-34 | value | Display units: None, Hundreds, Thousands, 10000, 100000, Millions, 10000000, 100000000, Billions, Trillions | None | divide tick values; label text "Thousands" etc. |
| EL-35 | value | Show display units label on chart | on when display units set | rotated label next to axis |
| EL-36 | value | Logarithmic scale, Base | base 2–1000, default 10 | d3 scaleLog; non-positive values → not plotted + warning |
| EL-37 | value | Values in reverse order | off | |
| EL-38 | all | Tick marks Major type / Minor type: None, Inside, Outside, Cross | 2013+: none on value axis; category major none/outside (V) | tick length 5 px (V) |
| EL-39 | all | Labels: Label position: Next to Axis / High / Low / None | Next to Axis | High/Low pin labels to plot edge regardless of crossing |
| EL-40 | all | Number: format code, category, **Linked to source** | linked | AL-50 number-format engine |
| EL-41 | secondary | Secondary horizontal axis (top) and secondary vertical axis (right) | secondary V appears when any series on secondary; secondary H hidden by default | independent scale pairs |
| EL-42 | all | Alignment: vertical alignment, text direction (Horizontal / Rotate all text 90° / 270° / Stacked), Custom angle −90…90° | auto rotation (0, −45, −90) when labels collide | auto: try 0°, −45°, −90°, then wrap, then interval skip |
| EL-43 | all | Axis line format (FO line), fill/effects of label box | | |
| EL-44 | depth (series) axis (3-D only) | Series in reverse order, interval | | depth style only, P2 |

### 2.4 Gridlines

| ID | Option | Default | Engine note |
|---|---|---|---|
| EL-50 | Primary major horizontal | on | at value-axis major ticks |
| EL-51 | Primary major vertical | off | |
| EL-52 | Primary minor horizontal / vertical | off | at minor unit |
| EL-53 | Secondary axis gridlines (major/minor, both) | off | |
| EL-54 | Gridline line format (colour, width, dash, etc.) | 0.75 pt `#D9D9D9` | snap to half-pixel for crisp SVG/Canvas |
| EL-55 | Radar: polygonal value gridlines and spokes | on | |

### 2.5 Data labels

| ID | Option | Excel values & default | Engine note |
|---|---|---|---|
| EL-60 | Content: Value | on when labels shown | |
| EL-61 | Content: Series Name | off | |
| EL-62 | Content: Category Name | off | |
| EL-63 | Content: X Value / Y Value (scatter, bubble) | Y on | |
| EL-64 | Content: Percentage (pie, doughnut, pie-of-pie) | off | v / Σ series |
| EL-65 | Content: Bubble Size | off | |
| EL-66 | Content: Value From Cells (range) | off | spec: value-from-**field** |
| EL-67 | Content: Legend key in label | off | |
| EL-68 | Show leader lines (all types since 2013) | on | elbow line from label to mark when label moved > threshold |
| EL-69 | Separator: `,` `;` `.` (New Line) (space) or custom text | `,` (pie quick layouts use New Line) | |
| EL-70 | Label position – clustered column/bar: Center, Inside End, Inside Base, Outside End | Outside End | |
| EL-71 | Label position – stacked column/bar: Center, Inside End, Inside Base | Center | |
| EL-72 | Label position – line/scatter/bubble/radar-with-markers: Center, Left, Right, Above, Below | Right (line, scatter) (V) | |
| EL-73 | Label position – pie: Center, Inside End, Outside End, Best Fit; Data Callout | Best Fit | best fit: inside if fits else outside with leader |
| EL-74 | Label position – area, doughnut, radar, stacked line: fixed (no choice) | | |
| EL-75 | Label position – waterfall/funnel/histogram: Inside End, Outside End, Center, Inside Base (funnel: centre) | Outside End (waterfall) (V) | |
| EL-76 | Number format (incl. linked to source) | linked | AL-50 |
| EL-77 | Per-point label: delete, move (drag), edit text, format individually; "Reset label text" | | `pointOverrides[i].label` |
| EL-78 | Label shape (2013+, ~22 callout/rectangle shapes) and resize label box; "Clone current label" | rectangle, auto size | callout shapes: rect, rounded rect, wedge rect/round/ellipse callout, etc. |
| EL-79 | Label text options (font, fill, border, effects, direction, angle, wrap, margins) | | FO-* ; collision avoidance §7.1 (BX-99) |

### 2.6 Lines, bars and analysis elements

| ID | Element | Applies to | Options & defaults | Engine note |
|---|---|---|---|---|
| EL-80 | Up/down bars | 2-D line charts with ≥ 2 series, stock | gap width 150 %; up fill white, down fill black (style dependent) | per category, rect between **first** and **last** line series; up if last > first |
| EL-81 | High-low lines | 2-D line ≥ 2 series, stock | line format | per category vertical from max to min across all line series |
| EL-82 | Drop lines | line, area (2-D and 3-D) | line format | per point vertical line from value to the category axis |
| EL-83 | Series lines | stacked column/bar (2-D), pie-of-pie, bar-of-pie | line format | connect tops of each stacked segment between adjacent categories |
| EL-84 | Trendline types: Linear, Exponential, Logarithmic, Polynomial (order 2–6), Power, Moving Average (period 2 … n−1, max 255) | column, bar, line, scatter, bubble, area, stock (2-D, not stacked/pie/100 %) | name Automatic ("Linear (Series1)") / custom | AL-60..66 |
| EL-85 | Trendline Forecast Forward / Backward (periods, in x units; category index for category axes) | | 0 | extend x-domain of trend path; axis rescales |
| EL-86 | Set Intercept = value | Linear, Exponential, Polynomial only | off | constrained least squares AL-64 |
| EL-87 | Display Equation on chart / Display R-squared value on chart | | off | label "y = 1.2345x + 0.5" / "R² = 0.9876"; editable number format (default General) |
| EL-88 | Error bars – type: Standard Error, Percentage (5 %), Standard Deviation (1), Fixed value (1), Custom (+ and − from ranges/fields) | Y on all Cartesian; X and Y on scatter/bubble; horizontal on bar | Percentage when added via quick menu (V) | AL-70 (note SD quirk) |
| EL-89 | Error bars – Direction: Both / Minus / Plus; End style: No Cap / Cap | | Both, Cap | cap length 0.5 × marker size? use fixed 8 px, configurable |
| EL-90 | Hidden and empty cells: Show empty cells as **Gaps** / **Zero** / **Connect data points with line** | line, scatter, radar (connect only line/scatter) | Gaps | gap → break path; zero → substitute 0; connect → skip point |
| EL-91 | Show #N/A as an empty cell | | on (365) | when off: #N/A = connect (legacy behaviour) |
| EL-92 | Show data in hidden rows and columns | | off | applies to filtered-out rows in our model: "plot filtered rows" toggle (off) |
| EL-93 | Data table | Cartesian category charts | off; options: Show legend keys (on), Table borders Horizontal / Vertical / Outline (all on) | table rows = series, columns aligned to category bands; replaces category labels |
| EL-94 | Data table font / fill / border | | | |

### 2.7 Data selection, series and styling commands

| ID | Feature | Excel behaviour | Engine note |
|---|---|---|---|
| EL-95 | Select Data: add / edit / remove series; series name (cell or text), values, category labels; X values / Y values / bubble sizes for scatter/bubble | | field bindings by semantic name |
| EL-96 | Series order (move up/down) — sets plot & stack order | | `series[].order` |
| EL-97 | Switch Row/Column | swaps series ↔ categories | pivot of bound table |
| EL-98 | Chart filters (Values: tick series & categories; Names: series/category name source) | hidden but kept in definition | `series[].visible`, `categoryFilter` |
| EL-99 | Change series chart type (per series) | | combo engine CT-61 |
| EL-100 | Markers – built-in types: Square, Diamond, Triangle, X, Star (asterisk *), Short dash (short bar), Long dash (long bar), Circle, Plus; Picture; None; Automatic | size 2–72 pt | shapes in a unit-square path library; size = bounding box in pt |
| EL-101 | Marker fill and border (FO fill / line) | auto = series colour | |
| EL-102 | Chart Styles gallery (≈ 14–16 per type) | combines effects, fills, element visibility | named style presets in our theme system |
| EL-103 | Change Colors: Colorful Palette 1–4, Monochromatic Palette 1–13 | derived from theme accents | palette engine (CU-20) |
| EL-104 | Quick Layout 1–11 (per type) | sets which elements are on | layout presets |
| EL-105 | Chart area: fill, border, **rounded corners**, effects, font for all text, size, alt text | | |
| EL-106 | Plot area: fill, border, effects, manual inner layout (x, y, w, h) | auto layout | manual layout as fractions of chart area |
| EL-107 | Walls / floor (3-D only) | | depth style only, P2 |
| EL-108 | Chart templates (`.crtx`): save chart type + formatting + element layout; apply via Change Chart Type → Templates; set default chart | | our JSON template = spec minus data bindings (bindings by role), versioned (§2.5 of spec) |
| EL-109 | Copy chart → Paste Special → Formats (copy formatting between charts) | | CU-31 |
| EL-110 | Move chart to own sheet / object; size & properties | | dashboard tile |
| EL-111 | Alt text (title + description) | | IA-12 |
| EL-112 | Reset to match style (clears manual formatting) | | per element "reset" |

---

## 3. Format options common to shapes and text (FO)

### 3.1 Fill

| ID | Option | Excel values | Engine note |
|---|---|---|---|
| FO-01 | No fill | | |
| FO-02 | Solid fill: colour (theme / standard / custom RGB/HSL / eyedropper), transparency 0–100 % | | colour tokens resolve per light/dark theme |
| FO-03 | Gradient: preset gradients (Light/Medium/Dark variants per accent) | | preset table |
| FO-04 | Gradient type: Linear, Radial, Rectangular, Path | | SVG linear/radial; rectangular & path → approximate by 4-way linear masks / radial with rect clip (document approximation); Canvas same geometry |
| FO-05 | Gradient direction presets (8 linear, 5 radial/rect from corners/centre), angle 0–359.9° | Linear 90° | |
| FO-06 | Gradient stops (2–10): colour, position %, transparency %, brightness ±100 % | 2 stops | |
| FO-07 | Rotate with shape | on | |
| FO-08 | Picture or texture fill: from file/clipboard; 24 built-in textures; transparency; tile as texture (offset X/Y, scale X/Y %, alignment 9-way, mirror None/Horizontal/Vertical/Both); stretch offsets | | SVG `<pattern>`/`<image>`; images embedded as data URI (offline); textures P2 |
| FO-09 | Pattern fill: foreground + background colour, patterns (UI 48; OOXML `prstPattern` 54): pct5, pct10, pct20, pct25, pct30, pct40, pct50, pct60, pct70, pct75, pct80, pct90, horz, vert, ltHorz, ltVert, dkHorz, dkVert, narHorz, narVert, dashHorz, dashVert, cross, dnDiag, upDiag, ltDnDiag, ltUpDiag, dkDnDiag, dkUpDiag, wdDnDiag, wdUpDiag, dashDnDiag, dashUpDiag, diagCross, smCheck, lgCheck, smGrid, lgGrid, dotGrid, smConfetti, lgConfetti, horzBrick, diagBrick, solidDmnd, openDmnd, dotDmnd, plaid, sphere, weave, divot, shingle, wave, trellis, zigZag | | 8×8 px tile per pattern as SVG `<pattern>`; same tile drawn to Canvas `createPattern`; deterministic |
| FO-10 | Automatic (style/theme-driven) | | |
| FO-11 | Invert if negative (bars), vary colours by point | see CO-03/04 | |

### 3.2 Line / border

| ID | Option | Excel values | Engine note |
|---|---|---|---|
| FO-20 | No line / Solid / Gradient line / Automatic | | gradient stroke = SVG gradient on stroke |
| FO-21 | Colour, transparency | | |
| FO-22 | Width | 0–1584 pt, 0.25 pt steps | pt → px at 96/72 |
| FO-23 | Compound type: Simple, Double, Thick-thin, Thin-thick, Triple | Simple | render as 2–3 parallel offset strokes (inner/outer via stroke + mask); P1 |
| FO-24 | Dash type (UI 8): Solid, Round Dot, Square Dot, Dash, Dash Dot, Long Dash, Long Dash Dot, Long Dash Dot Dot. OOXML `prstDash`: solid, dot, dash, lgDash, dashDot, lgDashDot, lgDashDotDot, sysDash, sysDot, sysDashDot, sysDashDotDot | Solid | dash arrays in multiples of line width (OOXML semantics: e.g. dash = 4w on 3w off; sysDot = 1w/1w; lgDash 8w/3w) + custom dash array |
| FO-25 | Cap type: Square, Round, Flat | Flat (shapes), Round (line series) | SVG `stroke-linecap` square/round/butt |
| FO-26 | Join type: Round, Bevel, Miter | Round | `stroke-linejoin` |
| FO-27 | Begin / End arrow type: None, Arrow, Open Arrow, Stealth Arrow, Diamond Arrow, Oval Arrow | None | marker paths at path ends, oriented by end tangent |
| FO-28 | Begin / End arrow size: width S/M/L × length S/M/L (9) | M/M | sizes 2/3/5 × line width |
| FO-29 | Smoothed line (series) | | CO-10 |
| FO-30 | Rounded corners (chart area only) | off | rx = 4 % of min(w,h) (V) |

### 3.3 Effects

| ID | Option | Excel values | Engine note |
|---|---|---|---|
| FO-40 | Shadow presets – Outer (9 offsets: bottom-right, bottom, bottom-left, right, centre, left, top-right, top, top-left) | | SVG `feDropShadow`/filter; Canvas `shadowBlur/OffsetX/Y`; must match across renderers within tolerance |
| FO-41 | Shadow presets – Inner (9) | | SVG filter composite (inverse mask); Canvas clip + shadow; P1 |
| FO-42 | Shadow presets – Perspective (5: upper-left, upper-right, below, lower-left, lower-right) | | skewed shadow; P2 |
| FO-43 | Shadow options: colour, transparency 0–100 %, size 1–200 %, blur 0–100 pt, angle 0–359.9°, distance 0–200 pt | outer default: blur 4 pt, dist 3 pt, 45°, 60 % transparency (V) | offset = distance·(cos,sin)(angle) |
| FO-44 | Glow: presets (accent colours × 5, 8, 11, 18 pt), colour, size 0–150 pt, transparency | | feMorphology dilate + blur |
| FO-45 | Soft edges: presets 1, 2.5, 5, 10, 25, 50 pt; size 0–100 pt | | feGaussianBlur on alpha mask |
| FO-46 | 3-D Format: top/bottom bevel (Circle, Relaxed Inset, Cross, Cool Slant, Angle, Soft Round, Convex, Slope, Divot, Riblet, Hard Edge, Art Deco) with width/height; depth colour & size; contour colour & size; material (Matte, Warm Matte, Plastic, Metal, Dark Edge, Soft Edge, Flat, Wireframe, Powder, Clear, Soft Metal); lighting (Three Point, Balanced, Soft, Harsh, Flood, Contrasting, Morning, Sunrise, Sunset, Chilly, Freezing, Flat, Two Point, Glow, Bright Room) + angle | | P2: approximate bevels via inner-gradient overlay; materials/lighting **not** rendered physically (documented limitation) |
| FO-47 | 3-D Rotation (chart area of 3-D charts) | | maps to depth style CO-09 |
| FO-48 | Reflection (text effects only): presets, transparency, size, distance, blur | | P2 (text) |

### 3.4 Text options

| ID | Option | Excel values | Engine note |
|---|---|---|---|
| FO-60 | Font family (Latin + East Asian) | theme body font | bundled fonts only; metrics from real font files |
| FO-61 | Size | 1–409 pt (chart text) | |
| FO-62 | Style: Regular, Italic, Bold, Bold Italic; weight | | spec allows weight beyond Excel |
| FO-63 | Underline style (none, single, words only, double, heavy, dotted, dotted heavy, dash, dash heavy, long dash, long dash heavy, dot-dash, dot-dash heavy, dot-dot-dash, dot-dot-dash heavy, wavy, wavy heavy, wavy double) + underline colour | none | P1: single/double/dotted/dash/wavy; rest P2 |
| FO-64 | Effects: Strikethrough, Double strikethrough, Superscript/Subscript (offset %), Small caps, All caps, Equalize character height | off | |
| FO-65 | Text fill (none/solid/gradient/picture/pattern) and text outline (line options) | solid `#595959` | |
| FO-66 | Text effects: shadow, reflection, glow, soft edges, 3-D format, 3-D rotation | none | shadow & glow P1, others P2 |
| FO-67 | Character spacing: Normal / Expanded / Condensed by n pt; kerning for fonts ≥ n pt | Normal | `letter-spacing`; measurement must include it |
| FO-68 | Text box vertical alignment: Top, Middle, Bottom, Top Centered, Middle Centered, Bottom Centered | Middle (V) | |
| FO-69 | Text direction: Horizontal, Rotate all text 90°, Rotate all text 270°, Stacked | Horizontal | stacked = one glyph per line |
| FO-70 | Custom angle −90° … 90° | 0 (titles), auto (axes) | rotated bounding box used for collisions |
| FO-71 | Autofit: Do not autofit / Resize shape to fit text | resize | |
| FO-72 | Internal margins left/right/top/bottom | 0.1 in / 0.1 in / 0.05 in / 0.05 in | |
| FO-73 | Wrap text in shape | on (titles, labels) | word wrap with measured widths; hyphenation off |
| FO-74 | Horizontal alignment (paragraph): left, centre, right, justify | centre for titles | |
| FO-75 | Size & position of element (manual x, y, w, h); lock aspect | auto | |

---

## 4. Beyond Excel (BX) — concrete, testable features (§7.4)

### 4.1 Shaded-gap chart (must-have)

| ID | Feature | Acceptance test | Engine note |
|---|---|---|---|
| BX-01 | Band between series A and B filled colour `pos` where A > B and colour `neg` where B > A | 2 series fixture renders two fill-classes; area sums equal ∫ max(A−B,0) and ∫ max(B−A,0) | build band polygons per run, AL-80 |
| BX-02 | Exact crossover by linear interpolation | for segment (x0,d0)→(x1,d1), sign change ⇒ xc = x0 + d0/(d0−d1)·(x1−x0); polygon vertices include (xc, yc) to 1e-9 | property test (fast-check): every polygon vertex lies on A or B path; no polygon contains both signs |
| BX-03 | Touching without crossing (d = 0 at a point) and coincident runs | zero-area segments produce no polygon, no NaN | treat d = 0 as boundary, sign taken from neighbour |
| BX-04 | Stepped lines (step-after, step-before, step-mid) | crossover occurs at the vertical riser x; no interpolation on flats | convert both series to the same step-vertex list first (union of riser x's), then run BX-02 on the piecewise-linear result |
| BX-05 | Mixed: one stepped, one straight | | densify both to common x-vertex set, then BX-02 |
| BX-06 | Missing values break the band (gap) and are not interpolated across | fixture with null at x=k: no polygon spans k−1..k+1 | split into runs where both A and B are defined; per EL-90 "connect" option allowed only if user chooses it |
| BX-07 | Negative values and axis crossing | band fills between lines, never to 0 | data-space geometry, then scale |
| BX-08 | Non-uniform / date x and unsorted input | | sort by x; equal x duplicates aggregated or flagged |
| BX-09 | Legend entries for both band colours (e.g. "Ahead", "Behind"), editable labels | | |
| BX-10 | Optional end-label at last common point: gap value and % (gap / B) | | label via collision engine |
| BX-11 | Optional gap (A − B) as columns on secondary axis | | combo with derived series |
| BX-12 | Gallery preset "Planned vs Actual (shaded gap)" (cumulative or weekly toggle) | e2e step in §13.5 | |
| BX-13 | Works in SVG and Canvas, exports identically (PDF/PPTX as filled polygons) | | |

### 4.2 Planning / variance visuals

| ID | Feature | Acceptance test | Engine note |
|---|---|---|---|
| BX-20 | S-curve: cumulative series from weekly values | last cumulative = Σ weekly | window function cumsum in data-engine |
| BX-21 | S-curve forecast to completion – straight line from recent rate (mean of last k periods, k editable) | completion date = data date + remaining / rate | remaining = target total (BAC) − current cumulative |
| BX-22 | S-curve forecast from a user-chosen rate | | |
| BX-23 | Forecast cone: shaded between optimistic and pessimistic rates (e.g. min/max of rolling-k rate, or ± p %) | cone polygon apex at data date | two rays clipped at target total; band polygon |
| BX-24 | Variance chart: actual vs plan bars + difference bars (colour by sign) or arrows | | derived series diff = actual − plan |
| BX-25 | Dumbbell: two dots per category joined by a line, coloured by direction | | |
| BX-26 | Lollipop: stem from baseline + dot | | |
| BX-27 | Bullet chart: qualitative bands (3–5), featured measure bar, comparative target tick; horizontal & vertical | | Few's spec; bands as stacked background rects |
| BX-28 | Capacity vs demand: demand columns (planned, rebalanced), capacity line, backlog line on secondary axis | | combo preset |
| BX-29 | Over-capacity highlight: red fill for the part of demand above capacity (per column split at capacity), optional shaded area between demand and capacity where demand > capacity | | split rect at capacity y; area variant reuses BX-02 |
| BX-30 | Slope chart: two (or n) x positions, one line per entity, labels left/right with collision avoidance | | |
| BX-31 | Marimekko: column width ∝ category total, segment height ∝ share; x and y both 0–100 % | widths sum to plot width | x = cumulative share; label totals on top |
| BX-32 | Gantt: bars from start to finish per activity; planned vs remaining bars; data-date vertical line; milestones (zero-duration) as diamonds; total-float shading after finish; WBS grouping rows with collapse; date axis with ISO-week ticks | | time scale + band scale (rows); virtualised rows for large sets |
| BX-33 | Sankey: hull → family → team (n levels), node height ∝ throughput, link width ∝ value | Σ in = Σ out per node | own layout: column by depth, nodes sorted, iterative relaxation (Gauss–Seidel, 32 iterations, fixed order for determinism), links as cubic Bézier ribbons |
| BX-34 | Heatmap: team × week cell grid (ratio, gap or hours), sequential or diverging colour scale with midpoint, legend ramp, cell labels optional | | band × band scales; d3-scale sequential/diverging + d3-interpolate |
| BX-35 | Calendar heatmap: ISO weeks as columns, Mon–Sun rows, month separators, W53 handled | 2026 renders 53 columns | dim_week drives layout |
| BX-36 | Check-severity heatmap (check × entity, ordinal colours) | | ordinal scale |
| BX-37 | Small multiples / trellis by any field: grid wrap / rows × cols; shared or independent x/y scales; shared legend; panel titles; consistent sizes | | layout grid, per-panel scale computation, one legend |
| BX-38 | Control chart: centre line (mean), ±1σ/±2σ/±3σ bands (k editable), σ estimate = MR̄/1.128 (XmR, default) or sample SD; violations highlighted with rule id in tooltip | | AL-90 |
| BX-39 | Control-chart rule sets: Western Electric 1–4 and Nelson 1–8 (AL-91), selectable per chart | each rule has positive & negative unit tests | |
| BX-40 | Sparklines in table cells: line, column, win/loss; high/low/first/last/negative markers; shared or per-row axis (Excel sparkline options) | | tiny scene graph per cell, Canvas when many |
| BX-41 | KPI tiles: value, absolute & % delta vs comparison, direction arrow with polarity (higher-is-better flag), status colour by threshold, optional sparkline | | |
| BX-42 | Scenario overlay: two rebalancing scenarios on one chart (e.g. base vs 110 %) with distinct dash/opacity and difference shading | | reuse BX-01 for difference |

### 4.3 Overlays, annotations, tables

| ID | Feature | Acceptance test | Engine note |
|---|---|---|---|
| BX-50 | Reference line on any axis (x or y, primary/secondary): constant, from field/aggregate (mean, median, target), label, line style | | |
| BX-51 | Reference band (from–to) on any axis, fill + label | W14/W36 spike-week preset | |
| BX-52 | Data-date line preset; milestone markers on date axis | | |
| BX-53 | Annotations: text, arrow, callout, rectangle/ellipse highlight | | |
| BX-54 | Annotation anchoring: to data point (by semantic key: series + category values, not index), to axis value, or to chart fraction; survives re-binding; orphaned anchors reported | reload template against modified upload keeps anchors | anchor = {series, keyFields} |
| BX-55 | Tables as visuals: sort, totals and subtotals, frozen headers, column formats, export | | virtualised rows |
| BX-56 | Pivot tables as visuals: rows/cols/values, aggregations (sum, mean, count, min, max, distinct), subtotals, grand totals, collapse | | data-engine pivot |
| BX-57 | Conditional formatting – colour scales: 2- and 3-colour, min/mid/max by number, percent, percentile, lowest/highest (Excel default 3-colour red-yellow-green `#F8696B #FFEB84 #63BE7B`) | | |
| BX-58 | Conditional formatting – data bars: solid/gradient, negative bar colour & axis (auto/midpoint/none), min/max types, bar only | default `#638EC6` (V) | |
| BX-59 | Conditional formatting – icon sets (3/4/5 arrows, traffic lights, flags, symbols, ratings) with thresholds (Excel default 3-icon: ≥ 67 %, ≥ 33 % percent), reverse order, icon only | | |

### 4.4 Parity-plus extensions (lifting Excel limitations)

| ID | Feature | Engine note |
|---|---|---|
| BX-90 | New-style types (histogram, Pareto, box, waterfall, funnel, treemap, sunburst) usable with secondary axes, combos (Cartesian ones), templates, reference lines | uniform series model |
| BX-91 | Date axis base unit **ISO week** and **quarter** (Excel only day/month/year); W53-aware ticks; week labels "W01 2027" | d3-time + own ISO week calendar |
| BX-92 | Secondary **X** axis usable on all Cartesian types (spec §7.2) | |
| BX-93 | Stepped lines (CT-21) and step area | |
| BX-94 | Sort categories by value/label/field, asc/desc, "others" grouping (top N) | |
| BX-95 | Custom display units with custom label (e.g. "k hrs") | |
| BX-96 | Box plot: jittered inner points, notch, whisker rule choice (1.5 IQR / min–max / percentiles) | |
| BX-97 | Bound to semantic fields; re-bind & remap dialog (spec §7.1) | resolver |
| BX-98 | LTTB downsampling for > N points per series (Canvas, 50k pts) | AL-95 |
| BX-99 | Label collision avoidance: nudge, stagger, hide-lowest-priority, leader lines (Excel does none except pie best-fit) | greedy placement by priority over candidate positions, R-tree / grid index |
| BX-100 | Monotone smoothing option (no overshoot) | d3 `curveMonotoneX` |

---

## 5. Algorithms and formulas (AL)

| ID | Topic | Definition |
|---|---|---|
| AL-01 | Bar width & offset from gap/overlap | Category band width `B`; `n` series in cluster; gap `g` (fraction, 2.19 = 219 %), overlap `o` (−1…1). Bar width `w = B / (n − (n−1)·o + g)`. Step between series `w·(1 − o)`. Cluster width `w·(n − (n−1)·o)`; cluster centred in band; leftover `g·w` split equally both sides. Stacked: n_eff = 1. |
| AL-10 | Smoothed line (Excel "Smoothed line") | Excel draws cubic Béziers whose tangent at Pᵢ is parallel to Pᵢ₋₁→Pᵢ₊₁ (Catmull-Rom-like). We use uniform Catmull-Rom → Bézier: `C1 = Pᵢ + (Pᵢ₊₁ − Pᵢ₋₁)/6`, `C2 = Pᵢ₊₁ − (Pᵢ₊₂ − Pᵢ)/6`, endpoints duplicated, computed in **pixel space** (Excel smooths in screen space, so the curve changes with aspect ratio). Excel additionally limits control distance when adjacent segment lengths differ greatly (V — tune against screenshots). Overshoot is expected (same as Excel); BX-100 offers monotone. |
| AL-11 | Stepped line | d3 curveStepAfter (default), curveStepBefore, curveStep (mid). |
| AL-20 | Pie geometry | angle θᵢ = 2π·vᵢ/Σv (negatives ignored by Excel: plotted as \|v\|? — Excel plots absolute value of negatives (V)); start = first-slice angle; clockwise; explosion offsets centre by e·R along bisector; R reduced so max(1+e)·R fits. Best-fit label: inside if label box fits within slice sector at 0.6 R, else outside at 1.1 R with leader line. |
| AL-21 | Pie-of-pie / bar-of-pie | Split points per CO-30..33; first pie gets aggregated "Other" slice = Σ split values, rotated so Other's bisector points at 0° (3 o'clock, toward second plot); second pie radius = size% · R1 (bar of pie: stacked bar height = 2·size%·R1, width ≈ 0.3·height (V)); horizontal spacing from gap width; series lines from Other's two edge points to top/bottom of second plot. |
| AL-22 | Bubble size | `dmax = scale% × 0.25 × min(plotW, plotH)` at scale 100 (V). Area mode: `d = dmax·sqrt(\|s\|/max\|s\|)`; width mode: `d = dmax·\|s\|/max\|s\|`. s ≤ 0 hidden unless "show negative bubbles" (negative drawn with no fill / white fill, border in series colour). Draw larger bubbles first? Excel draws in data order; we keep data order and offer "largest first" option. |
| AL-23 | Radar | spoke angle φₖ = −π/2 + 2πk/K (clockwise from top); radius = value scale (min at centre, may be negative min); gridlines are K-gons at major ticks. |
| AL-24 | Contour / isobands | marching squares on regular grid (z matrix from x × y categories), linear interpolation on cell edges, saddle disambiguation by cell-centre average; isobands by thresholds at major unit; polygons joined per band. |
| AL-30 | Histogram bins | Automatic (Excel, documented): **Scott's normal reference rule** `h = 3.5·s / n^(1/3)` (s = sample SD). Bins start at `min(x)`; k = ceil((max − min)/h) (min 1). Intervals `[min, min+h]`, then `(a, a+h]`; overflow bin collects `x > overflow`, underflow collects `x ≤ underflow`; regular bins span between them. Bin count option: `h = (max − min)/k`. Excel may round h for display (V). |
| AL-31 | Pareto | Aggregate by category (sum) or numeric bins (AL-30); sort descending by value (stable for ties; overflow/underflow bins not sorted (V)); cumulative % ᵢ = Σⱼ≤ᵢ vⱼ / Σ v; line on secondary axis fixed 0–100 %. |
| AL-32 | Box plot quartiles | Sorted x₁…xₙ, quantile p. **Inclusive** (= QUARTILE.INC / PERCENTILE.INC): `h = (n−1)·p + 1`. **Exclusive** (= QUARTILE.EXC / PERCENTILE.EXC; Excel default): `h = (n+1)·p`, clamp h to [1, n] (EXC formula returns #NUM outside; chart still draws (V)). Value = `x⌊h⌋ + (h − ⌊h⌋)·(x⌊h⌋+1 − x⌊h⌋)`. Median identical in both. Golden-test with n = 4, 5, 6, 7, 8 against Excel output. |
| AL-33 | Whiskers & outliers | IQR = Q3 − Q1; lower fence Q1 − 1.5·IQR, upper Q3 + 1.5·IQR; whisker ends at the most extreme **data point** inside the fences; points outside = outliers; mean marker = arithmetic mean (×). |
| AL-34 | Waterfall | Running total R₀ = 0. Normal point: bar from R to R + v, R += v (increase if v ≥ 0 else decrease). **Set as total** point: bar from 0 to v and R = v (value is interpreted as the subtotal, not an increment). Connector: horizontal line at bar end level from right edge of bar i to left edge of bar i+1. Negative running totals cross the axis. |
| AL-35 | Treemap | Hierarchy from category columns; sizes = sum of leaves; children sorted descending by value; **squarified** layout (Bruls, Huizing & van Wijk 2000) inside parent rect (minus banner height when Banner). Own implementation (d3-hierarchy not allowed). Deterministic tie-break by label. |
| AL-36 | Sunburst | Partition: depth d ring from r_d to r_{d+1} (equal thickness, small inner hole (V)); angle span ∝ value; children ordered descending by value (V) within parent span; start at 12 o'clock clockwise. |
| AL-40 | Value-axis auto scale (Excel-like) | If all values ≥ 0 and `min < (5/6)·max` → axis min 0 (symmetrical rule for all ≤ 0). Else min = min − (max − min)/2, floored to major unit. Max = max + 0.05·(max − min), ceil to major unit. Major unit = nice step from {1, 2, 5}·10ᵏ giving ≈ 5–10 intervals depending on axis length (pixels / ~40 px per tick). Treat as approximation; tests compare to captured Excel axes from sample-data chart XML (V). |
| AL-41 | 100 % stacked | per category divide each value by Σ\|vᵢ\| (V); axis 0–1 formatted 0 %. |
| AL-50 | Number format engine | Excel format codes subset: General, `0`, `0.00`, `#,##0`, `0%`, `0.00E+00`, `# ?/?`, dates/times (`d m yyyy hh mm ss AM/PM`), text `@`, literals and `\`, colours `[Red]`, conditions `[>=1000]`, up to 4 sections `pos;neg;zero;text`, scaling commas `#,##0,` (thousands), `_` padding, `*` fill ignored. Use d3-format internally; parser is own code; unit-tested against an Excel fixture table. |
| AL-60 | Linear trend | least squares: m = Sxy/Sxx, b = ȳ − m x̄. On category axes x = 1…n. |
| AL-61 | Exponential | y = c·e^{bx}; fit ln y on x (requires y > 0, else Excel disables the type); **R² computed on (x, ln y)** (Excel behaviour). |
| AL-62 | Logarithmic | y = c·ln x + b; requires x > 0; regular R². |
| AL-63 | Power | y = c·x^b; fit ln y on ln x (x, y > 0); R² on transformed data (Excel behaviour). |
| AL-64 | Polynomial order k (2–6) | least squares via QR (Householder) on Vandermonde matrix with x centred/scaled for conditioning, then de-scaled coefficients; set intercept → drop constant column and fit y − b. Linear with intercept b: m = Σx(y−b)/Σx². Exponential with intercept c: fit ln y − ln c = b·x through origin. R² with set intercept: Excel uses uncentred SS_tot (Σ y²) when intercept forced to 0, as LINEST const=FALSE (V for non-zero intercepts). |
| AL-65 | Moving average period p | Fₜ = (Aₜ + … + Aₜ₋ₚ₊₁)/p, first defined at t = p; no forecast, no equation/R². Excel skips blank points in the window (V). |
| AL-66 | Equation label | "y = 0.1234x² − 1.234x + 5.6"; coefficients in label number format (General ~ 4–5 significant digits); "R² = 0.9876". |
| AL-70 | Error bar amounts | Fixed: ±v. Percentage: ±p %·\|y\|. **Standard deviation(k)**: Excel draws bars of length k·σ **centred on the series mean**, not on each point (quirk; implement for parity with an option "centre on point"). σ = sample SD of series values (V). **Standard error**: same length on every point = s/√n (V — Microsoft's documented formula is ambiguous; confirm with fixture). Custom: per-point + and − from fields. |
| AL-80 | Shaded-gap band | For runs where both A, B defined: build vertex list on union x-grid (BX-04/05); compute dᵢ = Aᵢ − Bᵢ; walk segments, emit crossover vertices (AL formula BX-02); accumulate polygon (upper path forward, lower path back) until sign changes, then close and start new polygon with opposite class. Output polygons tagged `pos`/`neg`, in data space; scale after. |
| AL-90 | Control-chart σ | XmR: MRᵢ = \|xᵢ − xᵢ₋₁\|, σ̂ = MR̄ / 1.128 (d₂ for n = 2), UCL/LCL = x̄ ± 3σ̂ (= x̄ ± 2.66·MR̄). Option: sample SD; option: limits from a baseline window (frozen limits). |
| AL-91 | Rule sets | **Western Electric**: WE1 one point beyond 3σ; WE2 2 of 3 consecutive beyond 2σ same side; WE3 4 of 5 consecutive beyond 1σ same side; WE4 8 consecutive on same side of centre. **Nelson**: N1 one point > 3σ from mean; N2 9 in a row same side; N3 6 in a row steadily increasing or decreasing; N4 14 in a row alternating up/down; N5 2 of 3 beyond 2σ same side; N6 4 of 5 beyond 1σ same side; N7 15 in a row within 1σ (both sides); N8 8 in a row with none within 1σ (either side). Each violation lists rule id + point indices. |
| AL-95 | LTTB | Largest-Triangle-Three-Buckets (Steinarsson 2013) to target ≈ 2 × plot width px points per series; always keep first/last and points flagged (violations, annotations, crossovers). |

---

## 6. Customization checklist (CU, §7.5)

| ID | Requirement | Acceptance |
|---|---|---|
| CU-01 | Inspector panel for **every** element (chart area, plot area, titles, each axis, gridlines, legend + entries, each series, each point, data labels + per-point label, trendline + label, error bars, up/down bars, lines, data table, reference lines/bands, annotations, bands of shaded-gap) | element inventory test: every scene-graph role has an inspector |
| CU-02 | Fill: solid, linear gradient, radial gradient, pattern (FO-01..10) | |
| CU-03 | Stroke: colour, width, dash (presets + custom), cap, join (FO-20..28) | |
| CU-04 | Markers: shape (EL-100), size 2–72, fill, stroke | |
| CU-05 | Fonts: family from bundled set, size, weight, colour, style (FO-60..67) | |
| CU-06 | Opacity per element and per fill/stroke | |
| CU-07 | Corner radius (bars, chart area, plot area, labels, tiles) | |
| CU-08 | Shadows (FO-40..43) | |
| CU-09 | Padding and margins (chart area, plot area, legend, titles, labels) | |
| CU-10 | Per-series overrides | |
| CU-11 | **Per-point** overrides (fill, stroke, marker, label, explosion), keyed by semantic key so they survive re-binding | |
| CU-20 | Theme system with design tokens (colours, fonts, sizes, spacing, stroke widths) | |
| CU-21 | Light and dark variants generated together from one theme | visual regression both modes |
| CU-22 | Colour-blind-safe default categorical palettes (check with deuteranopia/protanopia/tritanopia simulation ΔE ≥ threshold) plus sequential and diverging palettes | automated palette validator test |
| CU-23 | Palette editor (add/remove/reorder colours, import hex list, preview CVD simulation) | |
| CU-24 | Excel parity palettes available by name (Office 2013–2022, Office 2023+, Colorful 1–4, Monochromatic 1–13) | |
| CU-30 | Undo/redo for every change (command stack, coalesced drags) | |
| CU-31 | Copy/paste style between charts (format only, not data) | |
| CU-32 | Format painter (pick element style → apply to another element) | |
| CU-33 | Keyboard shortcuts (undo, redo, copy/paste style, delete element, nudge, cycle selection, open inspector) with help overlay | |
| CU-34 | Live preview while editing (≤ 16 ms per frame for style changes, no re-aggregation) | |
| CU-35 | Save style as named chart style; save chart as template (EL-108); reset element to theme | |
| CU-36 | Depth style toggle (off by default) | |

## 7. Interaction & accessibility checklist (IA, §7.6)

| ID | Requirement | Acceptance |
|---|---|---|
| IA-01 | Hover tooltips with configurable fields and formats | |
| IA-02 | Tooltip "Show source" link → source file, sheet, cell range of the underlying rows | |
| IA-03 | Crosshair (x, y or both) with axis value readouts; snaps to nearest point/category | |
| IA-04 | Zoom and pan: mouse wheel, drag, toolbar buttons (+, −, reset); x-only / y-only / both | |
| IA-05 | Reset zoom | |
| IA-06 | Brush to select a week range (x brush) → emits range filter | |
| IA-07 | Click a mark to **cross-filter** the dashboard (toggle, multi-select with Ctrl/Cmd, clear) | |
| IA-08 | Legend click toggles series visibility; legend keyboard operable | |
| IA-09 | Keyboard navigation of marks (arrow keys across points/series, Home/End, Enter = select/cross-filter, Esc = clear) with visible focus ring | Playwright keyboard-only test |
| IA-10 | Each mark has an accessible name ("Planned, Week 12 2027: 1,234 h") via ARIA on SVG / shadow DOM list for Canvas | axe |
| IA-11 | Auto-generated text summary (chart type, series, ranges, extremes, trend, crossovers) | snapshot test |
| IA-12 | Data-table view of the chart for screen readers (toggleable, also visible to sighted users) | |
| IA-13 | Respect `prefers-reduced-motion`: no animated transitions | |
| IA-14 | Smooth transitions otherwise (enter/update/exit, ≤ 300 ms, interpolated with d3-interpolate) | |
| IA-15 | Colour is never the only channel (dash/marker/pattern options; shaded-gap legend labels) | |
| IA-16 | Contrast: text ≥ 4.5:1, marks vs background ≥ 3:1 in both themes | automated contrast test |
| IA-17 | Pan/zoom smooth with 50k points (Canvas + LTTB) | perf benchmark |
| IA-18 | Selection handles for direct manipulation in edit mode (move legend/title/labels, resize plot area) — Excel-like | |
| IA-19 | Focus order: chart → legend → marks → toolbar; all toolbar buttons labelled | |

---

## 8. Item counts

| Category | Prefix | Count |
|---|---|---|
| Chart types / subtypes | CT | 63 (incl. 2 OOS) |
| Type-specific options | CO | 52 |
| Chart elements & options | EL | 97 |
| Format options (fill, line, effects, text) | FO | 47 |
| Algorithms / formulas | AL | 30 |
| Beyond Excel | BX | 57 |
| Customization | CU | 23 |
| Interaction & accessibility | IA | 19 |
| **Total** | | **388** |
