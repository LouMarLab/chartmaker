/**
 * PowerPoint export with PptxGenJS 4.0.1 (research E §4): one chart per slide or one report page per slide.
 * Charts are high-resolution PNGs by default (`mode: 'image'`); `mode: 'native'` converts the scene into editable
 * shapes and falls back to an image per chart when the scene uses features native shapes cannot show
 * (gradients, patterns, clipping) — every fallback is recorded in the result and in the slide notes.
 * Titles and notes come from the input; provenance goes into a footer text box, core properties and custom
 * document properties (JSZip post-process).
 *
 * @packageDocumentation
 */
import type { Scene } from '@chartmaker/contracts';
import type PptxGenJS from 'pptxgenjs';
import { provenanceLine, provenanceRecord, substituteFields } from '../meta.js';
import type { ExportMeta } from '../meta.js';
import { addCustomProps } from '../ooxml/custom-props.js';
import { effectiveFooter, pageGeometry } from '../report/page.js';
import type { PageGeometry } from '../report/page.js';
import { DEFAULT_REPORT_STYLE, ITEM_TITLE_PT, TEXT_VARIANTS, formatCell, resolveItemBox } from '../report/types.js';
import type { ReportExport, ReportStyle } from '../report/types.js';
import { fitBox, toBase64, toBytes } from '../util.js';
import type { Box } from '../util.js';
import { NATIVE_FONT_FACE, applyNativeOps, nativeSupport, sceneToNativeOps } from './native.js';

/** A ready-made image for a slide. */
export interface PptxSlideImage {
  /** PNG/JPEG bytes, a Blob, or a `data:` URL. */
  data: Blob | Uint8Array | ArrayBuffer | string;
  /** Pixel size (for the aspect ratio). */
  width: number;
  height: number;
  altText?: string;
}

/** One slide: a chart scene, a prepared image, or a page of a report. */
export interface PptxSlideInput {
  title?: string;
  /** Speaker notes (e.g. the chart's description). */
  notes?: string;
  image?: PptxSlideImage;
  scene?: Scene;
  reportPage?: { report: ReportExport; pageIndex: number };
}

/** Renders a scene to PNG bytes at a scale (default: {@link exportPngBytes}, browser/worker only). */
export type SceneRasterizer = (scene: Scene, scale: number) => Promise<Uint8Array>;

/** Options of {@link exportPptx}. */
export interface PptxExportInput {
  slides: PptxSlideInput[];
  /** `image` (default): charts as PNG. `native`: editable shapes where feasible. */
  mode?: 'image' | 'native';
  meta: ExportMeta;
  /** Presentation title (core properties). */
  title?: string;
  /** PNG scale for chart images (default 3). */
  imageScale?: 1 | 2 | 3;
  /** Override the rasteriser (tests, custom pipelines). */
  rasterize?: SceneRasterizer;
  /** Colours for report items. */
  style?: Partial<ReportStyle>;
}

/** How one slide was produced. */
export interface PptxSlideReport {
  index: number;
  content: 'chart' | 'image' | 'reportPage' | 'empty';
  /** Charts on the slide drawn as native shapes / as images. */
  nativeCharts: number;
  imageCharts: number;
  /** Fallback records (`chart c1: image instead of native shapes – 2 gradient fill(s)`). */
  fallbacks: string[];
}

/** Result of {@link exportPptx}. */
export interface PptxExportResult {
  bytes: Uint8Array;
  slides: PptxSlideReport[];
}

const WIDE = { width: 13.333, height: 7.5 };
const MARGIN = 0.45;

async function imageDataUrl(data: PptxSlideImage['data']): Promise<string> {
  if (typeof data === 'string') return data;
  return `data:image/png;base64,${toBase64(await toBytes(data))}`;
}

interface Ctx {
  pptx: PptxGenJS;
  mode: 'image' | 'native';
  scale: number;
  rasterize: SceneRasterizer;
  meta: ExportMeta;
  style: ReportStyle;
}

