# Research E: export formats, fonts, text measurement and workbook I/O

Status: research complete, 2026-11-30. Author: research agent E.
Scope: spec §5 (allowed libraries, offline, worker), §7.1 (one scene graph, real fonts, deterministic), §12 (exports),
§13 (how to verify exports).

**Method.** Every claim marked ✅ was run in a scratch directory: Node 22.23.5, Playwright 1.63.0, headless Chromium
158.0.8127.36, a 4-core Xeon at 2.1 GHz. Nothing was installed into the repo. Versions are from `npm view` on
2026-11-30. Bundle sizes come from `esbuild --bundle --minify --platform=browser` (gzip −9). They are indicative,
because Vite output will be close but not identical. No cell values from `sample-data/` appear here: the benchmark
scripts printed only timings, memory, counts and value *shapes*.

> **⚠ Conflict with ADR-0002 (ExcelJS for reading).** These benchmarks found two problems with ExcelJS as the
> **reader**. (1) ExcelJS 4.4.0 **drops cached formula results that equal 0**. In the PvA workbook, 5,848 formula cells
> whose `<v>0</v>` is present come back as `{formula}` with no `result`, so they look the same as the 3,290 formula
> cells that really have no cached value. The workaround is to read `cell.model.result`, not `cell.value.result`
> (✅ verified, §5.4). (2) ExcelJS is **2.3× slower**. Parsing PvA and P6 in parallel workers takes ≈ 4.7 s with
> ExcelJS and ≈ 2.0 s with SheetJS 0.20.3, so ExcelJS misses the §5 budget of 3 s. Recommendation: amend ADR-0002 to
> **SheetJS CE 0.20.3 for reading** (behind the existing `WorkbookReader` interface) and **ExcelJS for writing**. If
> SheetJS cannot be sourced acceptably, keep ExcelJS for reading with the `model.result` workaround and accept the
> budget miss. See §5.

---

## 0. Library facts (npm, 2026-11-30)

| Package | Version | Licence | Last publish | min / gzip (browser bundle) | Runs in Web Worker | Notes |
|---|---|---|---|---|---|---|
| `jspdf` | 4.2.1 | MIT | 2026-03-17 | 494 KB / 155 KB (core + svg2pdf; html2canvas, dompurify and canvg become lazy chunks) | yes, but svg2pdf needs DOM | deps: fflate, fast-png, @babel/runtime |
| `svg2pdf.js` | 2.9.0 | MIT | 2026-10-29 | (in the line above) | **no** (needs a DOM `SVGElement`) | peer `jspdf ^2‖^3‖^4` |
| `pdf-lib` | 1.17.1 | MIT | **2022-05** (unmaintained) | 421 / 175 KB | yes | `@pdf-lib/fontkit` 1.1.1 (2022) |
| `pptxgenjs` | 4.0.1 | MIT | 2025-06-26 | 365 / 123 KB | ✅ yes | dep `image-size` has a high advisory; fix with an override, §4.6 |
| `exceljs` | 4.4.0 (4.4.1-prerelease.0 in 2024-12) | MIT | 2023-10 (latest stable) | 924 / 263 KB | ✅ yes | dep `uuid@8` has a moderate advisory; fix with an override, §5.6 |
| `xlsx` (npm) | **0.18.5** | Apache-2.0 | 2022-03-24 | 422 / 138 KB | ✅ yes | **npm audit: 2 high** (prototype pollution GHSA-4r6h-8v6p-xvw6; ReDoS GHSA-5pgg-2g8v-p4x9), no fix on npm |
| SheetJS CE official | 0.20.3 | Apache-2.0 | (cdn.sheetjs.com, **blocked here**: proxy 403) | 491 / 158 KB | ✅ yes | advisories fixed in 0.19.3 and 0.20.2 |
| `@e965/xlsx` | 0.20.3 | Apache-2.0 | 2024-07 | as above | ✅ | third-party republish of CE 0.20.3, `integrity sha512-703RN/3OdsRD5mtse2HBX7Um7xwaP9tlswEG6svOtjqokXoX7rJdQj7DyabD2I+xk22RgaIIU+R6BHgkpZGB/w==` |
| `fontkit` | 3.0.0 | MIT | 2026-11-11 | 376 / 152 KB | ✅ | reads TTF/OTF/WOFF/**WOFF2** and variable fonts |
| `opentype.js` | 2.0.0 | MIT | 2026-05-06 | 240 / 66 KB | yes | **fails on Inter 4** (see §1.3); no WOFF2 without an external decompressor |
| `harfbuzzjs` | 1.6.4 | MIT | 2026-10-22 | 32 KB JS + 444 KB wasm (179 KB gz) | yes | exact HarfBuzz shaping; **dev/test only** for us |
| `pdfjs-dist` | 6.5.438 | Apache-2.0 | 2026-11-01 | (test only) | n/a | `engines: node >=22.13 ‖ >=24`; the legacy build works in Node |
| `jszip` | 3.10.2 | MIT/GPL-3 dual | 2026-09 | 96 / 29 KB | ✅ | already a dependency of pptxgenjs and exceljs |
| `fflate` | 0.8.3 | MIT | 2026-07 | – | ✅ | already a dependency of jspdf and fontkit |
| `@fontsource-variable/inter` | 5.3.0 | OFL-1.1 | 2026-07-19 | – | – | Inter **4.001**, WOFF2 only |
| `@fontsource/inter` | 5.3.0 | OFL-1.1 | 2026-07-19 | – | – | static WOFF2 and WOFF, **no TTF** |
| `@expo-google-fonts/inter` | 0.4.2 | MIT (code) AND OFL-1.1 (fonts) | – | – | – | **static TTFs**, Inter 4.001, 2,926 glyphs |
| `inter-ui` | 4.1.1 | OFL-1.1 | – | – | – | WOFF2 only (static and variable, opsz+wght) |

---

## 1. SVG export

### 1.1 Approach (recommended)
Serialise the **scene graph directly to an SVG string**, not `outerHTML` of the live DOM. This needs no DOM, so it runs
in a worker or in Node tests, and the output is deterministic. Rules for the serialiser:

* Fixed attribute order and numbers rounded to 2 decimals (`-0` → `0`). Ids come from the scene graph (stable ids,
  §7.1) and get a document prefix (`cm-…`), so two charts pasted into one HTML page do not collide.
* `xmlns`, `width`, `height`, `viewBox`, `role="img"`, `<title>` and `<desc>` (accessible summary, §7.6), and a
  `<metadata>` block carrying dataset, data date, filters and app version (§12). Escape `& < > "` in text and attributes.
* Paint servers (gradients, patterns, clip paths) go in `<defs>`. Use presentation attributes only: **no CSS classes and no
  external references**. The only `<style>` is the font block below.
* Every chart `<text>` gets `font-kerning:none; font-variant-ligatures:none`, so the measured width equals the rendered
  width (see §7). ✅ In Chrome, `getComputedTextLength()` then equals the advance-table width within 0.005 px. The
  `font-kerning="none"` *attribute* does nothing: it is not an SVG presentation attribute, so it must be CSS.
* Vertical text alignment is resolved in layout and written as an explicit alphabetic-baseline `y`. **Never emit
  `dominant-baseline`, because svg2pdf handles it inconsistently (§3.4).**

✅ Sketch, tested: well-formed per `xmllint`, renders in Chromium. Full scratch version at
`scratchpad/E/exp/serialize.mjs`.

```ts
const num = (n: number) => { const r = Math.round(n * 100) / 100; return Object.is(r, -0) ? '0' : String(r); };
const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const attrs = (o: Record<string, string | number | undefined>) =>
  Object.entries(o).filter(([, v]) => v !== undefined && v !== '')
    .map(([k, v]) => ` ${k}="${typeof v === 'number' ? num(v) : esc(v)}"`).join('');
const paint = (p: Paint | null) => (p == null ? 'none' : typeof p === 'string' ? p : `url(#${p.ref})`);

function mark(n: SceneNode): string {
  switch (n.type) {
    case 'group': return `<g${attrs({ id: n.id, transform: n.transform, opacity: n.opacity,
                             'clip-path': n.clip && `url(#${n.clip})` })}>${n.children.map(mark).join('')}</g>`;
    case 'rect':  return `<rect${attrs({ id: n.id, x: n.x, y: n.y, width: n.w, height: n.h, rx: n.rx,
                             fill: paint(n.fill), 'fill-opacity': n.fillOpacity, stroke: n.stroke && paint(n.stroke),
                             'stroke-width': n.strokeWidth })}/>`;
    case 'path':  return `<path${attrs({ id: n.id, d: n.d, fill: paint(n.fill), stroke: n.stroke && paint(n.stroke),
                             'stroke-width': n.strokeWidth, 'stroke-dasharray': n.dash?.map(num).join(' '),
                             'stroke-linejoin': n.join, 'stroke-linecap': n.cap })}/>`;
    case 'text':  return `<text${attrs({ id: n.id, x: n.x, y: n.y /* alphabetic baseline */, 'text-anchor': n.anchor,
                             transform: n.transform, 'font-family': n.font.family, 'font-size': n.font.size,
                             'font-weight': n.font.weight, fill: paint(n.fill) })}>${esc(n.text)}</text>`;
  }
}
export function toSvg(scene: Scene, o: { fontCss?: string; title?: string; desc?: string; background?: string }) {
  return `<?xml version="1.0" encoding="UTF-8"?>\n<svg xmlns="http://www.w3.org/2000/svg" version="1.1"` +
    `${attrs({ width: scene.width, height: scene.height, viewBox: `0 0 ${num(scene.width)} ${num(scene.height)}`, role: 'img' })}>` +
    (o.title ? `<title>${esc(o.title)}</title>` : '') + (o.desc ? `<desc>${esc(o.desc)}</desc>` : '') +
    `<metadata>${esc(JSON.stringify(scene.exportMeta))}</metadata>` +
    `<defs><style>${o.fontCss ?? ''}text{font-kerning:none;font-variant-ligatures:none}</style>${scene.defs.map(def).join('')}</defs>` +
    (o.background ? `<rect width="100%" height="100%" fill="${esc(o.background)}"/>` : '') +
    scene.root.map(mark).join('') + `</svg>`;
}
```

