/**
 * Minimal hand-written XLSX builder for reader unit tests: full control over the raw XML (inline strings,
 * absent vs empty cells, cached formula values, error cells, rich text, 1904 dates, shared formulas …).
 */
import { strToU8, zipSync, type Zippable } from 'fflate';

/** One sheet: name, raw `<sheetData>` inner XML and extras. */
export interface RawSheet {
  name: string;
  rows: string;
  state?: 'hidden' | 'veryHidden';
  /** Extra XML after `</sheetData>` (mergeCells …). */
  after?: string;
  /** Extra XML before `<sheetData>` (dimension …). */
  before?: string;
  /** Table parts on this sheet. */
  tables?: { name: string; ref: string; tableType?: string }[];
}

/** Builds an .xlsx. */
export function buildXlsx(opts: {
  sheets: RawSheet[];
  sharedStrings?: string[];
  /** Raw `<si>` items (rich text) – used instead of `sharedStrings` when given. */
  rawSharedStrings?: string;
  numFmts?: { id: number; code: string }[];
  /** numFmtId per cellXfs entry. */
  xfs?: number[];
  date1904?: boolean;
  definedNames?: string;
  stored?: boolean;
}): Uint8Array {
  const files: Zippable = {};
  const ct: string[] = [];
  const rels: string[] = [];
  const sheetsXml: string[] = [];
  let tableNo = 0;
  opts.sheets.forEach((s, i) => {
    const n = i + 1;
    sheetsXml.push(
      `<sheet name="${s.name.replace(/&/g, '&amp;')}" sheetId="${n}"${s.state ? ` state="${s.state}"` : ''} r:id="rId${n}"/>`,
    );
    rels.push(
      `<Relationship Id="rId${n}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet${n}.xml"/>`,
    );
    ct.push(
      `<Override PartName="/xl/worksheets/sheet${n}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`,
    );
    files[`xl/worksheets/sheet${n}.xml`] = strToU8(
      `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">${s.before ?? ''}<sheetData>${s.rows}</sheetData>${s.after ?? ''}</worksheet>`,
    );
    if (s.tables) {
      const tr: string[] = [];
      for (const t of s.tables) {
        tableNo++;
        tr.push(
          `<Relationship Id="rIdT${tableNo}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/table" Target="../tables/table${tableNo}.xml"/>`,
        );
        files[`xl/tables/table${tableNo}.xml`] = strToU8(
          `<table xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" id="${tableNo}" name="${t.name}" displayName="${t.name}" ref="${t.ref}"${t.tableType ? ` tableType="${t.tableType}"` : ''}/>`,
        );
      }
      files[`xl/worksheets/_rels/sheet${n}.xml.rels`] = strToU8(
        `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${tr.join('')}</Relationships>`,
      );
    }
  });
  const k = opts.sheets.length;
  rels.push(
    `<Relationship Id="rId${k + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/sharedStrings" Target="sharedStrings.xml"/>`,
  );
  rels.push(
    `<Relationship Id="rId${k + 2}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>`,
  );
  const esc = (t: string): string =>
    t.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  files['xl/sharedStrings.xml'] = strToU8(
    `<sst xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">${opts.rawSharedStrings ?? (opts.sharedStrings ?? []).map((s) => `<si><t xml:space="preserve">${esc(s)}</t></si>`).join('')}</sst>`,
  );
  files['xl/styles.xml'] = strToU8(
    `<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><numFmts>${(opts.numFmts ?? []).map((f) => `<numFmt numFmtId="${f.id}" formatCode="${esc(f.code)}"/>`).join('')}</numFmts><cellStyleXfs><xf numFmtId="0"/></cellStyleXfs><cellXfs>${(opts.xfs ?? [0]).map((id) => `<xf numFmtId="${id}"/>`).join('')}</cellXfs></styleSheet>`,
  );
  files['xl/workbook.xml'] = strToU8(
    `<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><workbookPr${opts.date1904 ? ' date1904="1"' : ''}/><sheets>${sheetsXml.join('')}</sheets>${opts.definedNames ? `<definedNames>${opts.definedNames}</definedNames>` : ''}<calcPr fullCalcOnLoad="1"/></workbook>`,
  );
  files['xl/_rels/workbook.xml.rels'] = strToU8(
    `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${rels.join('')}</Relationships>`,
  );
  files['_rels/.rels'] = strToU8(
    `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>`,
  );
  files['[Content_Types].xml'] = strToU8(
    `<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">${ct.join('')}</Types>`,
  );
  return zipSync(files, { level: opts.stored ? 0 : 6 });
}

/** Cell XML helpers. */
export const c = {
  s: (ref: string, idx: number, style?: number) =>
    `<c r="${ref}" t="s"${style !== undefined ? ` s="${style}"` : ''}><v>${idx}</v></c>`,
  n: (ref: string, v: number, style?: number) =>
    `<c r="${ref}"${style !== undefined ? ` s="${style}"` : ''}><v>${v}</v></c>`,
  str: (ref: string, text: string) => `<c r="${ref}" t="inlineStr"><is><t>${text}</t></is></c>`,
  f: (ref: string, formula: string, v: number | string, t?: string) =>
    `<c r="${ref}"${t ? ` t="${t}"` : ''}><f>${formula}</f><v>${v}</v></c>`,
  e: (ref: string, err: string) => `<c r="${ref}" t="e"><v>${err}</v></c>`,
  empty: (ref: string, style = 1) => `<c r="${ref}" s="${style}"/>`,
};

/** A row of cells. */
export const row = (r: number, ...cells: string[]): string =>
  `<row r="${r}">${cells.join('')}</row>`;
