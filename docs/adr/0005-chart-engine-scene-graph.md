# ADR-0005: Own chart engine with a typed scene graph as the single source for screen and exports

Status: accepted (2026-11-30)

Decision: charts are declarative `ChartSpec` JSON (versioned, JSON-Schema-validated, bound to semantic field names).
The engine compiles a spec + data to a `Scene` (groups, rects, paths, lines, text, images; gradients, patterns, clip
paths, all with stable ids). SVG and Canvas2D renderers and all exporters consume the same `Scene`. Only d3 math
modules are used (scales, shapes' path generators, arrays, formats, time, interpolate, color). Text is measured with
bundled font metrics (deterministic in Node and browsers). Renderer is auto (SVG < 5,000 marks, otherwise Canvas).