### 1.2 Fonts: embed WOFF2 (default)
Add a base64 `@font-face` in `<defs><style>`:
`@font-face{font-family:'Inter';src:url(data:font/woff2;base64,…) format('woff2');font-weight:100 900}`.

* ✅ Inside an SVG loaded as an image (`<img>` or `Image()` in a canvas), the **embedded data-URI font is used**. An
  external `url(...)` font is **ignored** (no network fetch from SVG-as-image), so embedding is mandatory for
  standalone files.
* Size: the Latin variable subset `inter-latin-wght-normal.woff2` is 48 KB, about 64 KB as base64. It covers U+0000–00FF,
  U+2000–206F (– — · …), U+2212 (−), U+20AC (€) and a few more. It does **not** cover Greek (Δ), arrows (U+2190 block
  except ↑ and ↓) or Latin Extended. Choose the fontsource subset files (`latin`, `latin-ext`, `greek`, …) whose
  `unicode-range` covers the characters actually used in the scene, as listed in `wght.css`. The full variable set of
  7 subsets is 224 KB.
* Use `format('woff2')`. fontsource's own CSS says `woff2-variations`, which browsers accept, but non-browser SVG
  consumers may not.
* Where embedded fonts work: browsers, Inkscape and most viewers. **PowerPoint, Word, Illustrator and many design tools
  ignore `@font-face` in SVG** and substitute a system font. For those, offer the outlined variant.

### 1.3 Fonts: outline text to paths (fallback, "Outlined text" option)
* **fontkit 3.0.0** (MIT) ✅ works in the browser and in a worker: esbuild browser build 376 KB / 152 KB gz (it bundles
  the `brotli` JS decoder for WOFF2). It reads the bundled WOFF2 directly, supports variable instances
  (`font.getVariation({ wght: 600 })`), and gives `glyph.path.toSVG()`. ✅ The outlined rendering is within 0.15 % of
  embedded-font ink coverage and visually identical (scratch `out/compare.png`).
* **opentype.js 2.0.0 is not usable with Inter 4.** ✅ `parse()` succeeds on the TTF, but `getPath()` and
  `getAdvanceWidth()` throw `lookupType: 6 - substFormat: 2 is not yet supported`, and WOFF2 throws "WOFF2 require an
  external decompressor library". Only manual `charToGlyph` with no shaping works.
* `harfbuzzjs` can also produce outlines (`font.glyphToPath`) and subsets (`harfbuzz-subset.wasm`, 683 KB). It is not
  worth shipping WASM for this.

```ts
import { create } from 'fontkit';
const font = create(new Uint8Array(woff2Bytes)).getVariation({ wght: 600 });  // cache per weight
function textToPath(t: TextMark): string {
  // Kerning and ligatures are off in our text model, so glyph-by-glyph advances match layout (§7).
  const s = t.font.size / font.unitsPerEm; let x = t.x - anchorOffset(t); let d = '';
  for (const g of font.glyphsForString(t.text)) { d += g.path.scale(s, -s).translate(x, t.y).toSVG(); x += g.advanceWidth * s; }
  return d;   // emit <path d=… fill=…> and keep the text in <title> or aria-label for accessibility
}
```
Outlined SVG grows by about 450 bytes per glyph and the text is no longer selectable, so keep the strings in `<desc>`.

**Recommendation:** default = **embedded WOFF2 subset(s)**; option "Outline text (for Office/Illustrator)" =
fontkit outlines. fontkit is lazy-loaded only when that option is chosen.

---

## 2. PNG at 1×/2×/3×

