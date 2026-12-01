/**
 * PVA-33 chart reference audit on a synthetic chart inventory (synthetic twin of the PVA-33 assertions in
 * `golden.pva.test.ts`): every issue kind once, a clean inventory, and no inventory.
 */
import { describe, expect, it } from 'vitest';
import type { DatasetBundle, PvaBlock, ReportedRow, WorkbookChart } from '@chartmaker/contracts';
import { pvaBundle } from './adapter';
import { rep, run, wsRows } from './helpers';
import { parseSeriesRef } from '../src/pva/charts';

const rows612 = wsRows('610', '612', { S040: rep(4, [10, 8]) });
const ref = (sheet: string, range: string) => ({ fileName: 'pva.xlsx', sheet, range });
const header = (row: number, trapped: boolean): PvaBlock['header'] =>
  [1, 2, 3].map((p) => ({ label: `Week ${trapped && p === 3 ? 5 : p}`, reportIndex: trapped && p === 3 ? 5 : p, position: p, cell: `${String.fromCharCode(67 + p)}${row}` }));
const total = (sheet: string, row: number, measure: ReportedRow['measure']): ReportedRow => ({ label: measure, measure, valuesByReport: {}, kindsByReport: {}, sourceRef: ref(sheet, `D${row}:F${row}`) });
const block = (sheet: string, title: string, workstream: string, top: number, trapped = false): PvaBlock => ({
  sheet,
  title,
  workstream,
  isAllTables: workstream === 'ALL',
  header: header(top, trapped),
  reportedRows: [total(sheet, top + 11, 'planned'), total(sheet, top + 12, 'actual')],
  skipped: [],
  sourceRef: ref(sheet, `B${top}:F${top + 13}`),
});
const ser = (name: string | null, sheet: string, cat: number, val: number): WorkbookChart['groups'][number]['series'][number] => ({ name, cat: `'${sheet}'!$D$${cat}:$F$${cat}`, val: `'${sheet}'!$D$${val}:$F$${val}` });
const chart = (part: string, sheet: string, title: string | null, series: WorkbookChart['groups'][number]['series'], band?: string): WorkbookChart => ({
  part,
  sheet,
  anchorType: 'oneCellAnchor',
  anchor: 'BD43',
  title,
  groups: [{ type: 'lineChart', grouping: 'standard', series }],
  ...(band ? { band } : {}),
});

function bundle(): DatasetBundle {
  const b = pvaBundle(rows612);
  b.structure.pva = {
    blocks: [block('610', '612 - General Services', '612', 6, true), block('630', '631 - Hull', '631', 4), block('640', '640 – ALL TABLES', 'ALL', 100)],
    reportCalendar: [],
    kpiCells: [],
    charts: [
      // Clean: its own block's header and total rows.
      chart('chart1.xml', '630', '631 - Hull – Planned vs Actual', [ser('Planned', '630', 4, 15), ser('Actual', '630', 4, 16)]),
      // Category labels from the trapped 610 header row.
      chart('chart2.xml', '610', '612 - General Services – Planned vs Actual', [ser('Planned', '610', 6, 17), ser('Actual', '610', 6, 18)]),
      // Title names 632 while the series plot block 631; one series plots a body row; one has no name.
      chart('chart3.xml', '630', '632 - Outfitting – Planned vs Actual', [ser('Planned', '630', 4, 10), ser(null, '630', 4, 16)]),
      // A chart on sheet 630 plotting sheet 640.
      chart('chart4.xml', '630', '640 – all tables', [ser('Planned', '640', 100, 111)]),
      // Dashboard copies: in the right band, and in another team's band.
      chart('chart5.xml', 'TEMP Dashboard', '631 - Hull', [ser('Planned', '630', 4, 15)], '630'),
      chart('chart6.xml', 'TEMP Dashboard', '640 – all tables', [ser('Planned', '640', 100, 111)], '630'),
    ],
  };
  return b;
}

describe('PVA-33 chart reference audit', () => {
  it('parses series references', () => {
    expect(parseSeriesRef("'610'!$D$17:$BA$17")).toEqual({ sheet: '610', top: 17, bottom: 17, range: 'D17:BA17' });
    expect(parseSeriesRef("'610 Project Cumulative Data'!$B$1:$BA$1")?.sheet).toBe('610 Project Cumulative Data');
    expect(parseSeriesRef('Sheet1!A2')).toEqual({ sheet: 'Sheet1', top: 2, bottom: 2, range: 'A2' });
    expect(parseSeriesRef("'O''Brien'!$A$1")?.sheet).toBe("O'Brien");
    expect(parseSeriesRef('(literal)')).toBeNull();
    expect(parseSeriesRef(null)).toBeNull();
  });

  it('reports each kind of chart issue with the chart, its anchor and the team sheet', () => {
    const b = bundle();
    const r = run('PVA-33', [b]);
    expect(r.status).toBe('finding');
    expect(r.findings.map((f) => [f.values.issue, f.values.chart])).toEqual([
      ['chart-trapped', 'chart2.xml'],
      ['chart-ref', 'chart3.xml'],
      ['chart-title', 'chart3.xml'],
      ['chart-unnamed', 'chart3.xml'],
      ['chart-sheet', 'chart4.xml'],
      ['chart-band', 'chart6.xml'],
    ]);
    expect(r.counts).toMatchObject({ charts: 6, 'chart-ref': 1, 'chart-title': 1, 'chart-unnamed': 1, 'chart-sheet': 1, 'chart-band': 1, 'chart-trapped': 1 });
    const band = r.findings.find((f) => f.values.issue === 'chart-band')!;
    expect(band.severity).toBe('info');
    expect(band.message).toContain('sits in the 630 band but plots 640');
    expect(band.sourceRefs).toEqual([{ fileName: b.meta.fileName, sheet: 'TEMP Dashboard', cell: 'BD43' }]);
    expect(band.showMe.filter).toMatchObject([{ field: 'teamSheet', values: ['640'] }]);
    expect(r.findings.find((f) => f.values.issue === 'chart-ref')!.message).toContain('not a total row of 631 - Hull');
    expect(r.findings.find((f) => f.values.issue === 'chart-title')!.message).toContain('names 632');
  });

  it('is ok on a clean inventory and not-enough-data without one', () => {
    const clean = bundle();
    clean.structure.pva!.charts = clean.structure.pva!.charts!.slice(0, 1);
    expect(run('PVA-33', [clean])).toMatchObject({ status: 'ok', findings: [] });
    const none = bundle();
    none.structure.pva = { ...none.structure.pva!, charts: undefined as unknown as WorkbookChart[] };
    expect(run('PVA-33', [none]).status).toBe('not-enough-data');
  });
});
