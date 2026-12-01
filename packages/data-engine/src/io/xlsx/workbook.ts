/**
 * The own XLSX reader (ADR-0002): fflate unzip + forward-only XML scanning of `workbook.xml`, its rels,
 * `sharedStrings.xml`, `styles.xml` (number formats) and worksheet parts. Sheets are parsed lazily
 * and cached; {@link XlsxWorkbook.sheetHead} reads only the first rows (for detection).
 *
 * @packageDocumentation
 */
import { ZipArchive } from './zip';
import { attr, attrLocal, decodeEntities, elements } from './xml';
import { StyleTable } from './styles';
import { parseSharedStrings, parseSheetXml, type SheetData } from './sheet';
import type { WorkbookChart } from '@chartmaker/contracts';
import { parseChartXml, parseDrawingXml } from './charts';

/** Visibility of a sheet. */
export type SheetState = 'visible' | 'hidden' | 'veryHidden';

/** One sheet entry of `workbook.xml`. */
export interface SheetInfo {
  /** Name as in the workbook. */
  name: string;
  /** 0-based position. */
  index: number;
  /** Visibility. */
  state: SheetState;
  /** `worksheet` or `chartsheet` (chartsheets have no cells). */
  kind: 'worksheet' | 'chartsheet' | 'other';
  /** ZIP path of the part (e.g. `xl/worksheets/sheet1.xml`). */
  path: string | null;
}

/** A defined name (`Query2!$A$1:$AB$18529`, `d_Proj` …). */
export interface DefinedName {
  name: string;
  /** Formula / reference text as written. */
  ref: string;
  /** Sheet the name is local to (absent = workbook scope). */
  localSheet?: string;
  hidden?: boolean;
}

/** An Excel table (ListObject / query table). */
export interface TableInfo {
  /** Table `name`. */
  name: string;
  /** `displayName`. */
  displayName: string;
  /** Range (`A1:AB18529`). */
  ref: string;
  /** Sheet that holds the table. */
  sheet: string;
  /** `queryTable` for Power Query / ODBC outputs. */
  tableType?: string;
}

/**
 * Read-only access to a workbook. Implemented by {@link XlsxWorkbook}; the interface lets another
 * reader (e.g. an officially sourced SheetJS build) be swapped in (ADR-0002).
 */
export interface WorkbookReader {
  /** Sheets in workbook order. */
  readonly sheets: readonly SheetInfo[];
  /** Workbook uses the 1904 date system. */
  readonly date1904: boolean;
  /** Defined names. */
  readonly definedNames: readonly DefinedName[];
  /** `<calcPr fullCalcOnLoad="1">` is set (cached values may be stale). */
  readonly fullCalcOnLoad: boolean;
  /** Sheet names in order. */
  sheetNames(): string[];
  /** `true` when a worksheet with this exact name exists. */
  hasSheet(name: string): boolean;
  /** Fully parsed worksheet (cached). Throws when the sheet does not exist. */
  sheet(name: string): SheetData;
  /** Only the first `maxRow` rows of a worksheet (cheap; for detection). */
  sheetHead(name: string, maxRow: number): SheetData;
  /** Excel tables with the sheet they sit on. */
  tables(): TableInfo[];
  /** Raw bytes of a worksheet part (for content hashing). */
  sheetBytes(name: string): Uint8Array | null;
  /** Frees memory held for sheets read with {@link WorkbookReader.sheetHead} but never fully parsed. */
  release?(): void;
  /**
   * Inventory of the charts placed on worksheets (anchor, title, groups, series references; no cached values),
   * in sheet order then drawing order. Optional: readers without it leave PVA-33 at "not enough data".
   */
  charts?(): ChartInventoryItem[];
}

/** A chart of {@link WorkbookReader.charts}: the contract record plus the anchor's top row (for dashboard bands). */
export type ChartInventoryItem = WorkbookChart & { fromRow: number };

function resolveTarget(base: string, target: string): string {
  if (target.startsWith('/')) return target.slice(1);
  const parts = base.split('/');
  parts.pop();
  for (const seg of target.split('/')) {
    if (seg === '..') parts.pop();
    else if (seg !== '.' && seg !== '') parts.push(seg);
  }
  return parts.join('/');
}

function relsPath(part: string): string {
  const i = part.lastIndexOf('/');
  return `${part.slice(0, i)}/_rels/${part.slice(i + 1)}.rels`;
}

interface Rel {
  id: string;
  type: string;
  target: string;
}

