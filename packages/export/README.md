# @chartmaker/export

PNG, SVG, PDF, PPTX and XLSX exports, produced in the browser from the chart engine's scene graph (the same
`Scene` the screen shows), offline (fonts are bundled, nothing is fetched from a CDN), with provenance in every
file. Library choices, versions and pitfalls follow `docs/research/E-export-formats.md`.

| Format | Library | Runs in | Entry |
|---|---|---|---|
| SVG | own serialiser (chart-engine `renderSvgString`) + `fontkit@3.0.0` for outlines | Node, worker, browser | `exportSvg(scene, opts)` |
| PNG 1×/2×/3× | chart-engine Canvas renderer | worker (`OffscreenCanvas`) or main thread | `exportPng(scene, opts)` / `exportPngBytes` |
| PDF (vector, multi-page) | `jspdf@4.2.1` + `svg2pdf.js@2.9.0`, static Inter TTFs | main thread when the report has charts; Node/worker otherwise | `exportPdf(report, meta, opts)` |
| PPTX | `pptxgenjs@4.0.1` (+ `jszip@3.10.2` for custom properties) | worker or main thread (image mode needs a rasteriser: browser) | `exportPptx(input)` |
| XLSX | `exceljs@4.4.0` (+ `jszip`) | Node, worker, browser | `exportXlsx(input)` |

Workspace overrides (root `pnpm-workspace.yaml`): `image-size ^2.0.3` (pptxgenjs) and `uuid ^11.1.1` (exceljs) clear
the advisories research E found.

**Lazy loading.** `src/index.ts` only holds thin wrappers; each format is an `import()` chunk, so jsPDF, svg2pdf,
PptxGenJS, ExcelJS and fontkit never enter the app's initial bundle. The entry chunk is ≈ 2 KB minified (esbuild,
chart-engine external; asserted < 40 KB in `test/fonts-bundle.test.ts`). Lazy chunks (min / gzip): ExcelJS
924 / 265 KB, jsPDF ≈ 400 / 130 KB, svg2pdf 86 / 25 KB, fontkit 373 / 152 KB, PptxGenJS 268 / 94 KB, JSZip 96 / 29 KB.

## Provenance (`ExportMeta`)

```ts
interface ExportMeta {
  datasetName: string; dataDate: string /* YYYY-MM-DD */; filters: string[]; appVersion: string;
  reportWeek?: string; exportedAt?: string /* ISO, passed in — exporters never read the clock */;
  title?: string; author?: string;
}
```

| Format | Where the dataset name, data date, filters and app version go |
|---|---|
| SVG | `<metadata><cm:provenance xmlns:cm="urn:chartmaker:export:1">…` + appended to `<desc>` |
| PNG | `tEXt` (Latin-1) / `iTXt` (UTF-8) chunks: `Title`, `Software`, `Source`, `Dataset`, `DataDate`, `Filters`, `AppVersion`, `ReportWeek`, `ExportedAt`, `Description`; `pHYs` = 96 × scale dpi |
| PDF | Info (Title, Subject, Author, Keywords `dataset=…; dataDate=…; filters=…; app=…`, Creator), XMP packet (Dublin Core + `cm:` elements), page footer on every page (`DEFAULT_FOOTER` when the layout defines none) |
| PPTX | core properties, custom properties (`docProps/custom.xml`), footer text box, slide notes |
| XLSX | core properties, custom properties, "Export info" sheet |

Helpers: `provenanceLine`, `provenanceRecord`, `provenanceKeywords`, `substituteFields(template, meta, {page, pages})`
for `{dataDate} {reportWeek} {page} {pages} {datasetName} {filters} {appVersion}`.

## API

### SVG
```ts
const svg = await exportSvg(scene, { meta, text: 'embed' | 'outline' | 'system', background: 'theme' | 'transparent' | '#fff', title, description });
```
* `embed` (default): base64 WOFF2 `@font-face` for only the Inter subsets the text needs (Latin ≈ 64 KB; Latin-ext,
  Greek, Cyrillic, Latin italic added on demand), `format('woff2')`, kerning/ligatures off.
* `outline`: every text mark becomes glyph paths (fontkit, static TTFs, glyphs placed at the engine's measured
  advances; rotated text → rotated group); the string stays in `aria-label`. For PowerPoint/Word/Illustrator.
* No `<foreignObject>`, CSS classes or external references; deterministic output.

### PNG
```ts
const blob = await exportPng(scene, { scale: 1 | 2 | 3, background: 'transparent' | 'theme' | '#hex', meta });
```
Fonts are registered from bundled bytes with `FontFace` on `document.fonts` / `self.fonts`; pattern fills are drawn
from tiles. The scale is clamped so no side exceeds 16,384 px (`effectiveScale`).

