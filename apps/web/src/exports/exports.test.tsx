/** Export options, dashboard/tile exports and report table items (M5, m7). */
import { beforeEach, describe, expect, it } from 'vitest';
import { fireEvent, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { QueryResult, ReportLayoutBody } from '@chartmaker/contracts';
import { DEFAULT_EXPORT_OPTIONS, parseExportOptions, useExportPrefs } from './exportPrefs';
import { ExportOptionsDialog } from './ExportOptionsDialog';
import { ChartExportMenu, chartExportItems, dashboardToReport } from './ChartExportMenu';
import { newDashboard, addTile } from '../dashboards/layout';
import { toReportExport } from '../integration/exporters';
import { tableRows } from '../reports/ReportTable';
import { newReport } from '../reports/model';
import { renderUi, resetApp } from '../test/helpers';

describe('export options (M5)', () => {
  beforeEach(() => {
    resetApp();
    useExportPrefs.setState({ options: DEFAULT_EXPORT_OPTIONS, dialogOpen: false });
  });

  it('parses stored options defensively', () => {
    expect(parseExportOptions(null)).toEqual(DEFAULT_EXPORT_OPTIONS);
    expect(parseExportOptions('not json')).toEqual(DEFAULT_EXPORT_OPTIONS);
    expect(parseExportOptions(JSON.stringify({ pngScale: 3, pngBackground: 'transparent', svgText: 'outline', pptxMode: 'native', xlsxPivot: false, xlsxChecks: false, xlsxScenario: true }))).toEqual({
      pngScale: 3,
      pngBackground: 'transparent',
      svgText: 'outline',
      pptxMode: 'native',
      xlsxPivot: false,
      xlsxChecks: false,
      xlsxScenario: true,
    });
    expect(parseExportOptions(JSON.stringify({ pngScale: 9, pptxMode: 'x' }))).toMatchObject({ pngScale: 2, pptxMode: 'image' });
  });

  it('the options dialog sets PNG background/scale, SVG text, PPTX mode and Excel sheets', async () => {
    const user = userEvent.setup();
    useExportPrefs.getState().setDialogOpen(true);
    renderUi(<ExportOptionsDialog />);
    const dlg = await screen.findByRole('dialog', { name: 'Export options' });
    await user.click(within(dlg).getByRole('radio', { name: 'Transparent' }));
    await user.click(within(dlg).getByRole('radio', { name: '3× (print)' }));
    await user.click(within(dlg).getByRole('radio', { name: 'Outline text (for Office)' }));
    await user.click(within(dlg).getByRole('radio', { name: 'Native editable shapes' }));
    await user.click(within(dlg).getByRole('checkbox', { name: 'Check register' }));
    await user.click(within(dlg).getByRole('checkbox', { name: 'Rebalancing scenario tables' }));
    expect(useExportPrefs.getState().options).toEqual({ pngScale: 3, pngBackground: 'transparent', svgText: 'outline', pptxMode: 'native', xlsxPivot: true, xlsxChecks: false, xlsxScenario: true });
  });

  it('every chart gets PNG / SVG / PowerPoint exports and the options entry', async () => {
    expect(chartExportItems('x', 'T').map((i) => i.label)).toEqual(['PNG image', 'SVG image', 'PowerPoint slide', 'Table (CSV)', 'Table (Excel)', 'Export options…']);
    const user = userEvent.setup();
    renderUi(<ChartExportMenu instanceId="nope" title="Weekly gap" />);
    await user.click(screen.getByRole('button', { name: 'Export Weekly gap' }));
    await user.click(await screen.findByRole('menuitem', { name: 'Export options…' }));
    expect(useExportPrefs.getState().dialogOpen).toBe(true);
    fireEvent.keyDown(document.body, { key: 'Escape' });
  });

  it('lays a dashboard out as one report page on the same grid', () => {
    let d = newDashboard();
    d = addTile(d, { id: 'c1', kind: 'chart', w: 6, h: 4, title: 'Gap' });
    d = addTile(d, { id: 'k1', kind: 'kpi', w: 3, h: 2, title: 'KPI', kpi: { table: 'fact_weekly', label: 'Actual', measure: { as: 'v', agg: 'sum', field: 'actual' } } });
    const r = dashboardToReport(d);
    expect(r.grid.columns).toBe(d.layout.columns);
    expect(r.pages[0]!.items.map((i) => [i.id, i.kind])).toEqual([
      ['c1', 'chart'],
      ['k1', 'kpi'],
    ]);
    expect(r.grid.rows).toBeGreaterThanOrEqual(6);
  });
});

describe('report table items (m7)', () => {
  it('exports table items with the rows shown, and image slots as captions', () => {
    const qr: QueryResult = {
      fields: [
        { name: 'team', type: 'string', role: 'dimension', label: 'Team' },
        { name: 'actual', type: 'number', role: 'measure', label: 'Actual', nullMask: Uint8Array.from([0, 1]) },
      ],
      columns: [['612', '620'], Float64Array.from([12.5, NaN])],
      rowCount: 2,
      matchedRows: 9,
    };
    const t = tableRows(qr);
    expect(t).toEqual({ columns: ['Team', 'Actual'], rows: [['612', 12.5], ['620', null]], numeric: [false, true] });
    const body: ReportLayoutBody = { ...newReport(), pages: [{ id: 'p', items: [{ id: 't1', kind: 'table', x: 0, y: 0, w: 12, h: 3 }, { id: 'i1', kind: 'image', x: 0, y: 3, w: 4, h: 2, title: 'Logo' }, { id: 't2', kind: 'table', x: 0, y: 5, w: 6, h: 2 }] }] };
    const rep = toReportExport(body, { scenes: new Map(), tables: new Map([['t1', t]]), kpiValues: new Map(), insights: [], checksText: '', token: (page, pages) => ({ page, pages, appVersion: '0' }) }, 'R');
    const items = rep.pages[0]!.items;
    expect(items[0]).toMatchObject({ kind: 'table', columns: [{ label: 'Team', align: 'left' }, { label: 'Actual', align: 'right' }], rows: [['612', 12.5], ['620', null]] });
    expect(items[1]).toMatchObject({ kind: 'text', text: 'Logo', variant: 'caption' });
    expect(items[2]).toMatchObject({ kind: 'text', variant: 'caption' });
  });
});
