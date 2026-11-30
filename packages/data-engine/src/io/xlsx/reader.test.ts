import { describe, expect, it } from 'vitest';
import ExcelJS from 'exceljs';
import { zipSync, strToU8 } from 'fflate';
import { buildXlsx, c, row } from '../../../test/support/xlsx-builder';
import {
  attr,
  attrLocal,
  cellRef,
  colToLetters,
  decodeText,
  isDateFormatCode,
  lettersToCol,
  NotAWorkbookError,
  openWorkbook,
  parseCellRef,
  parseRange,
  parseSheetXml,
  rangeRef,
  StyleTable,
  ZipArchive,
  ZipFormatError,
} from './index';

describe('A1 references', () => {
  it('converts columns and refs', () => {
    expect(colToLetters(1)).toBe('A');
    expect(colToLetters(27)).toBe('AA');
    expect(colToLetters(53)).toBe('BA');
    expect(colToLetters(16384)).toBe('XFD');
    expect(lettersToCol('bc')).toBe(55);
    expect(lettersToCol('')).toBe(0);
    expect(cellRef(9, 5)).toBe('E9');
    expect(parseCellRef('$AB$12')).toEqual({ row: 12, col: 28 });
    expect(parseCellRef('12')).toBeNull();
    expect(parseRange('C3:A1')).toEqual({ top: 1, left: 1, bottom: 3, right: 3 });
    expect(parseRange('B2')).toEqual({ top: 2, left: 2, bottom: 2, right: 2 });
    expect(parseRange('x:y')).toBeNull();
    expect(rangeRef(1, 1, 1, 1)).toBe('A1');
    expect(rangeRef(7, 4, 8, 4)).toBe('D7:D8');
  });
});

describe('XML helpers', () => {
  it('decodes entities and _xHHHH_ escapes', () => {
    expect(decodeText('a &amp; b &lt;c&gt; &quot;&apos; &#65;&#x42;')).toBe('a & b <c> "\' AB');
    expect(decodeText('line_x000D_break')).toBe('line\rbreak');
    expect(decodeText('lit_x005F_x000D_')).toBe('lit_x000D_');
    expect(attr('<c r="A1" t="s">', 't')).toBe('s');
    expect(attr("<c r='B2'>", 'r')).toBe('B2');
    expect(attr('<c xr="A1">', 'r')).toBeUndefined();
    expect(attr('<c r="A1">', 's')).toBeUndefined();
    expect(attrLocal('<sheet name="x" r:id="rId3"/>', 'id')).toBe('rId3');
  });

  it('recognises date number formats only as a hint', () => {
    expect(isDateFormatCode('m/d/yy h:mm')).toBe(true);
    expect(isDateFormatCode('dd\\-mmm\\-yy\\ hh:mm')).toBe(true);
    expect(isDateFormatCode('[h]:mm')).toBe(true);
    expect(isDateFormatCode('#,##0.00')).toBe(false);
    expect(isDateFormatCode('General')).toBe(false);
    expect(isDateFormatCode('[Red]0.0"days"')).toBe(false);
    const st = new StyleTable(
      '<styleSheet><numFmts><numFmt numFmtId="164" formatCode="dd-mmm-yy"/></numFmts><cellXfs><xf numFmtId="0"/><xf numFmtId="164"/><xf numFmtId="22"/><xf numFmtId="4"/></cellXfs></styleSheet>',
    );
    expect([0, 1, 2, 3, 9].map((s) => st.isDateStyle(s))).toEqual([
      false,
      true,
      true,
      false,
      false,
    ]);
    expect(st.formatCode(1)).toBe('dd-mmm-yy');
    expect(st.formatCode(0)).toBe('General');
    expect(st.formatCode(2)).toBe('builtin:22');
    expect(new StyleTable(null).isDateStyle(0)).toBe(false);
  });
});

