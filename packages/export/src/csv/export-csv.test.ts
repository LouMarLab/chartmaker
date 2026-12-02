import { describe, expect, it } from 'vitest';
import { csvField, toCsv } from './export-csv.js';

describe('CSV export (BX-55)', () => {
  it('quotes separators, quotes and line breaks; numbers raw; blanks empty', () => {
    expect(csvField('612')).toBe('612');
    expect(csvField('a,b')).toBe('"a,b"');
    expect(csvField('say "hi"')).toBe('"say ""hi"""');
    expect(csvField('two\nlines')).toBe('"two\nlines"');
    expect(csvField(1234567.891)).toBe('1234567.891');
    expect(csvField(-5)).toBe('-5');
    expect(csvField(null)).toBe('');
    expect(csvField(Number.NaN)).toBe('');
    expect(csvField(true)).toBe('TRUE');
    expect(csvField('a;b', ';')).toBe('"a;b"');
  });

  it('guards text a spreadsheet would run as a formula, but not signed numbers in text', () => {
    expect(csvField('=SUM(A1)')).toBe("'=SUM(A1)");
    expect(csvField('@cmd')).toBe("'@cmd");
    expect(csvField('-12.5')).toBe('-12.5');
  });

  it('writes a BOM, a header row and CRLF lines', () => {
    const csv = toCsv({ columns: ['Team', 'Remaining hours'], rows: [['607', 12.5], ['6100', null]] });
    expect(csv).toBe('﻿Team,Remaining hours\r\n607,12.5\r\n6100,\r\n');
    expect(toCsv({ columns: ['a'], rows: [] }, { bom: false, separator: ';' })).toBe('a\r\n');
  });
});