### 2.1 Recommended: re-render the scene graph with the Canvas2D renderer
* The Canvas renderer exists anyway (§7.1: Canvas above about 5k marks), so PNG export = `OffscreenCanvas(w·k, h·k)`,
  `ctx.scale(k,k)`, run the same renderer, then `convertToBlob({type:'image/png'})`. This runs in the worker: no DOM,
  no taint, no foreignObject.
* ✅ Fonts in a worker: `const ff = new FontFace('Inter', arrayBuffer, {weight:'100 900'}); await ff.load();
  self.fonts.add(ff);` (`self.fonts` exists in Chromium workers). On the main thread use `document.fonts.add` and
  `await document.fonts.ready`. Check with `document.fonts.check('600 12px Inter')`.
  Load from an **ArrayBuffer** (bundled asset, `fetch` of a same-origin Vite URL). That avoids CSS font-loading
  races and works offline.
* ✅ Canvas output and SVG→Image output for the same text are pixel-identical in ink count (6,730 vs 6,730 px).
* Transparent background: just do not paint one (the canvas is cleared to transparent black). Theme background:
  `fillRect` with the theme token before drawing. Note that `toBlob` stores un-premultiplied RGBA, so semi-transparent
  edges over transparency look right in viewers.
* Set `ctx.fontKerning = 'none'` **and** `ctx.textRendering = 'optimizeSpeed'` (§7). Without the second, Inter's `calt`
  still turns `->` into an arrow and changes widths.
* Limits: Chromium caps a canvas at 16,384 px per side and about 268 MP. A 3× export of a 4,000 px dashboard (12,000 px)
  fits. Clamp the scale and warn above that.
* Optional: inject a `pHYs` chunk (2× → 144 dpi, 3× → 216 dpi) so Office places the image at its logical size. This is
  about 20 lines with a CRC32 and needs no library.

### 2.2 Alternative: SVG → Image → canvas (fallback, e.g. for DOM-only preview snapshots)
✅ Works, and is not tainted, for both `blob:` and `data:` URLs **as long as the SVG has no `<foreignObject>`**.
✅ `<foreignObject>` loaded from a `blob:` URL taints the canvas (`toDataURL` → `SecurityError`). A `data:` URL did not
taint in Chromium 158, but behaviour differs between browsers, so **never emit foreignObject**. Fonts must be embedded
(§1.2). `img.decode()` before `drawImage`.

```ts
const url = URL.createObjectURL(new Blob([svg], { type: 'image/svg+xml' }));
const img = new Image(); img.src = url; await img.decode();
const c = new OffscreenCanvas(w * k, h * k); c.getContext('2d')!.drawImage(img, 0, 0, w * k, h * k);
const png = await c.convertToBlob({ type: 'image/png' }); URL.revokeObjectURL(url);
```
This is main-thread only (`Image` does not exist in workers; `createImageBitmap` cannot decode SVG blobs in workers in
Chromium).

---

## 3. Vector multi-page PDF

### 3.1 Recommendation: jsPDF 4.2.1 + svg2pdf.js 2.9.0, fed by the scene-graph SVG serialiser
✅ 4 pages (A4 portrait, Letter landscape, A3 landscape, Tabloid) with a vector chart on each (gradient, clip path,
pattern, dash, Inter 400/600/700), header and footer text, metadata: **121 ms**, 128 KB in Chromium. Page sizes
measured by pdf.js: 595.28×841.89, 792×612, 1190.55×841.89, 792×1224 pt.

```ts
import { jsPDF } from 'jspdf'; import 'svg2pdf.js';            // main thread only (svg2pdf needs a DOM SVGElement)
const doc = new jsPDF({ unit: 'pt', format: 'a4', orientation: 'portrait', compress: true, putOnlyUsedFonts: true });
// Fonts: static TTF instances, base64. Register by WEIGHT with style 'normal':
doc.addFileToVFS('Inter-400.ttf', b64_400); doc.addFont('Inter-400.ttf', 'Inter', 'normal', 400); // key "normal"
doc.addFileToVFS('Inter-600.ttf', b64_600); doc.addFont('Inter-600.ttf', 'Inter', 'normal', 600); // key "600normal"
doc.addFileToVFS('Inter-700.ttf', b64_700); doc.addFont('Inter-700.ttf', 'Inter', 'normal', 700); // key "bold"
doc.setDocumentProperties({ title, subject, author: 'Chartmaker', keywords: `dataset=…; dataDate=…; filters=…`, creator: `Chartmaker ${ver}` });
doc.addMetadata(`<cm:dataset>${xmlEsc(ds)}</cm:dataset><cm:appVersion>${ver}</cm:appVersion>`, 'urn:chartmaker:export:1');
for (const [i, p] of pages.entries()) {
  if (i > 0) doc.addPage(p.format /* 'a4'|'letter'|'a3'|'tabloid' */, p.orientation);
  const W = doc.internal.pageSize.getWidth(), H = doc.internal.pageSize.getHeight();
  for (const cell of p.cells) {                       // report layout: one SVG per chart cell
    const el = new DOMParser().parseFromString(toSvg(cell.scene, { /* no fontCss: jsPDF uses its own fonts */ }), 'image/svg+xml').documentElement;
    document.body.appendChild(el);                    // svg2pdf needs it attached for computed styles
    await doc.svg(el, { x: cell.x, y: cell.y, width: cell.w, height: cell.h }); el.remove();
  }
  doc.setFont('Inter', 'normal'); doc.setFontSize(8);
  doc.text(footerText, 36, H - 24); doc.text(`Page ${i + 1} of ${pages.length}`, W - 36, H - 24, { align: 'right' });
}
const bytes = doc.output('arraybuffer');
```

Page formats: jsPDF names `'letter'` (612×792), `'a4'`, `'a3'`, `'tabloid'` (= 11×17 in, 792×1224) and `'ledger'`
(17×11). **Pitfall ✅: `format: [w, h]` with w > h and the default `orientation:'portrait'` silently swaps to h×w.
Always pass `orientation` explicitly.**

### 3.2 Fonts in jsPDF
* Needs **TTF** (no WOFF/WOFF2). Source: `@expo-google-fonts/inter@0.4.2` → `node_modules/@expo-google-fonts/inter/400Regular/Inter_400Regular.ttf`,
  `500Medium/Inter_500Medium.ttf`, `600SemiBold/Inter_600SemiBold.ttf`, `700Bold/Inter_700Bold.ttf` (and the `_Italic`
  variants), about 342 KB each, Inter 4.001, OFL. Bundle them as Vite `?url` assets and fetch them lazily on first PDF
  export. ✅ jsPDF subsets on output: 3 weights × 342 KB TTF → 128 KB PDF in total. ✅ It writes `FontFile2` and
  `ToUnicode`, so text is selectable and extractable (pdf.js returned all strings, including `–`, `·`, `−` and `Δ`).