/** Draws a chart into a box (inches); returns a fallback note when native mode fell back to an image. */
async function placeChart(ctx: Ctx, slide: PptxGenJS.Slide, scene: Scene, box: { x: number; y: number; w: number; h: number }, report: PptxSlideReport): Promise<void> {
  if (ctx.mode === 'native') {
    const support = nativeSupport(scene);
    if (support.ok) {
      applyNativeOps(ctx.pptx, slide, sceneToNativeOps(scene, box));
      report.nativeCharts++;
      for (const n of support.notes) report.fallbacks.push(`chart ${scene.meta.specId}: ${n}`);
      return;
    }
    report.fallbacks.push(`chart ${scene.meta.specId}: image instead of native shapes – ${support.reasons.join(', ')}`);
  }
  const png = await ctx.rasterize(scene, ctx.scale);
  const fit = fitBox(scene.width, scene.height, { x: box.x, y: box.y, width: box.w, height: box.h });
  slide.addImage({
    data: `data:image/png;base64,${toBase64(png)}`,
    x: fit.x,
    y: fit.y,
    w: fit.width,
    h: fit.height,
    altText: scene.meta.description.summary || scene.meta.title,
    objectName: `chart ${scene.meta.specId}`,
  });
  report.imageCharts++;
}

function footer(ctx: Ctx, slide: PptxGenJS.Slide, width: number, height: number): void {
  slide.addText(provenanceLine(ctx.meta), {
    x: MARGIN,
    y: height - 0.38,
    w: width - 2 * MARGIN,
    h: 0.26,
    fontFace: NATIVE_FONT_FACE,
    fontSize: 8,
    color: ctx.style.muted.replace('#', ''),
    margin: 0,
    valign: 'middle',
    objectName: 'Provenance',
  });
}

const hex = (c: string): string => c.replace('#', '').toUpperCase();