### PDF
```ts
const bytes = await exportPdf({ layout /* ReportLayoutBody */, title, pages: [{ orientation?, items: [
  { kind: 'chart', cell: { x, y, w, h } /* grid units */, title?, scene },
  { kind: 'table', box: { x, y, width, height } /* pt, page coords */, columns: [{ label, align, weight }], rows },
  { kind: 'kpi', cell, label, value, delta?, tone?, caption? },
  { kind: 'text', cell, text /* {fields} substituted */, variant: 'heading' | 'subheading' | 'body' | 'caption', align },
] }] }, meta);
```
* Page sizes Letter / A4 / A3 / Tabloid (11 × 17 in), portrait or landscape (per page override), margins and grid
  gutter in mm, header/footer bands with three slots and `showOnFirstPage`.
* **Same layout boxes as the preview:** `pageGeometry(layout, pageIndex)` returns page, content, header, footer and
  grid boxes in pt; `gridBox(geom, span)` / `reportItemBox(layout, page, span)` give an item's box. The app preview
  should render with these (scale pt → px with `PX_PER_PT`) and compile chart scenes at the item box size ×
  `PX_PER_PT`, so type sizes are identical on screen and on paper. Charts are fitted (aspect kept, centred).
* Charts go through `pdfSafeSvg(scene)` → svg2pdf. That profile avoids svg2pdf's known faults: translucent gradient
  stops are pre-blended against the chart background, group opacity is pushed down to leaf `fill-/stroke-opacity`,
  `rgba()` becomes hex + opacity, no `<style>`, no `letter-spacing`, no `dominant-baseline` (alphabetic baselines
  only), `font-family="Inter"` with weights snapped to the embedded instances.
* Inter 400/500/600/700 and italic 400/700 TTFs are registered as `addFont(file, 'Inter', 'normal'|'italic', weight)`
  (subset on output; `FontFile2` + `ToUnicode`, so text is selectable and extractable).

### PPTX
```ts
const { bytes, slides } = await exportPptx({
  meta, mode: 'image' | 'native', imageScale: 3, title,
  slides: [{ title, notes, scene } | { title, notes, image: { data, width, height } } | { notes, reportPage: { report, pageIndex } }],
  rasterize?: (scene, scale) => Promise<Uint8Array>,   // default: exportPngBytes (browser/worker)
});
// slides[i] = { content, nativeCharts, imageCharts, fallbacks: ['chart cols: image instead of native shapes – 3 gradient fill(s)'] }
```
* Chart slides: 16:9 (13.333 × 7.5 in), title, chart fitted below, provenance footer, notes (+ export notes and
  provenance). Report-page slides: the deck takes the page size when every slide is a report page; items are placed
  with the same `pageGeometry` boxes (charts as images or native shapes, text/KPIs as text boxes, tables as native
  tables).
* `native`: rect/roundRect, line (with flips), ellipse, text boxes (`Inter`, no wrap, rotation about the anchor) and
  `custGeom` free-form paths (M/L/C/Q/Z; arcs already cubic) with solid fills and transparency. `nativeSupport(scene)`
  decides per chart; `sceneToNativeOps` is the pure mapping (testable without PptxGenJS).

### XLSX
```ts
const bytes = await exportXlsx({
  data /* ExportRowsResult */, columns?: [{ name, label, type, unit, numFmt, width }],
  pivots?: (QueryResult | { title, result })[], checks?: CheckResult[], checkNames?, scenario?: ScenarioResult, meta,
});
```
Sheets: `Data` (tidy filtered rows), one sheet per pivot (headers from field labels / pivot values, null masks and
NaN → blank), `Check register` (one row per finding: check, status, severity, entity, message, hours, values,
thresholds, `file › sheet!A1` source references; checks without findings get a status row), `Scenario summary`,
`Scenario quarters`, `Scenario demand`, `Scenario plan`, `Scenario capacity cases`, `Scenario trades`,
`Scenario bottlenecks`, `Scenario teams to watch`, `Scenario data checks`, and `Export info`.
Every table sheet: bold white-on-blue header, frozen header row (first column too on pivots/registers/scenario
tables), autofilter, widths from content (8–60 chars). Number formats from `unit` (hours/hours-per-week `#,##0.0`,
ratio `0.00`, percent/fraction `0.0%`, count `#,##0`, dates `yyyy-mm-dd`) or name heuristics; ISO dates and epoch
ms become Excel serials (no time-zone shift); team codes stay text.

### Fonts
`assets/fonts/` holds Inter 4.001 (OFL-1.1, `OFL.txt`): static TTFs from `@expo-google-fonts/inter@0.4.2`
(400/500/600/700, italic 400/700) and variable WOFF2 subsets from `@fontsource-variable/inter@5.3.0` (latin,
latin-ext, greek, cyrillic, latin italic). A test asserts they are byte-identical to the pinned packages and that
advances equal the chart engine's metric table (e.g. "Planned vs Actual W53" @ 13 px = 142.124 px). They are
referenced with `new URL(…, import.meta.url)` (Vite emits them as assets; Node reads them from disk) and loaded only
when a format needs them. Hosts that serve fonts elsewhere call `setFontAssetLoader(name => bytes)`.