* **Pitfall ✅: `addFont(file, 'Inter', 'bold', 700)` registers the style key `"boldbold"`**, and then
  `setFont('Inter','bold')` and svg2pdf's `font-weight="700"` fail with "Unable to look up font label". Use
  `addFont(file, 'Inter', 'normal', 700)` (→ `"bold"`) and `addFont(file,'Inter','normal',600)` (→ `"600normal"`, which
  is what svg2pdf asks for with `font-weight="600"`). Assert with `doc.getFontList()`.
* **Variable fonts:** ✅ jsPDF accepts a variable TTF without error but has no `fvar`/`gvar` support, so every weight
  renders as the default instance (wght 400). **Use static instances in PDF.** ✅ Advance widths of the static
  400/500/600/700 TTFs equal the variable font at the same `wght` exactly (HarfBuzz, integer font units), so screen
  layout made with the variable font matches PDF text widths **if the UI only uses weights 400/500/600/700**.
* **jsPDF does no kerning or shaping** for TTF fonts ✅ (`getTextWidth('AVATAR To Ty Wa')` = 115.597 vs kerned canvas
  109.123). This is why the whole engine turns kerning and ligatures off (§7). Then PDF = screen exactly.
* Glyph coverage: the expo TTFs have 2,926 glyphs (Greek, Cyrillic, arrows, maths). A character the font lacks renders
  as .notdef. ✅ With pdf-lib + fontkit subsetting, a missing glyph (Δ in the Latin-only WOFF2) **crashed** with
  `RangeError: Index out of range` in an async callback that cannot be caught. Another reason to use the full TTF.

### 3.3 Metadata (§12: dataset, data date, filters, app version)
* jsPDF Info dictionary: only `title, subject, author, keywords, creator` (+ Producer "jsPDF 4.2.1", CreationDate);
  `setDocumentProperties` silently drops other keys. ✅ Non-ASCII titles survive (pdf.js read "– " back).
* Put the provenance in **three places**: Keywords (`dataset=…; dataDate=…; filters=…; app=…`), XMP via
  `doc.addMetadata(xml, namespaceUri)` ✅, and the **page footer** (always visible, survives printing).
* Optional custom Info keys ✅: post-process with pdf-lib (`PDFDocument.load(bytes)`, then
  `getInfoDict().set(PDFName.of('Dataset'), PDFHexString.fromText('…'))`, `save({useObjectStreams:false})`). This adds
  175 KB gz of pdf-lib to the export chunk. pdf.js 6.5's `getMetadata().info.Custom` came back `{}` for these, so tests
  read them with pdf-lib. **Not needed if Keywords + XMP + footer are accepted.**

### 3.4 svg2pdf fidelity limits found (✅ side-by-side Chrome vs pdf.js render, scratch `out/fidelity-both.png`)
| SVG feature | svg2pdf 2.9.0 result | What the PDF-profile serialiser must do |
|---|---|---|
| `stop-opacity` in gradients | **wrong**: the whole gradient is drawn faded | pre-blend stop colours against the known background, or split into solid + opacity |
| `<g opacity>` (group opacity) | applied **per child**, so overlaps get darker | push opacity down to leaf marks (the engine should avoid group opacity on overlapping marks) |
| `letter-spacing` | ignored | do not use it; if needed, place glyph runs manually |
| `dominant-baseline` (`hanging`, and wrong effect on neighbours) | inconsistent | emit alphabetic baselines only (layout computes offsets from ascent and descent) |
| `text-anchor` middle/end | OK, uses jsPDF widths (unkerned) | OK once kerning is off everywhere |
| linear gradient (opaque stops), clipPath, pattern, dash, linejoin/cap, rx, transform rotate, tspan weight/fill, fill-opacity | ✅ correct | – |

`jsPDF.context2d` (a canvas-like API) was also tried as a vector target ✅: **gradients became solid and `globalAlpha` was
ignored**, so it is not suitable.

### 3.5 pdf-lib (rejected as the primary engine)
`page.drawSvgPath(d, {x, y, scale, color, borderColor, borderWidth, borderDashArray, opacity})` ✅ exists and draws a
single path string. It has no gradients, patterns or clip paths from SVG, and no SVG text; y is flipped relative to SVG
and you must convert colours yourself. You would be writing your own SVG/scene renderer on top of PDF operators. The
package has been unmaintained since 2022. Use pdf-lib only as an optional post-processor (custom Info) and as a test
reader.

### 3.6 Testing PDFs
✅ Node 22 with `pdfjs-dist@6.5.438/legacy/build/pdf.mjs` (no canvas needed for text):
```ts
import { getDocument } from 'pdfjs-dist/legacy/build/pdf.mjs';
const pdf = await getDocument({ data: new Uint8Array(bytes), isEvalSupported: false }).promise;
expect(pdf.numPages).toBe(4);
const { info, metadata } = await pdf.getMetadata();            // info.Title / Subject / Keywords; metadata = XMP
const page = await pdf.getPage(1); const [x0, y0, x1, y1] = page.view;   // size in pt (A4 = 595.28 × 841.89)
const text = (await page.getTextContent()).items.map((i: any) => i.str).join(' ');
expect(text).toContain('Planned vs Actual');
```
Visual regression: render with pdf.js in Playwright (`page.render({canvas, canvasContext, viewport})` from
`pdfjs-dist/build/pdf.mjs` with `GlobalWorkerOptions.workerSrc` set). Note that v6 needs `getDocument({url})` or
`{data}`, not a bare string. Then screenshot-compare against the on-screen SVG preview of the same report page.

---

## 4. PowerPoint: PptxGenJS 4.0.1

✅ Verified in Node and in a **Web Worker** (Chromium); the output opens in python-pptx 1.0.2 and LibreOffice
(rendered to PDF and checked by eye).

### 4.1 Default: charts as high-resolution images
`slide.addImage({ data: 'data:image/png;base64,…', x, y, w, h, altText })`. Use the §2 PNG at 2–3× sized to the
placeholder. Also: `addText` for the title, `slide.addNotes(text)` ✅ (one `notesSlideN.xml` per slide), and a footer
text box with provenance.
SVG images: `addImage({data:'data:image/svg+xml;base64,…'})` writes an `asvg:svgBlip` plus a PNG fallback generated with
DOM `Image` + canvas, so **main thread only**. PowerPoint ignores `@font-face`, so use outlined SVG (§1.3). This is
optional ("vector image" mode, Office 2016+).

### 4.2 "Editable" option: native shapes
* `rect`, `roundRect` (`rectRadius`), `line` (`line:{dashType}`), `ellipse`, text boxes: ✅.
* **Free-form paths ✅:** `slide.addShape(pptx.ShapeType.custGeom, { x, y, w, h, points: [...] })`. Points are in
  inches relative to the shape's top-left, y downwards. Supported: `{x,y}`, `{x,y,moveTo:true}`,
  `{x,y,curve:{type:'cubic',x1,y1,x2,y2}}`, `{…'quadratic'}`, `{…'arc',hR,wR,stAng,swAng}`, `{close:true}`. Area,
  line, shaded-gap polygons and pie arcs can all be mapped (convert SVG `A` arcs to cubics in our path model first).
  ✅ XML contains `<a:custGeom>` and `cubicBezTo`; LibreOffice renders it correctly.
