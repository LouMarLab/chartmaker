# ADR-0006: True 3-D charts are projected in-house into the existing scene graph

Status: accepted (2026-12-02, stream G)

## Context

Excel parity asks for true 3-D chart types: 3-D column with series on a depth axis (CT-07), column shapes (CT-08),
3-D line ribbons (CT-19), 3-D area (CT-25), 3-D pie (CT-27) and the 3-D rotation settings X / Y rotation,
perspective, right-angle axes, depth and height as % of base (CO-09). Until now only an oblique "depth" style of the
2-D column existed (`options.bar.depth`, R-7.2.3).

Constraints:

- Everything the user sees must stay one **scene graph** (ADR-0005): SVG and Canvas renderers, PNG / PDF / PowerPoint
  exporters, hit-testing, tooltips, keyboard navigation, the accessible mark list and the data-table view all consume
  it. A renderer of its own (WebGL, a DOM-writing SVG renderer) would break vector PDF, native PPTX shapes and SVG
  export, and give two hit-testing models.
- Output must be **deterministic** (byte-identical SVG snapshots, stable visual baselines).
- **No charting libraries** (lint-enforced); a dependency must have a permissive licence (MIT, BSD-2/3, Apache-2.0,
  ISC or similar) for commercial use.
- Every new feature is off by default; no existing chart may change.

## Options considered

| Option | Licence | What it would give | Assessment |
|---|---|---|---|
| three.js (`three`) | MIT | Full 3-D engine, WebGL/WebGPU renderers; an add-on `SVGRenderer` writes DOM SVG | Renders itself instead of feeding our scene graph (WebGL output cannot become vector PDF / PPTX shapes; the add-on SVG renderer needs a DOM and sorts faces by centroid only). ~600 KB of code for ~10 matrix operations. **Rejected.** |
| Zdog | MIT | Small "pseudo-3D" engine drawing to Canvas or SVG | Draws to its own Canvas / SVG targets with its own shape model; no perspective; no access to the projected polygons without re-implementing its renderer. **Rejected.** |
| d3-3d | BSD-3-Clause | d3 helper projecting points, lines, planes and cubes, with centroid sorting | Orthographic only (no perspective, no oblique right-angle axes); centroid sorting fails for adjacent faces (stacked areas, ribbons); thin maintenance. Close to a charting helper. **Rejected.** |
| gl-matrix | MIT | Vector / matrix maths (`mat4.perspective`, `mat4.rotate…`, `vec3`) | Commercially fine and small. But we need only a 3 × 3 rotation, a dot / cross product and a perspective divide; it defaults to `Float32Array` (single precision → coordinates drift from the 2-decimal snapshot rounding unless the global `glMatrix.setMatrixArrayType(Array)` is changed, which is process-wide mutable state). It provides none of the hard parts: fitting into a pixel box, the oblique projection, back-face culling, shading and the painter's order. **Not needed.** |
| math.gl (`@math.gl/core`) | MIT | Same as gl-matrix with classes | Same assessment, larger. **Not needed.** |
| isomer | MIT | Isometric projection of prisms and pyramids | Isometric only, draws to its own canvas. **Rejected.** |
| **In-house** | (ours) | `geometry/projection3d.ts` (~500 lines) + `families/three-d.ts` | Plain `number` arithmetic, deterministic, unit-tested; output is ordinary scene marks. **Chosen.** |

No dependency is added, so there is no `docs/THIRD_PARTY.md` entry for this feature.

## Decision

1. **Separate chart types** `column3d`, `bar3d`, `line3d`, `area3d`, `pie3d`, `doughnut3d` (plugins with
   `coordinates: 'none'`), registered after the families. Their options live in `ChartSpec.options.threeD`
   (`ThreeDOptions` in `packages/contracts/src/chart/three-d.ts`, JSON Schema `schema-three-d.ts`). Existing types are
   untouched; the oblique depth style of `column` stays.
2. **Camera** (`createCamera`): view rotation `R = Rx(Y rotation) · Ry(X rotation)` (Excel's "X Rotation" turns about
   the vertical axis, "Y Rotation" is the elevation). Perspective is a field of view θ: the camera sits at
   `r / sin(θ/2)` from the model centre (r = bounding-sphere radius), so no point can cross the camera even at 120°;
   θ = 0 is a parallel projection. **Right-angle axes** use an oblique projection `(x + kx·z, y + ky·z)` where
   `(kx, ky)` is the projection of the rotated depth axis, so the front plane stays undistorted. The projection of
   the model's fit points is scaled and centred into the plot box (minus label reserves).
3. **World model**: category extent = 100 (the "base" of depth % and height %), depth rows (one per series for the
   depth-axis variants), value axis built with the 2-D nice rules and mapped to world height. Height % unset =
   autoscale (projection aspect matches the plot, at least 60 % of a 2-D chart's proportions).
4. **Solids**: every column, bar, ribbon segment and area segment is a **convex** solid (box / loft for the six
   shapes; ribbons and areas are split into half-segment prisms per data point, so each point owns its piece).
   Faces get outward normals; back faces are culled; faces are shaded with a fixed light (Lambert term relative to
   the front face, which keeps the series colour; d3-color brighter / darker).
5. **Painter's algorithm**: for every pair of solids whose projections overlap, a separating plane decides the order
   (an axis-aligned plane between their bounds, else a face plane of one solid with the other entirely outside); the
   solid on the viewer's side is painted later. The constraint graph is sorted topologically, taking the farthest
   ready solid first (deterministic tie-breaks; cycles, impossible for disjoint convex solids on a grid, fall back to
   depth). Faces of one convex solid never overlap, so they need no order. Interior faces between pieces of the same
   series are dropped and every face gets a 0.5 px hairline of its own colour, so anti-aliasing leaves no seams.
   Pies: wall segments are sorted by depth and the caps drawn last (a cap lies on the extreme plane facing the
   viewer, so no wall can cover it).
6. **Scene structure**: back planes (floor, back and side walls, value gridlines) → one silhouette per data point
   (convex hull of its pieces; focusable, labelled, carries the datum; grouped by series for the accessible mark list
   and keyboard order; fully covered by its own faces) → all faces in painter's order (each with the point's datum, so
   hit-testing returns the front-most solid) → axis labels at projected anchors. Data labels go through the compiler's
   label placement at projected anchor points (pies place their own, best fit inside the projected top face).

## Consequences

- SVG, Canvas, PNG, vector PDF, native PowerPoint shapes, tooltips, selection, keyboard navigation and the data-table
  view work unchanged for the 3-D types (tests in `packages/chart-engine/test/three-d.test.ts` and
  `packages/export/test/three-d.test.ts`; visual baselines `family-*3d*`).
- Not available on the 3-D types (they are `coordinates: 'none'`): secondary axes, trendlines, error bars, reference
  lines / bands, annotations, the data table under the plot, zoom / brush / crosshair, combos with 2-D series, log or
  reversed value axes. Bevels, materials and lighting presets (FO-46) are not rendered.
- Curved surfaces are tessellated (24 segments per cylinder / cone, ≤ 3° per pie wall segment), which raises the mark
  count of cylinder charts (~15 marks per column); all gallery charts compile in well under 20 ms.