describe('own XLSX reader', () => {
  const bytes = buildXlsx({
    sharedStrings: ['Week 1', 'Planned', '612', 'Week 2'],
    rawSharedStrings:
      '<si><t>Week 1</t></si><si><t>Planned</t></si><si><t>612</t></si><si><r><rPr><b/></rPr><t>Wee</t></r><r><t>k 2</t></r><rPh><t>PH</t></rPh></si>',
    numFmts: [{ id: 164, code: 'dd\\-mmm\\-yy' }],
    xfs: [0, 164, 0],
    definedNames:
      '<definedName name="d_Proj">P6!$A$2:$A$10</definedName><definedName name="local" localSheetId="1" hidden="1">x</definedName>',
    sheets: [
      {
        name: 'A & B',
        before: '<dimension ref="A1:F6"/>',
        rows:
          row(1, c.s('A1', 0), c.s('B1', 3), c.str('C1', 'inline &amp; text'), c.empty('D1')) +
          row(
            2,
            c.n('A2', 46342.25, 1),
            c.n('B2', -1.5),
            c.n('C2', 0),
            '<c r="D2" t="b"><v>1</v></c>',
            c.e('E2', '#N/A'),
            c.e('F2', '#VALUE!'),
          ) +
          row(
            3,
            c.f('A3', 'SUM(A2:B2)', 0),
            '<c r="B3"><f>NA()</f></c>',
            '<c r="C3" t="str"><f>A1&amp;"x"</f><v>Week 1x</v></c>',
            '<c r="D3"><f t="shared" si="0"/><v>4</v></c>',
            '<c r="E3" t="d"><v>2026-11-16T06:00:00</v></c>',
          ) +
          '<row r="5"><c><v>1</v></c><c><v>2</v></c></row>' +
          row(
            6,
            c.n('A6', 0.16516613427259985),
            c.n('B6', 40467.177496),
            c.n('C6', 1e-7),
            '<c r="D6"><v>abc</v></c>',
            '<c r="E6"><v></v></c>',
          ),
        after: '<mergeCells count="1"><mergeCell ref="A1:B1"/></mergeCells>',
        tables: [{ name: 'Query2', ref: 'A1:F6', tableType: 'queryTable' }],
      },
      { name: 'Hidden', rows: '', state: 'hidden' },
    ],
  });
  const wb = openWorkbook(bytes);
  const sh = wb.sheet('A & B');

  it('reads the workbook part: sheets, state, defined names, tables, flags', () => {
    expect(wb.sheetNames()).toEqual(['A & B', 'Hidden']);
    expect(wb.sheets[1]!.state).toBe('hidden');
    expect(wb.hasSheet('Hidden')).toBe(true);
    expect(wb.hasSheet('nope')).toBe(false);
    expect(wb.definedNames).toEqual([
      { name: 'd_Proj', ref: 'P6!$A$2:$A$10' },
      { name: 'local', ref: 'x', localSheet: 'Hidden', hidden: true },
    ]);
    expect(wb.tables()).toEqual([
      {
        name: 'Query2',
        displayName: 'Query2',
        ref: 'A1:F6',
        sheet: 'A & B',
        tableType: 'queryTable',
      },
    ]);
    expect(wb.date1904).toBe(false);
    expect(wb.fullCalcOnLoad).toBe(true);
    expect(() => wb.sheet('nope')).toThrow();
    expect(wb.sheet('Hidden').cellCount).toBe(0);
    expect(wb.sheetBytes('A & B')!.length).toBeGreaterThan(100);
  });

  it('reads cells: shared/rich/inline strings, numbers, booleans, errors', () => {
    expect(sh.dimension).toBe('A1:F6');
    expect(sh.merges).toEqual(['A1:B1']);
    expect(sh.string(1, 1)).toBe('Week 1');
    expect(sh.string(1, 2)).toBe('Week 2');
    expect(sh.string(1, 3)).toBe('inline & text');
    expect(sh.type(1, 4)).toBe('blank');
    expect(sh.isBlank(1, 4)).toBe(true);
    expect(sh.isBlank(1, 9)).toBe(true);
    expect(sh.number(2, 1)).toBe(46342.25);
    expect(sh.isDateFormatted(2, 1)).toBe(true);
    expect(sh.isDateFormatted(2, 2)).toBe(false);
    expect(sh.number(2, 2)).toBe(-1.5);
    expect(sh.number(2, 3)).toBe(0);
    expect(sh.value(2, 4)).toBe(true);
    expect(sh.text(2, 4)).toBe('TRUE');
    expect(sh.error(2, 5)).toBe('#N/A');
    expect(sh.type(2, 6)).toBe('error');
    expect(sh.text(2, 2)).toBe('-1.5');
    expect(sh.number(1, 1)).toBeNull();
    expect(sh.string(2, 1)).toBeNull();
    expect(sh.error(2, 1)).toBeNull();
    expect(sh.style(2, 1)).toBe(1);
    expect(sh.style(9, 9)).toBe(0);
  });

  it('keeps cached formula results including 0, formula text and uncached formulas', () => {
    expect(sh.hasFormula(3, 1)).toBe(true);
    expect(sh.formula(3, 1)).toBe('SUM(A2:B2)');
    expect(sh.number(3, 1)).toBe(0);
    expect(sh.hasFormula(3, 2)).toBe(true);
    expect(sh.type(3, 2)).toBe('blank');
    expect(sh.uncachedFormulaCount()).toBe(1);
    expect(sh.string(3, 3)).toBe('Week 1x');
    expect(sh.formula(3, 3)).toBe('A1&"x"');
    expect(sh.hasFormula(3, 4)).toBe(true);
    expect(sh.formula(3, 4)).toBeUndefined();
    expect(sh.number(3, 4)).toBe(4);
    expect(sh.number(3, 5)).toBe(46342.25);
    const cell = sh.get(3, 1)!;
    expect(cell).toMatchObject({
      ref: 'A3',
      type: 'number',
      value: 0,
      hasFormula: true,
      formula: 'SUM(A2:B2)',
    });
    expect(sh.get(99, 1)).toBeUndefined();
  });

  it('handles cells without r attributes and exact number parsing', () => {
    expect(sh.number(5, 1)).toBe(1);
    expect(sh.number(5, 2)).toBe(2);
    expect(sh.number(6, 1)).toBe(0.16516613427259985);
    expect(sh.number(6, 2)).toBe(40467.177496);
    expect(sh.number(6, 3)).toBe(1e-7);
    expect(sh.string(6, 4)).toBe('abc');
    expect(sh.type(6, 5)).toBe('blank');
    expect(sh.rowNumbers()).toEqual([1, 2, 3, 5, 6]);
    expect(sh.rowColumns(2)).toEqual([1, 2, 3, 4, 5, 6]);
    expect(sh.rowColumns(4)).toEqual([]);
    expect(sh.maxRow).toBe(6);
    expect(sh.maxCol).toBe(6);
    const all: string[] = [];
    sh.forEachCell((x) => all.push(x.ref));
    expect(all[0]).toBe('A1');
    expect(all).toHaveLength(sh.cellCount);
  });

  it('reads only the first rows with sheetHead and then the full sheet', () => {
    const wb2 = openWorkbook(bytes);
    const head = wb2.sheetHead('A & B', 2);
    expect(head.partial).toBe(true);
    expect(head.maxRow).toBe(2);
    const full = wb2.sheet('A & B');
    expect(full.maxRow).toBe(6);
    expect(wb2.sheetHead('A & B', 1)).toBe(full);
    expect(wb2.sheetHead('Hidden', 3).cellCount).toBe(0);
    wb2.release?.();
  });

  it('sorts out-of-order cells and keeps the last duplicate', () => {
    const s = parseSheetXml(
      'x',
      `<worksheet><sheetData><row r="2"><c r="B2"><v>2</v></c></row><row r="1"><c r="C1"><v>3</v></c><c r="A1"><v>1</v></c><c r="A1"><v>9</v></c></row></sheetData></worksheet>`,
      [],
    );
    expect(s.rowColumns(1)).toEqual([1, 3]);
    expect(s.number(1, 1)).toBe(9);
    expect(s.number(2, 2)).toBe(2);
    const empty = parseSheetXml('e', '<worksheet><sheetData/></worksheet>', []);
    expect(empty.cellCount).toBe(0);
    const other = parseSheetXml(
      'o',
      '<worksheet><sheetData><row r="1"><c r="A1"><extLst><ext/></extLst><v>5</v></c><c r="B1" t="inlineStr"><is/></c></row></sheetData></worksheet>',
      [],
    );
    expect(other.number(1, 1)).toBe(5);
    expect(other.string(1, 2)).toBe('');
  });

  it('supports the 1904 date system flag and stored (uncompressed) entries', () => {
    const b = buildXlsx({
      date1904: true,
      stored: true,
      sheets: [{ name: 'S', rows: row(1, c.n('A1', 1)) }],
    });
    const w = openWorkbook(b);
    expect(w.date1904).toBe(true);
    expect(w.sheet('S').number(1, 1)).toBe(1);
  });

  it('rejects non-ZIP and non-workbook files', () => {
    expect(() => openWorkbook(new Uint8Array([1, 2, 3]))).toThrow(ZipFormatError);
    expect(() => openWorkbook(new Uint8Array(100))).toThrow(ZipFormatError);
    expect(() => openWorkbook(zipSync({ 'a.txt': strToU8('hi') }))).toThrow(NotAWorkbookError);
    const z = new ZipArchive(zipSync({ 'a.txt': strToU8('hi') }));
    expect(z.names()).toEqual(['a.txt']);
    expect(z.text('a.txt')).toBe('hi');
    expect(z.read('b')).toBeNull();
    expect(z.has('a.txt')).toBe(true);
  });
});