* Fills: **solid colour + `transparency` only** (`ShapeFillProps.type: 'none'|'solid'`). No gradient or pattern fills, so
  map gradients to their mean colour (or fall back to an image for that mark) and patterns to a solid tint. Record the
  approximation in slide notes.
* Native text uses `fontFace:'Inter'`. PPTX cannot embed fonts with pptxgenjs, so on machines without Inter
  PowerPoint substitutes (widths shift). Offer "editable" with a font fallback list, or set fontFace to an Office font,
  and document it.

### 4.3 Native charts (`slide.addChart`) ✅
`pptx.ChartType.line|bar|area|pie|doughnut|scatter|bubble|radar|bar3d` with `labels`/`values` series. This produces
`ppt/charts/chartN.xml` plus an embedded workbook (`ppt/embeddings/*.xlsx`), so users can "Edit data" in PowerPoint.
✅ Line and column charts render in LibreOffice. Use this for chart types that map 1:1 (column/bar clustered/stacked,
line, area, pie/doughnut, scatter, combo via multi-type `addChart([...])`). Charts with no Office equivalent (shaded
gap, Gantt, Sankey, heatmap, small multiples) use custGeom shapes or an image. The exporter should report which mode
each slide got.

### 4.4 Metadata
`pptx.author/company/subject/title/revision` (revision must be an integer string) → `docProps/core.xml` and `app.xml` ✅.
**No custom properties API** (`docProps/custom.xml` is absent). Add them by post-processing with JSZip, using the same
helper as XLSX (§5.5) ✅: the file still opens in python-pptx and LibreOffice.

### 4.5 Testing PPTX ✅
```ts
const zip = await JSZip.loadAsync(bytes); const names = Object.keys(zip.files);
expect(names.filter(n => /^ppt\/slides\/slide\d+\.xml$/.test(n))).toHaveLength(3);
expect(names.filter(n => /^ppt\/notesSlides\/notesSlide\d+\.xml$/.test(n))).toHaveLength(3);
expect(names.filter(n => /^ppt\/charts\/chart\d+\.xml$/.test(n))).toHaveLength(2);       // native-chart mode
expect(await zip.file('ppt/slides/slide2.xml')!.async('string')).toContain('<a:custGeom');
expect(await zip.file('docProps/core.xml')!.async('string')).toMatch(/<dc:title>Planned vs Actual<\/dc:title>/);
```
For CI visual checks, `soffice --headless --convert-to pdf` exists on this image, followed by pdf.js. Treat this as
optional because LibreOffice rendering is not PowerPoint.

### 4.6 Pitfalls
* `pptxgenjs` lists `https` (a stub package) and `image-size@^1` as dependencies; its package.json `browser` field maps
  `fs`, `https`, `image-size` and `os` to `false`, so Vite bundles cleanly ✅. `npm audit` still flags image-size (high,
  DoS in JXL/HEIF/ICNS parsers, which are Node-only paths). ✅ `pnpm.overrides: { "image-size": "^2.0.3" }` (resolves
  2.2.0) clears it and pptxgenjs still works.
* `LAYOUT_WIDE` = 13.333×7.5 in, which matches PowerPoint's default 16:9.

---

## 5. Excel: writing and reading

### 5.1 Writing: ExcelJS 4.4.0 (recommended) ✅
20,000 rows × 7 cols in 1.06 s (Node), 0.93 MB; also verified in a Web Worker. Re-read with openpyxl 3.1.5: frozen
pane `B2`, number formats, bold white header on blue fill, widths, autofilter, core properties, and custom properties
(after the §5.5 post-process).
```ts
const wb = new ExcelJS.Workbook();
Object.assign(wb, { creator: `Chartmaker ${ver}`, title, subject: datasetName, keywords, category: 'Chartmaker export',
                    description: filtersText, company: 'Chartmaker', created: exportDate, modified: exportDate });
const ws = wb.addWorksheet('Data', { views: [{ state: 'frozen', xSplit: 1, ySplit: 1 }] });
ws.columns = [ { header: 'Team', key: 'team', width: 8 },                   // team codes stay strings
  { header: 'Week start', key: 'weekStart', width: 12, style: { numFmt: 'yyyy-mm-dd' } },
  { header: 'Planned', key: 'planned', width: 12, style: { numFmt: '#,##0.0' } },
  { header: 'Ratio', key: 'ratio', width: 9, style: { numFmt: '0.0%' } } ];
ws.addRows(rows);  ws.autoFilter = { from: 'A1', to: 'D1' };
ws.getRow(1).font = { bold: true, color: { argb: 'FFFFFFFF' } };
ws.getRow(1).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF2A6FDB' } };
ws.getCell('H2').value = { error: '#N/A' };                    // write gaps as real #N/A errors if desired
const info = wb.addWorksheet('Export info');                   // provenance sheet (§12)
let bytes = await wb.xlsx.writeBuffer();
bytes = await addCustomProps(bytes, { Dataset, DataDate, Filters, AppVersion });   // §5.5
```
Dates: write JS `Date` objects built with `Date.UTC(...)`. ExcelJS converts them using UTC, so no timezone shift.

**SheetJS CE as a writer is not enough** ✅: CE writes values, `z` number formats, `!cols` widths, `!autofilter` and
`Custprops`, but **no cell styles** (bold or fill silently dropped; Pro feature) and **no frozen panes** (`!freeze`
ignored). The file was also 2.3 MB vs 0.93 MB.

### 5.2 Reading benchmark (✅ PvA workbook: 4.07 MB, 23 sheets, 788,925 `<c>` elements, 23,070 formulas (16,738 shared), 5,137 error cells, 640 merges)

| Library / mode | Node 22 (load + walk), best of 3 | Chromium **Web Worker** (parse + walk, 3 runs) | Peak RSS (Node) | Cells seen |
|---|---|---|---|---|
| ExcelJS 4.4.0 `xlsx.load(buffer)` | 2.6–3.4 s | **3.9–4.2 s** | 459 MB | 744,709 (incl. 1,358 merge "slave" cells) |
| ExcelJS streaming `WorkbookReader` | 2.2 s | not tested | 217 MB | 743,351 (fidelity not evaluated) |
| xlsx 0.18.5 default | 2.7–3.2 s | – | 483 MB | 740,061 |
| xlsx 0.18.5 `dense:true, cellText:false, cellHTML:false, cellNF:false, cellStyles:false` | 1.4–1.8 s | **1.5–1.8 s** | 359 MB | 740,061 |
| SheetJS 0.20.3 default | 3.3–3.7 s | – | 486 MB | 740,061 |
| SheetJS 0.20.3, same fast options (`dense:true` …) | 1.9–2.0 s | **1.8–2.0 s** | 368 MB | 740,061 |

