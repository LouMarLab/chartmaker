/**
 * Custom document properties for OOXML packages (XLSX, PPTX). ExcelJS and PptxGenJS do not write
 * `docProps/custom.xml`, so this post-processor adds the part, its content-type override and the root
 * relationship with JSZip (research E §5.5).
 *
 * @packageDocumentation
 */
import { xmlEscape } from '../util.js';

const CUSTOM_NS = 'http://schemas.openxmlformats.org/officeDocument/2006/custom-properties';
const VT_NS = 'http://schemas.openxmlformats.org/officeDocument/2006/docPropsVTypes';
const FMTID = '{D5CDD505-2E9C-101B-9397-08002B2CF9AE}';

/** `docProps/custom.xml` for the given string properties (`pid` starts at 2). */
export function customPropsXml(props: Record<string, string>): string {
  const items = Object.entries(props)
    .map(([k, v], i) => `<property fmtid="${FMTID}" pid="${i + 2}" name="${xmlEscape(k)}"><vt:lpwstr>${xmlEscape(v)}</vt:lpwstr></property>`)
    .join('');
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<Properties xmlns="${CUSTOM_NS}" xmlns:vt="${VT_NS}">${items}</Properties>`;
}

/** Adds (or replaces) custom document properties in an OOXML package. */
export async function addCustomProps(bytes: ArrayBuffer | Uint8Array, props: Record<string, string>): Promise<Uint8Array> {
  const { default: JSZip } = await import('jszip');
  const zip = await JSZip.loadAsync(bytes);
  zip.file('docProps/custom.xml', customPropsXml(props));
  const ctFile = zip.file('[Content_Types].xml');
  const relsFile = zip.file('_rels/.rels');
  if (!ctFile || !relsFile) throw new Error('Not an OOXML package (missing [Content_Types].xml or _rels/.rels)');
  const ct = await ctFile.async('string');
  if (!ct.includes('/docProps/custom.xml')) {
    zip.file(
      '[Content_Types].xml',
      ct.replace('</Types>', '<Override PartName="/docProps/custom.xml" ContentType="application/vnd.openxmlformats-officedocument.custom-properties+xml"/></Types>'),
    );
  }
  const rels = await relsFile.async('string');
  if (!rels.includes('relationships/custom-properties')) {
    zip.file(
      '_rels/.rels',
      rels.replace(
        '</Relationships>',
        '<Relationship Id="rIdCmCustomProps" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/custom-properties" Target="docProps/custom.xml"/></Relationships>',
      ),
    );
  }
  return zip.generateAsync({ type: 'uint8array', compression: 'DEFLATE' });
}

/** Reads custom document properties back (name → string value). */
export async function readCustomProps(bytes: ArrayBuffer | Uint8Array): Promise<Record<string, string>> {
  const { default: JSZip } = await import('jszip');
  const zip = await JSZip.loadAsync(bytes);
  const xml = await zip.file('docProps/custom.xml')?.async('string');
  const out: Record<string, string> = {};
  if (!xml) return out;
  const re = /<property\b[^>]*\bname="([^"]*)"[^>]*>\s*<vt:\w+>([\s\S]*?)<\/vt:\w+>\s*<\/property>/g;
  for (let m = re.exec(xml); m; m = re.exec(xml)) out[unescapeXml(m[1] as string)] = unescapeXml(m[2] as string);
  return out;
}

/** Reverses {@link xmlEscape} (plus numeric character references). */
export function unescapeXml(s: string): string {
  return s
    .replace(/&#x([0-9a-f]+);/gi, (_, h: string) => String.fromCodePoint(parseInt(h, 16)))
    .replace(/&#(\d+);/g, (_, d: string) => String.fromCodePoint(Number(d)))
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&amp;/g, '&');
}