describe('own reader vs ExcelJS-written workbooks', () => {
  it('reads values, cached zero/error formula results and dates written by ExcelJS', async () => {
    const wb = new ExcelJS.Workbook();
    const ws = wb.addWorksheet('Data');
    ws.getCell('A1').value = 'Team';
    ws.getCell('B1').value = 'Hours';
    ws.getCell('A2').value = '6100';
    ws.getCell('B2').value = 12.5;
    ws.getCell('C2').value = { formula: 'B2-B2', result: 0 };
    ws.getCell('D2').value = { formula: 'NA()', result: { error: '#N/A' } };
    ws.getCell('E2').value = new Date(Date.UTC(2026, 10, 16, 6, 0));
    ws.getCell('F2').value = {
      richText: [{ text: 'rich ' }, { text: 'text', font: { bold: true } }],
    };
    ws.getCell('G2').value = true;
    ws.mergeCells('A4:C4');
    const hidden = wb.addWorksheet('Secret', { state: 'hidden' });
    hidden.getCell('A1').value = 1;
    const buf = new Uint8Array(await wb.xlsx.writeBuffer());
    const r = openWorkbook(buf);
    expect(r.sheetNames()).toEqual(['Data', 'Secret']);
    expect(r.sheets[1]!.state).toBe('hidden');
    const s = r.sheet('Data');
    expect(s.string(2, 1)).toBe('6100');
    expect(s.number(2, 2)).toBe(12.5);
    expect(s.hasFormula(2, 3)).toBe(true);
    expect(s.number(2, 3)).toBe(0);
    expect(s.error(2, 4)).toBe('#N/A');
    expect(s.number(2, 5)).toBeCloseTo(46342.25, 9);
    expect(s.isDateFormatted(2, 5)).toBe(true);
    expect(s.string(2, 6)).toBe('rich text');
    expect(s.value(2, 7)).toBe(true);
    expect(s.merges).toEqual(['A4:C4']);
  });
});