async function reportPageSlide(ctx: Ctx, slide: PptxGenJS.Slide, input: NonNullable<PptxSlideInput['reportPage']>, slideSize: { width: number; height: number }, report: PptxSlideReport): Promise<void> {
  const { report: rep, pageIndex } = input;
  const page = rep.pages[pageIndex];
  if (!page) throw new Error(`Report page ${pageIndex} does not exist`);
  const geom: PageGeometry = pageGeometry(rep.layout, pageIndex, page.orientation);
  // Page (pt) → slide (in), scaled to fit and centred.
  const fit = fitBox(geom.width, geom.height, { x: 0, y: 0, width: slideSize.width, height: slideSize.height });
  const k = fit.width / geom.width;
  const toIn = (b: Box): { x: number; y: number; w: number; h: number } => ({ x: fit.x + b.x * k, y: fit.y + b.y * k, w: b.width * k, h: b.height * k });
  const pt = (size: number): number => Math.round(size * k * 72 * 10) / 10;
  const style = ctx.style;
  const pageNo = { page: pageIndex + 1, pages: rep.pages.length };
  const band = (spec: typeof rep.layout.header, b: Box): void => {
    if (!spec || b.height <= 0) return;
    const r = toIn(b);
    const slots: [string | undefined, 'left' | 'center' | 'right'][] = [
      [spec.left, 'left'],
      [spec.center, 'center'],
      [spec.right, 'right'],
    ];
    slots.forEach(([tpl, align], i) => {
      if (!tpl) return;
      slide.addText(substituteFields(tpl, ctx.meta, pageNo), {
        x: r.x + (r.w / 3) * i,
        y: r.y,
        w: r.w / 3,
        h: r.h,
        fontFace: NATIVE_FONT_FACE,
        fontSize: pt(8),
        color: hex(style.muted),
        align,
        valign: 'middle',
        margin: 0,
        objectName: `band ${align}`,
      });
    });
  };
  band(rep.layout.header, geom.header);
  band(effectiveFooter(rep.layout), geom.footer);
  for (const item of page.items) {
    let b = resolveItemBox(rep, pageIndex, item);
    if (b.width <= 0 || b.height <= 0) continue;
    if (item.title) {
      const r = toIn({ ...b, height: ITEM_TITLE_PT });
      slide.addText(item.title, { ...r, fontFace: NATIVE_FONT_FACE, fontSize: pt(9), bold: true, color: hex(style.text), margin: 0, valign: 'top', objectName: 'item title' });
      b = { x: b.x, y: b.y + ITEM_TITLE_PT, width: b.width, height: Math.max(0, b.height - ITEM_TITLE_PT) };
    }
    const r = toIn(b);
    switch (item.kind) {
      case 'chart':
        await placeChart(ctx, slide, item.scene, r, report);
        break;
      case 'text': {
        const v = TEXT_VARIANTS[item.variant ?? 'body'];
        slide.addText(substituteFields(item.text, ctx.meta, pageNo), {
          ...r,
          fontFace: NATIVE_FONT_FACE,
          fontSize: pt(v.size),
          bold: v.weight >= 600,
          color: hex(v.muted ? style.muted : style.text),
          align: item.align ?? 'left',
          valign: 'top',
          margin: 0,
          objectName: 'text',
        });
        break;
      }
      case 'kpi': {
        slide.addShape(ctx.pptx.ShapeType.roundRect, { ...r, rectRadius: 4 * k, fill: { type: 'none' }, line: { color: hex(style.border), width: 0.75 * k * 72 }, objectName: 'kpi frame' });
        const tone = item.tone === 'positive' ? style.positive : item.tone === 'negative' ? style.negative : style.muted;
        const runs: PptxGenJS.TextProps[] = [
          { text: item.label, options: { fontSize: pt(9), color: hex(style.muted), breakLine: true } },
          { text: item.value, options: { fontSize: pt(Math.min(24, Math.max(10, b.height * 0.35))), bold: true, color: hex(style.text), breakLine: true } },
        ];
        if (item.delta) runs.push({ text: item.delta, options: { fontSize: pt(9), bold: true, color: hex(tone), breakLine: true } });
        if (item.caption) runs.push({ text: item.caption, options: { fontSize: pt(8), color: hex(style.muted) } });
        slide.addText(runs, { ...r, fontFace: NATIVE_FONT_FACE, margin: 8 * k * 72, valign: 'top', objectName: 'kpi' });
        break;
      }
      default: {
        const rowH = 8 * 1.9 * k;
        const capacity = Math.max(1, Math.floor(r.h / rowH) - 1);
        const rows = item.rows.length > capacity ? item.rows.slice(0, capacity - 1) : item.rows;
        const more = item.rows.length - rows.length;
        const header: PptxGenJS.TableRow = item.columns.map((c) => ({ text: c.label, options: { bold: true, fill: { color: hex(style.headerFill) }, align: c.align ?? 'left' } }));
        const body: PptxGenJS.TableRow[] = rows.map((row) => row.map((v, i) => ({ text: formatCell(v), options: { align: item.columns[i]?.align ?? 'left' } })));
        if (more > 0) body.push([{ text: `… ${more.toLocaleString('en-US')} more row${more === 1 ? '' : 's'}`, options: { italic: true, color: hex(style.muted), colspan: Math.max(1, item.columns.length) } }]);
        const weights = item.columns.map((c) => c.weight ?? 1);
        const total = weights.reduce((a, c) => a + c, 0) || 1;
        slide.addTable([header, ...body], {
          x: r.x,
          y: r.y,
          w: r.w,
          colW: weights.map((w) => (w / total) * r.w),
          rowH,
          fontFace: NATIVE_FONT_FACE,
          fontSize: pt(8),
          color: hex(style.text),
          border: { type: 'solid', pt: 0.5, color: hex(style.border) },
          margin: 0.03,
          autoPage: false,
        });
      }
    }
  }
}

