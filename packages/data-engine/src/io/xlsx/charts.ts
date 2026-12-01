/**
 * Chart inventory (research A §8, `tools/research/A/chart_inventory.py`): every chart part placed on a worksheet,
 * found through workbook → sheet rels → drawing → drawing rels → `xl/charts/chartN.xml`, with its anchor, title,
 * chart groups and the references each series plots. Series caches (`numCache` / `strCache`) are not read.
 *
 * Namespace prefixes are stripped from tag names first, so the forward-only element scanner works on any prefix
 * (`c:`, `xdr:`, `a:`, none).
 *
 * @packageDocumentation
 */
import type { WorkbookChart, WorkbookChartSeries } from '@chartmaker/contracts';
import { colToLetters } from './refs';
import { attr, attrLocal, decodeEntities, decodeText, elements } from './xml';

/** Removes namespace prefixes from element names (`<c:ser>` → `<ser>`, `</xdr:from>` → `</from>`). */
export function stripPrefixes(xml: string): string {
  return xml.replace(/<(\/?)[A-Za-z_][\w.-]*:(?=[A-Za-z_])/g, '<$1');
}

/** First element `name` in `xml` (inner text), or null. */
function first(xml: string, name: string): { tag: string; inner: string | null } | null {
  for (const e of elements(xml, name)) return e;
  return null;
}

/** Removes every `name` element (with its content) – used to skip nested label/trendline parts of a series. */
function without(xml: string, names: string[]): string {
  let s = xml;
  for (const n of names) s = s.replace(new RegExp(`<${n}\\b[\\s\\S]*?</${n}>`, 'g'), '').replace(new RegExp(`<${n}\\b[^>]*/>`, 'g'), '');
  return s;
}

/** Text of a `<tx>` (string reference → `=ref`, literal `<v>`, or rich-text runs). */
function txText(tx: string | null | undefined): string | null {
  if (tx === null || tx === undefined) return null;
  const f = first(tx, 'f');
  if (f?.inner) return `=${decodeEntities(f.inner)}`;
  const v = first(tx, 'v');
  if (v?.inner !== null && v?.inner !== undefined && !first(tx, 'rich')) return decodeText(v.inner);
  let out = '';
  for (const t of elements(tx, 't')) if (t.inner !== null) out += t.inner;
  return out ? decodeText(out) : null;
}

/** Reference of a series' `cat`/`val`/`xVal`/`yVal` element. */
function refOf(ser: string, names: string[]): string | null {
  for (const n of names) {
    const e = first(ser, n);
    if (!e?.inner) continue;
    const f = first(e.inner, 'f');
    if (f?.inner) return decodeEntities(f.inner);
    if (/<(numLit|strLit)\b/.test(e.inner)) return '(literal)';
  }
  return null;
}

/** Parses a chart part: title and chart groups with their series (prefixes already stripped). */
export function parseChartXml(raw: string): Pick<WorkbookChart, 'title' | 'groups'> {
  const xml = stripPrefixes(raw);
  const chart = first(xml, 'chart')?.inner ?? '';
  const plotAt = chart.indexOf('<plotArea');
  const head = plotAt >= 0 ? chart.slice(0, plotAt) : chart;
  const titleEl = first(head, 'title');
  const title = titleEl?.inner ? txText(first(titleEl.inner, 'tx')?.inner) : null;
  const plot = plotAt >= 0 ? (first(chart.slice(plotAt), 'plotArea')?.inner ?? '') : '';
  const groups: WorkbookChart['groups'] = [];
  const re = /<([a-z]+(?:3D)?Chart)\b[^>]*>/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(plot))) {
    const type = m[1]!;
    const end = plot.indexOf(`</${type}>`, m.index);
    const inner = plot.slice(m.index + m[0].length, end < 0 ? plot.length : end);
    re.lastIndex = end < 0 ? plot.length : end;
    const grouping = attr(first(inner, 'grouping')?.tag ?? '', 'val') ?? attr(first(inner, 'barDir')?.tag ?? '', 'val');
    const series: WorkbookChartSeries[] = [];
    for (const s of elements(inner, 'ser')) {
      const body = without(s.inner ?? '', ['dLbls', 'dLbl', 'trendline', 'errBars', 'dPt', 'extLst']);
      const tx = first(body, 'tx');
      series.push({ name: tx ? txText(tx.inner) : null, cat: refOf(body, ['cat', 'xVal']), val: refOf(body, ['val', 'yVal']) });
    }
    groups.push({ type, ...(grouping ? { grouping } : {}), series });
  }
  return { title, groups };
}

/** One anchored graphic frame of a drawing part that points at a chart. */
export interface DrawingChartRef {
  anchorType: WorkbookChart['anchorType'];
  anchor: string;
  /** 1-based row of the top-left anchor cell (0 for absolute anchors). */
  fromRow: number;
  frameName?: string;
  /** Relationship id of the chart in the drawing rels. */
  rid: string;
}

function cellOf(el: string | null | undefined): { ref: string; row: number } | null {
  if (!el) return null;
  const col = Number(first(el, 'col')?.inner ?? NaN);
  const row = Number(first(el, 'row')?.inner ?? NaN);
  if (!Number.isFinite(col) || !Number.isFinite(row)) return null;
  return { ref: `${colToLetters(col + 1)}${row + 1}`, row: row + 1 };
}

/** The chart frames of a drawing part (prefixes stripped inside). */
export function parseDrawingXml(raw: string): DrawingChartRef[] {
  const xml = stripPrefixes(raw);
  const out: DrawingChartRef[] = [];
  for (const anchorType of ['twoCellAnchor', 'oneCellAnchor', 'absoluteAnchor'] as const) {
    for (const a of elements(xml, anchorType)) {
      const inner = a.inner ?? '';
      const from = cellOf(first(inner, 'from')?.inner);
      const to = anchorType === 'twoCellAnchor' ? cellOf(first(inner, 'to')?.inner) : null;
      // Every graphic frame of the anchor (group shapes can hold several).
      for (const gf of elements(inner, 'graphicFrame')) {
        const g = gf.inner ?? '';
        const c = first(g, 'chart');
        const rid = c ? attrLocal(c.tag, 'id') : undefined;
        if (!rid) continue;
        const nv = first(g, 'cNvPr');
        const name = nv ? attr(nv.tag, 'name') : undefined;
        out.push({
          anchorType,
          anchor: from ? (to ? `${from.ref}:${to.ref}` : from.ref) : '',
          fromRow: from?.row ?? 0,
          ...(name ? { frameName: decodeEntities(name) } : {}),
          rid,
        });
      }
    }
  }
  return out;
}
