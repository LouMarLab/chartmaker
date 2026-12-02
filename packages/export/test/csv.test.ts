import { describe, expect, it } from 'vitest';
import { csvField, exportCsv, EXPORT_FORMATS } from '../src/index.js';
import { META } from './fixtures.js';

describe('exportCsv', () => {
  it('writes RFC 4180 rows with a BOM, CRLF line ends and quoted fields', () => {
    const csv = exportCsv(
      { columns: ['team', 'note', 'hours'], rows: [['612', 'a, "b"', 12.5], ['0613', 'line\nbreak', null], ['700', 'ok', -3]] },
      { labels: { team: 'Team' } },
    );
    expect(csv.startsWith('﻿')).toBe(true);
    expect(csv.slice(1).split('\r\n')).toEqual(['Team,note,hours', '612,"a, ""b""",12.5', '0613,"line\nbreak",', '700,ok,-3', '']);
  });

  it('neutralises text that a spreadsheet would run as a formula; numbers stay numbers', () => {
    expect(csvField('=SUM(A1)')).toBe("'=SUM(A1)");
    expect(csvField('@cmd')).toBe("'@cmd");
    expect(csvField('-1+1')).toBe("'-1+1");
    expect(csvField(-1)).toBe('-1');
    expect(csvField(true)).toBe('TRUE');
    expect(csvField(Number.NaN)).toBe('');
  });

  it('adds provenance comment lines on request', () => {
    const csv = exportCsv({ columns: ['x'], rows: [[1]] }, { meta: META, noBom: true });
    const lines = csv.split('\r\n');
    expect(lines[0]!.startsWith('# ')).toBe(true);
    expect(lines).toContain(`# Dataset: ${META.datasetName}`);
    expect(lines.at(-3)).toBe('x');
    expect(EXPORT_FORMATS.csv.ext).toBe('csv');
  });
});
