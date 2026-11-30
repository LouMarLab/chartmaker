/**
 * SVG export: the scene graph serialised by the chart engine's own SVG renderer (identical to the screen), made
 * standalone: embedded Inter WOFF2 `@font-face` (default) or glyph outlines, `<title>`/`<desc>` and a `<metadata>`
 * block with the export provenance. No external references, no `<foreignObject>`, no CSS classes.
 *
 * @packageDocumentation
 */
import type { Scene } from '@chartmaker/contracts';
import { renderSvgString } from '@chartmaker/chart-engine';
import { fontFaceCss } from '../fonts/font-face.js';
import { outlineScene } from '../fonts/outline.js';
import { PROVENANCE_NS, provenanceLine, provenanceXml } from '../meta.js';
import type { ExportMeta } from '../meta.js';
import { sceneText, textMarks, withBackground } from '../scene/scene-utils.js';
import type { ExportBackground } from '../scene/scene-utils.js';
import { xmlEscape } from '../util.js';

/** How text is carried in an exported SVG. */
export type SvgTextMode = 'embed' | 'outline' | 'system';

/** Options of {@link exportSvg}. */
export interface SvgExportOptions {
  /** Provenance (dataset, data date, filters, app version). */
  meta?: ExportMeta;
  /**
   * `embed` (default): base64 WOFF2 `@font-face` for the subsets the chart uses. `outline`: text converted to glyph
   * paths with fontkit (for Office/Illustrator, which ignore `@font-face`). `system`: no font data (smallest; relies
   * on Inter being installed).
   */
  text?: SvgTextMode;
  /** Background: `theme` (default), `transparent` or a CSS colour. */
  background?: ExportBackground;
  /** Overrides the `<title>` (default: the chart's accessible title). */
  title?: string;
  /** Overrides the `<desc>` summary (default: the chart's accessible summary). Provenance is appended. */
  description?: string;
  /** Prepend `<?xml …?>` (default true). */
  xmlDeclaration?: boolean;
}

/** Exports `scene` as a standalone SVG document string. */
export async function exportSvg(scene: Scene, opts: SvgExportOptions = {}): Promise<string> {
  const mode = opts.text ?? 'embed';
  let s = withBackground(scene, opts.background ?? 'theme');
  const texts = textMarks(s);
  const styles = { normal: texts.some((t) => t.font.style !== 'italic'), italic: texts.some((t) => t.font.style === 'italic') };
  const css = mode === 'embed' && texts.length ? await fontFaceCss(sceneText(s), styles) : '';
  if (mode === 'outline') s = await outlineScene(s);

  const summary = opts.description ?? s.meta.description.summary;
  const desc = opts.meta ? `${summary}${summary ? '\n' : ''}${provenanceLine(opts.meta)}` : summary;
  s = {
    ...s,
    meta: {
      ...s.meta,
      description: { ...s.meta.description, title: opts.title ?? (s.meta.description.title || s.meta.title || 'Chart'), summary: desc },
    },
  };
  let svg = renderSvgString(s, { xmlDeclaration: opts.xmlDeclaration !== false, css, accessibility: true });
  // `<metadata>` right after `<desc>` (SVG allows it anywhere among the first children).
  const metadata =
    `<metadata>` +
    (opts.meta ? `<cm:provenance xmlns:cm="${PROVENANCE_NS}">${provenanceXml(opts.meta)}</cm:provenance>` : '') +
    `<cm:chart xmlns:cm="${PROVENANCE_NS}" type="${xmlEscape(s.meta.chartType)}" spec="${xmlEscape(s.meta.specId)}" text="${mode}"/>` +
    `</metadata>`;
  const at = svg.indexOf('</desc>');
  svg = at >= 0 ? `${svg.slice(0, at + 7)}${metadata}${svg.slice(at + 7)}` : svg.replace(/(<svg[^>]*>)/, `$1${metadata}`);
  return svg;
}