P6 workbook (`Rebalancing Dataset Queries.xlsx`, 3.7 MB, 2 sheets, 646,066 cells): worker 1.27–1.32 s (0.18.5),
1.33–1.51 s (0.20.3) and 2.06–2.36 s (ExcelJS).
**Both files parsed in two parallel workers (the §5 budget scenario), wall clock including fetch:** SheetJS 0.20.3
**1.93–2.10 s** ✅ within the 3 s budget; ExcelJS **4.74–4.79 s** ✗.

The 3,290-cell difference between libraries is formula cells with **no `<v>`**. SheetJS omits them (use
`sheetStubs:true` to get `t:'z'` stubs); ExcelJS returns `{formula}` with no result.

### 5.3 How each library exposes values (shapes only)
**SheetJS** (`dense:true`: `ws['!data'][r][c]` in 0.20, `ws[r][c]` in 0.18):
* number `{t:'n', v}`, string `{t:'s', v}`, boolean `{t:'b', v}`, date (only with `cellDates:true`) `{t:'d', v: Date}`.
* **Formula**: `{t, v: <cached result>, f: 'A1+B1'}`. Shared formulas are **expanded per cell** (each child has its own
  `f`). Array formula: `{…, F: 'A1:A3', D: true}`. ✅ Every one of the 19,780 formulas with `<v>` kept its cached
  value, **including 0**.
* **Error**: `{t:'e', v: <numeric code>}` (+ `w:'#N/A'` when `cellText` is on). Codes: `0x00 #NULL!`, `0x07 #DIV/0!`,
  `0x0F #VALUE!`, `0x17 #REF!`, `0x1D #NAME?`, `0x24 #NUM!`, `0x2A #N/A`, `0x2B #GETTING_DATA`. ✅ PvA: 5,128 ×
  `#N/A` (42), 9 × `#VALUE!` (15). With `cellText:false` (the fast path) map the code yourself.
* Merges: `ws['!merges']` = `[{s:{r,c}, e:{r,c}}]` (640 ✅). The value is only in the top-left cell.
* Comments `c`, hyperlinks `l`, `wb.Workbook.Names`, `wb.Workbook.WBProps.date1904`, `wb.Props`.
* Date detection: leave `cellDates:false` and keep `cellNF:true` (adds `z`; small cost) or read `wb.SSF`/`styles`. Then
  convert serials with our own UTC function (§8). `cellDates:true` builds local-time `Date`s, which is a timezone trap.

**ExcelJS** (`cell.type` = `ExcelJS.ValueType.*`):
* Formula master `{formula, result}`; shared child `{sharedFormula:'D17', result}` (the formula text is **not** expanded;
  call `cell.formula` to translate it); error result `result: {error:'#N/A'}`; literal error cell `{error:'#N/A'}`
  (`ValueType.Error`). Merged slave cells have `type === ValueType.Merge` and **return the master's value**, so
  aggregating naïvely double-counts (1,358 slave cells in PvA). Dates are auto-converted to `Date` when the numFmt is a
  date format (45 cells).
* **Bug ✅ (4.4.0):** `FormulaValue._copyModel` copies fields with `if (value)`, so a cached result of `0`, `false` or
  `''` **disappears from `cell.value`**. In PvA, 5,848 formula cells read back with no result, indistinguishable from
  the 3,290 cells that really have no cached value. **Workaround ✅:** read `cell.model.result`, which keeps `0` (all
  5,848 recovered). Alternatively `pnpm patch exceljs` to use `value !== undefined`.

### 5.4 Recommendation for reading
1. **Preferred: SheetJS CE 0.20.3** in the data-engine worker, with
   `XLSX.read(u8, { type:'array', dense:true, cellText:false, cellHTML:false, cellStyles:false, cellNF:true, cellDates:false })`,
   plus `sheets:[…]` when only some sheets are needed, and **one worker per uploaded file**. It is fastest under the
   advisory-free version, keeps cached zeros, expands shared formulas, and gives typed error codes.
   *Sourcing:* the spec mandates the official `cdn.sheetjs.com/xlsx-0.20.3/xlsx-0.20.3.tgz`, which is blocked here.
   Options, in order: (a) IT downloads the tarball once and it is vendored as `vendor/xlsx-0.20.3.tgz` with
   `"xlsx": "file:vendor/xlsx-0.20.3.tgz"`; (b) interim: pnpm alias `"xlsx": "npm:@e965/xlsx@0.20.3"`, pinned by the
   integrity above. It is a third-party republish with identical version header and file layout, but its byte-identity
   to the official tarball could **not** be verified offline. Record it as a supply-chain assumption and replace it with
   (a) when possible.
   **Do not ship `xlsx@0.18.5`.** It was the fastest in the benchmark, but parsing user uploads with a known
   prototype-pollution bug fails §13.8 ("dependency audit").
2. **Fallback: ExcelJS 4.4.0** (already in ADR-0002) **only with** the `cell.model.result` workaround, skipping
   `ValueType.Merge` cells, and with per-file workers. It does not meet the 3 s budget on this hardware (~4.7 s).

Keep the `WorkbookReader` interface from ADR-0002 so that either can be swapped in. Add a golden test asserting that a
formula cell with cached `0` reads as `0`.

### 5.5 Custom document properties (XLSX and PPTX) ✅
ExcelJS and pptxgenjs do not write `docProps/custom.xml`. One shared post-processor (JSZip is already a transitive
dependency) adds the part, its content-type override and the root relationship. Verified with openpyxl
(`wb.custom_doc_props`) and python-pptx/LibreOffice opening the files.
```ts
export async function addCustomProps(bytes: ArrayBuffer | Uint8Array, props: Record<string, string>) {
  const zip = await JSZip.loadAsync(bytes);
  const items = Object.entries(props).map(([k, v], i) =>
    `<property fmtid="{D5CDD505-2E9C-101B-9397-08002B2CF9AE}" pid="${i + 2}" name="${xmlEsc(k)}"><vt:lpwstr>${xmlEsc(v)}</vt:lpwstr></property>`).join('');
  zip.file('docProps/custom.xml', `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<Properties xmlns="http://schemas.openxmlformats.org/officeDocument/2006/custom-properties" xmlns:vt="http://schemas.openxmlformats.org/officeDocument/2006/docPropsVTypes">${items}</Properties>`);
  const ct = await zip.file('[Content_Types].xml')!.async('string');
  if (!ct.includes('/docProps/custom.xml')) zip.file('[Content_Types].xml', ct.replace('</Types>',
    '<Override PartName="/docProps/custom.xml" ContentType="application/vnd.openxmlformats-officedocument.custom-properties+xml"/></Types>'));
  const rels = await zip.file('_rels/.rels')!.async('string');
  if (!rels.includes('custom-properties')) zip.file('_rels/.rels', rels.replace('</Relationships>',
    '<Relationship Id="rIdCustomProps" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/custom-properties" Target="docProps/custom.xml"/></Relationships>'));
  return zip.generateAsync({ type: 'uint8array', compression: 'DEFLATE' });
}
```
Note that `pid` must start at 2.