function parseRels(xml: string | null, base: string): Rel[] {
  if (!xml) return [];
  const out: Rel[] = [];
  for (const r of elements(xml, 'Relationship')) {
    const id = attr(r.tag, 'Id');
    const type = attr(r.tag, 'Type') ?? '';
    const target = attr(r.tag, 'Target');
    const mode = attr(r.tag, 'TargetMode');
    if (!id || !target || mode === 'External') continue;
    out.push({ id, type, target: resolveTarget(base, target) });
  }
  return out;
}

/** Thrown when the archive is a ZIP but not a SpreadsheetML workbook. */
export class NotAWorkbookError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'NotAWorkbookError';
  }
}

/** XLSX/XLSM workbook backed by the own reader. */
export class XlsxWorkbook implements WorkbookReader {
  readonly sheets: SheetInfo[] = [];
  readonly definedNames: DefinedName[] = [];
  readonly date1904: boolean;
  readonly fullCalcOnLoad: boolean;
  private readonly zip: ZipArchive;
  private readonly workbookPath: string;
  private sst: string[] | null = null;
  private stylesTable: StyleTable | null = null;
  private readonly cache = new Map<string, SheetData>();
  private tableCache: TableInfo[] | null = null;
  /** Inflated parts kept between `sheetHead` and the full `sheet` parse (avoids inflating twice). */
  private readonly inflated = new Map<string, Uint8Array>();
  private readonly sstPath: string | null;
  private readonly stylesPath: string | null;

  /** Opens a workbook from bytes (throws `ZipFormatError` / {@link NotAWorkbookError}). */
  constructor(bytes: Uint8Array) {
    this.zip = new ZipArchive(bytes);
    const rootRels = parseRels(this.zip.text('_rels/.rels'), '');
    const office = rootRels.find((r) => r.type.endsWith('/officeDocument'));
    this.workbookPath = office?.target ?? 'xl/workbook.xml';
    const wbXml = this.zip.text(this.workbookPath);
    if (!wbXml) throw new NotAWorkbookError('no xl/workbook.xml – not an Excel workbook');
    const rels = parseRels(this.zip.text(relsPath(this.workbookPath)), this.workbookPath);
    const relById = new Map(rels.map((r) => [r.id, r]));
    const base = this.workbookPath.slice(0, this.workbookPath.lastIndexOf('/') + 1);
    this.sstPath =
      rels.find((r) => r.type.endsWith('/sharedStrings'))?.target ??
      (this.zip.has(`${base}sharedStrings.xml`) ? `${base}sharedStrings.xml` : null);
    this.stylesPath =
      rels.find((r) => r.type.endsWith('/styles'))?.target ??
      (this.zip.has(`${base}styles.xml`) ? `${base}styles.xml` : null);

    const pr = /<workbookPr\b[^>]*>/.exec(wbXml);
    const d1904 = pr ? attr(pr[0], 'date1904') : undefined;
    this.date1904 = d1904 === '1' || d1904 === 'true';
    const calc = /<calcPr\b[^>]*>/.exec(wbXml);
    const fcl = calc ? attr(calc[0], 'fullCalcOnLoad') : undefined;
    this.fullCalcOnLoad = fcl === '1' || fcl === 'true';

    let index = 0;
    for (const s of elements(wbXml, 'sheet')) {
      const name = attr(s.tag, 'name') ?? `Sheet${index + 1}`;
      const st = attr(s.tag, 'state');
      const rid = attrLocal(s.tag, 'id');
      const rel = rid ? relById.get(rid) : undefined;
      const kind = !rel
        ? 'other'
        : rel.type.endsWith('/worksheet')
          ? 'worksheet'
          : rel.type.endsWith('/chartsheet')
            ? 'chartsheet'
            : 'other';
      this.sheets.push({
        name,
        index: index++,
        state: st === 'hidden' ? 'hidden' : st === 'veryHidden' ? 'veryHidden' : 'visible',
        kind,
        path: rel?.target ?? null,
      });
    }
    for (const d of elements(wbXml, 'definedName')) {
      const name = attr(d.tag, 'name');
      if (!name) continue;
      const lsi = attr(d.tag, 'localSheetId');
      const dn: DefinedName = { name, ref: decodeEntities(d.inner ?? '') };
      if (lsi !== undefined) {
        const sh = this.sheets[Number(lsi)];
        if (sh) dn.localSheet = sh.name;
      }
      if (attr(d.tag, 'hidden') === '1') dn.hidden = true;
      this.definedNames.push(dn);
    }
  }

  private sharedStrings(): string[] {
    if (!this.sst) this.sst = parseSharedStrings(this.sstPath ? this.zip.text(this.sstPath) : null);
    return this.sst;
  }