## Verify (reopen exports)

`@chartmaker/export/verify` (test code only; not part of the app bundle), shared with the app's e2e tests:

* `verifyPdf(bytes)` → `{ pageCount, pages: [{ width, height, text }], info, xmp, text }` (pdf.js legacy build,
  Node ≥ 22.13 or browser)
* `verifyPptx(bytes)` → `{ slideCount, slideTexts, notes, custGeomCounts, pictureCounts, core, customProps, slideSize }`
* `verifyXlsx(bytes)` → `{ sheets: [{ name, rowCount, columnCount, header, frozen, autoFilter, numFmts, widths }], core, customProps, values(sheet) }`
* `verifyPng(bytes | Blob)` → `{ width, height, hasAlpha, pixelsPerMetre, text, chunkTypes }`
* `verifySvg(svg)` → well-formedness (strict mini XML parser `parseXml`), `{ width, height, title, desc, provenance, embeddedFonts, textElements, pathElements, texts }`

## Tests

`pnpm vitest run --project export` — Node suites (SVG, PNG chunks, PDF without charts, PPTX with a stub rasteriser,
XLSX with a real `runScenario` result from `fixtures/rebalance`, fonts, lazy chunks) plus a Chromium suite
(`test/browser.test.ts`): Playwright loads an esbuild bundle of the package through `page.route` and runs PNG at
1/2/3× (transparent/theme/custom backgrounds, decoded pixels, worker export), vector PDF with svg2pdf (page sizes,
extracted chart text, no raster images, embedded fonts), PPTX native + image fallback, XLSX and SVG in the browser.
The browser suite is skipped with a message when Playwright cannot be loaded. For a visual check,
`DUMP_DIR=/tmp/x pnpm vitest run --project export test/visual-dump.test.ts` writes sample PNG/PDF/PPTX/SVG files.

## Limitations (copy into VERIFICATION.md)

* **PDF with charts needs a browser main thread**: svg2pdf.js renders DOM `SVGElement`s (a worker or Node throws
  "PDF export of charts needs a DOM"). Reports without charts export anywhere.
* **PDF fidelity vs screen**: drop shadows are omitted (svg2pdf has no filters); translucent gradient stops are
  pre-blended against the chart background (exact over an opaque background, approximate over a transparent one);
  text weights snap to 400/500/600/700 (italic 400/700); tabular figures (`tabularNumbers`, opt-in) render with
  proportional digits (jsPDF applies no OpenType features); characters missing from Inter render as `.notdef`;
  `ImageMark`s pass through as `<image>` (PNG/JPEG data URLs only).
* **PNG**: `ImageMark`s are not drawn (the Canvas renderer leaves images to the host); sides are clamped to 16,384 px.
* **SVG**: embedded fonts are ignored by PowerPoint, Word and Illustrator — use `text: 'outline'`; outlined text is
  not selectable (strings stay in `aria-label` and `<desc>`). Fonts are subset per Unicode block, not per glyph.
* **PPTX native shapes**: solid fills + transparency only. Charts using **gradients, patterns, or marks that rely on
  clipping** (geometry outside their clip rectangle, e.g. zoomed views) are exported **as an image** instead, recorded
  in `slides[i].fallbacks` and the slide notes. Drop shadows are omitted (noted). `fill-rule: evenodd` is not
  represented; dash patterns map to the nearest preset (sysDot/sysDash/dash/lgDash/dashDot). Text boxes use the
  `Inter` font face, which PPTX cannot embed: on machines without Inter PowerPoint substitutes a font and widths
  shift. Text placement is approximate (baseline from Inter's ascent, box padding off, wrap off). Charts are shapes,
  not Office chart objects (no "Edit data").
* **PPTX image mode / native fallback** needs a rasteriser: the default (`exportPngBytes`) needs a browser or worker;
  in Node pass `rasterize`.
* **PPTX report pages**: tables are native tables whose row heights PowerPoint may grow; rows beyond the box capacity
  are summarised as "… n more rows" (same as the PDF).
* **XLSX**: pivots are exported "as shown" as values (no Excel PivotTable objects or formulas); number formats come
  from units or name heuristics when no column metadata is given; cell text is capped at 32,767 characters; sheet
  names are sanitised (≤ 31 chars, `[]:*?/\` removed, de-duplicated).
* **Bundle**: the fonts (≈ 2.3 MB of TTF/WOFF2 assets) are loaded lazily — only the SVG/PNG subsets needed, and the
  TTFs only for PDF export and SVG outlining.