### 5.6 Pitfalls
* ExcelJS depends on `uuid@^8` (moderate advisory GHSA-w5hq-g745-h8pq). ✅ `pnpm.overrides: { "uuid": "^11.1.1" }`
  works with ExcelJS 4.4.0 (read and write retested).
* ExcelJS groups consecutive equal-width columns into one `<col min max>` (expected).
* Excel's sheet name limit is 31 chars and excludes `[]:*?/\`. Cell text is limited to 32,767 chars. Sanitise.
* Test XLSX exports by re-reading with the production reader (sheet names, row counts, `!ref`) and by unzipping
  `xl/worksheets/sheet1.xml` to assert `<pane … state="frozen"/>`, `<cols>` and `numFmt` ids.

---

## 6. Fonts: bundled, offline, OFL

| Use | Package@version | Path inside package | Size |
|---|---|---|---|
| UI + chart rendering (browser, SVG embed, canvas `FontFace`) | `@fontsource-variable/inter@5.3.0` (OFL-1.1, Inter 4.001) | `files/inter-latin-wght-normal.woff2` (+ `-latin-ext-`, `-greek-`, `-cyrillic-`, `-vietnamese-`, `-greek-ext-`, `-cyrillic-ext-`; `*-wght-italic.woff2`); CSS `wght.css` / `index.css` | 48 KB (latin); 224 KB for all 7 normal subsets |
| PDF embedding (static TTF) + metric-table generation | `@expo-google-fonts/inter@0.4.2` (MIT AND OFL-1.1, Inter 4.001) | `400Regular/Inter_400Regular.ttf`, `500Medium/Inter_500Medium.ttf`, `600SemiBold/Inter_600SemiBold.ttf`, `700Bold/Inter_700Bold.ttf` (+ `_Italic`, 100–900) | ≈ 342 KB each, 2,926 glyphs |
| (alternative static WOFF/WOFF2) | `@fontsource/inter@5.3.0` | `files/inter-latin-400-normal.woff2` / `.woff` (100–900, italic) | 24 KB / 31 KB |

* ✅ All four sources are **the same Inter 4.001 build** (`Version 4.001;git-66647c0bb`, 2048 upm). Advances match
  across WOFF2, WOFF, TTF and variable at 400/500/600/700.
* fontsource ships **no TTF**. jsPDF needs TTF, hence the expo package (font files only, plus an Expo hook we never
  import). Alternatively commit the 4 TTFs under `packages/export/assets/fonts/` with `LICENSE_FONT` (OFL allows
  redistribution). That is the more robust option if the npm package changes layout.
* `@fontsource-variable/inter/files/*opsz*` add the optical-size axis. Use the `wght` files so screen metrics equal the
  static TTFs.
* Ship the OFL text (`LICENSE` in each package) in the app's third-party notices.
* Load fonts from bundled ArrayBuffers (never Google Fonts or a CDN), so offline works and CSP can stay `font-src 'self' data:`.

---

## 7. Deterministic text measurement (worker, Node tests, all renderers)

### 7.1 Findings ✅
| Measurer (Inter 400, 13 px) | "Planned vs Actual W53" | "AVATAR To Ty Wa" | "1,234,567.89" | "-> <- => 1/2 3/4 AVATAR" |
|---|---|---|---|---|
| Canvas `measureText` (default: kerning + calt) | 142.124 | 109.123 | 77.575 | 143.156 (SVG) |
| harfbuzzjs 1.6.4 in Node (TTF) | 142.124 | 109.123 | 77.575 | – |
| fontkit 3.0.0 `layout()` | 142.124 | 109.123 | **75.036** ✗ (differs from HarfBuzz) | – |
| jsPDF `getTextWidth` (no shaping) | 142.124 | 115.597 | 80.114 | = table |
| **Advance table Σ adv(cp)·size/upm** | 142.124 | 115.597 | 80.114 | 156.292 |
| Canvas, `fontKerning='none'` + `textRendering='optimizeSpeed'` (worker `OffscreenCanvas`) | = table (Δ 0.0000 over 188 Latin-1 chars and the tricky strings) | | | |
| SVG `<text style="font-kerning:none;font-variant-ligatures:none">` | = table ± 0.005 px | | | |

Results:
* Kerned shaping differs between engines (fontkit vs HarfBuzz/Chrome), and **jsPDF cannot kern at all**. The only
  model that is identical in **canvas, SVG, PNG, PDF and Node** is **kerning and contextual alternates off**, with width =
  Σ advance widths.
* In Canvas, `fontKerning='none'` alone is not enough: Inter's `calt` still changes `->` (−2.18 px). Also set
  `ctx.textRendering = 'optimizeSpeed'` ✅.
* `measureText().fontBoundingBoxAscent/Descent` are **integer-rounded** in Chrome (13/3 vs the real 12.594/3.136 at
  13 px). Take vertical metrics from the font tables (hhea/OS/2 ascender 1984, descender −494, capHeight, xHeight at
  2048 upm), not from canvas.

### 7.2 Recommendation
* `packages/chart-engine` defines `TextMeasurer { width(text, font): number; metrics(font): {ascent, descent, capHeight} }`.
* **Default implementation = generated advance table**: a build script (fontkit, Node) writes
  `inter-metrics.json` = {upm, ascender, descender, capHeight, xHeight, advances per weight 400/500/600/700 for every
  codepoint in the bundled subsets}. ✅ 2,007 codepoints × 2 weights = 45 KB raw (≈ 10 KB gz). It works identically in
  the browser, the worker and Vitest, so the layout golden tests are exact and need no canvas in Node.
* Unknown codepoints (user-typed CJK, emoji): fall back to `OffscreenCanvas.measureText` in the browser (same flags) and
  to a fixed `0.6em` in Node, and flag the text mark `approxWidth: true`.
* Renderer settings that keep the table true: canvas `fontKerning='none'; textRendering='optimizeSpeed'`; SVG CSS
  `font-kerning:none; font-variant-ligatures:none`; jsPDF (no shaping); PPTX native text gets `kern="0"` (default).
  The UI chrome outside charts can keep normal kerning.
* `harfbuzzjs` (dev dependency) is useful for a one-off test that the table equals HarfBuzz unkerned shaping; it is not
  needed at runtime.

---

## 8. Excel serial dates and ISO weeks (own code, no library)