  private styles(): StyleTable {
    if (!this.stylesTable) {
      this.stylesTable = new StyleTable(this.stylesPath ? this.zip.text(this.stylesPath) : null);
    }
    return this.stylesTable;
  }

  sheetNames(): string[] {
    return this.sheets.map((s) => s.name);
  }

  hasSheet(name: string): boolean {
    return this.sheets.some((s) => s.name === name && s.kind === 'worksheet');
  }

  private info(name: string): SheetInfo {
    const info = this.sheets.find((s) => s.name === name);
    if (!info) throw new RangeError(`no sheet named "${name}"`);
    return info;
  }

  sheetBytes(name: string): Uint8Array | null {
    const info = this.info(name);
    return this.inflated.get(name) ?? (info.path ? this.zip.read(info.path) : null);
  }

  sheet(name: string): SheetData {
    const hit = this.cache.get(name);
    if (hit) return hit;
    const info = this.info(name);
    let xml = '';
    if (info.kind === 'worksheet' && info.path) {
      const bytes = this.inflated.get(name) ?? this.zip.read(info.path);
      this.inflated.delete(name);
      xml = bytes ? new TextDecoder('utf-8').decode(bytes) : '';
    }
    const data = parseSheetXml(name, xml, this.sharedStrings(), this.styles());
    this.cache.set(name, data);
    return data;
  }

  /** Drops inflated parts kept by {@link sheetHead} for sheets that will not be parsed. */
  release(): void {
    this.inflated.clear();
  }

  sheetHead(name: string, maxRow: number): SheetData {
    const hit = this.cache.get(name);
    if (hit) return hit;
    const info = this.info(name);
    if (info.kind !== 'worksheet' || !info.path) {
      return parseSheetXml(name, '', this.sharedStrings(), this.styles());
    }
    const bytes = this.inflated.get(name) ?? this.zip.read(info.path) ?? new Uint8Array();
    this.inflated.set(name, bytes);
    // Decode only a prefix: header rows sit at the top of the part.
    const prefix = bytes.length > 262_144 ? bytes.subarray(0, 262_144) : bytes;
    const xml = new TextDecoder('utf-8').decode(prefix);
    const head = parseSheetXml(name, xml, this.sharedStrings(), this.styles(), { maxRow });
    if (!head.partial && prefix !== bytes) {
      // The prefix ended before row maxRow was passed – fall back to a full parse.
      return this.sheet(name);
    }
    return head;
  }

  charts(): ChartInventoryItem[] {
    const out: ChartInventoryItem[] = [];
    for (const s of this.sheets) {
      if (s.kind !== 'worksheet' || !s.path) continue;
      for (const rel of parseRels(this.zip.text(relsPath(s.path)), s.path)) {
        if (!rel.type.endsWith('/drawing')) continue;
        const drawing = this.zip.text(rel.target);
        if (!drawing) continue;
        const drels = new Map(parseRels(this.zip.text(relsPath(rel.target)), rel.target).map((r) => [r.id, r]));
        for (const f of parseDrawingXml(drawing)) {
          const cr = drels.get(f.rid);
          if (!cr || !cr.type.endsWith('/chart')) continue;
          const xml = this.zip.text(cr.target);
          if (!xml) continue;
          const parsed = parseChartXml(xml);
          out.push({
            part: cr.target.slice(cr.target.lastIndexOf('/') + 1),
            sheet: s.name,
            anchorType: f.anchorType,
            anchor: f.anchor,
            ...(f.frameName ? { frameName: f.frameName } : {}),
            ...parsed,
            fromRow: f.fromRow,
          });
        }
      }
    }
    return out;
  }

  tables(): TableInfo[] {
    if (this.tableCache) return this.tableCache;
    const out: TableInfo[] = [];
    for (const s of this.sheets) {
      if (!s.path) continue;
      for (const rel of parseRels(this.zip.text(relsPath(s.path)), s.path)) {
        if (!rel.type.endsWith('/table')) continue;
        const xml = this.zip.text(rel.target);
        const m = xml ? /<table\b[^>]*>/.exec(xml) : null;
        if (!m) continue;
        const name = attr(m[0], 'name') ?? '';
        const t: TableInfo = {
          name,
          displayName: attr(m[0], 'displayName') ?? name,
          ref: attr(m[0], 'ref') ?? '',
          sheet: s.name,
        };
        const tt = attr(m[0], 'tableType');
        if (tt) t.tableType = tt;
        out.push(t);
      }
    }
    this.tableCache = out;
    return out;
  }
}

/** Opens XLSX bytes with the own reader. */
export function openWorkbook(bytes: Uint8Array): WorkbookReader {
  return new XlsxWorkbook(bytes);
}