/** Exports slides as a PPTX file. */
export async function exportPptx(input: PptxExportInput): Promise<PptxExportResult> {
  const { default: PptxGenJSCtor } = await import('pptxgenjs');
  const pptx = new PptxGenJSCtor();
  const allPages = input.slides.length > 0 && input.slides.every((s) => s.reportPage);
  let size = WIDE;
  if (allPages) {
    const first = input.slides[0]?.reportPage as NonNullable<PptxSlideInput['reportPage']>;
    const g = pageGeometry(first.report.layout, first.pageIndex, first.report.pages[first.pageIndex]?.orientation);
    size = { width: g.width / 72, height: g.height / 72 };
    pptx.defineLayout({ name: 'CHARTMAKER_PAGE', width: size.width, height: size.height });
    pptx.layout = 'CHARTMAKER_PAGE';
  } else {
    pptx.layout = 'LAYOUT_WIDE';
  }
  const meta = input.meta;
  const title = input.title ?? meta.title ?? input.slides.find((s) => s.title)?.title ?? 'Chartmaker export';
  pptx.title = title;
  pptx.subject = `${meta.datasetName} — data date ${meta.dataDate}`;
  pptx.author = meta.author ?? 'Chartmaker';
  pptx.company = 'Chartmaker';
  pptx.revision = '1';

  const ctx: Ctx = {
    pptx,
    mode: input.mode ?? 'image',
    scale: input.imageScale ?? 3,
    rasterize:
      input.rasterize ??
      (async (scene, scale) => (await import('../png/export-png.js')).exportPngBytes(scene, { scale: scale as 1 | 2 | 3, meta })),
    meta,
    style: { ...DEFAULT_REPORT_STYLE, ...input.style },
  };

  const reports: PptxSlideReport[] = [];
  for (const [index, s] of input.slides.entries()) {
    const slide = pptx.addSlide();
    const report: PptxSlideReport = {
      index,
      content: s.reportPage ? 'reportPage' : s.scene ? 'chart' : s.image ? 'image' : 'empty',
      nativeCharts: 0,
      imageCharts: 0,
      fallbacks: [],
    };
    if (s.reportPage) {
      await reportPageSlide(ctx, slide, s.reportPage, size, report);
    } else {
      let top = MARGIN;
      if (s.title) {
        slide.addText(s.title, { x: MARGIN, y: 0.3, w: size.width - 2 * MARGIN, h: 0.6, fontFace: NATIVE_FONT_FACE, fontSize: 24, bold: true, color: hex(ctx.style.text), margin: 0, valign: 'middle', objectName: 'Title' });
        top = 1.05;
      }
      const box = { x: MARGIN, y: top, w: size.width - 2 * MARGIN, h: size.height - top - 0.5 };
      if (s.scene) await placeChart(ctx, slide, s.scene, box, report);
      else if (s.image) {
        const fit = fitBox(s.image.width, s.image.height, { x: box.x, y: box.y, width: box.w, height: box.h });
        slide.addImage({ data: await imageDataUrl(s.image.data), x: fit.x, y: fit.y, w: fit.width, h: fit.height, altText: s.image.altText ?? s.title ?? 'Chart', objectName: 'image' });
      }
      footer(ctx, slide, size.width, size.height);
    }
    const notes = [s.notes, ...report.fallbacks.map((f) => `Export note: ${f}`), provenanceLine(meta)].filter((n): n is string => !!n);
    slide.addNotes(notes.join('\n'));
    reports.push(report);
  }
  const raw = (await pptx.write({ outputType: 'uint8array' })) as Uint8Array;
  const bytes = await addCustomProps(raw, { ...provenanceRecord(meta), Title: title, ExportMode: ctx.mode });
  return { bytes, slides: reports };
}