✅ Sketch passes: W1 2027 = 4–10 Jan 2027; 3 Jan 2027 ∈ W53 2026; 53-week years 2020, 2026, 2032, 2037; serial
46384 = 2026-12-28.
```ts
const DAY = 86_400_000;
export const excelSerialToUtcMs = (serial: number, date1904 = false): number => {
  if (date1904) return Date.UTC(1904, 0, 1) + serial * DAY;
  if (serial < 61) { if (serial === 60) throw new RangeError('29-Feb-1900 (Lotus bug) does not exist'); return Date.UTC(1899, 11, 31) + serial * DAY; }
  return Date.UTC(1899, 11, 30) + Math.round(serial * DAY);
};
export const isoWeek = (utcMs: number) => {
  const d = new Date(utcMs); const dow = (d.getUTCDay() + 6) % 7;                          // Mon = 0
  const thu = Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate() - dow + 3);    // Thursday decides the year
  const isoYear = new Date(thu).getUTCFullYear();
  return { isoYear, week: 1 + Math.floor((thu - Date.UTC(isoYear, 0, 1)) / (7 * DAY)), mondayUtcMs: thu - 3 * DAY };
};
export const weeksInIsoYear = (y: number) => { const j = new Date(Date.UTC(y, 0, 1)).getUTCDay();
  const leap = (y % 4 === 0 && y % 100 !== 0) || y % 400 === 0; return j === 4 || (leap && j === 3) ? 53 : 52; };
```
Pitfalls:
* **Work in UTC milliseconds only.** `new Date(y, m, d)` (local time) shifts by DST and breaks week arithmetic.
* The 1900 leap-year bug: serials 1–59 are off by one compared with the ≥ 61 formula, and serial 60 is the fictitious
  29-Feb-1900. Check `wb.Workbook.WBProps.date1904` (SheetJS) or `workbook.properties.date1904` (ExcelJS).
* Fractional serials hold time of day. Round to the day before ISO-week maths, and use `Math.round(serial*DAY)` against
  floating-point drift.
* The ISO year differs from the calendar year around 1 January (29 Dec–3 Jan). Always carry `isoYear` with `week`.
  "Week 53" exists only in 53-week ISO years (2026 yes, 2027 no). Week keys should be `isoYear*100+week` (e.g. 202653).
* Do not use ExcelJS's auto-converted `Date` (local time is not involved, but it hides the raw serial) or SheetJS
  `cellDates:true` (local-time `Date`s). Read raw serials and convert with the function above.
* `ISOWEEKNUM`-style "Week N" headers in the workbooks are labels. Map them through the report-week calendar (research
  A), not by arithmetic on N.

---

## 9. Export metadata stamping (§12), consolidated
| Format | Where |
|---|---|
| SVG | `<metadata>` JSON + `<desc>`; optional visible footer text mark |
| PNG | optional `tEXt`/`iTXt` chunks (`Title`, `Source`, `Comment` = JSON provenance), about 30 lines, no library; footer band option |
| PDF | Info Title/Subject/Keywords/Creator + XMP (`addMetadata`) + page footer on every page; optional custom Info keys via pdf-lib |
| PPTX | core.xml (title, subject, author, revision) + `docProps/custom.xml` (post-process) + footer text box + slide notes |
| XLSX | core/app props (ExcelJS) + `docProps/custom.xml` (post-process) + an "Export info" sheet |

---

## Decision summary

| Format | Library@version | Approach | Test method |
|---|---|---|---|
| SVG | none (own serialiser) + `fontkit@3.0.0` (lazy, outline option) | scene graph → SVG string; embed fontsource Inter WOFF2 subset(s) as base64 `@font-face` (default) or outline glyphs with fontkit (Office/Illustrator); no foreignObject, no CSS classes, kerning off | xmllint/DOMParser well-formed; snapshot string; rasterise in Playwright and pixel-compare with the on-screen SVG |
| PNG 1×/2×/3× | none (Canvas2D renderer) | same scene → `OffscreenCanvas` in worker, `self.fonts.add(FontFace(ArrayBuffer))`, transparent or theme `fillRect`; fallback SVG→Image→canvas on main thread | decode PNG: size = w·k×h·k, alpha at corners (transparent) vs theme colour; Playwright pixel diff |
| PDF (vector, multi-page) | `jspdf@4.2.1` + `svg2pdf.js@2.9.0` (main thread); optional `pdf-lib@1.17.1` post-process | report pages → PDF-profile SVG (no stop-opacity, no group opacity, no letter-spacing, alphabetic baselines) → `doc.svg`; static Inter TTFs (`@expo-google-fonts/inter@0.4.2`) registered as `addFont(f,'Inter','normal',W)`; formats a4/letter/a3/tabloid with explicit orientation; footer + Info + XMP metadata | `pdfjs-dist@6.5.438` legacy in Node: `numPages`, `page.view` sizes, `getTextContent` strings, `getMetadata` Title/Keywords; pdf.js render in Playwright for visual diff |
| PPTX | `pptxgenjs@4.0.1` (override `image-size@^2.0.3`) | default PNG per slide (2–3×) + title + notes; "editable" = native rect/line/text + `custGeom` freeform points (solid fills only) or `addChart` for Office-native types; custom props via JSZip post-process | JSZip: count `ppt/slides/slide*.xml`, `notesSlides`, `charts`; grep `<a:custGeom>`, core.xml title; optional LibreOffice → PDF render |
| XLSX write | `exceljs@4.4.0` (override `uuid@^11.1.1`) | tidy data + optional pivots/check register/scenarios; numFmt, frozen header pane, widths, autofilter, header style, "Export info" sheet; custom props via JSZip post-process | re-read with the production reader (sheet names, row counts); unzip and assert `<pane state="frozen">`, `<cols>`, numFmts, `docProps/custom.xml` |
| XLSX read (worker) | **SheetJS CE `xlsx@0.20.3`** (vendored official tarball; interim `npm:@e965/xlsx@0.20.3`); fallback `exceljs@4.4.0` | `read(u8,{type:'array',dense:true,cellText:false,cellHTML:false,cellStyles:false,cellNF:true,cellDates:false})`, one worker per file; errors from `t:'e'` codes; cached formula values from `v`; merges from `!merges`. If ExcelJS: use `cell.model.result` (0-drop bug) and skip `Merge` cells | golden tests on real files (skip if absent) + synthetic fixtures with cached-0 formulas, `#N/A`/`#VALUE!`, merges, shared formulas; perf benchmark of 2 files in parallel workers < 3 s |
| Fonts | `@fontsource-variable/inter@5.3.0` (WOFF2, screen/SVG) + `@expo-google-fonts/inter@0.4.2` (static TTF 400/500/600/700, PDF) | same Inter 4.001 build everywhere; UI weights limited to 400/500/600/700 | test asserting font version strings and advance parity across files |
| Text measurement | none at runtime (generated `inter-metrics.json` via fontkit at build); `harfbuzzjs@1.6.4` dev-only | Σ advance widths with kerning and ligatures off in every renderer; vertical metrics from font tables; OffscreenCanvas fallback for unknown codepoints | Vitest exact layout goldens in Node; Playwright check that canvas `measureText` (flags set) equals the table |
| Dates / ISO weeks | none (own code) | UTC-ms serial conversion (1900 bug, date1904), Thursday rule, `weeksInIsoYear` | unit tests: W1 2027, W53 2026/2020, year boundaries, serial 60/61, date1904 |

Scratch artefacts (not committed): `/tmp/claude-0/-home-user/ff392cc8-f5e1-5017-886d-e189ca722077/scratchpad/E/`
(`bench/`, `exp/`, `out/`).
